import { query } from '../pool.js'
import type { Draft } from '../../rcs/message.js'

export interface RcsAgentRow {
  workspace_id: string; agent_id: string; region: 'asia' | 'europe' | 'us'; client_email: string
  key_enc: string; client_token_enc: string; hook_id: string; launch_state: string
  webhook_verified_at: Date | null; connected_at: Date
}
export interface ContactRow {
  phone: string; name: string; tags: string[]; reach: 'rcs' | 'sms_only' | 'unknown'; reach_checked_at: Date | null
  status: 'open' | 'resolved'; unread: number; last_preview: string; last_message_at: Date | null; last_inbound_at: Date | null; created_at: Date
  opted_out: boolean; promo_28d: number
}
export type MessageStatus = 'sending' | 'sent' | 'delivered' | 'read' | 'failed' | 'expired'
export interface MessageRow {
  id: string; phone: string; direction: 'in' | 'out'; message_id: string; kind: string; body: any; via: string | null; traffic: string | null
  source: string | null; campaign_id: string | null; status: MessageStatus; error: string | null; created_at: Date; delivered_at: Date | null; read_at: Date | null
}
export type NewMessage = Pick<MessageRow, 'phone' | 'direction' | 'message_id' | 'kind' | 'body'> & Partial<Pick<MessageRow, 'via' | 'traffic' | 'source' | 'campaign_id' | 'status' | 'error'>> & { created_at?: Date }
export type CampaignStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'failed' | 'cancelled'
export interface CampaignRow {
  id: string; name: string; draft: Draft; tag: string | null; traffic: string; sms_fallback: boolean; status: CampaignStatus
  scheduled_at: Date | null; started_at: Date | null; finished_at: Date | null; error: string | null; created_at: Date
}
export interface CampaignStats { planned: number; sent: number; skipped: number; failed: number; delivered: number; read: number; replies: number; taps: number; stopped: number }
export interface RecipientRow { campaign_id: string; phone: string; status: 'pending' | 'sent' | 'skipped' | 'failed'; reason: string | null; message_id: string | null }
export interface RuleRow { id: string; name: string; trigger: 'keyword' | 'button' | 'first' | 'any'; words: string[]; draft: Draft; active: boolean; hits: number }
export interface DayRow { day: string; sent: number; delivered: number; read: number; replies: number }

const one = <T>(rows: T[]) => rows[0] ?? null
const CONTACT = `c.phone, c.name, c.tags, c.reach, c.reach_checked_at, c.status, c.unread, c.last_preview, c.last_message_at, c.last_inbound_at, c.created_at,
  EXISTS (SELECT 1 FROM rcs_optouts o WHERE o.workspace_id = c.workspace_id AND o.phone = c.phone) AS opted_out,
  (SELECT count(*)::int FROM rcs_messages m WHERE m.workspace_id = c.workspace_id AND m.phone = c.phone AND m.direction = 'out'
     AND m.traffic = 'PROMOTION' AND m.status IN ('sent','delivered','read') AND m.created_at > now() - interval '28 days') AS promo_28d`

