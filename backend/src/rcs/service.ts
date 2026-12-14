// The RCS channel's behaviour, with everything outside it (database, Google, queue, clock, live stream) passed in,
// so the same code runs in the API, the worker and the checks.
import { randomUUID } from 'node:crypto'
import type { ContactRow, MessageRow, RcsRepo } from '../db/repositories/rcsRepository.js'
import { planRecipients } from './campaign.js'
import type { Rbm } from './client.js'
import { RbmError } from './client.js'
import type { LiveEvent } from './live.js'
import { LIMITS, chooseRoute, inStartingHours, isStartWord, isStopWord, plainText, problems, toAgentMessage, type Draft, type TrafficType } from './message.js'
import { matchRule, type Incoming } from './rules.js'
import { nextStartingTime, normalizeRcsSettings, smsWillSend, type RcsSettings } from './settings.js'
import type { RcsEvent } from './webhook.js'

export interface Deps {
  repo: RcsRepo
  rbm: (workspace: string) => Promise<Rbm | null>
  enqueue: (workspace: string, campaignId: string, delayMs: number) => Promise<void>
  live: (workspace: string, e: LiveEvent) => void
  now: () => Date
  /** A short wait between campaign sends, so one campaign cannot flood Google's per-agent limits. */
  pace: () => Promise<void>
  log: (msg: string, err?: unknown) => void
}

export type Source = 'inbox' | 'campaign' | 'rule' | 'stop_reply' | 'test'
export type Refusal = 'invalid' | 'opted_out' | 'not_connected' | 'outside_hours' | 'capped' | 'no_rcs' | 'refused'
export type SendResult = { ok: true; message: MessageRow } | { ok: false; reason: Refusal; detail: string }

/** What a person reads when a send is refused. */
export const REFUSALS: Record<Refusal, string> = {
  invalid: 'The message is not valid.',
  opted_out: 'This person wrote STOP, so they cannot be messaged until they write START.',
  not_connected: 'Connect your RCS agent first (Installation).',
  outside_hours: "Google only lets a business start a chat between the starting hours set in Settings > RCS. Try again then, or wait for the customer to write first.",
  capped: 'This person has already had the most promotions allowed in 28 days.',
  no_rcs: 'This phone cannot get RCS right now (no RCS on the phone, RCS switched off, or your agent is not launched and the phone is not an invited tester).',
  refused: 'Google refused the message.',
}

const DAY = 24 * 3600_000
const preview = (d: Draft) => plainText(d).replace(/\s+/g, ' ').slice(0, 200)

export const messageView = (m: MessageRow) => ({
  id: m.id, messageId: m.message_id, direction: m.direction, kind: m.kind, body: m.body, via: m.via, source: m.source, campaignId: m.campaign_id,
  status: m.status, error: m.error, at: m.created_at, deliveredAt: m.delivered_at, readAt: m.read_at,
})
export const contactView = (c: ContactRow) => ({
  phone: c.phone, name: c.name, tags: c.tags, reach: c.reach, reachCheckedAt: c.reach_checked_at, status: c.status, unread: c.unread,
  lastPreview: c.last_preview, lastMessageAt: c.last_message_at, lastInboundAt: c.last_inbound_at, optedOut: c.opted_out, promoLast28d: c.promo_28d,
})

