// Run: npx tsx scripts/botConfigAuth.check.ts  (from backend/) — who may read and change a bot's config.
// The real app over HTTP; only Postgres (the two repositories) and Redis are replaced.
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { Redis } from 'ioredis'

Object.assign(process.env, {
  NODE_ENV: 'test', LOG_LEVEL: 'fatal', DATABASE_URL: 'postgres://x:x@127.0.0.1:1/x', REDIS_URL: 'redis://127.0.0.1:1',
  WA_PHONE_NUMBER_ID: '1', WA_BUSINESS_ACCOUNT_ID: '1', WA_GRAPH_API_VERSION: 'v20.0', WA_ACCESS_TOKEN: 'x', WA_APP_SECRET: 'x',
  WA_WEBHOOK_VERIFY_TOKEN: 'x', IG_APP_ID: 'x', IG_APP_SECRET: 'x', IG_REDIRECT_URI: 'http://localhost/cb',
  DASHBOARD_SESSION_SECRET: 'check-only-secret-check-only-secret',
})

const listeners: Redis[] = []
Object.assign(Redis.prototype, {
  connect: async () => {},
  subscribe: async function (this: Redis) { listeners.push(this) },
  publish: async (channel: string, message: string) => { listeners.forEach((l) => l.emit('message', channel, message)) },
})

const { createApp } = await import('../src/app.js')
const { botRepository } = await import('../src/db/repositories/botRepository.js')
const { clientUserRepository } = await import('../src/db/repositories/clientUserRepository.js')
const { hashPassword, signSession } = await import('../src/billing/admin.js')

const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222'
const secretFields = { url: 'https://hooks.example/SECRET-URL', note: 'SECRET-NOTE', ai: 'SECRET-AI' }
const flows = [{ id: 'f', graph: { nodes: [
  { type: 'webhook', data: { name: 'w', method: 'POST', url: secretFields.url } },
  { type: 'notify', data: { note: secretFields.note } },
  { type: 'crm', data: { note: secretFields.note } },
  { type: 'quick_automation', data: { message: 'hello', aiInstructions: secretFields.ai } },
  { type: 'show_article', data: { articleUrl: 'https://shop.example/help' } },
] } }]
const bot = (n: string, clientId: string) => ({ id: n, bot_number: n, client_id: clientId, name: 'Bot', channel: 'webchat', config: { appearance: { color: '#111111' }, flows }, config_version: 1 })
const bots = new Map([['1', bot('1', A)], ['2', bot('2', B)]])
Object.assign(botRepository, {
  findByNumber: async (n: string) => bots.get(n) ?? null,
  findOrCreateCurrent: async (clientId: string) => [...bots.values()].find((b) => b.client_id === clientId),
  listForClient: async (clientId: string) => [...bots.values()].filter((b) => b.client_id === clientId),
  create: async ({ clientId }: { clientId: string }) => bot('3', clientId),
  updateConfig: async (n: string, patch: object) => {
    const b = bots.get(n)
    if (b) { Object.assign(b.config, patch); b.config_version++ }
    return b ?? null
  },
})
const passwordHash = await hashPassword('right-password')
const users = new Map([['a@x.com', { email: 'a@x.com', name: 'A', clientId: A, company: 'A Co', passwordHash }]])
clientUserRepository.findByEmail = async (email) => users.get(email) ?? null

