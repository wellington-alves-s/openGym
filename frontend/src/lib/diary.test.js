import { describe, it, expect } from 'vitest'
import {
  adjustChanges, asPlanned, dayRefresh, dayView, diaryCsv, lastMenuName, logMeal, logWater, menuSlots, monthSummary, nextAt, planRef,
  plannedItems, recentItems, slotOf, snapshotMenu, switchMenu,
} from './diary.js'
// the server's own rules: every change built here has to pass them
import { applyToFoods, applyToMonth, checkChange, emptyDiaryFoods, emptyMonth } from '../../../api/diary.js'

const TODAY = '2026-12-27', YESTERDAY = '2026-12-26'
const NOW = Date.parse(TODAY + 'T12:00:00Z')

const food = (id, name, amount = 50) => ({ food: id, name, unit: 'g', per100: { kcal: 200, p: 10, c: 20, f: 5, fib: 2 }, amount, subs: [] })
const bread = food('bread', 'Bread'), tapioca = food('tapioca', 'Tapioca'), egg = food('egg', 'Egg'), rice = food('rice', 'Rice'), beans = food('beans', 'Beans')
let ids = 0
const meal = (name, ...items) => ({ id: 'r' + ++ids, name, time: null, note: 'from the trainer', items })
const menu = (id, name, ...meals) => ({ id, name, meals })
const rec = (v, at, ...menus) => ({ v, at, note: '', plan: { until: null, note: '', menus } })

const bare = items => items.map(({ subs, ...it }) => it)
const eaten = items => ({ skipped: false, asPlanned: true, items: bare(items), note: '' })
const skip = { skipped: true, asPlanned: false, items: [], note: '' }

const view = (date, month, planRec, extra = {}) => dayView({ date, today: TODAY, month, planRec, lastMenu: null, mealNames: [], ...extra })
/** The month after the server takes each change; fails on a change it would refuse. */
const apply = (month, changes) => changes.reduce((m, change) => {
  expect(checkChange(change, NOW)).toBeNull()
  return applyToMonth(m, change, NOW).month
}, month)
/** Logs one row the way the screen does, on top of `month`. */
const log = (month, date, planRec, slot, fields, now = NOW) => {
  const v = view(date, month, planRec, { today: date })
  const row = v.rows.find(r => r.slot === slot) ?? { slot, name: slot, time: null }
  return apply(month, logMeal({ date, view: v, day: month.days[date], row, fields, now }))
}

/** The adjusted goals after the server takes each change. */
const applyGoals = (goals, changes) => changes.reduce((doc, change) => {
  expect(checkChange(change, NOW)).toBeNull()
  return applyToFoods(doc, change, NOW).doc
}, { ...emptyDiaryFoods(), goals }).goals

describe('slots', () => {
  it('gives two meals of one name their own slot', () => {
    expect(menuSlots(menu('a', 'T', meal('Lanche', egg), meal('Lanche', rice))).map(r => r.slot)).toEqual(['lanche', 'lanche#2'])
  })

  it('never hands out one slot twice', () => {
    const slots = menuSlots(menu('a', 'T', meal('Lanche#2'), meal('Lanche'), meal('Lanche'))).map(r => r.slot)
    expect(new Set(slots).size).toBe(3)
  })

  it('slotOf is stable and never empty or a prototype key', () => {
    expect(slotOf('  Café   da Manhã ')).toBe('cafe da manha')
    expect(slotOf('🍎')).toBe('🍎')
    expect(slotOf('__proto__')).toBe('meal')
    expect(slotOf('   ')).toBe('meal')
    expect(slotOf('a'.repeat(80))).toHaveLength(56)
  })

  it('a meal named like an object key is an ordinary slot', () => {
    const plan = rec(1, 5, menu('a', 'T', meal('constructor', egg), meal('toString', rice)))
    expect(view(TODAY, emptyMonth(), plan).rows.map(r => r.entry)).toEqual([null, null])
  })
})

describe('the menu copy', () => {
  it('keeps substitutions, drops the trainer notes and the empty subs', () => {
    const source = menu('a', 'T', meal('Lunch', { ...bread, subs: [bare([tapioca])[0]] }, egg))
    const copy = snapshotMenu(source)
    expect(copy.meals[0].note).toBe('')
    expect(copy.meals[0].items[0].subs).toHaveLength(1)
    expect('subs' in copy.meals[0].items[1]).toBe(false)
    expect(source.meals[0].note).toBe('from the trainer')
  })

  it('names the publication and the menu', () => {
    expect(planRef(rec(3, 1700, menu('a', 'T')), 'a')).toBe('3:1700:a')
    expect(planRef(null, 'a')).toBeNull()
  })
})

