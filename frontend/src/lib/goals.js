// The nutrition goal the trainer prescribes with a menu: { kcal?, p?, c?, f?, water? }. An absent key is
// no goal for it, 0 is a goal. No i18n here: node imports this file.
import { menuTotals } from './diet.js'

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

const kcalPerGram = key => (key === 'f' ? 9 : 4)
export const gramsOfPercent = (kcal, pct, key) => Math.round(kcal * pct / 100 / kcalPerGram(key))
export const percentOfGrams = (kcal, grams, key) => Math.round(grams * kcalPerGram(key) / kcal * 100)
