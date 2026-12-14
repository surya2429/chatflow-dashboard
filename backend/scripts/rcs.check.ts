// Run: npx tsx scripts/rcs.check.ts  (from backend/) — RCS messages, Google's webhook and the API client. No network, no real key.
import assert from 'node:assert/strict'
import { createHmac, createVerify, generateKeyPairSync } from 'node:crypto'
import {
  LIMITS, chooseRoute, decodePostback, inStartingHours, isStartWord, isStopWord, neededFeatures, plainText, problems, toAgentMessage, toE164,
  type Card, type Draft, type Suggestion,
} from '../src/rcs/message.js'
import { planAudience, sendCount } from '../src/rcs/campaign.js'
import { envelopeData, handshakeReply, parseEvent, signatureOk } from '../src/rcs/webhook.js'
import { createRbm, parseServiceAccount, RbmError } from '../src/rcs/client.js'

const reply = (text: string): Suggestion => ({ type: 'reply', text })
const url = (text: string, u = 'https://shop.example/offer'): Suggestion => ({ type: 'url', text, url: u })
const card = (over: Partial<Card> = {}): Card => ({ title: 'Diwali sale', description: 'Up to 40% off', suggestions: [], ...over })
const text = (t = 'Hello', suggestions: Suggestion[] = []): Draft => ({ kind: 'text', text: t, suggestions })

/* ── message limits ── */
assert.deepEqual(problems(text()), [])
assert.equal(problems(text('')).length, 1)
assert.equal(problems(text('x'.repeat(LIMITS.text))).length, 0)
assert.match(problems(text('x'.repeat(LIMITS.text + 5)))[0]!, /5 characters over/)
assert.equal(problems(text('hi', Array.from({ length: 12 }, (_, i) => reply(`b${i}`)))).length, 1, '12 buttons')
assert.equal(problems(text('hi', [reply('x'.repeat(26))])).length, 1, 'label over 25')
assert.equal(problems(text('hi', [reply('x'.repeat(25))])).length, 0)
assert.equal(problems(text('hi', [url('Open', 'tel:+911234567890')])).length, 1, 'tel: links are refused by Google')
assert.equal(problems(text('hi', [url('Open', 'http://a.com')])).length, 0)
assert.equal(problems(text('hi', [{ type: 'dial', text: 'Call', phone: '+91 98765' }])).length, 1)
assert.equal(problems(text('hi', [{ type: 'location', text: 'Map', lat: 95, lng: 10 }])).length, 1)
const ev = (start: string, end: string): Suggestion => ({ type: 'calendar', text: 'Add', title: 'Sale', start, end })
assert.equal(problems(text('hi', [ev('2027-01-05T10:00:00Z', '2027-01-05T11:00:00Z')])).length, 0)
assert.match(problems(text('hi', [ev('2027-01-05T11:00:00Z', '2027-01-05T10:00:00Z')]))[0]!, /ends before it starts/)
assert.equal(problems({ kind: 'card', card: card() }).length, 0)
assert.equal(problems({ kind: 'card', card: { suggestions: [] } }).length, 1, 'empty card')
assert.equal(problems({ kind: 'card', card: card({ title: 'x'.repeat(201) }) }).length, 1)
assert.equal(problems({ kind: 'card', card: card({ suggestions: [1, 2, 3, 4, 5].map((i) => reply(`r${i}`)) }) }).length, 1, '5 buttons on a card')
assert.equal(problems({ kind: 'card', card: card({ imageUrl: 'ftp://x/y.png' }) }).length, 1)
const many = (n: number): Draft => ({ kind: 'carousel', width: 'MEDIUM', cards: Array.from({ length: n }, () => card()) })
assert.equal(problems(many(1)).length, 1); assert.equal(problems(many(2)).length, 0); assert.equal(problems(many(10)).length, 0); assert.equal(problems(many(11)).length, 1)
assert.match(problems({ kind: 'carousel', width: 'SMALL', cards: [card(), card(), card({ suggestions: [reply('')] })] })[0]!, /Card 3, button 1/)
// 11 buttons in one message across cards: 3 cards x 4 = 12
assert.equal(problems({ kind: 'carousel', width: 'SMALL', cards: [0, 1, 2].map(() => card({ suggestions: [1, 2, 3, 4].map((i) => reply(`r${i}`)) })) }).length, 1)