describe('dayView', () => {
  const plan1 = rec(1, 5, menu('a', 'T', meal('Breakfast', egg), meal('Lunch', food('old', 'Old lunch'))))
  const plan2 = rec(2, 9, menu('a', 'T', meal('Breakfast', egg), meal('Lunch', food('new', 'New lunch'))))
  const logged = () => log(log(emptyMonth(), YESTERDAY, plan1, 'breakfast', eaten([egg])), TODAY, plan1, 'breakfast', eaten([egg]))

  it('today follows a republished plan; yesterday keeps its copy', () => {
    const month = logged()
    expect(view(TODAY, month, plan2).rows[1].planned.items[0].name).toBe('New lunch')
    expect(view(YESTERDAY, month, plan2).rows[1].planned.items[0].name).toBe('Old lunch')
    expect(view(YESTERDAY, month, plan2).canSwitch).toBe(false)
    expect(view(YESTERDAY, month, plan2).menus).toHaveLength(1)
    expect(view(YESTERDAY, month, plan1).canSwitch).toBe(true)
  })

  it('without the plan (the trainer, or unlinked) reads the copy of the day', () => {
    const v = view(TODAY, logged(), null)
    expect(v.canSwitch).toBe(false)
    expect(v.rows.map(r => r.slot)).toEqual(['breakfast', 'lunch'])
    expect(view('2026-12-20', logged(), null)).toMatchObject({ menu: null, ref: null, rows: [], prescribed: {} })
  })

  it('without a menu lists the default meals, with no prescribed goal', () => {
    const v = view(TODAY, undefined, null, { mealNames: ['Café da manhã', 'Almoço'] })
    expect(v.rows).toEqual([
      { slot: 'cafe da manha', name: 'Café da manhã', time: null, planned: null, entry: null, extra: false },
      { slot: 'almoco', name: 'Almoço', time: null, planned: null, entry: null, extra: false },
    ])
    expect(v).toMatchObject({ menu: null, menus: [], ref: null, canSwitch: false, prescribed: {} })
  })

  it('a day with nothing but removed meals follows the current plan', () => {
    const month = log(log(emptyMonth(), YESTERDAY, plan1, 'lunch', eaten([egg])), YESTERDAY, plan1, 'lunch', null)
    expect(view(YESTERDAY, month, plan2).ref).toBe('2:9:a')
    expect(view(YESTERDAY, month, plan2).rows[1].entry).toBeNull()
  })

  it('picks the menu of the last logged day, else the first', () => {
    const plan = rec(1, 5, menu('a', 'Training', meal('Lunch', egg)), menu('b', 'Rest', meal('Lunch', rice)))
    expect(view(TODAY, undefined, plan).menu.id).toBe('a')
    expect(view(TODAY, undefined, plan, { lastMenu: 'Rest' }).menu.id).toBe('b')
  })

  it('keeps the menu picked among two of the same name', () => {
    const plan = rec(1, 5, menu('a', 'Day', meal('Lunch', egg)), menu('b', 'Day', meal('Lunch', rice)))
    const v = view(TODAY, emptyMonth(), plan)
    const month = apply(emptyMonth(), switchMenu({ date: TODAY, view: v, day: undefined, menu: v.menus[1], planRec: plan, now: NOW }))
    expect(view(TODAY, month, plan).menu.id).toBe('b')
  })

  it('adds up what was eaten and what the menu asks for', () => {
    const month = log(log(emptyMonth(), TODAY, plan1, 'breakfast', eaten([egg])), TODAY, plan1, 'lunch', skip)
    const v = view(TODAY, month, plan1)
    expect(v.eaten.kcal).toBe(100)
    expect(v.prescribed.kcal).toBe(200)
  })
})

