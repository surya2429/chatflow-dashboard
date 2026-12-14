// RCS client — /api/rcs/* (backend/src/routes/rcs.routes.ts and rcsData.routes.ts). Everything on the RCS screens comes from here.
// The agent's key is sent once and never comes back.
import { useCallback, useEffect, useRef, useState } from 'react'
import { authHeaders } from './session'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api'

async function call(method, path, body) {
  let res
  try {
    res = await fetch(`${API_BASE_URL}/rcs${path}`, {
      method,
      headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...authHeaders() },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch { throw new Error('Could not reach the server. Check the connection and try again.') }
  const data = await res.json().catch(() => null)
  if (!data) throw new Error('The RCS service did not answer as expected. Sign in again, or try later.')   // e.g. a dev server with no RCS API
  if (!res.ok) throw Object.assign(new Error(data.message || data.error || `Request failed (${res.status})`), { code: data.error, status: res.status, data })
  return data
}

/** The address Google must post to: the API's own address plus the agent's private path. */
export const webhookUrl = (path) => (API_BASE_URL.startsWith('http') ? new URL(path.replace(/^\/api/, ''), API_BASE_URL.replace(/\/?$/, '/')).href : `${window.location.origin}${path}`)

const enc = encodeURIComponent
export const rcsApi = {
  // agent
  agent:        ()      => call('GET', '/agent'),
  connect:      (body)  => call('PUT', '/agent', body),
  disconnect:   ()      => call('DELETE', '/agent'),
  testSend:     (phone) => call('POST', '/test-message', { phone }),
  // settings
  settings:     ()      => call('GET', '/settings'),
  saveSettings: (patch) => call('PUT', '/settings', patch),
  // contacts
  contacts:     ()      => call('GET', '/contacts'),
  addContact:   (c)     => call('POST', '/contacts', c),
  editContact:  (phone, patch) => call('PATCH', `/contacts/${enc(phone)}`, patch),
  removeContact: (phone) => call('DELETE', `/contacts/${enc(phone)}`),
  checkReach:   (phones) => call('POST', '/contacts/check', phones ? { phones } : {}),
  // inbox
  chats:        ()      => call('GET', '/chats'),
  messages:     (phone) => call('GET', `/chats/${enc(phone)}/messages`),
  send:         (phone, draft) => call('POST', `/chats/${enc(phone)}/messages`, { draft }),
  openChat:     (phone) => call('POST', `/chats/${enc(phone)}/open`, {}),
  setChatStatus: (phone, status) => call('POST', `/chats/${enc(phone)}/status`, { status }),
  // campaigns
  campaigns:    ()      => call('GET', '/campaigns'),
  saveCampaign: (c)     => call('POST', '/campaigns', c),
  sendCampaign: (id, scheduleAt) => call('POST', `/campaigns/${id}/send`, { scheduleAt: scheduleAt || null }),
  cancelCampaign: (id)  => call('POST', `/campaigns/${id}/cancel`, {}),
  deleteCampaign: (id)  => call('DELETE', `/campaigns/${id}`),
  // automation
  rules:        ()      => call('GET', '/rules'),
  addRule:      (r)     => call('POST', '/rules', r),
  saveRule:     (id, r) => call('PUT', `/rules/${id}`, r),
  deleteRule:   (id)    => call('DELETE', `/rules/${id}`),
  // analytics
  analytics:    (days)  => call('GET', `/analytics?days=${days}`),
}

/** Loads something once (and again on reload()). `data` stays on screen while a reload runs. */
export function useRcsData(loader, deps = []) {
  const [state, setState] = useState({ data: null, error: '', loading: true })
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])   // set again on mount: StrictMode runs the cleanup once before the real mount
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(() => loader().then((data) => alive.current && setState({ data, error: '', loading: false }))
    .catch((e) => alive.current && setState((s) => ({ ...s, error: e.message, loading: false }))), deps)
  useEffect(() => { reload() }, [reload])
  return { ...state, reload, setData: (fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })) }
}

/**
 * Live updates: messages, receipts, typing and campaign progress arrive as they happen.
 * Fetch rather than EventSource, because the stream needs the sign-in header. Reconnects on its own, and tells the screen to
 * reload ({ type: 'resync' }) after every reconnect, because events missed while offline are not replayed.
 */
export function useRcsLive(onEvent) {
  const handler = useRef(onEvent)
  handler.current = onEvent
  const [live, setLive] = useState(false)
  useEffect(() => {
    let stopped = false, ctl, timer, wait = 1000
    async function run() {
      ctl = new AbortController()
      try {
        const res = await fetch(`${API_BASE_URL}/rcs/stream`, { headers: authHeaders(), signal: ctl.signal })
        if (!res.ok || !res.body) throw new Error('no stream')
        setLive(true); wait = 1000
        handler.current({ type: 'resync' })   // anything that happened before the stream opened is not replayed
        const reader = res.body.getReader(), dec = new TextDecoder()
        let buf = ''
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
            const data = buf.slice(0, i).split('\n').find((l) => l.startsWith('data: '))
            buf = buf.slice(i + 2)
            if (data) { try { handler.current(JSON.parse(data.slice(6))) } catch { /* a frame we cannot read: skip it */ } }
          }
        }
      } catch { /* dropped or refused: try again below */ }
      setLive(false)
      if (!stopped) timer = setTimeout(run, (wait = Math.min(wait * 2, 15_000)))
    }
    run()
    return () => { stopped = true; ctl?.abort(); clearTimeout(timer) }
  }, [])
  return live
}

/** +919800000101 → +91 98000 00101 */
export const prettyPhone = (p) => (p || '').replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2')
/** Today's messages by the clock, older ones by date. */
export function timeLabel(iso) {
  if (!iso) return ''
  const d = new Date(iso), now = new Date()
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false }) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}
