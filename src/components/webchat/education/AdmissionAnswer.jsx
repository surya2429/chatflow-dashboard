/* Admissions, as the visitor sees it: new or existing parent, how many children, then one block per child
   (name, class and date of birth). */
import { useId, useState } from 'react'
import clsx from 'clsx'
import { Check, UserCheck, UserPlus } from 'lucide-react'
import { ymd } from './common.js'
import { MAX_NAME, admissionSummary, childErrors, dobRange, maxChildrenOf, parentTypesOf, resizeChildren, standardsOf } from './admission.js'
import { MainButton, card, tone } from './ui'

const ICONS = { new: UserPlus, existing: UserCheck }

function Step({ n, label, t, accent }) {
  return (
    <p className="flex items-center gap-1.5 text-[11.5px] font-bold" style={{ color: t.ink }}>
      <span className="w-[18px] h-[18px] rounded-full text-[10px] text-white flex items-center justify-center" style={{ background: accent }}>{n}</span>{label}
    </p>
  )
}

export default function AdmissionAnswer({ accent = '#0066ff', dark = false, onSubmit, data = {}, today = ymd(new Date()) }) {
  const t = tone(dark), uid = useId()
  const types = parentTypesOf(data), standards = standardsOf(data), max = maxChildrenOf(data), range = dobRange(today)
  const [parent, setParent] = useState('')
  const [children, setChildren] = useState([])
  const [tried, setTried] = useState(false)
  const errors = children.map((c) => childErrors(c, today, standards))
  const complete = !!parent && children.length > 0 && errors.every((e) => Object.keys(e).length === 0)
  const update = (i, patch) => setChildren((list) => list.map((c, k) => (k === i ? { ...c, ...patch } : c)))
  const field = (bad) => ({ background: t.fill, border: `1.5px solid ${bad ? '#ef4444' : t.line}`, color: t.ink, colorScheme: dark ? 'dark' : 'light' })

  const submit = () => {
    setTried(true)
    if (complete) onSubmit?.(admissionSummary(types.find((x) => x.id === parent).label, children))
  }

  return (
    <div className="w-full space-y-3">
      <div className="space-y-1.5">
        <Step n={1} label="Are you a new or existing parent?" t={t} accent={accent}/>
        <div role="radiogroup" aria-label="Parent type" className="grid grid-cols-2 gap-1.5">
          {types.map(({ id, label }) => {
            const Icon = ICONS[id], on = parent === id
            return (
              <button key={id} type="button" role="radio" aria-checked={on} onClick={() => setParent(id)}
                className="relative flex flex-col items-center gap-1 py-3 px-1 rounded-2xl text-[11.5px] font-bold transition-transform active:scale-[0.98]"
                style={{ background: on ? `${accent}16` : t.surface, border: `1.5px solid ${on ? accent : t.line}`, color: on ? accent : t.ink }}>
                {on && <Check size={12} className="absolute top-1.5 right-1.5"/>}
                <Icon size={18}/>{label}
              </button>
            )
          })}
        </div>
        {tried && !parent && <p role="alert" className="text-[10.5px] text-red-500">Choose one to continue.</p>}
      </div>

      <div className="space-y-1.5">
        <Step n={2} label="How many children are seeking admission?" t={t} accent={accent}/>
        <div role="radiogroup" aria-label="Number of children" className="flex flex-wrap gap-1.5">
          {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" role="radio" aria-checked={children.length === n} onClick={() => setChildren((list) => resizeChildren(list, n))}
              className="w-9 h-9 rounded-xl text-[12.5px] font-bold"
              style={children.length === n ? { background: accent, color: '#fff' } : { color: t.ink, border: `1.5px solid ${t.line}`, background: t.surface }}>{n}</button>
          ))}
        </div>
        {tried && children.length === 0 && <p role="alert" className="text-[10.5px] text-red-500">Choose the number of children.</p>}
      </div>

      {children.length > 0 && (
        <div className="space-y-1.5">
          <Step n={3} label="Child details" t={t} accent={accent}/>
          {children.map((child, i) => {
            const e = tried ? errors[i] : {}
            return (
              <fieldset key={i} className="rounded-2xl p-2.5 space-y-2 min-w-0" style={card(t)}>
                <legend className="sr-only">Child {i + 1}</legend>
                <p aria-hidden="true" className="text-[10px] font-bold uppercase tracking-wide" style={{ color: accent }}>Child {i + 1}</p>
                <label htmlFor={`${uid}-name-${i}`} className="block text-[10px] font-semibold space-y-0.5" style={{ color: t.soft }}>Child’s name
                  <input id={`${uid}-name-${i}`} value={child.name} maxLength={MAX_NAME} placeholder="Full name" autoComplete="off" onChange={(ev) => update(i, { name: ev.target.value })} aria-invalid={!!e.name}
                    className="w-full h-9 rounded-lg px-2 text-[11.5px] font-medium outline-none" style={field(e.name)}/>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label htmlFor={`${uid}-class-${i}`} className="block text-[10px] font-semibold space-y-0.5 min-w-0" style={{ color: t.soft }}>Admission to
                    <select id={`${uid}-class-${i}`} value={child.standard} onChange={(ev) => update(i, { standard: ev.target.value })} aria-invalid={!!e.standard}
                      className={clsx('w-full h-9 rounded-lg px-2 text-[11.5px] font-medium outline-none')} style={field(e.standard)}>
                      <option value="">Select class</option>
                      {standards.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                  <label htmlFor={`${uid}-dob-${i}`} className="block text-[10px] font-semibold space-y-0.5 min-w-0" style={{ color: t.soft }}>Date of birth
                    <input id={`${uid}-dob-${i}`} type="date" value={child.dob} min={range.min} max={range.max} onChange={(ev) => update(i, { dob: ev.target.value })} aria-invalid={!!e.dob}
                      className="w-full h-9 rounded-lg px-2 text-[11.5px] font-medium outline-none" style={field(e.dob)}/>
                  </label>
                </div>
                {(e.name || e.standard || e.dob) && <p role="alert" className="text-[10.5px] text-red-500">{[e.name, e.standard, e.dob].filter(Boolean).join('. ')}.</p>}
              </fieldset>
            )
          })}
        </div>
      )}

      <MainButton accent={accent} onClick={submit} aria-disabled={!complete} className={complete ? '' : 'opacity-60'}>{(data.submitLabel || '').trim() || 'Submit'}</MainButton>
    </div>
  )
}