/* ── the JSON Google gets ── */
const m = toAgentMessage(text('Hi', [reply('Yes'), url('Shop')]), { traffic: 'PROMOTION' })
assert.deepEqual(m.contentMessage, {
  text: 'Hi',
  suggestions: [
    { reply: { text: 'Yes', postbackData: 'WWVz' } },
    { action: { text: 'Shop', postbackData: Buffer.from('open:Shop').toString('base64'), openUrlAction: { url: 'https://shop.example/offer' } } },
  ],
})
assert.equal(m.messageTrafficType, 'PROMOTION'); assert.equal('ttl' in m, false)
assert.equal(toAgentMessage(text(), { traffic: 'AUTHENTICATION', ttlSeconds: 2 }).ttl, '6s', 'under 6 s is raised')
assert.equal(toAgentMessage(text(), { traffic: 'PROMOTION', ttlSeconds: 99 * 86400 }).ttl, `${15 * 86400}s`)
const cj = toAgentMessage({ kind: 'card', card: card({ imageUrl: 'https://i.example/a.png', mediaHeight: 'TALL', suggestions: [reply('Buy')] }) }, { traffic: 'PROMOTION' }).contentMessage as any
assert.equal(cj.richCard.standaloneCard.cardOrientation, 'VERTICAL')
assert.deepEqual(cj.richCard.standaloneCard.cardContent.media, { height: 'TALL', contentInfo: { fileUrl: 'https://i.example/a.png' } })
assert.equal(cj.richCard.standaloneCard.cardContent.suggestions.length, 1)
const car = toAgentMessage(many(3), { traffic: 'PROMOTION' }).contentMessage as any
assert.equal(car.richCard.carouselCard.cardWidth, 'MEDIUM'); assert.equal(car.richCard.carouselCard.cardContents.length, 3)
const act = toAgentMessage(text('hi', [{ type: 'calendar', text: 'Add', title: 'Sale', start: '2027-01-05T10:00:00+05:30', end: '2027-01-05T11:00:00+05:30' }]), { traffic: 'PROMOTION' }).contentMessage as any
assert.equal(act.suggestions[0].action.createCalendarEventAction.startTime, '2027-01-05T04:30:00.000Z', 'times go out in UTC')
assert.deepEqual((toAgentMessage(text('hi', [{ type: 'share_location', text: 'Share' }]), { traffic: 'PROMOTION' }).contentMessage as any).suggestions[0].action.shareLocationAction, {})
// what comes back from a button tap
for (const t of ['Yes', 'हाँ, ज़रूर', 'open:Shop', '👍 Done']) {
  const sent = ((toAgentMessage(text('x', [reply(t)]), { traffic: 'PROMOTION' }).contentMessage as any).suggestions[0].reply.postbackData) as string
  assert.equal(decodePostback(sent), t)
}
assert.equal(decodePostback('not base64!'), 'not base64!'); assert.equal(decodePostback(undefined), '')

/* ── features, route, plain text ── */
assert.deepEqual(neededFeatures(text()), [])
assert.deepEqual(neededFeatures(text('hi', [reply('a'), url('b'), url('c')])), ['ACTION_OPEN_URL'])
assert.deepEqual(neededFeatures({ kind: 'carousel', width: 'SMALL', cards: [card({ suggestions: [{ type: 'dial', text: 'Call', phone: '+911234567890' }] }), card()] }).sort(), ['ACTION_DIAL', 'RICHCARD_CAROUSEL'])
const rich: Draft = { kind: 'card', card: card({ suggestions: [url('Shop')] }) }
assert.equal(chooseRoute(rich, { reachable: true, features: ['RICHCARD_STANDALONE', 'ACTION_OPEN_URL'] }, true), 'rcs')
assert.equal(chooseRoute(rich, { reachable: true, features: ['RICHCARD_STANDALONE'] }, true), 'rcs_text')
assert.equal(chooseRoute(rich, { reachable: false, features: [] }, true), 'sms')
assert.equal(chooseRoute(rich, { reachable: false, features: [] }, false), 'none')
assert.equal(chooseRoute(text(), { reachable: true, features: [] }, false), 'rcs', 'plain text needs no feature')
assert.equal(plainText(rich), 'Diwali sale\nUp to 40% off\nShop: https://shop.example/offer')
assert.equal(plainText(text('Hi', [url('Site', 'https://a.com'), reply('Yes')])), 'Hi\nSite: https://a.com')

