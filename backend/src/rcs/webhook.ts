// What Google sends to our webhook: the one-time handshake, the signature on every call, and the events themselves.
// Pub/Sub-style envelope { message: { data: <base64 JSON> } }; X-Goog-Signature is HMAC-SHA512 over the decoded data, keyed
// with the agent's client token (Google RBM webhooks guide, checked December 2026).
import { createHmac, timingSafeEqual } from 'node:crypto'
import { decodePostback } from './message.js'

/** Handshake: Google posts { clientToken, secret } (X-Goog-Webhook-Type: verification) and wants the secret back as plain text. */
export function handshakeReply(body: unknown, clientToken: string): string | null {
  const b = body as { clientToken?: unknown; secret?: unknown } | null
  if (typeof b?.secret !== 'string' || typeof b.clientToken !== 'string') return null
  return safeEqual(b.clientToken, clientToken) ? b.secret : null
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/** The decoded bytes of message.data, or null when the body is not an envelope. */
export function envelopeData(body: unknown): Buffer | null {
  const data = (body as { message?: { data?: unknown } } | null)?.message?.data
  return typeof data === 'string' && data ? Buffer.from(data, 'base64') : null
}

export function signatureOk(data: Buffer, header: string | undefined, clientToken: string): boolean {
  if (!header || !clientToken) return false
  return safeEqual(createHmac('sha512', clientToken).update(data).digest('base64'), header)
}

export type RcsEvent =
  | { kind: 'message'; id: string; phone: string; at: string; text: string }
  | { kind: 'tap'; id: string; phone: string; at: string; text: string; postback: string }
  | { kind: 'location'; id: string; phone: string; at: string; lat: number; lng: number }
  | { kind: 'file'; id: string; phone: string; at: string; url: string; mime: string; name: string }
  | { kind: 'delivered' | 'read'; id: string; phone: string; messageId: string }
  | { kind: 'typing'; id: string; phone: string }
  | { kind: 'unsubscribe' | 'subscribe'; id: string; phone: string }
  | { kind: 'launch'; id: string; state: string; previous: string; comment: string }
  | { kind: 'expired'; id: string; phone: string; messageId: string }
  | { kind: 'ignored'; id: string }

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** Turns what Google decoded from message.data into one event. Google sends each event at least once: callers de-duplicate on `id`. */
export function parseEvent(json: unknown, webhookType?: string): RcsEvent {
  const d = (json && typeof json === 'object' ? json : {}) as Record<string, any>
  const phone = str(d.senderPhoneNumber) || str(d.phoneNumber)
  const id = str(d.messageId) || str(d.eventId)
  const at = str(d.sendTime) || new Date().toISOString()
  if (webhookType === 'agent_callback' || d.newLaunchState) {
    return { kind: 'launch', id: str(d.eventId) || id, state: str(d.newLaunchState), previous: str(d.oldLaunchState), comment: str(d.comment) }
  }
  switch (str(d.eventType)) {
    case 'DELIVERED': return { kind: 'delivered', id: str(d.eventId) || id, phone, messageId: str(d.messageId) }
    case 'READ': return { kind: 'read', id: str(d.eventId) || id, phone, messageId: str(d.messageId) }
    case 'IS_TYPING': return { kind: 'typing', id: str(d.eventId) || id, phone }
    case 'UNSUBSCRIBE': case 'SUBSCRIBE': return { kind: d.eventType === 'SUBSCRIBE' ? 'subscribe' : 'unsubscribe', id: str(d.eventId) || id, phone }
    case 'TTL_EXPIRATION_REVOKED': case 'TTL_EXPIRATION_REVOKE_FAILED': return { kind: 'expired', id: str(d.eventId) || id, phone, messageId: str(d.messageId) }
  }
  if (!phone || !id) return { kind: 'ignored', id }
  if (typeof d.text === 'string') return { kind: 'message', id, phone, at, text: d.text }
  if (d.suggestionResponse) {
    return { kind: 'tap', id, phone, at, text: str(d.suggestionResponse.text), postback: decodePostback(str(d.suggestionResponse.postbackData)) }
  }
  if (d.location && typeof d.location.latitude === 'number') return { kind: 'location', id, phone, at, lat: d.location.latitude, lng: d.location.longitude }
  const file = d.userFile?.payload
  if (file?.fileUri) return { kind: 'file', id, phone, at, url: str(file.fileUri), mime: str(file.mimeType), name: str(file.fileName) }
  return { kind: 'ignored', id }
}
