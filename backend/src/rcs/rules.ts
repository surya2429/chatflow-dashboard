// Automation: which rule answers a customer's message. Pure. The first rule that fits answers:
// word and button rules in the order they were made, then the "first message" rule, then "any message".
import type { Draft } from './message.js'

export interface Rule {
  id: string
  name: string
  trigger: 'keyword' | 'button' | 'first' | 'any'
  words: string[]
  draft: Draft
  active: boolean
}

export type Incoming = { kind: 'text'; text: string } | { kind: 'tap'; text: string; postback: string } | { kind: 'other' }

/** Lower case, punctuation turned into single spaces, so "Price?" matches the word "price" and "how much" matches as a phrase. */
const norm = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `

export function matchRule(rules: readonly Rule[], incoming: Incoming, firstMessage: boolean): Rule | null {
  const live = rules.filter((r) => r.active)
  const text = incoming.kind === 'other' ? '' : norm(incoming.text)
  const specific = live.find((r) => {
    const words = r.words.map(norm).filter((w) => w.trim())
    if (r.trigger === 'keyword') return incoming.kind === 'text' && words.some((w) => text.includes(w))
    if (r.trigger === 'button') return incoming.kind === 'tap' && words.some((w) => text === w || norm(incoming.postback) === w)
    return false
  })
  return specific ?? (firstMessage ? live.find((r) => r.trigger === 'first') : undefined) ?? live.find((r) => r.trigger === 'any') ?? null
}
