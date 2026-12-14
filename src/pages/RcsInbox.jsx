// RcsInbox.jsx — RCS conversations: what customers sent (and the buttons they tapped) and your replies, live.
// Chats and messages are read from the server; Google's webhook feeds them, and a live stream updates this screen as things happen.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Search, Send, Sparkles, Check, CheckCheck, Smartphone, AlertTriangle, X, ChevronLeft, MousePointerClick, Loader2, Clock } from 'lucide-react'
import clsx from 'clsx'
import { inStartingHours } from '../../backend/src/rcs/message'
import { useApp } from '../context/AppContext'
import { prettyPhone, rcsApi, timeLabel, useRcsData, useRcsLive } from '../lib/rcsApi'
import { useRcsSettings } from '../lib/rcsSettings'
import RcsBuilder, { emptyDraft } from '../components/rcs/RcsBuilder'
import { RcsBubble } from '../components/rcs/RcsPreview'

const nameOf = (c) => c.name || prettyPhone(c.phone)
const initials = (c) => (c.name ? c.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() : '#')
const RANK = { sending: 0, sent: 1, failed: 2, expired: 2, delivered: 3, read: 4 }
/** A message arrives twice (the live event and the answer to our own send): keep one, with the furthest status. */
const merge = (list, m) => (list.some((x) => x.messageId === m.messageId) ? list.map((x) => (x.messageId === m.messageId ? { ...x, ...m, status: RANK[m.status] >= RANK[x.status] ? m.status : x.status } : x)) : [...list, m])

function Tick({ status }) {
  if (status === 'read') return <CheckCheck size={11} className="text-primary" aria-label="Read"/>
  if (status === 'delivered') return <CheckCheck size={11} className="text-slate-400" aria-label="Delivered"/>
  if (status === 'failed' || status === 'expired') return <AlertTriangle size={11} className="text-red-500" aria-label="Not delivered"/>
  if (status === 'sending') return <Clock size={11} className="text-slate-300" aria-label="Sending"/>
  return <Check size={11} className="text-slate-400" aria-label="Sent"/>
}

/** What a stored message looks like as a bubble. Ours are stored as the message we built; theirs are text, a button tap, a place or a file. */
function bubbleOf(m) {
  if (m.direction === 'out') return m.body
  if (m.kind === 'location') return { kind: 'text', text: `Shared a location: https://maps.google.com/?q=${m.body.lat},${m.body.lng}`, suggestions: [] }
  if (m.kind === 'file') return { kind: 'text', text: `Sent a file${m.body.name ? ` (${m.body.name})` : ''}: ${m.body.url}`, suggestions: [] }
  return { kind: 'text', text: m.body.text || '', suggestions: [] }
}

