import type { ClientUser } from '../../auth/clientAuth.js'
import { query } from '../pool.js'

export const clientUserRepository = {
  /** `email` must already be lower case (see signIn). An archived client's users cannot sign in. */
  async findByEmail(email: string): Promise<ClientUser | null> {
    const rows = await query<ClientUser>(
      `SELECT u.email, u.name, u.client_id AS "clientId", c.name AS company, u.password_hash AS "passwordHash"
       FROM client_users u JOIN clients c ON c.id = u.client_id
       WHERE u.email = $1 AND c.archived_at IS NULL`,
      [email],
    )
    return rows[0] ?? null
  },
}