export function createRcsService(deps: Deps) {
  const { repo } = deps
  const settingsOf = async (ws: string): Promise<RcsSettings> => normalizeRcsSettings(await repo.getSettings(ws))

  /* ── sending one message, with every rule that protects the customer and the agent's reputation ── */
  async function send(ws: string, phone: string, draft: Draft, o: { source: Source; traffic: TrafficType; campaignId?: string }): Promise<SendResult> {
    const no = (reason: Refusal, detail = REFUSALS[reason]): SendResult => ({ ok: false, reason, detail })
    const bad = problems(draft)
    if (bad.length) return no('invalid', bad[0])
    const rbm = await deps.rbm(ws)
    if (!rbm) return no('not_connected')
    if (o.source !== 'stop_reply' && await repo.isOptedOut(ws, phone)) return no('opted_out')

    const [contact, settings] = await Promise.all([repo.getContact(ws, phone), settingsOf(ws)])
    const now = deps.now()
    const customerWroteRecently = !!contact?.last_inbound_at && now.getTime() - contact.last_inbound_at.getTime() < DAY
    if ((o.source === 'campaign' || o.source === 'inbox') && !customerWroteRecently && settings.startHoursOn && !inStartingHours(now, settings.startFrom, settings.startTo)) return no('outside_hours')
    if (o.source === 'campaign' && o.traffic === 'PROMOTION' && (contact?.promo_28d ?? 0) >= settings.frequencyCap) return no('capped')

    let route
    try {
      const reach = await rbm.capabilities(phone)                       // checked again just before every send: it can change
      if (contact) await repo.setReach(ws, phone, reach.reachable ? 'rcs' : 'sms_only')
      route = chooseRoute(draft, reach, smsWillSend(settings))
    } catch (err) { return no('refused', err instanceof RbmError ? err.message : REFUSALS.refused) }
    if (route === 'none' || route === 'sms') return no('no_rcs')        // 'sms' cannot happen until an SMS provider is connected (smsWillSend)

    const sent: Draft = route === 'rcs_text' ? { kind: 'text', text: plainText(draft).slice(0, LIMITS.text), suggestions: [] } : draft
    const id = randomUUID()
    const row = await repo.addMessage(ws, { phone, direction: 'out', message_id: id, kind: sent.kind, body: sent, via: route, traffic: o.traffic, source: o.source, campaign_id: o.campaignId ?? null, status: 'sending', created_at: now })
    if (!row) return no('refused')
    await repo.touchOutbound(ws, phone, preview(sent), now)
    deps.live(ws, { type: 'message', phone, message: messageView(row) })
    deps.live(ws, { type: 'chat', phone })

    const fail = async (reason: Refusal, detail: string): Promise<SendResult> => {
      await repo.setMessageStatus(ws, id, 'failed', detail)
      deps.live(ws, { type: 'status', phone, messageId: id, status: 'failed' })
      return no(reason, detail)
    }
    try {
      const r = await rbm.send(phone, toAgentMessage(sent, { traffic: o.traffic }), id)
      if (r.result === 'not_reachable') return await fail('no_rcs', REFUSALS.no_rcs)
      const upd = await repo.setMessageStatus(ws, id, 'sent')         // never moves a message that already shows delivered or read backwards
      if (upd) deps.live(ws, { type: 'status', phone, messageId: id, status: 'sent' })
      return { ok: true, message: upd ?? row }
    } catch (err) {
      return await fail('refused', err instanceof RbmError ? (err.status === 403 ? 'Google refused: invite this phone as a tester in the RCS console (Devices), and accept the invite on the phone.' : `Google refused: ${err.message}`) : REFUSALS.refused)
    }
  }

  /* ── what Google posted ── */
  /** Saves it and returns what must happen after Google has been answered (replies are sends, which can take seconds), or null. */
  async function onEvent(ws: string, ev: RcsEvent): Promise<(() => Promise<void>) | null> {
    switch (ev.kind) {
      case 'message': case 'tap': case 'location': case 'file': {
        const at = Number.isNaN(Date.parse(ev.at)) ? deps.now() : new Date(ev.at)
        const body = ev.kind === 'message' ? { text: ev.text } : ev.kind === 'tap' ? { text: ev.text, postback: ev.postback } : ev.kind === 'location' ? { lat: ev.lat, lng: ev.lng } : { url: ev.url, mime: ev.mime, name: ev.name }
        const row = await repo.addMessage(ws, { phone: ev.phone, direction: 'in', message_id: ev.id, kind: ev.kind === 'message' ? 'text' : ev.kind, body, status: 'delivered', created_at: at })
        if (!row) return null                                           // already stored
        const text = ev.kind === 'message' || ev.kind === 'tap' ? ev.text : ev.kind === 'location' ? 'Shared a location' : 'Sent a file'
        const { first } = await repo.touchInbound(ws, ev.phone, text, at)
        deps.live(ws, { type: 'message', phone: ev.phone, message: messageView(row) })
        deps.live(ws, { type: 'chat', phone: ev.phone })

        if (ev.kind === 'message' && isStopWord(ev.text)) {
          await repo.setOptOut(ws, ev.phone, true)
          deps.live(ws, { type: 'chat', phone: ev.phone })
          return async () => {                                          // the confirmation is the last message they get
            const s = await settingsOf(ws)
            await send(ws, ev.phone, { kind: 'text', text: s.stopReply, suggestions: [] }, { source: 'stop_reply', traffic: 'ACKNOWLEDGEMENT' })
          }
        }
        if (ev.kind === 'message' && isStartWord(ev.text)) { await repo.setOptOut(ws, ev.phone, false); deps.live(ws, { type: 'chat', phone: ev.phone }); return null }

        const incoming: Incoming = ev.kind === 'message' ? { kind: 'text', text: ev.text } : ev.kind === 'tap' ? { kind: 'tap', text: ev.text, postback: ev.postback } : { kind: 'other' }
        return async () => {
          const rule = matchRule(await repo.listRules(ws), incoming, first)
          if (!rule) return
          const r = await send(ws, ev.phone, rule.draft, { source: 'rule', traffic: 'SERVICEREQUEST' })
          if (r.ok) await repo.bumpRule(ws, rule.id)
        }
      }
      case 'delivered': case 'read': case 'expired': {
        const row = await repo.setMessageStatus(ws, ev.messageId, ev.kind === 'expired' ? 'expired' : ev.kind)
        if (row) deps.live(ws, { type: 'status', phone: row.phone, messageId: ev.messageId, status: row.status })
        return null
      }
      case 'typing': deps.live(ws, { type: 'typing', phone: ev.phone }); return null
      case 'unsubscribe': case 'subscribe':
        await repo.setOptOut(ws, ev.phone, ev.kind === 'unsubscribe'); deps.live(ws, { type: 'chat', phone: ev.phone }); return null
      default: return null
    }
  }

  /** An agent opened the chat: no unread left, and the customer sees a read receipt (unless switched off in Settings). */
  async function openChat(ws: string, phone: string): Promise<void> {
    const lastInbound = await repo.markRead(ws, phone)
    deps.live(ws, { type: 'chat', phone })
    if (!lastInbound || !(await settingsOf(ws)).showTyping) return
    const rbm = await deps.rbm(ws)
    await rbm?.event(phone, 'READ', lastInbound).catch((err) => deps.log('RCS read receipt failed', err))
  }

  /** Asks Google whether each phone can get RCS and remembers the answer. */
  async function checkReach(ws: string, phones: string[]): Promise<{ phone: string; reach: 'rcs' | 'sms_only' }[]> {
    const rbm = await deps.rbm(ws)
    if (!rbm) throw new Error(REFUSALS.not_connected)
    const out: { phone: string; reach: 'rcs' | 'sms_only' }[] = []
    for (const phone of phones) {
      const r = await rbm.capabilities(phone)
      const reach = r.reachable ? 'rcs' : 'sms_only'
      await repo.setReach(ws, phone, reach)
      out.push({ phone, reach })
    }
    return out
  }

  /* ── campaigns ── */
  /** Plans who gets it (and why the rest do not), records one row per person, and queues the send for now or later. */
  async function launch(ws: string, campaignId: string, at: Date | null): Promise<{ ok: true; runAt: Date; sendTo: number } | { ok: false; reason: 'not_connected' | 'nobody' | 'missing' }> {
    const c = await repo.getCampaign(ws, campaignId)
    if (!c || (c.status !== 'draft' && c.status !== 'cancelled')) return { ok: false, reason: 'missing' }
    if (!(await deps.rbm(ws))) return { ok: false, reason: 'not_connected' }
    const [contacts, s] = await Promise.all([repo.listContacts(ws), settingsOf(ws)])
    const rows = planRecipients(
      contacts.filter((x) => !c.tag || x.tags.includes(c.tag)).map((x) => ({ phone: x.phone, optedOut: x.opted_out, reach: x.reach, promoLast28d: x.promo_28d })),
      { traffic: c.traffic as TrafficType, smsFallback: c.sms_fallback && smsWillSend(s), frequencyCap: s.frequencyCap })
    const goes = (v: string) => v === 'rcs' || v === 'unknown' || v === 'sms'
    const sendTo = rows.filter((r) => goes(r.verdict)).length
    if (!sendTo) return { ok: false, reason: 'nobody' }
    await repo.addRecipients(c.id, rows.map((r) => (goes(r.verdict) ? { phone: r.phone, status: 'pending' as const } : { phone: r.phone, status: 'skipped' as const, reason: r.verdict })))
    const now = deps.now()
    const wanted = at && at.getTime() > now.getTime() ? at : now
    const runAt = s.startHoursOn ? nextStartingTime(wanted, s.startFrom, s.startTo) : wanted   // never starts a chat outside Google's hours
    await repo.updateCampaign(ws, c.id, { status: 'scheduled', scheduled_at: runAt })
    await deps.enqueue(ws, c.id, Math.max(0, runAt.getTime() - now.getTime()))
    deps.live(ws, { type: 'campaign', id: c.id })
    return { ok: true, runAt, sendTo }
  }

  /** The worker's job: send to everyone still pending. Safe to run again after a crash: each person has their own status. */
  async function runCampaign(ws: string, campaignId: string): Promise<void> {
    const c = await repo.claimCampaign(ws, campaignId)
    if (!c) return                                                      // cancelled, finished or taken by another run
    deps.live(ws, { type: 'campaign', id: c.id })
    const s = await settingsOf(ws)
    const stillOn = async () => (await repo.getCampaign(ws, c.id))?.status === 'sending'
    const holdForMorning = async () => {                                // the starting hours closed while sending: carry on at the next opening
      const next = nextStartingTime(deps.now(), s.startFrom, s.startTo)
      await repo.updateCampaign(ws, c.id, { status: 'scheduled', scheduled_at: next })
      await deps.enqueue(ws, c.id, Math.max(0, next.getTime() - deps.now().getTime()))
      deps.live(ws, { type: 'campaign', id: c.id })
    }
    for (;;) {
      const batch = await repo.pendingRecipients(c.id, 50)
      if (!batch.length) break
      if (!(await stillOn())) return
      for (const r of batch) {
        if (s.startHoursOn && !inStartingHours(deps.now(), s.startFrom, s.startTo)) return holdForMorning()
        const res = await send(ws, r.phone, c.draft, { source: 'campaign', traffic: c.traffic as TrafficType, campaignId: c.id })
        if (res.ok) await repo.setRecipient(c.id, r.phone, 'sent', undefined, res.message.message_id)
        else if (res.reason === 'outside_hours') return holdForMorning()
        else if (res.reason === 'not_connected') {
          await repo.updateCampaign(ws, c.id, { status: 'failed', error: REFUSALS.not_connected })
          deps.live(ws, { type: 'campaign', id: c.id }); return
        } else await repo.setRecipient(c.id, r.phone, res.reason === 'refused' || res.reason === 'invalid' ? 'failed' : 'skipped', res.reason === 'refused' || res.reason === 'invalid' ? res.detail.slice(0, 40) : res.reason)
        await deps.pace()
      }
    }
    if (await stillOn()) await repo.updateCampaign(ws, c.id, { status: 'sent', finished_at: deps.now() })
    deps.live(ws, { type: 'campaign', id: c.id })
  }

  return { settingsOf, send, onEvent, openChat, checkReach, launch, runCampaign }
}

export type RcsService = ReturnType<typeof createRcsService>
