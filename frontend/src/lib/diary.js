// The student's food diary: the day on screen, the changes it makes and the numbers read back from it.
//   month { days: { 'YYYY-MM-DD': { plan?: { at, ref, goal? }, water?: { at, ml }, meals: { [slot]: entry } } }, plans: { [ref]: menu } }
//   goals { [menuId or '*']: { at, gone: true } | { at, name, goal, base } }, undefined while not read
//   months { 'YYYY-MM': month }     planRec is the diet cache, { v, at, note, plan }, or null
// api/diary.js checks every change built here. Keys come from data: only Object.hasOwn reads them.
// No React and no i18n; `today` is always a parameter.

import { GOAL_LIMITS, itemTotals, mealTotals, menuTotals } from './diet.js'
import { csvField } from './export-csv.js'
import { GOAL_KEYS, GENERAL, adjustmentOf, goalBase, leftBehind, prescribedGoal, sameGoal } from './goals.js'

const own = (obj, key) => (obj && Object.hasOwn(obj, key) ? obj[key] : undefined)
const liveMeals = day => Object.values(day?.meals ?? {}).filter(e => !e.gone)
// What keeps the menu and the goal of a day. Only a meal makes it a recorded one.
const hasRecord = day => liveMeals(day).length > 0 || day?.water?.ml > 0
const menuOf = (month, day) => own(month?.plans, day?.plan?.ref) ?? null

/** Stamp of a new edit: after what is known, even on a clock that lags. */
export const nextAt = (known, now) => (known === undefined ? now : Math.max(now, known + 1))

export function slotOf(name) {
  const slot = String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ').slice(0, 56)
  return slot && slot !== '__proto__' ? slot : 'meal'
}

export function menuSlots(menu) {
  const used = new Set()
  return menu.meals.map(meal => {
    const base = slotOf(meal.name)
    let slot = base
    for (let n = 2; used.has(slot); n++) slot = `${base}#${n}`
    used.add(slot)
    return { slot, meal }
  })
}

export const planRef = (planRec, menuId) => (planRec ? `${planRec.v}:${planRec.at}:${menuId}` : null)

// The empty `subs` of the diet cache go too, so the biggest menu still fits checkPlan's ceiling.
export const snapshotMenu = menu => ({
  ...menu,
  meals: menu.meals.map(meal => ({ ...meal, note: '', items: meal.items.map(({ subs, ...item }) => (subs?.length ? { ...item, subs } : item)) })),
})

export const plannedItems = meal => meal.items.map(({ subs, ...item }) => item)

const SAME = ['food', 'text', 'unit', 'amount', 'kcal', 'p', 'c', 'f']
const sameItem = (a, b) => SAME.every(k => a[k] === b[k])

/** Item by item, in place (a substitution is swapped where it stands): the planned one or one it lists. */
export const asPlanned = (items, meal) => !!meal && items.length === meal.items.length
  && items.every((item, i) => [meal.items[i], ...(meal.items[i].subs || [])].some(option => sameItem(item, option)))

// The menu's meals (without any, the default names), then what was logged outside them.
function rowsOf(dayMenu, meals = {}, mealNames = []) {
  const menu = dayMenu?.meals.length ? dayMenu : null
  const slots = menuSlots(menu || { meals: mealNames.map(name => ({ name, time: null, items: [] })) })
  const rows = slots.map(({ slot, meal }) => {
    const found = own(meals, slot)
    const entry = found && !found.gone ? found : null
    const { name, time } = menu ? meal : entry || meal
    return { slot, name, time, planned: menu && meal.items.length ? meal : null, entry, extra: false }
  })
  const used = new Set(slots.map(s => s.slot))
  for (const [slot, entry] of Object.entries(meals)) {
    if (!entry.gone && !used.has(slot)) rows.push({ slot, name: entry.name, time: entry.time, planned: null, entry, extra: !!menu })
  }
  return rows
}

// The adjustment the day keeps, for a device that does not know the current one: good for the very menu
// it was written with, and for that menu published again with the same numbers.
function keptGoal(day, copy, ref, menu, menus) {
  const goal = day?.plan?.goal
  if (!goal || ref === day.plan.ref) return goal ?? null
  return copy && adjustmentOf({ [copy.id]: { at: day.plan.at, name: copy.name, goal, base: goalBase(copy) } }, menu, menus).goal
}

/** One day as the screen shows it. A past day with a record keeps its own copy of the
 *  menu and the goal, and so does any day written with a newer plan than this device has. */
