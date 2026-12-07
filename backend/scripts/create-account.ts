// Create a dashboard account, or reset its password. From backend/:
//   ACCOUNT_PASSWORD=... npm run account -- owner@shop.com "Owner Name" --company "Shop"     (new client)
//   ACCOUNT_PASSWORD=... npm run account -- owner@shop.com "Owner Name" --client <uuid>      (existing client)
// The bots made before accounts existed belong to client 00000000-0000-0000-0000-000000000001.
// The password comes from the environment so it stays out of the process list.
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { hashPassword } from '../src/billing/admin.js'
import { pool, withTransaction } from '../src/db/pool.js'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { client: { type: 'string' }, company: { type: 'string' } } })
const [email, name] = [positionals[0]?.trim().toLowerCase(), positionals[1]?.trim()]
const password = process.env.ACCOUNT_PASSWORD ?? ''
if (!email?.includes('@') || !name || password.length < 8 || password.length > 200) {
  console.error('Usage: ACCOUNT_PASSWORD=<8+ characters> npm run account -- <email> <name> [--company <name> | --client <uuid>]')
  process.exit(1)
}

const hash = await hashPassword(password)
const message = await withTransaction(async (db) => {
  // An existing account keeps its client: only the name and password change.
  const updated = await db.query('UPDATE client_users SET name = $2, password_hash = $3 WHERE email = $1 RETURNING client_id', [email, name, hash])
  if (updated.rows[0]) return `Password reset for ${email} (client ${updated.rows[0].client_id})`
  const clientId = values.client ?? randomUUID()
  await db.query('INSERT INTO clients (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING', [clientId, values.company ?? name])
  await db.query('INSERT INTO client_users (email, client_id, name, password_hash) VALUES ($1, $2, $3, $4)', [email, clientId, name, hash])
  return `Account ${email} created for client ${clientId}`
})
console.log(message)
await pool.end()
