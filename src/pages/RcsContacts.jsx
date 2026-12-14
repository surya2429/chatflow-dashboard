// RcsContacts.jsx — who you can message over RCS, who has no RCS, and who said STOP. Read from and saved to the server.
// "Can get" comes from asking Google about each phone; it can change, so it is asked again just before each send.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Plus, RefreshCw, X, Ban, CheckCircle2, Smartphone, HelpCircle, Users, Loader2, MessageSquare, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import { prettyPhone, rcsApi, useRcsData, useRcsLive } from '../lib/rcsApi'

const REACH = {
  rcs: { label: 'RCS', cls: 'bg-primary-50 text-primary', Icon: CheckCircle2 },
  sms_only: { label: 'No RCS', cls: 'bg-amber-50 text-amber-700', Icon: Smartphone },
  unknown: { label: 'Not checked', cls: 'bg-slate-100 text-slate-500', Icon: HelpCircle },
}
const FILTERS = [['all', 'All'], ['rcs', 'RCS'], ['sms_only', 'No RCS'], ['unknown', 'Not checked'], ['stopped', 'Said STOP']]

export default function RcsContacts() {
  const navigate = useNavigate()
  const data = useRcsData(() => rcsApi.contacts().then((r) => r.contacts), [])
  const contacts = data.data ?? []
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ name: '', phone: '', tags: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')                        // what is being asked of the server: 'add', 'check' or a phone number
  const [notice, setNotice] = useState('')
  useRcsLive((e) => { if (e.type === 'chat' || e.type === 'resync') data.reload() })   // someone wrote or said STOP: the list follows

  const shown = useMemo(() => contacts.filter((c) => {
    const f = filter === 'all' || (filter === 'stopped' ? c.optedOut : !c.optedOut && c.reach === filter)
    return f && (!search || `${c.name} ${c.phone} ${c.tags.join(' ')}`.toLowerCase().includes(search.toLowerCase()))
  }), [contacts, filter, search])
  const count = (k) => contacts.filter((c) => (k === 'all' ? true : k === 'stopped' ? c.optedOut : !c.optedOut && c.reach === k)).length

  async function add(e) {
    e.preventDefault()
    setBusy('add'); setError('')
    try {
      await rcsApi.addContact({ name: form.name.trim(), phone: form.phone, tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean) })
      setForm({ name: '', phone: '', tags: '' }); setAdding(false); data.reload()
    } catch (err) { setError(err.message) } finally { setBusy('') }
  }
  async function check(phones, key) {
    setBusy(key); setNotice('')
    try {
      const r = await rcsApi.checkReach(phones)
      setNotice(r.checked.length ? `Checked ${r.checked.length} ${r.checked.length === 1 ? 'phone' : 'phones'} with Google.` : 'Nothing left to check.')
      data.reload()
    } catch (err) { setNotice(err.message) } finally { setBusy('') }
  }
  const act = (phone, fn) => { setBusy(phone); fn().then(data.reload).catch((err) => setNotice(err.message)).finally(() => setBusy('')) }

  return (
    <div className="space-y-4">
      <div className="page-header">
        <div><h1 className="page-title">RCS Contacts</h1><p className="section-sub">{contacts.length} contacts · {count('rcs')} can get RCS · {count('stopped')} said STOP</p></div>
        <div className="flex gap-2">
          <button className="btn-secondary" disabled={busy === 'check'} onClick={() => check(undefined, 'check')}>{busy === 'check' ? <Loader2 size={12} className="animate-spin"/> : <RefreshCw size={12}/>} Check unchecked</button>
          <button className="btn-primary" onClick={() => setAdding(true)}><Plus size={12}/> Add contact</button>
        </div>
      </div>

      <p className="rounded-lg border border-surface-border bg-white px-3 py-2 text-[11px] text-slate-500">
        Whether a phone gets RCS depends on the phone, the network and Google Messages, and can change. It is checked again just before each send, so this list is a guide. Checking needs your RCS agent connected (Installation).
      </p>
      {data.error && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800">{data.error}</p>}
      {notice && <p role="status" className="text-[11.5px] text-slate-600">{notice}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"/>
          <input aria-label="Search contacts" className="input-sm pl-7" placeholder="Search name, number or tag" value={search} onChange={(e) => setSearch(e.target.value)}/>
        </div>
        {FILTERS.map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={clsx('px-2.5 py-1 rounded-full text-[10.5px] font-semibold', filter === k ? 'bg-primary text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200')}>{l} · {count(k)}</button>
        ))}
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr>{['Name', 'Phone', 'Can get', 'Tags', 'Promotions (28 days)', ''].map((h) => <th key={h} className="table-header whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody>
            {data.loading && <tr><td colSpan={6} className="px-4 py-10 text-center text-xs text-slate-400"><Loader2 size={16} className="mx-auto animate-spin"/></td></tr>}
            {!data.loading && shown.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-xs text-slate-400"><Users size={18} className="mx-auto mb-1 text-slate-300"/>{contacts.length ? 'No contacts match.' : 'No contacts yet. Add one, or they appear when a customer writes to your agent.'}</td></tr>}
            {shown.map((c) => {
              const r = REACH[c.reach]
              return (
                <tr key={c.phone} className="table-row">
                  <td className="table-cell font-medium text-slate-800">{c.name || <span className="text-slate-400">No name</span>}</td>
                  <td className="table-cell tabular-nums whitespace-nowrap">{prettyPhone(c.phone)}</td>
                  <td className="table-cell">
                    {c.optedOut
                      ? <span className="inline-flex items-center gap-1 rounded-full bg-red-50 text-red-700 px-2 py-0.5 text-[10.5px] font-semibold"><Ban size={10}/> Said STOP</span>
                      : <span className={clsx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold', r.cls)}><r.Icon size={10}/>{r.label}</span>}
                  </td>
                  <td className="table-cell"><div className="flex gap-1 flex-wrap">{c.tags.map((t) => <span key={t} className="badge-gray">{t}</span>)}</div></td>
                  <td className="table-cell tabular-nums">{c.promoLast28d}</td>
                  <td className="table-cell text-right whitespace-nowrap">
                    {!c.optedOut && <button className="btn-ghost" aria-label={`Message ${c.name || c.phone}`} onClick={() => navigate(`/rcs/inbox?phone=${encodeURIComponent(c.phone)}`)}><MessageSquare size={11}/> Message</button>}
                    {!c.optedOut && <button className="btn-ghost" disabled={busy === c.phone} onClick={() => check([c.phone], c.phone)}>Check</button>}
                    <button className="btn-ghost" disabled={busy === c.phone} onClick={() => act(c.phone, () => rcsApi.editContact(c.phone, { optedOut: !c.optedOut }))}>{c.optedOut ? 'Allow messages' : 'Mark STOP'}</button>
                    <button className="btn-ghost text-red-500" aria-label={`Delete ${c.name || c.phone}`} disabled={busy === c.phone} onClick={() => window.confirm(`Delete ${c.name || prettyPhone(c.phone)}? ${c.optedOut ? 'They stay opted out.' : 'Their chat history is kept.'}`) && act(c.phone, () => rcsApi.removeContact(c.phone))}><Trash2 size={11}/></button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {adding && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Add contact">
          <form onSubmit={add} className="bg-white rounded-xl shadow-modal w-full max-w-sm p-4 space-y-3">
            <div className="flex items-center justify-between"><p className="text-[13px] font-bold text-slate-800">Add contact</p><button type="button" aria-label="Close" onClick={() => { setAdding(false); setError('') }} className="p-1 text-slate-400"><X size={14}/></button></div>
            <label className="block"><span className="label">Name</span><input autoFocus className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}/></label>
            <label className="block"><span className="label">Phone number</span><input className="input" placeholder="98765 43210" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })}/></label>
            <label className="block"><span className="label">Tags (optional, separate with commas)</span><input className="input" placeholder="vip, festival" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })}/></label>
            {error && <p role="alert" className="text-[11px] text-red-600">{error}</p>}
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => { setAdding(false); setError('') }}>Cancel</button><button type="submit" className="btn-primary" disabled={busy === 'add'}>Add</button></div>
          </form>
        </div>
      )}
    </div>
  )
}
