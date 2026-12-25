import { describe, it, expect } from 'vitest'
import { exerciseCharts, exerciseRecords, currentValue, recentExercises, loggedName } from './exercise-progress.js'
import { best1RM } from './onerm.js'
import { exerciseHistory } from './exercise-history.js'
import { isBellEx } from './dumbbells.js'

const DAY = 86400000
const T0 = Date.UTC(2026, 0, 5, 10)
const iso = i => new Date(T0 + i * DAY).toISOString().slice(0, 10)
const work = (w, r, extra = {}) => ({ w, r, done: true, ...extra })
// One workout on day `i` holding one exercise.
const session = (i, id, sets, { target = { mode: 'reps' }, ...extra } = {}) => ({
  id: 'w' + i, d: iso(i), start: T0 + i * DAY, entries: [{ id, target, sets, ...extra }],
})
const profile = (...workouts) => ({ unit: 'kg', bodyweight: [], workouts })
const kinds = r => r.map(x => x.kind)

const DB_ID = '3695'
const S_twoSessionsTwoSets = profile(session(0, '0025', [work(60, 5), work(60, 5)]), session(2, '0025', [work(65, 5), work(65, 5)]))
const S_bike = profile(session(0, '2138', [{ min: 20, speed: 10, done: true }], { target: { mode: 'cardio' } }))
const S_pullups = profile(session(0, '0025', [work(0, 8)]), session(2, '0025', [work(0, 10), work(0, 9)]))
const S_assisted = profile(...[40, 20, 30].map((kg, i) => session(i * 2, '1027', [work(kg, 8)])))
const S_repsThenHold = profile(session(0, '0025', [work(60, 5)]), session(2, '0025', [{ sec: 45, done: true }], { target: { mode: 'time' } }))
const S_thirtyReps = profile(session(0, '0025', [work(20, 30), work(20, 30)]), session(2, '0025', [work(25, 30)]))
// Logged as 40 for both bells together, then the exercise was switched to the weight of one bell.
const S_switched = { ...profile(session(0, DB_ID, [work(40, 8)], { target: { mode: 'reps', dbLoad: 'total' } })), dbLoad: { [DB_ID]: { mode: 'each', _ts: 1 } } }
const S_sevenExercises = profile(
  ...['0025', '1027', '2138', DB_ID, '0026', '0027'].map((id, i) => session(i, id, id === '2138' ? [{ min: 20, done: true }] : [work(20, 8)], id === '2138' ? { target: { mode: 'cardio' } } : {})),
  session(6, 'nope-1', [work(50, 8)], { muscleSnapshot: { n: 'Old Machine' } }),
)

