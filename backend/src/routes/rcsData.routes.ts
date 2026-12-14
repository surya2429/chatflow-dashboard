// The RCS dashboard's API: everything the Inbox, Contacts, Campaigns, Automation, Analytics and Settings screens read and write.
// Signed-in only; every query is scoped to the signed-in account's workspace.
import { Router, type Request, type Response } from 'express'
import { z } from 'zod'
import { logger } from '../config/logger.js'
import { rcsRepository as repo } from '../db/repositories/rcsRepository.js'
import { createRateLimiter } from '../leads/poweredByLead.js'
import { openLiveStream } from '../rcs/live.js'
import { problems, toE164, type Draft } from '../rcs/message.js'
import { rcsDeps, rcsService as service } from '../rcs/runtime.js'
import { contactView, messageView } from '../rcs/service.js'
import { SMS_PROVIDER_CONNECTED, normalizeRcsSettings } from '../rcs/settings.js'
import { clientWorkspace, requireClient } from './auth.routes.js'

export const rcsDataRouter = Router()
rcsDataRouter.use('/rcs', requireClient)   // every route below needs a signed-in account (the webhook and agent routes live in rcs.routes.ts)

const sendLimit = createRateLimiter(60, 60_000)
const checkLimit = createRateLimiter(10, 60_000)
const launchLimit = createRateLimiter(10, 60_000)

const fail = (res: Response, status: number, error: string, message: string) => { res.status(status).json({ error, message }) }
const crash = (res: Response, what: string) => (err: unknown) => { logger.error({ err }, `RCS ${what} failed`); res.status(500).json({ error: 'internal_server_error' }) }
const wrap = (what: string, fn: (req: Request, res: Response, ws: string) => Promise<void>) =>
  (req: Request, res: Response) => { fn(req, res, clientWorkspace(res)).catch(crash(res, what)) }

/** A message the browser sent: the right shape, and within Google's limits. */
const validDraft = (d: unknown): d is Draft => {
  try { return !!d && typeof d === 'object' && ['text', 'card', 'carousel'].includes((d as Draft).kind) && problems(d as Draft).length === 0 } catch { return false }
}
const draftProblem = (d: unknown): string => { try { return problems(d as Draft)[0] ?? 'The message is not valid.' } catch { return 'The message is not valid.' } }
const phoneOf = (req: Request) => toE164(String(req.params.phone ?? ''))

/* ── live ── */
rcsDataRouter.get('/rcs/stream', (_req, res) => { openLiveStream(clientWorkspace(res), res) })

/* ── settings ── */
rcsDataRouter.get('/rcs/settings', wrap('settings', async (_req, res, ws) => { res.json({ settings: await service.settingsOf(ws), smsAvailable: SMS_PROVIDER_CONNECTED }) }))
rcsDataRouter.put('/rcs/settings', wrap('settings save', async (req, res, ws) => {
  const settings = normalizeRcsSettings({ ...(await service.settingsOf(ws)), ...(req.body && typeof req.body === 'object' ? req.body : {}) })
  await repo.saveSettings(ws, settings)
  res.json({ settings, smsAvailable: SMS_PROVIDER_CONNECTED })
}))

/* ── contacts ── */
rcsDataRouter.get('/rcs/contacts', wrap('contacts', async (_req, res, ws) => { res.json({ contacts: (await repo.listContacts(ws)).map(contactView) }) }))

const tags = z.array(z.string().trim().min(1).max(50)).max(20).default([])
const newContact = z.object({ name: z.string().trim().max(200).default(''), phone: z.string().min(5).max(30), tags })
rcsDataRouter.post('/rcs/contacts', wrap('add contact', async (req, res, ws) => {
  const p = newContact.safeParse(req.body)
  const phone = p.success ? toE164(p.data.phone) : null
  if (!p.success || !phone) return fail(res, 400, 'invalid_phone', 'That is not a phone number. Use 10 digits, or +91 followed by the number.')
  if (!(await repo.addContact(ws, phone, p.data.name, p.data.tags))) return fail(res, 409, 'duplicate', 'This number is already in your list.')
  res.status(201).json({ contact: contactView((await repo.getContact(ws, phone))!) })
}))