const server = createApp().listen(0)
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`
const call = async (method: string, path: string, { token, body }: { token?: string; body?: unknown } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, headers: res.headers, text, json: text.startsWith('{') ? JSON.parse(text) : null }
}
const noSecrets = (text: string, what: string) => assert.ok(!/SECRET-/.test(text), `${what} leaked a private field`)

// sign-in
assert.equal((await call('POST', '/auth/login', { body: { email: 'a@x.com', password: 'wrong' } })).status, 401)
assert.equal((await call('POST', '/auth/login', { body: { email: 'nobody@x.com', password: 'right-password' } })).status, 401)
assert.equal((await call('POST', '/auth/login', { body: {} })).status, 400)
const login = await call('POST', '/auth/login', { body: { email: ' A@X.com ', password: 'right-password' } })
assert.equal(login.status, 200); assert.equal(login.json.user.clientId, A); assert.ok(!login.text.includes('scrypt'))
const token: string = login.json.token

// refused: no session, forged, expired, signed with another key, removed account
const patch = { appearance: { color: '#ff0000' } }
const expired = signSession(process.env.DASHBOARD_SESSION_SECRET!, 'a@x.com', Math.floor(Date.now() / 1000) - 100_000)
const foreignKey = signSession('some-other-key', 'a@x.com', Math.floor(Date.now() / 1000))
const ghost = signSession(process.env.DASHBOARD_SESSION_SECRET!, 'removed@x.com', Math.floor(Date.now() / 1000))
for (const t of [undefined, 'junk', `${token}x`, expired, foreignKey, ghost]) {
  assert.equal((await call('PATCH', '/bots/1/config', { token: t, body: patch })).status, 401, `PATCH with ${t ?? 'no token'}`)
  if (t) assert.equal((await call('GET', '/bots/1/config', { token: t })).status, 401, 'a bad session gets no public copy')
}
// refused: another client's bot, account or list
assert.equal((await call('PATCH', '/bots/2/config', { token, body: patch })).status, 403)
assert.equal((await call('GET', '/bots/2/config', { token })).status, 403)
assert.equal((await call('GET', `/clients/${B}/bots`, { token })).status, 403)
assert.equal((await call('GET', `/clients/${A}/bots`)).status, 401)
assert.equal((await call('GET', '/bots/current')).status, 401)
assert.equal((await call('POST', '/bots', { body: { clientId: A, name: 'x' } })).status, 401)
assert.equal(bots.get('1')!.config.appearance.color, '#111111'); assert.equal(bots.get('2')!.config_version, 1, 'nothing was written')

// the widget: public reads still work cross-origin, without the private fields
for (const path of ['/bots/1/config', '/bots/1']) {
  const r = await call('GET', path)
  assert.equal(r.status, 200); noSecrets(r.text, path)
  assert.equal(r.json.config.appearance.color, '#111111')
  assert.equal(r.json.config.flows[0].graph.nodes[3].data.message, 'hello')
  assert.equal(r.json.config.flows[0].graph.nodes[4].data.articleUrl, 'https://shop.example/help')
}
assert.equal((await call('GET', '/bots/1/config')).headers.get('access-control-allow-origin'), '*')
const preflight = await call('OPTIONS', '/bots/1/config')
assert.match(preflight.headers.get('access-control-allow-headers')!, /Authorization/)

// the live stream: current config first, then the change, neither with private fields
const stop = new AbortController()
const stream = await fetch(`${base}/bots/1/events`, { signal: stop.signal })
assert.equal(stream.headers.get('access-control-allow-origin'), '*')
const reader = stream.body!.getReader()
let seen = ''
const until = async (needle: string) => { while (!seen.includes(needle)) seen += new TextDecoder().decode((await reader.read()).value) }
await until('#111111')

// allowed: the owner reads everything, saves, and the widget hears about it
const own = await call('GET', '/bots/1/config', { token })
assert.equal(own.status, 200); assert.ok(own.text.includes(secretFields.url) && own.text.includes(secretFields.ai))
assert.equal(own.headers.get('cache-control'), 'no-store')
assert.equal((await call('PATCH', '/bots/1/config', { token, body: patch })).status, 200)
await until('#ff0000')
noSecrets(seen, 'the live stream')
assert.deepEqual(bots.get('1')!.config.flows, flows, 'stripping the public copy must not touch what is stored')
assert.equal((await call('PATCH', '/bots/99/config', { token, body: patch })).status, 404)
assert.equal((await call('GET', '/bots/current', { token })).json.botNumber, '1')
assert.equal((await call('GET', `/clients/${A}/bots`, { token })).status, 200)
assert.equal((await call('POST', '/bots', { token, body: { clientId: B, name: 'x' } })).json.clientId, A, 'the client comes from the session, not the body')

// repeated wrong passwords lock the email, even for the right one
for (let i = 0; i < 5; i++) await call('POST', '/auth/login', { body: { email: 'a@x.com', password: 'wrong' } })
assert.equal((await call('POST', '/auth/login', { body: { email: 'a@x.com', password: 'right-password' } })).status, 429)

stop.abort()
console.log('bot config auth: all checks passed')
process.exit(0)
