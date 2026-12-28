import { describe, it, expect } from 'vitest'
import {
  asPlanned, dayView, diaryCsv, lastMenuName, logMeal, menuSlots, monthSummary, nextAt, planRef,
  plannedItems, recentItems, slotOf, snapshotMenu, switchMenu,
} from './diary.js'
// the server's own rules: every change built here has to pass them
import { applyToMonth, checkChange, emptyMonth } from '../../../api/diary.js'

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
    expect(view('2026-12-20', logged(), null)).toMatchObject({ menu: null, ref: null, rows: [], target: null })
  })

  it('without a menu lists the default meals, with no target', () => {
    const v = view(TODAY, undefined, null, { mealNames: ['Café da manhã', 'Almoço'] })
    expect(v.rows).toEqual([
      { slot: 'cafe da manha', name: 'Café da manhã', time: null, planned: null, entry: null, extra: false },
      { slot: 'almoco', name: 'Almoço', time: null, planned: null, entry: null, extra: false },
    ])
    expect(v).toMatchObject({ menu: null, menus: [], ref: null, canSwitch: false, target: null })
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
    expect(v.target.kcal).toBe(200)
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

  it('diaryCsv leaves the situation empty on a day with no menu, and still says skipped', () => {
    let month = log(emptyMonth(), YESTERDAY, null, 'lunch', eaten([egg]))
    month = log(month, YESTERDAY, null, 'dinner', skip)
    expect(diaryCsv({ '2026-12': month }, labels).split('\r\n').slice(1, -1)).toEqual([
      '2026-12-26,lunch,,Egg,50,g,100,5,10,2.5,1,',
      '2026-12-26,dinner,skipped,,,,,,,,,',
    ])
  })
})
