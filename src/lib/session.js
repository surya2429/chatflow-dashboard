// The signed-in account's API token. Kept in memory only, like the signed-in user itself: a reload signs out.
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api'

let token = null
export const hasSession = () => token !== null
export const setSessionToken = (next) => { token = next || null }
export const authHeaders = () => (token ? { Authorization: `Bearer ${token}` } : {})

/** { token, user } on success, otherwise { error } with a message for the sign-in form. */
export async function signInToServer(email, password) {
  try {
    const res = await fetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
    const data = await res.json().catch(() => null)
    if (res.ok && data?.token) return data
    if (res.status === 401 || res.status === 400) return { error: 'Invalid email or password.' }
    if (res.status === 429) return { error: 'Too many wrong passwords. Try again in 10 minutes.' }
  } catch { /* offline — same message as a server error */ }
  return { error: 'Could not reach the sign-in service. Try again.' }
}
