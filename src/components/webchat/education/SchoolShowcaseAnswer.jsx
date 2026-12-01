/* School Showcase, as the visitor sees it: the schools / campuses (filtered by city or search), then one school's
   photos, videos, documents and details, with Admission enquiry and Campus visit buttons. */
import { useState } from 'react'
import { ChevronLeft, ChevronRight, Download, ExternalLink, FileText, Globe, GraduationCap, Mail, MapPin, Phone, Play, Search, X } from 'lucide-react'
import { listOf, safeUrl, videoOf } from './common.js'
import { citiesOf, documentsOf, filterSchools, mapHrefOf, photosOf, placeOf, schoolsOf, titleOf, videosOf } from './showcase.js'
import { MainButton, TextButton, card, takeAction, tone } from './ui'

const SEARCH_FROM = 5 // a search box is only worth its space once the list is longer than this
const hide = (e) => { e.currentTarget.style.visibility = 'hidden' }

function Thumb({ school, accent, t }) {
  const src = photosOf(school)[0]
  return (
    <span className="relative w-14 h-14 rounded-xl overflow-hidden flex items-center justify-center flex-shrink-0" style={{ background: `${accent}18` }}>
      <GraduationCap size={20} style={{ color: accent }}/>
      {src && <img src={src} alt="" className="absolute inset-0 w-full h-full object-cover" onError={hide} style={{ background: t.fill }}/>}
    </span>
  )
}

function Photos({ photos, name, t }) {
  const [open, setOpen] = useState(null)
  if (open != null) {
    const go = (d) => setOpen((open + d + photos.length) % photos.length)
    return (
      <div className="relative rounded-xl overflow-hidden" style={{ background: '#000' }}>
        <img src={photos[open]} alt={`${name}, photo ${open + 1}`} className="w-full max-h-64 object-contain"/>
        <button type="button" onClick={() => setOpen(null)} aria-label="Close photo" className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center"><X size={14}/></button>
        {photos.length > 1 && <>
          <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className="absolute left-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center"><ChevronLeft size={15}/></button>
          <button type="button" onClick={() => go(1)} aria-label="Next photo" className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center"><ChevronRight size={15}/></button>
          <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-bold">{open + 1} / {photos.length}</span>
        </>}
      </div>
    )
  }
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {photos.map((src, i) => (
        <button key={`${src}-${i}`} type="button" onClick={() => setOpen(i)} aria-label={`Open photo ${i + 1}`} className="aspect-square rounded-lg overflow-hidden" style={{ background: t.fill }}>
          <img src={src} alt="" loading="lazy" className="w-full h-full object-cover" onError={hide}/>
        </button>
      ))}
    </div>
  )
}

function Videos({ videos, name }) {
  const [playing, setPlaying] = useState(null)
  return (
    <div className="space-y-1.5">
      {videos.map((v, i) => (
        <div key={`${v.src}-${i}`} className="relative w-full aspect-video rounded-xl overflow-hidden bg-slate-900">
          {v.kind === 'file'
            ? <video src={`${v.src}#t=0.1`} controls playsInline preload="metadata" className="w-full h-full object-contain"/>
            : playing === i
              ? <iframe src={v.src} title={`${name}, video ${i + 1}`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="w-full h-full border-0"/>
              : (
                <button type="button" onClick={() => setPlaying(i)} aria-label={`Play video ${i + 1}`} className="w-full h-full">
                  {v.thumb && <img src={v.thumb} alt="" className="w-full h-full object-cover opacity-80" onError={hide}/>}
                  <span className="absolute inset-0 flex items-center justify-center"><span className="w-11 h-11 rounded-full bg-white/90 flex items-center justify-center"><Play size={18} className="text-slate-900 ml-0.5" fill="currentColor"/></span></span>
                </button>
              )}
        </div>
      ))}
    </div>
  )
}

function Documents({ docs, accent, t, onOpen }) {
  return (
    <ul className="space-y-1.5">
      {docs.map((d) => {
        const url = safeUrl(d.url), title = (d.title || '').trim() || d.kind
        // only files kept on our server can be asked to download; other links just open
        const download = url.includes('/api/webchat-media/') ? `${url}?download=${encodeURIComponent(title)}` : ''
        return (
          <li key={d.id} className="flex items-center gap-2 rounded-xl px-2.5 py-2" style={card(t)}>
            <span className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: `${accent}18` }}><FileText size={15} style={{ color: accent }}/></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11.5px] font-semibold truncate" style={{ color: t.ink }}>{title}</span>
              <span className="block text-[10px]" style={{ color: t.soft }}>{d.kind}</span>
            </span>
            <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(title)} className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold text-white flex-shrink-0" style={{ background: accent }}>View</a>
            {download && <a href={download} onClick={() => onOpen(title)} aria-label={`Download ${title}`} title="Download" className="p-1.5 rounded-lg flex-shrink-0" style={{ color: t.soft, border: `1px solid ${t.line}` }}><Download size={13}/></a>}
          </li>
        )
      })}
    </ul>
  )
}

