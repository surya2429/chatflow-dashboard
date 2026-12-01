/* School Showcase: one entry per school or campus (branch). The visitor picks one and sees its photos, videos,
   brochures and documents, and details. Pure. */
import { linkError, newId, safeUrl, videoOf } from './common.js'

export const MAX_PHOTOS = 20
export const MAX_VIDEOS = 6
export const MAX_DOCUMENTS = 10
export const SCHOOL_TYPES = ['School', 'College', 'Institute']

export const newDocument = (over = {}) => ({ id: newId('doc'), title: '', kind: 'Brochure', url: '', ...over })
export const newSchool = (over = {}) => ({
  id: newId('school'), name: '', type: 'School', branch: '', city: '', address: '', mapUrl: '', phone: '', email: '',
  board: '', classes: '', timings: '', facilities: '', about: '', website: '', photos: [], videos: [], documents: [],
  enquiryUrl: '', enquiryJump: null, visitUrl: '', visitJump: null, ...over,
})

const SAMPLE_PDF = 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf'
export const DEFAULT_SCHOOLS = [
  newSchool({
    id: 'school_demo_1', name: 'Greenwood High', branch: 'Whitefield Campus', city: 'Bengaluru', address: '12 Lake Road, Whitefield, Bengaluru 560066',
    phone: '+91 98765 43210', email: 'whitefield@example.com', board: 'CBSE', classes: 'Nursery to Class 12', timings: 'Mon to Fri, 8:30 AM to 3:00 PM',
    facilities: 'Smart classrooms, Library, Science labs, Sports ground, Transport', about: 'A co-educational day school with a strong focus on sport and science.',
    photos: ['https://picsum.photos/id/193/640/420', 'https://picsum.photos/id/24/640/420', 'https://picsum.photos/id/48/640/420'],
    videos: ['https://www.youtube.com/watch?v=aqz-KE-bpKQ'],
    documents: [newDocument({ id: 'doc_demo_1', title: 'School brochure', url: SAMPLE_PDF }), newDocument({ id: 'doc_demo_2', title: 'Fee structure', kind: 'Fee structure', url: SAMPLE_PDF })],
  }),
  newSchool({
    id: 'school_demo_2', name: 'Greenwood High', branch: 'Baner Campus', city: 'Pune', address: '44 Hill View, Baner, Pune 411045',
    phone: '+91 91234 56780', board: 'ICSE', classes: 'Nursery to Class 10', facilities: 'Library, Computer lab, Swimming pool',
    photos: ['https://picsum.photos/id/405/640/420'], documents: [newDocument({ id: 'doc_demo_3', title: 'Prospectus', kind: 'Prospectus', url: SAMPLE_PDF })],
  }),
]

/** What a node shows: the named schools, or the samples so the preview is never empty. */
export const schoolsOf = (data) => {
  const list = Array.isArray(data?.schools) ? data.schools.filter((s) => (s.name || '').trim()) : []
  return list.length ? list : DEFAULT_SCHOOLS
}

export const photosOf = (s) => (s.photos || []).map(safeUrl).filter(Boolean).slice(0, MAX_PHOTOS)
export const videosOf = (s) => (s.videos || []).map(videoOf).filter(Boolean).slice(0, MAX_VIDEOS)
export const documentsOf = (s) => (s.documents || []).filter((d) => safeUrl(d.url)).slice(0, MAX_DOCUMENTS)
/** "Whitefield Campus · Bengaluru" */
export const placeOf = (s) => [s.branch, s.city].map((v) => (v || '').trim()).filter(Boolean).join(' · ')
export const titleOf = (s) => [s.name, s.branch].map((v) => (v || '').trim()).filter(Boolean).join(', ')
/** The merchant's map link, else a map search for the address. */
export const mapHrefOf = (s) => safeUrl(s.mapUrl) || ((s.address || '').trim() ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.address.trim())}` : '')

/** City names to filter by, in the order they first appear; one spelling per city whatever the capitals. */
export function citiesOf(list) {
  const seen = new Map()
  for (const s of list) { const c = (s.city || '').trim(); if (c && !seen.has(c.toLowerCase())) seen.set(c.toLowerCase(), c) }
  return [...seen.values()]
}

/** Every typed word must appear in the school's name, branch, city, address or board. */
export function filterSchools(list, { city = '', query = '' } = {}) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return list.filter((s) => {
    if (city && (s.city || '').trim().toLowerCase() !== city.toLowerCase()) return false
    const hay = [s.name, s.branch, s.city, s.address, s.board].join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

/** Everything that stops a school from showing properly, for the editor's list. */
export function schoolProblems(s, d = {}) {
  const p = []
  if (!(s.name || '').trim()) p.push('Add a school name: schools without one are not shown')
  if (linkError(s.mapUrl)) p.push('The map link is not a valid https:// link')
  if (linkError(s.website)) p.push('The website is not a valid https:// link')
  if (d.enquiryEnabled !== false && linkError(s.enquiryUrl)) p.push('The admission enquiry link is not a valid https:// link')
  if (d.visitEnabled !== false && linkError(s.visitUrl)) p.push('The campus visit link is not a valid https:// link')
  if ((s.photos || []).some((u) => !safeUrl(u))) p.push('A photo link is not a valid https:// link')
  if ((s.videos || []).some((u) => !videoOf(u))) p.push('A video link cannot be played: use YouTube, Vimeo or an .mp4 / .webm file')
  if ((s.documents || []).some((doc) => !safeUrl(doc.url))) p.push('A document has no file or link yet')
  return p
}
