/* Controls shared by the Education editors (they sit inside the question's edit popup). */
import { useRef, useState } from 'react'
import clsx from 'clsx'
import { AlertCircle, ChevronDown, ChevronUp, Copy, ExternalLink, FileText, Loader2, Play, Plus, Trash2, Upload, X } from 'lucide-react'
import { NativeSelect } from '../../Select'
import { useBotId } from '../../../constants/webchat'
import { uploadMedia } from '../../../lib/mediaApi'
import { linkError, safeUrl, videoOf } from './common.js'

export const box = 'rounded-xl bg-slate-50 border border-slate-100 p-3.5 space-y-3'
export const heading = 'text-[10px] font-bold uppercase tracking-wider text-slate-400'
export const field = 'input !py-1.5 text-xs w-full'
const smallButton = 'px-3 py-1.5 rounded-lg text-[11px] font-semibold'

/** Edits to a list of items with ids. Always works from the newest list, so an upload that finishes late cannot undo
    what was typed in the meantime. */
export function useItems(items, onChange) {
  const latest = useRef(items)
  latest.current = items
  const commit = (next) => { latest.current = next; onChange(next) }
  return {
    update: (id, patch) => commit(latest.current.map((x) => (x.id === id ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x))),
    add: (item) => commit([...latest.current, item]),
    remove: (id) => commit(latest.current.filter((x) => x.id !== id)),
    move: (index, step) => {
      const j = index + step, next = [...latest.current]
      if (j < 0 || j >= next.length) return
      ;[next[index], next[j]] = [next[j], next[index]]
      commit(next)
    },
  }
}

export function Switch({ on, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className={clsx('relative w-9 h-5 rounded-full transition-colors flex-shrink-0', on ? 'bg-emerald-500' : 'bg-slate-300')}>
      <span className={clsx('absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform', on && 'translate-x-4')}/>
    </button>
  )
}

export function Field({ label, hint, children }) {
  return (
    <label className="block space-y-1 min-w-0">
      <span className="label block">{label}</span>
      {children}
      {hint && <span className="block text-[10px] text-slate-400 leading-snug">{hint}</span>}
    </label>
  )
}

export function TextInput({ label, hint, value, onChange, area, ...props }) {
  return (
    <Field label={label} hint={hint}>
      {area
        ? <textarea className="textarea text-xs w-full" rows={3} value={value || ''} onChange={(e) => onChange(e.target.value)} {...props}/>
        : <input className={field} value={value || ''} onChange={(e) => onChange(e.target.value)} {...props}/>}
    </Field>
  )
}

export function LinkField({ label, value, onChange, placeholder = 'https://' }) {
  const err = linkError(value)
  return (
    <div className="space-y-1 min-w-0">
      {label && <span className="label block">{label}</span>}
      <div className="flex items-center gap-1.5">
        <input className={clsx(field, err && '!border-red-300')} value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} inputMode="url" aria-label={label || 'Link'}/>
        {safeUrl(value) && <a href={safeUrl(value)} target="_blank" rel="noopener noreferrer" title="Open this link" className="p-1.5 rounded-lg text-slate-400 hover:text-primary hover:bg-white flex-shrink-0"><ExternalLink size={13}/></a>}
      </div>
      {err && <p role="alert" className="text-[10px] text-red-500">{err} (the widget ignores it until it is fixed).</p>}
    </div>
  )
}