describe('exerciseCharts', () => {
  it('lists loaded reps work in the reference order and opens on volume', () => {
    const c = exerciseCharts(S_twoSessionsTwoSets, '0025')
    expect(c.keys).toEqual(['volume', 'e1rm', 'top', 'reps', 'sets'])
    expect(c.initial).toBe('volume')
    expect(c.loadLabel).toBe(true)
    expect(c.volume.map(p => p.y)).toEqual([600, 650])
    expect(c.reps.map(p => p.y)).toEqual([10, 10])
  })

  it('opens cardio on minutes, with speed as best set and no volume or 1RM', () => {
    const c = exerciseCharts(S_bike, '2138')
    expect(c.keys).toEqual(['top', 'min'])
    expect(c.initial).toBe('min')
    expect(c.loadLabel).toBe(false)
    expect(exerciseRecords(S_bike, '2138').map(r => [r.kind, r.value])).toEqual([['minutes', 20], ['speed', 10]])
  })

  it('is empty for an exercise never logged', () => {
    expect(exerciseCharts({ workouts: [] }, '0025')).toMatchObject({ keys: [], initial: null, sets: null, bodyweight: null })
    expect(exerciseRecords({ workouts: [] }, '0025')).toEqual([])
  })

  it('gives a session with only topW a load point, but no volume or reps at 0', () => {
    const S = profile(session(0, '0025', [], { topW: 70 }), session(2, '0025', [work(60, 5)]))
    const c = exerciseCharts(S, '0025')
    expect(c.top.map(p => p.y)).toEqual([70, 60])
    expect(c.volume.map(p => [p.d, p.y])).toEqual([[iso(2), 300]])
    expect(c.reps.map(p => [p.d, p.y])).toEqual([[iso(2), 5]])
    expect(exerciseCharts(profile(S.workouts[0]), '0025').keys).toEqual(['top'])
  })

  it('draws every chart oldest first, however the sessions are stored', () => {
    const day = (i, w) => session(i, '0025', [work(w, 5, { max: true }), work(w, 4)])
    const backfilled = { ...day(1, 70), start: undefined }
    const S = { ...profile(day(4, 65), day(2, 60), backfilled), bodyweight: [{ d: iso(0), t: T0, w: 80 }] }
    const c = exerciseCharts(S, '0025')
    const days = [iso(1), iso(2), iso(4)]
    for (const pts of [c.volume, c.e1rm, c.top, c.reps, c.max, c.sets.anchors, c.sets.series[0].points, c.bodyweight.points]) {
      expect(pts.map(p => p.d)).toEqual(days)
      expect(pts.every(p => Number.isFinite(p.t))).toBe(true)
    }
  })

  it('charts effort from three rated sessions on, keeping a session taken to failure', () => {
    const S = { ...profile(...[2, 1, 0].map((rir, i) => session(i, '0025', [work(60, 5, { rir })]))), effort: 'rir' }
    const c = exerciseCharts(S, '0025')
    expect(c.effort.map(p => p.y)).toEqual([2, 1, 0])
    expect(c.top.map(p => p.m)).toEqual([0.5, 0.75, 1])
    expect(c.top[2].note).toBe('RIR 0')
    expect(exerciseCharts({ ...S, workouts: S.workouts.slice(1) }, '0025').keys).not.toContain('effort')
  })

  it('charts the reps of Max sets with their weight', () => {
    const S = profile(session(0, '0025', [work(60, 5), work(50, 12, { max: true })]))
    const c = exerciseCharts(S, '0025')
    expect(c.keys).toContain('max')
    expect(c.max).toEqual([{ t: T0, d: iso(0), y: 12, note: '50 kg' }])
  })

  it('draws one line per set number, in reps when there is no load', () => {
    const c = exerciseCharts(S_twoSessionsTwoSets, '0025').sets
    expect(c).toMatchObject({ metric: 'e1rm', ns: [1, 2], hidden: 0, drop: null })
    expect(c.series.map(s => s.color)).toEqual(['var(--blue)', 'var(--green)'])
    expect(c.anchors[0].note).toBe('1: 60×5 · 2: 60×5')
    const bare = exerciseCharts(S_pullups, '0025').sets
    expect(bare.metric).toBe('reps')
    expect(bare.anchors[1].note).toBe('1: 10 · 2: 9')
  })

  it('measures the lift against body weight by 1RM or by the top set', () => {
    const S = { ...S_twoSessionsTwoSets, bodyweight: [{ d: iso(0), t: T0, w: 80 }] }
    const c = exerciseCharts(S, '0025')
    expect(c.keys.at(-1)).toBe('bodyweight')
    expect(c.bodyweight).toMatchObject({ used: 'e1rm', canE1: true, canTop: true })
    expect(c.bodyweight.points[0]).toMatchObject({ d: iso(0), bw: 80 })
    const top = exerciseCharts(S, '0025', { relBasis: 'top' }).bodyweight
    expect(top.used).toBe('top')
    expect(top.points.map(p => p.y)).toEqual([75, 81.25])
    expect(top.points[0].note).toBe('60 kg @ 80 kg')
  })
})

