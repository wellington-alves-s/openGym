import { describe, it, expect } from 'vitest'
import {
  liveRecord, progressOf, cardioMinutes, weightKgFor, caloriesOf, trainedFatigue, historyWithout,
} from './workout-figures.js'
import { buildCompletedWorkout } from './finish-workout.js'
import { keyOf } from './session-edit.js'
import { makeSideSet, toggleSide } from './workout-model.js'
import { EXDB, EXIDX, registerCustom } from './exercises.js'
import { LB_TO_KG } from './recovery.js'

const CARDIO = EXDB.find(e => e.bp === 'cardio').id
const NOW = new Date('2026-12-25T12:00:00').getTime()
const opts = { unit: 'kg', bodyweightKg: 80 }

const lifted = (extra = {}) => ({ id: '0043', target: { mode: 'reps' }, sets: [{ w: 50, r: 5, done: true }], ...extra })
const session = (entries, start = NOW - 30 * 60000) => ({ id: 'live', d: '2026-12-25', start, name: 'A', bw: 80, entries })

describe('caloriesOf', () => {
  const lift = { entries: [lifted()] }
  const hour = 60 * 60000

  it('estimates strength and cardio calories apart', () => {
    expect(caloriesOf(lift, { durationMs: hour, kg: 80 })).toBe(294)
    const mixed = { entries: [...lift.entries, { id: CARDIO, target: { mode: 'cardio' }, sets: [{ min: 20, done: true }] }] }
    expect(caloriesOf(mixed, { durationMs: hour, kg: 80 })).toBe(350)
    expect(caloriesOf(lift, { durationMs: hour, kg: null })).toBeNull()
  })

  it('never takes strength minutes below zero, and counts cardio without a duration', () => {
    const run = { entries: [{ id: CARDIO, sets: [{ min: 20, done: true }] }] }
    expect(caloriesOf(run, { durationMs: 10 * 60000, kg: 80 })).toBe(154)
    expect(caloriesOf(run, { durationMs: 0, kg: 80 })).toBe(154)
    expect(caloriesOf(lift, { durationMs: 0, kg: 80 })).toBeNull()
  })
})

describe('cardioMinutes', () => {
  it('adds the done sets of cardio entries, warm-ups included', () => {
    expect(cardioMinutes({ entries: [
      lifted(),
      { id: CARDIO, target: null, sets: [{ min: 5, done: true, phase: 'warmup' }, { min: 20, done: true }, { min: 30, done: false }] },
    ] })).toBe(25)
  })
})

describe('weightKgFor', () => {
  const S = { unit: 'kg', bodyweight: [{ d: '2026-12-01', w: 70 }] }

  it('takes the weight of the workout, then the profile, converting pounds', () => {
    expect(weightKgFor({ bw: 80 }, S)).toBe(80)
    expect(weightKgFor({ bw: 200 }, { ...S, unit: 'lb' })).toBeCloseTo(200 * LB_TO_KG)
    expect(weightKgFor({ bw: 0 }, S)).toBe(70)
    expect(weightKgFor({}, { ...S, unit: 'lb' })).toBeCloseTo(70 * LB_TO_KG)
    expect(weightKgFor({}, { unit: 'kg', bodyweight: [] })).toBeNull()
  })
})

describe('progressOf', () => {
  it('counts progress the way the workout header does', () => {
    // one done set, one open set, one per-side set with only the left done
    const entries = [
      { id: '0043', sets: [{ w: 50, r: 5, done: true }, { w: 50, r: 5, done: false }] },
      { id: '0025', sets: [toggleSide(makeSideSet({ w: 10, r: 16 }), 'L')] },
    ]
    expect(progressOf(entries)).toEqual({
      done: 2, total: 4, pct: 50, exDone: 0, exTotal: 2,
      exercises: [{ id: '0043', done: 1, total: 2 }, { id: '0025', done: 1, total: 2 }],
    })
  })

  it('counts a finished exercise and leaves an untouched or empty one out of the list', () => {
    const entries = [lifted(), { id: '0025', sets: [{ done: false }] }, { id: '0047', sets: [] }]
    expect(progressOf(entries)).toEqual({
      done: 1, total: 2, pct: 50, exDone: 1, exTotal: 3,
      exercises: [{ id: '0043', done: 1, total: 1 }],
    })
    expect(progressOf([])).toMatchObject({ done: 0, total: 0, pct: 0 })
  })

  it('counts an exercise as done when only a warm-up was skipped, as its chip does', () => {
    const entries = [{ id: '0043', sets: [{ w: 20, r: 5, phase: 'warmup', done: false }, { w: 50, r: 5, done: true }] }]
    expect(progressOf(entries)).toEqual({
      done: 1, total: 2, pct: 50, exDone: 1, exTotal: 1,
      exercises: [{ id: '0043', done: 1, total: 2 }],
    })
  })
})

