// Boots the REAL API app with everything outside it replaced: Postgres (an in-memory repository), Redis, the queue, the clock and Google.
// Used by the RCS checks and by the browser test harness, so both exercise the same routes, service and webhook code.
import { createHmac, generateKeyPairSync } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { Redis } from 'ioredis'
import { createMemoryRepo } from './rcsMemory.js'

export const ALL_FEATURES = ['RICHCARD_STANDALONE', 'RICHCARD_CAROUSEL', 'ACTION_CREATE_CALENDAR_EVENT', 'ACTION_DIAL', 'ACTION_OPEN_URL', 'ACTION_SHARE_LOCATION', 'ACTION_VIEW_LOCATION', 'ACTION_OPEN_URL_IN_WEBVIEW', 'ACTION_COPY']
export const B_CLIENT = '22222222-2222-2222-2222-222222222222'

export async function boot(port = 0) {
  Object.assign(process.env, {
    NODE_ENV: 'test', LOG_LEVEL: 'fatal', DATABASE_URL: 'postgres://x:x@127.0.0.1:1/x', REDIS_URL: 'redis://127.0.0.1:1',
    WA_PHONE_NUMBER_ID: '1', WA_BUSINESS_ACCOUNT_ID: '1', WA_GRAPH_API_VERSION: 'v20.0', WA_ACCESS_TOKEN: 'server-token', WA_APP_SECRET: 'x',
    WA_WEBHOOK_VERIFY_TOKEN: 'x', IG_APP_ID: 'x', IG_APP_SECRET: 'x', IG_REDIRECT_URI: 'http://localhost/cb',
    DASHBOARD_SESSION_SECRET: 'check-only-secret-check-only-secret', AI_SETTINGS_SECRET: 'check-only-encryption-secret',
  })
  Object.assign(Redis.prototype, { connect: async () => {}, subscribe: async () => {}, publish: async () => {} })

  /* Google, faked */
  const google = { keyOk: true, unreachable: new Set<string>(), forbidden: new Set<string>(), features: ALL_FEATURES as string[], capabilitiesStatus: 0 }
  const toGoogle: { url: string; phone: string; kind: 'capabilities' | 'message' | 'event'; body: any }[] = []
  const outside: string[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = String(input)
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) return realFetch(input, init)
    if (url.startsWith('https://oauth2.googleapis.com')) return new Response(JSON.stringify(google.keyOk ? { access_token: 't', expires_in: 3600 } : { error: 'invalid_grant' }), { status: google.keyOk ? 200 : 400 })
    if (url.includes('rcsbusinessmessaging.googleapis.com')) {
      const phone = decodeURIComponent(url.match(/\/phones\/([^/]+)\//)?.[1] ?? '')
      const kind = url.includes('/capabilities') ? 'capabilities' : url.includes('/agentEvents') ? 'event' : 'message'
      toGoogle.push({ url, phone, kind, body: typeof init.body === 'string' ? JSON.parse(init.body) : null })
      if (kind === 'capabilities') {
        if (google.capabilitiesStatus) return new Response('{}', { status: google.capabilitiesStatus })
        return google.unreachable.has(phone) ? new Response('{}', { status: 404 }) : new Response(JSON.stringify({ features: google.features }), { status: 200 })
      }
      if (kind === 'message' && google.forbidden.has(phone)) return new Response(JSON.stringify({ error: { message: 'refused' } }), { status: 403 })
      return new Response('{}', { status: 200 })
    }
    outside.push(url); return new Response('{}')
  }) as typeof fetch

  const clock = { now: new Date('2027-01-05T10:00:00+05:30'), set(iso: string) { clock.now = new Date(iso) } }
  const { useLocalLiveBus } = await import('../../src/rcs/live.js')
  useLocalLiveBus()
  const { rcsRepository } = await import('../../src/db/repositories/rcsRepository.js')
  const memory = createMemoryRepo(() => clock.now)
  Object.assign(rcsRepository, memory)
  const { rcsDeps, rcsService } = await import('../../src/rcs/runtime.js')
  const jobs: { workspace: string; campaignId: string; delayMs: number }[] = []
  rcsDeps.now = () => clock.now
  rcsDeps.pace = async () => {}
  rcsDeps.enqueue = async (workspace, campaignId, delayMs) => { jobs.push({ workspace, campaignId, delayMs }) }

  const { createApp } = await import('../../src/app.js')
  const { hashPassword } = await import('../../src/billing/admin.js')
  const { FIRST_CLIENT_ID } = await import('../../src/auth/clientAuth.js')
  const { clientUserRepository } = await import('../../src/db/repositories/clientUserRepository.js')
  const passwordHash = await hashPassword('right-password')
  const users = new Map([['a@x.com', FIRST_CLIENT_ID], ['b@x.com', B_CLIENT]].map(([email, clientId]) => [email!, { email: email!, name: email!, clientId: clientId!, company: 'Co', passwordHash }]))
  clientUserRepository.findByEmail = async (email) => users.get(email) ?? null

  const server = createApp().listen(port)
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  async function call(method: string, path: string, { token, body, headers }: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined || method === 'GET' ? undefined : JSON.stringify(body) })
    const text = await res.text()
    return { status: res.status, text, json: text.startsWith('{') ? JSON.parse(text) : null }
  }
  const signIn = async (email: string) => (await call('POST', '/api/auth/login', { body: { email, password: 'right-password' } })).json.token as string

  /** Connects an agent for the signed-in client: a real key pair, and Google's handshake done. */
  async function connectAgent(token: string, agentId = 'brand_x@rbm.goog') {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const serviceAccountJson = JSON.stringify({ type: 'service_account', client_email: 'rbm@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) })
    const saved = await call('PUT', '/api/rcs/agent', { token, body: { agentId, region: 'asia', serviceAccountJson } })
    if (saved.status !== 200) throw new Error(`connect failed: ${saved.text}`)
    const hook = saved.json.webhookPath as string, clientToken = saved.json.clientToken as string
    await call('POST', hook, { body: { clientToken, secret: 's' }, headers: { 'X-Goog-Webhook-Type': 'verification' } })
    return { hook, clientToken, serviceAccountJson }
  }

  /** What Google does: POST a signed event to the agent's webhook address. */
  const envelope = (payload: unknown) => ({ message: { data: Buffer.from(JSON.stringify(payload)).toString('base64') } })
  async function deliver(hook: string, clientToken: string, payload: unknown, type?: string) {
    const body = envelope(payload)
    const sig = createHmac('sha512', clientToken).update(Buffer.from(body.message.data, 'base64')).digest('base64')
    return call('POST', hook, { body, headers: { 'X-Goog-Signature': sig, ...(type ? { 'X-Goog-Webhook-Type': type } : {}) } })
  }

  /** Listens to the live stream like the dashboard does; `events` fills as frames arrive. */
  async function openStream(token: string) {
    const ctl = new AbortController(), events: { type: string; [k: string]: any }[] = []
    const res = await fetch(`${base}/api/rcs/stream`, { headers: { Authorization: `Bearer ${token}` }, signal: ctl.signal })
    ;(async () => {
      const reader = res.body!.getReader(), dec = new TextDecoder()
      let buf = ''
      try {
        for (;;) {
          const { done, value } = await reader.read(); if (done) break
          buf += dec.decode(value, { stream: true })
          for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
            const data = buf.slice(0, i).split('\n').find((l) => l.startsWith('data: ')); buf = buf.slice(i + 2)
            if (data) events.push(JSON.parse(data.slice(6)))
          }
        }
      } catch { /* closed */ }
    })()
    return { status: res.status, contentType: res.headers.get('content-type'), events, close: () => ctl.abort() }
  }

  return {
    base, call, signIn, google, toGoogle, outside, clock, jobs, memory, service: rcsService, deps: rcsDeps, repo: rcsRepository, connectAgent, deliver, openStream,
    close: () => { server.close() },
  }
}
export type Harness = Awaited<ReturnType<typeof boot>>