/* ── hours, words, numbers ── */
const ist = (h: number, min = 0) => new Date(Date.UTC(2027, 0, 5, h, min) - 330 * 60_000)   // h:min India time
assert.equal(inStartingHours(ist(7)), true); assert.equal(inStartingHours(ist(6, 59)), false)
assert.equal(inStartingHours(ist(21, 59)), true); assert.equal(inStartingHours(ist(22)), false); assert.equal(inStartingHours(ist(0)), false)
assert.equal(inStartingHours(ist(9), 9, 18), true); assert.equal(inStartingHours(ist(18), 9, 18), false)
for (const w of ['STOP', ' stop ', 'Unsubscribe', 'opt out', 'Cancel.']) assert.equal(isStopWord(w), true, w)
for (const w of ['stop calling me please', 'bus stop', '', undefined]) assert.equal(isStopWord(w), false, String(w))
assert.equal(isStartWord('START'), true); assert.equal(isStartWord('starting soon'), false)
assert.equal(toE164('98765 43210'), '+919876543210'); assert.equal(toE164('+91 98765-43210'), '+919876543210')
assert.equal(toE164('919876543210'), '+919876543210'); assert.equal(toE164('09876543210'), '+919876543210')
assert.equal(toE164('+14155550123'), '+14155550123'); assert.equal(toE164('12345'), null); assert.equal(toE164('abc'), null); assert.equal(toE164('5876543210'), null)

/* ── Google's webhook ── */
const TOKEN = 'client-token-for-this-agent'
assert.equal(handshakeReply({ clientToken: TOKEN, secret: 'abc123' }, TOKEN), 'abc123')
assert.equal(handshakeReply({ clientToken: 'wrong', secret: 'abc123' }, TOKEN), null)
assert.equal(handshakeReply({ secret: 'abc123' }, TOKEN), null); assert.equal(handshakeReply(null, TOKEN), null)
const payload = { senderPhoneNumber: '+919876543210', messageId: 'm-1', sendTime: '2027-01-05T10:00:00Z', agentId: 'a@rbm.goog', text: 'Hello there' }
const body = { message: { data: Buffer.from(JSON.stringify(payload)).toString('base64'), messageId: 'p1' }, subscription: 'projects/x' }
const data = envelopeData(body)!
assert.deepEqual(JSON.parse(data.toString()), payload); assert.equal(envelopeData({}), null); assert.equal(envelopeData({ message: { data: '' } }), null)
const sig = createHmac('sha512', TOKEN).update(data).digest('base64')
assert.equal(signatureOk(data, sig, TOKEN), true)
assert.equal(signatureOk(data, sig, 'other-token'), false); assert.equal(signatureOk(data, undefined, TOKEN), false)
assert.equal(signatureOk(Buffer.from('{"tampered":1}'), sig, TOKEN), false); assert.equal(signatureOk(data, 'short', TOKEN), false)
assert.deepEqual(parseEvent(payload), { kind: 'message', id: 'm-1', phone: '+919876543210', at: '2027-01-05T10:00:00Z', text: 'Hello there' })
const tap = parseEvent({ ...payload, text: undefined, suggestionResponse: { postbackData: 'WWVz', text: 'Yes' } }) as any
assert.equal(tap.kind, 'tap'); assert.equal(tap.postback, 'Yes'); assert.equal(tap.text, 'Yes')
assert.equal(parseEvent({ senderPhoneNumber: '+919876543210', messageId: 'm-2', location: { latitude: 17.4, longitude: 78.4 } }).kind, 'location')
const file = parseEvent({ senderPhoneNumber: '+919876543210', messageId: 'm-3', sendTime: '2027-01-05T10:00:00Z', userFile: { payload: { fileUri: 'https://g/f', mimeType: 'image/jpeg', fileName: 'a.jpg' } } })
assert.deepEqual(file, { kind: 'file', id: 'm-3', phone: '+919876543210', at: '2027-01-05T10:00:00Z', url: 'https://g/f', mime: 'image/jpeg', name: 'a.jpg' })
assert.deepEqual(parseEvent({ senderPhoneNumber: '+91', eventType: 'DELIVERED', eventId: 'e1', messageId: 'm-9' }), { kind: 'delivered', id: 'e1', phone: '+91', messageId: 'm-9' })
assert.equal(parseEvent({ senderPhoneNumber: '+91', eventType: 'READ', eventId: 'e2', messageId: 'm-9' }).kind, 'read')
assert.equal(parseEvent({ senderPhoneNumber: '+91', eventType: 'IS_TYPING', eventId: 'e3' }).kind, 'typing')
assert.equal(parseEvent({ senderPhoneNumber: '+91', eventType: 'UNSUBSCRIBE', eventId: 'e4' }).kind, 'unsubscribe')
assert.equal(parseEvent({ senderPhoneNumber: '+91', eventType: 'SUBSCRIBE', eventId: 'e5' }).kind, 'subscribe')
assert.equal(parseEvent({ phoneNumber: '+91', eventType: 'TTL_EXPIRATION_REVOKED', eventId: 'e6', messageId: 'm-1' }).kind, 'expired')
assert.deepEqual(parseEvent({ eventId: 'l1', newLaunchState: 'LAUNCHED', oldLaunchState: 'PENDING', comment: 'ok' }, 'agent_callback'), { kind: 'launch', id: 'l1', state: 'LAUNCHED', previous: 'PENDING', comment: 'ok' })
assert.equal(parseEvent({ messageId: 'x' }).kind, 'ignored'); assert.equal(parseEvent(null).kind, 'ignored'); assert.equal(parseEvent({ senderPhoneNumber: '+91', messageId: 'y' }).kind, 'ignored')

