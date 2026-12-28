// The numbers of a diet report: a day, a week or a month. Every date is read by dayView, so its menu
// and goal are the ones the diary shows. `measure` 'own' compares with the goal the student follows,
// 'prescribed' with the trainer's, and `uses` then has the student's goal on the fields they adjusted,
// averaged over the same days so the two compare. The water goal is that of the days with water, the ones
// its average is made of; with none, of the recorded days like the rest. `meals` and `top`
// are totals of the period (kcal or grams) and nothing is rounded here. No React, no i18n.

import { dayView, lastMenuName } from './diary.js'
import { itemTotals, mealTotals } from './diet.js'
import { isoOf, startOfWeek } from './format.js'
import { GOAL_KEYS } from './goals.js'
import { addDays } from './program.js'

const EATEN = ['kcal', 'p', 'c', 'f']

export function periodOf(kind, anchor, weekStart) {
  let from = anchor, to = anchor
  if (kind === 'week') {
    from = isoOf(startOfWeek(anchor, weekStart))
    to = addDays(from, 6)
  } else if (kind === 'month') {
    from = stepPeriod(kind, anchor, 0)
    to = addDays(stepPeriod(kind, anchor, 1), -1)
  }
  return { from, to, months: [...new Set([from.slice(0, 7), to.slice(0, 7)])] }
}

export function stepPeriod(kind, anchor, n) {
  if (kind !== 'month') return addDays(anchor, kind === 'week' ? 7 * n : n)
  const [y, m] = anchor.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10)
}

const total = values => values.reduce((a, b) => a + b, 0)
const avg = values => (values.length ? total(values) / values.length : 0)
// Each key over the days that state it, of those `goalsFor` gives for it: 0 is a goal, an absent key is none.
const averageGoal = goalsFor => Object.fromEntries(GOAL_KEYS
  .map(k => [k, goalsFor(k).map(g => g[k]).filter(v => v !== undefined)])
  .filter(([, values]) => values.length)
  .map(([k, values]) => [k, avg(values)]))
// Names are user data, so a Map and no plain object.
const add = (map, name, value) => map.set(name, (map.get(name) ?? 0) + value)
const largest = map => [...map].sort(([, a], [, b]) => b - a)

/** A week or a month leaves today and later out of everything but the bars; a day counts itself. */
export function reportOf({ months, from, to, today, kind, planRec, goals, measure, mealNames }) {
  const counted = [], bars = [], wet = []
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const view = dayView({ date, today, month: months[date.slice(0, 7)], planRec, lastMenu: lastMenuName(months, date), mealNames, goals })
    const recorded = view.rows.some(r => r.entry)
    const goal = measure === 'own' ? view.goal : view.prescribed
    if (date <= today) bars.push({ date, kcal: recorded ? view.eaten.kcal : null, ...(goal.kcal !== undefined && { goal: goal.kcal }) })
    if (kind !== 'day' && date >= today) continue
    if (view.water > 0) wet.push({ view, goal })
    if (recorded) counted.push({ view, goal })
  }

  const rows = counted.flatMap(d => d.view.rows)
  const ate = rows.filter(r => r.entry && !r.entry.skipped)
  const byMeal = new Map(), byItem = Object.fromEntries(EATEN.map(k => [k, new Map()]))
  for (const { name, entry } of ate) {
    add(byMeal, name, mealTotals(entry).kcal)
    for (const item of entry.items) {
      const values = itemTotals(item)
      if (values) for (const k of EATEN) add(byItem[k], item.food === undefined ? item.text : item.name, values[k])
    }
  }
  const kcal = total([...byMeal.values()])
  const daysFor = k => (k === 'water' && wet.length ? wet : counted)
  const goalOver = goalOf => averageGoal(k => daysFor(k).map(goalOf))
  const uses = measure === 'prescribed' ? Object.fromEntries(Object.entries(goalOver(d => d.view.goal))
    .filter(([k]) => daysFor(k).some(d => d.view.adjusted?.[k] !== undefined))) : {}

  return {
    days: counted.length,
    eaten: Object.fromEntries(EATEN.map(k => [k, avg(counted.map(d => d.view.eaten[k]))])),
    goal: goalOver(d => d.goal),
    ...(Object.keys(uses).length && { uses }),
    bars,
    planned: rows.filter(r => r.planned).length,
    done: ate.filter(r => r.planned).length,
    meals: largest(byMeal).map(([name, value]) => ({ name, kcal: value, share: kcal ? value / kcal : 0 })),
    top: Object.fromEntries(EATEN.map(k => [k, largest(byItem[k]).filter(([, v]) => v > 0).slice(0, 5).map(([name, value]) => ({ name, value }))])),
    water: wet.length ? { avg: avg(wet.map(d => d.view.water)), days: wet.length } : null,
    partial: counted.some(d => d.view.eaten.partial),
  }
}