function About({ school: s, accent, t }) {
  const map = mapHrefOf(s), site = safeUrl(s.website)
  const row = (Icon, text, href) => text && (
    <li className="flex items-start gap-2 text-[11px] leading-snug" style={{ color: t.ink }}>
      <Icon size={13} className="flex-shrink-0 mt-px" style={{ color: accent }}/>
      {href ? <a href={href} {...(/^https?:/.test(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="underline break-words min-w-0" style={{ color: accent }}>{text}</a> : <span className="break-words min-w-0">{text}</span>}
    </li>
  )
  const chips = (label, values) => values.length > 0 && (
    <div>
      <p className="text-[9.5px] font-bold uppercase tracking-wide mb-1" style={{ color: t.soft }}>{label}</p>
      <div className="flex flex-wrap gap-1">{values.map((v) => <span key={v} className="px-2 py-0.5 rounded-full text-[10px] font-semibold" style={{ background: `${accent}16`, color: accent }}>{v}</span>)}</div>
    </div>
  )
  const phone = (s.phone || '').replace(/[^\d+]/g, '')
  return (
    <div className="space-y-2.5">
      {s.about && <p className="text-[11.5px] leading-relaxed whitespace-pre-line" style={{ color: t.ink }}>{s.about}</p>}
      {chips('Classes and courses', listOf(s.classes))}
      {chips('Facilities', listOf(s.facilities))}
      <ul className="space-y-1.5">
        {row(MapPin, (s.address || '').trim() || (map && 'View on map'), map)}
        {s.timings && <li className="text-[11px] pl-[21px]" style={{ color: t.soft }}>{s.timings}</li>}
        {row(Phone, s.phone, phone.length >= 7 ? `tel:${phone}` : '')}
        {row(Mail, s.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email || '') ? `mailto:${encodeURIComponent(s.email)}` : '')}
        {row(Globe, site && 'Visit website', site)}
      </ul>
    </div>
  )
}

function SchoolPage({ school, data, accent, t, onBack, onSubmit, opened, onOpenDocument }) {
  const photos = photosOf(school), videos = videosOf(school), docs = documentsOf(school), name = titleOf(school)
  const tabs = [
    photos.length > 0 && ['photos', `Photos (${photos.length})`],
    videos.length > 0 && ['videos', `Videos (${videos.length})`],
    docs.length > 0 && ['documents', `Documents (${docs.length})`],
    ['about', 'About'],
  ].filter(Boolean)
  const [tab, setTab] = useState(tabs[0][0])
  const current = tabs.some(([id]) => id === tab) ? tab : tabs[0][0]
  const seen = opened.length ? ` · Documents opened: ${opened.join(', ')}` : ''
  const buttons = [
    data.enquiryEnabled !== false && { id: 'enquiry', label: (data.enquiryLabel || '').trim() || 'Admission enquiry', url: safeUrl(school.enquiryUrl), jump: school.enquiryJump },
    data.visitEnabled !== false && { id: 'visit', label: (data.visitLabel || '').trim() || 'Campus visit', url: safeUrl(school.visitUrl), jump: school.visitJump },
  ].filter(Boolean)

  return (
    <div className="w-full space-y-2">
      <div className="flex items-start gap-1.5">
        {onBack && <button type="button" onClick={onBack} aria-label="Back to all schools" className="p-1 -ml-1 rounded-lg" style={{ color: t.soft }}><ChevronLeft size={17}/></button>}
        <div className="min-w-0">
          <p className="text-[13px] font-bold leading-snug" style={{ color: t.ink }}>{school.name}</p>
          <p className="text-[10.5px]" style={{ color: t.soft }}>{[school.type, placeOf(school), school.board].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      <div role="tablist" className="flex gap-1 p-0.5 rounded-xl overflow-x-auto wc-scroll" style={{ background: t.fill }}>
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={current === id} onClick={() => setTab(id)}
            className="flex-1 whitespace-nowrap px-2 py-1.5 rounded-lg text-[10.5px] font-bold transition-colors"
            style={current === id ? { background: t.surface, color: accent, boxShadow: '0 1px 3px rgba(15,23,42,.15)' } : { color: t.soft }}>{label}</button>
        ))}
      </div>
      {current === 'photos' && <Photos photos={photos} name={name} t={t}/>}
      {current === 'videos' && <Videos videos={videos} name={name}/>}
      {current === 'documents' && <Documents docs={docs} accent={accent} t={t} onOpen={onOpenDocument}/>}
      {current === 'about' && <About school={school} accent={accent} t={t}/>}
      <div className="space-y-1.5 pt-1">
        {buttons.map((b, i) => (
          <button key={b.id} type="button" onClick={() => takeAction({ onSubmit, answer: `${b.label}: ${name}${seen}`, url: b.url, jump: b.jump })}
            className="w-full py-2.5 rounded-xl text-[12px] font-bold flex items-center justify-center gap-1.5 transition-transform active:scale-[0.98]"
            style={i === 0 ? { background: accent, color: '#fff' } : { color: accent, border: `1.5px solid ${accent}` }}>
            {b.label}{b.url && <ExternalLink size={12}/>}
          </button>
        ))}
        {buttons.length === 0
          ? <MainButton accent={accent} onClick={() => onSubmit?.(`Selected: ${name}${seen}`)}>{(data.continueLabel || '').trim() || 'Continue'}</MainButton>
          : <TextButton color={t.soft} onClick={() => onSubmit?.(`Viewed: ${name}${seen}`)}>{(data.continueLabel || '').trim() || 'Continue'}</TextButton>}
      </div>
    </div>
  )
}

