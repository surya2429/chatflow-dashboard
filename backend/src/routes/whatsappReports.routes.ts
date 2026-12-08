import { Router } from 'express'
import { env } from '../config/env.js'
import { logger } from '../config/logger.js'
import { metaReportResponse } from '../whatsapp/metaReports.js'
import { FIRST_WORKSPACE } from '../auth/clientAuth.js'
import { clientWorkspace, requireClient } from './auth.routes.js'

export const whatsappReportsRouter = Router()

/** GET /api/whatsapp/meta-reports?start=<unix>&end=<unix> — Meta's Insights figures for the WhatsApp Business Account.
 *  Signed-in only; the account in the server settings is the first client's, other accounts get { configured: false }. */
whatsappReportsRouter.get('/whatsapp/meta-reports', requireClient, async (req, res) => {
  try {
    const own = clientWorkspace(res) === FIRST_WORKSPACE
    const { status, body } = await metaReportResponse(req.query, {
      wabaId: own ? env.WA_BUSINESS_ACCOUNT_ID : undefined,
      accessToken: own ? env.WA_ACCESS_TOKEN : undefined,
      version: env.WA_GRAPH_API_VERSION,
    })
    res.status(status).json(body)
  } catch (err) {
    logger.error({ err }, 'Meta report failed')
    res.status(500).json({ error: 'internal_server_error' })
  }
})