/* ── the API client ── */
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
const keyFile = JSON.stringify({ type: 'service_account', client_email: 'rbm@proj.iam.gserviceaccount.com', private_key: keyPem })
const account = parseServiceAccount(keyFile)
assert.throws(() => parseServiceAccount('nope'), /not a valid key file/); assert.throws(() => parseServiceAccount('{"type":"authorized_user"}'), /not a service account key/)
assert.throws(() => parseServiceAccount(JSON.stringify({ type: 'service_account', client_email: 'a', private_key: 'x' })), /not a service account key/)

interface Seen { url: string; method: string; auth?: string; body?: any }
function fake(answers: (seen: Seen, n: number) => { status: number; json?: unknown }) {
  const seen: Seen[] = []
  const impl = (async (input: any, init: any = {}) => {
    const s: Seen = { url: String(input), method: init.method ?? 'GET', auth: init.headers?.Authorization, body: typeof init.body === 'string' ? (init.body.startsWith('{') ? JSON.parse(init.body) : init.body) : init.body }
    seen.push(s)
    if (s.url.startsWith('https://oauth2.googleapis.com')) return new Response(JSON.stringify({ access_token: 'tok-1', expires_in: 3600 }), { status: 200 })
    const a = answers(s, seen.filter((x) => !x.url.includes('oauth2')).length)
    return new Response(JSON.stringify(a.json ?? {}), { status: a.status })
  }) as typeof fetch
  return { impl, seen }
}
const waits: number[] = []
const make = (impl: typeof fetch, clock = () => 1_800_000_000_000) => createRbm({ agentId: 'brand@rbm.goog', account, region: 'asia', fetchImpl: impl, now: clock, sleep: async (ms) => { waits.push(ms) } })

