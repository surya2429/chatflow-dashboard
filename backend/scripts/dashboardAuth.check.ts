// Run: npx tsx scripts/dashboardAuth.check.ts  (from backend/) — which dashboard APIs need a sign-in, and that each answers
// only for the signed-in account's client. The real app over HTTP; Postgres (the repositories) and Redis are replaced.
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { Redis } from 'ioredis'

Object.assign(process.env, {
  NODE_ENV: 'test', LOG_LEVEL: 'fatal', DATABASE_URL: 'postgres://x:x@127.0.0.1:1/x', REDIS_URL: 'redis://127.0.0.1:1',
  WA_PHONE_NUMBER_ID: '1', WA_BUSINESS_ACCOUNT_ID: '1', WA_GRAPH_API_VERSION: 'v20.0', WA_ACCESS_TOKEN: 'server-token', WA_APP_SECRET: 'x',
  WA_WEBHOOK_VERIFY_TOKEN: 'x', IG_APP_ID: 'x', IG_APP_SECRET: 'x', IG_REDIRECT_URI: 'http://localhost/cb',
  DASHBOARD_SESSION_SECRET: 'check-only-secret-check-only-secret',
  META_AD_ACCOUNT_ID: '5', META_PAGE_ID: '7', RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 'y', RAZORPAY_WEBHOOK_SECRET: 'z',
  BILLING_ADMIN_EMAIL: 'owner@smatbot.test', BILLING_ADMIN_PASSWORD: 'check-only-password', BILLING_USAGE_KEY: 'check-only-usage-key',
})
Object.assign(Redis.prototype, { connect: async () => {}, subscribe: async () => {}, publish: async () => {} })

// no request in this check may leave the machine
const realFetch = globalThis.fetch
const outside: string[] = []
globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
  if (String(input).startsWith('http://127.0.0.1:')) return realFetch(input, init)
  outside.push(String(input))
  return Promise.resolve(new Response(JSON.stringify({ data: [] }), { headers: { 'Content-Type': 'application/json' } }))
}) as typeof fetch

const repo = async <T>(file: string, name: string) => ((await import(`../src/db/repositories/${file}.js`)) as Record<string, T>)[name]!
const { createApp } = await import('../src/app.js')
const { hashPassword } = await import('../src/billing/admin.js')
const { FIRST_CLIENT_ID: A } = await import('../src/auth/clientAuth.js')
const B = '22222222-2222-2222-2222-222222222222'

/* ── stand-ins for Postgres ── */
const { clientUserRepository } = await import('../src/db/repositories/clientUserRepository.js')
const passwordHash = await hashPassword('right-password')
const users = new Map([['a@x.com', A], ['b@x.com', B]].map(([email, clientId]) => [email!, { email: email!, name: email!, clientId: clientId!, company: 'Co', passwordHash }]))
clientUserRepository.findByEmail = async (email) => users.get(email) ?? null