describe('goals and water of a day', () => {
  const goalMenu = (id, name, kcal = 2000, ...meals) => ({ ...menu(id, name, ...meals), goal: { kcal, water: 2500 } })
  const lunch = meal('Lunch', egg)
  const plan1 = rec(1, 5, goalMenu('a', 'Training', 2000, lunch), goalMenu('b', 'Rest', 1700, lunch))
  const textFix = rec(2, 9, goalMenu('a', 'Training', 2000, meal('Lunch', egg), meal('New')), plan1.plan.menus[1])
  const newGoal = rec(2, NOW + 10, goalMenu('a', 'Training', 2200, lunch))
  const adjust = (values, goals = {}, planRec = plan1, at = NOW, i = 0) => applyGoals(goals, adjustChanges({
    menu: planRec?.plan.menus[i] ?? null, menus: planRec?.plan.menus, publishedAt: planRec?.at, goals, values, now: at }))
  const mine = adjust({ kcal: 1800, water: 2500 })
  const dayOf = (month, date) => month.days[date]
  const eat = (month, date, planRec, goals, extra = {}) => {
    const v = view(date, month, planRec, { goals, mealNames: ['Lunch'], ...extra })
    return logMeal({ date, view: v, day: dayOf(month, date), row: v.rows[0], fields: eaten([egg]), now: NOW })
  }
  const drink = (month, date, planRec, goals, ml = 400) =>
    logWater({ date, view: view(date, month, planRec, { goals }), day: dayOf(month, date), ml, now: NOW })
  const refresh = (month, date, planRec, goals) => dayRefresh({ date, view: view(date, month, planRec, { goals }), day: dayOf(month, date), now: NOW })
  // both days logged with the adjustment in force
  const logged = apply(apply(emptyMonth(), eat(emptyMonth(), YESTERDAY, plan1, mine, { today: YESTERDAY })), eat(emptyMonth(), TODAY, plan1, mine))

  it('the goal in force is the prescribed one with the adjusted fields on top', () => {
    const v = view(TODAY, emptyMonth(), plan1, { goals: mine })
    expect(v).toMatchObject({ water: 0, adjusted: { kcal: 1800 }, dropped: false, adjustId: 'a' })
    expect(v.prescribed).toMatchObject({ kcal: 2000, p: 5, water: 2500 })
    expect(v.goal).toEqual({ ...v.prescribed, kcal: 1800 })
    expect(view(TODAY, emptyMonth(), plan1, { goals: {} })).toMatchObject({ adjusted: null, goal: { kcal: 2000 } })
  })

  it('a past day with a record keeps its adjustment; a blank one follows the current', () => {
    const later = adjust({ kcal: 1500 }, mine)
    expect(dayOf(logged, YESTERDAY).plan.goal).toEqual({ kcal: 1800 })
    expect(view(YESTERDAY, logged, plan1, { goals: later }).adjusted).toEqual({ kcal: 1800 })
    expect(view(TODAY, logged, plan1, { goals: later }).adjusted).toEqual({ kcal: 1500 })
    expect(view('2026-12-20', logged, plan1, { goals: later }).adjusted).toEqual({ kcal: 1500 })
    expect(eat(logged, YESTERDAY, plan1, later).map(c => c.kind)).toEqual(['meal'])
  })

  it('a day with only water keeps its menu after another plan, and is no recorded day', () => {
    const month = apply(emptyMonth(), drink(emptyMonth(), YESTERDAY, plan1, mine))
    expect(view(YESTERDAY, month, newGoal, { goals: mine })).toMatchObject({ ref: '1:5:a', water: 400, dropped: false, goal: { kcal: 1800 } })
    expect(monthSummary(month, '2026-12', { today: TODAY })).toMatchObject({ recorded: 0, planned: 0 })
    const emptied = apply(month, drink(month, YESTERDAY, plan1, mine, 0))
    expect(view(YESTERDAY, emptied, newGoal, { goals: {} }).ref).toBe(`2:${NOW + 10}:a`)
  })

  it('a device that does not know the adjustment never takes it off the day', () => {
    for (const goals of [undefined, {}]) {
      // the plan of the day, one republished with the same numbers, and no plan at all
      for (const planRec of [plan1, textFix, null]) {
        expect(view(TODAY, logged, planRec, { goals }).adjusted).toEqual({ kcal: 1800 })
        expect(dayOf(apply(logged, eat(logged, TODAY, planRec, goals)), TODAY).plan.goal).toEqual({ kcal: 1800 })
        expect(dayOf(apply(logged, drink(logged, TODAY, planRec, goals)), TODAY).plan.goal).toEqual({ kcal: 1800 })
      }
      // other numbers prescribed: it was an adjustment of the old ones
      expect(view(TODAY, logged, newGoal, { goals }).adjusted).toBeNull()
    }
  })

  it('an adjustment made on a newer plan than this device has leaves the copy alone', () => {
    const newer = adjust({ kcal: 1900 }, mine, rec(2, 9, goalMenu('a', 'Training', 2200, lunch)))
    expect(view(TODAY, logged, plan1, { goals: newer })).toMatchObject({ adjusted: { kcal: 1800 }, dropped: false })
  })

  it('a device with an older plan never writes it over a day of a newer one', () => {
    const plan2 = rec(2, 9, goalMenu('a', 'Training', 2200, lunch), plan1.plan.menus[1])
    const adjusted = adjust({ kcal: 1800 }, {}, plan2)
    const month = apply(emptyMonth(), eat(emptyMonth(), TODAY, plan2, adjusted))
    // not read, made on the newer plan, and one from before it that this device would call current or dropped
    for (const goals of [undefined, {}, adjusted, mine, { a: { ...mine.a, at: 3, base: { kcal: 1 } } }]) {
      expect(view(TODAY, month, plan1, { goals })).toMatchObject({
        ref: '2:9:a', canSwitch: false, menus: [{ id: 'a' }], prescribed: { kcal: 2200 }, adjusted: { kcal: 1800 }, dropped: false })
      const ate = eat(month, TODAY, plan1, goals), drank = drink(month, TODAY, plan1, goals, 200)
      expect(ate.map(c => c.kind)).toEqual(['meal'])
      expect(drank.map(c => c.kind)).toEqual(['water'])
      for (const changes of [ate, drank]) expect(dayOf(apply(month, changes), TODAY).plan).toEqual(dayOf(month, TODAY).plan)
      expect(refresh(month, TODAY, plan1, goals)).toEqual([])
    }
    expect(view(TODAY, month, plan2, { goals: adjusted }).canSwitch).toBe(true)
  })

  it('a new prescription drops the adjustment, today only', () => {
    expect(view(TODAY, logged, newGoal, { goals: mine })).toMatchObject({ adjusted: null, dropped: true, goal: { kcal: 2200 } })
    expect(view(YESTERDAY, logged, newGoal, { goals: mine })).toMatchObject({ adjusted: { kcal: 1800 }, dropped: false })
    expect('goal' in dayOf(apply(logged, refresh(logged, TODAY, newGoal, mine)), TODAY).plan).toBe(false)
  })

  it('a republished plan keeps the day on its own menu, of two with one name', () => {
    const twins = (v, at) => rec(v, at, goalMenu('a', 'T', 2000, lunch), goalMenu('b', 'T', 2000, lunch))
    const before = twins(1, 5), goals = adjust({ kcal: 1500 }, {}, before)
    const v = view(TODAY, emptyMonth(), before, { goals })
    const month = apply(emptyMonth(), switchMenu({ date: TODAY, view: v, day: undefined, menu: v.menus[1], planRec: before, goals, now: NOW }))
    expect(view(TODAY, month, twins(2, 9), { goals })).toMatchObject({ ref: '2:9:b', adjusted: null })
  })

  it('logMeal writes the day again when only the adjustment changed', () => {
    const later = adjust({ kcal: 1500 }, mine)
    expect(eat(logged, TODAY, plan1, later).map(c => c.kind)).toEqual(['day', 'meal'])
    expect(eat(logged, TODAY, plan1, mine).map(c => c.kind)).toEqual(['meal'])
  })

  it('switchMenu takes the adjustment of the menu it goes to', () => {
    const both = adjust({ kcal: 1600 }, mine, plan1, NOW, 1)
    const go = goals => switchMenu({ date: TODAY, view: view(TODAY, logged, plan1, { goals }), day: dayOf(logged, TODAY), menu: plan1.plan.menus[1], planRec: plan1, goals, now: NOW })
    expect(dayOf(apply(logged, go(both)), TODAY).plan).toMatchObject({ ref: '1:5:b', goal: { kcal: 1600 } })
    expect('goal' in dayOf(apply(logged, go(mine)), TODAY).plan).toBe(false)
  })

  it('with no plan the general goal is kept with the day, and cleared from it', () => {
    const general = adjust({ kcal: 1900, p: 0 }, {}, null)
    expect(general['*']).toMatchObject({ name: '', goal: { kcal: 1900, p: 0 }, base: {} })
    const changes = eat(emptyMonth(), TODAY, null, general)
    expect(changes[0]).toEqual({ kind: 'day', date: TODAY, at: NOW, ref: null, goal: { kcal: 1900, p: 0 } })
    const month = apply(emptyMonth(), changes)
    const cleared = refresh(month, TODAY, null, adjust({}, general, null))
    expect(cleared).toEqual([{ kind: 'day', date: TODAY, at: NOW + 1, ref: null }])
    expect(apply(month, cleared).days[TODAY].plan).toEqual({ at: NOW + 1, ref: null })
    expect(eat(emptyMonth(), TODAY, null, {}).map(c => c.kind)).toEqual(['meal'])
  })

  it('logWater holds the total to whole ml within the limit, after the menu of the day', () => {
    const changes = drink(emptyMonth(), TODAY, plan1, {}, 200.4)
    expect(changes.map(c => c.kind)).toEqual(['day', 'water'])
    expect(changes[1]).toEqual({ kind: 'water', date: TODAY, at: NOW, ml: 200 })
    const month = apply(emptyMonth(), changes)
    expect(drink(month, TODAY, plan1, {}, 99999)).toEqual([{ kind: 'water', date: TODAY, at: NOW + 1, ml: 20000 }])
    expect(drink(month, TODAY, plan1, {}, -5)[0].ml).toBe(0)
  })

  it('dayRefresh leaves a day with no record alone', () => {
    expect(refresh(emptyMonth(), TODAY, plan1, mine)).toEqual([])
    expect(refresh(logged, TODAY, plan1, mine)).toEqual([])
    expect(refresh(logged, TODAY, plan1, adjust({ kcal: 1500 }, mine))).toHaveLength(1)
  })

  it('a menu with a goal and no meals lists the default ones, and nothing is extra to it', () => {
    const plan = rec(1, 5, goalMenu('a', 'Free'))
    const v = view(TODAY, emptyMonth(), plan, { mealNames: ['Breakfast', 'Lunch'] })
    expect(v.rows.map(r => [r.slot, r.planned, r.extra])).toEqual([['breakfast', null, false], ['lunch', null, false]])
    const month = apply(emptyMonth(), logMeal({ date: YESTERDAY, view: v, day: undefined, row: v.rows[1], fields: { ...eaten([egg]), asPlanned: false }, now: NOW }))
    expect(view(YESTERDAY, month, null).rows).toMatchObject([{ slot: 'lunch', extra: false }])
    expect(monthSummary(month, '2026-12', { today: TODAY })).toMatchObject({ recorded: 1, planned: 0, extra: 0, adherence: null })
    expect(diaryCsv({ '2026-12': month }, { headers: ['Date'], extra: 'extra', changed: 'changed' })).toContain('2026-12-26,Lunch,,Egg')
  })
})

