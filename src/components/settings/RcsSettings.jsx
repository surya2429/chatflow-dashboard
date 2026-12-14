// RcsSettings.jsx — Settings > RCS: how RCS messages behave for this bot (SMS fallback, Google's starting hours, send limits, STOP reply).
// Saved in this browser per bot (src/lib/rcsSettings.js) until the server applies them to real sends.
import { useState } from 'react'
import clsx from 'clsx'
import { useApp } from '../../context/AppContext'
import { DEFAULT_RCS_SETTINGS, useRcsSettings } from '../../lib/rcsSettings'
import { NativeSelect } from '../Select'

function Switch({ on, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={clsx('relative w-9 h-5 rounded-full transition-colors flex-shrink-0 mt-0.5', on ? 'bg-primary' : 'bg-slate-300')}>
      <span className={clsx('absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all', on ? 'left-[18px]' : 'left-0.5')}/>
    </button>
  )
}
const Row = ({ title, desc, children }) => (
  <div className="flex items-start justify-between gap-4 py-3 border-b border-surface-border last:border-0">
    <div className="min-w-0"><p className="text-[12.5px] font-semibold text-slate-800">{title}</p><p className="text-[11px] text-slate-500 mt-0.5 max-w-xl">{desc}</p></div>
    {children}
  </div>
)
const hourLabel = (h) => `${String(h % 24).padStart(2, '0')}:00`

export default function RcsSettings() {
  const { activeBotId } = useApp()
  const [s, save, info] = useRcsSettings(activeBotId)
  const [stop, setStop] = useState(null)       // the STOP text while it is being edited
  const [cap, setCap] = useState(null)
  return (
    <div className="space-y-4" key={activeBotId}>
      <div><h2 className="text-[15px] font-bold text-slate-900">RCS</h2><p className="section-sub">How RCS messages behave. Saved on the server and applied to every message you send.</p></div>
      {info.error && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800">{info.error}</p>}
      <div className="card px-4" aria-busy={info.loading}>
        <Row title="Brand name" desc="Shown on the phone previews while you build messages. The name customers see comes from your RCS agent in Google's console.">
          <input aria-label="Brand name" className="input-sm w-48" defaultValue={s.brandName} key={s.brandName} onBlur={(e) => save({ brandName: e.target.value })}/>
        </Row>
        <Row title="Send an SMS to phones without RCS" desc={info.smsAvailable ? 'Not every phone can get RCS. With this on, those people get the plain-text version of your message by SMS, using your SMS provider.' : 'Not available yet: no SMS provider is connected to this account, so phones without RCS are left out of campaigns.'}>
          <Switch on={s.smsFallback && info.smsAvailable} onChange={(v) => info.smsAvailable && save({ smsFallback: v })} label="SMS fallback"/>
        </Row>
        <Row title="Respect Google's starting hours" desc="In India, Google allows a business to start a chat only between the hours below. Replies to a customer who wrote to you are not limited.">
          <Switch on={s.startHoursOn} onChange={(v) => save({ startHoursOn: v })} label="Starting hours"/>
        </Row>
        {s.startHoursOn && (
          <Row title="Starting hours (India time)" desc="Google's limit is 7:00 to 22:00. You can only make it shorter.">
            <div className="flex items-center gap-2">
              <div className="w-24"><NativeSelect sm aria-label="From" value={String(s.startFrom)} onChange={(v) => save({ startFrom: Number(v) })}>{Array.from({ length: 16 }, (_, i) => i + 7).slice(0, 15).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</NativeSelect></div>
              <span className="text-[11px] text-slate-400">to</span>
              <div className="w-24"><NativeSelect sm aria-label="To" value={String(s.startTo)} onChange={(v) => save({ startTo: Number(v) })}>{Array.from({ length: 15 }, (_, i) => i + 8).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</NativeSelect></div>
            </div>
          </Row>
        )}
        <Row title="Promotions per person in 28 days" desc="The most promotional messages one person can get from you. Google starts new agents at 2 and raises it as your agent earns a good reputation. Order updates and replies do not count.">
          <input aria-label="Promotions per person" type="number" min={1} max={30} className="input-sm w-20" value={cap ?? s.frequencyCap} onChange={(e) => setCap(e.target.value)} onBlur={() => { if (cap !== null) save({ frequencyCap: Number(cap) }); setCap(null) }}/>
        </Row>
        <Row title="Usual message type" desc="What new campaigns start as. Google applies different rules to each type.">
          <div className="w-44"><NativeSelect sm aria-label="Usual message type" value={s.defaultTraffic} onChange={(v) => save({ defaultTraffic: v })}>
            <option value="PROMOTION">Promotion</option><option value="TRANSACTION">Transaction</option><option value="SERVICEREQUEST">Service update</option><option value="ACKNOWLEDGEMENT">Acknowledgement</option>
          </NativeSelect></div>
        </Row>
        <Row title="Typing dots and read receipts" desc="Let the customer see that you read their message and that someone is typing a reply.">
          <Switch on={s.showTyping} onChange={(v) => save({ showTyping: v })} label="Typing and read receipts"/>
        </Row>
        <div className="py-3">
          <p className="text-[12.5px] font-semibold text-slate-800">Reply when someone writes STOP</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Sent once, and then they are not messaged again until they write START. Opting out is always honoured, and cannot be turned off.</p>
          <textarea aria-label="STOP reply" rows={2} className="input-sm resize-none mt-2 max-w-xl" value={stop ?? s.stopReply} onChange={(e) => setStop(e.target.value)} onBlur={() => { if (stop !== null) save({ stopReply: stop }); setStop(null) }}/>
          <button className="btn-ghost mt-1" onClick={() => { save({ stopReply: DEFAULT_RCS_SETTINGS.stopReply }); setStop(null) }}>Use the standard wording</button>
        </div>
      </div>
    </div>
  )
}
