// The nutrition goal the trainer prescribes with a menu: { kcal?, p?, c?, f?, water? }. An absent key is
// no goal for it, 0 is a goal. No i18n here: node imports this file.
import { GOAL_LIMITS, menuTotals } from './diet.js'

export const GOAL_KEYS = ['kcal', 'p', 'c', 'f', 'water']
export const GENERAL = '*'   // stands for the menu id when there is no plan

/** Each field as written in menu.goal, else the sum of the main items when one informs it. fib comes only from them, water only from the goal. */
export function prescribedGoal(menu) {
  if (!menu) return {}
  const items = menu.meals.flatMap(m => m.items)
  const sums = menuTotals(menu)
  const out = {}
  for (const k of [...GOAL_KEYS, 'fib']) {
    // a food informs every nutrient, a text only the values typed on it
    if (menu.goal?.[k] !== undefined) out[k] = menu.goal[k]
    else if (k !== 'water' && items.some(it => it.food !== undefined || (k !== 'fib' && Number.isFinite(it[k])))) out[k] = sums[k]
  }
  return out
}

export const sameGoal = (a, b) => GOAL_KEYS.every(k => a[k] === b[k] || Math.round(a[k]) === Math.round(b[k]))

/** What is prescribed in the shape the server takes: no fib, held to the limits. */
export function goalBase(menu) {
  const goal = prescribedGoal(menu)
  return Object.fromEntries(GOAL_KEYS.filter(k => goal[k] !== undefined).map(k => [k, Math.min(goal[k], GOAL_LIMITS[k])]))
}

/** The live adjustments, [id, entry] newest first, of a menu of this name that left the plan. With no plan at hand nobody can say which left. */
export const leftBehind = (goals, menu, menus) => (menu && menus ? Object.entries(goals ?? {}) : [])
  .filter(([id, e]) => !e.gone && id !== GENERAL && id !== menu.id && !menus.some(m => m.id === id) && e.name.trim() === menu.name.trim())
  .sort(([, a], [, b]) => b.at - a.at)

/**
 * The student's adjustment of a menu (null: of no plan): { id, goal, dropped, known }. `goals` is undefined
 * while not read. `dropped`: the plan published since changed the numbers. Not `known`: this device cannot
 * tell, so what the day holds stays as it is.
 */
export function adjustmentOf(goals, menu, menus, publishedAt) {
  const id = menu?.id ?? GENERAL
  const mark = goals && Object.hasOwn(goals, id) ? goals[id] : undefined
  // an older one of the same name went with the removal, even if it arrives later
  const [key, entry] = mark && !mark.gone ? [id, mark] : leftBehind(goals, menu, menus).find(([, e]) => !mark || e.at >= mark.at) ?? [id]
  const goal = entry && sameGoal(entry.base, goalBase(menu)) ? entry.goal : null
  const dropped = !!entry && !goal && entry.at < publishedAt
  // made on a plan this device does not have yet, it says nothing of this one
  return { id: key, goal, dropped, known: entry ? !!goal || dropped : !!mark }
}

const kcalPerGram = key => (key === 'f' ? 9 : 4)
export const gramsOfPercent = (kcal, pct, key) => Math.round(kcal * pct / 100 / kcalPerGram(key))
export const percentOfGrams = (kcal, grams, key) => Math.round(grams * kcalPerGram(key) / kcal * 100)
