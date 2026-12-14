// Run: npx tsx scripts/rcsChannel.check.ts  (from backend/) — the RCS channel end to end over HTTP: live stream, inbound, automation,
// inbox sending and receipts, starting hours, campaigns, analytics, and that one client never sees another's data.
// The real app and service; Postgres, Redis, the queue, the clock and Google are stand-ins (scripts/support/rcsHarness.ts).
import assert from 'node:assert/strict'
import { boot } from './support/rcsHarness.js'

const h = await boot()
const { call, google, toGoogle, clock, jobs } = h
const a = await h.signIn('a@x.com'), b = await h.signIn('b@x.com')
const WS = 'default'
const agent = await h.connectAgent(a)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until(cond: () => boolean | Promise<boolean>, what: string, ms = 1500) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) if (await cond()) return
  assert.fail(`timed out waiting for: ${what}`)
}
const get = (p: string, t = a) => call('GET', p, { token: t })
const post = (p: string, body: unknown = {}, t = a) => call('POST', p, { token: t, body })
const put = (p: string, body: unknown, t = a) => call('PUT', p, { token: t, body })
const patch = (p: string, body: unknown, t = a) => call('PATCH', p, { token: t, body })
const del = (p: string, t = a) => call('DELETE', p, { token: t })
const hear = (phone: string, id: string, text: string) => h.deliver(agent.hook, agent.clientToken, { senderPhoneNumber: phone, messageId: id, sendTime: clock.now.toISOString(), text })
const tap = (phone: string, id: string, text: string, postback = 'x') => h.deliver(agent.hook, agent.clientToken, { senderPhoneNumber: phone, messageId: id, sendTime: clock.now.toISOString(), suggestionResponse: { text, postbackData: Buffer.from(postback).toString('base64') } })
const receipt = (phone: string, type: 'DELIVERED' | 'READ', messageId: string, eventId: string) => h.deliver(agent.hook, agent.clientToken, { senderPhoneNumber: phone, eventType: type, messageId, eventId })
const text = (t: string) => ({ kind: 'text', text: t, suggestions: [] })
const sentTo = (phone: string) => toGoogle.filter((g) => g.kind === 'message' && g.phone === phone)
const chat = async (phone: string) => ((await get('/api/rcs/chats')).json.chats as any[]).find((c) => c.phone === phone)
const messages = async (phone: string) => (await get(`/api/rcs/chats/${encodeURIComponent(phone)}/messages`)).json.messages as any[]
const enc = encodeURIComponent

/* ── every route needs a sign-in ── */
for (const [m, p] of [['GET', '/api/rcs/stream'], ['GET', '/api/rcs/settings'], ['PUT', '/api/rcs/settings'], ['GET', '/api/rcs/contacts'], ['POST', '/api/rcs/contacts'], ['PATCH', '/api/rcs/contacts/+919800000001'],
  ['DELETE', '/api/rcs/contacts/+919800000001'], ['POST', '/api/rcs/contacts/check'], ['GET', '/api/rcs/chats'], ['GET', '/api/rcs/chats/+919800000001/messages'], ['POST', '/api/rcs/chats/+919800000001/messages'],
  ['POST', '/api/rcs/chats/+919800000001/open'], ['POST', '/api/rcs/chats/+919800000001/status'], ['GET', '/api/rcs/campaigns'], ['POST', '/api/rcs/campaigns'], ['POST', '/api/rcs/campaigns/x/send'], ['POST', '/api/rcs/campaigns/x/cancel'],
  ['DELETE', '/api/rcs/campaigns/x'], ['GET', '/api/rcs/rules'], ['POST', '/api/rcs/rules'], ['PUT', '/api/rcs/rules/x'], ['DELETE', '/api/rcs/rules/x'], ['GET', '/api/rcs/analytics']] as const) {
  for (const token of [undefined, `${a}x`]) assert.equal((await call(m, p, { token, body: {} })).status, 401, `${m} ${p} ${token ? 'forged' : 'anonymous'}`)
}

