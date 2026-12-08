import express, { Router, type Request, type Response } from 'express'
import type { ClientUser } from '../auth/clientAuth.js'
import { logger } from '../config/logger.js'
import { botRepository } from '../db/repositories/botRepository.js'
import { mediaRepository } from '../db/repositories/mediaRepository.js'
import { createRateLimiter } from '../leads/poweredByLead.js'
import { handleGet, handleUpload, MAX_UPLOAD_BYTES } from '../media/media.js'
import { requireClient } from './auth.routes.js'

export const mediaRouter = Router()

const allowUpload = createRateLimiter(30, 60_000) // per IP

/* Uploading needs a sign-in and a bot of the account's own; the body (raw file bytes, up to 40 MB) is only read after the
   sign-in. Serving files stays public: visitors' browsers fetch them from merchants' sites. */
mediaRouter.post('/api/webchat-media', requireClient, express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES }), async (req: Request, res: Response) => {
  try {
    if (!allowUpload(req.ip ?? 'unknown')) { res.status(429).json({ error: 'rate_limited', message: 'Too many uploads. Wait a minute and try again.' }); return }
    const ref = typeof req.query.bot === 'string' && /^\d{1,18}$/.test(req.query.bot) ? req.query.bot : null
    const bot = ref ? await botRepository.findByNumber(ref) : null
    if (bot?.client_id !== (res.locals.user as ClientUser).clientId) { res.status(403).json({ error: 'not_your_bot', message: 'Open the widget builder for one of your bots first.' }); return }
    const r = await handleUpload(ref, req.body, mediaRepository)
    res.status(r.status).json(r.body)
  } catch (err) {
    logger.error({ err }, 'Media upload failed')
    res.status(500).json({ error: 'internal_server_error' })
  }
})

mediaRouter.get('/api/webchat-media/:file', async (req: Request, res: Response) => {
  try {
    const r = await handleGet(String(req.params.file), req.header('range'), mediaRepository, req.query.download)
    res.status(r.status).set(r.headers).end(r.body)
  } catch (err) {
    logger.error({ err }, 'Media fetch failed')
    res.status(500).end()
  }
})
