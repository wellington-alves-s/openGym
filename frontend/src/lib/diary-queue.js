// The diary's send queue and the joining of copies, all pure. A change is one unit of writing
// (api/diary.js): { kind: 'meal', date, slot, at, entry }, { kind: 'day', date, at, ref, menu, goal? },
// { kind: 'water', date, at, ml }, { kind: 'food', id, at, food }, { kind: 'measures', food, at, list },
// { kind: 'goal', id, at, name, goal, base } or { kind: 'goal', id, at, goal: null }. The queue maps its
// key to the newest change. Keys come from data, so they are read with Object.hasOwn only.

import { nextAt } from './diary.js'

export { nextAt }

const own = (obj, key) => (obj && Object.hasOwn(obj, key) ? obj[key] : undefined)

export const emptyMonth = () => ({ days: {}, plans: {} })
export const emptyFoods = () => ({ foods: {}, measures: {} })

export function changeKey(c) {
  if (c.kind === 'meal') return `m|${c.date}|${c.slot}`
  if (c.kind === 'day') return `d|${c.date}`
  if (c.kind === 'water') return `w|${c.date}`
  if (c.kind === 'goal') return `g|${c.id}`
  return c.kind === 'food' ? `f|${c.id}` : `s|${c.food}`
}

/** A new edit. It always takes the place of the queued one, stamped after it, and is no longer refused. */
export function enqueue(queue, { refused, ...change }) {
  const key = changeKey(change), old = own(queue, key)
  return { ...queue, [key]: old?.at >= change.at ? { ...change, at: nextAt(old.at, change.at) } : change }
}

/** Two copies of the queue (memory, database, phone file): the newest `at` of each key, `b` on a tie. */
export function newest(a, b) {
  const next = { ...a }
  for (const change of Object.values(b)) {
    const key = changeKey(change)
    if (!(own(next, key)?.at > change.at)) next[key] = change
  }
  return next
}

const newer = (a, b) => (!a ? b : !b ? a : b.at >= a.at ? b : a)
const mergeMap = (a = {}, b = {}, pick = newer) =>
  Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map(k => [k, pick(own(a, k), own(b, k))]))

const mergeDay = (a, b) => {
  if (!a || !b) return a || b
  const plan = newer(a.plan, b.plan), water = newer(a.water, b.water)
  return { ...(plan ? { plan } : {}), ...(water ? { water } : {}), meals: mergeMap(a.meals, b.meals) }
}

/** Two copies of a month: nothing is ever lost, a removal being a `gone` mark like any other. */
export function mergeMonth(a, b) {
  const days = mergeMap(a.days, b.days, mergeDay)
  const used = new Set(Object.values(days).map(d => d.plan?.ref))
  return { days, plans: Object.fromEntries(Object.entries({ ...a.plans, ...b.plans }).filter(([ref]) => used.has(ref))) }
}

// A bank without adjusted goals stays without the key, as on the server.
export const mergeFoods = (a, b) => ({
  foods: mergeMap(a.foods, b.foods),
  measures: mergeMap(a.measures, b.measures),
  ...(a.goals || b.goals ? { goals: mergeMap(a.goals, b.goals) } : {}),
})

const dayChange = c => {
  if (c.kind === 'meal') return { meals: { [c.slot]: c.entry.gone ? { at: c.at, gone: true } : { ...c.entry, at: c.at } } }
  if (c.kind === 'water') return { water: { at: c.at, ml: c.ml }, meals: {} }
  return { plan: { at: c.at, ref: c.ref, ...(c.goal && Object.keys(c.goal).length ? { goal: c.goal } : {}) }, meals: {} }
}

/** The month with what still waits (or was just accepted) on top. */
export function overlayMonth(doc, monthKey, queue) {
  return Object.values(queue).reduce((month, c) => {
    if (!c.date?.startsWith(monthKey)) return month
    return mergeMonth(month, { days: { [c.date]: dayChange(c) }, plans: c.ref ? { [c.ref]: c.menu } : {} })
  }, doc)
}