export function dayView({ date, today, month, planRec, lastMenu, mealNames, goals }) {
  const day = own(month?.days, date)
  const dayRef = day?.plan?.ref ?? null
  const copy = menuOf(month, day)
  const current = planRec?.plan.menus
  // written with a plan published after the one here (a ref is version:publishedAt:menuId): the day knows better
  const ahead = !!copy && +dayRef.split(':')[1] > planRec?.at
  const live = !ahead && (date >= today || !hasRecord(day))
  let menu = null, ref = null
  if (current && live) {
    // the very menu of the day first: two of them may share a name
    menu = current.find(m => planRef(planRec, m.id) === dayRef)
      || current.find(m => m.id === copy?.id)
      || current.find(m => m.name === copy?.name)
      || current.find(m => m.name === lastMenu)
      || current[0]
    ref = planRef(planRec, menu.id)
  } else if (copy) {
    menu = copy
    ref = dayRef
  }
  const canSwitch = !!ref && !!planRec && ref.startsWith(planRef(planRec, ''))
  const rows = rowsOf(menu, day?.meals, mealNames)
  const adjustment = adjustmentOf(live ? goals : undefined, menu, current, planRec?.at)
  const adjusted = adjustment.known ? adjustment.goal : keptGoal(day, copy, ref, menu, current)
  const prescribed = prescribedGoal(menu)
  return {
    menu,
    menus: canSwitch ? current : menu ? [menu] : [],
    ref,
    canSwitch,
    rows,
    eaten: mealTotals({ items: rows.flatMap(r => (r.entry && !r.entry.skipped ? r.entry.items : [])) }),
    target: menu ? menuTotals(menu) : null,
    water: day?.water?.ml ?? 0,
    prescribed,
    adjusted,
    goal: { ...prescribed, ...adjusted },
    dropped: adjustment.dropped,
    adjustId: adjustment.id,
  }
}

const dayChange = (date, day, { ref, menu, adjusted }, now) => ({
  kind: 'day', date, at: nextAt(day?.plan?.at, now), ref, ...(ref !== null && { menu: snapshotMenu(menu) }), ...(adjusted && { goal: adjusted }),
})
// The day's menu and goal as on screen, when its copy has others.
const dayChanges = (date, day, view, now) =>
  ((view.ref !== null && view.ref !== day?.plan?.ref) || !sameGoal(view.adjusted ?? {}, day?.plan?.goal ?? {}) ? [dayChange(date, day, view, now)] : [])
// the known `at` includes a removed meal's, which no row carries
const mealChange = (date, slot, day, entry, now) => ({ kind: 'meal', date, slot, at: nextAt(own(day?.meals, slot)?.at, now), entry })
const entryOf = ({ name, time, skipped, asPlanned: planned, items, note }) => ({ name, time: time ?? null, skipped, asPlanned: planned, items: plannedItems({ items }), note })

/** The changes that log a row, or remove it (`fields: null`), the day's menu and goal first when they are new. */
export function logMeal({ date, view, day, row, fields, now }) {
  const entry = fields ? entryOf({ ...fields, name: row.name, time: row.time }) : { gone: true }
  return [...dayChanges(date, day, view, now), mealChange(date, row.slot, day, entry, now)]
}

/** The day's total of water, in ml. */
export const logWater = ({ date, view, day, ml, now }) => [
  ...dayChanges(date, day, view, now),
  { kind: 'water', date, at: nextAt(day?.water?.at, now), ml: Math.min(Math.max(Math.round(ml), 0), GOAL_LIMITS.water) },
]

/** After the adjustment changed: the copy a day with a record keeps follows it. */
export const dayRefresh = ({ date, view, day, now }) => (hasRecord(day) ? dayChanges(date, day, view, now) : [])

/**
 * The adjusted goal of a menu (null: of no plan) from the fields typed; only what differs from the
 * prescribed is kept. With no difference it is removed, and the mark is written even with nothing to
 * remove: it is what tells every device that there is no adjustment. Removals go first, to make room.
 */
export function adjustChanges({ menu, menus, publishedAt, goals, values, now }) {
  const id = menu?.id ?? GENERAL
  const prescribed = prescribedGoal(menu)
  const goal = Object.fromEntries(GOAL_KEYS.filter(k => Number.isFinite(values[k]) && Math.round(values[k]) !== Math.round(prescribed[k]))
    .map(k => [k, Math.min(Math.max(values[k], 0), GOAL_LIMITS[k])]))
  const others = leftBehind(goals, menu, menus)
  // one stamp for all, past every one known and the plan it was made on, which would else seem to drop it
  const at = nextAt(Math.max(publishedAt ?? 0, own(goals, id)?.at ?? 0, ...others.map(([, e]) => e.at)), now)
  return [
    ...others.map(([other]) => ({ kind: 'goal', id: other, at, goal: null })),
    Object.keys(goal).length ? { kind: 'goal', id, at, name: menu?.name.trim() ?? '', goal, base: goalBase(menu) } : { kind: 'goal', id, at, goal: null },
  ]
}

