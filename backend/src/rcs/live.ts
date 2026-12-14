// Live RCS updates to open dashboards: Server-Sent Events, fanned out through Redis so any API or worker process can publish.
// Same reasoning as services/botConfigStream.ts: one-way traffic, automatic reconnect, passes proxies.
import { Redis } from 'ioredis'
import type { Response } from 'express'
import { env } from '../config/env.js'
import { logger } from '../config/logger.js'

export type LiveEvent =
  | { type: 'message'; phone: string; message: unknown }                 // a message arrived or was sent
  | { type: 'status'; phone: string; messageId: string; status: string } // delivered, read, failed
  | { type: 'chat'; phone: string }                                       // the contact or chat changed: reload the list
  | { type: 'typing'; phone: string }                                     // the customer is typing
  | { type: 'campaign'; id: string }                                      // a campaign's progress changed

interface Wire { workspace: string; event: LiveEvent }
const CHANNEL = 'rcs:live'
const listeners = new Map<string, Set<Response>>()

function deliver({ workspace, event }: Wire) {
  const frame = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
  for (const res of listeners.get(workspace) ?? []) res.write(frame)
}

let pub: Redis | null = null
function viaRedis(): Redis {
  if (pub) return pub
  pub = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null })
  pub.on('error', (err) => logger.error({ err }, '[rcs-live] publisher error'))
  return pub
}
let sub: Redis | null = null
function listen() {
  if (sub) return
  sub = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null })
  sub.on('error', (err) => logger.error({ err }, '[rcs-live] subscriber error'))
  sub.subscribe(CHANNEL).catch((err) => logger.error({ err }, '[rcs-live] subscribe failed'))
  sub.on('message', (_c, raw) => { try { deliver(JSON.parse(raw) as Wire) } catch { /* not ours */ } })
}

/** Tests and the dev harness have no Redis: publish straight to this process's listeners. */
let local = false
export const useLocalLiveBus = () => { local = true }

/** Never throws and never waits: a failed live update must not fail the send or the webhook that caused it. */
export function publishLive(workspace: string, event: LiveEvent): void {
  if (local) { deliver({ workspace, event }); return }
  viaRedis().publish(CHANNEL, JSON.stringify({ workspace, event } satisfies Wire)).catch((err) => logger.warn({ err }, '[rcs-live] publish failed'))
}

/** Holds the response open and streams this workspace's events until the browser goes away. */
export function openLiveStream(workspace: string, res: Response): void {
  if (!local) listen()
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
  res.write('retry: 3000\n: connected\n\n')
  const set = listeners.get(workspace) ?? new Set<Response>()
  listeners.set(workspace, set.add(res))
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000)   // keeps idle proxies from cutting the connection
  res.on('close', () => { clearInterval(ping); set.delete(res); if (!set.size) listeners.delete(workspace) })
}
