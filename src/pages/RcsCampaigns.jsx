// RcsCampaigns.jsx — send one RCS message to many people: build it, pick who gets it, check Google's rules, send or schedule it.
// Campaigns are sent by the server through your connected RCS agent, in the background; progress here updates live.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, X, ArrowLeft, ArrowRight, AlertTriangle, Info, Check, Loader2, Square, Trash2, Send } from 'lucide-react'
import clsx from 'clsx'
import { inStartingHours, plainText, problems, neededFeatures } from '../../backend/src/rcs/message'
import { planAudience, sendCount } from '../../backend/src/rcs/campaign'
import { nextStartingTime } from '../../backend/src/rcs/settings'
import { useApp } from '../context/AppContext'
import { rcsApi, useRcsData, useRcsLive } from '../lib/rcsApi'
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
const when = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

function Wizard({ settings, smsAvailable, contacts, onClose, onDone }) {
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [draft, setDraft] = useState(emptyDraft('card'))
  const [tag, setTag] = useState('')                        // '' = everyone
  const [traffic, setTraffic] = useState(settings.defaultTraffic)
  const [fallback, setFallback] = useState(settings.smsFallback && smsAvailable)
  const [timing, setTiming] = useState('now')
  const [at, setAt] = useState('')
  const [saving, setSaving] = useState('')
  const [serverError, setServerError] = useState('')
  const [savedId, setSavedId] = useState('')

  // Changing anything after a refused send throws the saved draft away, so the next try sends what is on screen.
  useEffect(() => { if (savedId) { rcsApi.deleteCampaign(savedId).catch(() => {}); setSavedId('') } }, [name, draft, tag, traffic, fallback])

  const tags = useMemo(() => [...new Set(contacts.flatMap((c) => c.tags))].sort(), [contacts])
  const chosen = contacts.filter((c) => !tag || c.tags.includes(tag))
  const audience = planAudience(chosen, { traffic, smsFallback: fallback && smsAvailable, frequencyCap: settings.frequencyCap })
  const sendAt = timing === 'now' ? new Date() : at ? new Date(at) : null
  const outsideHours = settings.startHoursOn && sendAt && !inStartingHours(sendAt, settings.startFrom, settings.startTo)
  const opens = outsideHours ? nextStartingTime(sendAt, settings.startFrom, settings.startTo) : null

  const nameProblem = name.trim() ? [] : ['Give the campaign a name.']
  const blockers = [
    ...nameProblem, ...problems(draft),
    ...(sendCount(audience) === 0 ? ['Nobody would get this message. Choose another audience.'] : []),
    ...(timing === 'later' && !at ? ['Choose when to send it.'] : []),
    ...(timing === 'later' && sendAt && sendAt.getTime() < Date.now() ? ['That time has passed.'] : []),
  ]
  const stepBlock = step === 0 ? [...nameProblem, ...problems(draft)] : []

  async function submit(action) {
    setSaving(action); setServerError('')
    const scheduleAt = timing === 'later' ? new Date(at).toISOString() : null
    try {
      if (action === 'save' && savedId) { onDone('Saved as a draft.'); return }
      const r = savedId ? await rcsApi.sendCampaign(savedId, scheduleAt)   // an earlier try saved it but could not send: retry on that draft
        : await rcsApi.saveCampaign({ name: name.trim(), draft, tag: tag || null, traffic, smsFallback: fallback && smsAvailable, action, scheduleAt: action === 'send' ? scheduleAt : null })
      onDone(action === 'send' ? `Sending to ${r.sendTo} ${r.sendTo === 1 ? 'person' : 'people'}${new Date(r.runAt).getTime() > Date.now() + 60_000 ? `, starting ${when(r.runAt)}` : ' now'}.` : 'Saved as a draft.')
    } catch (e) {
      setServerError(e.message + (e.data?.id ? ' The campaign is saved as a draft.' : ''))
      if (e.data?.id) { setSavedId(e.data.id); onDone(null, true) }
    } finally { setSaving('') }
  }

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
              <p className="text-[11.5px] text-slate-500">{chosen.length} contacts match. People who replied STOP are always left out.{contacts.length === 0 && ' Add contacts first (RCS Contacts).'}</p>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4 max-w-xl">
              <div>
                <span className="label">What kind of message is it?</span>
                <NativeSelect aria-label="Message type" value={traffic} onChange={setTraffic}>{TRAFFIC.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</NativeSelect>
                <p className="text-[10.5px] text-slate-400 mt-1">{TRAFFIC.find(([v]) => v === traffic)?.[2]} Google uses this to apply its rules and to price the message.</p>
              </div>
              <label className={clsx('flex items-start gap-2.5 text-[11.5px]', smsAvailable ? 'text-slate-700' : 'text-slate-400')}>
                <input type="checkbox" className="mt-0.5 accent-[rgb(var(--accent))]" checked={fallback && smsAvailable} disabled={!smsAvailable} onChange={(e) => setFallback(e.target.checked)}/>
                <span><b>Send an SMS to phones without RCS.</b>{smsAvailable
                  ? ` They get the plain-text version${neededFeatures(draft).length ? ' (cards and buttons become text and links)' : ''}.`
                  : ' Not available: no SMS provider is connected, so phones without RCS are left out.'}</span>
              </label>
              <div>
                <span className="label">When</span>
                <div className="flex gap-2 items-center flex-wrap">
                  {[['now', 'Send now'], ['later', 'Pick a time']].map(([v, l]) => <button key={v} onClick={() => setTiming(v)} aria-pressed={timing === v} className={clsx('px-3 py-1.5 rounded-lg text-[11px] font-semibold border', timing === v ? 'bg-primary text-white border-primary' : 'bg-white text-slate-600 border-surface-border')}>{l}</button>)}
                  {timing === 'later' && <input aria-label="Send at" type="datetime-local" className="input-sm w-52" value={at} onChange={(e) => setAt(e.target.value)}/>}
                </div>
                {outsideHours && <p role="status" className="mt-2 flex gap-1.5 text-[11px] text-amber-800 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5"><AlertTriangle size={12} className="mt-px flex-shrink-0"/>Google does not allow a business to start a chat outside {settings.startFrom}:00 to {settings.startTo}:00 India time, so sending will wait until {when(opens)}.</p>}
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
                <Row k="Left out: no RCS and no SMS" v={audience.skipped.noFallback} warn={audience.skipped.noFallback > 0}/>
                <Row k="Left out: bad or repeated number" v={audience.skipped.badNumber} warn={audience.skipped.badNumber > 0}/>
                <Row k="When" v={timing === 'now' ? (outsideHours ? when(opens) : 'As soon as you press Send') : at ? when(outsideHours ? opens : at) : '—'}/>
              </div>
              <div>
                {blockers.length > 0
                  ? <ul role="alert" className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11.5px] text-amber-800">{blockers.map((b, i) => <li key={i} className="flex gap-1.5"><AlertTriangle size={12} className="mt-px flex-shrink-0"/>{b}</li>)}</ul>
                  : <p className="flex gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[11.5px] text-emerald-700"><Check size={13} className="flex-shrink-0 mt-px"/>Everything checks out.</p>}
                <p className="mt-3 text-[11px] text-slate-500">Sending goes through your RCS agent. Each phone is checked again just before its message, and anyone who has since said STOP is skipped. You can stop a campaign while it sends.</p>
                {serverError && <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-[11.5px] text-red-700">{serverError}{/agent/i.test(serverError) && <> <Link to="/installation" className="underline">Installation</Link></>}</p>}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-surface-border">
          <button className="btn-ghost" disabled={step === 0} onClick={() => setStep(step - 1)}><ArrowLeft size={12}/> Back</button>
          {stepBlock.length > 0 && step === 0 && <span className="text-[10.5px] text-amber-700 truncate">{stepBlock[0]}</span>}
          {step < 3
            ? <button className="btn-primary" disabled={stepBlock.length > 0} onClick={() => setStep(step + 1)}>Next <ArrowRight size={12}/></button>
            : <div className="flex gap-2">
                <button className="btn-secondary" disabled={!!saving || nameProblem.length > 0 || problems(draft).length > 0} onClick={() => submit('save')}>Save as draft</button>
                <button className="btn-primary" disabled={!!saving || blockers.length > 0} onClick={() => submit('send')}>{saving === 'send' ? <Loader2 size={12} className="animate-spin"/> : <Send size={12}/>} {timing === 'later' ? 'Schedule' : 'Send'}</button>
              </div>}
        </div>
      </div>
    </div>
  )
}

