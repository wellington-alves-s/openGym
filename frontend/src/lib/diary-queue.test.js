import { describe, expect, it } from 'vitest'
import { applyToFoods, applyToMonth, emptyDiaryFoods } from '../../../api/diary.js'
import { bankChanges, bankDoc, batches, changeKey, emptyFoods, emptyMonth, enqueue, mergeFoods, mergeMonth, newest, overlayFoods, overlayMonth, settle, waitingEntries } from './diary-queue.js'

const meal = (at, slot = 'lunch', over = {}) => ({ kind: 'meal', date: '2026-12-27', slot, at, entry: { name: 'Lunch', time: null, skipped: false, asPlanned: true, items: [], note: '' }, ...over })
const dayOf = (at, ref = '1:1:a', over = {}) => ({ kind: 'day', date: '2026-12-27', at, ref, menu: { id: 'a', name: 'Day', meals: [] }, ...over })
const list = q => Object.values(q)
const month = (slot, at, extra = {}) => ({ days: { '2026-12-27': { meals: { [slot]: { at, name: slot, ...extra } } } }, plans: {} })

describe('the send queue', () => {
  it('names each unit of writing', () => {
    expect([meal(1), dayOf(1), { kind: 'food', id: 'x' }, { kind: 'measures', food: 'x' }].map(changeKey))
      .toEqual(['m|2026-12-27|lunch', 'd|2026-12-27', 'f|x', 's|x'])
    expect(changeKey({ kind: 'water', date: '2026-12-27' })).toBe('w|2026-12-27')
    expect(changeKey({ kind: 'goal', id: 'a' })).toBe('g|a')
  })
  it('keeps the edit made while the send was out', () => {
    const sent = [meal(10)]
    const queue = enqueue(enqueue({}, sent[0]), meal(11))
    expect(list(settle(queue, sent, [{ ok: true, at: 10 }]))).toEqual([meal(11)])
  })
  it('an edit stamped no later than the queued one still replaces it', () => {
    const [kept] = list(enqueue(enqueue({}, meal(10)), meal(5, 'lunch', { entry: { gone: true } })))
    expect(kept).toMatchObject({ at: 11, entry: { gone: true } })
  })
  it('a clock ahead still empties the queue', () => {
    expect(settle(enqueue({}, meal(99)), [meal(99)], [{ ok: true, at: 50 }])).toEqual({})
  })
  it('a change with no answer stays', () => {
    expect(list(settle(enqueue({}, meal(1)), [meal(1)], []))).toEqual([meal(1)])
  })
  it('a refused change stays, marked, and is not sent again until edited', () => {
    const q = settle(enqueue({}, meal(1)), [meal(1)], [{ ok: false, code: 'month-full' }])
    expect(list(q)[0].refused).toBe('month-full')
    expect(batches(q)).toEqual([])
    expect(batches(enqueue(q, meal(2)))).toEqual([[meal(2)]])
  })
  it('splits by count and by bytes, day changes first', () => {
    const many = Array.from({ length: 101 }, (_, i) => meal(1, 's' + i)).reduce(enqueue, {})
    expect(batches(many).map(b => b.length)).toEqual([100, 1])

    const big = note => [meal(1, 'a'), meal(1, 'b')].map(c => ({ ...c, entry: { ...c.entry, note } })).reduce(enqueue, {})
    expect(batches(big('x'.repeat(500000))).map(b => b.length)).toEqual([1, 1])
    // 500 000 bytes in 250 000 characters: `length` would let both in one
    expect(batches(big('é'.repeat(250000))).map(b => b.length)).toEqual([1, 1])
    // one change over the ceiling still goes, alone
    expect(batches(big('x'.repeat(1000000))).map(b => b.length)).toEqual([1, 1])

    expect(batches([meal(1), dayOf(1)].reduce(enqueue, {}))[0].map(c => c.kind)).toEqual(['day', 'meal'])
  })
  it('joins two copies by the newest at of each key', () => {
    expect(list(newest(enqueue({}, meal(5)), enqueue({}, meal(3))))).toEqual([meal(5)])
    expect(list(newest(enqueue({}, meal(3)), enqueue({}, meal(5))))).toEqual([meal(5)])
  })
})