/* ── settings: saved on the server, normalised, merged ── */
const s0 = (await get('/api/rcs/settings')).json
assert.equal(s0.settings.brandName, 'Your brand'); assert.equal(s0.settings.frequencyCap, 2); assert.equal(s0.smsAvailable, false, 'no SMS provider is connected')
const s1 = (await put('/api/rcs/settings', { frequencyCap: 1, startFrom: 5, stopReply: 'Bye. Reply START to return.', smsFallback: true })).json.settings
assert.equal(s1.frequencyCap, 1); assert.equal(s1.startFrom, 7, 'Google\'s window is 7 to 22: it can only be made shorter'); assert.equal(s1.stopReply, 'Bye. Reply START to return.'); assert.equal(s1.brandName, 'Your brand', 'a partial save keeps the rest')
assert.equal((await get('/api/rcs/settings', b)).json.settings.frequencyCap, 2, 'another client has its own settings')

/* ── contacts ── */
const sA = await h.openStream(a), sB = await h.openStream(b)
assert.equal(sA.status, 200); assert.match(sA.contentType ?? '', /text\/event-stream/)
assert.equal((await post('/api/rcs/contacts', { name: 'Asha', phone: '123', tags: [] })).status, 400)
const added = await post('/api/rcs/contacts', { name: 'Asha', phone: '98000 00001', tags: ['vip'] })
assert.equal(added.status, 201); assert.equal(added.json.contact.phone, '+919800000001'); assert.equal(added.json.contact.reach, 'unknown')
assert.equal((await post('/api/rcs/contacts', { name: 'Again', phone: '09800000001' })).status, 409, 'the same number written another way is a duplicate')
assert.deepEqual((await patch(`/api/rcs/contacts/${enc('+919800000001')}`, { name: 'Asha K', tags: ['loyal', 'diwali'] })).json.contact.tags, ['loyal', 'diwali'])
assert.equal((await patch(`/api/rcs/contacts/${enc('+919899999999')}`, { name: 'x' })).status, 404)
google.unreachable.add('+919800000002')
await post('/api/rcs/contacts', { name: 'No RCS', phone: '9800000002' })
const checked = (await post('/api/rcs/contacts/check', {})).json.checked as any[]
assert.deepEqual(checked.map((c) => [c.phone, c.reach]).sort(), [['+919800000001', 'rcs'], ['+919800000002', 'sms_only']], 'reachability comes from Google, and is remembered')
assert.equal((await get('/api/rcs/contacts')).json.contacts.find((c: any) => c.phone === '+919800000002').reach, 'sms_only')
google.unreachable.clear()
assert.equal((await post('/api/rcs/contacts/check', {}, b)).status, 409, 'no agent, no check')

/* ── a customer writes: the chat appears, live, for this client only ── */
const P1 = '+919800000101'
assert.equal((await hear(P1, 'c1', 'Hi, is the blue kurta in stock?')).status, 200)
const c1 = await chat(P1)
assert.equal(c1.unread, 1); assert.equal(c1.lastPreview, 'Hi, is the blue kurta in stock?'); assert.equal(c1.status, 'open'); assert.equal(c1.reach, 'rcs')
assert.deepEqual((await messages(P1)).map((m) => [m.direction, m.kind, m.body.text]), [['in', 'text', 'Hi, is the blue kurta in stock?']])
await until(() => sA.events.some((e) => e.type === 'message' && e.phone === P1), 'live message')
assert.ok(sA.events.some((e) => e.type === 'chat' && e.phone === P1))
assert.equal(sA.events.find((e) => e.type === 'message')!.message.body.text, 'Hi, is the blue kurta in stock?')
assert.deepEqual(sB.events, [], 'another client hears nothing')

