import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
// The SAME billing code the production API runs (backend/src/billing), backed by a
// JSON file instead of Postgres so payments can be tried without any infrastructure.
import { createBillingService } from './backend/src/billing/service.ts'
import { createRazorpay } from './backend/src/billing/razorpay.ts'
import { createFileBillingStore } from './backend/src/billing/fileStore.ts'
import { loadLogo } from './backend/src/billing/logo.ts'
import { metaReportResponse } from './backend/src/whatsapp/metaReports.ts'
import { messageLinkResponse } from './backend/src/whatsapp/messageLinks.ts'
import { createRateLimiter, handleLeadRequest } from './backend/src/leads/poweredByLead.ts'
import { handleAiRequest } from './backend/src/ai/aiAssistant.ts'
import { createRuntime } from './backend/src/ctwa/runtime.ts'
import { createCatalogRuntime } from './backend/src/catalog/runtime.ts'
import { handleGet as handleMediaGet, handleUpload as handleMediaUpload, MAX_UPLOAD_BYTES } from './backend/src/media/media.ts'
import { bearerToken, FIRST_CLIENT_ID, publicConfig, SIGN_IN_REQUIRED, signIn, userFromHeader, workspaceOf } from './backend/src/auth/clientAuth.ts'
import { isPublicBillingRoute } from './backend/src/billing/service.ts'
import { hashPassword } from './backend/src/billing/admin.ts'
import { DEMO_USERS } from './src/constants/demoUsers.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

/**
 * Dev-only stand-in for backend/src/routes/bots.routes.ts.
 *
 * Bot numbers come from one sequence across the whole platform, so they can
 * only be handed out by something that knows what the last one was — never by
 * a browser tab. In production that is PostgreSQL's bot_number_seq. Running
 * the dashboard locally shouldn't require standing up Postgres just to see an
 * id in the install snippet, so this serves the SAME endpoints from the dev
 * server under the same rule: one counter, allocated server-side, persisted
 * across restarts, never reused.
 *
 * The point is that the frontend exercises the identical code path it will in
 * production — fetch, wait, render what came back — instead of carrying a
 * "generate one locally" branch that only runs in dev and quietly invents ids.
 *
 * Never fires when VITE_API_BASE_URL points at a real backend: the frontend
 * then calls that origin instead of this one.
 */
const SEQUENCE_FILE = join(__dirname, '.dev-bot-sequence.json')

function readSequence() {
  if (!existsSync(SEQUENCE_FILE)) return { nextBotNumber: 1, bots: [] }
  try {
    const parsed = JSON.parse(readFileSync(SEQUENCE_FILE, 'utf8'))
    return {
      nextBotNumber: Number(parsed.nextBotNumber) || 1,
      bots: Array.isArray(parsed.bots) ? parsed.bots : [],
    }
  } catch {
    // Corrupt file — start over rather than crash the dev server. Losing a
    // local dev id is harmless; refusing to boot is not.
    return { nextBotNumber: 1, bots: [] }
  }
}

function allocateBot(name, channel = 'webchat') {
  const state = readSequence()
  const bot = {
    id: `dev-${state.nextBotNumber}`,
    botNumber: String(state.nextBotNumber),
    name,
    channel,
    config: {},
    configVersion: 1,
    createdAt: new Date().toISOString(),
  }
  state.bots.push(bot)
  state.nextBotNumber += 1
  writeFileSync(SEQUENCE_FILE, JSON.stringify(state, null, 2))
  return bot
}

/* Open SSE responses, keyed by bot number — the dev-server stand-in for
   botConfigStream.ts. One process, so no Redis fan-out is needed here; the
   wire format is identical, which is the part the client depends on. */
const configStreams = new Map()

function writeConfigEvent(res, version, config) {
  res.write(`id: ${version}\nevent: config\ndata: ${JSON.stringify({ version, config: publicConfig(config) })}\n\n`)
}

