// RcsAnalytics.jsx — how RCS messages perform: sent, delivered, read, replies, button taps, and how many fell back to SMS.
// Sample figures until the server counts the delivery and read receipts Google sends.
import { useMemo, useState } from 'react'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { Send, CheckCheck, Eye, MessageSquare, MousePointerClick, Smartphone, Info } from 'lucide-react'
import clsx from 'clsx'
import { INIT_CAMPAIGNS, makeSeries } from '../constants/rcsMock'

const pct = (n, of) => (of ? `${Math.round((n / of) * 1000) / 10}%` : '—')

export default function RcsAnalytics() {
  const [days, setDays] = useState(30)
  const series = useMemo(() => makeSeries(days), [days])
  const sum = (k) => series.reduce((t, d) => t + d[k], 0)
  const sent = sum('sent'), delivered = sum('delivered'), read = sum('read'), replies = sum('replies')
  const sent_c = INIT_CAMPAIGNS.filter((c) => c.status === 'sent')
  const taps = sent_c.reduce((t, c) => t + c.taps, 0), cSent = sent_c.reduce((t, c) => t + c.sent, 0), sms = sent_c.reduce((t, c) => t + c.sms, 0)

  const cards = [
    { label: 'Sent', value: sent.toLocaleString('en-IN'), Icon: Send },
    { label: 'Delivered', value: pct(delivered, sent), sub: delivered.toLocaleString('en-IN'), Icon: CheckCheck },
    { label: 'Read', value: pct(read, delivered), sub: 'of delivered', Icon: Eye },
    { label: 'Replies', value: replies.toLocaleString('en-IN'), sub: pct(replies, sent), Icon: MessageSquare },
    { label: 'Button taps', value: taps.toLocaleString('en-IN'), sub: `${pct(taps, cSent)} of campaign sends`, Icon: MousePointerClick },
    { label: 'Fell back to SMS', value: pct(sms, cSent), sub: 'phones without RCS', Icon: Smartphone },
  ]

  return (
    <div className="space-y-4">
      <div className="page-header">
        <div><h1 className="page-title">RCS Analytics</h1><p className="section-sub">Delivery, reading and replies across your RCS messages.</p></div>
        <div className="inline-flex rounded-lg border border-surface-border p-0.5 bg-white">
          {[7, 30].map((d) => <button key={d} onClick={() => setDays(d)} aria-pressed={days === d} className={clsx('px-3 py-1.5 text-[11px] font-semibold rounded-md', days === d ? 'bg-primary text-white' : 'text-slate-500')}>{d} days</button>)}
        </div>
      </div>
      <p className="flex gap-1.5 rounded-lg border border-surface-border bg-white px-3 py-2 text-[11px] text-slate-500"><Info size={12} className="mt-px flex-shrink-0"/>These are sample figures. Real ones appear once your RCS agent is connected and sending.</p>

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {cards.map(({ label, value, sub, Icon }) => (
          <div key={label} className="stat-card"><div className="flex items-center gap-1.5 text-[11px] text-slate-500"><Icon size={12} className="text-primary"/>{label}</div><p className="text-[20px] font-bold text-slate-900 mt-1 tabular-nums">{value}</p>{sub && <p className="text-[10.5px] text-slate-400">{sub}</p>}</div>
        ))}
      </div>

      <div className="card p-4">
        <p className="section-title mb-3">Messages per day</p>
        <div className="h-64" role="img" aria-label="Messages sent, delivered and read per day">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ left: -10, right: 8, top: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef0f4"/>
              <XAxis dataKey="day" tick={{ fontSize: 10 }} interval={days > 10 ? 4 : 0}/><YAxis tick={{ fontSize: 10 }}/><Tooltip contentStyle={{ fontSize: 11, borderRadius: 8 }}/>
              <Area type="monotone" dataKey="sent" name="Sent" stroke="#94a3b8" fill="#94a3b8" fillOpacity={0.12}/>
              <Area type="monotone" dataKey="delivered" name="Delivered" stroke="rgb(var(--accent))" fill="rgb(var(--accent))" fillOpacity={0.15}/>
              <Area type="monotone" dataKey="read" name="Read" stroke="rgb(var(--accent-deep))" fill="rgb(var(--accent-deep))" fillOpacity={0.2}/>
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="card overflow-x-auto">
        <p className="section-title px-4 pt-3">Campaigns</p>
        <table className="w-full text-left mt-2">
          <thead><tr>{['Campaign', 'Sent', 'RCS', 'SMS', 'Delivered', 'Read', 'Replies', 'Button taps', 'STOP'].map((h) => <th key={h} className="table-header whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody>
            {sent_c.map((c) => (
              <tr key={c.id} className="table-row"><td className="table-cell font-medium text-slate-800">{c.name}</td>
                {[c.sent, c.rcs, c.sms].map((v, i) => <td key={i} className="table-cell tabular-nums">{v.toLocaleString('en-IN')}</td>)}
                <td className="table-cell tabular-nums">{pct(c.delivered, c.sent)}</td><td className="table-cell tabular-nums">{pct(c.read, c.delivered)}</td>
                <td className="table-cell tabular-nums">{c.replies}</td><td className="table-cell tabular-nums">{c.taps}</td><td className="table-cell tabular-nums">{c.stopped}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
