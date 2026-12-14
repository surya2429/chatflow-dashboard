import { createContext, useContext, useEffect, useState } from 'react'
import { ALL_NAV_ITEMS } from '../constants/navigation'
import { setBillingStaffSession } from '../lib/billingApi'
import { resetAiSettings } from '../lib/aiApi'
import { resetSubscription } from '../lib/subscriptionStore'
import { setSessionToken, signInToServer } from '../lib/session'
import { resetBotId } from '../constants/webchat'
import { DEMO_USERS } from '../constants/demoUsers'

const AuthContext = createContext(null)

/* ── Role definitions ─────────────────────────────────────────── */
const ROLE_NAV = {
  admin:      null, // null = all items
  supervisor: [
    'home', 'conversations', 'contacts', 'broadcasting', 'ctwa', 'analytics', 'settings',
    'ig-inbox', 'ig-contacts', 'ig-broadcasts', 'ig-automations', 'ig-analytics',
    'wc-inbox', 'wc-contacts', 'wc-automation', 'wc-analytics',
    'rcs-inbox', 'rcs-contacts', 'rcs-campaigns', 'rcs-automation', 'rcs-analytics',
    'integrations',
  ],
  agent: [
    'conversations', 'contacts', 'settings',
    'ig-inbox', 'ig-contacts',
    'wc-inbox', 'wc-contacts',
    'rcs-inbox', 'rcs-contacts',
  ],
}

export { DEMO_USERS }

/* A signed-in customer account, shaped like the other users of the dashboard. */
function accountUser({ email, name, company }) {
  return {
    role: 'admin', roleLabel: 'Admin', name, email,
    initials: name.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase(),
    color: '#0066ff', workspace: { name: company, plan: 'Free' }, creditBalance: 0,
  }
}

/* The widget builder keeps a draft in this browser and publishes it. Another client's draft must not reach this one's bot. */
function forgetOtherClientsDraft(clientId) {
  try {
    const last = localStorage.getItem('cf_draft_client')
    if (last && last !== clientId) localStorage.removeItem('cf_webchat_widget_cfg') // WIDGET_CFG_STORAGE_KEY
    localStorage.setItem('cf_draft_client', clientId)
  } catch { /* storage unavailable — there is no draft either */ }
}

const PRESENCE_KEY = 'chatflow_presence_v1'
export const PRESENCE_STATES = ['online', 'away', 'offline']

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null)

  /* whether the logged-in role can see a given nav item id */
  function canAccessNavId(id) {
    if (!currentUser) return false
    const allowed = ROLE_NAV[currentUser.role]
    return allowed === null || allowed.includes(id)
  }

  /* legacy flat allowedNav (kept for any remaining consumers) */
  const allowedNav = currentUser
    ? ROLE_NAV[currentUser.role] === null
      ? ALL_NAV_ITEMS
      : ALL_NAV_ITEMS.filter(item => ROLE_NAV[currentUser.role].includes(item.id))
    : []

  /* The token is what lets this sign-in change bots; the bot id belongs to whoever is signed in. */
  function startSession(token, staffSession) {
    setSessionToken(token)
    setBillingStaffSession(staffSession)
    resetBotId()
    resetSubscription()
    resetAiSettings()
  }

  async function login(email, password) {
    const demo = DEMO_USERS.find(
      u => u.email.toLowerCase() === email.toLowerCase() && u.password === password
    )
    const server = await signInToServer(email, password)
    if (!server.token && !demo) return { ok: false, error: server.error }
    if (server.token) forgetOtherClientsDraft(server.user.clientId)
    startSession(server.token)
    setCurrentUser(demo ?? accountUser(server.user))
    return { ok: true }
  }

  /* Also how SmatBot staff open a customer's dashboard from the admin console: that user
     carries billingSession (billing then answers for that customer) and impersonatedBy. */
  function loginAs(user) {
    startSession(null, user.billingSession)
    setCurrentUser(user)
  }

  function logout() {
    startSession(null)
    setCurrentUser(null)
  }

  /* Availability, mirroring the agent API's presence (online | away | offline).
     Only an ONLINE agent is offered new conversations; admins start offline and opt
     in (the inbox's "Go Online" button), everyone else starts online. Remembered
     per user in this browser. */
  const [presence, setPresenceState] = useState('offline')
  useEffect(() => {
    if (!currentUser) return
    const fallback = currentUser.role === 'admin' ? 'offline' : 'online'
    try {
      const saved = JSON.parse(localStorage.getItem(PRESENCE_KEY) || '{}')[currentUser.email]
      setPresenceState(PRESENCE_STATES.includes(saved) ? saved : fallback)
    } catch { setPresenceState(fallback) }
  }, [currentUser?.email]) // eslint-disable-line react-hooks/exhaustive-deps

  function setPresence(next) {
    if (!PRESENCE_STATES.includes(next)) return
    setPresenceState(next)
    try {
      const all = JSON.parse(localStorage.getItem(PRESENCE_KEY) || '{}')
      if (currentUser) all[currentUser.email] = next
      localStorage.setItem(PRESENCE_KEY, JSON.stringify(all))
    } catch { /* storage unavailable — status just won't persist */ }
  }
  /* Boolean view for the inbox "Go Online" buttons, which toggle with an updater. */
  const adminOnline = presence === 'online'
  function setAdminOnline(v) { setPresence((typeof v === 'function' ? v(adminOnline) : v) ? 'online' : 'offline') }

  /* The plan shown in the sidebar/top bar and used for gating. Billing is the
     source of truth, so it pushes the plan name here after it loads or changes. */
  function setWorkspacePlan(plan) {
    setCurrentUser(u => (!u || u.workspace?.plan === plan ? u : { ...u, workspace: { ...u.workspace, plan } }))
  }

  return (
    <AuthContext.Provider value={{
      currentUser,
      isAuthenticated: !!currentUser,
      allowedNav,
      canAccessNavId,
      login,
      loginAs,
      logout,
      setWorkspacePlan,
      presence,
      setPresence,
      adminOnline,
      setAdminOnline,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