function broadcastConfig(botNumber, version, config) {
  const listeners = configStreams.get(botNumber)
  if (!listeners) return
  for (const res of listeners) {
    try { writeConfigEvent(res, version, config) } catch { listeners.delete(res) }
  }
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')) } catch { resolve({}) }
    })
  })
}

/* Dev accounts are the demo sign-ins, all of one client. Sessions end when the dev server restarts. */
const DEV_CLIENT_ID = FIRST_CLIENT_ID   // so the dev files' 'default' records are theirs
const DEV_SESSION_SECRET = randomBytes(32).toString('hex')
const devClientOf = (bot) => bot.clientId || DEV_CLIENT_ID

async function findDevUser(email) {
  const u = DEMO_USERS.find((d) => d.email.toLowerCase() === email)
  return u ? { email, name: u.name, clientId: DEV_CLIENT_ID, company: u.workspace.name, passwordHash: await hashPassword(u.password) } : null
}

const devUser = (req) => userFromHeader(findDevUser, DEV_SESSION_SECRET, req.headers.authorization)

/* requireClient for the dev middlewares: the signed-in account, or null after answering 401. */
async function requireDevClient(req, res) {
  const user = await devUser(req)
  if (!user) {
    res.statusCode = 401
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(SIGN_IN_REQUIRED))
  }
  return user
}

function devBotsApi() {
  return {
    name: 'dev-bots-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const isLogin = req.url?.split('?')[0] === '/api/auth/login' && req.method === 'POST'
        if (!isLogin && !req.url?.startsWith('/api/bots')) return next()

        const send = (status, body) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        }
        const path = req.url.split('?')[0]

        if (isLogin) {
          const r = await signIn(findDevUser, DEV_SESSION_SECRET, await readBody(req))
          return send(r.status, r.body)
        }
        const user = await devUser(req)
        const signInRequired = () => send(401, SIGN_IN_REQUIRED)

        // Provisions on first ask, exactly like findOrCreateCurrent() does.
        if (path === '/api/bots/current' && req.method === 'GET') {
          if (!user) return signInRequired()
          const state = readSequence()
          const bot = state.bots[state.bots.length - 1] ?? allocateBot('Support Bot')
          return send(200, bot)
        }

        if (path === '/api/bots' && req.method === 'POST') {
          if (!user) return signInRequired()
          let body = ''
          req.on('data', (chunk) => { body += chunk })
          req.on('end', () => {
            let parsed = {}
            try { parsed = JSON.parse(body || '{}') } catch { /* defaults below */ }
            send(201, allocateBot(parsed.name || 'Untitled bot', parsed.channel))
          })
          return
        }

        const match = path.match(/^\/api\/bots\/(\d+)$/)
        if (match && req.method === 'GET') {
          const bot = readSequence().bots.find((b) => b.botNumber === match[1])
          return bot ? send(200, { ...bot, config: publicConfig(bot.config) }) : send(404, { error: 'bot_not_found' })
        }

        // ── Live config: read, write, stream ──────────────────────────────
        const cfgMatch = path.match(/^\/api\/bots\/(\d+)\/config$/)
        if (cfgMatch) {
          const botNumber = cfgMatch[1]
          const state = readSequence()
          const bot = state.bots.find((b) => b.botNumber === botNumber)
          if (!bot) return send(404, { error: 'bot_not_found' })

          const presented = bearerToken(req.headers.authorization)
          if ((presented || req.method === 'PATCH') && !user) return signInRequired()
          if (user && devClientOf(bot) !== user.clientId) return send(403, { error: 'not_your_bot' })

          if (req.method === 'GET') {
            return send(200, {
              botNumber,
              version: bot.configVersion || 1,
              config: user ? bot.config || {} : publicConfig(bot.config),
            })
          }
          if (req.method === 'PATCH') {
            readBody(req).then((patch) => {
              // Merge, matching the jsonb `||` the real route uses.
              bot.config = { ...(bot.config || {}), ...patch }
              bot.configVersion = (bot.configVersion || 1) + 1
              writeFileSync(SEQUENCE_FILE, JSON.stringify(state, null, 2))
              broadcastConfig(botNumber, bot.configVersion, bot.config)
              send(200, { version: bot.configVersion, config: bot.config })
            })
            return
          }
        }

        const streamMatch = path.match(/^\/api\/bots\/(\d+)\/events$/)
        if (streamMatch && req.method === 'GET') {
          const botNumber = streamMatch[1]
          const bot = readSequence().bots.find((b) => b.botNumber === botNumber)
          if (!bot) return send(404, { error: 'bot_not_found' })

          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
            'Access-Control-Allow-Origin': '*',
          })
          let listeners = configStreams.get(botNumber)
          if (!listeners) { listeners = new Set(); configStreams.set(botNumber, listeners) }
          listeners.add(res)
          writeConfigEvent(res, bot.configVersion || 1, bot.config || {})

          // Idle proxies reap connections with no traffic; a comment frame is
          // ignored by EventSource and keeps the stream alive.
          const heartbeat = setInterval(() => {
            try { res.write(': ping\n\n') } catch { /* closed */ }
          }, 25_000)
          const cleanup = () => { clearInterval(heartbeat); listeners.delete(res) }
          res.on('close', cleanup)
          res.on('error', cleanup)
          return
        }

        return next()
      })
    },
  }
}

