import { describe, it, expect } from 'vitest'
import { periodOf, reportOf, stepPeriod } from './diet-report.js'
import { monthSummary } from './diary.js'
import { goalBase } from './goals.js'

// a Wednesday, so a Monday week has days on both sides of it
const TODAY = '2026-12-16', MON = '2026-12-14', TUE = '2026-12-15', TOMORROW = '2026-12-17'

// 100 kcal, p 5, c 10, f 2.5 per 50 g
const food = (id, name, amount = 50) => ({ food: id, name, unit: 'g', per100: { kcal: 200, p: 10, c: 20, f: 5, fib: 2 }, amount })
const egg = food('egg', 'Egg'), rice = food('rice', 'Rice'), beans = food('beans', 'Beans')
const meal = (name, ...items) => ({ id: name, name, time: null, note: '', items })
const training = goal => ({ id: 'a', name: 'Training', ...(goal && { goal }), meals: [meal('Breakfast', egg), meal('Lunch', rice), meal('Dinner', beans)] })
const GOAL = { kcal: 2000, p: 100, water: 2000 }
const PRESCRIBED = { kcal: 2000, p: 100, c: 30, f: 7.5, water: 2000 }
const rec = (...menus) => ({ v: 1, at: 5, note: '', plan: { until: null, note: '', menus } })

const ate = (name, ...items) => ({ at: 9, name, time: null, skipped: false, asPlanned: true, items, note: '' })
const skip = name => ({ at: 9, name, time: null, skipped: true, asPlanned: false, items: [], note: '' })

/** A month of days [menu, meals, { water, goal }]; each menu is kept under its own ref. */
function monthOf(days) {
  const month = { days: {}, plans: {} }
  for (const [date, [menu, meals, { water, goal } = {}]] of Object.entries(days)) {
    const ref = menu ? `1:5:${menu.id}:${JSON.stringify(menu.goal ?? {})}` : null
    if (menu) month.plans[ref] = menu
    month.days[date] = { plan: { at: 9, ref, ...(goal && { goal }) }, ...(water !== undefined && { water: { at: 9, ml: water } }), meals }
  }
  return month
}

const report = (days, extra = {}) => reportOf({
  months: { '2026-12': monthOf(days) }, from: MON, to: '2026-12-20', today: TODAY, kind: 'week',
  planRec: rec(training(GOAL)), goals: {}, measure: 'own', mealNames: [], ...extra,
})
const dayReport = (days, date, extra) => report(days, { from: date, to: date, kind: 'day', ...extra })
const lunch = (menu = training(GOAL), opts) => [menu, { lunch: ate('Lunch', rice) }, opts]

describe('periods', () => {
  it('a day, a week from the chosen weekday and a month, with the months they touch', () => {
    expect(periodOf('day', TODAY, 1)).toEqual({ from: TODAY, to: TODAY, months: ['2026-12'] })
    expect(periodOf('week', '2026-12-01', 1)).toEqual({ from: '2026-11-30', to: '2026-12-06', months: ['2026-11', '2026-12'] })
    expect(periodOf('week', '2026-12-01', 0).from).toBe('2026-11-29')
    expect(periodOf('month', '2028-02-10', 1)).toEqual({ from: '2028-02-01', to: '2028-02-29', months: ['2028-02'] })
  })

  it('steps by days, weeks and months', () => {
    expect(stepPeriod('day', '2026-12-31', 1)).toBe('2027-01-01')
    expect(stepPeriod('week', TODAY, -1)).toBe('2026-12-09')
    expect(stepPeriod('month', '2026-03-31', -1)).toBe('2026-02-01')
    expect(stepPeriod('month', '2026-12-05', 1)).toBe('2027-01-01')
  })
})

