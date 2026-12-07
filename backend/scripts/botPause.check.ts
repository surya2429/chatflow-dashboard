// Run: npx tsx scripts/botPause.check.ts  (from backend/) — when the bot stays quiet on a Coexistence number.
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS, applyEvent, mayAutoSend, newChat, normalizeSettings, settle, type ChatEvent, type ChatState, type PauseSettings, type SendKind } from '../src/whatsapp/botPause.js'

const MIN = 60_000, T = Date.UTC(2026, 0, 5, 10)
const at = (m: number) => T + m * MIN
const set = (over: Record<string, unknown> = {}, pauseOn = {}, resumeOn = {}): PauseSettings =>
  normalizeSettings({ ...DEFAULT_SETTINGS, ...over, pauseOn: { ...DEFAULT_SETTINGS.pauseOn, ...pauseOn }, resumeOn: { ...DEFAULT_SETTINGS.resumeOn, ...resumeOn } })
const run = (s: PauseSettings, events: ChatEvent[], from: ChatState = newChat()) => events.reduce((c, e) => applyEvent(s, c, e), from)
const hi = (m: number, extra = {}): ChatEvent => ({ type: 'customer_message', at: at(m), text: 'hi', ...extra })
const phone = (m: number, extra = {}): ChatEvent => ({ type: 'phone_message', at: at(m), text: 'Hello, how can I help?', ...extra })
const who = { phone: '919876543210' }
const may = (s: PauseSettings, c: ChatState, m: number, kind: SendKind = 'bot', extra = {}) => mayAutoSend(s, c, kind, { ...who, ...extra }, at(m))
const d = set()

// 1: a reply from the phone pauses this chat for the chosen time
let c = run(d, [hi(0), phone(1)])
assert.equal(c.reason, 'phone_reply'); assert.equal(c.pausedUntil, at(61)); assert.equal(may(d, c, 30), false); assert.equal(may(d, c, 61), true)
assert.equal(run(set({}, { phoneReply: false }), [hi(0), phone(1)]).paused, false)
// 2: dashboard reply
assert.equal(run(d, [hi(0), { type: 'dashboard_reply', at: at(1) }]).reason, 'dashboard_reply')
assert.equal(run(set({}, { dashboardReply: false }), [hi(0), { type: 'dashboard_reply', at: at(1) }]).paused, false)
// 3: we write first — quiet until they answer, then the timer runs from their answer
c = run(d, [phone(0)])
assert.equal(c.reason, 'business_started'); assert.equal(c.pausedUntil, null); assert.equal(may(d, c, 5000), false)
c = run(d, [hi(600)], c)
assert.equal(c.pausedUntil, at(660)); assert.equal(may(d, c, 601), false); assert.equal(may(d, c, 660), true)
assert.equal(run(set({}, { businessStarts: false }), [phone(0)]).paused, false)
assert.equal(run(d, [hi(0), phone(25 * 60)]).reason, 'business_started', 'a day of silence: we are starting the chat again')
// 4, 5, 6, 7
assert.equal(run(d, [hi(0, { text: 'Please CALL ME today' })]).reason, 'asked_for_person')
assert.equal(run(d, [hi(0, { text: 'humanity agents' })]).paused, false, 'whole words only')
assert.equal(run(set({}, { asksForPerson: false }), [hi(0, { text: 'agent' })]).paused, false)
assert.equal(run(d, [hi(0, { media: true })]).paused, false)
assert.equal(run(set({}, { media: true }), [hi(0, { media: true })]).reason, 'media')
const miss = set({}, { notUnderstood: true })
assert.equal(run(miss, [1, 2].map((m) => hi(m, { understood: false }))).paused, false)
assert.equal(run(miss, [1, 2, 3].map((m) => hi(m, { understood: false }))).reason, 'not_understood')
assert.equal(run(miss, [hi(1, { understood: false }), hi(1, { understood: false }), hi(1, { understood: false })]).paused, false, 'the same message repeated')
assert.equal(run(miss, [hi(1, { understood: false }), hi(2, { understood: false }), hi(3, { understood: true }), hi(4, { understood: false })]).paused, false)
assert.equal(run(d, [hi(0), phone(1, { reaction: true })]).paused, false)
assert.equal(run(set({}, { reaction: true }), [hi(0), phone(1, { reaction: true })]).reason, 'reaction')