/**
 * Dev-only stand-in for backend/src/routes/billing.routes.ts — same service, same
 * endpoints under /api/billing. Razorpay keys come from .env.local (gitignored) and
 * are read here, in the dev server's Node process: they never reach the browser.
 */
function devBillingApi(env) {
  const keyId = env.RAZORPAY_KEY_ID || undefined
  const keySecret = env.RAZORPAY_KEY_SECRET || undefined
  const billing = createBillingService({
    store: createFileBillingStore(join(__dirname, '.dev-billing.json')),
    razorpay: keyId && keySecret ? createRazorpay({ keyId, keySecret }) : undefined,
    keyId,
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || undefined,
    gstPercent: Number(env.BILLING_GST_PERCENT) || 18,
    supplierStateCode: env.BILLING_SUPPLIER_STATE_CODE || '36',
    autopayEngine: ['auto', 'token', 'subscription'].includes(env.BILLING_AUTOPAY_ENGINE) ? env.BILLING_AUTOPAY_ENGINE : 'auto',
    admin: env.BILLING_ADMIN_EMAIL && env.BILLING_ADMIN_PASSWORD ? { email: env.BILLING_ADMIN_EMAIL, password: env.BILLING_ADMIN_PASSWORD } : undefined,
    usageKey: env.BILLING_USAGE_KEY || undefined,
    seller: {
      ...(env.BILLING_SELLER_NAME && { name: env.BILLING_SELLER_NAME }),
      ...(env.BILLING_SELLER_ADDRESS && { address: env.BILLING_SELLER_ADDRESS }),
      ...(env.BILLING_SELLER_GSTIN && { gstin: env.BILLING_SELLER_GSTIN }),
      ...(env.BILLING_SAC_CODE && { sac: env.BILLING_SAC_CODE }),
      ...(env.BILLING_INVOICE_PREFIX && { prefix: env.BILLING_INVOICE_PREFIX }),
      logo: loadLogo(env.BILLING_LOGO_FILE),
    },
  })
  return {
    name: 'dev-billing-api',
    apply: 'serve',
    configureServer(server) {
      // Failed renewals are collected on a schedule: this is what sends each reminder and
      // suspends a plan when the window closes (the API does the same on its own timer).
      const timer = setInterval(() => { billing.runDue().catch((e) => console.error('[billing] dunning run failed', e)) }, 60_000)
      timer.unref?.()
      server.httpServer?.on('close', () => clearInterval(timer))
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/billing')) return next()
        const path = req.url.split('?')[0].replace(/^\/api\/billing/, '') || '/'
        // Same rule as billing.routes.ts: the workspace comes from the sign-in, never from the request.
        const token = bearerToken(req.headers.authorization)
        let workspaceId = ''
        if (!isPublicBillingRoute(req.method || 'GET', path, token)) {
          workspaceId = await billing.staffWorkspace(token)
          if (!workspaceId) {
            const user = await requireDevClient(req, res)
            if (!user) return
            workspaceId = workspaceOf(user.clientId)
          }
        }
        const chunks = []
        req.on('data', (c) => chunks.push(c))
        req.on('end', async () => {
          const rawBody = Buffer.concat(chunks)
          let body = {}
          try { body = rawBody.length ? JSON.parse(rawBody.toString('utf8')) : {} } catch { /* leave empty */ }
          try {
            const result = await billing.handle({
              method: req.method || 'GET',
              path,
              body,
              rawBody,
              headers: { 'x-razorpay-signature': req.headers['x-razorpay-signature'], 'x-admin-token': req.headers['x-admin-token'], 'x-usage-key': req.headers['x-usage-key'] },
              workspaceId,
              ip: req.socket.remoteAddress,
              userAgent: req.headers['user-agent'],
            })
            res.statusCode = result.status
            res.setHeader('Content-Type', result.contentType || 'application/json')
            res.end(result.contentType ? result.body : JSON.stringify(result.body))
          } catch (err) {
            console.error('[billing]', err)
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'internal_server_error' }))
          }
        })
      })
    },
  }
}

