// RcsBuilder.jsx — build one RCS message (text, rich card or carousel, with buttons) and see it on a phone as you type.
// Limits and the "what is wrong" list come from the same file the server checks with (backend/src/rcs/message.ts).
import { Plus, Trash2, AlertCircle, CheckCircle2 } from 'lucide-react'
import clsx from 'clsx'
import { LIMITS, problems } from '../../../backend/src/rcs/message'
import { NativeSelect } from '../Select'
import { RcsPreview } from './RcsPreview'

export const emptyCard = () => ({ title: '', description: '', imageUrl: '', mediaHeight: 'MEDIUM', suggestions: [] })
export const emptyDraft = (kind = 'text') =>
  kind === 'text' ? { kind: 'text', text: '', suggestions: [] }
  : kind === 'card' ? { kind: 'card', card: emptyCard() }
  : { kind: 'carousel', width: 'MEDIUM', cards: [emptyCard(), emptyCard()] }

const SUGGESTION_TYPES = [
  ['reply', 'Quick reply'], ['url', 'Open a link'], ['dial', 'Call a number'], ['location', 'Show on map'],
  ['calendar', 'Add to calendar'], ['share_location', 'Ask for their location'], ['copy', 'Copy a code'],
]
const newSuggestion = (type) => ({
  reply: { type, text: '' }, url: { type, text: '', url: 'https://' }, dial: { type, text: '', phone: '+91' },
  location: { type, text: '', lat: 17.385, lng: 78.4867, label: '' }, calendar: { type, text: 'Add to calendar', title: '', start: '', end: '' },
  share_location: { type, text: 'Share my location' }, copy: { type, text: 'Copy code', copyText: '' },
})[type]

const Counter = ({ n, max }) => <span className={clsx('text-[10px] tabular-nums', n > max ? 'text-red-500 font-semibold' : 'text-slate-400')}>{n}/{max}</span>
const Field = ({ label, count, max, children }) => (
  <label className="block">
    <span className="flex items-center justify-between mb-1"><span className="text-[11px] font-medium text-slate-600">{label}</span>{max && <Counter n={count} max={max}/>}</span>
    {children}
  </label>
)