export default function RcsInbox() {
  const { activeBotId } = useApp()
  const [settings] = useRcsSettings(activeBotId)
  const [params, setParams] = useSearchParams()
  const chats = useRcsData(() => rcsApi.chats().then((r) => r.chats), [])
  const [active, setActive] = useState(params.get('phone') || '')
  const [msgs, setMsgs] = useState([])
  const [msgsError, setMsgsError] = useState('')
  const [typing, setTyping] = useState('')                  // phone of the customer who is typing right now
  const [extra, setExtra] = useState(null)                  // a contact with no chat yet, opened from Contacts
  const [filter, setFilter] = useState('open')
  const [search, setSearch] = useState('')
  const [text, setText] = useState('')
  const [rich, setRich] = useState(null)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [mobileThread, setMobileThread] = useState(!!params.get('phone'))
  const bottom = useRef(null), typingTimer = useRef(null), reloadTimer = useRef(null)

  const list = chats.data ?? []
  const chat = list.find((c) => c.phone === active) ?? (extra?.phone === active ? extra : null)

  const loadMessages = (phone) => rcsApi.messages(phone).then((r) => { setMsgs(r.messages); setMsgsError('') }).catch((e) => setMsgsError(e.message))
  const reloadSoon = () => { clearTimeout(reloadTimer.current); reloadTimer.current = setTimeout(chats.reload, 150) }   // a burst of events reloads the list once

  const live = useRcsLive((e) => {
    if (e.type === 'message' && e.message.direction === 'in') setTyping((t) => (t === e.phone ? '' : t))   // they sent it: no longer typing
    if (e.type === 'resync') { chats.reload(); if (active) loadMessages(active) }
    else if (e.type === 'chat') reloadSoon()
    else if (e.type === 'message' && e.phone === active) {
      setMsgs((l) => merge(l, e.message))
      if (e.message.direction === 'in' && document.visibilityState === 'visible') rcsApi.openChat(active).catch(() => {})   // it is being read: no unread, and a read receipt
    } else if (e.type === 'status' && e.phone === active) setMsgs((l) => l.map((m) => (m.messageId === e.messageId && RANK[e.status] >= RANK[m.status] ? { ...m, status: e.status } : m)))
    else if (e.type === 'typing') { setTyping(e.phone); clearTimeout(typingTimer.current); typingTimer.current = setTimeout(() => setTyping(''), 6000) }
  })
  useEffect(() => () => { clearTimeout(typingTimer.current); clearTimeout(reloadTimer.current) }, [])

  useEffect(() => {
    if (!active) return
    setMsgs([]); setError(''); setRich(null)
    loadMessages(active)
    rcsApi.openChat(active).catch(() => {})
  }, [active])
  useEffect(() => { bottom.current?.scrollIntoView?.({ block: 'end' }) }, [msgs.length, active])
  // Opened from Contacts for someone who has never written: show them as an empty chat until the first message goes.
  useEffect(() => {
    const phone = params.get('phone')
    if (!phone || !chats.data || list.some((c) => c.phone === phone)) return
    rcsApi.contacts().then((r) => setExtra(r.contacts.find((c) => c.phone === phone) ?? { phone, name: '', reach: 'unknown', optedOut: false, status: 'open', unread: 0 })).catch(() => {})
  }, [chats.data, params])

  const shown = useMemo(() => list.filter((c) => (filter === 'all' || c.status === filter) && (!search || `${c.name} ${c.phone}`.toLowerCase().includes(search.toLowerCase()))), [list, filter, search])
  const startsChat = chat && !(chat.lastInboundAt && Date.now() - new Date(chat.lastInboundAt).getTime() < 86_400_000)   // we write first: Google's starting hours apply
  const blocked = !chat ? '' : chat.optedOut ? `${nameOf(chat)} replied STOP. You cannot message them until they reply START.`
    : startsChat && settings.startHoursOn && !inStartingHours(new Date(), settings.startFrom, settings.startTo)
      ? `You can start a chat only between ${settings.startFrom}:00 and ${settings.startTo}:00 India time. Replies to a customer who wrote today are not limited.` : ''

  async function send(draft) {
    setSending(true); setError('')
    try {
      const r = await rcsApi.send(active, draft)
      setMsgs((l) => merge(l, r.message)); setText(''); setRich(null); chats.reload()
    } catch (e) { setError(e.message); loadMessages(active) } finally { setSending(false) }
  }
  const pick = (phone) => { setActive(phone); setMobileThread(true); if (params.get('phone')) setParams({}, { replace: true }) }
  const toggleStatus = () => rcsApi.setChatStatus(active, chat.status === 'open' ? 'resolved' : 'open').then(chats.reload).catch((e) => setError(e.message))

  return (
    <div className="h-[calc(100vh-48px)] md:h-screen -mx-3 -mt-3 -mb-3 sm:-mx-5 sm:-mt-5 sm:-mb-5 flex overflow-hidden bg-white">
      <div className={clsx('w-full md:w-[300px] flex-shrink-0 border-r border-surface-border flex flex-col', mobileThread && 'hidden md:flex')}>
        <div className="px-3 py-2.5 border-b border-surface-border">
          <div className="flex items-center gap-2"><p className="text-[13px] font-bold text-slate-800 flex-1">RCS Inbox</p>
            <span role="status" className={clsx('inline-flex items-center gap-1 text-[9.5px] font-semibold', live ? 'text-emerald-600' : 'text-slate-400')}><span className={clsx('w-1.5 h-1.5 rounded-full', live ? 'bg-emerald-500' : 'bg-slate-300')}/>{live ? 'Live' : 'Offline'}</span></div>
          <div className="relative mt-2">
            <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400"/>
            <input aria-label="Search conversations" className="w-full pl-6 pr-2 py-1.5 text-[11px] bg-slate-50 border border-surface-border rounded-lg focus:outline-none focus:border-primary/40" placeholder="Search name or number" value={search} onChange={(e) => setSearch(e.target.value)}/>
          </div>
          <div className="flex gap-1 mt-2">
            {[['open', 'Open'], ['resolved', 'Resolved'], ['all', 'All']].map(([k, l]) => (
              <button key={k} onClick={() => setFilter(k)} className={clsx('px-2.5 py-1 rounded-full text-[10.5px] font-semibold', filter === k ? 'bg-primary text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200')}>{l}</button>
            ))}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-surface-border">
          {chats.loading && <p className="p-6 text-center text-[11px] text-slate-400"><Loader2 size={14} className="animate-spin inline"/> Loading…</p>}
          {chats.error && <p role="alert" className="m-3 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">{chats.error}</p>}
          {!chats.loading && !chats.error && shown.length === 0 && <p className="p-6 text-center text-[11px] text-slate-400">{list.length ? 'Nothing here.' : 'No conversations yet. They appear when a customer writes to your agent, or start one from Contacts.'}</p>}
          {shown.map((c) => (
            <button key={c.phone} onClick={() => pick(c.phone)} className={clsx('w-full text-left px-3 py-2.5 flex gap-2.5 hover:bg-surface-hover', c.phone === active && 'bg-primary-50')}>
              <div className="w-8 h-8 rounded-full bg-primary/10 text-primary text-[11px] font-bold flex items-center justify-center flex-shrink-0">{initials(c)}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5"><span className="text-[12px] font-semibold text-slate-800 truncate flex-1">{nameOf(c)}</span><span className="text-[9.5px] text-slate-400 flex-shrink-0">{timeLabel(c.lastMessageAt)}</span></div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-500 truncate flex-1">{typing === c.phone ? 'typing…' : c.lastPreview}</span>
                  {c.unread > 0 && <span aria-label={`${c.unread} unread`} className="min-w-[16px] h-4 px-1 rounded-full bg-primary text-white text-[9px] font-bold flex items-center justify-center">{c.unread}</span>}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className={clsx('flex-1 min-w-0 flex flex-col', !mobileThread && 'hidden md:flex')}>
        {!chat ? <div className="flex-1 flex items-center justify-center p-8 text-center text-xs text-slate-400">{active && chats.loading ? 'Loading…' : 'Pick a conversation.'}</div> : (<>
          <div className="px-3 py-2.5 border-b border-surface-border flex items-center gap-2.5">
            <button aria-label="Back to conversations" className="md:hidden p-1 -ml-1 text-slate-500" onClick={() => setMobileThread(false)}><ChevronLeft size={16}/></button>
            <div className="w-8 h-8 rounded-full bg-primary/10 text-primary text-[11px] font-bold flex items-center justify-center">{initials(chat)}</div>
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-semibold text-slate-800 truncate">{nameOf(chat)}</p>
              <p className="text-[10.5px] text-slate-400 flex items-center gap-1.5">{typing === chat.phone ? <span className="text-primary">typing…</span> : prettyPhone(chat.phone)}
                <span className={clsx('inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[9.5px] font-semibold', chat.reach === 'rcs' ? 'bg-primary-50 text-primary' : chat.reach === 'sms_only' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-500')}>
                  {chat.reach === 'rcs' ? 'RCS' : chat.reach === 'sms_only' ? <><Smartphone size={9}/> No RCS</> : 'Not checked'}</span></p>
            </div>
            {chats.data?.some((c) => c.phone === chat.phone) && <button className="btn-secondary" onClick={toggleStatus}>{chat.status === 'open' ? 'Resolve' : 'Reopen'}</button>}
          </div>

          <div className="flex-1 overflow-y-auto bg-slate-50 p-3 space-y-2.5">
            {msgsError && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">{msgsError}</p>}
            {msgs.length === 0 && !msgsError && <p className="text-center text-[11px] text-slate-400 py-8">No messages yet. Say hello below.</p>}
            {msgs.map((m) => (
              <div key={m.messageId} className={clsx('flex flex-col', m.direction === 'out' ? 'items-end' : 'items-start')}>
                {m.kind === 'tap' && <span className="text-[9.5px] text-slate-400 mb-0.5 flex items-center gap-1"><MousePointerClick size={10}/> Tapped a button</span>}
                <div className="max-w-[88%] sm:max-w-[70%]"><RcsBubble draft={bubbleOf(m)} mine={m.direction === 'out'}/></div>
                <span className="text-[9.5px] text-slate-400 mt-0.5 flex items-center gap-1">{timeLabel(m.at)}
                  {m.source === 'rule' && ' · automatic reply'}{m.source === 'campaign' && ' · campaign'}{m.via === 'rcs_text' && ' · sent as plain text'}
                  {m.direction === 'out' && <Tick status={m.status}/>}</span>
                {m.status === 'failed' && m.error && <span className="text-[10px] text-red-600 mt-0.5 max-w-[70%]">Not delivered: {m.error}</span>}
              </div>
            ))}
            <div ref={bottom}/>
          </div>

          {rich && (
            <div className="border-t border-surface-border bg-white p-3 max-h-[60%] overflow-y-auto">
              <div className="flex items-center justify-between mb-2"><p className="text-[12px] font-bold text-slate-800">Rich message</p><button aria-label="Close rich message" onClick={() => setRich(null)} className="p-1 text-slate-400 hover:text-slate-700"><X size={14}/></button></div>
              <RcsBuilder draft={rich} onChange={setRich} brand={settings.brandName}/>
              <button className="btn-primary mt-3" disabled={!!blocked || sending} onClick={() => send(rich)}><Send size={12}/> Send</button>
            </div>
          )}

          <div className="border-t border-surface-border bg-white p-3">
            {blocked && <p role="alert" className="mb-2 flex gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800"><AlertTriangle size={12} className="mt-px flex-shrink-0"/>{blocked}</p>}
            {error && <p role="alert" className="mb-2 text-[11px] text-red-600">{error}</p>}
            <div className="flex gap-2 items-end">
              <textarea aria-label="Reply" rows={2} disabled={!!blocked} className="input-sm resize-none flex-1 disabled:bg-slate-50" placeholder="Reply…" value={text} onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && text.trim() && !sending) { e.preventDefault(); send({ kind: 'text', text: text.trim(), suggestions: [] }) } }}/>
              <button className="btn-secondary" disabled={!!blocked} title="Send a card, carousel or buttons" onClick={() => setRich(emptyDraft('card'))}><Sparkles size={12}/> Rich</button>
              <button className="btn-primary" disabled={!!blocked || !text.trim() || sending} onClick={() => send({ kind: 'text', text: text.trim(), suggestions: [] })}>{sending ? <Loader2 size={12} className="animate-spin"/> : <Send size={12}/>} Send</button>
            </div>
          </div>
        </>)}
      </div>
    </div>
  )
}