/* ── automation: first match answers; once per message ── */
const rule = (name: string, trigger: string, words: string[], reply: string) => post('/api/rcs/rules', { name, trigger, words, draft: text(reply) })
assert.equal((await post('/api/rcs/rules', { name: 'x', trigger: 'keyword', words: [], draft: text('hi') })).json.message, 'Add at least one word.')
assert.equal((await post('/api/rcs/rules', { name: 'x', trigger: 'button', words: [], draft: text('hi') })).json.message, 'Add the text of the button.')
assert.equal((await post('/api/rcs/rules', { name: 'x', trigger: 'any', draft: text('x'.repeat(3100)) })).status, 422)
assert.equal((await post('/api/rcs/rules', { name: 'x', trigger: 'bogus', draft: text('hi') })).status, 400)
assert.equal((await post('/api/rcs/rules', { name: 'x', trigger: 'any', draft: { kind: 'nope' } })).status, 422)
const price = (await rule('Price', 'keyword', ['price', 'how much'], 'Prices start at Rs 499.')).json.rule
assert.equal((await put(`/api/rcs/rules/${price.id}`, { active: false })).json.rule.active, false)
await hear(P1, 'c2', 'What is the price?'); await sleep(60)
assert.equal(sentTo(P1).length, 0, 'a switched-off rule does not answer')
assert.equal((await put(`/api/rcs/rules/${price.id}`, { active: true })).json.rule.active, true)
await hear(P1, 'c3', 'How much does it cost?')
await until(() => sentTo(P1).length === 1, 'the keyword reply')
assert.equal(sentTo(P1)[0]!.body.contentMessage.text, 'Prices start at Rs 499.'); assert.equal(sentTo(P1)[0]!.body.messageTrafficType, 'SERVICEREQUEST')
await until(async () => (await get('/api/rcs/rules')).json.rules[0].hits === 1, 'hit counted')
const replied = (await messages(P1)).filter((m) => m.direction === 'out')
assert.equal(replied.length, 1); assert.equal(replied[0].source, 'rule'); assert.equal(replied[0].status, 'sent')
await hear(P1, 'c3', 'How much does it cost?'); await sleep(60)                  // Google delivers the same message again
assert.equal(sentTo(P1).length, 1, 'a repeated delivery is not answered twice')

const welcome = (await rule('Welcome', 'first', [], 'Welcome! How can we help?')).json.rule
const P2 = '+919800000102'
await hear(P2, 'd1', 'hello'); await until(() => sentTo(P2).length === 1, 'welcome')
assert.equal(sentTo(P2)[0]!.body.contentMessage.text, 'Welcome! How can we help?')
await hear(P2, 'd2', 'anyone there?'); await sleep(60); assert.equal(sentTo(P2).length, 1, 'the welcome rule answers only the first message')
const fallback = (await rule('Fallback', 'any', [], 'Thanks, a person will reply soon.')).json.rule
await hear(P2, 'd3', 'still waiting'); await until(() => sentTo(P2).length === 2, 'fallback')
assert.equal(sentTo(P2)[1]!.body.contentMessage.text, 'Thanks, a person will reply soon.')
const P3 = '+919800000103'
await hear(P3, 'e1', 'price please'); await until(() => sentTo(P3).length === 1, 'specific beats first')
assert.equal(sentTo(P3)[0]!.body.contentMessage.text, 'Prices start at Rs 499.', 'a word rule beats the first-message rule')
const track = (await rule('Track', 'button', ['Track my order'], 'Send your order number.')).json.rule
await tap(P2, 'd4', 'Track my order'); await until(() => sentTo(P2).length === 3, 'button reply')
assert.equal(sentTo(P2)[2]!.body.contentMessage.text, 'Send your order number.')
assert.equal((await messages(P2)).find((m) => m.kind === 'tap').body.text, 'Track my order')
assert.equal((await del(`/api/rcs/rules/${fallback.id}`)).status, 200); assert.equal((await del(`/api/rcs/rules/${fallback.id}`)).status, 404)
assert.equal((await put(`/api/rcs/rules/${track.id}`, { name: 'Track', trigger: 'keyword', words: ['track'], draft: text('Send your order number.') })).json.rule.trigger, 'keyword')
assert.deepEqual((await get('/api/rcs/rules', b)).json.rules, [], 'another client has no rules')
assert.equal((await del(`/api/rcs/rules/${welcome.id}`, b)).status, 404, 'and cannot delete ours')
for (const r of (await get('/api/rcs/rules')).json.rules) await del(`/api/rcs/rules/${r.id}`)