// 8, 9: what restarts the timer
assert.equal(run(d, [hi(0), phone(1), phone(30)]).pausedUntil, at(90))
assert.equal(run(set({ restartOnTeamReply: false }), [hi(0), phone(1), phone(30)]).pausedUntil, at(61))
assert.equal(run(d, [hi(0), phone(1), hi(30)]).pausedUntil, at(61))
assert.equal(run(set({ restartOnCustomerMessage: true }), [hi(0), phone(1), hi(30)]).pausedUntil, at(90))
// until I resume it
const forever = set({ pauseMinutes: null })
assert.equal(may(forever, run(forever, [hi(0), phone(1)]), 100_000), false)
// 10: timer switched off
assert.equal(may(set({}, {}, { timerEnds: false }), run(d, [hi(0), phone(1)]), 5000), false)
// 11: resolved
assert.equal(run(d, [hi(0), phone(1), { type: 'resolved', at: at(2) }]).paused, false)
assert.equal(run(set({}, {}, { resolved: false }), [hi(0), phone(1), { type: 'resolved', at: at(2) }]).paused, true)
// 12: the customer's word, never a greeting
const word = set({ resumeWords: ['Menu', 'hi'] }, {}, { customerWord: true })
assert.deepEqual(word.resumeWords, ['menu'])
assert.equal(run(word, [hi(0), phone(1), hi(2, { text: ' MENU ' })]).paused, false)
assert.equal(run(word, [hi(0), phone(1), hi(2)]).paused, true)
assert.equal(run(d, [hi(0), phone(1), hi(2, { text: 'menu' })]).paused, true)
// 13: keyword from the phone
assert.equal(run(set({}, {}, { phoneKeyword: true }), [hi(0), phone(1), phone(2, { text: '#BOT' })]).paused, false)
assert.equal(run(d, [hi(0), phone(1), phone(2, { text: '#bot' })]).paused, true)
// 14: team silent on a waiting customer
const silent = set({ pauseMinutes: null, teamSilentMinutes: 10 }, {}, { teamSilent: true })
c = run(silent, [hi(0), phone(1), hi(5), hi(8)])
assert.equal(c.waitingSince, at(5)); assert.equal(may(silent, c, 14), false); assert.equal(may(silent, c, 15), true)
assert.equal(may(silent, run(silent, [phone(9)], c), 100), false, 'answered: not waiting any more')
assert.equal(may(silent, run(silent, [hi(0), { type: 'manual_pause', at: at(1) }, hi(2)]), 100), false, 'a manual pause is not overridden')

// manual pause and resume always work; a team reply does not shorten a manual pause
c = run(d, [hi(0), { type: 'manual_pause', at: at(1) }, phone(2)])
assert.equal(c.pausedUntil, null); assert.equal(c.reason, 'manual')
c = run(d, [{ type: 'manual_resume', at: at(10) }], c)
assert.equal(c.paused, false)
// late, repeated, edited and imported messages
assert.equal(run(d, [phone(5)], c).paused, false, 'older than the resume')
assert.equal(run(d, [hi(11), phone(12)], c).paused, true)
assert.deepEqual(run(d, [hi(0), phone(1), phone(1)]), run(d, [hi(0), phone(1)]))
assert.deepEqual(run(d, [{ type: 'phone_edit', at: at(1) }]), newChat())
assert.deepEqual(run(d, [phone(0, { history: true }), hi(1, { history: true, text: 'agent' })]), newChat())
assert.equal(settle(d, run(d, [hi(0), phone(1)]), at(200)).resumedAt, at(61))

// 16-21: which chats get a reply
const fresh = run(d, [hi(0)])
assert.equal(may(set({ onlyOutsideHours: true }), fresh, 0, 'bot', { withinBusinessHours: true }), false)
assert.equal(may(set({ onlyOutsideHours: true }), fresh, 0, 'bot', { withinBusinessHours: false }), true)
const first = set({ firstMessageOnly: true })
assert.equal(may(first, run(first, [hi(0)]), 0), true); assert.equal(may(first, run(first, [hi(0), hi(1)]), 1), false)
assert.equal(may(first, run(first, [hi(0), hi(1), { type: 'resolved', at: at(2) }, hi(3)]), 3), true)
for (const excluded of [['+91 98765 43210'], ['9876543210']]) assert.equal(may(set({ excluded }), fresh, 0), false, String(excluded))
assert.equal(may(set({ excluded: ['9876543210'], excludeOn: false }), fresh, 0), true)
assert.equal(may(set({ excluded: ['6591234567'] }), fresh, 0, 'bot', { phone: '916591234567' }), false, 'ten digits match with or without 91')
assert.equal(may(set({ skipPhoneContacts: true }), fresh, 0, 'bot', { inPhoneContacts: true }), false)
assert.equal(may(set({ botOff: true }), fresh, 0), false); assert.equal(may(set({ botOff: true }), fresh, 0, 'transactional'), true)

// 22-26: other automatic messages while paused
const paused = run(d, [hi(0), phone(1)])
for (const kind of ['follow_up', 'away', 'keyword_reply', 'campaign_ack'] as const) {
  assert.equal(may(d, paused, 2, kind), false, kind)
  assert.equal(may(set({ hold: { ...d.hold, [kind]: false } }), paused, 2, kind), true, kind)
  assert.equal(may(d, fresh, 2, kind), true, kind)
}
assert.equal(may(d, paused, 2, 'broadcast'), true); assert.equal(may(set({ hold: { ...d.hold, broadcast: true } }), paused, 2, 'broadcast'), false)
assert.equal(may(d, paused, 2, 'transactional'), true)

// whatever was stored becomes safe settings
assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS); assert.deepEqual(normalizeSettings('x'), DEFAULT_SETTINGS)
const junk = normalizeSettings({ pauseMinutes: -5, teamSilentMinutes: 'abc', replyDelaySeconds: 2, excluded: ['12', 'abc', '+91-98765-43210'], phoneKeyword: '  ', personWords: [' A ', 'a', ''], pauseOn: { media: 'yes' }, onResume: 'x' })
assert.equal(junk.pauseMinutes, 1); assert.equal(junk.teamSilentMinutes, 30); assert.equal(junk.replyDelaySeconds, 5); assert.deepEqual(junk.excluded, ['919876543210'])
assert.equal(junk.phoneKeyword, '#bot'); assert.deepEqual(junk.personWords, ['a']); assert.equal(junk.pauseOn.media, false); assert.equal(junk.onResume, 'main_menu')
assert.equal(normalizeSettings({ pauseMinutes: null }).pauseMinutes, null)
console.log('botPause: ok')
