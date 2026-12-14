// The real wiring of the RCS service: Postgres, Google, the queue and the live stream. Routes and the worker both use this one instance.
import { decryptKey } from '../ai/aiAssistant.js'
import { env } from '../config/env.js'
import { logger } from '../config/logger.js'
import { rcsRepository, type RcsAgentRow } from '../db/repositories/rcsRepository.js'
import { createRbm, parseServiceAccount, type Rbm } from './client.js'
import { publishLive } from './live.js'
import { createRcsService, type Deps } from './service.js'

export const rcsSecret = () => env.CONNECTIONS_SECRET ?? env.AI_SETTINGS_SECRET

/** One Google client per agent, so its access token is reused. A reconnect (new connected_at) gets a fresh one. */
const clients = new Map<string, { stamp: number; rbm: Rbm }>()
export function rbmForAgent(a: RcsAgentRow): Rbm {
  const stamp = new Date(a.connected_at).getTime()
  const hit = clients.get(a.workspace_id)
  if (hit?.stamp === stamp) return hit.rbm
  const rbm = createRbm({ agentId: a.agent_id, region: a.region, account: parseServiceAccount(decryptKey(a.key_enc, rcsSecret()!)) })
  clients.set(a.workspace_id, { stamp, rbm })
  return rbm
}

/** Mutable on purpose: the checks replace `enqueue` and `pace`. */
export const rcsDeps: Deps = {
  repo: rcsRepository,
  rbm: async (ws) => { const a = await rcsRepository.getAgent(ws); return a && rcsSecret() ? rbmForAgent(a) : null },
  enqueue: async (workspace, campaignId, delayMs) => {
    const { rcsCampaignQueue } = await import('../queues/queues.js')   // loaded when needed: opens the Redis queue connection
    // One job per planned run (id = campaign + run time). A stale job for an old plan is harmless: claimCampaign refuses before the scheduled time.
    await rcsCampaignQueue.add('send', { workspace, campaignId }, { jobId: `${campaignId}.${Date.now() + delayMs}`, delay: delayMs })
  },
  live: publishLive,
  now: () => new Date(),
  pace: () => new Promise((r) => setTimeout(r, 100)),                   // about 10 messages a second
  log: (msg, err) => logger.warn({ err }, msg),
}

export const rcsService = createRcsService(rcsDeps)
