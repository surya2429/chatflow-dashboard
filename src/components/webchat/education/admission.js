/* Admissions: is this a new or an existing parent, how many children, and for each child the name, the class sought and
   the date of birth. The number of child blocks follows the number chosen. Pure. */
import { formatDate, listOf, parseYmd, ymd } from './common.js'

export const DEFAULT_STANDARDS = ['Playgroup', 'Nursery', 'LKG', 'UKG', ...Array.from({ length: 12 }, (_, i) => `Class ${i + 1}`)]
export const DEFAULT_MAX_CHILDREN = 5
export const MAX_CHILDREN_LIMIT = 10
export const OLDEST_AGE = 25 // a date of birth further back than this is a typing mistake

export const maxChildrenOf = (data) => {
  const n = Math.floor(Number(data?.maxChildren))
  return n >= 1 ? Math.min(n, MAX_CHILDREN_LIMIT) : DEFAULT_MAX_CHILDREN
}
/** The classes offered, as the editor typed them ("Nursery, LKG, Class 1"); the usual list when left empty. */
export const standardsOf = (data) => {
  const list = [...new Set(listOf(data?.standards))]
  return list.length ? list : DEFAULT_STANDARDS
}
export const parentTypesOf = (data) => [
  { id: 'new', label: (data?.newParentLabel || '').trim() || 'New parent' },
  { id: 'existing', label: (data?.existingParentLabel || '').trim() || 'Existing parent' },
]

export const MAX_NAME = 60
export const blankChild = () => ({ name: '', standard: '', dob: '' })
const nameOf = (child) => String(child.name || '').trim().replace(/\s+/g, ' ')
/** Grows or shrinks the list to `count`, keeping what was already typed. */
export const resizeChildren = (children, count) => Array.from({ length: count }, (_, i) => children[i] || blankChild())

/** The earliest and latest date of birth accepted on `today` ('YYYY-MM-DD'). */
export const dobRange = (today) => { const p = parseYmd(today); return { min: ymd(new Date(p.y - OLDEST_AGE, p.m - 1, p.d)), max: today } }

/** { name?, standard?, dob? } — what is still wrong with one child's entry. */
export function childErrors(child, today, standards = DEFAULT_STANDARDS) {
  const errors = {}
  if (!/\p{L}/u.test(nameOf(child))) errors.name = 'Enter the child’s name' // any language, but not only digits or signs
  if (!standards.includes(child.standard)) errors.standard = 'Choose the class'
  const { min, max } = dobRange(today)
  if (!child.dob) errors.dob = 'Enter the date of birth'
  else if (!parseYmd(child.dob)) errors.dob = 'Enter a real date'
  else if (child.dob > max) errors.dob = 'The date of birth cannot be in the future'
  else if (child.dob < min) errors.dob = 'Check the year of birth'
  return errors
}

/** What is recorded as the answer, e.g. "New parent · 2 children · Child 1: Aarav, Class 1, born 12 Mar 2019 · Child 2: …" */
export function admissionSummary(parentLabel, children) {
  const n = children.length
  return [parentLabel, `${n} ${n === 1 ? 'child' : 'children'}`, ...children.map((c, i) => `Child ${i + 1}: ${nameOf(c)}, ${c.standard}, born ${formatDate(c.dob)}`)].join(' · ')
}
