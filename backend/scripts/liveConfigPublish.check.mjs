// Run: node scripts/liveConfigPublish.check.mjs  (from backend/) — a builder page never saves over a config it has not loaded.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

// Just enough of React to run the two hooks without a DOM.
const react = `
let slots = [], i = 0, component, queued = false, effects = []
const changed = (a, b) => !a || a.some((x, n) => !Object.is(x, b[n]))
function render() {
  queued = false; i = 0; effects = []
  component()
  effects.forEach(run => run())
}
const schedule = () => { if (!queued) { queued = true; queueMicrotask(render) } }
export const mount = c => { slots.forEach(s => s?.cleanup?.()); slots = []; component = c; render() }
export function useRef(v) { return slots[i++] ??= { current: v } }
export function useState(v) {
  const s = slots[i++] ??= { value: v }
  return [s.value, next => { const x = typeof next === 'function' ? next(s.value) : next; if (!Object.is(x, s.value)) { s.value = x; schedule() } }]
}
export function useEffect(fn, deps) {
  const s = slots[i++] ??= {}
  if (changed(s.deps, deps)) effects.push(() => { s.cleanup?.(); s.deps = deps; s.cleanup = fn() })
}`

const { outputFiles } = await build({
  stdin: {
    contents: `export * from './liveConfig.js'; export { mount, useState } from 'react'`,
    resolveDir: fileURLToPath(new URL('../../src/lib/', import.meta.url)),
  },
  bundle: true, write: false, format: 'esm',
  define: { 'import.meta.env.VITE_API_BASE_URL': '"/api"' },
  plugins: [{ name: 'fake-react', setup(b) {
    b.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'fake' }))
    b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ contents: react }))
  } }],
})
const { mount, useState, useLoadSection, usePublishSection } =
  await import(`data:text/javascript,${encodeURIComponent(outputFiles[0].text)}`)

let writes, answerGet
globalThis.window = new EventTarget()
globalThis.fetch = (url, opts = {}) => {
  if (opts.method === 'PATCH') { writes.push(JSON.parse(opts.body).flows); return Promise.resolve({ ok: true, json: async () => ({}) }) }
  return new Promise((resolve, reject) => { answerGet = { resolve, reject } })
}
const reply = config => answerGet.resolve({ ok: true, status: 200, json: async () => ({ config }) })
const pastDebounce = () => new Promise(r => setTimeout(r, 600))

const SEED = [{ id: 'seed' }]
const SAVED = [{ id: 'saved' }]
let edit, shown
function open(botId) {
  writes = []
  mount(() => {
    const [flows, setFlows] = useState(SEED)
    edit = setFlows; shown = flows
    const loaded = useLoadSection(botId, 'flows', setFlows)
    usePublishSection(botId, 'flows', flows, loaded)
  })
}

// slow load: nothing is written while it is pending, even after an edit
open('1')
await pastDebounce()
assert.deepEqual(writes, [], 'delayed load must not publish the seeded value')
edit([{ id: 'early' }])
await pastDebounce()
assert.deepEqual(writes, [], 'an edit made before the load returns is not published')
reply({ flows: SAVED })
await pastDebounce()
assert.deepEqual(shown, SAVED)
assert.deepEqual(writes, [], 'what was just loaded is not echoed back')
edit([{ id: 'edited' }])
await pastDebounce()
assert.deepEqual(writes, [[{ id: 'edited' }]], 'a normal edit saves once')

// failed load: server error and network error both write nothing
for (const [botId, fail] of [['2', () => answerGet.resolve({ ok: false, status: 500 })], ['3', () => answerGet.reject(new Error('offline'))]]) {
  open(botId)
  fail()
  await pastDebounce()
  edit([{ id: 'edited' }])
  await pastDebounce()
  assert.deepEqual(writes, [], 'failed load must not publish')
}

// nothing saved yet counts as loaded
open('4')
reply({})
await pastDebounce()
assert.deepEqual(writes, [SEED], 'a new bot gets the starting value')
edit([{ id: 'edited' }])
await pastDebounce()
assert.deepEqual(writes.at(-1), [{ id: 'edited' }])

// reopening the page waits for its own load, not the earlier one
open('1')
await pastDebounce()
assert.deepEqual(writes, [], 'an earlier successful load does not unlock a new page')

console.log('live config publish: ok')