/**
 * Dev stand-in for backend/src/routes/whatsappReports.routes.ts: the same Meta report code, with the
 * WhatsApp credentials read from .env.local (WA_ACCESS_TOKEN, WA_BUSINESS_ACCOUNT_ID, optional
 * WA_GRAPH_API_VERSION). Without them the endpoint answers { configured: false } and the page shows sample data.
 */
function devMetaReportsApi(env) {
  const creds = { wabaId: env.WA_BUSINESS_ACCOUNT_ID || undefined, accessToken: env.WA_ACCESS_TOKEN || undefined, version: env.WA_GRAPH_API_VERSION || 'v20.0' }
  return {
    name: 'dev-meta-reports-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/whatsapp/meta-reports')) return next()
        if (!await requireDevClient(req, res)) return
        try {
          const query = Object.fromEntries(new URL(req.url, 'http://localhost').searchParams)
          const { status, body } = await metaReportResponse(query, creds)
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        } catch (err) {
          console.error('[meta-reports]', err)
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'internal_server_error' }))
        }
      })
    },
  }
}

/**
 * Dev stand-in for backend/src/routes/messageLinks.routes.ts: WhatsApp message links / QR codes, using
 * WA_PHONE_NUMBER_ID and WA_ACCESS_TOKEN from .env.local. Without them it answers { configured: false }
 * and the Settings page runs in sample mode (nothing is sent to WhatsApp).
 */
function devMessageLinksApi(env) {
  const creds = { phoneNumberId: env.WA_PHONE_NUMBER_ID || undefined, accessToken: env.WA_ACCESS_TOKEN || undefined, version: env.WA_GRAPH_API_VERSION || 'v20.0' }
  return {
    name: 'dev-message-links-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const m = req.url?.match(/^\/api\/whatsapp\/message-links(?:\/([^/?]+))?(?:\?.*)?$/)
        if (!m) return next()
        if (!await requireDevClient(req, res)) return
        const chunks = []
        req.on('data', (c) => chunks.push(c))
        req.on('end', async () => {
          let body = {}
          try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {} } catch { /* leave empty */ }
          try {
            const { status, body: out } = await messageLinkResponse({ method: req.method || 'GET', code: m[1] ? decodeURIComponent(m[1]) : undefined, body }, creds)
            res.statusCode = status
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(out))
          } catch (err) {
            console.error('[message-links]', err)
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'internal_server_error' }))
          }
        })
      })
    },
  }
}

