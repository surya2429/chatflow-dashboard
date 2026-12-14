// RcsCampaigns.jsx — send one RCS message to many people: build it, pick who gets it, check Google's rules, schedule it.
// Campaigns are saved in this browser for now: nothing is sent until the server sends them through your connected RCS agent.
import { useMemo, useState } from 'react'
import { Plus, X, ArrowLeft, ArrowRight, AlertTriangle, Info, Check } from 'lucide-react'
import clsx from 'clsx'
import { inStartingHours, plainText, problems, neededFeatures } from '../../backend/src/rcs/message'
import { planAudience, sendCount } from '../../backend/src/rcs/campaign'
import { INIT_CAMPAIGNS, INIT_CONTACTS } from '../constants/rcsMock'
import { useApp } from '../context/AppContext'
import { useRcsSettings } from '../lib/rcsSettings'
import RcsBuilder, { emptyDraft } from '../components/rcs/RcsBuilder'
import { NativeSelect } from '../components/Select'
import { previewText } from '../components/rcs/RcsPreview'

const TRAFFIC = [
  ['PROMOTION', 'Promotion', 'Offers and marketing. People can be sent only a few of these a month.'],
  ['TRANSACTION', 'Transaction', 'Orders, payments, bookings.'],
  ['SERVICEREQUEST', 'Service update', 'An answer to something the customer asked for.'],
  ['ACKNOWLEDGEMENT', 'Acknowledgement', 'Confirming you got their request.'],
]
const STEPS = ['Message', 'Audience', 'Rules and time', 'Review']
const pct = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '—')

