// clientAuth.ts — dashboard sign-in for customers, and what an anonymous visitor may read of a bot's config.
// Pure (no env, no DB): used by the API routes and by the dev server in vite.config.js.
import { checkPassword, readSession, signSession } from '../billing/admin.js'

export interface ClientUser {
  email: string
  name: string
  clientId: string
  company: string
  passwordHash: string
}
export type FindUser = (email: string) => Promise<ClientUser | null>

/* The client that existed before accounts did. What was stored without one (the 'default' billing, AI and Facebook
   records) and the WhatsApp / Meta credentials in the server settings are this client's alone. */
export const FIRST_CLIENT_ID = '00000000-0000-0000-0000-000000000001'
export const FIRST_WORKSPACE = 'default'
export const workspaceOf = (clientId: string) => (clientId === FIRST_CLIENT_ID ? FIRST_WORKSPACE : clientId)
export const SIGN_IN_REQUIRED = { error: 'sign_in_required', message: 'Please sign in again to continue.' }

const seconds = () => Math.floor(Date.now() / 1000)
// Checked when the email is unknown, so the response time doesn't reveal which emails have accounts.
const DUMMY_HASH = `scrypt$${'A'.repeat(22)}==$${'A'.repeat(43)}=`

/* shortcut: the wrong-password lockout (5 tries, then 10 minutes) is in memory per process, as in the admin
   console; move it to Redis when more than one API instance serves sign-ins. */
const failures = new Map<string, { n: number; until: number }>()

export async function signIn(find: FindUser, secret: string | undefined, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!secret) return { status: 503, body: { error: 'sign_in_not_configured' } }
  const { email: raw, password } = (body ?? {}) as { email?: unknown; password?: unknown }
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (!email || email.length > 320 || typeof password !== 'string' || !password || password.length > 200) {
    return { status: 400, body: { error: 'invalid_request' } }
  }
  const f = failures.get(email)
  if (f && f.until > seconds()) return { status: 429, body: { error: 'too_many_attempts' } }

  const user = await find(email)
  if (!(await checkPassword(password, user?.passwordHash ?? DUMMY_HASH)) || !user) {
    const n = (f?.n ?? 0) + 1
    failures.set(email, n >= 5 ? { n: 0, until: seconds() + 600 } : { n, until: 0 })
    return { status: 401, body: { error: 'wrong_email_or_password' } }
  }
  failures.delete(email)
  return {
    status: 200,
    body: {
      token: signSession(secret, user.email, seconds()),
      user: { email: user.email, name: user.name, clientId: user.clientId, company: user.company },
    },
  }
}

/** Only a Bearer header counts as a dashboard credential (a proxy's Basic auth on a widget request does not). */
export const bearerToken = (header: string | undefined) => (header?.startsWith('Bearer ') ? header.slice(7) : undefined)

/* The account is looked up on every request, so removing it ends its sessions at once.
   shortcut: a password reset does not end sessions already issued; they expire within 12 hours. */
export async function userFromHeader(find: FindUser, secret: string | undefined, header: string | undefined): Promise<ClientUser | null> {
  const token = bearerToken(header)
  const email = secret && token ? readSession(secret, token, seconds()) : null
  return email ? find(email) : null
}

/* Flow settings only the merchant should see. The widget runs without them.
   shortcut: a deny list — a new private node field must be added here. */
const PRIVATE_NODE_FIELD = new Map([['webhook', 'url'], ['notify', 'note'], ['crm', 'note']])

/** The copy of a bot's config that anyone may read. */
export function publicConfig(config: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(config ?? {}, (key, value) => {
    if (key === 'aiInstructions') return undefined
    const field = value && typeof value === 'object' && value.data ? PRIVATE_NODE_FIELD.get(value.type) : undefined
    return field ? { ...value, data: { ...value.data, [field]: undefined } } : value
  }))
}
