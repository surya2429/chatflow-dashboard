// Run: npx tsx scripts/rcsRoutes.check.ts  (from backend/) — the RCS routes over HTTP: sign-in, the stored key, Google's webhook, STOP, test messages.
// The real app; Postgres (the repositories), Redis and every outside call (Google) are replaced.
import assert from 'node:assert/strict'
import { createHmac, generateKeyPairSync } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { Redis } from 'ioredis'

Object.assign(process.env, {
  NODE_ENV: 'test', LOG_LEVEL: 'fatal', DATABASE_URL: 'postgres://x:x@127.0.0.1:1/x', REDIS_URL: 'redis://127.0.0.1:1',
  WA_PHONE_NUMBER_ID: '1', WA_BUSINESS_ACCOUNT_ID: '1', WA_GRAPH_API_VERSION: 'v20.0', WA_ACCESS_TOKEN: 'server-token', WA_APP_SECRET: 'x',
  WA_WEBHOOK_VERIFY_TOKEN: 'x', IG_APP_ID: 'x', IG_APP_SECRET: 'x', IG_REDIRECT_URI: 'http://localhost/cb',
  DASHBOARD_SESSION_SECRET: 'check-only-secret-check-only-secret', AI_SETTINGS_SECRET: 'check-only-encryption-secret',
})
Object.assign(Redis.prototype, { connect: async () => {}, subscribe: async () => {}, publish: async () => {} })

/* ── Google, faked: the token endpoint and the RBM API ── */
const google = { keyOk: true, capabilities: 200, send: 200 }
const toGoogle: { url: string; body: any }[] = []
const realFetch = globalThis.fetch
const outside: string[] = []
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = String(input)
  if (url.startsWith('http://127.0.0.1:')) return realFetch(input, init)
  if (url.startsWith('https://oauth2.googleapis.com')) return new Response(JSON.stringify(google.keyOk ? { access_token: 't', expires_in: 3600 } : { error: 'invalid_grant' }), { status: google.keyOk ? 200 : 400 })
  if (url.includes('rcsbusinessmessaging.googleapis.com')) {
    toGoogle.push({ url, body: typeof init.body === 'string' ? JSON.parse(init.body) : null })
    const status = url.includes('/capabilities') ? google.capabilities : google.send
    return new Response(JSON.stringify(status === 200 ? { features: ['RICHCARD_STANDALONE'] } : { error: { message: 'refused' } }), { status })
  }
  outside.push(url); return new Response('{}')
}) as typeof fetch

const { createApp } = await import('../src/app.js')
const { hashPassword } = await import('../src/billing/admin.js')
const { FIRST_CLIENT_ID: A } = await import('../src/auth/clientAuth.js')
const { clientUserRepository } = await import('../src/db/repositories/clientUserRepository.js')
const { rcsRepository } = await import('../src/db/repositories/rcsRepository.js')
const { DEFAULT_STOP_REPLY } = await import('../src/rcs/message.js')
const B = '22222222-2222-2222-2222-222222222222'

/* ── stand-ins for Postgres ── */
const passwordHash = await hashPassword('right-password')
const users = new Map([['a@x.com', A], ['b@x.com', B]].map(([email, clientId]) => [email!, { email: email!, name: email!, clientId: clientId!, company: 'Co', passwordHash }]))
clientUserRepository.findByEmail = async (email) => users.get(email) ?? null
const agents = new Map<string, any>(), events = new Map<string, string>(), stopped = new Set<string>()
Object.assign(rcsRepository, {
  getAgent: async (ws: string) => agents.get(ws) ?? null,
  getAgentByHook: async (h: string) => [...agents.values()].find((a) => a.hook_id === h) ?? null,
  saveAgent: async (a: any) => { const row = { ...a, launch_state: 'UNKNOWN', webhook_verified_at: null, connected_at: new Date() }; agents.set(a.workspace_id, row); return row },
  markVerified: async (ws: string) => { agents.get(ws).webhook_verified_at = new Date() },
  setLaunchState: async (ws: string, s: string) => { agents.get(ws).launch_state = s },
  removeAgent: async (ws: string) => { agents.delete(ws) },
  recordEvent: async (ws: string, id: string, kind: string, phone: string) => { const k = `${ws}|${id}|${kind}`; if (events.has(k)) return false; events.set(k, phone); return true },
  setOptOut: async (ws: string, phone: string, on: boolean) => { on ? stopped.add(`${ws}|${phone}`) : stopped.delete(`${ws}|${phone}`) },
  isOptedOut: async (ws: string, phone: string) => stopped.has(`${ws}|${phone}`),
})