/* ── replying from the inbox: checks, delivery receipts, never going backwards ── */
toGoogle.length = 0
const reply = (phone: string, draft: unknown, t = a) => post(`/api/rcs/chats/${enc(phone)}/messages`, { draft }, t)
assert.equal((await reply(P1, text(''))).status, 422); assert.equal((await reply(P1, { kind: 'bogus' })).status, 422)
assert.equal((await reply(P1, text('x'.repeat(3100)))).status, 422)
assert.equal((await reply('12', text('hi'))).status, 400)
const r1 = await reply(P1, text('Yes, size M is in stock!'))
assert.equal(r1.status, 200); assert.equal(r1.json.message.status, 'sent'); assert.equal(r1.json.message.via, 'rcs')
assert.deepEqual(toGoogle.map((g) => g.kind), ['capabilities', 'message'], 'reachability is checked just before sending')
const mid = r1.json.message.messageId as string
assert.ok(toGoogle[1]!.url.includes(`messageId=${mid}`)); assert.equal(toGoogle[1]!.body.contentMessage.text, 'Yes, size M is in stock!')
assert.equal((await chat(P1)).lastPreview, 'Yes, size M is in stock!')
assert.equal((await reply(P1, text('x'), b)).status, 409, 'another client has no agent')
await receipt(P1, 'DELIVERED', mid, 'r1'); assert.equal((await messages(P1)).at(-1)!.status, 'delivered')
await until(() => sA.events.some((e) => e.type === 'status' && e.messageId === mid && e.status === 'delivered'), 'live tick')
await receipt(P1, 'READ', mid, 'r2'); assert.equal((await messages(P1)).at(-1)!.status, 'read')
await receipt(P1, 'DELIVERED', mid, 'r3'); assert.equal((await messages(P1)).at(-1)!.status, 'read', 'a late "delivered" never undoes "read"')
assert.ok((await messages(P1)).at(-1)!.readAt, 'the time it was read is kept')

// the phone cannot get RCS / Google refuses: shown as failed, with the reason
google.unreachable.add(P1)
const noRcs = await reply(P1, text('Are you there?')); assert.equal(noRcs.status, 409); assert.equal(noRcs.json.error, 'no_rcs')
assert.equal((await messages(P1)).at(-1)!.status, 'read', 'nothing was sent, so no message is left behind'); google.unreachable.clear()
google.forbidden.add(P1)
const refused = await reply(P1, text('Hello?')); assert.equal(refused.status, 502); assert.match(refused.json.message, /invite this phone as a tester/)
assert.equal((await messages(P1)).at(-1)!.status, 'failed'); google.forbidden.clear()

// a rich card to a phone that cannot open links goes as plain text
google.features = ['RICHCARD_STANDALONE']; toGoogle.length = 0
const card = await reply(P1, { kind: 'card', card: { title: 'Festive sale', description: 'Up to 40% off', suggestions: [{ type: 'url', text: 'Shop now', url: 'https://shop.example/diwali' }] } })
assert.equal(card.status, 200); assert.equal(card.json.message.via, 'rcs_text'); assert.equal(card.json.message.kind, 'text')
assert.match(toGoogle.find((g) => g.kind === 'message')!.body.contentMessage.text, /Festive sale[\s\S]*https:\/\/shop\.example\/diwali/); 
google.features = (await import('./support/rcsHarness.js')).ALL_FEATURES

// STOP: not another message, whatever the screen says
const P4 = '+919800000104'
await hear(P4, 'f1', 'STOP'); await until(() => sentTo(P4).length === 1, 'confirmation')
assert.equal(sentTo(P4)[0]!.body.contentMessage.text, 'Bye. Reply START to return.', 'the workspace\'s own STOP wording is used')
assert.equal((await chat(P4)).optedOut, true)
const blocked = await reply(P4, text('Can I tell you about our sale?')); assert.equal(blocked.status, 409); assert.equal(blocked.json.error, 'opted_out'); assert.equal(sentTo(P4).length, 1)

