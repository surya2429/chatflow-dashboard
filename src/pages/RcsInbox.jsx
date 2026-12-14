// RcsInbox.jsx — RCS conversations: customers' messages and button taps on one side, your replies (text or rich cards) on the other.
// Demo conversations until the inbox reads what the server stores (webhook events from Google).
import { useMemo, useState } from 'react'
import { Search, Send, Sparkles, Check, CheckCheck, Smartphone, AlertTriangle, X, ChevronLeft, MousePointerClick } from 'lucide-react'
import clsx from 'clsx'
import { inStartingHours, plainText, problems } from '../../backend/src/rcs/message'
import { INIT_CONTACTS, INIT_CONVERSATIONS } from '../constants/rcsMock'
import { useApp } from '../context/AppContext'
import { useRcsSettings } from '../lib/rcsSettings'
import RcsBuilder, { emptyDraft } from '../components/rcs/RcsBuilder'
import { RcsBubble, previewText } from '../components/rcs/RcsPreview'

const initials = (n) => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
const nowLabel = () => new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false })
const Tick = ({ status }) => (status === 'read' ? <CheckCheck size={11} className="text-primary"/> : status === 'delivered' ? <CheckCheck size={11} className="text-slate-400"/> : <Check size={11} className="text-slate-400"/>)