describe('exerciseRecords', () => {
  it('gives an unloaded exercise only the rep record', () => {
    expect(kinds(exerciseRecords(S_pullups, '0025'))).toEqual(['reps'])
    expect(exerciseCharts(S_pullups, '0025').loadLabel).toBe(false)
    expect(exerciseCharts(S_pullups, '0025').keys).not.toContain('volume')
    expect(exerciseCharts(S_pullups, '0025').keys).not.toContain('e1rm')
  })

  it('gives an assisted machine no 1RM or volume, and the least help as load', () => {
    expect(exerciseCharts(S_assisted, '1027').keys).not.toContain('volume')
    expect(exerciseCharts(S_assisted, '1027').keys).not.toContain('e1rm')
    const r = exerciseRecords(S_assisted, '1027')
    expect(r.map(x => x.kind)).toEqual(['load', 'reps'])
    expect(r[0]).toMatchObject({ value: 20, d: iso(2) })
  })

  it('shows the speed record in the profile unit, like the chart', () => {
    const S = { ...S_bike, speedUnit: 'mph' }
    const top = exerciseCharts(S, '2138').top
    expect(exerciseRecords(S, '2138').find(r => r.kind === 'speed').value).toBe(Math.max(...top.map(p => p.y)))
    expect(top[0].y).toBeCloseTo(6.2, 1)
  })

  it('follows the latest mode when an exercise was logged in two', () => {
    const c = exerciseCharts(S_repsThenHold, '0025')
    expect(c.mode).toBe('time')
    expect(c.keys).toEqual(['top'])
    expect(exerciseRecords(S_repsThenHold, '0025')).toEqual([{ kind: 'hold', value: 45, d: iso(2) }])
  })

  it('hides the 1RM record when every set is past the rep cap', () => {
    expect(kinds(exerciseRecords(S_thirtyReps, '0025'))).not.toContain('e1rm')
  })

  it('reads a switched dumbbell exercise in its current meaning', () => {
    expect(isBellEx(DB_ID)).toBe(true)
    expect(exerciseRecords(S_switched, DB_ID).find(r => r.kind === 'load').value).toBe(20)
  })

  it('takes the reps of one set, not of the session, and the first day a record was reached', () => {
    // stored newest first: the tie still goes to the earlier day
    const S = profile(session(4, '0025', [work(60, 8), work(60, 5)]), session(1, '0025', [work(60, 8), work(60, 5)]))
    expect(exerciseRecords(S, '0025')).toEqual([
      { kind: 'volume', value: 780, d: iso(1) },
      { kind: 'e1rm', value: best1RM(S, '0025').est, d: iso(1) },
      { kind: 'load', value: 60, d: iso(1) },
      { kind: 'reps', value: 8, d: iso(1) },
    ])
    expect(exerciseHistory(S, '0025').best).toBe(60)
  })
})

