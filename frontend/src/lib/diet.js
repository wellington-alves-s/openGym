// The diet plan on the client: its shape, items as copies, and the totals.
// { until, note, menus: [{ id, name, goal?, meals: [{ id, name, time, note, items }] }] }. An item is a food
// ({ food, name, unit, per100, amount, measure? }) or a free text ({ text, kcal?, p?, c?, f? }); it has
// `subs` only once the editor adds one, so read item.subs || []. api/diet.js checks the same shape.
// No i18n here: node imports this file.

export const FOOD_SOURCE = 'TACO, 4ª edição, NEPA/UNICAMP'
export const DIET_LIMITS = { menus: 7, meals: 12, items: 30, subs: 5, name: 40, text: 120, mealNote: 500, planNote: 2000, amount: 5000, bytes: 262144 }
export const GOAL_LIMITS = { kcal: 20000, p: 2000, c: 2000, f: 2000, water: 20000 }

const MACROS = ['kcal', 'p', 'c', 'f']
const NUTRIENTS = [...MACROS, 'fib']
// getRandomValues and not randomUUID: the latter is missing on plain http
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('')

export const emptyPlan = menuName => ({ until: null, note: '', menus: [{ id: newId(), name: menuName, meals: [] }] })

/** A copy of the food, never a reference; with a measure the amount is count times its weight. */
export const foodItem = (food, { amount, measure } = {}) => ({
  food: food.id,
  name: food.name,
  unit: food.unit || 'g',
  per100: { ...food.per100 },
  amount: measure ? measure.count * measure.grams : amount,
  ...(measure && { measure: { name: measure.name, grams: measure.grams, count: measure.count } }),
})

export const textItem = (text, values = {}) => ({
  text,
  ...Object.fromEntries(MACROS.filter(k => Number.isFinite(values[k])).map(k => [k, values[k]])),
})

/** The item's values, unrounded; null for a text item with none. */
export function itemTotals(item) {
  if (item.food === undefined) {
    if (!MACROS.some(k => Number.isFinite(item[k]))) return null
    return Object.fromEntries(NUTRIENTS.map(k => [k, k === 'fib' ? 0 : item[k] ?? 0]))
  }
  return Object.fromEntries(NUTRIENTS.map(k => [k, item.per100[k] * item.amount / 100]))
}

// Main items only; `partial` when one of them is a text missing a value.
function sum(items) {
  const out = { kcal: 0, p: 0, c: 0, f: 0, fib: 0, partial: false }
  for (const item of items) {
    if (item.food === undefined && !MACROS.every(k => Number.isFinite(item[k]))) out.partial = true
    const totals = itemTotals(item)
    if (totals) for (const k of NUTRIENTS) out[k] += totals[k]
  }
  return out
}

export const mealTotals = meal => sum(meal.items)
export const menuTotals = menu => sum(menu.meals.flatMap(m => m.items))

export const planHasItems = plan => !!plan?.menus.some(menu => menu.meals.some(meal => meal.items.length > 0))
export const hasGoal = menu => Object.keys(menu?.goal || {}).length > 0
export const planPublishable = plan => planHasItems(plan) || !!plan?.menus.some(hasGoal)

/** Something to lose if the draft is replaced: an untouched one is a single menu with no meal. */
export const planHasContent = plan => !!plan && (!!plan.note.trim() || plan.menus.length > 1 || plan.menus.some(menu => menu.meals.length > 0 || hasGoal(menu)))

/** The plan with a copy of one menu at the end, under new ids. */
export function duplicateMenu(plan, menuId, name) {
  const source = plan.menus.find(m => m.id === menuId)
  if (!source) return plan
  const copy = JSON.parse(JSON.stringify(source))
  const meals = copy.meals.map(m => ({ ...m, id: newId() }))
  return { ...plan, menus: [...plan.menus, { ...copy, id: newId(), name, meals }] }
}

const num = n => n.toLocaleString(undefined, { maximumFractionDigits: 2, useGrouping: false })

export function describeAmount(item) {
  if (item.food === undefined) return ''
  const total = `${num(item.amount)} ${item.unit}`
  const m = item.measure
  if (!m) return total
  return `${m.count === 1 ? `1 ${m.name}` : `${num(m.count)} × ${m.name}`} (${total})`
}
