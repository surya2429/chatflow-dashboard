// RcsAnalytics.jsx — how RCS messages perform: sent, delivered, read, replies and button taps, counted from the receipts and
// messages Google reports to your agent's webhook.
import { useState } from 'react'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { Send, CheckCheck, Eye, MessageSquare, MousePointerClick, Ban, Loader2, AlertTriangle } from 'lucide-react'
import clsx from 'clsx'
import { rcsApi, useRcsData, useRcsLive } from '../lib/rcsApi'

const pct = (n, of) => (of ? `${Math.round((n / of) * 1000) / 10}%` : '—')
const label = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

export default function RcsAnalytics() {
  const [days, setDays] = useState(30)
  const stats = useRcsData(() => rcsApi.analytics(days), [days])
  useRcsLive((e) => { if (e.type === 'campaign' || e.type === 'resync') stats.reload() })
  const d = stats.data
  const series = (d?.days ?? []).map((x) => ({ ...x, day: label(x.day) }))
  const sum = (k) => (d?.days ?? []).reduce((t, x) => t + x[k], 0)
  const sent = sum('sent'), delivered = sum('delivered'), read = sum('read'), replies = sum('replies')
  const campaigns = d?.campaigns ?? []
  const campaignSent = campaigns.reduce((t, c) => t + c.stats.sent, 0)

  const cards = d && [
    { label: 'Sent', value: sent.toLocaleString('en-IN'), Icon: Send },
    { label: 'Delivered', value: pct(delivered, sent), sub: delivered.toLocaleString('en-IN'), Icon: CheckCheck },
    { label: 'Read', value: pct(read, delivered), sub: 'of delivered', Icon: Eye },
    { label: 'Replies', value: replies.toLocaleString('en-IN'), sub: 'messages from customers', Icon: MessageSquare },
    { label: 'Button taps', value: d.taps.toLocaleString('en-IN'), sub: campaignSent ? `${pct(d.taps, campaignSent)} of campaign sends` : undefined, Icon: MousePointerClick },
    { label: 'Said STOP', value: d.optOuts.toLocaleString('en-IN'), sub: d.failed ? `${d.failed} not delivered` : undefined, Icon: Ban },
  ]

  return (
    <div className="space-y-4">
      <div className="page-header">
        <div><h1 className="page-title">RCS Analytics</h1><p className="section-sub">Delivery, reading and replies across your RCS messages.</p></div>
        <div className="inline-flex rounded-lg border border-surface-border p-0.5 bg-white">
          {[7, 30].map((n) => <button key={n} onClick={() => setDays(n)} aria-pressed={days === n} className={clsx('px-3 py-1.5 text-[11px] font-semibold rounded-md', days === n ? 'bg-primary text-white' : 'text-slate-500')}>{n} days</button>)}
        </div>
      </div>
      {stats.error && <p role="alert" className="flex gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800"><AlertTriangle size={12} className="mt-px flex-shrink-0"/>{stats.error}</p>}
      {stats.loading && <p className="text-[11px] text-slate-400"><Loader2 size={14} className="animate-spin inline"/> Loading…</p>}

      {d && (<>
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          {cards.map(({ label: l, value, sub, Icon }) => (
            <div key={l} className="stat-card"><div className="flex items-center gap-1.5 text-[11px] text-slate-500"><Icon size={12} className="text-primary"/>{l}</div><p className="text-[20px] font-bold text-slate-900 mt-1 tabular-nums">{value}</p>{sub && <p className="text-[10.5px] text-slate-400">{sub}</p>}</div>
          ))}
        </div>

        <div className="card p-4">
          <p className="section-title mb-3">Messages per day</p>
          {sent + replies === 0 && <p className="text-[11px] text-slate-400 mb-2">Nothing in this period yet. Messages appear here as they are sent and received.</p>}
          <div className="h-64" role="img" aria-label="Messages sent, delivered and read per day">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series} margin={{ left: -10, right: 8, top: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eef0f4"/>
                <XAxis dataKey="day" tick={{ fontSize: 10 }} interval={days > 10 ? 4 : 0}/><YAxis tick={{ fontSize: 10 }} allowDecimals={false}/><Tooltip contentStyle={{ fontSize: 11, borderRadius: 8 }}/>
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
            <thead><tr>{['Campaign', 'Sent', 'Delivered', 'Read', 'Replies', 'Button taps', 'STOP', 'Left out'].map((h) => <th key={h} className="table-header whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>
              {campaigns.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-xs text-slate-400">No campaigns sent yet.</td></tr>}
              {campaigns.map((c) => (
                <tr key={c.id} className="table-row"><td className="table-cell font-medium text-slate-800">{c.name}</td>
                  <td className="table-cell tabular-nums">{c.stats.sent.toLocaleString('en-IN')}</td>
                  <td className="table-cell tabular-nums">{pct(c.stats.delivered, c.stats.sent)}</td><td className="table-cell tabular-nums">{pct(c.stats.read, c.stats.delivered)}</td>
                  <td className="table-cell tabular-nums">{c.stats.replies}</td><td className="table-cell tabular-nums">{c.stats.taps}</td><td className="table-cell tabular-nums">{c.stats.stopped}</td><td className="table-cell tabular-nums">{c.stats.skipped}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </>)}
    </div>
  )
}