function SuggestionRow({ s, onChange, onRemove }) {
  const set = (patch) => onChange({ ...s, ...patch })
  const toLocal = (iso) => (iso ? iso.slice(0, 16) : '')
  return (
    <div className="rounded-lg border border-surface-border p-2 space-y-1.5 bg-slate-50/60">
      <div className="flex gap-1.5">
        <div className="w-40 flex-shrink-0">
          <NativeSelect sm aria-label="Button type" value={s.type} onChange={(v) => onChange({ ...newSuggestion(v), text: s.text || newSuggestion(v).text })}>
            {SUGGESTION_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </NativeSelect>
        </div>
        <input aria-label="Button label" className="input-sm flex-1 min-w-0" placeholder="Button text" value={s.text} onChange={(e) => set({ text: e.target.value })}/>
        <Counter n={s.text.length} max={LIMITS.label}/>
        <button type="button" aria-label="Remove button" onClick={onRemove} className="p-1 text-slate-400 hover:text-red-500"><Trash2 size={13}/></button>
      </div>
      {s.type === 'url' && <input aria-label="Link" className="input-sm" placeholder="https://" value={s.url} onChange={(e) => set({ url: e.target.value })}/>}
      {s.type === 'dial' && <input aria-label="Phone number" className="input-sm" placeholder="+91 98765 43210" value={s.phone} onChange={(e) => set({ phone: e.target.value.replace(/\s/g, '') })}/>}
      {s.type === 'location' && (
        <div className="grid grid-cols-3 gap-1.5">
          <input aria-label="Latitude" type="number" step="any" className="input-sm" value={s.lat} onChange={(e) => set({ lat: Number(e.target.value) })}/>
          <input aria-label="Longitude" type="number" step="any" className="input-sm" value={s.lng} onChange={(e) => set({ lng: Number(e.target.value) })}/>
          <input aria-label="Place name" className="input-sm" placeholder="Place name" value={s.label ?? ''} onChange={(e) => set({ label: e.target.value })}/>
        </div>
      )}
      {s.type === 'calendar' && (
        <div className="grid grid-cols-3 gap-1.5">
          <input aria-label="Event title" className="input-sm" placeholder="Event title" value={s.title} onChange={(e) => set({ title: e.target.value })}/>
          <input aria-label="Starts" type="datetime-local" className="input-sm" value={toLocal(s.start)} onChange={(e) => set({ start: e.target.value })}/>
          <input aria-label="Ends" type="datetime-local" className="input-sm" value={toLocal(s.end)} onChange={(e) => set({ end: e.target.value })}/>
        </div>
      )}
      {s.type === 'copy' && <input aria-label="Text to copy" className="input-sm" placeholder="e.g. a coupon code" value={s.copyText} onChange={(e) => set({ copyText: e.target.value })}/>}
    </div>
  )
}

function Suggestions({ items, onChange, max }) {
  return (
    <div className="space-y-1.5">
      {items.map((s, i) => (
        <SuggestionRow key={i} s={s} onChange={(n) => onChange(items.map((x, j) => (j === i ? n : x)))} onRemove={() => onChange(items.filter((_, j) => j !== i))}/>
      ))}
      {items.length < max && (
        <button type="button" onClick={() => onChange([...items, newSuggestion('reply')])} className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline">
          <Plus size={12}/> Add button ({items.length}/{max})
        </button>
      )}
    </div>
  )
}

function CardFields({ card, onChange, label }) {
  const set = (patch) => onChange({ ...card, ...patch })
  return (
    <div className="space-y-2">
      {label && <p className="text-[11px] font-bold text-slate-700">{label}</p>}
      <Field label="Image link (optional)"><input className="input-sm" placeholder="https://… a public .jpg or .png" value={card.imageUrl ?? ''} onChange={(e) => set({ imageUrl: e.target.value })}/></Field>
      {card.imageUrl && (
        <Field label="Image height">
          <NativeSelect sm aria-label="Image height" value={card.mediaHeight ?? 'MEDIUM'} onChange={(v) => set({ mediaHeight: v })}>
            <option value="SHORT">Short</option><option value="MEDIUM">Medium</option><option value="TALL">Tall</option>
          </NativeSelect>
        </Field>
      )}
      <Field label="Title" count={card.title?.length ?? 0} max={LIMITS.title}><input className="input-sm" value={card.title ?? ''} onChange={(e) => set({ title: e.target.value })}/></Field>
      <Field label="Text" count={card.description?.length ?? 0} max={LIMITS.description}><textarea rows={3} className="input-sm resize-none" value={card.description ?? ''} onChange={(e) => set({ description: e.target.value })}/></Field>
      <Suggestions items={card.suggestions} max={LIMITS.suggestionsPerCard} onChange={(suggestions) => set({ suggestions })}/>
    </div>
  )
}

export default function RcsBuilder({ draft, onChange, brand, verified = true, showPreview = true }) {
  const issues = problems(draft)
  const kinds = [['text', 'Text'], ['card', 'Rich card'], ['carousel', 'Carousel']]
  return (
    <div className={clsx('grid gap-5', showPreview && 'lg:grid-cols-[1fr_290px]')}>
      <div className="space-y-3 min-w-0">
        <div className="inline-flex rounded-lg border border-surface-border p-0.5 bg-slate-50" role="tablist" aria-label="Message type">
          {kinds.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={draft.kind === k} onClick={() => draft.kind !== k && onChange(emptyDraft(k))}
              className={clsx('px-3 py-1.5 text-[11px] font-semibold rounded-md transition-colors', draft.kind === k ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-800')}>{l}</button>
          ))}
        </div>

        {draft.kind === 'text' && (
          <>
            <Field label="Message" count={draft.text.length} max={LIMITS.text}>
              <textarea rows={5} className="input-sm resize-none" placeholder="Write your message" value={draft.text} onChange={(e) => onChange({ ...draft, text: e.target.value })}/>
            </Field>
            <Suggestions items={draft.suggestions} max={LIMITS.suggestionsPerMessage} onChange={(suggestions) => onChange({ ...draft, suggestions })}/>
          </>
        )}
        {draft.kind === 'card' && <CardFields card={draft.card} onChange={(card) => onChange({ ...draft, card })}/>}
        {draft.kind === 'carousel' && (
          <div className="space-y-3">
            <Field label="Card width">
              <NativeSelect sm aria-label="Card width" value={draft.width} onChange={(v) => onChange({ ...draft, width: v })}>
                <option value="SMALL">Small</option><option value="MEDIUM">Medium</option>
              </NativeSelect>
            </Field>
            {draft.cards.map((c, i) => (
              <div key={i} className="rounded-xl border border-surface-border p-3 relative">
                {draft.cards.length > LIMITS.carouselMin && (
                  <button type="button" aria-label={`Remove card ${i + 1}`} onClick={() => onChange({ ...draft, cards: draft.cards.filter((_, j) => j !== i) })} className="absolute top-2.5 right-2.5 p-1 text-slate-400 hover:text-red-500"><Trash2 size={13}/></button>
                )}
                <CardFields label={`Card ${i + 1}`} card={c} onChange={(n) => onChange({ ...draft, cards: draft.cards.map((x, j) => (j === i ? n : x)) })}/>
              </div>
            ))}
            {draft.cards.length < LIMITS.carouselMax && (
              <button type="button" onClick={() => onChange({ ...draft, cards: [...draft.cards, emptyCard()] })} className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"><Plus size={12}/> Add card ({draft.cards.length}/{LIMITS.carouselMax})</button>
            )}
          </div>
        )}

        <div role="status" className={clsx('rounded-lg border px-3 py-2 text-[11px]', issues.length ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-700')}>
          {issues.length === 0
            ? <span className="flex items-center gap-1.5"><CheckCircle2 size={12}/> Ready to send. Google will accept this message.</span>
            : <ul className="space-y-0.5">{issues.slice(0, 5).map((m, i) => <li key={i} className="flex gap-1.5"><AlertCircle size={12} className="flex-shrink-0 mt-px"/>{m}</li>)}{issues.length > 5 && <li>…and {issues.length - 5} more.</li>}</ul>}
        </div>
      </div>
      {showPreview && <div className="lg:sticky lg:top-2 self-start"><RcsPreview draft={draft} brand={brand} verified={verified}/></div>}
    </div>
  )
}