function Wizard({ settings, contacts, onClose, onSave }) {
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [draft, setDraft] = useState(emptyDraft('card'))
  const [tag, setTag] = useState('')                        // '' = everyone
  const [traffic, setTraffic] = useState(settings.defaultTraffic)
  const [fallback, setFallback] = useState(settings.smsFallback)
  const [when, setWhen] = useState('now')
  const [at, setAt] = useState('')

  const tags = useMemo(() => [...new Set(contacts.flatMap((c) => c.tags))].sort(), [contacts])
  const chosen = contacts.filter((c) => !tag || c.tags.includes(tag))
  const audience = planAudience(chosen, { traffic, smsFallback: fallback, frequencyCap: settings.frequencyCap })
  const sendAt = when === 'now' ? new Date() : at ? new Date(at) : null
  const hoursApply = settings.startHoursOn && traffic !== 'AUTHENTICATION'
  const outsideHours = hoursApply && sendAt && !inStartingHours(sendAt, settings.startFrom, settings.startTo)

  const blockers = [
    ...(name.trim() ? [] : ['Give the campaign a name.']),
    ...problems(draft),
    ...(sendCount(audience) === 0 ? ['Nobody would get this message. Choose another audience.'] : []),
    ...(when === 'later' && !at ? ['Choose when to send it.'] : []),
    ...(when === 'later' && sendAt && sendAt.getTime() < Date.now() ? ['That time has passed.'] : []),
    ...(outsideHours ? [`Google lets a business start a chat only between ${settings.startFrom}:00 and ${settings.startTo}:00 India time. Pick a time in that window.`] : []),
  ]
  const stepBlock = step === 0 ? [...(name.trim() ? [] : ['Give the campaign a name.']), ...problems(draft)] : []

  const Row = ({ k, v, warn }) => <div className={clsx('flex justify-between gap-3 py-1.5 text-[11.5px] border-b border-surface-border last:border-0', warn && 'text-amber-700')}><span>{k}</span><span className="font-semibold tabular-nums">{v}</span></div>

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="New campaign">
      <div className="bg-white rounded-xl shadow-modal w-full max-w-4xl max-h-[92vh] flex flex-col">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-surface-border">
          <p className="text-[13px] font-bold text-slate-800 flex-1">New campaign</p>
          <ol className="hidden sm:flex items-center gap-1.5 text-[10.5px] font-semibold">
            {STEPS.map((s, i) => <li key={s} aria-current={i === step ? 'step' : undefined} className={clsx('px-2 py-1 rounded-full', i === step ? 'bg-primary text-white' : i < step ? 'bg-primary-50 text-primary' : 'bg-slate-100 text-slate-400')}>{i + 1}. {s}</li>)}
          </ol>
          <button aria-label="Close" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700"><X size={15}/></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {step === 0 && (
            <div className="space-y-4">
              <label className="block max-w-sm"><span className="label">Campaign name (only you see this)</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Diwali sale"/></label>
              <RcsBuilder draft={draft} onChange={setDraft} brand={settings.brandName}/>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3 max-w-lg">
              <p className="text-[12px] text-slate-600">Who should get it?</p>
              <div className="flex flex-wrap gap-1.5">
                {[['', 'Everyone'], ...tags.map((t) => [t, t])].map(([v, l]) => (
                  <button key={v} onClick={() => setTag(v)} aria-pressed={tag === v} className={clsx('px-3 py-1.5 rounded-full text-[11px] font-semibold border', tag === v ? 'bg-primary text-white border-primary' : 'bg-white text-slate-600 border-surface-border hover:border-primary/40')}>{l}</button>
                ))}
              </div>
              <p className="text-[11.5px] text-slate-500">{chosen.length} contacts match. People who replied STOP are always left out.</p>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4 max-w-xl">
              <div>
                <span className="label">What kind of message is it?</span>
                <NativeSelect aria-label="Message type" value={traffic} onChange={setTraffic}>{TRAFFIC.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</NativeSelect>
                <p className="text-[10.5px] text-slate-400 mt-1">{TRAFFIC.find(([v]) => v === traffic)?.[2]} Google uses this to apply its rules and to price the message.</p>
              </div>
              <label className="flex items-start gap-2.5 text-[11.5px] text-slate-700">
                <input type="checkbox" className="mt-0.5 accent-[rgb(var(--accent))]" checked={fallback} onChange={(e) => setFallback(e.target.checked)}/>
                <span><b>Send an SMS to phones without RCS.</b> They get the plain-text version{neededFeatures(draft).length ? ' (cards and buttons become text and links)' : ''}. SMS is billed by your SMS provider and needs your registered sender details.</span>
              </label>
              <div>
                <span className="label">When</span>
                <div className="flex gap-2 items-center flex-wrap">
                  {[['now', 'Send now'], ['later', 'Pick a time']].map(([v, l]) => <button key={v} onClick={() => setWhen(v)} aria-pressed={when === v} className={clsx('px-3 py-1.5 rounded-lg text-[11px] font-semibold border', when === v ? 'bg-primary text-white border-primary' : 'bg-white text-slate-600 border-surface-border')}>{l}</button>)}
                  {when === 'later' && <input aria-label="Send at" type="datetime-local" className="input-sm w-52" value={at} onChange={(e) => setAt(e.target.value)}/>}
                </div>
                {outsideHours && <p role="alert" className="mt-2 flex gap-1.5 text-[11px] text-amber-800 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5"><AlertTriangle size={12} className="mt-px flex-shrink-0"/>This is outside {settings.startFrom}:00 to {settings.startTo}:00 India time, when Google does not allow a business to start a chat.</p>}
              </div>
              {traffic === 'PROMOTION' && <p className="flex gap-1.5 text-[11px] text-slate-500"><Info size={12} className="mt-px flex-shrink-0"/>Promotions: nobody is sent more than {settings.frequencyCap} in 28 days (change this in Settings &gt; RCS). Google starts new agents at 2.</p>}
            </div>
          )}

          {step === 3 && (
            <div className="grid md:grid-cols-2 gap-5">
              <div>
                <p className="text-[12px] font-bold text-slate-800 mb-1">{name || 'Untitled campaign'}</p>
                <p className="text-[11px] text-slate-500 mb-3">{previewText(draft)}</p>
                <Row k="People in the audience" v={audience.total}/>
                <Row k="Get it as RCS" v={audience.send.rcs}/>
                <Row k="Get it by SMS (no RCS)" v={audience.send.sms}/>
                <Row k="Checked just before sending" v={audience.send.unknown}/>
                <Row k="Left out: said STOP" v={audience.skipped.optedOut} warn={audience.skipped.optedOut > 0}/>
                <Row k="Left out: reached the 28-day limit" v={audience.skipped.capped} warn={audience.skipped.capped > 0}/>
                <Row k="Left out: no RCS and SMS is off" v={audience.skipped.noFallback} warn={audience.skipped.noFallback > 0}/>
                <Row k="Left out: bad or repeated number" v={audience.skipped.badNumber} warn={audience.skipped.badNumber > 0}/>
                <Row k="When" v={when === 'now' ? 'As soon as sending is on' : at ? new Date(at).toLocaleString('en-IN') : '—'}/>
              </div>
              <div>
                {blockers.length > 0
                  ? <ul role="alert" className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11.5px] text-amber-800">{blockers.map((b, i) => <li key={i} className="flex gap-1.5"><AlertTriangle size={12} className="mt-px flex-shrink-0"/>{b}</li>)}</ul>
                  : <p className="flex gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[11.5px] text-emerald-700"><Check size={13} className="flex-shrink-0 mt-px"/>Everything checks out.</p>}
                <p className="mt-3 text-[11px] text-slate-500">Nothing is sent from this screen yet. The campaign is saved, and goes out once your RCS agent is connected and sending is switched on.</p>
                {fallback && audience.send.sms > 0 && <p className="mt-2 text-[10.5px] text-slate-400">SMS text: {plainText(draft).slice(0, 160)}{plainText(draft).length > 160 ? '…' : ''}</p>}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-surface-border">
          <button className="btn-ghost" disabled={step === 0} onClick={() => setStep(step - 1)}><ArrowLeft size={12}/> Back</button>
          {stepBlock.length > 0 && step === 0 && <span className="text-[10.5px] text-amber-700 truncate">{stepBlock[0]}</span>}
          {step < 3
            ? <button className="btn-primary" disabled={stepBlock.length > 0} onClick={() => setStep(step + 1)}>Next <ArrowRight size={12}/></button>
            : <button className="btn-primary" disabled={blockers.length > 0} onClick={() => onSave({ name: name.trim(), draft, traffic, when: when === 'now' ? 'Ready to send' : new Date(at).toLocaleString('en-IN'), planned: sendCount(audience), fallback })}>Save campaign</button>}
        </div>
      </div>
    </div>
  )
}