/** `goals` as in dayView. What was logged stays; it takes the meal of the same name, and `asPlanned` is judged again. */
export function switchMenu({ date, view, day, menu, planRec, goals, now }) {
  const ref = planRef(planRec, menu.id)
  if (ref === view.ref) return dayRefresh({ date, view, day, now })
  const meals = new Map(menuSlots(menu).map(s => [s.slot, s.meal]))
  const adjusted = adjustmentOf(goals, menu, planRec.plan.menus, planRec.at).goal
  const changes = [dayChange(date, day, { ref, menu, adjusted }, now)]
  for (const { slot, entry } of view.rows) {
    if (!entry) continue
    const meal = meals.get(slot)
    const planned = !entry.skipped && !!meal?.items.length && asPlanned(entry.items, meal)
    if (planned !== entry.asPlanned) changes.push(mealChange(date, slot, day, entryOf({ ...entry, asPlanned: planned }), now))
  }
  return changes
}

// Every day of the months on the device, oldest first.
const daysOf = months => Object.values(months)
  .flatMap(month => Object.entries(month.days).map(([date, day]) => ({ date, day, menu: menuOf(month, day) })))
  .sort((a, b) => a.date.localeCompare(b.date))

export const lastMenuName = (months, before) =>
  daysOf(months).filter(d => d.date < before && d.menu && liveMeals(d.day).length).at(-1)?.menu.name ?? null

/** `recorded` and `of` run from `from` (or the 1st) to today; the meal counts stop at yesterday. */
export function monthSummary(month, monthKey, { today, from }) {
  const [y, m] = monthKey.split('-').map(Number)
  const first = `${monthKey}-01`, last = `${monthKey}-${new Date(Date.UTC(y, m, 0)).getUTCDate()}`
  const start = from > first ? from : first, end = today < last ? today : last
  const sum = { recorded: 0, of: start <= end ? end.slice(8) - start.slice(8) + 1 : 0, planned: 0, done: 0, asPlanned: 0, changed: 0, skipped: 0, blank: 0, extra: 0 }
  for (const [date, day] of Object.entries(month?.days ?? {})) {
    if (date < start || date > end || !liveMeals(day).length) continue
    sum.recorded++
    const menu = menuOf(month, day)
    if (date >= today || !menu?.meals.length) continue
    for (const { planned, entry, extra } of rowsOf(menu, day.meals)) {
      if (extra) sum.extra++
      if (!planned) continue
      sum.planned++
      if (!entry) sum.blank++
      else if (entry.skipped) sum.skipped++
      else {
        sum.done++
        sum[entry.asPlanned ? 'asPlanned' : 'changed']++
      }
    }
  }
  return { ...sum, adherence: sum.planned ? sum.done / sum.planned : null }
}

/** The foods last eaten, newest first and each once. Free text is no food, so it stays out. */
export function recentItems(months, limit = 30) {
  const seen = new Map()
  for (const { day } of daysOf(months).reverse()) {
    for (const entry of liveMeals(day).sort((a, b) => b.at - a.at)) {
      for (const item of entry.items) if (item.food !== undefined && !seen.has(item.food)) seen.set(item.food, item)
    }
  }
  return [...seen.values()].slice(0, limit)
}

const num = v => (Number.isFinite(v) ? Math.round(v * 100) / 100 : '')

function itemCells(item) {
  if (!item) return ['', '', '', '', '', '', '', '']
  // a free text shows only the values it states
  const free = item.food === undefined
  const values = free ? item : itemTotals(item)
  return [free ? item.text : item.name, num(item.amount), item.unit, ...['kcal', 'p', 'c', 'f', 'fib'].map(k => num(values[k]))]
}

/**
 * One row per item (a skipped meal has one), the note on the meal's first; then the day's water and the
 * goal the student set, if any. A day with no menu, or one without meals, has no situation but skipped:
 * nothing is inside or outside a plan there. `labels` = { headers (12), asPlanned, changed, extra,
 * skipped, water, goal }. No BOM: whoever saves the file adds it.
 */
export function diaryCsv(months, labels) {
  const rows = [labels.headers]
  for (const { date, day, menu } of daysOf(months)) {
    for (const { name, entry, extra } of rowsOf(menu, day.meals)) {
      if (!entry) continue
      const status = entry.skipped ? labels.skipped : !menu?.meals.length ? '' : labels[extra ? 'extra' : entry.asPlanned ? 'asPlanned' : 'changed']
      const items = entry.items.length ? entry.items : [null]
      items.forEach((item, i) => rows.push([date, name, status, ...itemCells(item), i ? '' : entry.note]))
    }
    const ml = day.water?.ml, goal = day.plan?.goal
    if (ml > 0) rows.push([date, labels.water, '', '', ml, 'ml', '', '', '', '', '', ''])
    if (goal) rows.push([date, labels.goal, '', '', num(goal.water), goal.water === undefined ? '' : 'ml', ...['kcal', 'p', 'c', 'f'].map(k => num(goal[k])), '', ''])
  }
  return rows.map(cells => cells.map(csvField).join(',')).join('\r\n') + '\r\n'
}