const server = createApp().listen(0)
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
async function call(method: string, path: string, { token, body, headers }: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined || method === 'GET' ? undefined : JSON.stringify(body) })
  const text = await res.text()
  return { status: res.status, text, json: text.startsWith('{') ? JSON.parse(text) : null }
}
const signIn = async (email: string) => (await call('POST', '/api/auth/login', { body: { email, password: 'right-password' } })).json.token as string
const a = await signIn('a@x.com'), b = await signIn('b@x.com')

/* ── refused without a sign-in ── */
for (const [m, p] of [['GET', '/api/rcs/agent'], ['PUT', '/api/rcs/agent'], ['DELETE', '/api/rcs/agent'], ['POST', '/api/rcs/test-message']] as const) {
  for (const token of [undefined, `${a}x`]) assert.equal((await call(m, p, { token, body: {} })).status, 401, `${m} ${p}`)
}
assert.deepEqual((await call('GET', '/api/rcs/agent', { token: a })).json, { connected: false })

/* ── connecting an agent ── */
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const keyJson = JSON.stringify({ type: 'service_account', client_email: 'rbm@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) })
const put = (body: object, token = a) => call('PUT', '/api/rcs/agent', { token, body })
assert.equal((await put({ agentId: 'x', region: 'asia', serviceAccountJson: keyJson })).status, 400, 'agent id too short')
assert.equal((await put({ agentId: 'brand_x@rbm.goog', region: 'mars', serviceAccountJson: keyJson })).status, 400)
assert.match((await put({ agentId: 'brand_x@rbm.goog', region: 'asia', serviceAccountJson: 'x'.repeat(60) })).json.message, /not a valid key file/)
assert.match((await put({ agentId: 'brand_x@rbm.goog', region: 'asia', serviceAccountJson: JSON.stringify({ type: 'authorized_user', x: 'y'.repeat(60) }) })).json.message, /not a service account key/)
google.keyOk = false
const refused = await put({ agentId: 'brand_x@rbm.goog', region: 'asia', serviceAccountJson: keyJson })
assert.equal(refused.status, 400); assert.equal(refused.json.error, 'key_rejected'); assert.equal(agents.size, 0, 'a key Google refuses is not stored')
google.keyOk = true
const saved = await put({ agentId: 'brand_x@rbm.goog', region: 'asia', serviceAccountJson: keyJson })
assert.equal(saved.status, 200); assert.equal(saved.json.connected, true); assert.match(saved.json.clientToken, /^[0-9a-f]{48}$/)
assert.match(saved.json.webhookPath, /^\/api\/rcs\/webhook\/[A-Za-z0-9_-]{24}$/); assert.equal(saved.json.webhookVerified, false)
assert.equal(saved.text.includes('PRIVATE KEY'), false, 'the key never comes back')
const row = agents.get('default'); assert.equal(row.key_enc.includes('PRIVATE KEY'), false, 'the key is stored encrypted'); assert.equal(row.client_token_enc.includes(saved.json.clientToken), false)
const status = (await call('GET', '/api/rcs/agent', { token: a })).json
assert.equal(status.connected, true); assert.equal('clientToken' in status, false); assert.equal(status.clientEmail, 'rbm@proj.iam.gserviceaccount.com')
assert.deepEqual((await call('GET', '/api/rcs/agent', { token: b })).json, { connected: false }, 'another client sees nothing of it')
const hook = saved.json.webhookPath as string, token = saved.json.clientToken as string

/* ── Google's webhook ── */
const hookCall = (body: unknown, headers: Record<string, string> = {}, path = hook) => call('POST', path, { body, headers })
assert.equal((await hookCall({}, {}, '/api/rcs/webhook/doesNotExist')).status, 404)
assert.equal((await hookCall({ clientToken: 'wrong', secret: 's' }, { 'X-Goog-Webhook-Type': 'verification' })).status, 400)
const hs = await hookCall({ clientToken: token, secret: 'handshake-secret' }, { 'X-Goog-Webhook-Type': 'verification' })
assert.equal(hs.status, 200); assert.equal(hs.text, 'handshake-secret'); assert.equal(agents.get('default').webhook_verified_at !== null, true)
assert.equal((await call('GET', '/api/rcs/agent', { token: a })).json.webhookVerified, true)

const envelope = (payload: unknown) => ({ message: { data: Buffer.from(JSON.stringify(payload)).toString('base64') } })
const signed = (payload: unknown, key = token) => { const body = envelope(payload); return { body, headers: { 'X-Goog-Signature': createHmac('sha512', key).update(Buffer.from(body.message.data, 'base64')).digest('base64') } } }
const deliver = (payload: unknown, key = token) => { const s = signed(payload, key); return hookCall(s.body, s.headers) }
assert.equal((await hookCall(envelope({ senderPhoneNumber: '+919876543210', messageId: 'u1', text: 'hi' }))).status, 401, 'no signature')
assert.equal((await deliver({ senderPhoneNumber: '+919876543210', messageId: 'u1', text: 'hi' }, 'wrong-token')).status, 401, 'wrong signature')
assert.equal((await hookCall({ nothing: true })).status, 401)
assert.equal(events.size, 0, 'nothing refused was stored')

const hi = { senderPhoneNumber: '+919876543210', messageId: 'u1', sendTime: '2027-01-05T10:00:00Z', text: 'Hello' }
assert.equal((await deliver(hi)).status, 200); assert.equal(events.size, 1)
assert.equal((await deliver(hi)).status, 200); assert.equal(events.size, 1, 'Google may send an event twice: it is stored once')
assert.equal(stopped.size, 0); assert.equal(toGoogle.length, 0)
assert.equal((await deliver({ senderPhoneNumber: '+919876543210', eventType: 'DELIVERED', eventId: 'd1', messageId: 'out1' })).status, 200); assert.equal(events.size, 2)
assert.equal((await deliver({ senderPhoneNumber: '+919876543210', eventType: 'READ', eventId: 'r1', messageId: 'out1' })).status, 200); assert.equal(events.size, 3)
assert.equal((await hookCall({ message: { data: Buffer.from('not json').toString('base64') } }, { 'X-Goog-Signature': createHmac('sha512', token).update('not json').digest('base64') })).status, 200, 'unreadable but signed: acknowledged, not retried')
assert.equal((await deliver({ eventId: 'l1', newLaunchState: 'LAUNCHED', oldLaunchState: 'PENDING' })).status, 200); assert.equal(agents.get('default').launch_state, 'LAUNCHED')

// STOP: no more messages, one confirmation
assert.equal((await deliver({ senderPhoneNumber: '+919876543210', messageId: 'u2', text: ' stop ' })).status, 200)
assert.equal(stopped.has('default|+919876543210'), true)
await new Promise((r) => setTimeout(r, 50))
const confirmation = toGoogle.find((g) => g.url.includes('/agentMessages'))!
assert.equal(confirmation.body.contentMessage.text, DEFAULT_STOP_REPLY); assert.equal(confirmation.body.messageTrafficType, 'ACKNOWLEDGEMENT')
assert.match(confirmation.url, /^https:\/\/asia-rcsbusinessmessaging\.googleapis\.com\/v1\/phones\/%2B919876543210\/agentMessages\?messageId=/)
assert.equal((await deliver({ senderPhoneNumber: '+919000000000', eventType: 'UNSUBSCRIBE', eventId: 'x1' })).status, 200); assert.equal(stopped.has('default|+919000000000'), true)
assert.equal((await deliver({ senderPhoneNumber: '+919000000000', eventType: 'SUBSCRIBE', eventId: 'x2' })).status, 200); assert.equal(stopped.has('default|+919000000000'), false)
assert.equal((await deliver({ senderPhoneNumber: '+919111111111', messageId: 'u3', text: 'please stop calling' })).status, 200); assert.equal(stopped.has('default|+919111111111'), false, 'only the word STOP counts')

/* ── test message ── */
toGoogle.length = 0
const test = (phone: unknown, token = a) => call('POST', '/api/rcs/test-message', { token, body: { phone } })
assert.equal((await test('12345')).status, 400)
assert.equal((await test('98765 43210', b)).status, 409, 'another client has no agent')
assert.equal((await test('+919876543210')).status, 409, 'that person wrote STOP')
const ok = await test('98123 45678')
assert.equal(ok.status, 200); assert.equal(ok.json.sent, true); assert.match(ok.json.messageId, /^[0-9a-f-]{36}$/)
assert.deepEqual(toGoogle.map((g) => g.url.includes('/capabilities') ? 'check' : 'send'), ['check', 'send'])
assert.equal(toGoogle[1]!.body.messageTrafficType, 'TRANSACTION')
google.capabilities = 404; assert.deepEqual((await test('98123 45678')).json.reachable, false); google.capabilities = 200
google.send = 403; const denied = await test('98123 45678'); assert.equal(denied.status, 502); assert.match(denied.json.message, /invite this phone as a tester/); google.send = 200
assert.equal((await test('98123 45678')).status, 200, 'the fifth is still allowed')
assert.equal((await test('98123 45678')).status, 429, 'five test messages a minute')

/* ── disconnecting ── */
assert.deepEqual((await call('DELETE', '/api/rcs/agent', { token: a })).json, { connected: false }); assert.equal(agents.size, 0)
assert.equal((await hookCall({ clientToken: token, secret: 's' }, { 'X-Goog-Webhook-Type': 'verification' })).status, 404, 'the old webhook address stops working')
assert.deepEqual(outside, [], 'nothing left the machine except to the faked Google')

server.close()
console.log('rcs routes: ok')
process.exit(0)