describe('adjustChanges', () => {
  const goalMenu = (id, name = 'Training') => ({ ...menu(id, name, meal('Lunch', food('odd', 'Odd', 33.3))), goal: { kcal: 2000 } })
  const a = goalMenu('a')
  const change = (args, now = NOW) => adjustChanges({ menu: a, menus: [a], publishedAt: 5, goals: {}, now, ...args })
  const old = at => ({ at, name: 'Training', goal: { kcal: 1500 }, base: { kcal: 2000 } })

  it('keeps only the fields that differ, rounded, from the prescribed', () => {
    // carbohydrate prescribed 6.66, shown as 7
    const [c] = change({ values: { kcal: 1800, c: 7, water: 0 } })
    expect(c).toMatchObject({ kind: 'goal', id: 'a', at: NOW, name: 'Training', goal: { kcal: 1800, water: 0 } })
    expect(Object.keys(c.base)).toEqual(['kcal', 'p', 'c', 'f'])
    expect(checkChange(c, NOW)).toBeNull()
  })

  it('the prescribed values take the adjustment back, for good', () => {
    const goals = { a: old(NOW + 50), gone1: old(3), gone2: old(4) }
    const changes = change({ goals, values: { kcal: 2000 } })
    expect(changes.every(c => c.goal === null)).toBe(true)
    expect(changes.map(c => c.id).sort()).toEqual(['a', 'gone1', 'gone2'])
    const after = applyGoals(goals, changes)
    expect(view(TODAY, emptyMonth(), rec(1, 5, a), { goals: after })).toMatchObject({ adjusted: null, dropped: false })
    // even one of the same name that another device sends later
    expect(view(TODAY, emptyMonth(), rec(1, 5, a), { goals: { ...after, gone3: old(6) } }).adjusted).toBeNull()
  })

  it('leaves the mark even with nothing to take back, so the day can be cleared', () => {
    expect(change({ values: {} })).toEqual([{ kind: 'goal', id: 'a', at: NOW, goal: null }])
  })

  it('removes the others of the name first, never a menu of the plan or the general one', () => {
    const b = goalMenu('b'), goals = { b: old(3), left: old(4), '*': { ...old(4), name: 'Training' } }
    const changes = change({ menus: [a, b], goals, values: { kcal: 1800 } })
    expect(changes.map(c => [c.id, c.goal])).toEqual([['left', null], ['a', { kcal: 1800 }]])
  })

  it('sends a name with spaces around as the server takes it, and finds it again', () => {
    const spaced = goalMenu('a', `  ${'n'.repeat(40)} `), renewed = { ...spaced, id: 'a2' }
    const goals = applyGoals({}, change({ menu: spaced, menus: [spaced], values: { kcal: 1800 } }))
    expect(view(TODAY, emptyMonth(), rec(2, 9, renewed), { goals }).adjusted).toEqual({ kcal: 1800 })
  })

  it('is stamped after the plan it was made on, whatever the clock says', () => {
    expect(change({ publishedAt: NOW + 9, values: { kcal: 1800 } })[0].at).toBe(NOW + 10)
  })
})