const patchContact = z.object({ name: z.string().trim().max(200).optional(), tags: tags.optional(), optedOut: z.boolean().optional() })
rcsDataRouter.patch('/rcs/contacts/:phone', wrap('update contact', async (req, res, ws) => {
  const phone = phoneOf(req), p = patchContact.safeParse(req.body)
  if (!phone || !p.success) return fail(res, 400, 'invalid_request', 'Check the details and try again.')
  if (!(await repo.updateContact(ws, phone, { name: p.data.name, tags: p.data.tags }))) return fail(res, 404, 'not_found', 'No such contact.')
  if (p.data.optedOut !== undefined) await repo.setOptOut(ws, phone, p.data.optedOut)
  rcsDeps.live(ws, { type: 'chat', phone })
  res.json({ contact: contactView((await repo.getContact(ws, phone))!) })
}))
rcsDataRouter.delete('/rcs/contacts/:phone', wrap('delete contact', async (req, res, ws) => {
  const phone = phoneOf(req)
  if (!phone) return fail(res, 400, 'invalid_phone', 'That is not a phone number.')
  await repo.deleteContact(ws, phone)
  res.json({ ok: true })
}))

/** Asks Google whether phones can get RCS: the ones named, otherwise up to 25 never checked. */
rcsDataRouter.post('/rcs/contacts/check', wrap('reach check', async (req, res, ws) => {
  if (!checkLimit(ws)) return fail(res, 429, 'rate_limited', 'Too many checks. Wait a minute and try again.')
  const named = Array.isArray(req.body?.phones) ? (req.body.phones as unknown[]).map((p) => toE164(String(p))).filter((p): p is string => !!p) : null
  const phones = (named ?? (await repo.listContacts(ws)).filter((c) => c.reach === 'unknown').map((c) => c.phone)).slice(0, 25)
  try {
    res.json({ checked: await service.checkReach(ws, phones) })
  } catch (err) { fail(res, 409, 'check_failed', err instanceof Error ? err.message : 'The check failed.') }
}))

/* ── chats (the inbox) ── */
rcsDataRouter.get('/rcs/chats', wrap('chats', async (_req, res, ws) => { res.json({ chats: (await repo.listChats(ws)).map(contactView) }) }))
rcsDataRouter.get('/rcs/chats/:phone/messages', wrap('messages', async (req, res, ws) => {
  const phone = phoneOf(req)
  if (!phone) return fail(res, 400, 'invalid_phone', 'That is not a phone number.')
  res.json({ messages: (await repo.listMessages(ws, phone)).map(messageView) })
}))

rcsDataRouter.post('/rcs/chats/:phone/messages', wrap('send', async (req, res, ws) => {
  const phone = phoneOf(req)
  if (!phone) return fail(res, 400, 'invalid_phone', 'That is not a phone number.')
  if (!validDraft(req.body?.draft)) return fail(res, 422, 'invalid', draftProblem(req.body?.draft))
  if (!sendLimit(ws)) return fail(res, 429, 'rate_limited', 'Too many messages in a minute. Wait a moment.')
  const r = await service.send(ws, phone, req.body.draft, { source: 'inbox', traffic: 'SERVICEREQUEST' })
  if (r.ok) res.json({ message: messageView(r.message) })
  else fail(res, r.reason === 'refused' ? 502 : r.reason === 'invalid' ? 422 : 409, r.reason, r.detail)
}))
rcsDataRouter.post('/rcs/chats/:phone/open', wrap('open chat', async (req, res, ws) => {
  const phone = phoneOf(req)
  if (!phone) return fail(res, 400, 'invalid_phone', 'That is not a phone number.')
  await service.openChat(ws, phone)
  res.json({ ok: true })
}))
rcsDataRouter.post('/rcs/chats/:phone/status', wrap('chat status', async (req, res, ws) => {
  const phone = phoneOf(req), status = req.body?.status
  if (!phone || (status !== 'open' && status !== 'resolved')) return fail(res, 400, 'invalid_request', 'Use open or resolved.')
  if (!(await repo.setChatStatus(ws, phone, status))) return fail(res, 404, 'not_found', 'No such chat.')
  rcsDeps.live(ws, { type: 'chat', phone })
  res.json({ ok: true })
}))

