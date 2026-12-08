import { Router, type NextFunction, type Request, type Response } from 'express'
import { env } from '../config/env.js'
import { logger } from '../config/logger.js'
import { createBillingService, isPublicBillingRoute } from '../billing/service.js'
import { createRazorpay } from '../billing/razorpay.js'
import { pgBillingStore } from '../billing/pgStore.js'
import { loadLogo } from '../billing/logo.js'
import { bearerToken } from '../auth/clientAuth.js'
import { clientWorkspace, requireClient } from './auth.routes.js'

export const billingRouter = Router()

/* Without Razorpay keys the service still answers /config ("not configured"),
   so the dashboard can show a clear message instead of a network error. */
const razorpay = env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET
  ? createRazorpay({ keyId: env.RAZORPAY_KEY_ID, keySecret: env.RAZORPAY_KEY_SECRET })
  : undefined

const billing = createBillingService({
  store: pgBillingStore,
  razorpay,
  keyId: env.RAZORPAY_KEY_ID,
  webhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
  gstPercent: env.BILLING_GST_PERCENT,
  supplierStateCode: env.BILLING_SUPPLIER_STATE_CODE,
  autopayEngine: env.BILLING_AUTOPAY_ENGINE,
  admin: env.BILLING_ADMIN_EMAIL && env.BILLING_ADMIN_PASSWORD ? { email: env.BILLING_ADMIN_EMAIL, password: env.BILLING_ADMIN_PASSWORD } : undefined,
  usageKey: env.BILLING_USAGE_KEY,
  seller: {
    ...(env.BILLING_SELLER_NAME && { name: env.BILLING_SELLER_NAME }),
    ...(env.BILLING_SELLER_ADDRESS && { address: env.BILLING_SELLER_ADDRESS }),
    ...(env.BILLING_SELLER_GSTIN && { gstin: env.BILLING_SELLER_GSTIN }),
    sac: env.BILLING_SAC_CODE, prefix: env.BILLING_INVOICE_PREFIX,
    logo: loadLogo(env.BILLING_LOGO_FILE),
  },
})

/* Failed renewals are collected on a schedule (see billing/dunning.ts): this timer is what
   sends each reminder and suspends a plan when the window closes. Safe to run often. */
setInterval(() => { billing.runDue().catch((err) => logger.error({ err }, 'billing dunning run failed')) }, 5 * 60 * 1000).unref()

const billingPath = (req: Request) => req.path.replace(/^\/billing/, '') || '/'

/* The workspace is never taken from the request: it is the signed-in account's, or that of the customer a member of
   staff opened from the admin console. Public requests (isPublicBillingRoute) get none. */
async function billingAccess(req: Request, res: Response, next: NextFunction) {
  const token = bearerToken(req.headers.authorization)
  res.locals.workspaceId = ''
  if (isPublicBillingRoute(req.method, billingPath(req), token)) return next()
  try {
    res.locals.workspaceId = await billing.staffWorkspace(token)
  } catch (err) {
    logger.error({ err, path: req.path }, 'billing request failed')
    res.status(500).json({ error: 'internal_server_error' })
    return
  }
  if (res.locals.workspaceId) return next()
  await requireClient(req, res, () => { res.locals.workspaceId = clientWorkspace(res); next() })
}

billingRouter.all('/billing/*', billingAccess, async (req, res) => {
  try {
    const result = await billing.handle({
      method: req.method,
      path: billingPath(req),
      body: req.body as Record<string, unknown>,
      rawBody: req.rawBody,        // exact bytes, captured in app.ts — webhook signatures need them
      headers: { 'x-razorpay-signature': req.header('x-razorpay-signature'), 'x-admin-token': req.header('x-admin-token'), 'x-usage-key': req.header('x-usage-key') },
      workspaceId: res.locals.workspaceId as string,
      ip: req.ip,
      userAgent: req.header('user-agent'),
    })
    if (result.contentType) res.status(result.status).type(result.contentType).send(result.body as string)
    else res.status(result.status).json(result.body)
  } catch (err) {
    logger.error({ err, path: req.path }, 'billing request failed')
    res.status(500).json({ error: 'internal_server_error' })
  }
})
