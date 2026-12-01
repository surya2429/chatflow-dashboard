// Run: node scripts/education.check.mjs  (from backend/) — the Education question types: School Showcase, Events &
// Notifications and Admissions.
import assert from 'node:assert/strict'
import { formatDate, listOf, parseYmd, safeUrl, videoOf, ymd } from '../../src/components/webchat/education/common.js'
import { DEFAULT_SCHOOLS, MAX_PHOTOS, citiesOf, documentsOf, filterSchools, mapHrefOf, newDocument, newSchool, photosOf, placeOf, schoolProblems, schoolsOf, titleOf, videosOf } from '../../src/components/webchat/education/showcase.js'
import { contentOf, eventAnswer, eventProblems, newEvent, newNotice, noticeProblems } from '../../src/components/webchat/education/events.js'
import { buildSchoolBot } from '../../src/components/webchat/education/schoolBot.js'
import { DEFAULT_STANDARDS, admissionSummary, childErrors, dobRange, maxChildrenOf, parentTypesOf, resizeChildren, standardsOf } from '../../src/components/webchat/education/admission.js'

// links: only http(s) is ever followed
for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.com', 'www.site.com', '', null, 5]) assert.equal(safeUrl(bad), '', String(bad))
assert.equal(safeUrl(' https://a.com/x '), 'https://a.com/x')
assert.equal(videoOf('https://youtu.be/aqz-KE-bpKQ').kind, 'embed'); assert.match(videoOf('https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=2').src, /embed\/aqz-KE-bpKQ/)
assert.equal(videoOf('https://vimeo.com/12345').kind, 'embed'); assert.equal(videoOf('https://x.com/a.MP4?s=1').kind, 'file')
assert.equal(videoOf('https://x.com/a.jpg'), null); assert.equal(videoOf('javascript:a.mp4'), null)
assert.deepEqual(listOf(' A, B ,, C '), ['A', 'B', 'C'])

// dates stay on the day that was typed
assert.deepEqual(parseYmd('2024-02-29'), { y: 2024, m: 2, d: 29 })
for (const bad of ['2023-02-29', '2020-13-01', '2020-00-10', '20-1-1', '', null]) assert.equal(parseYmd(bad), null, String(bad))
assert.equal(formatDate('2019-03-05'), '5 Mar 2019'); assert.equal(formatDate('nope'), ''); assert.equal(ymd(new Date(2026, 0, 7)), '2026-01-07')

// School Showcase
assert.equal(schoolsOf({}), DEFAULT_SCHOOLS); assert.equal(schoolsOf({ schools: [newSchool()] }), DEFAULT_SCHOOLS, 'unnamed schools are not shown')
const a = newSchool({ name: 'Alpha', branch: 'North', city: 'Pune', board: 'CBSE', address: '1 Road & Lane' }), b = newSchool({ name: 'Alpha', branch: 'South', city: 'pune' }), c = newSchool({ name: 'Beta College', city: 'Mumbai' })
assert.notEqual(a.id, b.id); assert.equal(schoolsOf({ schools: [a, newSchool(), c] }).length, 2)
assert.deepEqual(citiesOf([a, b, c, newSchool({ name: 'x' })]), ['Pune', 'Mumbai'])
assert.deepEqual(filterSchools([a, b, c], { city: 'Pune' }), [a, b]); assert.deepEqual(filterSchools([a, b, c], { query: 'south alpha' }), [b]); assert.deepEqual(filterSchools([a, b, c], { query: 'cbse', city: 'Mumbai' }), []); assert.equal(filterSchools([a, b, c]).length, 3)
assert.equal(placeOf(a), 'North · Pune'); assert.equal(titleOf(a), 'Alpha, North'); assert.equal(titleOf(c), 'Beta College')
assert.equal(mapHrefOf(a), 'https://www.google.com/maps/search/?api=1&query=1%20Road%20%26%20Lane'); assert.equal(mapHrefOf({ ...a, mapUrl: 'https://maps.app.goo.gl/x' }), 'https://maps.app.goo.gl/x'); assert.equal(mapHrefOf(c), '')
const messy = newSchool({ name: 'M', photos: ['https://p/1.jpg', 'javascript:x', ...Array.from({ length: 30 }, (_, i) => `https://p/${i}.jpg`)], videos: ['https://v/x.mp4', 'https://v/page'], documents: [newDocument({ url: 'https://d/1.pdf' }), newDocument(), newDocument({ url: 'javascript:1' })], website: 'bad', enquiryUrl: 'nope' })
assert.equal(photosOf(messy).length, MAX_PHOTOS); assert.ok(photosOf(messy).every(u => u.startsWith('https://'))); assert.equal(videosOf(messy).length, 1); assert.equal(documentsOf(messy).length, 1)
assert.equal(schoolProblems(messy).length, 5, schoolProblems(messy).join(' | ')); assert.equal(schoolProblems(messy, { enquiryEnabled: false }).length, 4); assert.deepEqual(schoolProblems(a), [])
for (const s of DEFAULT_SCHOOLS) assert.deepEqual(schoolProblems(s), [], 'the samples are clean')