/**
 * Dev stand-in for backend/src/routes/leads.routes.ts: the "Powered by SmatBot" form's leads go into .dev-leads.json
 * (gitignored) instead of Postgres. Same validation and rate limit as the API.
 */
function devLeadsApi() {
  const file = join(__dirname, '.dev-leads.json')
  const allow = createRateLimiter(5, 10 * 60_000)
  const save = async (lead) => {
    const all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8') || '[]') : []
    all.unshift({ ...lead, at: new Date().toISOString() })
    writeFileSync(file, JSON.stringify(all, null, 2))
  }
  return {
    name: 'dev-leads-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/leads/powered-by')) return next()
        const send = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Access-Control-Allow-Origin', '*'); res.end(JSON.stringify(body)) }
        if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); return send(204, {}) }
        const chunks = []
        req.on('data', (c) => chunks.push(c))
        req.on('end', async () => {
          let body = {}
          try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { /* validation reports it */ }
          try { const r = await handleLeadRequest(body, req.socket.remoteAddress || 'dev', save, allow); send(r.status, r.body) }
          catch (err) { console.error('[leads]', err); send(500, { error: 'internal_server_error' }) }
        })
      })
    },
  }
}

/**
 * Dev stand-in for backend/src/routes/ai.routes.ts: the model + (encrypted) API key chosen in the dashboard live in
 * .dev-ai.json (gitignored) instead of Postgres. Same handler, so the AI behaves exactly like production.
 */
function devAiApi(env) {
  const file = join(__dirname, '.dev-ai.json')
  const read = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8') || '{}') : {})
  const store = {
    load: async (ws) => read()[ws] ?? null,
    save: async (ws, s) => writeFileSync(file, JSON.stringify({ ...read(), [ws]: s }, null, 2)),
    remove: async (ws) => { const all = read(); delete all[ws]; writeFileSync(file, JSON.stringify(all, null, 2)) },
  }
  const allow = createRateLimiter(30, 60_000)
  const secret = env.AI_SETTINGS_SECRET || 'chatflow-dev-only-ai-secret'   // dev file only; production requires AI_SETTINGS_SECRET
  return {
    name: 'dev-ai-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const m = req.url?.match(/^\/api\/ai\/(settings|run)(?:\?.*)?$/)
        if (!m) return next()
        const user = await requireDevClient(req, res)
        if (!user) return
        const chunks = []
        req.on('data', (c) => chunks.push(c))
        req.on('end', async () => {
          let body = {}
          try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { /* handler reports it */ }
          res.setHeader('Content-Type', 'application/json')
          try {
            const r = await handleAiRequest({ method: req.method || 'GET', route: m[1], workspace: workspaceOf(user.clientId), body, ip: req.socket.remoteAddress || 'dev' }, { store, secret, allow })
            res.statusCode = r.status; res.end(JSON.stringify(r.body))
          } catch (err) { console.error('[ai]', err); res.statusCode = 500; res.end(JSON.stringify({ error: 'internal_server_error' })) }
        })
      })
    },
  }
}

/**
 * Dev stand-in for backend/src/routes/ctwa.routes.ts: Click-to-WhatsApp ads. The same runtime as the API: the Meta account
 * connected through the Facebook popup (kept in .dev-ctwa-connection.json, gitignored), else META_* credentials from
 * .env.local, else editable sample data. Leads stay in memory — the webhook only runs on the API server.
 */
