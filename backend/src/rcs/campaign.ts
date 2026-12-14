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

/** What happens to one person. A number listed twice, or one that cannot be a phone number, is badNumber. */
export type Verdict = 'rcs' | 'sms' | 'unknown' | 'optedOut' | 'badNumber' | 'capped' | 'noFallback'

/** One verdict per person, in order, with numbers normalised to +91…: the server records exactly this when a campaign is planned. */
export function planRecipients(contacts: readonly CampaignContact[], o: CampaignOptions): { phone: string; verdict: Verdict }[] {
  const seen = new Set<string>()
  return contacts.map((c) => {
    const phone = toE164(c.phone)
    if (!phone || seen.has(phone)) return { phone: phone ?? c.phone, verdict: 'badNumber' as const }   // a number listed twice gets one message
    seen.add(phone)
    if (c.optedOut) return { phone, verdict: 'optedOut' as const }                                      // always: they said STOP
    if (o.traffic === 'PROMOTION' && (c.promoLast28d ?? 0) >= o.frequencyCap) return { phone, verdict: 'capped' as const }
    if (c.reach === 'rcs') return { phone, verdict: 'rcs' as const }
    if (c.reach === 'unknown') return { phone, verdict: 'unknown' as const }
    return { phone, verdict: o.smsFallback ? ('sms' as const) : ('noFallback' as const) }
  })
}

export function planAudience(contacts: readonly CampaignContact[], o: CampaignOptions): Audience {
  const a: Audience = { total: contacts.length, send: { rcs: 0, sms: 0, unknown: 0 }, skipped: { optedOut: 0, badNumber: 0, capped: 0, noFallback: 0 } }
  for (const { verdict } of planRecipients(contacts, o)) {
    if (verdict === 'rcs' || verdict === 'sms' || verdict === 'unknown') a.send[verdict]++
    else a.skipped[verdict]++
  }
  return a
}

export const sendCount = (a: Audience) => a.send.rcs + a.send.sms + a.send.unknown
