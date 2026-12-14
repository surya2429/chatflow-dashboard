// What an RCS message may contain, checked against Google's RBM limits, and the JSON Google expects.
// Pure and import-free so the dashboard's message builder and the server use the same rules.
// Limits: developers.google.com/business-communications/rcs-business-messaging (send guide, checked December 2026).

export const LIMITS = {
  text: 3072,            // UTF-16 code units
  label: 25,             // every suggestion's button text
  suggestionsPerMessage: 11,
  suggestionsPerCard: 4,
  title: 200,
  description: 2000,
  url: 2048,
  copyText: 1024,
  calendarTitle: 100,
  calendarDescription: 500,
  carouselMin: 2,
  carouselMax: 10,
} as const

export type Suggestion =
  | { type: 'reply'; text: string; postback?: string }
  | { type: 'url'; text: string; url: string }
  | { type: 'dial'; text: string; phone: string }
  | { type: 'location'; text: string; lat: number; lng: number; label?: string }
  | { type: 'calendar'; text: string; title: string; start: string; end: string; description?: string }
  | { type: 'share_location'; text: string }
  | { type: 'copy'; text: string; copyText: string }

export type MediaHeight = 'SHORT' | 'MEDIUM' | 'TALL'
export interface Card { title?: string; description?: string; imageUrl?: string; mediaHeight?: MediaHeight; suggestions: Suggestion[] }

export type Draft =
  | { kind: 'text'; text: string; suggestions: Suggestion[] }
  | { kind: 'card'; card: Card }
  | { kind: 'carousel'; width: 'SMALL' | 'MEDIUM'; cards: Card[] }

export type TrafficType = 'AUTHENTICATION' | 'TRANSACTION' | 'PROMOTION' | 'SERVICEREQUEST' | 'ACKNOWLEDGEMENT'
export type Feature = 'RICHCARD_STANDALONE' | 'RICHCARD_CAROUSEL' | 'ACTION_CREATE_CALENDAR_EVENT' | 'ACTION_DIAL' | 'ACTION_OPEN_URL'
  | 'ACTION_SHARE_LOCATION' | 'ACTION_VIEW_LOCATION' | 'ACTION_OPEN_URL_IN_WEBVIEW' | 'ACTION_COPY'

const ACTION_FEATURE: Partial<Record<Suggestion['type'], Feature>> = {
  url: 'ACTION_OPEN_URL', dial: 'ACTION_DIAL', location: 'ACTION_VIEW_LOCATION', calendar: 'ACTION_CREATE_CALENDAR_EVENT',
  share_location: 'ACTION_SHARE_LOCATION', copy: 'ACTION_COPY',
}

