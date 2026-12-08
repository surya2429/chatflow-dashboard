// runtime.ts — which Meta account the catalog section talks to, decided per request. It reuses the Facebook connection
// of the Click-to-WhatsApp section (same popup, same stored token), so a customer connects once:
//   1. the account connected through Facebook's popup  → live
//   2. else a catalog fixed in the server settings (META_CATALOG_ID + the WhatsApp token) → live
//   3. else an editable sample catalog                                                       → sample
import { decryptKey } from '../ai/aiAssistant.js'
import { FIRST_WORKSPACE } from '../auth/clientAuth.js'
import type { ConnectionStore, MetaApp } from '../ctwa/connect.js'
import { createMetaCatalog } from './meta.js'
import { createSampleCatalog } from './sample.js'
import { handleCatalogRequest, type CatalogRequest } from './service.js'
import { CatalogError, type CatalogBackend } from './types.js'

export interface CatalogRuntimeConfig {
  env: { version: string; token?: string; wabaId?: string; catalogId?: string }
  app: MetaApp | null
  secret: string | undefined
  connections: ConnectionStore
  fetchImpl?: typeof fetch
}

export function createCatalogRuntime(cfg: CatalogRuntimeConfig) {
  const samples = new Map<string, CatalogBackend>()        // one per workspace; sample edits stay until the server restarts
  const sample = (ws: string) => samples.get(ws) ?? samples.set(ws, createSampleCatalog()).get(ws)!

  async function backend(ws: string): Promise<CatalogBackend> {
    const stored = await cfg.connections.load(ws)
    const env: CatalogRuntimeConfig['env'] = ws === FIRST_WORKSPACE ? cfg.env : { version: cfg.env.version }   // server-settings catalog: first client only
    const common = { version: cfg.env.version, fetchImpl: cfg.fetchImpl, app: cfg.app ? { appId: cfg.app.appId, appSecret: cfg.app.appSecret } : null }
    if (stored && cfg.secret) return createMetaCatalog({ ...common, token: decryptKey(stored.tokenEnc, cfg.secret), businessId: stored.businessId, wabaId: stored.selected.wabaId ?? env.wabaId })
    if (env.catalogId && env.token) return createMetaCatalog({ ...common, token: env.token, wabaId: env.wabaId, fixedCatalogId: env.catalogId })
    return sample(ws)
  }

  return {
    async handle(r: CatalogRequest & { workspace: string }): Promise<{ status: number; body: unknown }> {
      try { return await handleCatalogRequest(r, await backend(r.workspace)) }
      catch (err) {
        if (err instanceof CatalogError) return { status: err.status, body: { error: err.code, message: err.message } }
        throw err
      }
    },
  }
}