describe('which days count', () => {
  const days = { [MON]: lunch(), [TODAY]: lunch(undefined, { water: 900 }), [TOMORROW]: lunch(undefined, { water: 900 }) }

  it('leaves today and tomorrow out of a week, but draws the bar of today', () => {
    const r = report(days)
    expect(r).toMatchObject({ days: 1, eaten: { kcal: 100, p: 5, c: 10, f: 2.5 }, planned: 3, done: 1, water: null })
    expect(r.meals).toEqual([{ name: 'Lunch', kcal: 100, share: 1 }])
    expect(r.top.kcal).toEqual([{ name: 'Rice', value: 100 }])
    expect(r.bars).toEqual([{ date: MON, kcal: 100, goal: 2000 }, { date: TUE, kcal: null, goal: 2000 }, { date: TODAY, kcal: 100, goal: 2000 }])
  })

  it('counts the day itself in a day report, today and tomorrow alike', () => {
    expect(dayReport(days, TODAY)).toMatchObject({ days: 1, water: { avg: 900, days: 1 } })
    expect(dayReport(days, TOMORROW)).toMatchObject({ days: 1, bars: [] })
  })

  it('a day with only water counts for the water and not for the days; one with only a skipped meal is a day', () => {
    const r = report({ [MON]: [training(GOAL), {}, { water: 1000 }], [TUE]: [training(GOAL), { lunch: skip('Lunch') }, { water: 2000 }] })
    expect(r).toMatchObject({ days: 1, water: { avg: 1500, days: 2 }, planned: 3, done: 0, eaten: { kcal: 0 }, meals: [] })
    expect(r.bars.map(b => b.kcal)).toEqual([null, 0, null])
  })

  it('counts planned and done as the month summary does', () => {
    const days = {
      [MON]: [training(), { breakfast: skip('Breakfast'), lunch: ate('Lunch', rice), 'x-1': ate('Supper', egg) }],
      [TUE]: [training(), { dinner: ate('Dinner', beans) }],
      [TODAY]: lunch(),
    }
    const sum = monthSummary(monthOf(days), '2026-12', { today: TODAY })
    expect(sum).toMatchObject({ planned: 6, done: 2 })
    expect(report(days, { from: '2026-12-01', to: '2026-12-31', kind: 'month' })).toMatchObject({ planned: sum.planned, done: sum.done })
  })
})

describe('the goal of a report', () => {
  it('averages a field over the days that have it, keeps a zero and carries no fiber', () => {
    const bare = { id: 'b', name: 'Free', meals: [] }
    const r = report({ [MON]: lunch(training({ kcal: 1000, water: 0 })), [TUE]: lunch(bare) })
    expect(r.goal).toEqual({ kcal: 1000, p: 15, c: 30, f: 7.5, water: 0 })
    expect(r.bars[1]).toEqual({ date: TUE, kcal: 100 })
    expect(r.uses).toBeUndefined()
  })

  it("measures by the student's goal or by the prescribed one, and says what the student uses", () => {
    // the trainer's side: no plan and no adjustments at hand, only the copies of the days
    const days = { [MON]: lunch(undefined, { goal: { p: 150 } }), [TUE]: lunch() }
    const trainer = { planRec: null, goals: undefined }
    const own = report(days, trainer)
    const prescribed = report(days, { ...trainer, measure: 'prescribed' })
    expect(own.goal).toEqual({ ...PRESCRIBED, p: 125 })
    expect(own.uses).toBeUndefined()
    expect(prescribed.goal).toEqual(PRESCRIBED)
    expect(prescribed.uses).toEqual({ p: 125 })
  })

  it("averages the student's goal over the same days as the prescribed one", () => {
    const rest = { id: 'r', name: 'Rest', goal: { kcal: 1700 }, meals: [] }
    const r = report({ [MON]: lunch(), [TUE]: lunch(rest, { goal: { kcal: 1800 } }) }, { planRec: null, goals: undefined, measure: 'prescribed' })
    expect(r.goal.kcal).toBe(1850)
    expect(r.uses).toEqual({ kcal: 1900 })
  })

  it('takes the water goal from the days with water, as their average', () => {
    const other = { id: 'r', name: 'Rest', goal: { kcal: 1700, water: 3000 }, meals: [] }
    const dry = { id: 'd', name: 'Dry', goal: { kcal: 1700 }, meals: [] }
    const trainer = { planRec: null, goals: undefined, measure: 'prescribed' }
    const r = report({ [MON]: lunch(undefined, { water: 1500, goal: { water: 2500 } }), [TUE]: lunch(other, { goal: { water: 4000 } }) }, trainer)
    expect(r).toMatchObject({ water: { avg: 1500, days: 1 }, goal: { kcal: 1850, water: 2000 }, uses: { water: 2500 } })
    // adjusted only on a day out of the average
    expect(report({ [MON]: lunch(undefined, { water: 1500 }), [TUE]: lunch(other, { goal: { water: 4000 } }) }, trainer).uses).toBeUndefined()
    // no goal on the day with water: another day's is not borrowed
    expect('water' in report({ [MON]: lunch(dry, { water: 1500 }), [TUE]: lunch(other) }, trainer).goal).toBe(false)
  })

  it('a day with only water has its water goal and no other; with no water the recorded days give it', () => {
    const only = { [MON]: [training(GOAL), {}, { water: 900 }] }
    expect(dayReport(only, MON)).toMatchObject({ days: 0, water: { avg: 900, days: 1 } })
    expect(dayReport(only, MON).goal).toEqual({ water: 2000 })
    expect(report({ [MON]: lunch() })).toMatchObject({ water: null, goal: PRESCRIBED })
  })

  it('uses the current adjustment on today', () => {
    const goals = { a: { at: 9, name: 'Training', goal: { kcal: 1800 }, base: goalBase(training(GOAL)) } }
    expect(dayReport({}, TODAY, { goals })).toMatchObject({ days: 0, goal: {}, bars: [{ date: TODAY, kcal: null, goal: 1800 }] })
    expect(dayReport({ [TODAY]: lunch() }, TODAY, { goals }).goal).toEqual({ ...PRESCRIBED, kcal: 1800 })
  })

  it('a past day keeps its goal after a new plan', () => {
    expect(report({ [MON]: lunch() }, { planRec: { ...rec(training({ kcal: 3000 })), at: 99 } }).goal).toEqual(PRESCRIBED)
  })

  it('a blank day follows the menu used last', () => {
    const rest = { id: 'r', name: 'Rest', goal: { kcal: 1500 }, meals: [] }
    const r = report({ [MON]: lunch(rest) }, { planRec: rec(training(GOAL), rest) })
    expect(r.bars.at(-1)).toEqual({ date: TODAY, kcal: null, goal: 1500 })
  })
})

