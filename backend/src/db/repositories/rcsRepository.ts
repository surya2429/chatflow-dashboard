import { query } from '../pool.js'

export interface RcsAgentRow {
  workspace_id: string; agent_id: string; region: 'asia' | 'europe' | 'us'; client_email: string
  key_enc: string; client_token_enc: string; hook_id: string; launch_state: string
  webhook_verified_at: Date | null; connected_at: Date
}

export const rcsRepository = {
  async getAgent(workspace: string): Promise<RcsAgentRow | null> {
    return (await query<RcsAgentRow>(`SELECT * FROM rcs_agents WHERE workspace_id = $1`, [workspace]))[0] ?? null
  },
  async getAgentByHook(hookId: string): Promise<RcsAgentRow | null> {
    return (await query<RcsAgentRow>(`SELECT * FROM rcs_agents WHERE hook_id = $1`, [hookId]))[0] ?? null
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
  /** False when Google already sent this event (it delivers each one at least once). */
  async recordEvent(workspace: string, eventId: string, kind: string, phone: string, payload: unknown): Promise<boolean> {
    const rows = await query(
      `INSERT INTO rcs_events (workspace_id, event_id, kind, phone, payload) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT DO NOTHING RETURNING 1`, [workspace, eventId.slice(0, 200), kind, phone || null, JSON.stringify(payload)])
    return rows.length > 0
  },
  async setOptOut(workspace: string, phone: string, stopped: boolean): Promise<void> {
    if (stopped) await query(`INSERT INTO rcs_optouts (workspace_id, phone) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [workspace, phone])
    else await query(`DELETE FROM rcs_optouts WHERE workspace_id = $1 AND phone = $2`, [workspace, phone])
  },
  async isOptedOut(workspace: string, phone: string): Promise<boolean> {
    return (await query(`SELECT 1 FROM rcs_optouts WHERE workspace_id = $1 AND phone = $2`, [workspace, phone])).length > 0
  },
}
