/* Shared by the Education question types (School Showcase, Events & Notifications, Admissions). Pure.
   Everything a merchant types ends up on a page strangers see, so only http(s) links are ever followed or shown. */

export const safeUrl = (u) => (typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u.trim()) ? u.trim() : '')
/** '' when a link field is empty or usable; otherwise what is wrong with it (the widget ignores an unusable link). */
export const linkError = (v) => (!String(v || '').trim() || safeUrl(v) ? '' : 'Use a full link starting with https://')

const YOUTUBE = /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/i
const VIMEO = /vimeo\.com\/(?:video\/)?(\d+)/i
const VIDEO_FILE = /\.(mp4|webm|ogg|mov)(?:[?#].*)?$/i

/** A video link -> how to play it, or null when it is not a video we can play. */
export function videoOf(url) {
  const src = safeUrl(url)
  if (!src) return null
  const yt = src.match(YOUTUBE)
  if (yt) return { kind: 'embed', src: `https://www.youtube.com/embed/${yt[1]}?rel=0&autoplay=1`, thumb: `https://img.youtube.com/vi/${yt[1]}/mqdefault.jpg` }
  const vm = src.match(VIMEO)
  if (vm) return { kind: 'embed', src: `https://player.vimeo.com/video/${vm[1]}?autoplay=1`, thumb: '' }
  return VIDEO_FILE.test(src) ? { kind: 'file', src, thumb: '' } : null
}

/** "A, B , ,C" -> ['A', 'B', 'C'] */
export const listOf = (text) => String(text || '').split(',').map((s) => s.trim()).filter(Boolean)

let seq = 0 // with the clock, so two items made in the same millisecond still get different ids
export const newId = (prefix) => `${prefix}_${Date.now().toString(36)}_${(seq++).toString(36)}`

/* Dates are kept as the 'YYYY-MM-DD' text a date field gives, so no time zone can move them to another day. */
const pad = (n) => String(n).padStart(2, '0')
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** { y, m (1-12), d } for a real calendar date written 'YYYY-MM-DD', else null (so 2020-02-30 is refused). */
export function parseYmd(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ''))
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? { y, m: mo, d } : null
}
export const formatDate = (text) => { const p = parseYmd(text); return p ? `${p.d} ${MONTHS[p.m - 1]} ${p.y}` : '' }

export const DOCUMENT_KINDS = ['Brochure', 'Prospectus', 'Fee structure', 'Academic calendar', 'Application form', 'Other']
