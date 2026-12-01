/* Events & Notifications: upcoming events a visitor can register for, and notices (circulars, announcements). Pure. */
import { formatDate, linkError, newId, parseYmd, safeUrl, ymd } from './common.js'

export const newEvent = (over = {}) => ({ id: newId('event'), title: '', date: '', time: '', venue: '', description: '', image: '', fileUrl: '', registerUrl: '', registerJump: null, ...over })
export const newNotice = (over = {}) => ({ id: newId('notice'), title: '', date: '', text: '', important: false, fileUrl: '', linkUrl: '', ...over })

const daysFrom = (today, n) => { const p = parseYmd(today); return ymd(new Date(p.y, p.m - 1, p.d + n)) }

/** Samples are dated around `today`, so the preview never shows an empty "upcoming" list. */
export const sampleContent = (today) => ({
  events: [
    newEvent({ id: 'event_demo_1', title: 'Open Day for new parents', date: daysFrom(today, 9), time: '10:00 AM to 1:00 PM', venue: 'Whitefield Campus', description: 'Tour the classrooms and labs, and meet the principal and teachers.', image: 'https://picsum.photos/id/193/640/300' }),
    newEvent({ id: 'event_demo_2', title: 'Annual Sports Day', date: daysFrom(today, 24), time: '8:30 AM onwards', venue: 'Baner Campus ground', description: 'Parents are welcome.' }),
  ],
  notices: [
    newNotice({ id: 'notice_demo_1', title: 'Admissions are open', date: daysFrom(today, -2), text: 'Applications for the new academic year are now open for Nursery to Class 11.', important: true }),
    newNotice({ id: 'notice_demo_2', title: 'Winter timings', date: daysFrom(today, -8), text: 'School starts at 9:00 AM until further notice.' }),
  ],
})

const titled = (list) => (Array.isArray(list) ? list.filter((x) => (x.title || '').trim()) : [])

/** What a node shows on `today`: past events are dropped and the rest run soonest first (undated ones last);
    notices run important first, then newest. With nothing added at all, the samples are shown. */
export function contentOf(data, today) {
  let events = titled(data?.events), notices = titled(data?.notices)
  if (!events.length && !notices.length) ({ events, notices } = sampleContent(today))
  return {
    events: events.filter((e) => !parseYmd(e.date) || e.date >= today).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')),
    notices: [...notices].sort((a, b) => Number(!!b.important) - Number(!!a.important) || (b.date || '').localeCompare(a.date || '')),
  }
}

export const eventAnswer = (e, label) => `${label}: ${e.title.trim()}${formatDate(e.date) ? ` (${formatDate(e.date)})` : ''}`

export function eventProblems(e, today) {
  const p = []
  if (!(e.title || '').trim()) p.push('Add a title: events without one are not shown')
  if (!parseYmd(e.date)) p.push('Add a date, so the event drops off the list once it is over')
  else if (today && e.date < today) p.push('This date has passed, so visitors no longer see the event')
  if (e.image && !safeUrl(e.image)) p.push('The picture link is not a valid https:// link')
  if (linkError(e.fileUrl)) p.push('The attachment link is not a valid https:// link')
  if (linkError(e.registerUrl)) p.push('The registration link is not a valid https:// link')
  return p
}

export function noticeProblems(n) {
  const p = []
  if (!(n.title || '').trim()) p.push('Add a title: notices without one are not shown')
  if (linkError(n.fileUrl)) p.push('The attachment link is not a valid https:// link')
  if (linkError(n.linkUrl)) p.push('The "read more" link is not a valid https:// link')
  return p
}