const profile = (name: string) => ({ legalName: name, contactName: name, email: 'p@x.com', phone: '9876543210', address: { line1: '1', city: 'Hyderabad', stateCode: '36', pincode: '500034' } })
const records = new Map<string, any>(['default', B, 'acme'].map((ws) => [ws, { workspaceId: ws, plan: null, period: null, mode: null, status: 'none', cancelAtCycleEnd: false, payments: [], updatedAt: 1, profile: profile(`Billed ${ws}`) }]))
const docs = new Map<string, unknown>()
const { pgBillingStore } = await import('../src/billing/pgStore.js')
Object.assign(pgBillingStore, {
  get: async (ws: string) => structuredClone(records.get(ws) ?? null),
  put: async (r: { workspaceId: string }) => { records.set(r.workspaceId, r) },
  list: async () => [...records.values()],
  getDoc: async (k: string) => docs.get(k) ?? null,
  putDoc: async (k: string, v: unknown) => { docs.set(k, v) },
  listActiveDunning: async () => [], listTokenAutopay: async () => [], findBySubscription: async () => null, usage: async () => [], addUsage: async () => {},
})
const asked: string[] = []
Object.assign(await repo<object>('aiSettingsRepository', 'aiSettingsRepository'), { load: async (ws: string) => { asked.push(`ai ${ws}`); return null }, remove: async (ws: string) => { asked.push(`ai-remove ${ws}`) } })
Object.assign(await repo<object>('ctwaConnectionRepository', 'ctwaConnectionRepository'), { load: async (ws: string) => { asked.push(`fb ${ws}`); return null } })
Object.assign(await repo<object>('ctwaRepository', 'ctwaRepository'), { listLeads: async () => [{ contactName: 'FIRST-CLIENT-LEAD', events: [] }] })
const uploads: string[] = []
Object.assign(await repo<object>('mediaRepository', 'mediaRepository'), { put: async (m: { botRef: string }) => { uploads.push(m.botRef) }, get: async () => ({ mime: 'image/jpeg', bytes: Buffer.alloc(20) }) })
Object.assign(await repo<object>('botRepository', 'botRepository'), { findByNumber: async (n: string) => ({ '1': { client_id: A }, '2': { client_id: B } })[n] ?? null })
const ig = new Map<string, any>([[A, { ig_user_id: 'ig-a', username: 'first_shop', connected_at: 'now', scopes: [] }]])
const disconnected: string[] = []
Object.assign(await repo<object>('instagramAccountRepository', 'instagramAccountRepository'), {
  findActive: async (c: string) => ig.get(c) ?? null,
  disconnect: async (id: string) => { disconnected.push(id) },
  upsert: async (a: { clientId: string; username: string }) => { ig.set(a.clientId, { ...a, ig_user_id: 'new' }) },
})
Object.assign(await repo<object>('campaignRepository', 'campaignRepository'), { engagement: async () => ({ sent: 1, delivered: 1, read: 1, repliedPeople: 0, linkClicks: 0, sentViaCloudApi: 0 }) })
Object.assign(await repo<object>('leadRepository', 'leadRepository'), { createDemoLead: async () => {} })
Object.assign(await repo<object>('transcriptRepository', 'transcriptRepository'), { find: async () => null })

const server = createApp().listen(0)
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
async function call(method: string, path: string, { token, body, headers, raw }: { token?: string; body?: unknown; headers?: Record<string, string>; raw?: Buffer } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': raw ? 'image/jpeg' : 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: raw ? new Uint8Array(raw) : body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, text, json: text.startsWith('{') ? JSON.parse(text) : null }
}
const signIn = async (email: string) => (await call('POST', '/api/auth/login', { body: { email, password: 'right-password' } })).json.token as string
const a = await signIn('a@x.com'), b = await signIn('b@x.com')
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(30)])

/* ── refused: no session, or a forged one ── */
const PRIVATE: [string, string][] = [
  ...['/subscription', '/profile', '/invoices', '/invoices/inv_1/view'].map((p): [string, string] => ['GET', `/api/billing${p}`]),
  ...['/checkout', '/verify', '/quote', '/cancel', '/autopay', '/change-plan', '/payment-method', '/addons/checkout', '/addons/remove', '/upgrade/quote', '/upgrade/checkout'].map((p): [string, string] => ['POST', `/api/billing${p}`]),
  ['PUT', '/api/billing/profile'],
  ['GET', '/api/ai/settings'], ['PUT', '/api/ai/settings'], ['DELETE', '/api/ai/settings'], ['POST', '/api/ai/run'],
  ['GET', '/api/whatsapp/ctwa/connect'], ['POST', '/api/whatsapp/ctwa/ads'], ['GET', '/api/whatsapp/ctwa/leads'],
  ['GET', '/api/whatsapp/catalog/status'], ['POST', '/api/whatsapp/catalog/products'],
  ['POST', '/api/webchat-media?bot=1'],
  ['GET', '/api/instagram/status'], ['GET', '/api/instagram/oauth/state'], ['POST', '/api/instagram/disconnect'],
  ['GET', '/api/whatsapp/message-links'], ['POST', '/api/whatsapp/message-links'], ['PUT', '/api/whatsapp/message-links/x'], ['DELETE', '/api/whatsapp/message-links/x'],
  ['GET', '/api/whatsapp/meta-reports?start=1&end=2'],
  ['GET', '/api/whatsapp/campaigns/11111111-1111-1111-1111-111111111111/engagement'],
]
for (const [method, path] of PRIVATE) {
  for (const token of [undefined, `${a}x`]) {
    const r = await call(method, path, { token, headers: { 'x-workspace-id': 'default' }, ...(method === 'GET' ? {} : { body: {} }) })
    assert.equal(r.status, 401, `${method} ${path} ${token ? 'with a forged session' : 'anonymous'} → ${r.status}`)
  }
}
assert.equal((await call('GET', '/api/billing/config', { token: 'junk' })).status, 401)
assert.deepEqual([asked, uploads, disconnected, outside], [[], [], [], []], 'a refused request reached no data and no outside service')