describe('logMeal', () => {
  const plan = rec(1, 5, menu('a', 'T', meal('Breakfast', { ...bread, subs: bare([tapioca]) })))

  it('writes the menu of the day before its first meal, past a lagging clock', () => {
    const month = { days: { [TODAY]: { plan: { at: NOW + 1000, ref: null }, meals: { breakfast: { at: NOW + 2000, gone: true } } } }, plans: {} }
    const v = view(TODAY, month, plan)
    const changes = logMeal({ date: TODAY, view: v, day: month.days[TODAY], row: v.rows[0], fields: eaten(plan.plan.menus[0].meals[0].items), now: NOW })
    expect(changes.map(c => c.kind)).toEqual(['day', 'meal'])
    expect(changes.map(c => c.at)).toEqual([NOW + 1001, NOW + 2001])
    expect(apply(month, changes).days[TODAY].meals.breakfast.items).toHaveLength(1)
  })

  it('strips subs, keeps no `at` in the entry, and removes with a gone mark', () => {
    const v = view(TODAY, emptyMonth(), plan)
    const args = { date: TODAY, view: v, day: undefined, row: v.rows[0], now: NOW }
    const [, change] = logMeal({ ...args, fields: { skipped: false, asPlanned: true, items: plan.plan.menus[0].meals[0].items, note: 'ok' } })
    expect(change.entry).toEqual({ name: 'Breakfast', time: null, skipped: false, asPlanned: true, items: bare([bread]), note: 'ok' })
    const month = log(emptyMonth(), TODAY, plan, 'breakfast', skip)
    const gone = logMeal({ ...args, day: month.days[TODAY], fields: null })
    expect(gone).toEqual([{ kind: 'meal', date: TODAY, slot: 'breakfast', at: NOW + 1, entry: { gone: true } }])
    expect(apply(month, gone).days[TODAY].meals.breakfast.gone).toBe(true)
  })

  it('gives a past day without a plan no menu change', () => {
    const v = view(YESTERDAY, emptyMonth(), null, { mealNames: ['Lunch'] })
    const changes = logMeal({ date: YESTERDAY, view: v, day: undefined, row: v.rows[0], fields: skip, now: NOW })
    expect(changes.map(c => c.kind)).toEqual(['meal'])
    apply(emptyMonth(), changes)
  })

  it('nextAt is the clock, or just after what is known', () => {
    expect(nextAt(undefined, 100)).toBe(100)
    expect(nextAt(200, 100)).toBe(201)
  })
})