describe('currentValue', () => {
  it('is the latest figure of the exercise, in its own unit', () => {
    expect(currentValue(S_twoSessionsTwoSets, '0025')).toEqual({ mx: 65, unit: 'kg' })
    expect(currentValue(S_pullups, '0025')).toEqual({ mx: 10, unit: 'reps' })
    expect(currentValue(S_assisted, '1027')).toEqual({ mx: 30, unit: 'kg' })
    expect(currentValue(S_repsThenHold, '0025')).toEqual({ mx: 45, unit: 's' })
    expect(currentValue({ ...S_bike, speedUnit: 'mph' }, '2138')).toEqual({ mx: 6.21, unit: 'mph' })
    expect(currentValue(profile(), '0025')).toEqual({ mx: 0, unit: 'kg' })
  })

  it('reads the reps of a loaded exercise last done without weight, and passes over a session with no figure', () => {
    expect(currentValue(profile(session(0, '0025', [work(60, 5)]), session(2, '0025', [work(0, 12)])), '0025')).toEqual({ mx: 12, unit: 'reps' })
    const noSpeed = session(2, '0025', [{ min: 20, done: true }], { target: { mode: 'cardio' } })
    expect(currentValue(profile(session(0, '0025', [work(60, 5)]), noSpeed), '0025')).toEqual({ mx: 60, unit: 'kg' })
  })

  it('reads an older session that has only topW when the latest mode has no figure', () => {
    const noSpeed = session(2, '0025', [{ min: 20, done: true }], { target: { mode: 'cardio' } })
    expect(currentValue(profile(session(0, '0025', [], { topW: 70 }), noSpeed), '0025')).toEqual({ mx: 70, unit: 'kg' })
  })

  it('stops at the newest session with a figure', () => {
    let reads = 0
    const older = session(0, '0025', [work(60, 5)])
    const { entries } = older
    Object.defineProperty(older, 'entries', { get() { reads++; return entries } })
    // Its own meaning is set, so nothing has to look for the one it was last logged with.
    const S = { ...profile(older, session(2, '0025', [work(65, 5)])), dbLoad: { '0025': { mode: 'total', _ts: 1 } } }
    expect(currentValue(S, '0025').mx).toBe(65)
    expect(reads).toBe(0)
  })

  it('reads a workout by its rules: date, latest mode, each occurrence, least help, current meaning', () => {
    const both = (i, id, ...entries) => ({ ...session(i, id, []), entries: entries.map(e => ({ id, target: { mode: 'reps' }, ...e })) })
    const hold = { target: { mode: 'time' }, sets: [{ sec: 30, done: true }] }
    const mx = (id, ...workouts) => currentValue(profile(...workouts), id).mx
    // By date, not storage order; of two at the same time, the one stored last.
    expect(mx('0025', session(4, '0025', [work(80, 5)]), session(1, '0025', [work(60, 5)]))).toBe(80)
    expect(mx('0025', session(1, '0025', [work(80, 5)]), session(1, '0025', [work(60, 5)]))).toBe(60)
    expect(mx('0025', both(0, '0025', { sets: [work(60, 5)] }, hold))).toBe(30)
    expect(mx('0025', both(0, '0025', hold, { sets: [work(60, 5)] }))).toBe(60)
    expect(mx('0025', both(0, '0025', { sets: [], topW: 90 }, { sets: [work(60, 5)] }))).toBe(90)
    expect(mx('1027', both(0, '1027', { sets: [work(20, 8)] }, { sets: [work(35, 8)] }))).toBe(20)
    expect(currentValue(S_switched, DB_ID).mx).toBe(20)
    // Never given a meaning of its own: read as it was last logged.
    expect(mx(DB_ID, session(0, DB_ID, [work(40, 8)], { target: { mode: 'reps', dbLoad: 'total' } }),
      session(2, DB_ID, [], { target: { mode: 'reps', dbLoad: 'each' } }))).toBe(20)
  })
})

describe('recentExercises', () => {
  it('skips a null entry in a workout', () => {
    const S = profile(session(0, '0025', [work(60, 5)]))
    S.workouts[0].entries.unshift(null)
    expect(recentExercises(S).map(x => x.id)).toEqual(['0025'])
  })

  it('lists the five most recently trained, unknown ones by their logged name', () => {
    const r = recentExercises(S_sevenExercises, 5)
    expect(r).toHaveLength(5)
    expect(r[0]).toMatchObject({ id: 'nope-1', name: 'Old Machine', mx: 50, unit: 'kg' })
    expect(r.map(x => x.d)).toEqual([...r.map(x => x.d)].sort().reverse())
  })

  it('goes by date, not storage order, and leaves out nameless and never completed ones', () => {
    const S = profile(
      session(5, '0025', [work(60, 5)]), session(1, '0026', [work(50, 5)]),
      session(6, 'gone', [work(50, 5)]), session(7, '0027', [{ w: 50, r: 5, done: false }]),
      session(3, '0025', [work(55, 5)]),
    )
    expect(recentExercises(S).map(x => [x.id, x.d])).toEqual([['0025', iso(5)], ['0026', iso(1)]])
    expect(loggedName(S, 'gone')).toBe('gone')
    expect(recentExercises({})).toEqual([])
  })
})
