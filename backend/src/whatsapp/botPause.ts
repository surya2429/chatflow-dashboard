// When the bot stays quiet on a WhatsApp number that is also used on the Business app (Coexistence).
// Pure and import-free: the server and the dashboard's settings screen use this one file.
// A pause belongs to one chat (business number + customer). Times are epoch milliseconds, taken from the message itself,
// so late or repeated notifications give the same result.

const MIN = 60_000
const DAY = 24 * 60 * MIN
export const NOT_UNDERSTOOD_LIMIT = 3
export const MAX_EXCLUDED = 500
const GREETINGS = ['hi', 'hii', 'hello', 'hey']

export interface PauseSettings {
  botOff: boolean
  pauseOn: Record<'phoneReply' | 'dashboardReply' | 'businessStarts' | 'asksForPerson' | 'media' | 'notUnderstood' | 'reaction', boolean>
  personWords: string[]
  /** null = until someone resumes it */
  pauseMinutes: number | null
  restartOnTeamReply: boolean
  restartOnCustomerMessage: boolean
  resumeOn: Record<'timerEnds' | 'resolved' | 'customerWord' | 'phoneKeyword' | 'teamSilent', boolean>
  resumeWords: string[]
  phoneKeyword: string
  teamSilentMinutes: number
  onResume: 'main_menu' | 'continue'
  resumeMessage: { on: boolean; text: string }
  onlyOutsideHours: boolean
  firstMessageOnly: boolean
  excludeOn: boolean
  excluded: string[]
  skipPhoneContacts: boolean
  /** 0 = reply at once */
  replyDelaySeconds: number
  hold: Record<'follow_up' | 'away' | 'keyword_reply' | 'campaign_ack' | 'broadcast', boolean>
  alerts: { onPause: boolean; onWaiting: boolean; waitingMinutes: number }
}