/* ── campaigns ── */
const campaignBody = z.object({
  name: z.string().trim().min(1, 'Give the campaign a name.').max(200),
  draft: z.any(),
  tag: z.string().trim().max(100).nullable().default(null),
  traffic: z.enum(['PROMOTION', 'TRANSACTION', 'SERVICEREQUEST', 'AUTHENTICATION', 'ACKNOWLEDGEMENT']),
  smsFallback: z.boolean().default(false),
  action: z.enum(['save', 'send']).default('save'),
  scheduleAt: z.string().datetime().nullable().default(null),
})
const campaignView = (c: Awaited<ReturnType<typeof repo.listCampaigns>>[number]) => ({
  id: c.id, name: c.name, draft: c.draft, tag: c.tag, traffic: c.traffic, smsFallback: c.sms_fallback, status: c.status,
  scheduledAt: c.scheduled_at, startedAt: c.started_at, finishedAt: c.finished_at, error: c.error, createdAt: c.created_at, stats: c.stats,
})
const LAUNCH_REFUSALS = { not_connected: 'Connect your RCS agent first (Installation).', nobody: 'Nobody would receive this: everyone in the audience said STOP, is over the 28-day limit, or cannot get RCS.', missing: 'This campaign cannot be sent.' } as const

rcsDataRouter.get('/rcs/campaigns', wrap('campaigns', async (_req, res, ws) => { res.json({ campaigns: (await repo.listCampaigns(ws)).map(campaignView) }) }))

async function launch(res: Response, ws: string, id: string, scheduleAt: string | null) {
  if (!launchLimit(ws)) return fail(res, 429, 'rate_limited', 'Too many sends started. Wait a minute.')
  const r = await service.launch(ws, id, scheduleAt ? new Date(scheduleAt) : null)
  if (!r.ok) { res.status(409).json({ error: r.reason, message: LAUNCH_REFUSALS[r.reason], id }); return }   // the id lets the screen retry on the saved draft instead of making a second one
  res.json({ ok: true, runAt: r.runAt, sendTo: r.sendTo })
}

rcsDataRouter.post('/rcs/campaigns', wrap('create campaign', async (req, res, ws) => {
  const p = campaignBody.safeParse(req.body)
  if (!p.success) return fail(res, 400, 'invalid_request', p.error.issues[0]?.message ?? 'Check the details and try again.')
  if (!validDraft(p.data.draft)) return fail(res, 422, 'invalid', draftProblem(p.data.draft))
  const c = await repo.createCampaign(ws, { name: p.data.name, draft: p.data.draft, tag: p.data.tag, traffic: p.data.traffic, sms_fallback: p.data.smsFallback })
  if (p.data.action === 'send') return launch(res, ws, c.id, p.data.scheduleAt)   // the campaign stays saved as a draft if it cannot go yet
  res.status(201).json({ id: c.id })
}))
rcsDataRouter.post('/rcs/campaigns/:id/send', wrap('send campaign', async (req, res, ws) => launch(res, ws, String(req.params.id), typeof req.body?.scheduleAt === 'string' ? req.body.scheduleAt : null)))
rcsDataRouter.post('/rcs/campaigns/:id/cancel', wrap('cancel campaign', async (req, res, ws) => {
  const c = await repo.getCampaign(ws, String(req.params.id))
  if (!c || (c.status !== 'scheduled' && c.status !== 'sending')) return fail(res, 409, 'not_cancellable', 'Only a campaign that is waiting or sending can be stopped.')
  await repo.updateCampaign(ws, c.id, { status: 'cancelled' })   // the worker checks before every batch; messages already sent stay sent
  rcsDeps.live(ws, { type: 'campaign', id: c.id })
  res.json({ ok: true })
}))
rcsDataRouter.delete('/rcs/campaigns/:id', wrap('delete campaign', async (req, res, ws) => {
  if (!(await repo.deleteCampaign(ws, String(req.params.id)))) return fail(res, 409, 'not_deletable', 'A campaign that is sending right now cannot be deleted. Stop it first.')
  res.json({ ok: true })
}))

