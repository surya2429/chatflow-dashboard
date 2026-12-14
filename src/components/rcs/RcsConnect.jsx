// RcsConnect.jsx — Installation for the RCS channel: connect your Google RCS agent, finish the webhook handshake, send a test message.
// The agent's key is encrypted on the server; the dashboard only ever sees the agent's name, region and status.
import { useEffect, useState } from 'react'
import { CheckCircle2, Circle, Copy, Check, Loader2, AlertTriangle, ExternalLink, MessagesSquare, Send } from 'lucide-react'
import clsx from 'clsx'
import { rcsApi, webhookUrl } from '../../lib/rcsApi'
import { NativeSelect } from '../Select'

function CopyBox({ label, value }) {
  const [done, setDone] = useState(false)
  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex gap-1.5">
        <input readOnly aria-label={label} className="input-sm flex-1 font-mono text-[10.5px]" value={value} onFocus={(e) => e.target.select()}/>
        <button type="button" className="btn-secondary" onClick={() => navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) })}>
          {done ? <><Check size={11}/> Copied</> : <><Copy size={11}/> Copy</>}
        </button>
      </div>
    </div>
  )
}

const LAUNCH = { LAUNCHED: ['Launched', 'bg-emerald-50 text-emerald-700'], PENDING: ['Waiting for Google', 'bg-amber-50 text-amber-700'], REJECTED: ['Rejected', 'bg-red-50 text-red-700'], SUSPENDED: ['Suspended', 'bg-red-50 text-red-700'], UNLAUNCHED: ['Not launched', 'bg-slate-100 text-slate-600'], UNKNOWN: ['Not launched yet', 'bg-slate-100 text-slate-600'] }