let f = fake(() => ({ status: 200, json: {} }))
let rbm = make(f.impl)
const first = await rbm.send('+919876543210', { contentMessage: { text: 'hi' } }, '11111111-1111-4111-8111-111111111111')
assert.deepEqual(first, { messageId: '11111111-1111-4111-8111-111111111111', result: 'sent' })
const tokenCall = f.seen[0]!
assert.equal(tokenCall.url, 'https://oauth2.googleapis.com/token')
const form = new URLSearchParams(tokenCall.body.toString()); assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer')
const [h, c, s] = form.get('assertion')!.split('.') as [string, string, string]
assert.equal(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url')), true, 'the JWT is signed with the key')
const claims = JSON.parse(Buffer.from(c, 'base64url').toString())
assert.equal(claims.iss, account.client_email); assert.equal(claims.scope, 'https://www.googleapis.com/auth/rcsbusinessmessaging'); assert.equal(claims.exp - claims.iat, 3600)
const sendCall = f.seen[1]!
assert.equal(sendCall.url, 'https://asia-rcsbusinessmessaging.googleapis.com/v1/phones/%2B919876543210/agentMessages?messageId=11111111-1111-4111-8111-111111111111&agentId=brand%40rbm.goog')
assert.equal(sendCall.method, 'POST'); assert.equal(sendCall.auth, 'Bearer tok-1'); assert.deepEqual(sendCall.body, { contentMessage: { text: 'hi' } })
await rbm.send('+919876543210', { contentMessage: { text: 'again' } })
assert.equal(f.seen.filter((x) => x.url.includes('oauth2')).length, 1, 'the token is reused')
let clock = 1_800_000_000_000; f = fake(() => ({ status: 200 })); rbm = make(f.impl, () => clock)
await rbm.send('+91', {}); clock += 3_599_000; await rbm.send('+91', {})
assert.equal(f.seen.filter((x) => x.url.includes('oauth2')).length, 2, 'and renewed before it runs out')
// answers
f = fake(() => ({ status: 404 })); assert.equal((await make(f.impl).send('+91', {})).result, 'not_reachable')
f = fake(() => ({ status: 409 })); assert.equal((await make(f.impl).send('+91', {})).result, 'duplicate')
f = fake((_s, n) => (n < 3 ? { status: 503 } : { status: 200 })); waits.length = 0
const retried = await make(f.impl).send('+91', {}, '22222222-2222-4222-8222-222222222222')
assert.equal(retried.result, 'sent'); assert.deepEqual(waits, [500, 1000])
assert.equal(new Set(f.seen.filter((x) => !x.url.includes('oauth2')).map((x) => new URL(x.url).searchParams.get('messageId'))).size, 1, 'every retry uses the same messageId')
f = fake(() => ({ status: 503 })); await assert.rejects(make(f.impl).send('+91', {}), (e: unknown) => e instanceof RbmError && e.status === 503)
assert.equal(f.seen.filter((x) => !x.url.includes('oauth2')).length, 4, 'one try and three retries')
f = fake(() => ({ status: 400, json: { error: { message: 'Invalid text' } } })); await assert.rejects(make(f.impl).send('+91', {}), /Invalid text/)
assert.equal(f.seen.filter((x) => !x.url.includes('oauth2')).length, 1, 'a refusal is not retried')
// reachability, events, bad key
f = fake(() => ({ status: 200, json: { features: ['RICHCARD_STANDALONE', 'ACTION_DIAL'] } }))
assert.deepEqual(await make(f.impl).capabilities('+919876543210'), { reachable: true, features: ['RICHCARD_STANDALONE', 'ACTION_DIAL'] })
assert.match(f.seen[1]!.url, /\/v1\/phones\/%2B919876543210\/capabilities\?requestId=[0-9a-f-]{36}&agentId=brand%40rbm\.goog$/)
f = fake(() => ({ status: 404 })); assert.deepEqual(await make(f.impl).capabilities('+91'), { reachable: false, features: [] })
f = fake(() => ({ status: 200 })); await make(f.impl).event('+91', 'READ', 'm-5')
assert.deepEqual(f.seen[1]!.body, { eventType: 'READ', messageId: 'm-5' }); assert.match(f.seen[1]!.url, /agentEvents\?eventId=/)
f = fake(() => ({ status: 200 })); await make(f.impl).event('+91', 'IS_TYPING'); assert.deepEqual(f.seen[1]!.body, { eventType: 'IS_TYPING' })
const refused = (async () => new Response('{"error":"invalid_grant"}', { status: 400 })) as typeof fetch
await assert.rejects(make(refused).token(), /did not accept this key/)

/* ── who a campaign reaches ── */
const people = [
  { phone: '9876543210', reach: 'rcs' as const }, { phone: '+91 98765 43210', reach: 'rcs' as const },          // same person twice
  { phone: '9123456780', reach: 'sms_only' as const }, { phone: '9123456781', reach: 'unknown' as const },
  { phone: '9123456782', reach: 'rcs' as const, optedOut: true }, { phone: '12345', reach: 'rcs' as const },
  { phone: '9123456783', reach: 'rcs' as const, promoLast28d: 2 }, { phone: '9123456784', reach: 'rcs' as const, promoLast28d: 1 },
]
const promo = { traffic: 'PROMOTION' as const, smsFallback: true, frequencyCap: 2 }
assert.deepEqual(planAudience(people, promo), { total: 8, send: { rcs: 2, sms: 1, unknown: 1 }, skipped: { optedOut: 1, badNumber: 2, capped: 1, noFallback: 0 } })
assert.deepEqual(planAudience(people, { ...promo, smsFallback: false }).skipped, { optedOut: 1, badNumber: 2, capped: 1, noFallback: 1 })
assert.equal(planAudience(people, { ...promo, traffic: 'TRANSACTION' }).skipped.capped, 0, 'the cap is for promotions only')
assert.equal(planAudience(people, { ...promo, traffic: 'TRANSACTION' }).skipped.optedOut, 1, 'but STOP is always honoured')
assert.equal(sendCount(planAudience(people, promo)), 4); assert.equal(planAudience([], promo).total, 0)

console.log('rcs: ok')
