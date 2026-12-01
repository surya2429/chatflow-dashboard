/* Events & Notifications, as the visitor sees it: two tabs, upcoming events (with Register) and notices. */
import { useState } from 'react'
import { Bell, CalendarDays, Clock, ExternalLink, FileText, MapPin } from 'lucide-react'
import { MONTHS, formatDate, parseYmd, safeUrl, ymd } from './common.js'
import { contentOf, eventAnswer } from './events.js'
import { TextButton, card, takeAction, tone } from './ui'

function DateBadge({ date, accent }) {
  const p = parseYmd(date)
  return (
    <span className="w-11 h-12 rounded-xl flex flex-col items-center justify-center flex-shrink-0" style={{ background: `${accent}18`, color: accent }}>
      {p ? <><span className="text-[15px] font-extrabold leading-none">{p.d}</span><span className="text-[9px] font-bold uppercase mt-0.5">{MONTHS[p.m - 1]}</span></> : <CalendarDays size={17}/>}
    </span>
  )
}

const linkOf = (url, label, accent, Icon) => safeUrl(url) && (
  <a href={safeUrl(url)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[10.5px] font-bold hover:underline" style={{ color: accent }}><Icon size={11}/> {label}</a>
)

export default function EventsAnswer({ accent = '#0066ff', dark = false, onSubmit, data = {}, focusTab, today = ymd(new Date()) }) {
  const t = tone(dark)
  const { events, notices } = contentOf(data, today)
  const [tab, setTab] = useState(focusTab || (events.length || !notices.length ? 'events' : 'notices'))
  const registerLabel = (data.registerLabel || '').trim() || 'Register'
  const empty = (text) => <p className="text-center text-[11px] py-4 rounded-xl" style={{ color: t.soft, background: t.fill }}>{text}</p>

  return (
    <div className="w-full space-y-2">
      <div role="tablist" className="flex gap-1 p-0.5 rounded-xl" style={{ background: t.fill }}>
        {[['events', 'Events', events.length, CalendarDays], ['notices', 'Notifications', notices.length, Bell]].map(([id, label, n, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-bold"
            style={tab === id ? { background: t.surface, color: accent, boxShadow: '0 1px 3px rgba(15,23,42,.15)' } : { color: t.soft }}>
            <Icon size={12}/> {label}{n > 0 && <span className="px-1.5 rounded-full text-[9px] text-white" style={{ background: tab === id ? accent : t.soft }}>{n}</span>}
          </button>
        ))}
      </div>

      {tab === 'events' && (events.length === 0 ? empty('No upcoming events right now.') : events.map((e) => (
        <article key={e.id} className="rounded-2xl overflow-hidden" style={card(t)}>
          {safeUrl(e.image) && <img src={safeUrl(e.image)} alt="" loading="lazy" className="w-full h-28 object-cover" onError={(ev) => { ev.currentTarget.style.display = 'none' }}/>}
          <div className="p-2.5 space-y-1.5">
            <div className="flex items-start gap-2.5">
              <DateBadge date={e.date} accent={accent}/>
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-bold leading-snug" style={{ color: t.ink }}>{e.title}</p>
                {e.time && <p className="flex items-center gap-1 text-[10.5px]" style={{ color: t.soft }}><Clock size={10} className="flex-shrink-0"/>{e.time}</p>}
                {e.venue && <p className="flex items-center gap-1 text-[10.5px]" style={{ color: t.soft }}><MapPin size={10} className="flex-shrink-0"/>{e.venue}</p>}
              </div>
            </div>
            {e.description && <p className="text-[11px] leading-relaxed whitespace-pre-line" style={{ color: t.soft }}>{e.description}</p>}
            {linkOf(e.fileUrl, 'View attachment', accent, FileText)}
            {data.registerEnabled !== false && (
              <button type="button" onClick={() => takeAction({ onSubmit, answer: eventAnswer(e, registerLabel), url: safeUrl(e.registerUrl), jump: e.registerJump })}
                className="w-full py-2 rounded-xl text-[11.5px] font-bold text-white flex items-center justify-center gap-1.5 transition-transform active:scale-[0.98]" style={{ background: accent }}>
                {registerLabel}{safeUrl(e.registerUrl) && <ExternalLink size={11}/>}
              </button>
            )}
          </div>
        </article>
      )))}

      {tab === 'notices' && (notices.length === 0 ? empty('No notifications right now.') : notices.map((n) => (
        <article key={n.id} className="rounded-2xl p-2.5 space-y-1" style={n.important ? { background: dark ? '#2a2112' : '#fffbeb', border: '1.5px solid #f59e0b66' } : card(t)}>
          <p className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-wide" style={{ color: n.important ? '#d97706' : t.soft }}>
            {n.important && <span className="px-1.5 py-px rounded text-white" style={{ background: '#d97706' }}>Important</span>}{formatDate(n.date)}
          </p>
          <p className="text-[12px] font-bold leading-snug" style={{ color: t.ink }}>{n.title}</p>
          {n.text && <p className="text-[11px] leading-relaxed whitespace-pre-line" style={{ color: t.soft }}>{n.text}</p>}
          <div className="flex flex-wrap gap-x-3">
            {linkOf(n.fileUrl, 'View attachment', accent, FileText)}
            {linkOf(n.linkUrl, 'Read more', accent, ExternalLink)}
          </div>
        </article>
      )))}

      <TextButton color={t.soft} onClick={() => onSubmit?.('Viewed events and notifications')}>{(data.continueLabel || '').trim() || 'Continue'}</TextButton>
    </div>
  )
}