describe('switchMenu', () => {
  const coffee = food('coffee', 'Coffee')
  const plan = rec(1, 5,
    menu('a', 'Training', meal('Breakfast', egg), meal('Pré-treino', rice)),
    menu('b', 'Rest', meal('Breakfast', coffee)))
  const start = () => log(log(emptyMonth(), TODAY, plan, 'breakfast', eaten([egg])), TODAY, plan, 'pre-treino', eaten([rice]))

  it('keeps what was logged, by name, and recomputes asPlanned', () => {
    const month = start()
    const v = view(TODAY, month, plan)
    const changes = switchMenu({ date: TODAY, view: v, day: month.days[TODAY], menu: v.menus[1], planRec: plan, now: 100 })
    expect(changes[0]).toMatchObject({ kind: 'day', ref: '1:5:b' })
    expect(changes.find(c => c.slot === 'breakfast').entry.asPlanned).toBe(false)
    const after = view(TODAY, apply(month, changes), plan)
    expect(after.menu.id).toBe('b')
    expect(after.rows.filter(r => r.entry)).toHaveLength(2)
    expect(after.rows.find(r => r.slot === 'pre-treino').extra).toBe(true)
  })

  it('does nothing for the menu already shown', () => {
    const month = start()
    const v = view(TODAY, month, plan)
    expect(switchMenu({ date: TODAY, view: v, day: month.days[TODAY], menu: v.menus[0], planRec: plan, now: NOW })).toEqual([])
  })
})