export function overlayFoods(doc, queue) {
  return Object.values(queue).reduce((foods, c) => {
    if (c.kind === 'food') return mergeFoods(foods, { foods: { [c.id]: c.food ? { at: c.at, food: c.food } : { at: c.at, gone: true } } })
    if (c.kind === 'measures') return mergeFoods(foods, { measures: { [c.food]: { at: c.at, list: c.list } } })
    if (c.kind === 'goal') return mergeFoods(foods, { goals: { [c.id]: c.goal === null ? { at: c.at, gone: true } : { at: c.at, name: c.name, goal: c.goal, base: c.base } } })
    return foods
  }, doc)
}

/** How many entries wait to be sent, for people: the menu queued with a meal, water or a goal is one with it. */
export function waitingEntries(queue) {
  const waiting = Object.values(queue).filter(c => !c.refused)
  const dates = new Set(waiting.filter(c => c.kind === 'meal' || c.kind === 'water').map(c => c.date))
  // shortcut: a goal has no date, so while one waits no day change counts; a menu switched on its own
  // meanwhile goes uncounted. Link the two in the change if the number ever has to be exact.
  const goal = waiting.some(c => c.kind === 'goal')
  return waiting.filter(c => c.kind !== 'day' || !(goal || dates.has(c.date))).length
}

const utf8 = text => new TextEncoder().encode(text).length

/**
 * What to send, in request-sized lots: at most `max` changes and `bytes` of body. Days go first. A server
 * older than a kind of change answers 'bad-change', so that one goes again: it may have been updated.
 */
export function batches(queue, { max = 100, bytes = 900000 } = {}) {
  const waiting = Object.values(queue).filter(c => !c.refused || c.refused === 'bad-change')
  const empty = utf8('{"changes":[]}')
  const lots = []
  let lot = [], size = empty
  for (const change of [...waiting.filter(c => c.kind === 'day'), ...waiting.filter(c => c.kind !== 'day')]) {
    const n = utf8(JSON.stringify(change)) + 1   // and its comma
    if (lot.length && (lot.length >= max || size + n > bytes)) { lots.push(lot); lot = []; size = empty }
    lot.push(change)
    size += n
  }
  if (lot.length) lots.push(lot)
  return lots
}

// By content: a change read back from storage is another object.
const same = ({ refused: a, ...x }, { refused: b, ...y }) => JSON.stringify(x) === JSON.stringify(y)

/** After a send: what was accepted leaves unless edited meanwhile; what was refused stays, marked. */
export function settle(queue, sent, results) {
  const next = { ...queue }
  sent.forEach((change, i) => {
    const key = changeKey(change), now = own(next, key), result = results[i]
    if (!now || !result || !same(now, change)) return
    if (result.ok) delete next[key]
    else next[key] = { ...now, refused: result.code || 'refused' }
  })
  return next
}

/** The diary's foods in the shape the food picker reads (lib/foods.js). */
export const bankDoc = doc => ({
  foods: Object.values(doc.foods).flatMap(e => (e.gone ? [] : [e.food])),
  measures: Object.fromEntries(Object.entries(doc.measures).filter(([, e]) => e.list.length).map(([id, e]) => [id, e.list])),
})

/** The changes that turn the bank `before` into `after`; `foodsDoc` gives the stamps already known. */
export function bankChanges(before, after, foodsDoc, now) {
  const changes = []
  const was = new Map(before.foods.map(f => [f.id, f])), is = new Map(after.foods.map(f => [f.id, f]))
  for (const id of new Set([...was.keys(), ...is.keys()])) {
    const food = is.get(id) ?? null
    if (JSON.stringify(was.get(id) ?? null) !== JSON.stringify(food)) changes.push({ kind: 'food', id, at: nextAt(own(foodsDoc.foods, id)?.at, now), food })
  }
  for (const id of new Set([...Object.keys(before.measures), ...Object.keys(after.measures)])) {
    const list = own(after.measures, id) ?? []
    if (JSON.stringify(own(before.measures, id) ?? []) !== JSON.stringify(list)) changes.push({ kind: 'measures', food: id, at: nextAt(own(foodsDoc.measures, id)?.at, now), list })
  }
  return changes
}