export default function RcsInbox() {
  const { activeBotId } = useApp()
  const [settings] = useRcsSettings(activeBotId)
  const [contacts] = useState(INIT_CONTACTS)
  const [convs, setConvs] = useState(INIT_CONVERSATIONS)
  const [activeId, setActiveId] = useState(INIT_CONVERSATIONS[0].id)
  const [filter, setFilter] = useState('open')
  const [search, setSearch] = useState('')
  const [text, setText] = useState('')
  const [rich, setRich] = useState(null)         // a rich-message draft while the builder is open
  const [error, setError] = useState('')
  const [mobileThread, setMobileThread] = useState(false)

  const contactOf = (c) => contacts.find((x) => x.id === c.contactId)
  const list = useMemo(() => convs.filter((c) => {
    const k = contactOf(c)
    return (filter === 'all' || c.status === filter) && (!search || `${k.name} ${k.phone}`.toLowerCase().includes(search.toLowerCase()))
  }), [convs, filter, search, contacts])
  const conv = convs.find((c) => c.id === activeId) ?? list[0]
  const contact = conv && contactOf(conv)

  const startsChat = conv && !conv.messages.some((m) => m.from === 'customer')   // we write first: Google's starting hours apply
  const blocked = !conv ? '' : contact.optedOut ? `${contact.name} replied STOP. You cannot message them until they reply START.`
    : startsChat && settings.startHoursOn && !inStartingHours(new Date(), settings.startFrom, settings.startTo)
      ? `You can start a chat only between ${settings.startFrom}:00 and ${settings.startTo}:00 India time. Replies to a customer are not limited.` : ''

  function update(id, fn) { setConvs((all) => all.map((c) => (c.id === id ? fn(c) : c))) }

  function send(draft) {
    const issues = problems(draft)
    if (issues.length) { setError(issues[0]); return }
    setError('')
    const sms = conv.via === 'sms'
    const id = `m${Date.now()}`
    // Phones without RCS get the plain-text version by SMS (when the fallback is on).
    if (sms && !settings.smsFallback) { setError('This phone has no RCS and the SMS fallback is off (Settings > RCS).'); return }
    update(conv.id, (c) => ({ ...c, messages: [...c.messages, { id, from: 'brand', status: 'sent', at: nowLabel(), draft: sms ? { kind: 'text', text: plainText(draft), suggestions: [] } : draft, sms }] }))
    setTimeout(() => update(conv.id, (c) => ({ ...c, messages: c.messages.map((m) => (m.id === id ? { ...m, status: 'delivered' } : m)) })), 900)
    setText(''); setRich(null)
  }

  if (!conv) return <div className="p-8 text-center text-xs text-slate-400">No conversations yet.</div>

  return (
    <div className="h-[calc(100vh-48px)] md:h-screen -mx-3 -mt-3 -mb-3 sm:-mx-5 sm:-mt-5 sm:-mb-5 flex overflow-hidden bg-white">
      {/* list */}
      <div className={clsx('w-full md:w-[300px] flex-shrink-0 border-r border-surface-border flex flex-col', mobileThread && 'hidden md:flex')}>
        <div className="px-3 py-2.5 border-b border-surface-border">
          <p className="text-[13px] font-bold text-slate-800">RCS Inbox</p>
          <div className="relative mt-2">
            <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400"/>
            <input aria-label="Search conversations" className="w-full pl-6 pr-2 py-1.5 text-[11px] bg-slate-50 border border-surface-border rounded-lg focus:outline-none focus:border-primary/40" placeholder="Search name or number" value={search} onChange={(e) => setSearch(e.target.value)}/>
          </div>
          <div className="flex gap-1 mt-2">
            {[['open', 'Open'], ['closed', 'Resolved'], ['all', 'All']].map(([k, l]) => (
              <button key={k} onClick={() => setFilter(k)} className={clsx('px-2.5 py-1 rounded-full text-[10.5px] font-semibold', filter === k ? 'bg-primary text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200')}>{l}</button>
            ))}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-surface-border">
          {list.length === 0 && <p className="p-6 text-center text-[11px] text-slate-400">Nothing here.</p>}
          {list.map((c) => {
            const k = contactOf(c), last = c.messages[c.messages.length - 1]
            return (
              <button key={c.id} onClick={() => { setActiveId(c.id); setMobileThread(true); update(c.id, (x) => ({ ...x, unread: 0 })) }}
                className={clsx('w-full text-left px-3 py-2.5 flex gap-2.5 hover:bg-surface-hover', c.id === conv.id && 'bg-primary-50')}>
                <div className="w-8 h-8 rounded-full bg-primary/10 text-primary text-[11px] font-bold flex items-center justify-center flex-shrink-0">{initials(k.name)}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5"><span className="text-[12px] font-semibold text-slate-800 truncate flex-1">{k.name}</span><span className="text-[9.5px] text-slate-400 flex-shrink-0">{last.at}</span></div>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-[11px] text-slate-500 truncate flex-1">{previewText(last.draft)}</span>
                    {c.unread > 0 && <span className="min-w-[16px] h-4 px-1 rounded-full bg-primary text-white text-[9px] font-bold flex items-center justify-center">{c.unread}</span>}
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* thread */}
      <div className={clsx('flex-1 min-w-0 flex flex-col', !mobileThread && 'hidden md:flex')}>
        <div className="px-3 py-2.5 border-b border-surface-border flex items-center gap-2.5">
          <button aria-label="Back to conversations" className="md:hidden p-1 -ml-1 text-slate-500" onClick={() => setMobileThread(false)}><ChevronLeft size={16}/></button>
          <div className="w-8 h-8 rounded-full bg-primary/10 text-primary text-[11px] font-bold flex items-center justify-center">{initials(contact.name)}</div>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-semibold text-slate-800 truncate">{contact.name}</p>
            <p className="text-[10.5px] text-slate-400 flex items-center gap-1.5">{contact.phone}
              <span className={clsx('inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[9.5px] font-semibold', conv.via === 'rcs' ? 'bg-primary-50 text-primary' : 'bg-amber-50 text-amber-700')}>
                {conv.via === 'rcs' ? 'RCS' : <><Smartphone size={9}/> SMS only</>}
              </span>
            </p>
          </div>
          <button className="btn-secondary" onClick={() => update(conv.id, (c) => ({ ...c, status: c.status === 'open' ? 'closed' : 'open' }))}>{conv.status === 'open' ? 'Resolve' : 'Reopen'}</button>
        </div>

        <div className="flex-1 overflow-y-auto bg-slate-50 p-3 space-y-2.5">
          {conv.messages.map((m) => (
            <div key={m.id} className={clsx('flex flex-col', m.from === 'brand' ? 'items-end' : 'items-start')}>
              {m.tap && <span className="text-[9.5px] text-slate-400 mb-0.5 flex items-center gap-1"><MousePointerClick size={10}/> Tapped a button</span>}
              <div className="max-w-[88%] sm:max-w-[70%]"><RcsBubble draft={m.draft} mine={m.from === 'brand'}/></div>
              <span className="text-[9.5px] text-slate-400 mt-0.5 flex items-center gap-1">{m.at}{m.sms && ' · sent as SMS'}{m.from === 'brand' && <Tick status={m.status}/>}</span>
            </div>
          ))}
        </div>

        {rich && (
          <div className="border-t border-surface-border bg-white p-3 max-h-[60%] overflow-y-auto">
            <div className="flex items-center justify-between mb-2"><p className="text-[12px] font-bold text-slate-800">Rich message</p><button aria-label="Close rich message" onClick={() => setRich(null)} className="p-1 text-slate-400 hover:text-slate-700"><X size={14}/></button></div>
            <RcsBuilder draft={rich} onChange={setRich} brand={settings.brandName}/>
            <button className="btn-primary mt-3" disabled={!!blocked} onClick={() => send(rich)}><Send size={12}/> Send</button>
          </div>
        )}

        <div className="border-t border-surface-border bg-white p-3">
          {blocked && <p role="alert" className="mb-2 flex gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800"><AlertTriangle size={12} className="mt-px flex-shrink-0"/>{blocked}</p>}
          {conv.via === 'sms' && !blocked && <p className="mb-2 text-[11px] text-slate-500">This phone has no RCS. {settings.smsFallback ? 'Your reply goes as plain text by SMS.' : 'The SMS fallback is off, so nothing can be sent.'}</p>}
          {error && <p role="alert" className="mb-2 text-[11px] text-red-600">{error}</p>}
          <div className="flex gap-2 items-end">
            <textarea aria-label="Reply" rows={2} disabled={!!blocked} className="input-sm resize-none flex-1 disabled:bg-slate-50" placeholder="Reply…" value={text} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && text.trim()) { e.preventDefault(); send({ kind: 'text', text: text.trim(), suggestions: [] }) } }}/>
            <button className="btn-secondary" disabled={!!blocked || conv.via === 'sms'} title={conv.via === 'sms' ? 'Cards need RCS' : 'Send a card, carousel or buttons'} onClick={() => setRich(emptyDraft('card'))}><Sparkles size={12}/> Rich</button>
            <button className="btn-primary" disabled={!!blocked || !text.trim()} onClick={() => send({ kind: 'text', text: text.trim(), suggestions: [] })}><Send size={12}/> Send</button>
          </div>
        </div>
      </div>
    </div>
  )
}
