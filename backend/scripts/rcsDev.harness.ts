// Run: npx tsx scripts/rcsDev.harness.ts  (from backend/) — the real RCS API with an in-memory database and a pretend Google, for trying
// the dashboard in a browser. Nothing is stored or sent anywhere. Not for production.
//   API:        http://127.0.0.1:8787/api   (sign in as a@x.com / right-password)
//   Pretend Google, from a shell:  curl "http://127.0.0.1:8788/sim/message?phone=%2B919800000101&text=Hello"
//   Other:      /sim/tap?phone=&text=   /sim/receipt?type=DELIVERED|READ&messageId=   /sim/typing?phone=   /sim/clock?iso=   /sim/google?unreachable=%2B91...   /sim/state
import { createServer } from 'node:http'
import { boot } from './support/rcsHarness.js'

const h = await boot(8787)
const token = await h.signIn('a@x.com')
const agent = await h.connectAgent(token)
await h.deliver(agent.hook, agent.clientToken, { eventId: 'launch', newLaunchState: 'LAUNCHED', oldLaunchState: 'PENDING' }, 'agent_callback')

// Stand-in for the queue and worker: run a campaign when its time comes, slowly enough to watch the progress.
h.deps.enqueue = async (workspace, campaignId, delayMs) => { setTimeout(() => h.service.runCampaign(workspace, campaignId).catch(console.error), Math.min(delayMs, 2 ** 31 - 1)) }
h.deps.pace = () => new Promise((r) => setTimeout(r, 400))

let pinned = false
setInterval(() => { if (!pinned) h.clock.now = new Date() }, 1000)
h.clock.now = new Date()
let n = 0
const id = () => `sim-${Date.now()}-${n++}`

createServer(async (req, res) => {
  const u = new URL(req.url ?? '/', 'http://x'), q = (k: string) => u.searchParams.get(k) ?? ''
  res.setHeader('Access-Control-Allow-Origin', '*')
  const send = (code: number, body: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }
  const hear = (payload: object) => h.deliver(agent.hook, agent.clientToken, { sendTime: h.clock.now.toISOString(), ...payload })
  try {
    switch (u.pathname) {
      case '/sim/message': return send(200, (await hear({ senderPhoneNumber: q('phone'), messageId: id(), text: q('text') })).status)
      case '/sim/tap': return send(200, (await hear({ senderPhoneNumber: q('phone'), messageId: id(), suggestionResponse: { text: q('text'), postbackData: Buffer.from(q('text')).toString('base64') } })).status)
      case '/sim/receipt': return send(200, (await hear({ senderPhoneNumber: q('phone'), eventType: q('type'), messageId: q('messageId'), eventId: id() })).status)
      case '/sim/typing': return send(200, (await hear({ senderPhoneNumber: q('phone'), eventType: 'IS_TYPING', eventId: id() })).status)
      case '/sim/clock': pinned = !!q('iso'); if (q('iso')) h.clock.now = new Date(q('iso')); return send(200, { now: h.clock.now })
      case '/sim/google': if (q('unreachable')) h.google.unreachable.add(q('unreachable')); if (q('reachable')) h.google.unreachable.delete(q('reachable')); if (q('forbid')) h.google.forbidden.add(q('forbid')); return send(200, { unreachable: [...h.google.unreachable], forbidden: [...h.google.forbidden] })
      case '/sim/run': return send(200, await Promise.all(h.jobs.splice(0).map((j) => h.service.runCampaign(j.workspace, j.campaignId))).then((r) => r.length))
      case '/sim/state': return send(200, { toGoogle: h.toGoogle.slice(-40), jobs: h.jobs })
      default: return send(404, {})
    }
  } catch (e) { send(500, { error: String(e) }) }
}).listen(8788)

console.log(`RCS dev harness ready.\n  API http://127.0.0.1:8787/api  (a@x.com / right-password)\n  token ${token}\n  pretend Google http://127.0.0.1:8788/sim/...`)