/* What a button does: carry on, jump to a question in any flow, or open a link. */
export function ActionPicker({ label, url, jump, onChange, flows = [], nodeId }) {
  const [mode, setMode] = useState(url ? 'link' : jump?.nodeId ? 'jump' : 'next')
  const pick = (next) => {
    setMode(next)
    onChange(next === 'link' ? { url: url || '', jump: null } : next === 'jump' ? { url: '', jump: jump || null } : { url: '', jump: null })
  }
  const targets = flows.flatMap((f) => f.nodes.filter((n) => !(f.current && n.id === nodeId)).map((n) => ({ value: `${f.id}::${n.id}`, label: `${f.name} › ${n.label}` })))
  const chosen = jump?.flowId && jump?.nodeId ? `${jump.flowId}::${jump.nodeId}` : ''
  return (
    <div className="space-y-1.5">
      <span className="label block">{label}</span>
      <NativeSelect sm value={mode} onChange={(e) => pick(e.target.value)}>
        <option value="next">Continue to the next step</option>
        <option value="jump">Jump to a question</option>
        <option value="link">Open a link</option>
      </NativeSelect>
      {mode === 'jump' && (
        <>
          <NativeSelect sm value={chosen} onChange={(e) => { const [flowId, id] = e.target.value.split('::'); onChange({ url: '', jump: id ? { flowId, nodeId: id } : null }) }}>
            <option value="">Choose a question…</option>
            {targets.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </NativeSelect>
          {chosen && !targets.some((o) => o.value === chosen) && <p role="alert" className="text-[10px] text-amber-600">That question no longer exists. The chat will continue to the next step.</p>}
        </>
      )}
      {mode === 'link' && <LinkField value={url} onChange={(v) => onChange({ url: v, jump: null })} placeholder="https://your-site.com/admissions"/>}
    </div>
  )
}

/* Sends files one after another; each finished one is handed to onAdd(url, file). */
export function UploadButton({ label, hint, accept, multiple = true, upload = uploadMedia, check, room = Infinity, onAdd }) {
  const botId = useBotId()
  const input = useRef(null)
  const [busy, setBusy] = useState(null)   // { name, pct }
  const [error, setError] = useState('')
  async function send(files) {
    const picked = [...files]
    if (!picked.length) return
    const take = picked.slice(0, Math.max(0, room))
    const problems = picked.length > take.length ? [`No room for ${picked.length - take.length} more.`] : []
    setError('')
    for (const file of take) {
      const wrong = check?.(file)
      if (wrong) { problems.push(wrong); continue }
      setBusy({ name: file.name, pct: 0 })
      try { onAdd(await upload(botId, file, (pct) => setBusy({ name: file.name, pct })), file) } catch (e) { problems.push(e.message) }
    }
    setBusy(null)
    if (problems.length) setError(problems.join(' '))
  }
  return (
    <div className="space-y-1">
      <input ref={input} type="file" multiple={multiple} accept={accept} className="sr-only" tabIndex={-1} aria-label={label} onChange={(e) => { send(e.target.files); e.target.value = '' }}/>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => input.current?.click()} disabled={!!busy || room <= 0}
          className={clsx(smallButton, 'inline-flex items-center gap-1.5 text-white bg-primary hover:bg-primary/90 disabled:opacity-40')}>
          {busy ? <Loader2 size={13} className="animate-spin"/> : <Upload size={13}/>} {busy ? `Uploading ${busy.pct}%` : label}
        </button>
        {hint && <span className="text-[10.5px] text-slate-400">{busy ? busy.name : hint}</span>}
      </div>
      {error && <p role="alert" className="text-[10px] text-red-500">{error}</p>}
    </div>
  )
}

function AddLink({ placeholder, valid, invalidText, disabled, onAdd }) {
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const add = () => {
    const v = draft.trim()
    if (!v) return
    if (!valid(v)) return setError(invalidText)
    onAdd(v); setDraft(''); setError('')
  }
  return (
    <div className="space-y-1">
      <div className="flex gap-1.5">
        <input className={clsx(field, error && '!border-red-300')} value={draft} disabled={disabled} placeholder={placeholder} aria-label={placeholder}
          onChange={(e) => { setDraft(e.target.value); setError('') }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}/>
        <button type="button" onClick={add} disabled={disabled || !draft.trim()} className={clsx(smallButton, 'text-slate-700 bg-white border border-slate-200 hover:border-primary/50 disabled:opacity-40 flex-shrink-0')}>Add</button>
      </div>
      {error && <p role="alert" className="text-[10px] text-red-500">{error}</p>}
    </div>
  )
}

/* Photos or videos: thumbnails, upload, or paste a link. `add` / `removeAt` work on the newest list. */
export function MediaList({ kind, items, max, add, removeAt, accept, check, hint }) {
  const video = kind === 'video'
  const room = max - items.length
  return (
    <div className="space-y-2.5">
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-2.5">
          {items.map((url, i) => {
            const v = video ? videoOf(url) : null
            return (
              <li key={`${url}-${i}`} className="relative w-[84px]" title={url}>
                <span className="relative block h-[60px] rounded-lg overflow-hidden bg-slate-200 border border-slate-200">
                  {!video && <img src={safeUrl(url)} alt="" className="w-full h-full object-cover"/>}
                  {v?.thumb && <img src={v.thumb} alt="" className="w-full h-full object-cover"/>}
                  {v?.kind === 'file' && <video src={`${v.src}#t=0.1`} muted preload="metadata" className="w-full h-full object-cover bg-slate-800"/>}
                  {video && <Play size={15} className={clsx('absolute inset-0 m-auto drop-shadow', v ? 'text-white' : 'text-red-500')}/>}
                </span>
                <button type="button" onClick={() => removeAt(i)} aria-label={`Remove ${kind} ${i + 1}`} className="absolute -right-1.5 -top-1.5 w-[18px] h-[18px] rounded-full bg-white border border-slate-200 text-slate-500 hover:text-red-500 flex items-center justify-center shadow-sm"><X size={10}/></button>
              </li>
            )
          })}
        </ul>
      )}
      <UploadButton label={video ? 'Upload videos' : 'Upload photos'} hint={hint} accept={accept} check={check} room={room} onAdd={add}/>
      <AddLink disabled={room <= 0} onAdd={add}
        placeholder={video ? 'Or paste a YouTube, Vimeo or .mp4 link' : 'Or paste a photo link'}
        valid={(v) => (video ? !!videoOf(v) : !!safeUrl(v))}
        invalidText={video ? 'Paste a YouTube, Vimeo, .mp4 or .webm link starting with https://' : 'Paste a full link starting with https://'}/>
      <p className="text-[10px] text-slate-400">{items.length}/{max}</p>
    </div>
  )
}