// opening the chat: no unread, and the customer sees it was read
toGoogle.length = 0
assert.equal((await chat(P1)).unread, 3, 'three customer messages are waiting')
assert.equal((await post(`/api/rcs/chats/${enc(P1)}/open`)).status, 200)
assert.equal((await chat(P1)).unread, 0)
const readEvent = toGoogle.find((g) => g.kind === 'event')!
assert.equal(readEvent.body.eventType, 'READ'); assert.equal(readEvent.body.messageId, 'c3', 'it marks the customer\'s latest message as read')
await put('/api/rcs/settings', { showTyping: false }); await hear(P1, 'c9', 'Thanks!'); toGoogle.length = 0
await post(`/api/rcs/chats/${enc(P1)}/open`); assert.equal(toGoogle.filter((g) => g.kind === 'event').length, 0, 'read receipts can be switched off')
await put('/api/rcs/settings', { showTyping: true })
assert.equal((await post(`/api/rcs/chats/${enc(P1)}/status`, { status: 'resolved' })).status, 200); assert.equal((await chat(P1)).status, 'resolved')
assert.equal((await post(`/api/rcs/chats/${enc(P1)}/status`, { status: 'weird' })).status, 400)
await hear(P1, 'c10', 'One more thing'); assert.equal((await chat(P1)).status, 'open', 'a new message reopens a resolved chat')

/* ── Google's starting hours: business-started chats only 7:00 to 22:00 ── */
await post('/api/rcs/contacts', { name: 'Cold', phone: '9800000105' })
clock.set('2027-01-05T23:00:00+05:30')
const late = await reply('+919800000105', text('Hello from us')); assert.equal(late.status, 409); assert.equal(late.json.error, 'outside_hours')
assert.equal((await reply(P1, text('Replying late is fine'))).status, 200, 'answering someone who wrote today is not limited')
clock.set('2027-01-05T10:00:00+05:30')
assert.equal((await reply('+919800000105', text('Hello from us'))).status, 200)
await put('/api/rcs/settings', { startHoursOn: false }); clock.set('2027-01-05T23:00:00+05:30')
assert.equal((await reply('+919800000105', text('Late, by choice'))).status, 200, 'the limit can be switched off in Settings'); await put('/api/rcs/settings', { startHoursOn: true }); clock.set('2027-01-05T10:00:00+05:30')

/* ── campaigns ── */
await put('/api/rcs/settings', { frequencyCap: 1 })
const people = [['+919000000001', 'unknown'], ['+919000000002', 'opted out'], ['+919000000003', 'fails at send time'], ['+919000000004', 'unknown'], ['+919000000005', 'no RCS']] as const
for (const [phone, name] of people) await post('/api/rcs/contacts', { name, phone, tags: ['vip'] })
await patch(`/api/rcs/contacts/${enc('+919000000002')}`, { optedOut: true })
google.unreachable.add('+919000000005'); await post('/api/rcs/contacts/check', { phones: ['+919000000005'] })
google.unreachable.add('+919000000003')                                              // it could be reached when planned and not any more at send time
const campaign = { name: 'Diwali sale', draft: { kind: 'card', card: { title: 'Diwali sale', description: 'Up to 40% off', suggestions: [{ type: 'url', text: 'Shop', url: 'https://shop.example' }] } }, tag: 'vip', traffic: 'PROMOTION', smsFallback: true }
assert.equal((await post('/api/rcs/campaigns', { ...campaign, name: ' ' })).status, 400)
assert.equal((await post('/api/rcs/campaigns', { ...campaign, draft: text('') })).status, 422)
const refusedB = await post('/api/rcs/campaigns', { ...campaign, action: 'send' }, b)
assert.equal(refusedB.status, 409); assert.equal(refusedB.json.error, 'not_connected'); assert.equal(((await get('/api/rcs/campaigns', b)).json.campaigns as any[]).length, 1, 'it stays saved as a draft')
jobs.length = 0
const sent1 = await post('/api/rcs/campaigns', { ...campaign, action: 'send' })
assert.equal(sent1.status, 200); assert.equal(sent1.json.sendTo, 3, 'the STOP contact and the one with no RCS are left out; SMS cannot send, so the SMS fallback does not count')
assert.deepEqual(jobs.map((j) => j.delayMs), [0])
const camp1 = ((await get('/api/rcs/campaigns')).json.campaigns as any[])[0]
assert.equal(camp1.status, 'scheduled'); assert.equal(camp1.stats.planned, 5)
toGoogle.length = 0
await h.service.runCampaign(WS, camp1.id)
await h.service.runCampaign(WS, camp1.id)                                            // the job running twice sends nothing twice
const done1 = ((await get('/api/rcs/campaigns')).json.campaigns as any[])[0]
assert.equal(done1.status, 'sent'); assert.deepEqual([done1.stats.sent, done1.stats.skipped, done1.stats.failed], [2, 3, 0])
assert.deepEqual(toGoogle.filter((g) => g.kind === 'message').map((g) => g.phone).sort(), ['+919000000001', '+919000000004'], 'each person once; nobody who said STOP')
assert.equal(toGoogle.find((g) => g.kind === 'message')!.body.messageTrafficType, 'PROMOTION')
const m1 = (await messages('+919000000001'))[0]!; assert.equal(m1.source, 'campaign'); assert.equal(m1.campaignId, camp1.id)
await receipt('+919000000001', 'DELIVERED', m1.messageId, 'k1'); await receipt('+919000000001', 'READ', m1.messageId, 'k2')
await hear('+919000000001', 'k3', 'Thanks!'); await tap('+919000000001', 'k4', 'Shop'); await hear('+919000000004', 'k5', 'stop')
const after1 = ((await get('/api/rcs/campaigns')).json.campaigns as any[])[0].stats
assert.deepEqual([after1.delivered, after1.read, after1.replies, after1.taps, after1.stopped], [1, 1, 3, 1, 1], 'results come from what people actually did')
const again = await post('/api/rcs/campaigns', { ...campaign, name: 'Diwali again', action: 'send' })
assert.equal(again.status, 409); assert.equal(again.json.error, 'nobody', 'everyone has had their one promotion this month')

