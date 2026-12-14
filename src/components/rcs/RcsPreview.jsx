// RcsPreview.jsx — how an RCS message looks on the customer's phone (Google Messages style). Used by the message builder,
// the inbox and campaigns. The message model is the one the server sends (backend/src/rcs/message.ts).
import { ExternalLink, Phone, MapPin, CalendarPlus, Copy, LocateFixed, BadgeCheck, Image as ImageIcon } from 'lucide-react'
import clsx from 'clsx'

const CHIP_ICON = { url: ExternalLink, dial: Phone, location: MapPin, calendar: CalendarPlus, copy: Copy, share_location: LocateFixed }
const HEIGHT = { SHORT: 112, MEDIUM: 168, TALL: 264 }   // Google's media heights, in dp

export function Chips({ suggestions }) {
  if (!suggestions?.length) return null
  return (
    <div className="flex flex-wrap gap-1.5 mt-1.5">
      {suggestions.map((s, i) => {
        const Icon = CHIP_ICON[s.type]
        return (
          <span key={i} className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-3 py-1 text-[11px] font-medium text-primary max-w-full">
            {Icon && <Icon size={11} className="flex-shrink-0"/>}<span className="truncate">{s.text || '…'}</span>
          </span>
        )
      })}
    </div>
  )
}

function CardView({ card, width }) {
  const h = HEIGHT[card.mediaHeight ?? 'MEDIUM']
  return (
    <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden flex-shrink-0" style={{ width }}>
      {card.imageUrl && (
        <div className="relative bg-slate-100 flex items-center justify-center overflow-hidden" style={{ height: Math.round(h * 0.6) }}>
          <img src={card.imageUrl} alt="" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }}/>
          <ImageIcon size={20} className="text-slate-300 absolute -z-0"/>
        </div>
      )}
      <div className="p-3">
        {card.title && <p className="text-[12.5px] font-semibold text-slate-900 leading-snug break-words">{card.title}</p>}
        {card.description && <p className="text-[11.5px] text-slate-600 mt-1 leading-snug whitespace-pre-wrap break-words">{card.description}</p>}
      </div>
      {card.suggestions?.length > 0 && (
        <div className="border-t border-slate-100 divide-y divide-slate-100">
          {card.suggestions.map((s, i) => {
            const Icon = CHIP_ICON[s.type]
            return <div key={i} className="px-3 py-2 text-center text-[11.5px] font-medium text-primary flex items-center justify-center gap-1">{Icon && <Icon size={11}/>}{s.text || '…'}</div>
          })}
        </div>
      )}
    </div>
  )
}

/** One message, as the customer sees it. `mine` puts it on the right (what the customer typed). */
export function RcsBubble({ draft, mine = false }) {
  if (!draft) return null
  if (draft.kind === 'text') {
    return (
      <div className={clsx('flex flex-col', mine ? 'items-end' : 'items-start')}>
        <div className={clsx('max-w-[85%] rounded-2xl px-3 py-2 text-[12px] leading-snug whitespace-pre-wrap break-words', mine ? 'bg-primary text-white rounded-br-md' : 'bg-white border border-slate-200 text-slate-800 rounded-bl-md')}>
          {draft.text || <span className="opacity-50">Your message</span>}
        </div>
        {!mine && <Chips suggestions={draft.suggestions}/>}
      </div>
    )
  }
  if (draft.kind === 'card') return <div className="flex flex-col items-start"><CardView card={draft.card} width="86%"/></div>
  return (
    <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
      {draft.cards.map((c, i) => <CardView key={i} card={c} width={draft.width === 'SMALL' ? 120 : 190}/>)}
    </div>
  )
}

/** A phone with a chat in it. `children` are the messages; the brand shows at the top like in Google Messages. */
export function RcsPhone({ brand = 'Your brand', verified = true, children, className }) {
  return (
    <div className={clsx('mx-auto w-[260px] rounded-[28px] border-[6px] border-slate-800 bg-slate-100 overflow-hidden shadow-xl', className)}>
      <div className="bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-2">
        <div className="w-7 h-7 rounded-full bg-primary text-white text-[11px] font-bold flex items-center justify-center flex-shrink-0">{brand.slice(0, 1).toUpperCase()}</div>
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold text-slate-900 truncate flex items-center gap-1">{brand}{verified && <BadgeCheck size={12} className="text-primary flex-shrink-0"/>}</p>
          <p className="text-[9.5px] text-slate-400">Chat · RCS</p>
        </div>
      </div>
      <div className="p-2.5 space-y-2 min-h-[220px] max-h-[430px] overflow-y-auto">{children}</div>
      <div className="px-2.5 pb-2.5"><div className="rounded-full bg-white border border-slate-200 px-3 py-1.5 text-[10.5px] text-slate-400">RCS message</div></div>
    </div>
  )
}

export function RcsPreview({ draft, brand, verified }) {
  return <RcsPhone brand={brand} verified={verified}><RcsBubble draft={draft}/></RcsPhone>
}

export default RcsPreview

/** One line for lists: what the message says. */
export function previewText(draft) {
  if (!draft) return ''
  if (draft.kind === 'text') return draft.text
  const c = draft.kind === 'card' ? draft.card : draft.cards[0]
  return `${draft.kind === 'carousel' ? '▦ ' : '▣ '}${c?.title || c?.description || 'Rich message'}`
}
