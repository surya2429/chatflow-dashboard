import pino from 'pino'
import { env } from './env.js'

export const logger = pino({
  level: env.LOG_LEVEL,
  // pino-http logs request headers; a session token must not end up in the logs.
  redact: ['req.headers.authorization'],
  transport: env.NODE_ENV === 'development'
    ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss.l' } }
    : undefined,
  base: { service: 'chatflow-wa-backend' },
})

export function childLogger(bindings: Record<string, unknown>) {
  return logger.child(bindings)
}