describe('meals and what weighs most', () => {
  it('adds meals by name, extras too, and keeps the five biggest foods without zeros', () => {
    const oil = { food: 'oil', name: 'Oil', unit: 'g', per100: { kcal: 900, p: 0, c: 0, f: 100, fib: 0 }, amount: 100 }
    const others = [1, 2, 3, 4].map(n => food('x' + n, 'X' + n, n * 10))
    const r = report({
      [MON]: [training(), { 'x-1': ate('Supper', oil), 'x-2': ate('Supper', egg), lunch: ate('Lunch', rice, ...others) }],
    })
    expect(r.meals).toEqual([{ name: 'Supper', kcal: 1000, share: 1000 / 1300 }, { name: 'Lunch', kcal: 300, share: 300 / 1300 }])
    expect(r.top.kcal.map(x => x.name)).toEqual(['Oil', 'Rice', 'Egg', 'X4', 'X3'])
    expect(r.top.f[0]).toEqual({ name: 'Oil', value: 100 })
    expect(r.top.p.map(x => x.name)).not.toContain('Oil')
    expect(r.partial).toBe(false)
  })

  it('a text with no values: partial, a share of zero and nothing that weighs', () => {
    const r = report({ [MON]: [null, { lunch: ate('Lunch', { text: 'Coffee' }) }] })
    expect(r).toMatchObject({ days: 1, partial: true, goal: {}, meals: [{ name: 'Lunch', kcal: 0, share: 0 }], top: { kcal: [], p: [], c: [], f: [] } })
  })

  it('a text with values weighs under its own words', () => {
    expect(report({ [MON]: [null, { lunch: ate('Lunch', { text: 'Cake', kcal: 300 }) }] }).top.kcal).toEqual([{ name: 'Cake', value: 300 }])
  })

  it('an empty period has no days and no NaN', () => {
    const r = report({})
    expect(r).toMatchObject({ days: 0, eaten: { kcal: 0, p: 0, c: 0, f: 0 }, goal: {}, planned: 0, done: 0, meals: [], top: { kcal: [] }, water: null, partial: false })
    expect(reportOf({ months: {}, from: MON, to: TUE, today: TODAY, kind: 'week', planRec: null, measure: 'prescribed', mealNames: [] }))
      .toMatchObject({ days: 0, goal: {}, bars: [{ date: MON, kcal: null }, { date: TUE, kcal: null }] })
  })
})