export const DEFAULT_SETTINGS: PauseSettings = {
  botOff: false,
  pauseOn: { phoneReply: true, dashboardReply: true, businessStarts: true, asksForPerson: true, media: false, notUnderstood: false, reaction: false },
  personWords: ['agent', 'human', 'call me'],
  pauseMinutes: 60,
  restartOnTeamReply: true,
  restartOnCustomerMessage: false,
  resumeOn: { timerEnds: true, resolved: true, customerWord: false, phoneKeyword: false, teamSilent: false },
  resumeWords: ['menu'],
  phoneKeyword: '#bot',
  teamSilentMinutes: 30,
  onResume: 'main_menu',
  resumeMessage: { on: false, text: 'Our assistant is back. Type Menu to see the options.' },
  onlyOutsideHours: false,
  firstMessageOnly: false,
  excludeOn: true,
  excluded: [],
  skipPhoneContacts: false,
  replyDelaySeconds: 0,
  hold: { follow_up: true, away: true, keyword_reply: true, campaign_ack: true, broadcast: false },
  alerts: { onPause: false, onWaiting: true, waitingMinutes: 15 },
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const whole = (v: unknown, min: number, max: number, d: number) => {
  const n = typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Math.round(Number(v)) : NaN
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d
}
const flags = <K extends string>(v: unknown, d: Record<K, boolean>) =>
  Object.fromEntries((Object.keys(d) as K[]).map((k) => [k, bool(obj(v)[k], d[k])])) as Record<K, boolean>
const words = (v: unknown, d: string[]) =>
  Array.isArray(v) ? [...new Set(v.map((w) => String(w).trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 20) : d
const digits = (v: unknown) => String(v).replace(/\D/g, '')

/** Whatever was stored or posted, turned into complete and safe settings. */
export function normalizeSettings(raw: unknown): PauseSettings {
  const r = obj(raw), d = DEFAULT_SETTINGS, message = obj(r.resumeMessage), alerts = obj(r.alerts)
  const delay = whole(r.replyDelaySeconds, 0, 60, d.replyDelaySeconds)
  return {
    botOff: bool(r.botOff, d.botOff),
    pauseOn: flags(r.pauseOn, d.pauseOn),
    personWords: words(r.personWords, d.personWords),
    pauseMinutes: r.pauseMinutes === null ? null : whole(r.pauseMinutes, 1, 7 * 24 * 60, d.pauseMinutes as number),
    restartOnTeamReply: bool(r.restartOnTeamReply, d.restartOnTeamReply),
    restartOnCustomerMessage: bool(r.restartOnCustomerMessage, d.restartOnCustomerMessage),
    resumeOn: flags(r.resumeOn, d.resumeOn),
    resumeWords: words(r.resumeWords, d.resumeWords).filter((w) => !GREETINGS.includes(w)),
    phoneKeyword: (typeof r.phoneKeyword === 'string' && r.phoneKeyword.trim().slice(0, 20)) || d.phoneKeyword,
    teamSilentMinutes: whole(r.teamSilentMinutes, 1, 24 * 60, d.teamSilentMinutes),
    onResume: r.onResume === 'continue' ? 'continue' : 'main_menu',
    resumeMessage: { on: bool(message.on, d.resumeMessage.on), text: typeof message.text === 'string' ? message.text.slice(0, 500) : d.resumeMessage.text },
    onlyOutsideHours: bool(r.onlyOutsideHours, d.onlyOutsideHours),
    firstMessageOnly: bool(r.firstMessageOnly, d.firstMessageOnly),
    excludeOn: bool(r.excludeOn, d.excludeOn),
    excluded: Array.isArray(r.excluded) ? [...new Set(r.excluded.map(digits).filter((n) => n.length >= 8 && n.length <= 15))].slice(0, MAX_EXCLUDED) : [],
    skipPhoneContacts: bool(r.skipPhoneContacts, d.skipPhoneContacts),
    replyDelaySeconds: delay === 0 ? 0 : Math.max(5, delay),
    hold: flags(r.hold, d.hold),
    alerts: { onPause: bool(alerts.onPause, d.alerts.onPause), onWaiting: bool(alerts.onWaiting, d.alerts.onWaiting), waitingMinutes: whole(alerts.waitingMinutes, 1, 24 * 60, d.alerts.waitingMinutes) },
  }
}

export type PauseReason = 'phone_reply' | 'dashboard_reply' | 'business_started' | 'asked_for_person' | 'media' | 'not_understood' | 'reaction' | 'manual'

export interface ChatState {
  paused: boolean
  reason: PauseReason | null
  /** null while paused = no end time yet */
  pausedUntil: number | null
  /** An event older than this cannot pause the chat again. */
  resumedAt: number
  lastCustomerAt: number | null
  /** First customer message the team has not answered, while paused. */
  waitingSince: number | null
  misses: number
  customerMessages: number
}

export const newChat = (): ChatState => ({ paused: false, reason: null, pausedUntil: null, resumedAt: 0, lastCustomerAt: null, waitingSince: null, misses: 0, customerMessages: 0 })

export type ChatEvent = { at: number; /** imported old chat: never changes anything */ history?: boolean } & (
  | { type: 'phone_message'; text?: string; reaction?: boolean }
  | { type: 'phone_edit' } // edited or deleted on the phone
  | { type: 'dashboard_reply' }
  | { type: 'customer_message'; text?: string; media?: boolean; understood?: boolean }
  | { type: 'resolved' }
  | { type: 'manual_pause' }
  | { type: 'manual_resume' }
)

const resume = (state: ChatState, at: number): ChatState =>
  ({ ...state, paused: false, reason: null, pausedUntil: null, waitingSince: null, misses: 0, resumedAt: Math.max(state.resumedAt, at) })

/** Applies the time-based ways back (timer ended, team silent) as of `now`. */
export function settle(s: PauseSettings, state: ChatState, now: number): ChatState {
  if (!state.paused) return state
  if (s.resumeOn.teamSilent && state.reason !== 'manual' && state.waitingSince !== null) {
    const back = state.waitingSince + s.teamSilentMinutes * MIN
    if (now >= back) return resume(state, back)
  }
  if (s.resumeOn.timerEnds && state.pausedUntil !== null && now >= state.pausedUntil) return resume(state, state.pausedUntil)
  return state
}

function pause(s: PauseSettings, state: ChatState, reason: PauseReason, at: number): ChatState {
  if (at <= state.resumedAt) return state // arrived late: someone has resumed since
  const end = s.pauseMinutes === null ? null : at + s.pauseMinutes * MIN
  if (!state.paused) return { ...state, paused: true, reason, pausedUntil: end }
  // "business_started" has no end only until the customer answers; any other open-ended pause stays open-ended.
  if (state.pausedUntil === null && state.reason !== 'business_started') return state
  if (end === null) return { ...state, pausedUntil: null, reason }
  return state.pausedUntil === null || end > state.pausedUntil ? { ...state, pausedUntil: end } : state
}

function teamReply(s: PauseSettings, state: ChatState, reason: PauseReason, enabled: boolean, at: number): ChatState {
  const answered = state.waitingSince !== null && at >= state.waitingSince ? { ...state, waitingSince: null } : state
  if (!enabled || (answered.paused && !s.restartOnTeamReply)) return answered
  return pause(s, answered, reason, at)
}

const asksForPerson = (list: string[], text: string) =>
  list.some((w) => new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{M}\\p{N}])`, 'iu').test(text))

/** The chat's state after one event. */
export function applyEvent(s: PauseSettings, before: ChatState, e: ChatEvent): ChatState {
  if (e.history || e.type === 'phone_edit') return before
  const state = settle(s, before, e.at)

  if (e.type === 'manual_pause') return { ...state, paused: true, reason: 'manual', pausedUntil: null }
  if (e.type === 'manual_resume') return resume(state, e.at)
  if (e.type === 'resolved') {
    const next = s.resumeOn.resolved ? resume(state, e.at) : state
    return { ...next, customerMessages: 0, waitingSince: null }
  }
  if (e.type === 'dashboard_reply') return teamReply(s, state, 'dashboard_reply', s.pauseOn.dashboardReply, e.at)

  if (e.type === 'phone_message') {
    if (e.reaction) return s.pauseOn.reaction ? teamReply(s, state, 'reaction', true, e.at) : state
    if (s.resumeOn.phoneKeyword && e.text?.trim().toLowerCase() === s.phoneKeyword.toLowerCase()) return resume(state, e.at)
    const startedByUs = state.lastCustomerAt === null || e.at - state.lastCustomerAt > DAY
    if (!startedByUs) return teamReply(s, state, 'phone_reply', s.pauseOn.phoneReply, e.at)
    if (!s.pauseOn.businessStarts || e.at <= state.resumedAt) return state
    // Stay out until they answer; the timer starts then.
    return state.paused ? state : { ...state, paused: true, reason: 'business_started', pausedUntil: null }
  }

  // customer message
  const fresh = state.lastCustomerAt === null || e.at > state.lastCustomerAt // a repeat is not counted twice
  let next: ChatState = {
    ...state,
    lastCustomerAt: Math.max(state.lastCustomerAt ?? 0, e.at),
    customerMessages: state.customerMessages + (fresh ? 1 : 0),
    misses: !fresh || e.understood === undefined ? state.misses : e.understood ? 0 : state.misses + 1,
  }
  const text = e.text?.trim() ?? ''
  if (next.paused && s.resumeOn.customerWord && s.resumeWords.includes(text.toLowerCase())) return resume(next, e.at)
  if (next.paused && next.reason === 'business_started' && next.pausedUntil === null && s.pauseMinutes !== null) {
    next = { ...next, pausedUntil: e.at + s.pauseMinutes * MIN }
  }
  if (s.pauseOn.asksForPerson && asksForPerson(s.personWords, text)) next = pause(s, next, 'asked_for_person', e.at)
  else if (s.pauseOn.media && e.media) next = pause(s, next, 'media', e.at)
  else if (s.pauseOn.notUnderstood && next.misses >= NOT_UNDERSTOOD_LIMIT) next = pause(s, next, 'not_understood', e.at)
  if (next.paused && s.restartOnCustomerMessage && next.pausedUntil !== null && s.pauseMinutes !== null) {
    next = { ...next, pausedUntil: Math.max(next.pausedUntil, e.at + s.pauseMinutes * MIN) }
  }
  return next.paused && next.waitingSince === null ? { ...next, waitingSince: e.at } : next
}

/** Automatic messages. Order updates and OTPs are 'transactional' and always go; opt-out is handled before any of this. */
export type SendKind = 'bot' | 'follow_up' | 'away' | 'keyword_reply' | 'campaign_ack' | 'broadcast' | 'transactional'

export interface ChatContext {
  /** Customer's number with country code. */
  phone: string
  inPhoneContacts?: boolean
  withinBusinessHours?: boolean
}

export const isExcluded = (s: PauseSettings, phone: string) => {
  const p = digits(phone)
  return s.excludeOn && s.excluded.some((n) => n === p || (n.length === 10 && p === `91${n}`))
}

/** Ask right before every automatic send, not when it is queued. */
export function mayAutoSend(s: PauseSettings, state: ChatState, kind: SendKind, chat: ChatContext, now: number): boolean {
  if (kind === 'transactional') return true
  const paused = settle(s, state, now).paused
  if (kind === 'broadcast') return !(paused && s.hold.broadcast)
  if (s.botOff || isExcluded(s, chat.phone) || (s.skipPhoneContacts && chat.inPhoneContacts)) return false
  if (paused && (kind === 'bot' || s.hold[kind])) return false
  if ((kind === 'bot' || kind === 'keyword_reply') && s.onlyOutsideHours && chat.withinBusinessHours) return false
  return !(kind === 'bot' && s.firstMessageOnly && state.customerMessages > 1)
}
