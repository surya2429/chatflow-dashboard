import { Router, type Response } from 'express'
import { readSession, signSession } from '../billing/admin.js'
import type { ClientUser } from '../auth/clientAuth.js'
import { env } from '../config/env.js'
import { logger } from '../config/logger.js'
import { completeInstagramOAuth } from '../instagram/oauthClient.js'
import { instagramAccountRepository } from '../db/repositories/instagramAccountRepository.js'
import { requireClient } from './auth.routes.js'

export const instagramRouter = Router()

const clientOf = (res: Response) => (res.locals.user as ClientUser).clientId

/* Instagram sends the browser back as a fresh page load, which has no sign-in. So the client is carried in the OAuth
   `state`, signed here for a signed-in account. */
const STATE = 'ig state|'
const seconds = () => Math.floor(Date.now() / 1000)

instagramRouter.get('/instagram/oauth/state', requireClient, (_req, res) => {
  res.json({ state: signSession(env.DASHBOARD_SESSION_SECRET!, STATE + clientOf(res), seconds(), 3600) })
})

/** GET /instagram/status — does the signed-in client have a live connected account? Never returns the token. */
instagramRouter.get('/instagram/status', requireClient, async (_req, res) => {
  try {
    const account = await instagramAccountRepository.findActive(clientOf(res))
    if (!account) {
      res.status(200).json({ connected: false })
      return
    }
    res.status(200).json({
      connected: true,
      username: account.username,
      connectedAt: account.connected_at,
      scopes: account.scopes,
    })
  } catch (err) {
    logger.error({ err }, 'Failed to load Instagram connection status')
    res.status(500).json({ error: 'status_lookup_failed' })
  }
})

/**
 * POST /instagram/oauth/callback — redeems the one-time `code` the frontend
 * received on Instagram's redirect (see src/pages/InstagramOAuthCallback.jsx).
 * Public, but only with a `state` this server signed for a signed-in account (the frontend also checks it is the one
 * this browser tab sent out).
 */
instagramRouter.post('/instagram/oauth/callback', async (req, res) => {
  const { code, state } = req.body as { code?: unknown; state?: unknown }
  if (typeof code !== 'string' || !code) {
    res.status(400).json({ error: 'missing_code' })
    return
  }

  const secret = env.DASHBOARD_SESSION_SECRET
  const signed = secret && typeof state === 'string' ? readSession(secret, state, seconds()) : null
  if (!signed?.startsWith(STATE)) {
    res.status(401).json({ error: 'invalid_state', message: 'This connection link has expired. Sign in and connect Instagram again.' })
    return
  }

  try {
    const result = await completeInstagramOAuth(code)
    await instagramAccountRepository.upsert({ ...result, clientId: signed.slice(STATE.length) })
    res.status(200).json({ connected: true, username: result.username })
  } catch (err) {
    logger.error({ err }, 'Instagram OAuth callback failed')
    res.status(502).json({ error: 'instagram_oauth_failed' })
  }
})

/** POST /instagram/disconnect — soft-disconnects the signed-in client's account. */
instagramRouter.post('/instagram/disconnect', requireClient, async (_req, res) => {
  try {
    const account = await instagramAccountRepository.findActive(clientOf(res))
    if (account) await instagramAccountRepository.disconnect(account.ig_user_id)
    res.status(200).json({ connected: false })
  } catch (err) {
    logger.error({ err }, 'Failed to disconnect Instagram account')
    res.status(500).json({ error: 'disconnect_failed' })
  }
})