// a campaign for later: held for the morning, not started early, then sent
await put('/api/rcs/settings', { frequencyCap: 5 })
await post('/api/rcs/contacts', { name: 'Late', phone: '9000000011', tags: ['later'] })
const later = (await post('/api/rcs/campaigns', { ...campaign, name: 'Night owl', tag: 'later' })).json.id as string
jobs.length = 0
const night = await post(`/api/rcs/campaigns/${later}/send`, { scheduleAt: '2027-01-05T23:30:00+05:30' })
assert.equal(night.status, 200); assert.equal(new Date(night.json.runAt).toISOString(), new Date('2027-01-06T07:00:00+05:30').toISOString(), 'a 11:30 pm send waits for 7 am')
assert.equal(jobs[0]!.delayMs, new Date('2027-01-06T07:00:00+05:30').getTime() - clock.now.getTime())
toGoogle.length = 0; await h.service.runCampaign(WS, later); assert.equal(toGoogle.length, 0, 'an early run does nothing')
assert.equal(((await get('/api/rcs/campaigns')).json.campaigns as any[]).find((c) => c.id === later).status, 'scheduled')
clock.set('2027-01-06T07:00:00+05:30'); await h.service.runCampaign(WS, later)
assert.equal(((await get('/api/rcs/campaigns')).json.campaigns as any[]).find((c) => c.id === later).status, 'sent'); assert.equal(sentTo('+919000000011').length, 1)

// the hours close while it is sending: it stops, and carries on tomorrow without repeating anyone
clock.set('2027-01-06T21:59:00+05:30')
for (const n of [21, 22, 23]) await post('/api/rcs/contacts', { name: `Evening ${n}`, phone: `90000000${n}`, tags: ['evening'] })
const evening = (await post('/api/rcs/campaigns', { ...campaign, name: 'Evening', tag: 'evening', action: 'send' })).json
assert.equal(evening.sendTo, 3)
const eveningId = ((await get('/api/rcs/campaigns')).json.campaigns as any[]).find((c) => c.name === 'Evening').id
h.deps.pace = async () => { clock.now = new Date(clock.now.getTime() + 40_000) }
jobs.length = 0; toGoogle.length = 0
await h.service.runCampaign(WS, eveningId)
h.deps.pace = async () => {}
const half = ((await get('/api/rcs/campaigns')).json.campaigns as any[]).find((c) => c.id === eveningId)
assert.equal(half.status, 'scheduled', 'held for the morning'); assert.ok(half.stats.sent >= 1 && half.stats.sent < 3)
assert.equal(jobs.length, 1); assert.equal(jobs[0]!.delayMs, new Date('2027-01-07T07:00:00+05:30').getTime() - clock.now.getTime())
clock.set('2027-01-07T07:00:00+05:30'); await h.service.runCampaign(WS, eveningId)
assert.equal(((await get('/api/rcs/campaigns')).json.campaigns as any[]).find((c) => c.id === eveningId).status, 'sent')
for (const n of [21, 22, 23]) assert.equal(sentTo(`+9190000000${n}`).length, 1, `+9190000000${n} got it exactly once`)