/* One attached PDF: upload it, or paste a link to it. */
export function FileLink({ label, value, onChange, upload, check, accept }) {
  return (
    <div className="space-y-1.5">
      <LinkField label={label} value={value} onChange={onChange} placeholder="Upload a PDF below, or paste a link"/>
      <UploadButton label="Upload PDF" accept={accept} multiple={false} upload={upload} check={check} onAdd={(url) => onChange(url)}/>
    </div>
  )
}

/* The list on the left: pick, add, reorder, copy and remove. */
export function ItemList({ title, items, selectedId, onSelect, onAdd, onMove, onDuplicate, onRemove, name, sub, problems }) {
  const [confirm, setConfirm] = useState(null)
  const iconButton = 'p-1 rounded text-slate-400 hover:bg-white disabled:opacity-30'
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between"><p className={heading}>{title} ({items.length})</p>
        <button type="button" onClick={onAdd} className="text-[11px] font-semibold text-primary flex items-center gap-0.5 hover:underline"><Plus size={11}/> Add</button></div>
      <ul className="space-y-1">
        {items.map((item, i) => {
          const active = selectedId === item.id, issues = problems(item)
          return (
            <li key={item.id} className={clsx('rounded-lg border', active ? 'border-primary bg-primary/5' : 'border-slate-200 bg-white')}>
              <button type="button" onClick={() => onSelect(item.id)} className="w-full flex items-center gap-2 p-2 text-left" aria-current={active}>
                <span className="min-w-0 flex-1">
                  <span className={clsx('block text-[11.5px] font-semibold truncate', name(item) ? 'text-slate-800' : 'text-red-500 italic')}>{name(item) || 'Untitled'}</span>
                  <span className="block text-[9.5px] text-slate-400 truncate">{sub(item)}</span>
                </span>
                {issues.length > 0 && <span title={issues.join('\n')}><AlertCircle size={13} className="text-amber-500 flex-shrink-0"/></span>}
              </button>
              {active && (
                <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
                  <button type="button" disabled={i === 0} onClick={() => onMove(i, -1)} aria-label="Move up" className={iconButton}><ChevronUp size={13}/></button>
                  <button type="button" disabled={i === items.length - 1} onClick={() => onMove(i, 1)} aria-label="Move down" className={iconButton}><ChevronDown size={13}/></button>
                  <button type="button" onClick={() => onDuplicate(item)} aria-label="Duplicate" title="Duplicate" className={iconButton}><Copy size={12}/></button>
                  <span className="flex-1"/>
                  {confirm === item.id
                    ? <span className="flex items-center gap-1.5 text-[10px]">Remove? <button type="button" onClick={() => { onRemove(item.id); setConfirm(null) }} className="font-bold text-red-600">Yes</button><button type="button" onClick={() => setConfirm(null)} className="font-semibold text-slate-500">No</button></span>
                    : <button type="button" onClick={() => setConfirm(item.id)} aria-label="Remove" title="Remove" className={clsx(iconButton, 'hover:text-red-500')}><Trash2 size={12}/></button>}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function EmptyList({ icon: Icon = FileText, title, note, addLabel, onAdd, onSamples }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center space-y-2">
      <Icon size={22} className="mx-auto text-slate-300"/>
      <p className="text-[12px] font-semibold text-slate-600">{title}</p>
      <p className="text-[10.5px] text-slate-400">{note}</p>
      <div className="flex justify-center gap-2 pt-1">
        <button type="button" onClick={onAdd} className={clsx(smallButton, 'text-white bg-primary flex items-center gap-1')}><Plus size={12}/> {addLabel}</button>
        {onSamples && <button type="button" onClick={onSamples} className={clsx(smallButton, 'text-slate-600 bg-slate-100 hover:bg-slate-200')}>Start from the samples</button>}
      </div>
    </div>
  )
}

export function Problems({ list }) {
  if (!list.length) return null
  return (
    <div role="status" className="rounded-lg bg-amber-50 border border-amber-100 px-3 py-2 text-[10.5px] text-amber-800 space-y-0.5">
      {list.map((p) => <p key={p} className="flex items-start gap-1.5"><AlertCircle size={11} className="mt-px flex-shrink-0"/>{p}</p>)}
    </div>
  )
}

export function Preview({ children }) {
  return (
    <div className="space-y-1.5 min-w-0">
      <p className={heading}>Visitor preview</p>
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-2.5 max-h-[520px] overflow-y-auto wc-scroll">{children}</div>
      <p className="text-[10px] text-slate-400">Buttons do not send anything here.</p>
    </div>
  )
}
