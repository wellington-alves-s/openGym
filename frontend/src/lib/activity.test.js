import { describe, it, expect } from 'vitest'
import { periodTotals, workoutsInPeriod, regionShare, kindShare, deltaPct } from './activity.js'
import { makeSideSet, toggleSide } from './workout-model.js'
import { EXDB } from './exercises.js'
import { isoOf } from './format.js'

const TODAY = '2026-01-03'
const LIFT = EXDB.find(e => e.cat === 'strength').id
const STRETCH = EXDB.find(e => e.cat === 'stretching').id

const shift = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d) }
const set = (extra = {}) => ({ w: 100, r: 5, done: true, ...extra })
const sideDone = () => toggleSide(toggleSide(makeSideSet({ w: 10, r: 16 }), 'L'), 'R')
const workout = (d, sets = [set()], id = LIFT) => ({
  d,
  start: new Date((d || TODAY) + 'T12:00:00').getTime(),
  end: new Date((d || TODAY) + 'T13:00:00').getTime(),
  entries: [{ id, sets }],
})
const totals = (workouts, days = 7, today = TODAY, S = {}) => periodTotals({ ...S, workouts }, days, today)

describe('periodTotals', () => {
  it.each([7, 14, 28, 90])('splits a %i day period from the one before it', days => {
    const at = n => workout(shift(TODAY, n))
    expect(totals([at(1 - days)], days).sets).toBe(1)
    expect(totals([at(-days)], days)).toMatchObject({ sets: 0, prev: { sets: 1 } })
    expect(totals([at(1 - 2 * days)], days)).toMatchObject({ sets: 0, prev: { sets: 1 } })
    expect(totals([at(-2 * days)], days)).toMatchObject({ sets: 0, prev: { sets: 0 } })
    expect(totals([at(1)], days)).toMatchObject({ sets: 0, prev: { sets: 0 } })
    expect(workoutsInPeriod([at(1), at(0), at(1 - days), at(-days)], days, TODAY)).toEqual([at(0), at(1 - days)])
  })

  it('adds up time, sets, reps and volume, one daily value per day', () => {
    const out = totals([workout(TODAY), workout(TODAY), workout(shift(TODAY, -2))])
    expect(out).toMatchObject({ time: 3 * 3600000, sets: 3, reps: 15, volume: 1500, to: TODAY })
    expect(out.daily.sets).toEqual([0, 0, 0, 0, 1, 0, 2])
    expect(out.daily.reps).toEqual([0, 0, 0, 0, 5, 0, 10])
    expect(out.daily.volume).toEqual([0, 0, 0, 0, 500, 0, 1000])
    expect(out.daily.time).toEqual([0, 0, 0, 0, 3600000, 0, 7200000])
  })

  it('crosses the turn of the year', () => {
    const out = totals([workout('2025-12-28'), workout('2025-12-27')])
    expect(out).toMatchObject({ from: '2025-12-28', sets: 1, prev: { sets: 1 } })
  })

  it('places a workout with no day by its start', () => {
    expect(totals([workout('')]).daily.sets[6]).toBe(1)
  })

  it('leaves warm-ups and undone sets out of sets and reps, with the setting moving only volume', () => {
    const w = [workout(TODAY, [set(), set({ phase: 'warmup' }), set({ done: false })])]
    const off = totals(w)
    const on = totals(w, 7, TODAY, { volumeWarmups: true })
    expect(off).toMatchObject({ sets: 1, reps: 5 })
    expect(on).toMatchObject({ sets: 1, reps: 5 })
    expect(on.volume).toBeGreaterThan(off.volume)
  })

  it('counts each side of a per-side set', () => {
    expect(totals([workout(TODAY, [sideDone()])])).toMatchObject({ sets: 2, reps: 16 })
  })

  it('gives a workout with no end no time', () => {
    expect(totals([{ ...workout(TODAY), end: undefined }]).time).toBe(0)
  })

  it('keeps one bar per day across a daylight saving change', () => {
    const out = totals([], 7, '2026-11-03')
    expect(out.from).toBe('2026-10-28')
    expect(out.daily.sets).toHaveLength(7)
  })

  it('copes with a state with no workouts', () => {
    expect(periodTotals({}, 7, TODAY)).toMatchObject({ time: 0, sets: 0, reps: 0, volume: 0 })
  })
})

describe('regionShare and kindShare', () => {
  const mixed = [
    workout(TODAY, [set(), set({ phase: 'warmup' }), set({ done: false }), sideDone()]),
    workout(TODAY, [set()], 'no-such-exercise'),
    workout(TODAY, [set()], STRETCH),
  ]
  const sum = list => list.reduce((n, x) => n + x.pct, 0)

  it('are empty with no sets', () => {
    const idle = [workout(TODAY, [set({ phase: 'warmup' }), set({ done: false })])]
    for (const w of [[], idle]) {
      expect(regionShare(w, 7, TODAY)).toEqual([])
      expect(kindShare(w, 7, TODAY)).toEqual([])
    }
  })

  it('shares the regions of the period out of 100, largest first', () => {
    const out = regionShare(mixed, 7, TODAY)
    expect(sum(out)).toBeCloseTo(100)
    expect(out.map(x => x.pct)).toEqual(out.map(x => x.pct).sort((a, b) => b - a))
    expect(regionShare([workout(shift(TODAY, -7))], 7, TODAY)).toEqual([])
    // Bench press: chest 1, deltoids and triceps 0.4 each, so chest has 1 of 1.8.
    const [first] = regionShare([workout(TODAY, [set()], '0025')], 7, TODAY)
    expect(first).toEqual({ muscle: 'chest', pct: expect.closeTo(100 / 1.8) })
  })

  it('lists exercise types in catalogue order with unknown ones last, matching the set total', () => {
    const out = kindShare(mixed, 7, TODAY)
    expect(out.map(x => x.kind)).toEqual(['strength', 'stretching', 'other'])
    expect(out.map(x => x.sets)).toEqual([3, 1, 1])
    expect(out.map(x => x.pct)).toEqual([60, 20, 20])
    expect(sum(out)).toBeCloseTo(100)
    expect(out.reduce((n, x) => n + x.sets, 0)).toBe(totals(mixed).sets)
  })
})

describe('deltaPct', () => {
  it('rounds the change and has none against zero', () => {
    expect(deltaPct(112, 100)).toBe(12)
    expect(deltaPct(50, 100)).toBe(-50)
    expect(deltaPct(5, 0)).toBeNull()
  })
})
