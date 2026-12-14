// Run: npx tsx scripts/rcsRoutes.check.ts  (from backend/) — connecting an agent, Google's webhook, STOP and test messages, over HTTP.
// The real app; Postgres, Redis and Google are stand-ins (scripts/support/rcsHarness.ts).
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { boot } from './support/rcsHarness.js'

const h = await boot()
const { call, google, toGoogle } = h
const a = await h.signIn('a@x.com'), b = await h.signIn('b@x.com')
const { DEFAULT_STOP_REPLY } = await import('../src/rcs/message.js')

/* ── refused without a sign-in ── */
for (const [m, p] of [['GET', '/api/rcs/agent'], ['PUT', '/api/rcs/agent'], ['DELETE', '/api/rcs/agent'], ['POST', '/api/rcs/test-message']] as const) {
  for (const token of [undefined, `${a}x`]) assert.equal((await call(m, p, { token, body: {} })).status, 401, `${m} ${p}`)
}
assert.deepEqual((await call('GET', '/api/rcs/agent', { token: a })).json, { connected: false })

/* ── connecting an agent ── */
const keyJson = (await (async () => { const { generateKeyPairSync } = await import('node:crypto'); const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }); return JSON.stringify({ type: 'service_account', client_email: 'rbm@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }) })())
const put = (body: object, token = a) => call('PUT', '/api/rcs/agent', { token, body })
assert.equal((await put({ agentId: 'x', region: 'asia', serviceAccountJson: keyJson })).status, 400, 'agent id too short')
assert.equal((await put({ agentId: 'brand_x@rbm.goog', region: 'mars', serviceAccountJson: keyJson })).status, 400)
assert.match((await put({ agentId: 'brand_x@rbm.goog', region: 'asia', serviceAccountJson: 'x'.repeat(60) })).json.message, /not a valid key file/)
assert.match((await put({ agentId: 'brand_x@rbm.goog', region: 'asia', serviceAccountJson: JSON.stringify({ type: 'authorized_user', x: 'y'.repeat(60) }) })).json.message, /not a service account key/)
google.keyOk = false
const refused = await put({ agentId: 'brand_x@rbm.goog', region: 'asia', serviceAccountJson: keyJson })
assert.equal(refused.status, 400); assert.equal(refused.json.error, 'key_rejected'); assert.equal(await h.repo.getAgent('default'), null, 'a key Google refuses is not stored')
google.keyOk = true
const saved = await put({ agentId: 'brand_x@rbm.goog', region: 'asia', serviceAccountJson: keyJson })
assert.equal(saved.status, 200); assert.equal(saved.json.connected, true); assert.match(saved.json.clientToken, /^[0-9a-f]{48}$/)
assert.match(saved.json.webhookPath, /^\/api\/rcs\/webhook\/[A-Za-z0-9_-]{24}$/); assert.equal(saved.json.webhookVerified, false)
assert.equal(saved.text.includes('PRIVATE KEY'), false, 'the key never comes back')
const row = (await h.repo.getAgent('default'))!
assert.equal(row.key_enc.includes('PRIVATE KEY'), false, 'the key is stored encrypted'); assert.equal(row.client_token_enc.includes(saved.json.clientToken), false)
const status = (await call('GET', '/api/rcs/agent', { token: a })).json
assert.equal(status.connected, true); assert.equal('clientToken' in status, false); assert.equal(status.clientEmail, 'rbm@proj.iam.gserviceaccount.com')
assert.deepEqual((await call('GET', '/api/rcs/agent', { token: b })).json, { connected: false }, 'another client sees nothing of it')
const hook = saved.json.webhookPath as string, token = saved.json.clientToken as string

/* ── Google's webhook ── */
const hookCall = (body: unknown, headers: Record<string, string> = {}, path = hook) => call('POST', path, { body, headers })
assert.equal((await hookCall({}, {}, '/api/rcs/webhook/doesNotExist')).status, 404)
assert.equal((await hookCall({ clientToken: 'wrong', secret: 's' }, { 'X-Goog-Webhook-Type': 'verification' })).status, 400)
const hs = await hookCall({ clientToken: token, secret: 'handshake-secret' }, { 'X-Goog-Webhook-Type': 'verification' })
assert.equal(hs.status, 200); assert.equal(hs.text, 'handshake-secret'); assert.notEqual((await h.repo.getAgent('default'))!.webhook_verified_at, null)
assert.equal((await call('GET', '/api/rcs/agent', { token: a })).json.webhookVerified, true)

const deliver = (payload: unknown, key = token) => h.deliver(hook, key, payload)
const envelope = (payload: unknown) => ({ message: { data: Buffer.from(JSON.stringify(payload)).toString('base64') } })
const me = '+919876543210'
assert.equal((await hookCall(envelope({ senderPhoneNumber: me, messageId: 'u1', text: 'hi' }))).status, 401, 'no signature')
assert.equal((await deliver({ senderPhoneNumber: me, messageId: 'u1', text: 'hi' }, 'wrong-token')).status, 401, 'wrong signature')
assert.equal((await hookCall({ nothing: true })).status, 401)
assert.deepEqual((await h.repo.listChats('default')), [], 'nothing refused was stored')

const hi = { senderPhoneNumber: me, messageId: 'u1', sendTime: '2027-01-05T10:00:00Z', text: 'Hello' }
assert.equal((await deliver(hi)).status, 200)
assert.equal((await deliver(hi)).status, 200)
assert.equal((await h.repo.listMessages('default', me)).length, 1, 'Google may send an event twice: it is stored once')
assert.equal((await h.repo.getContact('default', me))!.unread, 1, 'and counted once')
assert.equal(toGoogle.length, 0, 'no rule, no reply')
assert.equal((await hookCall({ message: { data: Buffer.from('not json').toString('base64') } }, { 'X-Goog-Signature': createHmac('sha512', token).update('not json').digest('base64') })).status, 200, 'unreadable but signed: acknowledged, not retried')
assert.equal((await deliver({ eventId: 'l1', newLaunchState: 'LAUNCHED', oldLaunchState: 'PENDING' }, token)).status, 200)
assert.equal((await h.repo.getAgent('default'))!.launch_state, 'LAUNCHED')
assert.equal((await h.deliver(hook, token, { eventId: 'l2', newLaunchState: 'LAUNCHED', oldLaunchState: 'PENDING' }, 'agent_callback')).status, 200)
assert.equal((await h.repo.getAgent('default'))!.launch_state, 'LAUNCHED')

/* a failure while saving is not lost: the answer is 500, so Google retries, and the retry works */
const real = h.repo.touchInbound
h.repo.touchInbound = async () => { throw new Error('database down') }
assert.equal((await deliver({ senderPhoneNumber: me, messageId: 'u9', text: 'Are you there?' })).status, 500)
h.repo.touchInbound = real
assert.equal((await deliver({ senderPhoneNumber: me, messageId: 'u9', text: 'Are you there?' })).status, 200)
assert.equal((await h.repo.listMessages('default', me)).filter((m) => m.message_id === 'u9').length, 1)

/* ── STOP ── */
assert.equal((await deliver({ senderPhoneNumber: me, messageId: 'u2', text: ' stop ' })).status, 200)
assert.equal(await h.repo.isOptedOut('default', me), true)
const confirmation = toGoogle.find((g) => g.kind === 'message')!
assert.equal(confirmation.body.contentMessage.text, DEFAULT_STOP_REPLY); assert.equal(confirmation.body.messageTrafficType, 'ACKNOWLEDGEMENT')
assert.match(confirmation.url, /^https:\/\/asia-rcsbusinessmessaging\.googleapis\.com\/v1\/phones\/%2B919876543210\/agentMessages\?messageId=/)
assert.equal((await h.repo.listMessages('default', me)).at(-1)!.source, 'stop_reply', 'the confirmation is kept in the chat')
assert.equal((await deliver({ senderPhoneNumber: '+919000000000', eventType: 'UNSUBSCRIBE', eventId: 'x1' })).status, 200); assert.equal(await h.repo.isOptedOut('default', '+919000000000'), true)
assert.equal((await deliver({ senderPhoneNumber: '+919000000000', eventType: 'SUBSCRIBE', eventId: 'x2' })).status, 200); assert.equal(await h.repo.isOptedOut('default', '+919000000000'), false)
assert.equal((await deliver({ senderPhoneNumber: '+919111111111', messageId: 'u3', text: 'please stop calling' })).status, 200); assert.equal(await h.repo.isOptedOut('default', '+919111111111'), false, 'only the word STOP counts')
assert.equal((await deliver({ senderPhoneNumber: me, messageId: 'u4', text: 'START' })).status, 200); assert.equal(await h.repo.isOptedOut('default', me), false, 'START brings them back')

/* ── test message ── */
toGoogle.length = 0
const test = (phone: unknown, t = a) => call('POST', '/api/rcs/test-message', { token: t, body: { phone } })
assert.equal((await test('12345')).status, 400)
assert.equal((await test('98765 43210', b)).status, 409, 'another client has no agent')
assert.equal((await h.deliver(hook, token, { senderPhoneNumber: '+919777777777', messageId: 'u5', text: 'STOP' })).status, 200)
assert.equal((await test('97777 77777')).status, 409, 'that person wrote STOP')
toGoogle.length = 0
const ok = await test('98123 45678')
assert.equal(ok.status, 200); assert.equal(ok.json.sent, true); assert.match(ok.json.messageId, /^[0-9a-f-]{36}$/)
assert.deepEqual(toGoogle.map((g) => g.kind), ['capabilities', 'message'])
assert.equal(toGoogle[1]!.body.messageTrafficType, 'TRANSACTION')
google.unreachable.add('+919812345678'); assert.equal((await test('98123 45678')).json.reachable, false); google.unreachable.clear()
google.forbidden.add('+919812345678'); const denied = await test('98123 45678'); assert.equal(denied.status, 502); assert.match(denied.json.message, /invite this phone as a tester/); google.forbidden.clear()
assert.equal((await test('98123 45678')).status, 200, 'the fifth is still allowed')
assert.equal((await test('98123 45678')).status, 429, 'five test messages a minute')

/* ── disconnecting ── */
assert.deepEqual((await call('DELETE', '/api/rcs/agent', { token: a })).json, { connected: false }); assert.equal(await h.repo.getAgent('default'), null)
assert.equal((await hookCall({ clientToken: token, secret: 's' }, { 'X-Goog-Webhook-Type': 'verification' })).status, 404, 'the old webhook address stops working')
assert.deepEqual(h.outside, [], 'nothing left the machine except to the faked Google')

h.close()
console.log('rcs routes: ok')
process.exit(0)