/* ── automation rules ── */
const ruleBody = z.object({
  name: z.string().trim().min(1, 'Name the rule.').max(200),
  trigger: z.enum(['keyword', 'button', 'first', 'any']),
  words: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
  draft: z.any(),
})
const ruleView = (r: Awaited<ReturnType<typeof repo.listRules>>[number]) => ({ id: r.id, name: r.name, trigger: r.trigger, words: r.words, draft: r.draft, active: r.active, hits: r.hits })
const ruleProblem = (b: z.infer<typeof ruleBody>) =>
  (b.trigger === 'keyword' || b.trigger === 'button') && !b.words.length ? (b.trigger === 'keyword' ? 'Add at least one word.' : 'Add the text of the button.') : !validDraft(b.draft) ? draftProblem(b.draft) : null

rcsDataRouter.get('/rcs/rules', wrap('rules', async (_req, res, ws) => { res.json({ rules: (await repo.listRules(ws)).map(ruleView) }) }))
rcsDataRouter.post('/rcs/rules', wrap('add rule', async (req, res, ws) => {
  const p = ruleBody.safeParse(req.body)
  if (!p.success) return fail(res, 400, 'invalid_request', p.error.issues[0]?.message ?? 'Check the details and try again.')
  const bad = ruleProblem(p.data)
  if (bad) return fail(res, 422, 'invalid', bad)
  res.status(201).json({ rule: ruleView(await repo.addRule(ws, { name: p.data.name, trigger: p.data.trigger, words: p.data.trigger === 'first' || p.data.trigger === 'any' ? [] : p.data.words, draft: p.data.draft })) })
}))
rcsDataRouter.put('/rcs/rules/:id', wrap('update rule', async (req, res, ws) => {
  if (typeof req.body?.active === 'boolean' && Object.keys(req.body).length === 1) {   // the on/off switch
    const r = await repo.updateRule(ws, String(req.params.id), { active: req.body.active })
    return r ? void res.json({ rule: ruleView(r) }) : fail(res, 404, 'not_found', 'No such rule.')
  }
  const p = ruleBody.safeParse(req.body)
  if (!p.success) return fail(res, 400, 'invalid_request', p.error.issues[0]?.message ?? 'Check the details and try again.')
  const bad = ruleProblem(p.data)
  if (bad) return fail(res, 422, 'invalid', bad)
  const r = await repo.updateRule(ws, String(req.params.id), { name: p.data.name, trigger: p.data.trigger, words: p.data.trigger === 'first' || p.data.trigger === 'any' ? [] : p.data.words, draft: p.data.draft })
  return r ? void res.json({ rule: ruleView(r) }) : fail(res, 404, 'not_found', 'No such rule.')
}))
rcsDataRouter.delete('/rcs/rules/:id', wrap('delete rule', async (req, res, ws) => {
  if (!(await repo.deleteRule(ws, String(req.params.id)))) return fail(res, 404, 'not_found', 'No such rule.')
  res.json({ ok: true })
}))

/* ── analytics ── */
const istDay = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10)
rcsDataRouter.get('/rcs/analytics', wrap('analytics', async (req, res, ws) => {
  const n = req.query.days === '7' ? 7 : 30
  const now = rcsDeps.now()
  const keys = Array.from({ length: n }, (_, i) => istDay(new Date(now.getTime() - (n - 1 - i) * 86_400_000)))
  const since = new Date(`${keys[0]}T00:00:00+05:30`)
  const [data, campaigns] = await Promise.all([repo.analytics(ws, since), repo.listCampaigns(ws)])
  const byDay = new Map(data.days.map((d) => [d.day, d]))
  const days = keys.map((day) => byDay.get(day) ?? { day, sent: 0, delivered: 0, read: 0, replies: 0 })
  res.json({ days, taps: data.taps, optOuts: data.optOuts, failed: data.failed, campaigns: campaigns.filter((c) => c.status === 'sent' || c.status === 'sending').map(campaignView) })
}))