export default function RcsCampaigns() {
  const { activeBotId } = useApp()
  const [settings] = useRcsSettings(activeBotId)
  const [campaigns, setCampaigns] = useState(INIT_CAMPAIGNS)
  const [creating, setCreating] = useState(false)

  return (
    <div className="space-y-4">
      <div className="page-header">
        <div><h1 className="page-title">RCS Campaigns</h1><p className="section-sub">Send a card, carousel or message with buttons to many people at once.</p></div>
        <button className="btn-primary" onClick={() => setCreating(true)}><Plus size={12}/> New campaign</button>
      </div>
      <p className="flex gap-1.5 rounded-lg border border-surface-border bg-white px-3 py-2 text-[11px] text-slate-500"><Info size={12} className="mt-px flex-shrink-0"/>The numbers below are samples. New campaigns are saved here, and are sent once your RCS agent is connected (Installation).</p>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {campaigns.map((c) => (
          <div key={c.id} className="card p-4">
            <div className="flex items-start gap-2"><p className="text-[13px] font-semibold text-slate-800 flex-1 min-w-0 truncate">{c.name}</p>
              <span className={clsx('rounded-full px-2 py-0.5 text-[10px] font-semibold', c.status === 'sent' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700')}>{c.status === 'sent' ? 'Sent' : c.status === 'scheduled' ? 'Scheduled' : 'Saved'}</span></div>
            <p className="text-[11px] text-slate-400 mt-0.5">{TRAFFIC.find(([v]) => v === c.traffic)?.[1]} · {c.when}</p>
            <p className="text-[11.5px] text-slate-600 mt-2 line-clamp-2">{previewText(c.draft)}</p>
            {c.status === 'sent' ? (
              <dl className="grid grid-cols-4 gap-2 mt-3 text-center">
                {[['Sent', c.sent.toLocaleString('en-IN')], ['Delivered', pct(c.delivered, c.sent)], ['Read', pct(c.read, c.delivered)], ['Replies', c.replies]].map(([k, v]) => <div key={k}><dd className="text-[13px] font-bold text-slate-800 tabular-nums">{v}</dd><dt className="text-[9.5px] text-slate-400">{k}</dt></div>)}
              </dl>
            ) : <p className="mt-3 text-[11px] text-slate-500">{c.planned ? `${c.planned} people` : 'Audience set'} · {c.fallback ? 'SMS fallback on' : 'RCS only'}</p>}
          </div>
        ))}
      </div>

      {creating && <Wizard settings={settings} contacts={INIT_CONTACTS} onClose={() => setCreating(false)}
        onSave={(c) => { setCampaigns((all) => [{ id: `k${Date.now()}`, status: 'saved', sent: 0, rcs: 0, sms: 0, delivered: 0, read: 0, taps: 0, replies: 0, stopped: 0, ...c }, ...all]); setCreating(false) }}/>}
    </div>
  )
}