// Events & Notifications
const today = '2026-06-15'
const sample = contentOf({}, today); assert.ok(sample.events.length && sample.notices.length); assert.ok(sample.events.every(e => e.date >= today), 'sample events are upcoming'); assert.equal(sample.notices[0].important, true)
const data = { events: [newEvent({ title: 'Later', date: '2026-08-01' }), newEvent({ title: 'Past', date: '2026-06-14' }), newEvent({ title: 'Undated' }), newEvent({ title: 'Today', date: today }), newEvent({ date: '2026-07-01' })],
  notices: [newNotice({ title: 'old', date: '2026-01-01' }), newNotice({ title: 'new', date: '2026-06-01' }), newNotice({ title: 'pinned', date: '2025-01-01', important: true })] }
const shown = contentOf(data, today)
assert.deepEqual(shown.events.map(e => e.title), ['Today', 'Later', 'Undated']); assert.deepEqual(shown.notices.map(n => n.title), ['pinned', 'new', 'old'])
assert.deepEqual(contentOf({ events: [data.events[1]] }, today), { events: [], notices: [] }, 'only past events: nothing to show, not the samples')
assert.equal(eventAnswer(data.events[0], 'Register'), 'Register: Later (1 Aug 2026)'); assert.equal(eventAnswer(newEvent({ title: ' X ' }), 'Join'), 'Join: X')
assert.match(eventProblems(data.events[1], today).join(), /passed/); assert.equal(eventProblems(newEvent({ title: 't', date: today, image: 'x', fileUrl: 'y', registerUrl: 'z' }), today).length, 3); assert.equal(eventProblems(newEvent(), today).length, 2)
assert.equal(noticeProblems(newNotice({ fileUrl: 'x', linkUrl: 'y' })).length, 3); assert.deepEqual(noticeProblems(newNotice({ title: 'ok' })), [])