// stopping and deleting
clock.set('2027-01-07T10:00:00+05:30')
await post('/api/rcs/contacts', { name: 'Cancel me', phone: '9000000031', tags: ['cancel'] })
const cancelId = (await post('/api/rcs/campaigns', { ...campaign, name: 'Cancelled', tag: 'cancel' })).json.id as string
await post(`/api/rcs/campaigns/${cancelId}/send`, { scheduleAt: '2027-01-07T15:00:00+05:30' })
assert.equal((await post(`/api/rcs/campaigns/${cancelId}/cancel`, {}, b)).status, 409, 'another client cannot stop it')
assert.equal((await post(`/api/rcs/campaigns/${cancelId}/cancel`)).status, 200)
clock.set('2027-01-07T15:00:00+05:30'); toGoogle.length = 0; await h.service.runCampaign(WS, cancelId); assert.equal(toGoogle.length, 0, 'a stopped campaign sends nothing')
assert.equal((await post(`/api/rcs/campaigns/${cancelId}/cancel`)).status, 409)
assert.equal((await del(`/api/rcs/campaigns/${cancelId}`, b)).status, 409, 'another client cannot delete it'); assert.equal((await del(`/api/rcs/campaigns/${cancelId}`)).status, 200)
assert.equal(((await get('/api/rcs/campaigns')).json.campaigns as any[]).some((c) => c.id === cancelId), false)
clock.set('2027-01-07T10:00:00+05:30')

/* ── analytics: counted from what happened ── */
const an7 = (await get('/api/rcs/analytics?days=7')).json
assert.equal(an7.days.length, 7); assert.equal(an7.days.at(-1).day, '2027-01-07')
const total = (k: string, days = an7.days) => days.reduce((t: number, d: any) => t + d[k], 0)
assert.ok(total('sent') >= 10); assert.ok(total('delivered') >= 2); assert.ok(total('read') >= 2); assert.ok(total('replies') >= 8)
assert.equal(an7.taps, 2, 'button taps'); assert.ok(an7.optOuts >= 2); assert.ok(an7.failed >= 1, 'sends Google refused are counted')
assert.equal((await get('/api/rcs/analytics')).json.days.length, 30)
assert.ok(an7.campaigns.some((c: any) => c.name === 'Diwali sale' && c.stats.sent === 2))
const bAn = (await get('/api/rcs/analytics?days=7', b)).json; assert.equal(total('sent', bAn.days) + total('replies', bAn.days), 0, 'another client sees none of it')

/* ── one client never sees another's data ── */
assert.deepEqual((await get('/api/rcs/contacts', b)).json.contacts, []); assert.deepEqual((await get('/api/rcs/chats', b)).json.chats, [])
assert.deepEqual((await get(`/api/rcs/chats/${enc(P1)}/messages`, b)).json.messages, [])
assert.equal((await patch(`/api/rcs/contacts/${enc(P1)}`, { name: 'hijack' }, b)).status, 404)
assert.equal((await post(`/api/rcs/chats/${enc(P1)}/status`, { status: 'resolved' }, b)).status, 404)
assert.deepEqual(sB.events, [], 'and the live stream carried nothing of ours to them')

/* ── deleting a contact does not forgive a STOP ── */
assert.equal(await h.repo.isOptedOut(WS, '+919000000002'), true); await del(`/api/rcs/contacts/${enc('+919000000002')}`)
assert.equal(await h.repo.isOptedOut(WS, '+919000000002'), true, 'a deleted contact who said STOP stays opted out')
assert.deepEqual(h.outside, [], 'nothing left the machine except to the faked Google')

sA.close(); sB.close(); h.close()
console.log('rcs channel: ok')
process.exit(0)