describe('waitingEntries', () => {
  it('counts a meal once with its day, a menu alone too, and leaves out what was refused', () => {
    const q = list => list.reduce((all, c) => enqueue(all, c), {})
    expect(waitingEntries({})).toBe(0)
    expect(waitingEntries(q([dayOf(1), meal(1)]))).toBe(1)
    expect(waitingEntries(q([dayOf(1), meal(1), meal(1, 'dinner')]))).toBe(2)
    expect(waitingEntries(q([dayOf(1)]))).toBe(1)
    const refused = settle(q([dayOf(1), meal(1)]), [meal(1)], [{ ok: false }])
    expect(waitingEntries(refused)).toBe(1)
    expect(waitingEntries(settle(refused, [dayOf(1)], [{ ok: true }]))).toBe(0)
  })
  it('counts water, a goal and the day change that goes with them as one entry', () => {
    const q = list => list.reduce((all, c) => enqueue(all, c), {})
    const water = { kind: 'water', date: '2026-12-27', at: 1, ml: 200 }
    const goal = { kind: 'goal', id: 'a', at: 1, goal: null }
    const tomorrow = dayOf(1, '1:1:a', { date: '2026-12-28' })
    expect(waitingEntries(q([water]))).toBe(1)
    expect(waitingEntries(q([water, dayOf(1)]))).toBe(1)
    expect(waitingEntries(q([meal(1), water, dayOf(1)]))).toBe(2)
    expect(waitingEntries(q([goal]))).toBe(1)
    expect(waitingEntries(q([goal, dayOf(1), tomorrow]))).toBe(1)
    expect(waitingEntries(q([water, tomorrow]))).toBe(2)
    const refused = settle(q([goal, dayOf(1)]), [goal], [{ ok: false }])
    expect(waitingEntries(refused)).toBe(1)
  })
})

describe('overlay and merge', () => {
  it('shows what waits over the month, the newest of each', () => {
    const doc = month('lunch', 5)
    const q = [meal(9), meal(2, 'dinner'), dayOf(3), meal(1, 'other', { date: '2027-01-01' })].reduce(enqueue, {})
    const day = overlayMonth(doc, '2026-12', q).days['2026-12-27']
    expect(day.meals.lunch).toMatchObject({ at: 9, name: 'Lunch' })
    expect(day.meals.dinner.at).toBe(2)
    expect(day.plan).toEqual({ at: 3, ref: '1:1:a' })
    expect(overlayMonth(doc, '2026-12', q).plans['1:1:a'].name).toBe('Day')
    expect(Object.keys(overlayMonth(doc, '2026-12', q).days)).toEqual(['2026-12-27'])
    expect(overlayMonth(doc, '2026-12', enqueue({}, meal(4))).days['2026-12-27'].meals.lunch.name).toBe('lunch')
  })
  it('a removal overlays as a gone mark', () => {
    const q = enqueue({}, meal(9, 'lunch', { entry: { gone: true } }))
    expect(overlayMonth(month('lunch', 5), '2026-12', q).days['2026-12-27'].meals.lunch).toEqual({ at: 9, gone: true })
  })
  it('a slot called like a prototype property is a plain key', () => {
    const q = enqueue({}, meal(1, 'constructor'))
    expect(overlayMonth(emptyMonth(), '2026-12', q).days['2026-12-27'].meals.constructor.at).toBe(1)
  })
  it('merges by at, gone like any other, and drops unused menus', () => {
    const a = { days: { '2026-12-27': { plan: { at: 1, ref: '1:1:a' }, meals: { x: { at: 5 }, y: { at: 1 } } } }, plans: { '1:1:a': 'A' } }
    const b = { days: { '2026-12-27': { plan: { at: 2, ref: '1:1:b' }, meals: { x: { at: 4 }, y: { at: 2, gone: true } } } }, plans: { '1:1:b': 'B' } }
    const merged = { days: { '2026-12-27': { plan: { at: 2, ref: '1:1:b' }, meals: { x: { at: 5 }, y: { at: 2, gone: true } } } }, plans: { '1:1:b': 'B' } }
    expect(mergeMonth(a, b)).toEqual(merged)
    expect(mergeMonth(b, a)).toEqual(merged)
    expect(mergeFoods({ foods: { f: { at: 2, gone: true } }, measures: { f: { at: 1, list: [] } } }, { foods: { f: { at: 1 } }, measures: { f: { at: 3, list: [] } } }))
      .toEqual({ foods: { f: { at: 2, gone: true } }, measures: { f: { at: 3, list: [] } } })
  })
})

