import { Router, type NextFunction, type Request, type Response } from 'express'
import { SIGN_IN_REQUIRED, signIn, userFromHeader, workspaceOf, type ClientUser } from '../auth/clientAuth.js'
import { env } from '../config/env.js'
import { logger } from '../config/logger.js'
import { clientUserRepository } from '../db/repositories/clientUserRepository.js'

export const authRouter = Router()

const find = (email: string) => clientUserRepository.findByEmail(email)

authRouter.post('/auth/login', async (req, res) => {
  try {
    const r = await signIn(find, env.DASHBOARD_SESSION_SECRET, req.body)
    res.status(r.status).json(r.body)
  } catch (err) {
    logger.error({ err }, 'Sign-in failed')
    res.status(500).json({ error: 'sign_in_failed' })
  }
})

/** Where the signed-in account's records are kept. Only valid after requireClient. */
export const clientWorkspace = (res: Response) => workspaceOf((res.locals.user as ClientUser).clientId)

/** Lets the request through only with a valid session; the account is then in res.locals.user. */
export async function requireClient(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await userFromHeader(find, env.DASHBOARD_SESSION_SECRET, req.headers.authorization)
    if (!user) {
      res.status(401).json(SIGN_IN_REQUIRED)
      return
    }
    res.locals.user = user satisfies ClientUser
    next()
  } catch (err) {
    logger.error({ err }, 'Failed to check the session')
    res.status(500).json({ error: 'auth_failed' })
  }
}