const isHttpUrl = (u: string) => u.length <= LIMITS.url && /^https?:\/\/[^\s/$.?#][^\s]*$/i.test(u)
const validDate = (s: string) => !Number.isNaN(Date.parse(s))
const cardsOf = (d: Draft): Card[] => (d.kind === 'card' ? [d.card] : d.kind === 'carousel' ? d.cards : [])
const suggestionsOf = (d: Draft): Suggestion[] => (d.kind === 'text' ? d.suggestions : cardsOf(d).flatMap((c) => c.suggestions))

function suggestionProblems(s: Suggestion, where: string): string[] {
  const out: string[] = []
  if (!s.text.trim()) out.push(`${where}: a button needs a label.`)
  else if (s.text.length > LIMITS.label) out.push(`${where}: "${s.text.slice(0, 12)}…" is longer than ${LIMITS.label} characters.`)
  if (s.type === 'url' && !isHttpUrl(s.url)) out.push(`${where}: "${s.text}" needs a link that starts with http:// or https://.`)
  if (s.type === 'dial' && !/^\+?[0-9*#]{3,20}$/.test(s.phone)) out.push(`${where}: "${s.text}" needs a phone number (digits, +, * and # only).`)
  if (s.type === 'location' && !(Math.abs(s.lat) <= 90 && Math.abs(s.lng) <= 180)) out.push(`${where}: "${s.text}" has a location outside the map.`)
  if (s.type === 'calendar') {
    if (!s.title.trim() || s.title.length > LIMITS.calendarTitle) out.push(`${where}: "${s.text}" needs an event title of up to ${LIMITS.calendarTitle} characters.`)
    if (!validDate(s.start) || !validDate(s.end)) out.push(`${where}: "${s.text}" needs a start and an end time.`)
    else if (Date.parse(s.end) <= Date.parse(s.start)) out.push(`${where}: "${s.text}" ends before it starts.`)   // Google does not check this
    if ((s.description?.length ?? 0) > LIMITS.calendarDescription) out.push(`${where}: "${s.text}" has a description over ${LIMITS.calendarDescription} characters.`)
  }
  if (s.type === 'copy' && (!s.copyText || s.copyText.length > LIMITS.copyText)) out.push(`${where}: "${s.text}" needs text to copy (up to ${LIMITS.copyText} characters).`)
  return out
}

/** Everything wrong with a draft, in plain words; empty when Google would accept it. */
export function problems(d: Draft): string[] {
  const out: string[] = []
  if (d.kind === 'text') {
    if (!d.text.trim()) out.push('Write the message text.')
    if (d.text.length > LIMITS.text) out.push(`The text is ${d.text.length - LIMITS.text} characters over the ${LIMITS.text} limit.`)
    if (d.suggestions.length > LIMITS.suggestionsPerMessage) out.push(`Use at most ${LIMITS.suggestionsPerMessage} buttons.`)
    d.suggestions.forEach((s, i) => out.push(...suggestionProblems(s, `Button ${i + 1}`)))
    return out
  }
  if (d.kind === 'carousel' && (d.cards.length < LIMITS.carouselMin || d.cards.length > LIMITS.carouselMax)) {
    out.push(`A carousel needs ${LIMITS.carouselMin} to ${LIMITS.carouselMax} cards.`)
  }
  if (suggestionsOf(d).length > LIMITS.suggestionsPerMessage) out.push(`Use at most ${LIMITS.suggestionsPerMessage} buttons in one message.`)
  cardsOf(d).forEach((c, i) => {
    const where = d.kind === 'carousel' ? `Card ${i + 1}` : 'The card'
    if (!c.title?.trim() && !c.description?.trim() && !c.imageUrl) out.push(`${where} is empty: add a title, text or an image.`)
    if ((c.title?.length ?? 0) > LIMITS.title) out.push(`${where}: the title is over ${LIMITS.title} characters.`)
    if ((c.description?.length ?? 0) > LIMITS.description) out.push(`${where}: the text is over ${LIMITS.description} characters.`)
    if (c.imageUrl && !isHttpUrl(c.imageUrl)) out.push(`${where}: the image needs a public link that starts with http:// or https://.`)
    if (c.suggestions.length > LIMITS.suggestionsPerCard) out.push(`${where}: use at most ${LIMITS.suggestionsPerCard} buttons per card.`)
    c.suggestions.forEach((s, j) => out.push(...suggestionProblems(s, `${where}, button ${j + 1}`)))
  })
  return out
}

/** What the phone must support to show this message in full. */
export function neededFeatures(d: Draft): Feature[] {
  const f = new Set<Feature>()
  if (d.kind === 'card') f.add('RICHCARD_STANDALONE')
  if (d.kind === 'carousel') f.add('RICHCARD_CAROUSEL')
  for (const s of suggestionsOf(d)) { const a = ACTION_FEATURE[s.type]; if (a) f.add(a) }
  return [...f]
}

// Google documents postbackData as base64; we always encode on send and decode what comes back (decodePostback).
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)))   // btoa/atob exist in Node 18+ and browsers
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)))

function suggestionJson(s: Suggestion) {
  const base = { text: s.text }
  switch (s.type) {
    case 'reply': return { reply: { ...base, postbackData: b64(s.postback ?? s.text) } }
    case 'url': return { action: { ...base, postbackData: b64(`open:${s.text}`), openUrlAction: { url: s.url } } }
    case 'dial': return { action: { ...base, postbackData: b64(`call:${s.text}`), dialAction: { phoneNumber: s.phone } } }
    case 'location': return { action: { ...base, postbackData: b64(`map:${s.text}`), viewLocationAction: { latLong: { latitude: s.lat, longitude: s.lng }, ...(s.label ? { label: s.label } : {}) } } }
    case 'calendar': return { action: { ...base, postbackData: b64(`event:${s.text}`), createCalendarEventAction: { startTime: new Date(s.start).toISOString(), endTime: new Date(s.end).toISOString(), title: s.title, ...(s.description ? { description: s.description } : {}) } } }
    case 'share_location': return { action: { ...base, postbackData: b64(`share:${s.text}`), shareLocationAction: {} } }
    case 'copy': return { action: { ...base, postbackData: b64(`copy:${s.text}`), copyAction: { copyText: { text: s.copyText } } } }
  }
}

const cardContent = (c: Card) => ({
  ...(c.title ? { title: c.title } : {}),
  ...(c.description ? { description: c.description } : {}),
  ...(c.imageUrl ? { media: { height: c.mediaHeight ?? 'MEDIUM', contentInfo: { fileUrl: c.imageUrl } } } : {}),
  ...(c.suggestions.length ? { suggestions: c.suggestions.map(suggestionJson) } : {}),
})