export default function SchoolShowcaseAnswer({ accent = '#0066ff', dark = false, onSubmit, data = {} }) {
  const t = tone(dark)
  const schools = schoolsOf(data)
  const [openId, setOpenId] = useState(null)
  const [city, setCity] = useState('')
  const [query, setQuery] = useState('')
  const [opened, setOpened] = useState([])
  const school = schools.length === 1 ? schools[0] : schools.find((s) => s.id === openId)
  const open = (title) => setOpened((list) => (list.includes(title) ? list : [...list, title]))

  if (school) return <SchoolPage key={school.id} school={school} data={data} accent={accent} t={t} onSubmit={onSubmit} opened={opened} onOpenDocument={open} onBack={schools.length > 1 ? () => setOpenId(null) : null}/>

  const cities = citiesOf(schools)
  const shown = filterSchools(schools, { city, query })
  return (
    <div className="w-full space-y-2">
      {schools.length > SEARCH_FROM && (
        <label className="flex items-center gap-2 rounded-xl px-3 py-2" style={{ background: t.fill, border: `1.5px solid ${t.line}` }}>
          <Search size={13} style={{ color: t.soft }}/>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by school, area or city" aria-label="Search schools"
            className="flex-1 min-w-0 bg-transparent outline-none text-[12px]" style={{ color: t.ink }}/>
        </label>
      )}
      {cities.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto wc-scroll pb-0.5" role="group" aria-label="Filter by city">
          {['', ...cities].map((c) => (
            <button key={c || 'all'} type="button" aria-pressed={city === c} onClick={() => setCity(c)}
              className="whitespace-nowrap px-3 py-1 rounded-full text-[10.5px] font-bold"
              style={city === c ? { background: accent, color: '#fff' } : { color: t.soft, border: `1.5px solid ${t.line}` }}>{c || 'All cities'}</button>
          ))}
        </div>
      )}
      <ul className="space-y-1.5">
        {shown.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => setOpenId(s.id)} className="w-full flex items-center gap-2.5 rounded-2xl p-2 text-left transition-transform active:scale-[0.99]" style={card(t)}>
              <Thumb school={s} accent={accent} t={t}/>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-bold leading-snug" style={{ color: t.ink }}>{s.name}</span>
                {placeOf(s) && <span className="flex items-center gap-1 text-[10.5px]" style={{ color: t.soft }}><MapPin size={10} className="flex-shrink-0"/><span className="truncate">{placeOf(s)}</span></span>}
                {(s.board || s.classes) && <span className="block text-[10px] truncate" style={{ color: accent }}>{[s.board, s.classes].filter(Boolean).join(' · ')}</span>}
              </span>
              <ChevronRight size={15} className="flex-shrink-0" style={{ color: t.soft }}/>
            </button>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="text-center text-[11px] py-2" style={{ color: t.soft }}>No school matches. Try another search or city.</p>}
      <TextButton color={t.soft} onClick={() => onSubmit?.(opened.length ? `Documents opened: ${opened.join(', ')}` : 'Did not choose a school')}>{(data.continueLabel || '').trim() || 'Continue'}</TextButton>
    </div>
  )
}
