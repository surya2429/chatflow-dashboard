// RCS settings per workspace. Pure: the server applies them to every send and the dashboard edits the same shape.
import { DEFAULT_STOP_REPLY, type TrafficType } from './message.js'

export interface RcsSettings {
  brandName: string
  smsFallback: boolean        // wanted; only takes effect once an SMS provider is connected (SMS_PROVIDER_CONNECTED)
  startHoursOn: boolean       // Google: in India a business may start a chat only between 7:00 and 22:00
  startFrom: number
  startTo: number
  frequencyCap: number        // promotions one person may get from us in 28 days (Google starts new agents at 2)
  defaultTraffic: TrafficType
  stopReply: string
  showTyping: boolean         // read receipts and typing dots
}

/** No SMS provider is wired into this backend yet, so nothing can be sent by SMS. Flip when one is. */
export const SMS_PROVIDER_CONNECTED = false

export const DEFAULT_RCS_SETTINGS: RcsSettings = {
  brandName: 'Your brand', smsFallback: false, startHoursOn: true, startFrom: 7, startTo: 22, frequencyCap: 2,
  defaultTraffic: 'PROMOTION', stopReply: DEFAULT_STOP_REPLY, showTyping: true,
}

const TRAFFIC: TrafficType[] = ['PROMOTION', 'TRANSACTION', 'SERVICEREQUEST', 'AUTHENTICATION', 'ACKNOWLEDGEMENT']

export function normalizeRcsSettings(raw: unknown): RcsSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const d = DEFAULT_RCS_SETTINGS
  const hour = (v: unknown, f: number) => (Number.isInteger(v) && (v as number) >= 7 && (v as number) <= 22 ? (v as number) : f)   // Google's window is 7 to 22: only shorter
  const from = hour(r.startFrom, d.startFrom), to = hour(r.startTo, d.startTo)
  const str = (v: unknown, f: string, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : f)
  const bool = (v: unknown, f: boolean) => (typeof v === 'boolean' ? v : f)
  return {
    brandName: str(r.brandName, d.brandName, 100), smsFallback: bool(r.smsFallback, d.smsFallback), startHoursOn: bool(r.startHoursOn, d.startHoursOn),
    startFrom: from < to ? from : d.startFrom, startTo: from < to ? to : d.startTo,
    frequencyCap: Number.isInteger(r.frequencyCap) && (r.frequencyCap as number) >= 1 && (r.frequencyCap as number) <= 30 ? (r.frequencyCap as number) : d.frequencyCap,
    defaultTraffic: TRAFFIC.includes(r.defaultTraffic as TrafficType) ? (r.defaultTraffic as TrafficType) : d.defaultTraffic,
    stopReply: str(r.stopReply, d.stopReply, 500), showTyping: bool(r.showTyping, d.showTyping),
  }
}

/** The SMS fallback that will actually happen: wanted AND possible. */
export const smsWillSend = (s: RcsSettings) => s.smsFallback && SMS_PROVIDER_CONNECTED

/** When a business-started message held for the starting hours may go: now if inside them, otherwise the next opening (India time). */
export function nextStartingTime(at: Date, fromHour: number, toHour: number): Date {
  const IST = 330 * 60_000
  const ist = new Date(at.getTime() + IST)
  const h = ist.getUTCHours() + ist.getUTCMinutes() / 60
  if (h >= fromHour && h < toHour) return at
  const open = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), fromHour) - IST
  return new Date(h >= toHour ? open + 86_400_000 : open)
}