/** The body of POST /v1/phones/{phone}/agentMessages. Call problems() first; this does not check. */
export function toAgentMessage(d: Draft, opts: { traffic: TrafficType; ttlSeconds?: number }) {
  const content =
    d.kind === 'text' ? { text: d.text, ...(d.suggestions.length ? { suggestions: d.suggestions.map(suggestionJson) } : {}) }
    : d.kind === 'card' ? { richCard: { standaloneCard: { cardOrientation: 'VERTICAL', cardContent: cardContent(d.card) } } }
    : { richCard: { carouselCard: { cardWidth: d.width, cardContents: d.cards.map(cardContent) } } }
  // Google bumps anything under 6 s to 6 s and refuses more than 15 days.
  const ttl = opts.ttlSeconds === undefined ? {} : { ttl: `${Math.min(Math.max(Math.round(opts.ttlSeconds), 6), 15 * 86400)}s` }
  return { contentMessage: content, messageTrafficType: opts.traffic, ...ttl }
}

/** What a button's postbackData was when we sent it. Falls back to the raw value for anything not base64 text. */
export function decodePostback(raw: string | undefined): string {
  if (!raw) return ''
  try {
    const text = unb64(raw)
    return b64(text) === raw ? text : raw
  } catch { return raw }
}

/** The same message as plain text, for SMS or a phone that cannot show cards. Buttons that open something become links. */
export function plainText(d: Draft): string {
  const lines: string[] = []
  const add = (c: Card) => {
    if (c.title) lines.push(c.title)
    if (c.description) lines.push(c.description)
    for (const s of c.suggestions) if (s.type === 'url') lines.push(`${s.text}: ${s.url}`); else if (s.type === 'dial') lines.push(`${s.text}: ${s.phone}`)
  }
  if (d.kind === 'text') {
    lines.push(d.text)
    for (const s of d.suggestions) if (s.type === 'url') lines.push(`${s.text}: ${s.url}`); else if (s.type === 'dial') lines.push(`${s.text}: ${s.phone}`)
  } else cardsOf(d).forEach(add)
  return lines.join('\n')
}

/* ── When a message may go, and how ──────────────────────────────────────── */

export type Via = 'rcs' | 'rcs_text' | 'sms' | 'none'

/** rcs: the phone shows it in full. rcs_text: reachable, but missing a feature, so the plain-text version goes over RCS.
 *  sms: not reachable and the fallback is on. none: not reachable and no fallback. */
export function chooseRoute(d: Draft, reach: { reachable: boolean; features: readonly string[] }, smsFallback: boolean): Via {
  if (!reach.reachable) return smsFallback ? 'sms' : 'none'
  return neededFeatures(d).every((f) => reach.features.includes(f)) ? 'rcs' : 'rcs_text'
}

/** India: Google lets a business start a chat between 7:00 and 22:00 (India time). Replies to a customer are not limited. */
export function inStartingHours(at: Date, fromHour = 7, toHour = 22): boolean {
  const ist = new Date(at.getTime() + 330 * 60_000)
  const h = ist.getUTCHours() + ist.getUTCMinutes() / 60
  return h >= fromHour && h < toHour
}

/** Google's STOP keyword for India, and the usual others, in any case. */
export const isStopWord = (text: string | undefined) => /^\s*(stop|unsubscribe|opt[ -]?out|cancel)\s*[.!]?\s*$/i.test(text ?? '')
export const isStartWord = (text: string | undefined) => /^\s*(start|subscribe|opt[ -]?in)\s*[.!]?\s*$/i.test(text ?? '')

/** +91 for ten-digit Indian mobile numbers, otherwise the digits with a +. Null when it cannot be a phone number. */
export function toE164(raw: string, defaultCountry = '91'): string | null {
  const digits = raw.replace(/[^\d+]/g, '')
  const plus = digits.startsWith('+')
  const d = digits.replace(/\+/g, '')
  if (plus) return /^\d{8,15}$/.test(d) ? `+${d}` : null
  if (/^[6-9]\d{9}$/.test(d)) return `+${defaultCountry}${d}`
  if (d.length === 12 && d.startsWith(defaultCountry)) return `+${d}`
  if (d.length === 11 && d.startsWith('0') && /^[6-9]\d{9}$/.test(d.slice(1))) return `+${defaultCountry}${d.slice(1)}`
  return null
}

/** What we reply when someone writes STOP, unless the workspace has its own wording. */
export const DEFAULT_STOP_REPLY = 'You will not get any more messages from us. Reply START to hear from us again.'