function devCtwaApi(env) {
  const file = join(__dirname, '.dev-ctwa-connection.json')
  const read = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8') || '{}') : {})
  const connections = {
    load: async (ws) => read()[ws] ?? null,
    save: async (ws, c) => writeFileSync(file, JSON.stringify({ ...read(), [ws]: c }, null, 2)),
    remove: async (ws) => { const all = read(); delete all[ws]; writeFileSync(file, JSON.stringify(all, null, 2)) },
  }
  const version = env.WA_GRAPH_API_VERSION || 'v20.0'
  const runtime = createRuntime({
    env: { adAccountId: env.META_AD_ACCOUNT_ID, pageId: env.META_PAGE_ID, adsToken: env.META_ADS_ACCESS_TOKEN, waToken: env.WA_ACCESS_TOKEN, version, whatsappNumber: env.CTWA_WHATSAPP_NUMBER, wabaId: env.WA_BUSINESS_ACCOUNT_ID, datasetId: env.META_CAPI_DATASET_ID, partnerAgent: env.CTWA_PARTNER_AGENT },
    app: env.META_APP_ID && env.META_APP_SECRET && env.META_LOGIN_CONFIG_ID ? { appId: env.META_APP_ID, appSecret: env.META_APP_SECRET, configId: env.META_LOGIN_CONFIG_ID, version } : null,
    secret: env.CONNECTIONS_SECRET || env.AI_SETTINGS_SECRET || 'chatflow-dev-only-connection-secret',   // dev file only; production requires a real secret
    connections, liveStore: null, allow: createRateLimiter(10, 60_000),
  })
  return {
    name: 'dev-ctwa-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const m = req.url?.match(/^\/api\/whatsapp\/ctwa(\/[^?]*)?(?:\?(.*))?$/)
        if (!m) return next()
        const user = await requireDevClient(req, res)
        if (!user) return
        const chunks = []
        req.on('data', (c) => chunks.push(c))
        req.on('end', async () => {
          let body = {}
          try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {} } catch { /* validation reports it */ }
          res.setHeader('Content-Type', 'application/json')
          try {
            const r = await runtime.handle({ method: req.method || 'GET', path: m[1] || '/', query: Object.fromEntries(new URLSearchParams(m[2] || '')), body, workspace: workspaceOf(user.clientId), ip: req.socket.remoteAddress || 'dev' })
            res.statusCode = r.status; res.end(JSON.stringify(r.body))
          } catch (err) { console.error('[ctwa]', err); res.statusCode = 500; res.end(JSON.stringify({ error: 'internal_server_error' })) }
        })
      })
    },
  }
}

/**
 * Dev stand-in for backend/src/routes/catalog.routes.ts: the Facebook / WhatsApp catalog. It reuses the Facebook connection
 * made in the Click-to-WhatsApp section (.dev-ctwa-connection.json), else an editable sample catalog.
 */
function devCatalogApi(env) {
  const file = join(__dirname, '.dev-ctwa-connection.json')
  const read = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8') || '{}') : {})
  const connections = { load: async (ws) => read()[ws] ?? null, save: async () => {}, remove: async () => {} }
  const version = env.WA_GRAPH_API_VERSION || 'v20.0'
  const runtime = createCatalogRuntime({
    env: { version, token: env.WA_ACCESS_TOKEN, wabaId: env.WA_BUSINESS_ACCOUNT_ID, catalogId: env.META_CATALOG_ID },
    app: env.META_APP_ID && env.META_APP_SECRET && env.META_LOGIN_CONFIG_ID ? { appId: env.META_APP_ID, appSecret: env.META_APP_SECRET, configId: env.META_LOGIN_CONFIG_ID, version } : null,
    secret: env.CONNECTIONS_SECRET || env.AI_SETTINGS_SECRET || 'chatflow-dev-only-connection-secret',
    connections,
  })
  return {
    name: 'dev-catalog-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const m = req.url?.match(/^\/api\/whatsapp\/catalog(\/[^?]*)?(?:\?(.*))?$/)
        if (!m) return next()
        const user = await requireDevClient(req, res)
        if (!user) return
        const chunks = []
        req.on('data', (c) => chunks.push(c))
        req.on('end', async () => {
          let body = {}
          try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {} } catch { /* validation reports it */ }
          res.setHeader('Content-Type', 'application/json')
          try {
            const r = await runtime.handle({ method: req.method || 'GET', path: m[1] || '/', query: Object.fromEntries(new URLSearchParams(m[2] || '')), body, workspace: workspaceOf(user.clientId) })
            res.statusCode = r.status; res.end(JSON.stringify(r.body))
          } catch (err) { console.error('[catalog]', err); res.statusCode = 500; res.end(JSON.stringify({ error: 'internal_server_error' })) }
        })
      })
    },
  }
}