const STATUS = {
  draft: ['Draft', 'bg-slate-100 text-slate-600'], scheduled: ['Scheduled', 'bg-amber-50 text-amber-700'], sending: ['Sending…', 'bg-primary-50 text-primary'],
  sent: ['Sent', 'bg-emerald-50 text-emerald-700'], failed: ['Failed', 'bg-red-50 text-red-700'], cancelled: ['Stopped', 'bg-slate-100 text-slate-600'],
}

export default function RcsCampaigns() {
  const { activeBotId } = useApp()
  const [settings, , info] = useRcsSettings(activeBotId)
  const list = useRcsData(() => rcsApi.campaigns().then((r) => r.campaigns), [])
  const contacts = useRcsData(() => rcsApi.contacts().then((r) => r.contacts), [])
  const agent = useRcsData(() => rcsApi.agent(), [])
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  useRcsLive((e) => { if (e.type === 'campaign' || e.type === 'resync') list.reload() })   // progress as it happens

  const run = (id, fn, ok) => { setBusy(id); setNotice(''); fn().then(() => ok && setNotice(ok)).catch((e) => setNotice(e.message)).finally(() => { setBusy(''); list.reload() }) }

  return (
    <div className="space-y-4">
      <div className="page-header">
        <div><h1 className="page-title">RCS Campaigns</h1><p className="section-sub">Send a card, carousel or message with buttons to many people at once.</p></div>
        <button className="btn-primary" onClick={() => setCreating(true)}><Plus size={12}/> New campaign</button>
      </div>
      {agent.data && !agent.data.connected && <p role="status" className="flex gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800"><Info size={12} className="mt-px flex-shrink-0"/><span>Your RCS agent is not connected, so campaigns cannot be sent yet. <Link to="/installation" className="underline font-semibold">Connect it</Link></span></p>}
      {(list.error || info.error) && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800">{list.error || info.error}</p>}
      {notice && <p role="status" className="text-[11.5px] text-slate-600">{notice}</p>}

      {list.loading && <p className="text-[11px] text-slate-400"><Loader2 size={14} className="animate-spin inline"/> Loading…</p>}
      {!list.loading && !list.error && (list.data ?? []).length === 0 && <p className="card p-8 text-center text-xs text-slate-400">No campaigns yet. Create one to send a message to many people at once.</p>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {(list.data ?? []).map((c) => {
          const [label, cls] = STATUS[c.status], s = c.stats, started = c.status === 'sent' || c.status === 'sending' || c.status === 'cancelled' || c.status === 'failed'
          return (
            <div key={c.id} className="card p-4 flex flex-col">
              <div className="flex items-start gap-2"><p className="text-[13px] font-semibold text-slate-800 flex-1 min-w-0 truncate">{c.name}</p><span className={clsx('rounded-full px-2 py-0.5 text-[10px] font-semibold', cls)}>{label}</span></div>
              <p className="text-[11px] text-slate-400 mt-0.5">{TRAFFIC.find(([v]) => v === c.traffic)?.[1]}{c.tag ? ` · to “${c.tag}”` : ' · to everyone'}{c.status === 'scheduled' && c.scheduledAt ? ` · starts ${when(c.scheduledAt)}` : ''}</p>
              <p className="text-[11.5px] text-slate-600 mt-2 line-clamp-2">{previewText(c.draft)}</p>
              {started && s.planned > 0 && (
                <>
                  {c.status === 'sending' && <div className="mt-3 h-1.5 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={s.sent + s.skipped + s.failed} aria-valuemax={s.planned}><div className="h-full bg-primary transition-all" style={{ width: `${((s.sent + s.skipped + s.failed) / s.planned) * 100}%` }}/></div>}
                  <dl className="grid grid-cols-4 gap-2 mt-3 text-center">
                    {[['Sent', s.sent.toLocaleString('en-IN')], ['Delivered', pct(s.delivered, s.sent)], ['Read', pct(s.read, s.delivered)], ['Replies', s.replies]].map(([k, v]) => <div key={k}><dd className="text-[13px] font-bold text-slate-800 tabular-nums">{v}</dd><dt className="text-[9.5px] text-slate-400">{k}</dt></div>)}
                  </dl>
                  <p className="text-[10.5px] text-slate-400 mt-2">{s.skipped} left out{s.failed ? ` · ${s.failed} failed` : ''}{s.taps ? ` · ${s.taps} taps` : ''}{s.stopped ? ` · ${s.stopped} said STOP` : ''}</p>
                </>
              )}
              {c.status === 'failed' && c.error && <p className="mt-2 text-[11px] text-red-600">{c.error}</p>}
              <div className="mt-auto pt-3 flex gap-1.5 justify-end">
                {(c.status === 'draft' || c.status === 'cancelled') && <button className="btn-secondary" disabled={busy === c.id} onClick={() => run(c.id, () => rcsApi.sendCampaign(c.id), 'Sending started.')}><Send size={11}/> Send</button>}
                {(c.status === 'scheduled' || c.status === 'sending') && <button className="btn-secondary" disabled={busy === c.id} onClick={() => window.confirm('Stop this campaign? Messages already sent stay sent.') && run(c.id, () => rcsApi.cancelCampaign(c.id), 'Stopped.')}><Square size={11}/> Stop</button>}
                {c.status !== 'sending' && <button className="btn-ghost text-red-500" aria-label={`Delete ${c.name}`} disabled={busy === c.id} onClick={() => window.confirm(`Delete "${c.name}"?`) && run(c.id, () => rcsApi.deleteCampaign(c.id))}><Trash2 size={12}/></button>}
              </div>
            </div>
          )
        })}
      </div>

      {creating && <Wizard settings={settings} smsAvailable={info.smsAvailable} contacts={contacts.data ?? []} onClose={() => setCreating(false)}
        onDone={(msg, keepOpen) => { if (msg) setNotice(msg); list.reload(); if (!keepOpen) setCreating(false) }}/>}
    </div>
  )
}