// Admissions
assert.equal(maxChildrenOf({}), 5); assert.equal(maxChildrenOf({ maxChildren: 3 }), 3); assert.equal(maxChildrenOf({ maxChildren: 99 }), 10); assert.equal(maxChildrenOf({ maxChildren: 0 }), 5); assert.equal(maxChildrenOf({ maxChildren: 'x' }), 5)
assert.equal(standardsOf({}), DEFAULT_STANDARDS); assert.deepEqual(standardsOf({ standards: 'LKG, UKG, LKG ,' }), ['LKG', 'UKG']); assert.equal(DEFAULT_STANDARDS.length, 16)
assert.deepEqual(parentTypesOf({}).map(p => p.label), ['New parent', 'Existing parent']); assert.equal(parentTypesOf({ existingParentLabel: 'Current parent' })[1].label, 'Current parent')
// the child blocks follow the number chosen, keeping what was typed
let kids = resizeChildren([], 2); assert.equal(kids.length, 2); assert.notEqual(kids[0], kids[1])
kids[0] = { name: 'Aarav', standard: 'LKG', dob: '2021-04-01' }; kids = resizeChildren(kids, 4); assert.equal(kids.length, 4); assert.equal(kids[0].name, 'Aarav'); assert.deepEqual(kids[3], { name: '', standard: '', dob: '' })
kids = resizeChildren(kids, 1); assert.deepEqual(kids, [{ name: 'Aarav', standard: 'LKG', dob: '2021-04-01' }])
assert.deepEqual(dobRange(today), { min: '2001-06-15', max: today })
assert.deepEqual(childErrors(kids[0], today), {}); assert.deepEqual(Object.keys(childErrors({ name: '', standard: '', dob: '' }, today)), ['name', 'standard', 'dob'])
const kid = (over) => ({ ...kids[0], ...over })
for (const name of ['', '   ', '123', '-', undefined]) assert.ok(childErrors(kid({ name }), today).name, `name ${name}`)
for (const name of ['A', 'Asha Rao', 'आरव', "D'Souza"]) assert.equal(childErrors(kid({ name }), today).name, undefined, name)
assert.ok(childErrors(kid({ standard: 'Class 99' }), today).standard)
for (const [dob, re] of [['2026-06-16', /future/], ['1990-01-01', /year/], ['2020-02-30', /real date/]]) assert.match(childErrors(kid({ dob }), today).dob, re, dob)
assert.deepEqual(childErrors(kid({ dob: today }), today), {}); assert.deepEqual(childErrors(kid({ dob: '2001-06-15' }), today), {})
assert.equal(admissionSummary('New parent', [{ name: '  Aarav   Rao ', standard: 'Class 1', dob: '2019-03-12' }, { name: 'Meera', standard: 'UKG', dob: '2021-01-04' }]), 'New parent · 2 children · Child 1: Aarav Rao, Class 1, born 12 Mar 2019 · Child 2: Meera, UKG, born 4 Jan 2021')
assert.match(admissionSummary('Existing parent', [kids[0]]), /^Existing parent · 1 child · Child 1: Aarav, LKG, /)

// the ready-made school chatbot
const bot = buildSchoolBot('school_1', today)
const { nodes, edges } = bot.graph, byId = new Map(nodes.map(n => [n.id, n]))
assert.equal(byId.size, nodes.length, 'unique node ids'); assert.ok(nodes.length <= 60)
for (const type of ['ask_school_showcase', 'ask_school_events', 'ask_school_admission']) assert.ok(nodes.some(n => n.type === type), type)
for (const e of edges) assert.ok(byId.has(e.fromId) && byId.has(e.toId), `${e.fromId} -> ${e.toId}`)
for (const n of nodes) {   // no dead ends: every way out of a step leads somewhere
  if (['end', 'jump', 'live_chat'].includes(n.type)) continue
  const ports = n.type === 'quick_replies' ? n.data.buttons.length : 1
  for (let p = 0; p < ports; p++) assert.equal(edges.filter(e => e.fromId === n.id && e.fromPort === p).length, 1, `${n.id} port ${p}`)
}
const showcase = byId.get('schools').data.schools, evs = byId.get('events').data.events
const jumps = [...showcase.flatMap(s => [s.enquiryJump, s.visitJump]), ...evs.map(e => e.registerJump)]
assert.ok(jumps.length && jumps.every(j => j.flowId === 'school_1' && byId.has(j.nodeId)), 'button jumps land on a step of this flow')
assert.equal(showcase[0].enquiryJump.nodeId, 'admission'); assert.equal(showcase[0].visitJump.nodeId, 'visit_slot')
assert.equal(DEFAULT_SCHOOLS[0].enquiryJump, null, 'the shared samples are not changed')
const reached = new Set(['start']), queue = ['start']
while (queue.length) {
  const n = byId.get(queue.pop())
  const next = [...edges.filter(e => e.fromId === n.id).map(e => e.toId), n.data.targetNodeId, ...(n.data.schools || []).flatMap(s => [s.enquiryJump?.nodeId, s.visitJump?.nodeId]), ...(n.data.events || []).map(e => e.registerJump?.nodeId)]
  for (const id of next) if (id && !reached.has(id)) { reached.add(id); queue.push(id) }
}
assert.equal(reached.size, nodes.length, `unreachable: ${nodes.filter(n => !reached.has(n.id)).map(n => n.id)}`)
console.log('education: ok')
