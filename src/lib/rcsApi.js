// RCS connection client — /api/rcs/* (backend/src/routes/rcs.routes.ts). The agent's key is sent once and never comes back.
import { authHeaders } from './session'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api'

async function call(method, path, body) {
  let res
  try {
    res = await fetch(`${API_BASE_URL}/rcs${path}`, {
      method,
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...authHeaders() },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch { throw new Error('Could not reach the server. Check the connection and try again.') }
  const data = await res.json().catch(() => null)
  if (!data) throw new Error('The server did not answer as expected.')   // e.g. a dev server with no RCS API
  if (!res.ok) throw new Error(data.message || data.error || `Request failed (${res.status})`)
  return data
}

/** The address Google must post to: the API's own address plus the agent's private path. */
export const webhookUrl = (path) => (API_BASE_URL.startsWith('http') ? new URL(path.replace(/^\/api/, ''), API_BASE_URL.replace(/\/?$/, '/')).href : `${window.location.origin}${path}`)

export const rcsApi = {
  agent:      ()     => call('GET', '/agent'),
  connect:    (body) => call('PUT', '/agent', body),
  disconnect: ()     => call('DELETE', '/agent'),
  testSend:   (phone) => call('POST', '/test-message', { phone }),
}
