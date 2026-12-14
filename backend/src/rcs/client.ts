// Talking to Google's RBM API as the agent: a service-account token, sending, reachability and typing / read events.
import { createSign, randomUUID } from 'node:crypto'
import type { Feature } from './message.js'

export interface ServiceAccount { client_email: string; private_key: string; token_uri?: string }
export type Region = 'asia' | 'europe' | 'us'

const SCOPE = 'https://www.googleapis.com/auth/rcsbusinessmessaging'
const TOKEN_URI = 'https://oauth2.googleapis.com/token'

/** Reads the key file Google's Developer Console gives out. Throws a message the person can act on. */
export function parseServiceAccount(json: string): ServiceAccount {
  let k: Partial<ServiceAccount> & { type?: string }
  try { k = JSON.parse(json) } catch { throw new Error('That is not a valid key file. Paste the whole JSON file from the Google console.') }
  if (k.type !== 'service_account' || !k.client_email || !k.private_key?.includes('PRIVATE KEY')) {
    throw new Error('That key file is not a service account key. Create a key under Service account in the RCS console.')
  }
  return { client_email: k.client_email, private_key: k.private_key, token_uri: k.token_uri }
}

export class RbmError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export interface RbmOptions {
  agentId: string
  account: ServiceAccount
  region: Region
  fetchImpl?: typeof fetch
  now?: () => number                       // ms
  sleep?: (ms: number) => Promise<void>
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')

export function createRbm(o: RbmOptions) {
  const f = o.fetchImpl ?? fetch
  const now = o.now ?? Date.now
  const sleep = o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)))
  const host = `https://${o.region}-rcsbusinessmessaging.googleapis.com`
  let cached: { token: string; until: number } | null = null

  async function token(): Promise<string> {
    if (cached && cached.until > now() + 60_000) return cached.token
    const uri = o.account.token_uri ?? TOKEN_URI
    const iat = Math.floor(now() / 1000)
    const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
    const claims = b64url(JSON.stringify({ iss: o.account.client_email, scope: SCOPE, aud: uri, iat, exp: iat + 3600 }))
    const sig = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(o.account.private_key).toString('base64url')
    const res = await f(uri, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${sig}` }),
    })
    const j = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null
    if (!res.ok || !j?.access_token) throw new RbmError(res.status, 'Google did not accept this key. Check that it belongs to the RCS agent and has not been deleted.')
    cached = { token: j.access_token, until: now() + (j.expires_in ?? 3600) * 1000 }
    return cached.token
  }

  async function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
    const res = await f(`${host}${path}`, {
      method, headers: { Authorization: `Bearer ${await token()}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: res.status, json: await res.json().catch(() => null) }
  }

  const phonePath = (phone: string) => `phones/${encodeURIComponent(phone)}`

  return {
    /** Sends one message. The same messageId is reused on every retry, so Google never delivers it twice. */
    async send(phone: string, message: object, messageId = randomUUID()): Promise<{ messageId: string; result: 'sent' | 'not_reachable' | 'duplicate' }> {
      for (let attempt = 0; ; attempt++) {
        const r = await call('POST', `/v1/${phonePath(phone)}/agentMessages?messageId=${messageId}&agentId=${encodeURIComponent(o.agentId)}`, message)
        if (r.status === 200) return { messageId, result: 'sent' }
        if (r.status === 404) return { messageId, result: 'not_reachable' }
        if (r.status === 409) return { messageId, result: 'duplicate' }
        if (r.status === 503 && attempt < 3) { await sleep(500 * 2 ** attempt); continue }   // overloaded: retry with backoff
        throw new RbmError(r.status, r.json?.error?.message ?? `Google answered ${r.status}`)
      }
    },

    /** Can this phone get RCS right now, and which features can it show. */
    async capabilities(phone: string): Promise<{ reachable: boolean; features: Feature[] }> {
      const r = await call('GET', `/v1/${phonePath(phone)}/capabilities?requestId=${randomUUID()}&agentId=${encodeURIComponent(o.agentId)}`)
      if (r.status === 404) return { reachable: false, features: [] }
      if (r.status !== 200) throw new RbmError(r.status, r.json?.error?.message ?? `Google answered ${r.status}`)
      return { reachable: true, features: Array.isArray(r.json?.features) ? r.json.features : [] }
    },

    /** The typing dots, or a read receipt for a customer's message. */
    async event(phone: string, type: 'IS_TYPING' | 'READ', messageId?: string): Promise<void> {
      const r = await call('POST', `/v1/${phonePath(phone)}/agentEvents?eventId=${randomUUID()}&agentId=${encodeURIComponent(o.agentId)}`, { eventType: type, ...(messageId ? { messageId } : {}) })
      if (r.status !== 200 && r.status !== 404) throw new RbmError(r.status, r.json?.error?.message ?? `Google answered ${r.status}`)
    },

    /** Proves the key works, without sending anything. */
    token,
  }
}

export type Rbm = ReturnType<typeof createRbm>
