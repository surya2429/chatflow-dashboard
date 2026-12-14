// Who a campaign reaches, and why the rest are left out. Pure and import-free (the dashboard shows the same numbers the server will send).
import { toE164, type TrafficType } from './message.js'

export interface CampaignContact {
  phone: string
  optedOut?: boolean
  /** What the last reachability check said: RCS works, only SMS works, or never checked. */
  reach: 'rcs' | 'sms_only' | 'unknown'
  /** Promotional messages this agent sent them in the last 28 days. */
  promoLast28d?: number
}

export interface CampaignOptions {
  traffic: TrafficType
  smsFallback: boolean
  /** Google caps what a business may start with one person in 28 days (2 for a new agent). Only promotions count. */
  frequencyCap: number
}

export interface Audience {
  total: number
  /** reachable on RCS now, only on SMS (fallback), or checked just before sending */
  send: { rcs: number; sms: number; unknown: number }
  skipped: { optedOut: number; badNumber: number; capped: number; noFallback: number }
}

export function planAudience(contacts: readonly CampaignContact[], o: CampaignOptions): Audience {
  const a: Audience = { total: contacts.length, send: { rcs: 0, sms: 0, unknown: 0 }, skipped: { optedOut: 0, badNumber: 0, capped: 0, noFallback: 0 } }
  const seen = new Set<string>()
  for (const c of contacts) {
    const phone = toE164(c.phone)
    if (!phone || seen.has(phone)) { a.skipped.badNumber++; continue }     // a number listed twice gets one message
    seen.add(phone)
    if (c.optedOut) { a.skipped.optedOut++; continue }                      // always: they said STOP
    if (o.traffic === 'PROMOTION' && (c.promoLast28d ?? 0) >= o.frequencyCap) { a.skipped.capped++; continue }
    if (c.reach === 'rcs') a.send.rcs++
    else if (c.reach === 'unknown') a.send.unknown++
    else if (o.smsFallback) a.send.sms++
    else a.skipped.noFallback++
  }
  return a
}

export const sendCount = (a: Audience) => a.send.rcs + a.send.sms + a.send.unknown