describe('water and goals, as the server writes them', () => {
  const date = '2026-12-27', now = 100
  const water = (at, ml) => ({ kind: 'water', date, at, ml })
  const overlay = (doc, c) => overlayMonth(doc, '2026-12', enqueue({}, c))
  // a day with a plan and its goal, water and a meal
  const full = [dayOf(5, '1:1:a', { goal: { kcal: 2000 } }), water(5, 500), meal(5)].reduce((doc, c) => applyToMonth(doc, c, now).month, emptyMonth())

  it.each([
    ['water', water(9, 800)],
    ['no water at all', water(9, 0)],
    ['older water', water(1, 800)],
    ['a day with a goal', dayOf(9, '1:1:a', { goal: { kcal: 0, water: 3000 } })],
    ['a day without a goal', dayOf(9)],
    ['a day with an empty goal', dayOf(9, '1:1:a', { goal: {} })],
    ['an older day', dayOf(1)],
    ['a day with no plan, only a goal', dayOf(9, null, { menu: undefined, goal: { p: 100 } })],
  ])('%s', (_, change) => {
    for (const doc of [emptyMonth(), full]) expect(overlay(doc, change).days).toStrictEqual(applyToMonth(doc, change, now).month.days)
  })
  it('water alone brings no plan', () => {
    expect(overlay(emptyMonth(), water(1, 200)).days[date]).toStrictEqual({ water: { at: 1, ml: 200 }, meals: {} })
  })
  it('joins the water of two copies, and never drops the only one', () => {
    const copy = at => ({ days: { [date]: { water: { at, ml: at * 100 }, meals: {} } }, plans: {} })
    const none = month('lunch', 1)
    expect(mergeMonth(copy(1), copy(2)).days[date].water).toEqual({ at: 2, ml: 200 })
    expect(mergeMonth(copy(2), copy(1)).days[date].water).toEqual({ at: 2, ml: 200 })
    expect(mergeMonth(copy(1), none).days[date].water).toEqual({ at: 1, ml: 100 })
    expect(mergeMonth(none, copy(1)).days[date].water).toEqual({ at: 1, ml: 100 })
    expect(mergeMonth(none, none).days[date]).not.toHaveProperty('water')
  })
  it('writes an adjusted goal and its removal', () => {
    const set = (at, goal) => ({ kind: 'goal', id: '*', at, name: '', goal, base: { kcal: 2000 } })
    let server = emptyDiaryFoods(), device = emptyFoods()
    for (const change of [set(5, { kcal: 1800 }), set(3, { kcal: 1 }), { kind: 'goal', id: '*', at: 9, goal: null }]) {
      server = applyToFoods(server, change, now).doc
      device = overlayFoods(device, enqueue({}, change))
      expect(device).toStrictEqual(server)
    }
    expect(device.goals['*']).toStrictEqual({ at: 9, gone: true })
  })
  it('joins the goals of two copies, and creates none where neither has them', () => {
    const goals = at => ({ ...emptyFoods(), goals: { a: { at, gone: true } } })
    expect(mergeFoods(goals(1), goals(2)).goals.a.at).toBe(2)
    expect(mergeFoods(goals(2), goals(1)).goals.a.at).toBe(2)
    expect(mergeFoods(goals(1), emptyFoods()).goals.a.at).toBe(1)
    expect(mergeFoods(emptyFoods(), goals(1)).goals.a.at).toBe(1)
    expect(mergeFoods(emptyFoods(), emptyFoods())).not.toHaveProperty('goals')
  })
})

describe('the food bank', () => {
  const food = (id, name) => ({ id, name, unit: 'g', per100: { kcal: 1, p: 1, c: 1, f: 1, fib: 1 } })
  const doc = { foods: { a: { at: 100, food: food('a', 'A') }, b: { at: 1, food: food('b', 'B') }, z: { at: 1, gone: true } }, measures: { a: { at: 1, list: [{ name: 'cup', grams: 1 }] }, b: { at: 1, list: [] } } }

  it('lists the live foods and measures', () => {
    expect(bankDoc(doc)).toEqual({ foods: [food('a', 'A'), food('b', 'B')], measures: { a: [{ name: 'cup', grams: 1 }] } })
    expect(bankDoc(emptyFoods())).toEqual({ foods: [], measures: {} })
  })
  it('turns an edit of the bank into changes, only for what changed', () => {
    const before = bankDoc(doc)
    expect(bankChanges(before, structuredClone(before), doc, 5)).toEqual([])
    const after = { foods: [food('a', 'A2'), food('n', 'N')], measures: {} }
    const changes = bankChanges(before, after, doc, 5)
    expect(changes).toEqual([
      { kind: 'food', id: 'a', at: 101, food: food('a', 'A2') },   // after what is known, though the clock says 5
      { kind: 'food', id: 'b', at: 5, food: null },
      { kind: 'food', id: 'n', at: 5, food: food('n', 'N') },
      { kind: 'measures', food: 'a', at: 5, list: [] },
    ])
    expect(bankDoc(overlayFoods(doc, changes.reduce(enqueue, {})))).toEqual({ foods: [food('a', 'A2'), food('n', 'N')], measures: {} })
  })
  it('a food created again takes the at of its gone mark into account', () => {
    expect(bankChanges(bankDoc(doc), { foods: [...bankDoc(doc).foods, food('z', 'Z')], measures: bankDoc(doc).measures }, { ...doc, foods: { ...doc.foods, z: { at: 50, gone: true } } }, 5)[0].at).toBe(51)
  })
})