export default function RcsConnect() {
  const [status, setStatus] = useState('loading')       // loading | unreachable | disconnected | connected
  const [agent, setAgent] = useState(null)
  const [form, setForm] = useState({ agentId: '', region: 'asia', serviceAccountJson: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [token, setToken] = useState('')                // the webhook client token: shown once, right after connecting
  const [phone, setPhone] = useState('')
  const [test, setTest] = useState(null)

  const load = () => rcsApi.agent().then((a) => { setAgent(a.connected ? a : null); setStatus(a.connected ? 'connected' : 'disconnected') }).catch(() => setStatus('unreachable'))
  useEffect(() => { load() }, [])
  // After connecting, Google's handshake and launch update the status on the server: look again while it is open.
  useEffect(() => {
    if (status !== 'connected' || (agent?.webhookVerified && agent.launchState === 'LAUNCHED')) return
    const t = setInterval(load, 10_000)
    return () => clearInterval(t)
  }, [status, agent?.webhookVerified, agent?.launchState])

  async function connect(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const r = await rcsApi.connect(form)
      setToken(r.clientToken); setAgent(r); setStatus('connected'); setForm({ agentId: '', region: 'asia', serviceAccountJson: '' })
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  async function disconnect() {
    if (!window.confirm('Disconnect this RCS agent? Messages stop going out, and Google cannot reach your webhook any more.')) return
    setBusy(true)
    try { await rcsApi.disconnect(); setAgent(null); setToken(''); setTest(null); setStatus('disconnected') } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  async function sendTest(e) {
    e.preventDefault()
    setBusy(true); setTest(null)
    try { setTest(await rcsApi.testSend(phone)) } catch (err) { setTest({ error: err.message }) } finally { setBusy(false) }
  }

  const launch = LAUNCH[agent?.launchState] ?? LAUNCH.UNKNOWN
  const Step = ({ done, children }) => <li className="flex gap-2 text-[11.5px] text-slate-600">{done ? <CheckCircle2 size={14} className="text-emerald-500 flex-shrink-0"/> : <Circle size={14} className="text-slate-300 flex-shrink-0"/>}<span>{children}</span></li>

  return (
    <div>
      <div className="flex items-center gap-2.5 mb-3">
        <div className="w-9 h-9 rounded-xl bg-primary text-white flex items-center justify-center"><MessagesSquare size={17}/></div>
        <div><h2 className="text-[14px] font-bold text-slate-900">RCS agent</h2><p className="text-[11px] text-slate-500">Connect the RCS Business Messaging agent you created in Google's console.</p></div>
      </div>

      {status === 'loading' && <p className="text-[11px] text-slate-400 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin"/> Checking…</p>}
      {status === 'unreachable' && <p role="alert" className="flex gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800"><AlertTriangle size={13} className="mt-px flex-shrink-0"/>Could not reach the RCS service. Sign in again, or try later. (On the local dev server the RCS service is not available.)</p>}

      {status === 'disconnected' && (
        <form onSubmit={connect} className="space-y-3 max-w-2xl">
          <ol className="list-decimal pl-4 space-y-1 text-[11.5px] text-slate-600">
            <li>In Google's <a className="text-primary inline-flex items-center gap-0.5 hover:underline" href="https://developers.google.com/business-communications/rcs-business-messaging/guides/get-started" target="_blank" rel="noreferrer noopener">RCS Business Messaging console <ExternalLink size={10}/></a>, create your agent. India agents are "Promotional", "Transactional" or "OTP", and Google reviews them before launch.</li>
            <li>Under <b>Service account</b>, create a key and download the JSON file.</li>
            <li>Paste the agent's ID and the whole file below. The file is encrypted on our server and is never shown again.</li>
          </ol>
          <label className="block"><span className="label">Agent ID</span><input className="input" placeholder="your_brand_xyz@rbm.goog" value={form.agentId} onChange={(e) => setForm({ ...form, agentId: e.target.value })} required/></label>
          <div className="max-w-xs"><span className="label">Agent region</span>
            <NativeSelect aria-label="Agent region" value={form.region} onChange={(v) => setForm({ ...form, region: v })}><option value="asia">Asia-Pacific (India)</option><option value="europe">Europe</option><option value="us">North America</option></NativeSelect>
            <p className="text-[10.5px] text-slate-400 mt-1">The region chosen when the agent was created. Google does not let it change.</p></div>
          <label className="block"><span className="label">Service account key (JSON)</span><textarea className="input font-mono text-[10.5px] resize-none" rows={6} placeholder='{ "type": "service_account", … }' value={form.serviceAccountJson} onChange={(e) => setForm({ ...form, serviceAccountJson: e.target.value })} required spellCheck={false}/></label>
          {error && <p role="alert" className="text-[11.5px] text-red-600">{error}</p>}
          <button className="btn-primary" disabled={busy}>{busy ? <Loader2 size={12} className="animate-spin"/> : null} Connect agent</button>
        </form>
      )}

      {status === 'connected' && agent && (
        <div className="space-y-4 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span className="font-semibold text-slate-800">{agent.agentId}</span>
            <span className="text-slate-400">· {agent.region === 'asia' ? 'Asia-Pacific' : agent.region === 'us' ? 'North America' : 'Europe'}</span>
            <span className={clsx('rounded-full px-2 py-0.5 text-[10.5px] font-semibold', launch[1])}>{launch[0]}</span>
          </div>

          <div className="rounded-xl border border-surface-border p-3.5 space-y-3">
            <p className="text-[12px] font-bold text-slate-800">Finish in Google's console</p>
            <CopyBox label="Webhook URL" value={webhookUrl(agent.webhookPath)}/>
            {token
              ? <div><CopyBox label="Client token" value={token}/><p className="text-[10.5px] text-amber-700 mt-1">Shown only now. Paste both into your agent's Integrations &gt; Webhook, then press Verify. If you lose the token, connect the agent again.</p></div>
              : <p className="text-[10.5px] text-slate-400">The client token was shown when you connected. If you did not save it, disconnect and connect again to get a new one.</p>}
            <ul className="space-y-1.5 pt-1">
              <Step done>Key accepted by Google ({agent.clientEmail})</Step>
              <Step done={agent.webhookVerified}>Webhook verified by Google{agent.webhookVerified ? '' : ' (press Verify in the console)'}</Step>
              <Step done={agent.launchState === 'LAUNCHED'}>Agent launched{agent.launchState === 'LAUNCHED' ? '' : ': until then only invited test phones get messages'}</Step>
            </ul>
          </div>

          <form onSubmit={sendTest} className="rounded-xl border border-surface-border p-3.5 space-y-2">
            <p className="text-[12px] font-bold text-slate-800">Send a test message</p>
            <p className="text-[11px] text-slate-500">Before launch, add the phone as a tester in Google's console (Devices) and accept the invite on the phone.</p>
            <div className="flex gap-2"><input aria-label="Test phone number" className="input-sm max-w-[220px]" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} required/><button className="btn-secondary" disabled={busy || !phone.trim()}><Send size={11}/> Send test</button></div>
            {test && <p role="status" className={clsx('text-[11.5px]', test.sent ? 'text-emerald-700' : 'text-amber-700')}>{test.error ?? (test.sent ? 'Sent. Check the phone.' : test.message ?? 'Not sent.')}</p>}
          </form>

          {error && <p role="alert" className="text-[11.5px] text-red-600">{error}</p>}
          <button className="btn-ghost text-red-600" disabled={busy} onClick={disconnect}>Disconnect agent</button>
        </div>
      )}
    </div>
  )
}
