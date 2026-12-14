import { randomBytes } from 'node:crypto'
import { Router, type Response } from 'express'
import { z } from 'zod'
import { decryptKey, encryptKey } from '../ai/aiAssistant.js'
import { logger } from '../config/logger.js'
import { rcsRepository, type RcsAgentRow } from '../db/repositories/rcsRepository.js'
import { createRateLimiter } from '../leads/poweredByLead.js'
import { createRbm, parseServiceAccount, RbmError } from '../rcs/client.js'
import { toE164 } from '../rcs/message.js'
import { rcsSecret, rcsService } from '../rcs/runtime.js'
import { envelopeData, handshakeReply, parseEvent, signatureOk } from '../rcs/webhook.js'
import { clientWorkspace, requireClient } from './auth.routes.js'

export const rcsRouter = Router()

const secret = rcsSecret
const allowTest = createRateLimiter(5, 60_000)   // test messages per workspace per minute: each one goes to a real phone

const view = (a: RcsAgentRow) => ({
  connected: true, agentId: a.agent_id, region: a.region, clientEmail: a.client_email, launchState: a.launch_state,
  webhookPath: `/api/rcs/webhook/${a.hook_id}`, webhookVerified: a.webhook_verified_at !== null, connectedAt: a.connected_at,
})
const noSecret = (res: Response) => { res.status(500).json({ error: 'no_secret', message: 'The server has no CONNECTIONS_SECRET (or AI_SETTINGS_SECRET) set, so it cannot store the key safely.' }) }

/* Everything below except the webhook needs a signed-in account and answers for that account's workspace. */

rcsRouter.get('/rcs/agent', requireClient, async (_req, res) => {
  try {
    const a = await rcsRepository.getAgent(clientWorkspace(res))
    res.json(a ? view(a) : { connected: false })
  } catch (err) { logger.error({ err }, 'RCS status failed'); res.status(500).json({ error: 'internal_server_error' }) }
})

const connectSchema = z.object({
  agentId: z.string().trim().min(3).max(200).regex(/^[A-Za-z0-9._@-]+$/, 'The agent ID looks like name_xyz@rbm.goog.'),
  region: z.enum(['asia', 'europe', 'us']),
  serviceAccountJson: z.string().min(50).max(20_000),
})

/** Saves the agent's key (encrypted) after proving Google accepts it. Returns the webhook client token once: Google's console needs it. */
rcsRouter.put('/rcs/agent', requireClient, async (req, res) => {
  const parsed = connectSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ error: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Check the details and try again.' }); return }
  if (!secret()) return noSecret(res)
  try {
    const account = parseServiceAccount(parsed.data.serviceAccountJson)
    await createRbm({ agentId: parsed.data.agentId, region: parsed.data.region, account }).token()   // Google refuses a wrong key here, before we store it
    const clientToken = randomBytes(24).toString('hex')
    const a = await rcsRepository.saveAgent({
      workspace_id: clientWorkspace(res), agent_id: parsed.data.agentId, region: parsed.data.region, client_email: account.client_email,
      key_enc: encryptKey(JSON.stringify({ type: 'service_account', ...account }), secret()!), client_token_enc: encryptKey(clientToken, secret()!), hook_id: randomBytes(18).toString('base64url'),
    })
    res.json({ ...view(a), clientToken })
  } catch (err) {
    if (err instanceof RbmError || (err instanceof Error && /key file|service account/.test(err.message))) { res.status(400).json({ error: 'key_rejected', message: (err as Error).message }); return }
    logger.error({ err }, 'RCS connect failed'); res.status(500).json({ error: 'internal_server_error' })
  }
})

rcsRouter.delete('/rcs/agent', requireClient, async (_req, res) => {
  try { await rcsRepository.removeAgent(clientWorkspace(res)); res.json({ connected: false }) }
  catch (err) { logger.error({ err }, 'RCS disconnect failed'); res.status(500).json({ error: 'internal_server_error' }) }
})

/** Sends one short message to a phone, to prove the agent works end to end. Before launch, Google delivers only to invited testers. */
rcsRouter.post('/rcs/test-message', requireClient, async (req, res) => {
  const workspace = clientWorkspace(res)
  const phone = toE164(String((req.body as { phone?: unknown })?.phone ?? ''))
  if (!phone) { res.status(400).json({ error: 'invalid_phone', message: 'That is not a phone number. Use 10 digits, or +91 followed by the number.' }); return }
  if (!allowTest(workspace)) { res.status(429).json({ error: 'rate_limited', message: 'Too many test messages. Wait a minute and try again.' }); return }
  try {
    const r = await rcsService.send(workspace, phone, { kind: 'text', text: 'This is a test message. Your RCS agent is connected.', suggestions: [] }, { source: 'test', traffic: 'TRANSACTION' })
    if (r.ok) { res.json({ sent: true, reachable: true, messageId: r.message.message_id }); return }
    if (r.reason === 'no_rcs') { res.json({ sent: false, reachable: false, message: r.detail }); return }
    res.status(r.reason === 'refused' ? 502 : 409).json({ error: r.reason === 'refused' ? 'google_refused' : r.reason, message: r.detail })
  } catch (err) { logger.error({ err }, 'RCS test message failed'); res.status(500).json({ error: 'internal_server_error' }) }
})

/**
 * POST /api/rcs/webhook/:hookId — Google posts here: the one-time handshake, then every customer message and receipt.
 * Public (Google has no sign-in), but every event must carry a signature made with this agent's client token.
 * Answers 200 quickly for anything we have read, so Google does not keep retrying it.
 */
rcsRouter.post('/rcs/webhook/:hookId', async (req, res) => {
  try {
    const agent = await rcsRepository.getAgentByHook(String(req.params.hookId))
    if (!agent || !secret()) { res.sendStatus(404); return }
    const token = decryptKey(agent.client_token_enc, secret()!)
    const type = req.header('X-Goog-Webhook-Type')
    const body = req.body as { clientToken?: unknown; secret?: unknown } | null

    if (type === 'verification' || (body?.secret !== undefined && body.clientToken !== undefined)) {
      const reply = handshakeReply(body, token)
      if (!reply) { res.sendStatus(400); return }
      await rcsRepository.markVerified(agent.workspace_id)
      res.status(200).type('text/plain').send(reply)
      return
    }

    const data = envelopeData(req.body)
    if (!data || !signatureOk(data, req.header('X-Goog-Signature'), token)) { res.sendStatus(401); return }
    let json: unknown
    try { json = JSON.parse(data.toString('utf8')) } catch { res.sendStatus(200); return }
    const ev = parseEvent(json, type)
    if (ev.kind === 'ignored') { res.sendStatus(200); return }

    const ws = agent.workspace_id
    const phone = 'phone' in ev ? ev.phone : ''
    if (ev.kind === 'launch') await rcsRepository.setLaunchState(ws, ev.state)
    // Saved before answering (idempotent: a retried event changes nothing twice), so a crash here makes Google retry instead of losing it.
    const followUp = await rcsService.onEvent(ws, ev)
    await rcsRepository.recordEvent(ws, ev.id, ev.kind, phone, json)   // audit trail
    res.sendStatus(200)
    // Replies and the STOP confirmation are sends to Google: done after the answer, which Google wants within 5 seconds.
    if (followUp) await followUp().catch((err) => logger.warn({ err }, 'RCS follow-up failed'))
  } catch (err) {
    logger.error({ err }, 'RCS webhook failed')
    res.sendStatus(500)   // not 200: Google retries, and the event is not lost
  }
})