describe('asPlanned', () => {
  it('allows a listed substitution and nothing else', () => {
    const withSub = meal('B', { ...bread, subs: [tapioca] })
    expect(asPlanned([bread], withSub)).toBe(true)
    expect(asPlanned([tapioca], withSub)).toBe(true)
    expect(asPlanned([{ ...bread, amount: 80 }], meal('B', bread))).toBe(false)
    expect(asPlanned([bread, tapioca], meal('B', bread))).toBe(false)
    expect(asPlanned([], meal('B', bread))).toBe(false)
    expect(asPlanned([bread], null)).toBe(false)
  })

  it('compares free text items by their text and values', () => {
    const planned = meal('B', { text: 'Fruit', kcal: 60 })
    expect(asPlanned(plannedItems(planned), planned)).toBe(true)
    expect(asPlanned([{ text: 'Fruit', kcal: 90 }], planned)).toBe(false)
  })
})

describe('monthSummary', () => {
  const plan = rec(1, 5, menu('a', 'T', meal('Breakfast', egg), meal('Lunch', rice), meal('Dinner', beans), meal('Free')))

  it('counts planned meals eaten, on recorded days before today', () => {
    let month = log(emptyMonth(), YESTERDAY, plan, 'breakfast', eaten([egg]))
    month = log(month, YESTERDAY, plan, 'lunch', { ...eaten([egg]), asPlanned: false })
    month = log(month, YESTERDAY, plan, 'dinner', skip)
    month = log(log(month, '2026-12-25', plan, 'lunch', eaten([rice])), '2026-12-25', plan, 'lunch', null)
    month = log(month, TODAY, plan, 'breakfast', eaten([egg]))
    expect(monthSummary(month, '2026-12', { today: TODAY, from: '2026-12-20' })).toEqual(
      { recorded: 2, of: 8, planned: 3, done: 2, asPlanned: 1, changed: 1, skipped: 1, blank: 0, extra: 0, adherence: 2 / 3 })
  })

  it('counts blank and extra meals, and nothing outside the range', () => {
    let month = log(emptyMonth(), '2026-12-10', plan, 'breakfast', eaten([egg]))
    month = log(month, '2026-12-10', plan, 'x-1', eaten([egg]))
    expect(monthSummary(month, '2026-12', { today: TODAY })).toMatchObject({ recorded: 1, of: 27, planned: 3, done: 1, blank: 2, extra: 1 })
    expect(monthSummary(month, '2026-12', { today: TODAY, from: '2026-12-11' })).toMatchObject({ recorded: 0, of: 17, planned: 0, extra: 0, adherence: null })
    expect(monthSummary(undefined, '2026-11', { today: TODAY })).toMatchObject({ recorded: 0, of: 30, adherence: null })
    expect(monthSummary(undefined, '2026-11', { today: TODAY, from: '2026-12-01' }).of).toBe(0)
  })

  it('a day with no menu is recorded, and its meals are no extra ones', () => {
    const month = log(emptyMonth(), YESTERDAY, null, 'lunch', eaten([egg]))
    expect(monthSummary(month, '2026-12', { today: TODAY })).toMatchObject({ recorded: 1, planned: 0, extra: 0 })
  })
})