/**
 * Dev stand-in for backend/src/routes/media.routes.ts: photos and videos uploaded in the website-chat builders. Same code as
 * the API (type checks from the file's own bytes, size limits, Range for video); files live in .dev-media/ (gitignored).
 */
function devMediaApi() {
  const dir = join(__dirname, '.dev-media')
  const store = {
    put: async ({ id, mime, bytes }) => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, id), bytes); writeFileSync(join(dir, `${id}.mime`), mime) },
    get: async (id) => (existsSync(join(dir, id)) ? { mime: readFileSync(join(dir, `${id}.mime`), 'utf8'), bytes: readFileSync(join(dir, id)) } : null),
  }
  return {
    name: 'dev-media-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const m = req.url?.match(/^\/api\/webchat-media(?:\/([^?]+))?(?:\?(.*))?$/)
        if (!m) return next()
        const json = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)) }
        if (req.method === 'GET' && m[1]) {
          return handleMediaGet(m[1], req.headers.range, store, new URLSearchParams(m[2] || '').get('download') ?? undefined).then((r) => { res.statusCode = r.status; for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v); res.end(r.body) }, () => { res.statusCode = 500; res.end() })
        }
        if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })
        const user = await requireDevClient(req, res)
        if (!user) return
        const botRef = new URLSearchParams(m[2] || '').get('bot')
        const bot = readSequence().bots.find((b) => b.botNumber === botRef)
        if (!bot || devClientOf(bot) !== user.clientId) return json(403, { error: 'not_your_bot', message: 'Open the widget builder for one of your bots first.' })
        const chunks = []; let size = 0, tooBig = false
        req.on('data', (c) => { size += c.length; if (size > MAX_UPLOAD_BYTES) { tooBig = true; return } chunks.push(c) })
        req.on('end', async () => {
          if (tooBig) return json(413, { error: 'too_large', message: 'That file is too large. Photos can be up to 8 MB, videos up to 40 MB and PDFs up to 15 MB.' })
          try { const r = await handleMediaUpload(botRef, Buffer.concat(chunks), store); json(r.status, r.body) }
          catch (err) { console.error('[media]', err); json(500, { error: 'internal_server_error' }) }
        })
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  root: __dirname,
  plugins: [react(), devMediaApi(), devBotsApi(), devBillingApi(loadEnv(mode, __dirname, '')), devMetaReportsApi(loadEnv(mode, __dirname, '')), devMessageLinksApi(loadEnv(mode, __dirname, '')), devLeadsApi(), devAiApi(loadEnv(mode, __dirname, '')), devCtwaApi(loadEnv(mode, __dirname, '')), devCatalogApi(loadEnv(mode, __dirname, ''))],
  // Vite's default bind on this machine only listens on [::1], so anything that
  // resolves `localhost` to 127.0.0.1 — most browsers, curl, the in-app preview
  // pane — cannot connect and the page just never loads. `host: true` binds
  // every interface, IPv4 included.
  // RCS_API_PROXY=http://127.0.0.1:8787 sends /api/rcs to a real RCS API (e.g. backend/scripts/rcsDev.harness.ts) instead of nothing.
  server: { host: true, ...(process.env.RCS_API_PROXY && { proxy: { '/api/rcs': { target: process.env.RCS_API_PROXY, changeOrigin: true } } }) },
}))