export const rcsRepository = {
  /* ── the connected Google agent ── */
  async getAgent(workspace: string): Promise<RcsAgentRow | null> {
    return one(await query<RcsAgentRow>(`SELECT * FROM rcs_agents WHERE workspace_id = $1`, [workspace]))
  },
  async getAgentByHook(hookId: string): Promise<RcsAgentRow | null> {
    return one(await query<RcsAgentRow>(`SELECT * FROM rcs_agents WHERE hook_id = $1`, [hookId]))
  },
  /** Connecting again replaces the agent and starts the webhook handshake over. */
  async saveAgent(a: Pick<RcsAgentRow, 'workspace_id' | 'agent_id' | 'region' | 'client_email' | 'key_enc' | 'client_token_enc' | 'hook_id'>): Promise<RcsAgentRow> {
    const rows = await query<RcsAgentRow>(
      `INSERT INTO rcs_agents (workspace_id, agent_id, region, client_email, key_enc, client_token_enc, hook_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (workspace_id) DO UPDATE SET agent_id = $2, region = $3, client_email = $4, key_enc = $5, client_token_enc = $6, hook_id = $7,
         launch_state = 'UNKNOWN', webhook_verified_at = NULL, connected_at = now(), updated_at = now()
       RETURNING *`,
      [a.workspace_id, a.agent_id, a.region, a.client_email, a.key_enc, a.client_token_enc, a.hook_id])
    return rows[0]!
  },
  async markVerified(workspace: string): Promise<void> {
    await query(`UPDATE rcs_agents SET webhook_verified_at = now(), updated_at = now() WHERE workspace_id = $1`, [workspace])
  },
  async setLaunchState(workspace: string, state: string): Promise<void> {
    await query(`UPDATE rcs_agents SET launch_state = $2, updated_at = now() WHERE workspace_id = $1`, [workspace, state.slice(0, 20)])
  },
  async removeAgent(workspace: string): Promise<void> {
    await query(`DELETE FROM rcs_agents WHERE workspace_id = $1`, [workspace])
  },

  /* ── what Google posted, once ── */
  /** False when Google already sent this event (it delivers each one at least once). */
  async recordEvent(workspace: string, eventId: string, kind: string, phone: string, payload: unknown): Promise<boolean> {
    const rows = await query(
      `INSERT INTO rcs_events (workspace_id, event_id, kind, phone, payload) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT DO NOTHING RETURNING 1`, [workspace, eventId.slice(0, 200), kind, phone || null, JSON.stringify(payload)])
    return rows.length > 0
  },

  /* ── who said STOP ── */
  async setOptOut(workspace: string, phone: string, stopped: boolean): Promise<void> {
    if (stopped) await query(`INSERT INTO rcs_optouts (workspace_id, phone) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [workspace, phone])
    else await query(`DELETE FROM rcs_optouts WHERE workspace_id = $1 AND phone = $2`, [workspace, phone])
  },
  async isOptedOut(workspace: string, phone: string): Promise<boolean> {
    return (await query(`SELECT 1 FROM rcs_optouts WHERE workspace_id = $1 AND phone = $2`, [workspace, phone])).length > 0
  },

  /* ── settings ── */
  async getSettings(workspace: string): Promise<unknown> {
    return one(await query<{ settings: unknown }>(`SELECT settings FROM rcs_settings WHERE workspace_id = $1`, [workspace]))?.settings ?? null
  },
  async saveSettings(workspace: string, settings: unknown): Promise<void> {
    await query(`INSERT INTO rcs_settings (workspace_id, settings) VALUES ($1,$2) ON CONFLICT (workspace_id) DO UPDATE SET settings = $2, updated_at = now()`, [workspace, JSON.stringify(settings)])
  },

  /* ── contacts, which are also the conversations ── */
  async listContacts(workspace: string): Promise<ContactRow[]> {
    return query<ContactRow>(`SELECT ${CONTACT} FROM rcs_contacts c WHERE c.workspace_id = $1 ORDER BY c.created_at DESC LIMIT 5000`, [workspace])   // shortcut: no paging, fine to ~5,000 contacts
  },
  async getContact(workspace: string, phone: string): Promise<ContactRow | null> {
    return one(await query<ContactRow>(`SELECT ${CONTACT} FROM rcs_contacts c WHERE c.workspace_id = $1 AND c.phone = $2`, [workspace, phone]))
  },
  /** Adds the contact if new. Returns false when the number was already there. */
  async addContact(workspace: string, phone: string, name: string, tags: string[]): Promise<boolean> {
    return (await query(`INSERT INTO rcs_contacts (workspace_id, phone, name, tags) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING 1`, [workspace, phone, name, tags])).length > 0
  },
  async updateContact(workspace: string, phone: string, patch: { name?: string; tags?: string[] }): Promise<boolean> {
    return (await query(`UPDATE rcs_contacts SET name = COALESCE($3, name), tags = COALESCE($4, tags) WHERE workspace_id = $1 AND phone = $2 RETURNING 1`, [workspace, phone, patch.name ?? null, patch.tags ?? null])).length > 0
  },
  async deleteContact(workspace: string, phone: string): Promise<void> {
    await query(`DELETE FROM rcs_contacts WHERE workspace_id = $1 AND phone = $2`, [workspace, phone])
  },
  async setReach(workspace: string, phone: string, reach: 'rcs' | 'sms_only'): Promise<void> {
    await query(`UPDATE rcs_contacts SET reach = $3, reach_checked_at = now() WHERE workspace_id = $1 AND phone = $2`, [workspace, phone, reach])
  },
  /** A customer wrote: the contact exists from now on, the chat is open and unread. `first` is true when they had never written before. */
  async touchInbound(workspace: string, phone: string, preview: string, at: Date): Promise<{ first: boolean }> {
    const prev = one(await query<{ last_inbound_at: Date | null }>(`SELECT last_inbound_at FROM rcs_contacts WHERE workspace_id = $1 AND phone = $2`, [workspace, phone]))
    await query(
      `INSERT INTO rcs_contacts (workspace_id, phone, status, unread, last_preview, last_message_at, last_inbound_at, reach, reach_checked_at)
       VALUES ($1,$2,'open',1,$3,$4,$4,'rcs',now())
       ON CONFLICT (workspace_id, phone) DO UPDATE SET status = 'open', unread = rcs_contacts.unread + 1, last_preview = $3, last_message_at = $4, last_inbound_at = $4, reach = 'rcs', reach_checked_at = now()`,
      [workspace, phone, preview.slice(0, 200), at])
    return { first: !prev || prev.last_inbound_at === null }
  },
  async touchOutbound(workspace: string, phone: string, preview: string, at: Date): Promise<void> {
    await query(
      `INSERT INTO rcs_contacts (workspace_id, phone, last_preview, last_message_at) VALUES ($1,$2,$3,$4)
       ON CONFLICT (workspace_id, phone) DO UPDATE SET last_preview = $3, last_message_at = $4`, [workspace, phone, preview.slice(0, 200), at])
  },
  /** Opens the chat for reading: no unread left. Returns the customer's latest message id, for the read receipt. */
  async markRead(workspace: string, phone: string): Promise<string | null> {
    await query(`UPDATE rcs_contacts SET unread = 0 WHERE workspace_id = $1 AND phone = $2`, [workspace, phone])
    return one(await query<{ message_id: string }>(`SELECT message_id FROM rcs_messages WHERE workspace_id = $1 AND phone = $2 AND direction = 'in' ORDER BY created_at DESC, id DESC LIMIT 1`, [workspace, phone]))?.message_id ?? null
  },
  async setChatStatus(workspace: string, phone: string, status: 'open' | 'resolved'): Promise<boolean> {
    return (await query(`UPDATE rcs_contacts SET status = $3 WHERE workspace_id = $1 AND phone = $2 RETURNING 1`, [workspace, phone, status])).length > 0
  },
  async listChats(workspace: string): Promise<ContactRow[]> {
    return query<ContactRow>(`SELECT ${CONTACT} FROM rcs_contacts c WHERE c.workspace_id = $1 AND c.last_message_at IS NOT NULL ORDER BY c.last_message_at DESC LIMIT 500`, [workspace])
  },

  /* ── messages ── */
  /** False when this message id is already stored (a retried send or a duplicate delivery). */
  async addMessage(workspace: string, m: NewMessage): Promise<MessageRow | null> {
    const rows = await query<MessageRow>(
      `INSERT INTO rcs_messages (workspace_id, phone, direction, message_id, kind, body, via, traffic, source, campaign_id, status, error, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,COALESCE($13, now()))
       ON CONFLICT (workspace_id, direction, message_id) DO NOTHING RETURNING *`,
      [workspace, m.phone, m.direction, m.message_id, m.kind, JSON.stringify(m.body), m.via ?? null, m.traffic ?? null, m.source ?? null, m.campaign_id ?? null, m.status ?? 'sent', m.error ?? null, m.created_at ?? null])
    return one(rows)
  },
  async listMessages(workspace: string, phone: string, limit = 200): Promise<MessageRow[]> {
    return query<MessageRow>(`SELECT * FROM (SELECT * FROM rcs_messages WHERE workspace_id = $1 AND phone = $2 ORDER BY created_at DESC, id DESC LIMIT $3) t ORDER BY created_at, id`, [workspace, phone, limit])
  },
  /** Moves a message forward only: sent, then delivered, then read; failed and expired from any earlier state. Returns the row when it changed. */
  async setMessageStatus(workspace: string, messageId: string, status: MessageStatus, error?: string): Promise<MessageRow | null> {
    const rows = await query<MessageRow>(
      `UPDATE rcs_messages SET status = $3::text, error = COALESCE($4, error),
         delivered_at = CASE WHEN $3::text IN ('delivered','read') THEN COALESCE(delivered_at, now()) ELSE delivered_at END,
         read_at = CASE WHEN $3::text = 'read' THEN COALESCE(read_at, now()) ELSE read_at END
       WHERE workspace_id = $1 AND direction = 'out' AND message_id = $2 AND (
         array_position(ARRAY['sending','sent','delivered','read'], status::text) < array_position(ARRAY['sending','sent','delivered','read'], $3::text)
         OR ($3::text IN ('failed','expired') AND status IN ('sending','sent')))
       RETURNING *`, [workspace, messageId, status, error ?? null])
    return one(rows)
  },

  /* ── campaigns ── */
  async createCampaign(workspace: string, c: Pick<CampaignRow, 'name' | 'draft' | 'tag' | 'traffic' | 'sms_fallback'>): Promise<CampaignRow> {
    return (await query<CampaignRow>(`INSERT INTO rcs_campaigns (workspace_id, name, draft, tag, traffic, sms_fallback) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [workspace, c.name, JSON.stringify(c.draft), c.tag, c.traffic, c.sms_fallback]))[0]!
  },
  async getCampaign(workspace: string, id: string): Promise<CampaignRow | null> {
    return one(await query<CampaignRow>(`SELECT * FROM rcs_campaigns WHERE workspace_id = $1 AND id = $2`, [workspace, id]))
  },
  async listCampaigns(workspace: string): Promise<(CampaignRow & { stats: CampaignStats })[]> {
    const rows = await query<CampaignRow & CampaignStats>(
      `SELECT c.*,
         (SELECT count(*)::int FROM rcs_campaign_recipients r WHERE r.campaign_id = c.id) AS planned,
         (SELECT count(*)::int FROM rcs_campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'sent') AS sent,
         (SELECT count(*)::int FROM rcs_campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'skipped') AS skipped,
         (SELECT count(*)::int FROM rcs_campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'failed') AS failed,
         (SELECT count(*)::int FROM rcs_messages m WHERE m.campaign_id = c.id AND m.delivered_at IS NOT NULL) AS delivered,
         (SELECT count(*)::int FROM rcs_messages m WHERE m.campaign_id = c.id AND m.read_at IS NOT NULL) AS read,
         (SELECT count(*)::int FROM rcs_messages i WHERE i.workspace_id = c.workspace_id AND i.direction = 'in' AND c.started_at IS NOT NULL AND i.created_at >= c.started_at
            AND i.phone IN (SELECT phone FROM rcs_campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'sent')) AS replies,
         (SELECT count(*)::int FROM rcs_messages i WHERE i.workspace_id = c.workspace_id AND i.direction = 'in' AND i.kind = 'tap' AND c.started_at IS NOT NULL AND i.created_at >= c.started_at
            AND i.phone IN (SELECT phone FROM rcs_campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'sent')) AS taps,
         (SELECT count(*)::int FROM rcs_optouts o WHERE o.workspace_id = c.workspace_id AND c.started_at IS NOT NULL AND o.stopped_at >= c.started_at
            AND o.phone IN (SELECT phone FROM rcs_campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'sent')) AS stopped
       FROM rcs_campaigns c WHERE c.workspace_id = $1 ORDER BY c.created_at DESC LIMIT 200`, [workspace])
    return rows.map(({ planned, sent, skipped, failed, delivered, read, replies, taps, stopped, ...c }) => ({ ...c, stats: { planned, sent, skipped, failed, delivered, read, replies, taps, stopped } }))
  },
  async updateCampaign(workspace: string, id: string, patch: Partial<Pick<CampaignRow, 'status' | 'scheduled_at' | 'started_at' | 'finished_at' | 'error'>>): Promise<void> {
    await query(`UPDATE rcs_campaigns SET status = COALESCE($3, status), scheduled_at = COALESCE($4, scheduled_at), started_at = COALESCE($5, started_at), finished_at = COALESCE($6, finished_at), error = $7
                 WHERE workspace_id = $1 AND id = $2`, [workspace, id, patch.status ?? null, patch.scheduled_at ?? null, patch.started_at ?? null, patch.finished_at ?? null, patch.error ?? null])
  },
  /** Takes the campaign for sending, once: scheduled becomes sending. A campaign already sending (the worker restarted) is taken again and resumes. */
  async claimCampaign(workspace: string, id: string): Promise<CampaignRow | null> {
    return one(await query<CampaignRow>(
      `UPDATE rcs_campaigns SET status = 'sending', started_at = COALESCE(started_at, now())
       WHERE workspace_id = $1 AND id = $2 AND (status = 'sending' OR (status = 'scheduled' AND scheduled_at <= now() + interval '1 minute')) RETURNING *`, [workspace, id]))
  },
  async deleteCampaign(workspace: string, id: string): Promise<boolean> {
    return (await query(`DELETE FROM rcs_campaigns WHERE workspace_id = $1 AND id = $2 AND status <> 'sending' RETURNING 1`, [workspace, id])).length > 0
  },
  async addRecipients(campaignId: string, rows: { phone: string; status: 'pending' | 'skipped'; reason?: string }[]): Promise<void> {
    if (!rows.length) return
    await query(`INSERT INTO rcs_campaign_recipients (campaign_id, phone, status, reason) SELECT $1, p, s, r FROM unnest($2::text[], $3::text[], $4::text[]) AS t(p, s, r) ON CONFLICT DO NOTHING`,
      [campaignId, rows.map((r) => r.phone), rows.map((r) => r.status), rows.map((r) => r.reason ?? null)])
  },
  async pendingRecipients(campaignId: string, limit: number): Promise<RecipientRow[]> {
    return query<RecipientRow>(`SELECT * FROM rcs_campaign_recipients WHERE campaign_id = $1 AND status = 'pending' ORDER BY phone LIMIT $2`, [campaignId, limit])
  },
  async setRecipient(campaignId: string, phone: string, status: 'sent' | 'skipped' | 'failed', reason?: string, messageId?: string): Promise<void> {
    await query(`UPDATE rcs_campaign_recipients SET status = $3, reason = $4, message_id = $5 WHERE campaign_id = $1 AND phone = $2`, [campaignId, phone, status, reason ?? null, messageId ?? null])
  },

  /* ── automation rules ── */
  async listRules(workspace: string): Promise<RuleRow[]> {
    return query<RuleRow>(`SELECT id, name, trigger, words, draft, active, hits FROM rcs_rules WHERE workspace_id = $1 ORDER BY position`, [workspace])
  },
  async addRule(workspace: string, r: Pick<RuleRow, 'name' | 'trigger' | 'words' | 'draft'>): Promise<RuleRow> {
    return (await query<RuleRow>(`INSERT INTO rcs_rules (workspace_id, name, trigger, words, draft) VALUES ($1,$2,$3,$4,$5) RETURNING id, name, trigger, words, draft, active, hits`,
      [workspace, r.name, r.trigger, r.words, JSON.stringify(r.draft)]))[0]!
  },
  async updateRule(workspace: string, id: string, r: Partial<Pick<RuleRow, 'name' | 'trigger' | 'words' | 'draft' | 'active'>>): Promise<RuleRow | null> {
    return one(await query<RuleRow>(
      `UPDATE rcs_rules SET name = COALESCE($3, name), trigger = COALESCE($4, trigger), words = COALESCE($5, words), draft = COALESCE($6, draft), active = COALESCE($7, active)
       WHERE workspace_id = $1 AND id = $2 RETURNING id, name, trigger, words, draft, active, hits`,
      [workspace, id, r.name ?? null, r.trigger ?? null, r.words ?? null, r.draft ? JSON.stringify(r.draft) : null, r.active ?? null]))
  },
  async deleteRule(workspace: string, id: string): Promise<boolean> {
    return (await query(`DELETE FROM rcs_rules WHERE workspace_id = $1 AND id = $2 RETURNING 1`, [workspace, id])).length > 0
  },
  async bumpRule(workspace: string, id: string): Promise<void> {
    await query(`UPDATE rcs_rules SET hits = hits + 1 WHERE workspace_id = $1 AND id = $2`, [workspace, id])
  },

  /* ── analytics ── */
  /** Messages per day (India time) since the given date, and totals that do not depend on the day. */
  async analytics(workspace: string, since: Date): Promise<{ days: DayRow[]; taps: number; optOuts: number; failed: number }> {
    const days = await query<DayRow>(
      `SELECT to_char((created_at AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
         count(*) FILTER (WHERE direction = 'out' AND status IN ('sent','delivered','read','expired'))::int AS sent,
         count(*) FILTER (WHERE direction = 'out' AND delivered_at IS NOT NULL)::int AS delivered,
         count(*) FILTER (WHERE direction = 'out' AND read_at IS NOT NULL)::int AS read,
         count(*) FILTER (WHERE direction = 'in')::int AS replies
       FROM rcs_messages WHERE workspace_id = $1 AND created_at >= $2 GROUP BY 1 ORDER BY 1`, [workspace, since])
    const t = (await query<{ taps: number; failed: number; opt_outs: number }>(
      `SELECT (SELECT count(*)::int FROM rcs_messages WHERE workspace_id = $1 AND created_at >= $2 AND direction = 'in' AND kind = 'tap') AS taps,
              (SELECT count(*)::int FROM rcs_messages WHERE workspace_id = $1 AND created_at >= $2 AND direction = 'out' AND status = 'failed') AS failed,
              (SELECT count(*)::int FROM rcs_optouts WHERE workspace_id = $1 AND stopped_at >= $2) AS opt_outs`, [workspace, since]))[0]!
    return { days, taps: t.taps, optOuts: t.opt_outs, failed: t.failed }
  },
}

export type RcsRepo = typeof rcsRepository