describe('across months', () => {
  const plan = rec(1, 5, menu('a', 'Training', meal('Lunch', rice)), menu('b', 'Rest', meal('Lunch', beans)))

  it('lastMenuName is the menu of the newest logged day before the date', () => {
    const nov = log(emptyMonth(), '2026-11-30', plan, 'lunch', eaten([rice]))
    const v = view(YESTERDAY, emptyMonth(), plan)
    const dec = apply(emptyMonth(), switchMenu({ date: YESTERDAY, view: v, day: undefined, menu: v.menus[1], planRec: plan, now: NOW }))
    const months = { '2026-11': nov, '2026-12': log(dec, YESTERDAY, plan, 'lunch', eaten([beans])) }
    expect(lastMenuName(months, TODAY)).toBe('Rest')
    expect(lastMenuName(months, YESTERDAY)).toBe('Training')
    expect(lastMenuName(months, '2026-11-30')).toBeNull()
  })

  it('recentItems repeats no food, newest first', () => {
    const months = {
      '2026-11': log(emptyMonth(), '2026-11-30', plan, 'lunch', eaten([egg, bread])),
      '2026-12': log(emptyMonth(), YESTERDAY, plan, 'lunch', eaten([rice, egg, { text: 'Coffee' }])),
    }
    expect(recentItems(months).map(i => i.food)).toEqual(['rice', 'egg', 'bread'])
    expect(recentItems(months, 2)).toHaveLength(2)
  })

  const labels = { headers: ['Date', 'Meal', 'Status', 'Food', 'Qty', 'Unit', 'kcal', 'P', 'C', 'F', 'Fib', 'Note'], asPlanned: 'as planned', changed: 'changed', extra: 'extra', skipped: 'skipped' }

  it('diaryCsv writes one row per item and marks the status', () => {
    let month = log(emptyMonth(), YESTERDAY, plan, 'lunch', { ...eaten([food('evil', '=cmd'), { text: 'Soup, hot', kcal: 90 }]), note: 'late' })
    month = log(month, YESTERDAY, plan, 'x-1', eaten([egg]))
    month = log(month, TODAY, plan, 'lunch', skip)
    month = log(month, '2026-12-25', plan, 'lunch', { ...eaten([rice]), asPlanned: false })
    expect(diaryCsv({ '2026-12': month }, labels).split('\r\n')).toEqual([
      'Date,Meal,Status,Food,Qty,Unit,kcal,P,C,F,Fib,Note',
      '2026-12-25,Lunch,changed,Rice,50,g,100,5,10,2.5,1,',
      "2026-12-26,Lunch,as planned,'=cmd,50,g,100,5,10,2.5,1,late",
      '2026-12-26,Lunch,as planned,"Soup, hot",,,90,,,,,',
      '2026-12-26,x-1,extra,Egg,50,g,100,5,10,2.5,1,',
      '2026-12-27,Lunch,skipped,,,,,,,,,',
      '',
    ])
  })

  it('diaryCsv has the note of a skipped meal', () => {
    const days = { '2026-12-27': { meals: { lunch: { at: 1, name: 'Lunch', time: null, ...skip, note: 'travelling' } } } }
    expect(diaryCsv({ '2026-12': { days, plans: {} } }, labels)).toContain('\r\n2026-12-27,Lunch,skipped,,,,,,,,,travelling\r\n')
  })

  it('diaryCsv adds the water and the goal of the student to the days that have them', () => {
    const days = {
      '2026-12-26': { plan: { at: 1, ref: null, goal: { kcal: 1800, p: 0, water: 2500 } }, water: { at: 1, ml: 1200 }, meals: {} },
      '2026-12-27': { plan: { at: 1, ref: null, goal: { f: 50 } }, water: { at: 1, ml: 100 }, meals: {} },
      // emptied again: its goal says nothing
      '2026-12-28': { plan: { at: 1, ref: null, goal: { f: 50 } }, water: { at: 1, ml: 0 }, meals: { lunch: { at: 1, gone: true } } },
    }
    expect(diaryCsv({ '2026-12': { days, plans: {} } }, { ...labels, water: 'Water', goal: "Student's goal" }).split('\r\n').slice(1, -1)).toEqual([
      '2026-12-26,Water,,,1200,ml,,,,,,',
      "2026-12-26,Student's goal,,,2500,ml,1800,0,,,,",
      '2026-12-27,Water,,,100,ml,,,,,,',
      "2026-12-27,Student's goal,,,,,,,,50,,",
    ])
  })

  it('diaryCsv leaves the situation empty on a day with no menu, and still says skipped', () => {
    let month = log(emptyMonth(), YESTERDAY, null, 'lunch', eaten([egg]))
    month = log(month, YESTERDAY, null, 'dinner', skip)
    expect(diaryCsv({ '2026-12': month }, labels).split('\r\n').slice(1, -1)).toEqual([
      '2026-12-26,lunch,,Egg,50,g,100,5,10,2.5,1,',
      '2026-12-26,dinner,skipped,,,,,,,,,',
    ])
  })
})