describe('liveRecord and trainedFatigue', () => {
  const history = [buildCompletedWorkout(session([lifted()], NOW - 24 * 3600000), { end: NOW - 23 * 3600000 })]

  it('gives the same fatigue for the live record and the saved one', () => {
    const A = session([lifted(), { id: '0025', target: { mode: 'reps' }, sets: [{ w: 60, r: 8, done: false }] }])
    const rec = liveRecord(A, NOW)
    const saved = buildCompletedWorkout(A, { end: NOW })
    const live = trainedFatigue([...history, rec], rec, NOW, opts)
    expect(rec.end).toBe(NOW)
    expect(live.length).toBeGreaterThan(0)
    expect(live).toEqual(trainedFatigue([...history, saved], saved, NOW, opts))
    expect(live.map(f => f.pct)).toEqual(live.map(f => f.pct).sort((a, b) => b - a))
    for (const f of live) {
      expect(Number.isInteger(f.pct)).toBe(true)
      expect(f.pct).toBeGreaterThan(0)
      expect(f.pct).toBeLessThanOrEqual(100)
    }
  })

  it('lists no muscle before a set is done', () => {
    const rec = liveRecord(session([lifted({ sets: [{ w: 50, r: 5, done: false }] })]), NOW)
    expect(trainedFatigue([...history, rec], rec, NOW, opts)).toEqual([])
  })

  it('snapshots the muscles of a custom exercise, as finishing does', () => {
    registerCustom([{ id: 'c-figures', n: 'Mine', bp: 'chest', tg: 'pectorals', eq: 'barbell' }])
    expect(EXIDX['c-figures']).toBeTruthy()
    const rec = liveRecord(session([lifted({ id: 'c-figures' }), lifted()]), NOW)
    expect(rec.entries[0].muscleSnapshot).toBeTruthy()
    expect(rec.entries[1].muscleSnapshot).toBeUndefined()
    registerCustom([])
  })

  it('keeps the stored snapshot of an exercise the catalogue no longer knows, as the editor saves it', () => {
    const muscleSnapshot = { bp: 'chest', tg: 'pectorals' }
    const rec = liveRecord(session([lifted({ id: 'c-deleted', muscleSnapshot })]), NOW)
    expect(rec.entries[0].muscleSnapshot).toEqual(muscleSnapshot)
    expect(trainedFatigue([rec], rec, NOW, opts).map(f => f.muscle)).toContain('chest')
  })
})

describe('historyWithout', () => {
  const old = { id: 'w1', d: '2026-12-01', start: 1 }
  const other = { id: 'w2', d: '2026-12-02', start: 2 }
  const legacy = { d: '2026-11-01', start: 3 }

  it('does not count an edited record twice', () => {
    expect(historyWithout([old, other], { editingWorkoutId: keyOf(old) })).toEqual([other])
    expect(historyWithout([legacy, other], { editingWorkoutId: keyOf(legacy) })).toEqual([other])
  })

  it('drops the record a past workout replaces, and nothing otherwise', () => {
    expect(historyWithout([old, legacy, other], { backfill: { replaceId: 'w1' } })).toEqual([legacy, other])
    expect(historyWithout([old, legacy, other], { backfill: { replaceId: null } })).toEqual([old, legacy, other])
    expect(historyWithout([old, legacy, other], {})).toEqual([old, legacy, other])
  })
})
