// An in-memory stand-in for rcsRepository, used by the checks and the browser harness (no Postgres here).
// It follows the SQL's rules: unique message ids, statuses only move forward, the claim waits for the schedule, 28-day promotion counts.
import { randomUUID } from 'node:crypto'
import type { CampaignRow, ContactRow, MessageRow, MessageStatus, RcsAgentRow, RcsRepo, RecipientRow, RuleRow } from '../../src/db/repositories/rcsRepository.js'

const ORDER: MessageStatus[] = ['sending', 'sent', 'delivered', 'read']
const DAY = 86_400_000

export function createMemoryRepo(now: () => Date = () => new Date()): RcsRepo & { agents: Map<string, RcsAgentRow>; reset(): void } {
  let agents = new Map<string, RcsAgentRow>(), events = new Set<string>(), optouts = new Map<string, Date>(), settings = new Map<string, unknown>()
  let contacts = new Map<string, Omit<ContactRow, 'opted_out' | 'promo_28d'>>(), messages: (MessageRow & { ws: string })[] = []
  let campaigns: (CampaignRow & { ws: string })[] = [], recipients: RecipientRow[] = [], rules: (RuleRow & { ws: string })[] = []
  let seq = 1
  const ck = (ws: string, phone: string) => `${ws}|${phone}`
  const view = (ws: string, c: Omit<ContactRow, 'opted_out' | 'promo_28d'>): ContactRow => ({
    ...c, opted_out: optouts.has(ck(ws, c.phone)),
    promo_28d: messages.filter((m) => m.ws === ws && m.phone === c.phone && m.direction === 'out' && m.traffic === 'PROMOTION' && ['sent', 'delivered', 'read'].includes(m.status) && now().getTime() - m.created_at.getTime() < 28 * DAY).length,
  })
  const mine = (ws: string) => [...contacts.entries()].filter(([k]) => k.startsWith(`${ws}|`)).map(([, c]) => c)

  const repo: RcsRepo & { agents: Map<string, RcsAgentRow>; reset(): void } = {
    get agents() { return agents },
    reset() { agents = new Map(); events = new Set(); optouts = new Map(); settings = new Map(); contacts = new Map(); messages = []; campaigns = []; recipients = []; rules = [] },

    async getAgent(ws) { return agents.get(ws) ?? null },
    async getAgentByHook(h) { return [...agents.values()].find((a) => a.hook_id === h) ?? null },
    async saveAgent(a) { const row = { ...a, launch_state: 'UNKNOWN', webhook_verified_at: null, connected_at: now() }; agents.set(a.workspace_id, row); return row },
    async markVerified(ws) { agents.get(ws)!.webhook_verified_at = now() },
    async setLaunchState(ws, s) { agents.get(ws)!.launch_state = s },
    async removeAgent(ws) { agents.delete(ws) },
    async recordEvent(ws, id, kind) { const k = `${ws}|${id}|${kind}`; if (events.has(k)) return false; events.add(k); return true },

    async setOptOut(ws, phone, on) { on ? optouts.set(ck(ws, phone), now()) : optouts.delete(ck(ws, phone)) },
    async isOptedOut(ws, phone) { return optouts.has(ck(ws, phone)) },
    async getSettings(ws) { return settings.get(ws) ?? null },
    async saveSettings(ws, s) { settings.set(ws, s) },

    async listContacts(ws) { return mine(ws).sort((a, b) => b.created_at.getTime() - a.created_at.getTime()).map((c) => view(ws, c)) },
    async getContact(ws, phone) { const c = contacts.get(ck(ws, phone)); return c ? view(ws, c) : null },
    async addContact(ws, phone, name, tags) {
      if (contacts.has(ck(ws, phone))) return false
      contacts.set(ck(ws, phone), { phone, name, tags, reach: 'unknown', reach_checked_at: null, status: 'open', unread: 0, last_preview: '', last_message_at: null, last_inbound_at: null, created_at: now() })
      return true
    },
    async updateContact(ws, phone, p) { const c = contacts.get(ck(ws, phone)); if (!c) return false; if (p.name !== undefined) c.name = p.name; if (p.tags) c.tags = p.tags; return true },
    async deleteContact(ws, phone) { contacts.delete(ck(ws, phone)) },
    async setReach(ws, phone, reach) { const c = contacts.get(ck(ws, phone)); if (c) { c.reach = reach; c.reach_checked_at = now() } },
    async touchInbound(ws, phone, preview, at) {
      const c = contacts.get(ck(ws, phone)), first = !c || c.last_inbound_at === null
      if (!c) await repo.addContact(ws, phone, '', [])
      Object.assign(contacts.get(ck(ws, phone))!, { status: 'open', unread: (c?.unread ?? 0) + 1, last_preview: preview.slice(0, 200), last_message_at: at, last_inbound_at: at, reach: 'rcs', reach_checked_at: now() })
      return { first }
    },
    async touchOutbound(ws, phone, preview, at) {
      if (!contacts.has(ck(ws, phone))) await repo.addContact(ws, phone, '', [])
      Object.assign(contacts.get(ck(ws, phone))!, { last_preview: preview.slice(0, 200), last_message_at: at })
    },
    async markRead(ws, phone) {
      const c = contacts.get(ck(ws, phone)); if (c) c.unread = 0
      return [...messages].reverse().find((m) => m.ws === ws && m.phone === phone && m.direction === 'in')?.message_id ?? null
    },
    async setChatStatus(ws, phone, status) { const c = contacts.get(ck(ws, phone)); if (!c) return false; c.status = status; return true },
    async listChats(ws) { return mine(ws).filter((c) => c.last_message_at).sort((a, b) => b.last_message_at!.getTime() - a.last_message_at!.getTime()).map((c) => view(ws, c)) },

    async addMessage(ws, m) {
      if (messages.some((x) => x.ws === ws && x.direction === m.direction && x.message_id === m.message_id)) return null
      const row = { ws, id: String(seq++), phone: m.phone, direction: m.direction, message_id: m.message_id, kind: m.kind, body: m.body, via: m.via ?? null, traffic: m.traffic ?? null, source: m.source ?? null,
        campaign_id: m.campaign_id ?? null, status: m.status ?? 'sent', error: m.error ?? null, created_at: m.created_at ?? now(), delivered_at: null, read_at: null } as MessageRow & { ws: string }
      messages.push(row); return row
    },
    async listMessages(ws, phone, limit = 200) { return messages.filter((m) => m.ws === ws && m.phone === phone).slice(-limit) },
    async setMessageStatus(ws, id, status, error) {
      const m = messages.find((x) => x.ws === ws && x.direction === 'out' && x.message_id === id)
      if (!m) return null
      const forward = ORDER.indexOf(m.status) >= 0 && ORDER.indexOf(status) > ORDER.indexOf(m.status)
      const ends = (status === 'failed' || status === 'expired') && (m.status === 'sending' || m.status === 'sent')
      if (!forward && !ends) return null
      m.status = status; if (error) m.error = error
      if (status === 'delivered' || status === 'read') m.delivered_at ??= now()
      if (status === 'read') m.read_at ??= now()
      return m
    },

    async createCampaign(ws, c) { const row = { ws, id: randomUUID(), ...c, status: 'draft' as const, scheduled_at: null, started_at: null, finished_at: null, error: null, created_at: now() }; campaigns.push(row); return row },
    async getCampaign(ws, id) { return campaigns.find((c) => c.ws === ws && c.id === id) ?? null },
    async listCampaigns(ws) {
      return campaigns.filter((c) => c.ws === ws).reverse().map((c) => {
        const rs = recipients.filter((r) => r.campaign_id === c.id), sentTo = new Set(rs.filter((r) => r.status === 'sent').map((r) => r.phone))
        const ms = messages.filter((m) => m.campaign_id === c.id), since = c.started_at?.getTime()
        const inbound = since === undefined ? [] : messages.filter((m) => m.ws === ws && m.direction === 'in' && m.created_at.getTime() >= since && sentTo.has(m.phone))
        return { ...c, stats: {
          planned: rs.length, sent: sentTo.size, skipped: rs.filter((r) => r.status === 'skipped').length, failed: rs.filter((r) => r.status === 'failed').length,
          delivered: ms.filter((m) => m.delivered_at).length, read: ms.filter((m) => m.read_at).length, replies: inbound.length, taps: inbound.filter((m) => m.kind === 'tap').length,
          stopped: [...sentTo].filter((p) => optouts.has(ck(ws, p)) && since !== undefined && optouts.get(ck(ws, p))!.getTime() >= since).length } }
      })
    },
    async updateCampaign(ws, id, p) {
      const c = campaigns.find((x) => x.ws === ws && x.id === id); if (!c) return
      if (p.status) c.status = p.status; if (p.scheduled_at) c.scheduled_at = p.scheduled_at; if (p.started_at) c.started_at = p.started_at; if (p.finished_at) c.finished_at = p.finished_at; c.error = p.error ?? null
    },
    async claimCampaign(ws, id) {
      const c = campaigns.find((x) => x.ws === ws && x.id === id)
      if (!c || !(c.status === 'sending' || (c.status === 'scheduled' && c.scheduled_at!.getTime() <= now().getTime() + 60_000))) return null
      c.status = 'sending'; c.started_at ??= now(); return c
    },
    async deleteCampaign(ws, id) {
      const i = campaigns.findIndex((c) => c.ws === ws && c.id === id && c.status !== 'sending'); if (i < 0) return false
      campaigns.splice(i, 1); recipients = recipients.filter((r) => r.campaign_id !== id); return true
    },
    async addRecipients(id, rows) { for (const r of rows) if (!recipients.some((x) => x.campaign_id === id && x.phone === r.phone)) recipients.push({ campaign_id: id, phone: r.phone, status: r.status, reason: r.reason ?? null, message_id: null }) },
    async pendingRecipients(id, limit) { return recipients.filter((r) => r.campaign_id === id && r.status === 'pending').sort((a, b) => a.phone.localeCompare(b.phone)).slice(0, limit) },
    async setRecipient(id, phone, status, reason, messageId) { const r = recipients.find((x) => x.campaign_id === id && x.phone === phone); if (r) Object.assign(r, { status, reason: reason ?? null, message_id: messageId ?? null }) },

    async listRules(ws) { return rules.filter((r) => r.ws === ws) },
    async addRule(ws, r) { const row = { ws, id: randomUUID(), ...r, active: true, hits: 0 }; rules.push(row); return row },
    async updateRule(ws, id, p) { const r = rules.find((x) => x.ws === ws && x.id === id); if (!r) return null; for (const [k, v] of Object.entries(p)) if (v !== undefined) (r as any)[k] = v; return r },
    async deleteRule(ws, id) { const n = rules.length; rules = rules.filter((r) => !(r.ws === ws && r.id === id)); return rules.length < n },
    async bumpRule(ws, id) { const r = rules.find((x) => x.ws === ws && x.id === id); if (r) r.hits++ },

    async analytics(ws, since) {
      const day = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10)
      const ms = messages.filter((m) => m.ws === ws && m.created_at >= since), by = new Map<string, { day: string; sent: number; delivered: number; read: number; replies: number }>()
      for (const m of ms) {
        const d = by.get(day(m.created_at)) ?? { day: day(m.created_at), sent: 0, delivered: 0, read: 0, replies: 0 }
        if (m.direction === 'in') d.replies++
        else { if (['sent', 'delivered', 'read', 'expired'].includes(m.status)) d.sent++; if (m.delivered_at) d.delivered++; if (m.read_at) d.read++ }
        by.set(d.day, d)
      }
      return { days: [...by.values()].sort((a, b) => a.day.localeCompare(b.day)), taps: ms.filter((m) => m.direction === 'in' && m.kind === 'tap').length,
        optOuts: [...optouts.entries()].filter(([k, t]) => k.startsWith(`${ws}|`) && t >= since).length, failed: ms.filter((m) => m.direction === 'out' && m.status === 'failed').length }
    },
  }
  return repo
}