/* ── billing: the workspace comes from the sign-in, never from the request ── */
const billed = async (token: string) => (await call('GET', '/api/billing/profile', { token, headers: { 'x-workspace-id': 'acme' } })).json.profile.legalName
assert.equal(await billed(a), 'Billed default', 'the first client keeps the records made before accounts')
assert.equal(await billed(b), `Billed ${B}`)
assert.equal((await call('PUT', '/api/billing/profile', { token: b, headers: { 'x-workspace-id': 'default' }, body: {} })).status, 422)
assert.equal(records.get('default').profile.legalName, 'Billed default')
assert.equal((await call('GET', '/api/billing/subscription', { token: a })).status, 200)

// public billing: price list, webhook (signature), usage (key), the admin console's own login
assert.equal((await call('GET', '/api/billing/config')).status, 200)
assert.equal((await call('POST', '/api/billing/webhook', { body: {} })).json.error, 'invalid_signature')
assert.equal((await call('POST', '/api/billing/usage', { body: {} })).status, 401)
assert.equal((await call('POST', '/api/billing/usage', { body: {}, headers: { 'x-usage-key': 'check-only-usage-key' } })).status, 200)
assert.equal((await call('GET', '/api/billing/admin/customers', { token: a })).status, 401, 'a customer session is not a staff one')
const admin = (await call('POST', '/api/billing/admin/login', { body: { email: 'owner@smatbot.test', password: 'check-only-password' } })).json.token
assert.equal((await call('GET', '/api/billing/admin/customers', { headers: { 'x-admin-token': admin } })).status, 200)

// "log in as customer": that customer's billing, and nothing else
const { ticket } = (await call('POST', '/api/billing/admin/impersonate', { body: { workspaceId: 'acme' }, headers: { 'x-admin-token': admin } })).json
const staff = (await call('POST', '/api/billing/impersonate/redeem', { body: { ticket } })).json.session as string
assert.equal(await billed(staff), 'Billed acme')
assert.equal((await call('GET', '/api/billing/profile', { token: ticket })).status, 401, 'the 2-minute ticket is not a session')
assert.equal((await call('GET', '/api/ai/settings', { token: staff })).status, 401)
assert.equal((await call('GET', '/api/bots/current', { token: staff })).status, 401)
assert.equal((await call('POST', '/api/billing/impersonate/redeem', { body: { ticket: staff } })).status, 401)

/* ── AI, ads and catalog are keyed by the account ── */
asked.length = 0
await call('GET', '/api/ai/settings', { token: b, headers: { 'x-workspace-id': 'default' } })
await call('DELETE', '/api/ai/settings', { token: b, headers: { 'x-workspace-id': 'default' } })
await call('GET', '/api/ai/settings', { token: a })
assert.deepEqual(asked, [`ai ${B}`, `ai-remove ${B}`, 'ai default'])

