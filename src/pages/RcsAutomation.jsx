// RcsAutomation.jsx — automatic replies: when a customer's message has certain words, they tap a button, or they write for the first time.
// Rules are demo data kept in this page; the server will run them against real incoming messages. STOP / START are always handled.
import { useState } from 'react'
import { Plus, Pencil, Trash2, X, ShieldCheck, Zap } from 'lucide-react'
import clsx from 'clsx'
import { problems } from '../../backend/src/rcs/message'
import { INIT_RULES } from '../constants/rcsMock'
import { useApp } from '../context/AppContext'
import { useRcsSettings } from '../lib/rcsSettings'
import RcsBuilder, { emptyDraft } from '../components/rcs/RcsBuilder'
import { NativeSelect } from '../components/Select'
import { previewText } from '../components/rcs/RcsPreview'

const TRIGGERS = {
  keyword: 'Customer writes certain words',
  button: 'Customer taps a button',
  first: "Customer's first message",
  any: 'Any message (when no other rule fits)',
}
const triggerText = (r) => (r.trigger === 'keyword' || r.trigger === 'button' ? `${r.trigger === 'keyword' ? 'Words' : 'Button'}: ${r.words.join(', ')}` : TRIGGERS[r.trigger])

function RuleEditor({ initial, brand, onClose, onSave }) {
  const [rule, setRule] = useState(initial)
  const [words, setWords] = useState(initial.words.join(', '))
  const needsWords = rule.trigger === 'keyword' || rule.trigger === 'button'
  const list = words.split(',').map((w) => w.trim()).filter(Boolean)
  const issues = [...(rule.name.trim() ? [] : ['Name the rule.']), ...(needsWords && list.length === 0 ? [rule.trigger === 'keyword' ? 'Add at least one word.' : 'Add the text of the button.'] : []), ...problems(rule.draft)]
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="Automation rule">
      <div className="bg-white rounded-xl shadow-modal w-full max-w-4xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-surface-border"><p className="text-[13px] font-bold text-slate-800">{initial.id ? 'Edit rule' : 'New rule'}</p><button aria-label="Close" onClick={onClose} className="p-1 text-slate-400"><X size={15}/></button></div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block"><span className="label">Rule name</span><input className="input" value={rule.name} onChange={(e) => setRule({ ...rule, name: e.target.value })}/></label>
            <div><span className="label">When</span><NativeSelect aria-label="When" value={rule.trigger} onChange={(v) => setRule({ ...rule, trigger: v })}>{Object.entries(TRIGGERS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</NativeSelect></div>
          </div>
          {needsWords && <label className="block"><span className="label">{rule.trigger === 'keyword' ? 'Words (separate with commas)' : 'Button text (as it appears on the button)'}</span><input className="input" value={words} onChange={(e) => setWords(e.target.value)} placeholder={rule.trigger === 'keyword' ? 'price, cost, how much' : 'Track my order'}/></label>}
          <div><p className="label">Then reply with</p><RcsBuilder draft={rule.draft} onChange={(draft) => setRule({ ...rule, draft })} brand={brand}/></div>
        </div>
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-surface-border">
          <span className="text-[10.5px] text-amber-700 truncate">{issues[0]}</span>
          <div className="flex gap-2"><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={issues.length > 0} onClick={() => onSave({ ...rule, name: rule.name.trim(), words: needsWords ? list : [] })}>Save rule</button></div>
        </div>
      </div>
    </div>
  )
}

export default function RcsAutomation() {
  const { activeBotId } = useApp()
  const [settings] = useRcsSettings(activeBotId)
  const [rules, setRules] = useState(INIT_RULES)
  const [editing, setEditing] = useState(null)

  const save = (r) => { setRules((all) => (r.id ? all.map((x) => (x.id === r.id ? r : x)) : [{ ...r, id: `r${Date.now()}`, active: true, hits: 0 }, ...all])); setEditing(null) }

  return (
    <div className="space-y-4">
      <div className="page-header">
        <div><h1 className="page-title">RCS Automation</h1><p className="section-sub">Reply automatically. The first rule that fits answers; a person can take over any time from the inbox.</p></div>
        <button className="btn-primary" onClick={() => setEditing({ name: '', trigger: 'keyword', words: [], draft: emptyDraft('text') })}><Plus size={12}/> New rule</button>
      </div>

      <div className="card p-3.5 flex gap-3 items-start">
        <ShieldCheck size={16} className="text-primary mt-0.5 flex-shrink-0"/>
        <div className="min-w-0"><p className="text-[12.5px] font-semibold text-slate-800">STOP and START (always on)</p>
          <p className="text-[11px] text-slate-500 mt-0.5">When someone writes STOP, they get this confirmation and are never messaged again until they write START. Change the wording in Settings &gt; RCS. Google also sends its own opt-out signal, which we honour too.</p>
          <p className="text-[11px] text-slate-600 mt-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5">{settings.stopReply}</p></div>
      </div>

      <div className="space-y-2.5">
        {rules.map((r) => (
          <div key={r.id} className={clsx('card p-3.5 flex gap-3 items-start', !r.active && 'opacity-60')}>
            <Zap size={15} className="text-primary mt-0.5 flex-shrink-0"/>
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-semibold text-slate-800">{r.name}</p>
              <p className="text-[11px] text-slate-500">{triggerText(r)} · used {r.hits.toLocaleString('en-IN')} times</p>
              <p className="text-[11.5px] text-slate-600 mt-1.5 line-clamp-2">{previewText(r.draft)}</p>
            </div>
            <button role="switch" aria-checked={r.active} aria-label={`${r.name} is ${r.active ? 'on' : 'off'}`} onClick={() => setRules((all) => all.map((x) => (x.id === r.id ? { ...x, active: !x.active } : x)))}
              className={clsx('relative w-9 h-5 rounded-full transition-colors flex-shrink-0 mt-0.5', r.active ? 'bg-primary' : 'bg-slate-300')}><span className={clsx('absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all', r.active ? 'left-[18px]' : 'left-0.5')}/></button>
            <button aria-label={`Edit ${r.name}`} className="p-1.5 text-slate-400 hover:text-primary" onClick={() => setEditing(r)}><Pencil size={13}/></button>
            <button aria-label={`Delete ${r.name}`} className="p-1.5 text-slate-400 hover:text-red-500" onClick={() => window.confirm(`Delete "${r.name}"?`) && setRules((all) => all.filter((x) => x.id !== r.id))}><Trash2 size={13}/></button>
          </div>
        ))}
        {rules.length === 0 && <p className="card p-8 text-center text-xs text-slate-400">No rules yet. Add one to answer common questions automatically.</p>}
      </div>

      {editing && <RuleEditor initial={editing} brand={settings.brandName} onClose={() => setEditing(null)} onSave={save}/>}
    </div>
  )
}