// the credentials in the server settings, and the leads saved from its number, are the first client's only
assert.equal((await call('GET', '/api/whatsapp/ctwa/connect', { token: a })).json.source, 'env')
assert.equal((await call('GET', '/api/whatsapp/ctwa/connect', { token: b })).json.connected, false)
assert.ok((await call('GET', '/api/whatsapp/ctwa/leads', { token: a })).text.includes('FIRST-CLIENT-LEAD'))
const otherLeads = await call('GET', '/api/whatsapp/ctwa/leads', { token: b })
assert.equal(otherLeads.status, 200); assert.ok(!otherLeads.text.includes('FIRST-CLIENT-LEAD'))
asked.length = 0
assert.equal((await call('GET', '/api/whatsapp/catalog/status', { token: b, headers: { 'x-workspace-id': 'default' } })).status, 200)
assert.deepEqual(asked, [`fb ${B}`])

outside.length = 0
for (const path of ['/api/whatsapp/message-links', '/api/whatsapp/meta-reports?start=1&end=2']) {
  assert.deepEqual((await call('GET', path, { token: b })).json, { configured: false }, path)
}
assert.deepEqual(outside, [], "another client's request never uses the server's WhatsApp token")
assert.equal((await call('GET', '/api/whatsapp/message-links', { token: a })).json.configured, true)
assert.equal(outside.length, 1)
const campaign = '/api/whatsapp/campaigns/11111111-1111-1111-1111-111111111111/engagement'
assert.equal((await call('GET', campaign, { token: a })).status, 200)
assert.equal((await call('GET', campaign, { token: b })).status, 404)

/* ── uploads: only for the account's own bot; serving stays public ── */
assert.equal((await call('POST', '/api/webchat-media?bot=1', { token: b, raw: jpeg })).status, 403)
assert.equal((await call('POST', '/api/webchat-media?bot=9', { token: b, raw: jpeg })).status, 403)
assert.equal((await call('POST', '/api/webchat-media', { token: b, raw: jpeg })).status, 403)
assert.deepEqual(uploads, [])
assert.equal((await call('POST', '/api/webchat-media?bot=2', { token: b, raw: jpeg })).status, 201)
assert.deepEqual(uploads, ['2'])
assert.equal((await call('GET', `/api/webchat-media/${'a'.repeat(32)}.jpg`)).status, 200)

/* ── Instagram: each client its own account; the redirect back carries the signed state ── */
assert.equal((await call('GET', '/api/instagram/status', { token: a })).json.username, 'first_shop')
assert.equal((await call('GET', '/api/instagram/status', { token: b })).json.connected, false)
await call('POST', '/api/instagram/disconnect', { token: b })
assert.deepEqual(disconnected, [])
await call('POST', '/api/instagram/disconnect', { token: a })
assert.deepEqual(disconnected, ['ig-a'])
const { state } = (await call('GET', '/api/instagram/oauth/state', { token: b })).json
for (const forged of [undefined, 'junk', a, staff, `${state}x`]) {
  assert.equal((await call('POST', '/api/instagram/oauth/callback', { body: { code: 'c', state: forged } })).json.error, 'invalid_state')
}
assert.equal((await call('GET', '/api/bots/current', { token: state })).status, 401, 'the state is not a sign-in')
globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: RequestInit) => (String(input).startsWith(base) ? realFetch(input, init)
  : Promise.resolve(new Response(JSON.stringify({ access_token: 't', user_id: '9', username: 'second_shop', expires_in: 100, permissions: 'basic' }), { headers: { 'Content-Type': 'application/json' } })))) as typeof fetch
assert.equal((await call('POST', '/api/instagram/oauth/callback', { body: { code: 'c', state } })).status, 200)
assert.equal(ig.get(B).clientId, B)

/* ── still public: installed widgets, emailed links, webhooks, health ── */
assert.equal((await call('POST', '/api/leads/powered-by', { body: {} })).status, 400)       // validation, not sign-in
assert.notEqual((await call('GET', '/api/webchat/transcripts/nope')).status, 401)
assert.notEqual((await call('GET', '/r/nope')).status, 401)
assert.notEqual((await call('GET', '/webhook?hub.mode=subscribe')).status, 401)

// removing an account ends its access at once
users.delete('b@x.com')
assert.equal((await call('GET', '/api/ai/settings', { token: b })).status, 401)

console.log('dashboard auth: all checks passed')
process.exit(0)
