// @vitest-environment happy-dom
// The trainer's screens run the student's own calculations over api/student-projection.js's copy.
// Every one of them has to answer the same on that copy as on the student's document: a difference
// here is a field the projection forgot.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { projectState, MEASUREMENT_KEYS as SERVER_KEYS } from '../../../api/student-projection.js'
import { DEF } from '../store/useStore.js'
import { EXIDX, registerCustom } from './exercises.js'
import {
  lifetimeVolume, sessionVolume, setsDone, setLabel, effectiveRoutineIds,
} from './history.js'
import { timeSplit } from './set-timing.js'
import { exerciseCharts, exerciseRecords, recentExercises } from './exercise-progress.js'
import { exerciseHistory } from './exercise-history.js'
import { loadOfWorkouts, loadOfWeeklyPlan } from './muscles.js'
import { fatigueOf, anchorsByWorkout, resolveSetRir, profileBodyweightKg } from './recovery.js'
import { effortSummary, displayScale } from './effort.js'
import { periodTotals, regionShare, kindShare } from './activity.js'
import { latestAssessment, assessmentSeries } from './body-assessment.js'
import { bmiOf } from './bmi.js'
import { MEASUREMENT_KEYS, enabledMeasurementFields, measurementSeries } from './measurements.js'
import { workoutMediaOf, mediaOf } from './media-refs.js'
import { dayPhotosOf } from './day-photos.js'
import { caloriesOf, weightKgFor } from './workout-figures.js'

const TODAY = '2026-03-20'
const NOW = new Date(TODAY + 'T18:00:00').getTime()
const ALL = { measures: true, photos: true, extras: true }

const BENCH = '0025'
const find = test => Object.values(EXIDX).find(test).id
const DUMBBELL = find(e => e.eq === 'dumbbell' && e.bp === 'upper arms')
const PULLUP = find(e => e.eq === 'body weight' && e.bp === 'back')
const PLANK = find(e => e.eq === 'body weight' && e.bp === 'waist')
const RUN = find(e => e.bp === 'cardio')

const media = c => ({ kind: 'image', hash: c.repeat(64), mime: 'image/jpeg', size: 10, width: 2, height: 3, at: 7 })
const done = extra => ({ done: true, ...extra })
let seq = 0
// `ago` days before today.
const workout = (ago, entries, extra = {}) => {
  const day = new Date(TODAY + 'T12:00:00')
  day.setDate(day.getDate() - ago)
  const start = day.getTime()
  return {
    id: 'w' + seq++, d: day.toISOString().slice(0, 10), start, end: start + 3600000,
    routineId: 'r1', routineIds: ['r1'], name: 'Push', bw: 80, prs: [], entries, ...extra,
  }
}
const entry = (id, sets, extra = {}) => ({ id, sets, topW: null, target: null, ...extra })

const session = (ago, k) => workout(ago, [
  entry(BENCH, [
    done({ w: 20, r: 8, phase: 'warmup', warmup: true }),
    done({ w: 60 + k, r: 8, rir: 2, tPrep: 5, tWork: 30, tRest: 90, at: NOW }),
    done({ w: 60 + k, r: 6, type: 'dropset', drops: [{ w: 40, r: 6 }, { w: 30, r: 5, u: 'lb', rir: 1 }] }),
    done({ w: 55, r: 14, type: 'restpause', clusters: [{ r: 4, restSec: 15 }, { r: 2, restSec: 15 }], failure: true }),
    done({ w: 50, r: 9 + k, max: true }),
  ], { target: { mode: 'reps', sets: 3, reps: 8, pyramid: [8, 6, 'max'], intensifier: { type: 'dropset', count: 2, pct: 20 } }, sg: 'a', rid: 'r1' }),
  entry(DUMBBELL, [done({
    w: 14, r: 16, sides: {
      L: { w: 14 + k, r: 8, done: true, rpe: 8, type: 'dropset', drops: [{ w: 10, r: 8 }] },
      R: { w: 30, r: 8, done: true, u: 'lb' },
    },
  })], { target: { mode: 'reps', reps: 16, side: true, dbLoad: 'each' }, sg: 'a' }),
  entry(PULLUP, [
    done({ w: 10 + 10 * k, r: 8, weightUnit: 'lb' }),
    done({ w: 0, r: 10, u: 'lb' }),
  ], { target: { mode: 'reps', bodyweight: true } }),
  entry(PLANK, [done({ sec: 40 + k, w: 0, side: 'L' }), done({ sec: 40, w: 0, side: 'R' })], { target: { mode: 'time', sec: 40, side: true } }),
  entry(RUN, [done({ min: 20 + k, speed: 9, incline: 2 })], { target: { mode: 'cardio', min: 20 } }),
  entry('mine', [done({ w: 30 + k, r: 10 })]),
  entry('gone', [done({ w: 20, r: 10 })], { n: 'Deleted', muscleSnapshot: { n: 'Deleted', bp: 'back', muscleWeights: { 'upper-back': 1, biceps: 0.4 } } }),
  entry('older', [done({ w: 20, r: 10 })], { n: 'Older', bp: 'chest', tg: 'pectorals', sm: ['triceps'] }),
  entry('inline', [done({ w: 20, r: 10 })], { exercise: { primaries: ['calves'], secondaries: [] } }),
  entry('helped', [done({ w: 40 - 5 * k, r: 8 })], { n: 'Helped', target: { mode: 'reps', assisted: true } }),
], { media: [media('3')], toTrainer: { text: 'ok', at: NOW } })

const STATE = {
  unit: 'kg', oneRmFormula: 'brzycki', volumeWarmups: true, effort: 'rpe', weekStart: 0, wdec: 2, body: 'female',
  speedUnit: 'mph', targetW: 75, heightCm: 178, sex: 'm', birthDate: '1990-05-01',
  rateGoal: { dir: 'lose', by: 'kg', lo: 0.2, hi: 0.5 },
  bodyweight: [{ d: '2026-03-01', w: 82, t: NOW - 19 * 86400000 }, { d: '2026-03-18', w: 80, t: NOW - 2 * 86400000 }],
  routines: [
    { id: 'r1', name: 'Push', emoji: 'barbell', ex: [{ id: BENCH, sets: 4, reps: 8, note: 'SENTINEL' }, { id: 'mine', sets: 3 }] },
    { id: 'r2', name: 'Pull', ex: [{ id: PULLUP, sets: 3 }], rx: { v: 1, p: 'a' } },
  ],
  week: { 1: ['r1'], 4: 'r2' },
  dayPlan: { '2026-03-21': 'r2', '2026-03-23': 'rest' },
  queue: { ids: ['r2'], since: NOW - 86400000, startsOn: TODAY, label: 'Week 1', strict: true },
  customEx: [{ id: 'mine', n: 'My press', bp: 'chest', custom: true, eq: 'custom', primaries: ['chest'], secondaries: ['triceps'], media: media('1') }],
  exWeights: { [BENCH]: { w: 62, d: TODAY } },
  dbLoad: { [DUMBBELL]: { mode: 'each', _ts: 1 } },
  workouts: [
    // Old records: no target, their mode and reps under the names older builds used.
    workout(20, [
      entry(BENCH, [done({ w: 55, actualReps: 8, reps: 8, r: 8 })], { mode: 'reps' }),
      entry(PLANK, [done({ seconds: 30 }), done({ durationSec: 35 })]),
      entry(RUN, [done({})], { min: 25, speed: 8 }),
      entry(PULLUP, [done({ w: 5, r: 6 })], { bodyweight: true }),
    ], { bw: 176, bwUnit: 'lb' }),
    workout(16, [entry(PULLUP, [done({ w: 25, r: 6 })])], { bw: undefined, bodyweight: 178, bodyweightUnit: 'lb' }),
    session(12, 0),
    session(8, 1),
    session(3, 2),
    // Imported long ago: nothing but the cached volume.
    { id: 'old', d: '2026-03-02', vol: 1234, name: 'Old', excludeFromProgression: true },
  ],
  measurements: [
    { d: '2026-03-01', t: 1, waist: 90, bodyFat: 20, skChest: 12, skAbdominal: 20, skThigh: 15, skMidaxillary: 11, skTriceps: 10, skSubscapular: 13, skSuprailiac: 14, bnWrist: 5.6, bnFemur: 9.4, other: [{ id: 'm1', name: 'Grip', value: 40, unit: 'kg' }] },
    { d: '2026-03-15', t: 2, waist: 88, skChest: 11, skAbdominal: 18, skThigh: 14, bnWrist: 5.6, bnFemur: 9.4, other: [] },
  ],
  customMeasurements: [{ id: 'm1', name: 'Grip', enabled: true, unit: 'kg' }],
  measurementEnabled: ['waist', 'skChest'],
  dayPhotos: { ['5'.repeat(64)]: { d: '2026-03-06', m: media('5'), _ts: 1 } },
}

function read(S) {
  registerCustom(S.customEx)
  const ids = [...new Set(S.workouts.flatMap(w => (w.entries || []).map(e => e.id)))]
  const opts = { unit: S.unit, bodyweightKg: profileBodyweightKg(S) }
  const anchors = anchorsByWorkout(S.workouts, opts)
  const days = ['2026-03-20', '2026-03-21', '2026-03-23', '2026-03-26', '2026-03-30']
  return {
    lifetime: lifetimeVolume(S),
    workouts: S.workouts.map(w => ({
      volume: sessionVolume(w, S), sets: setsDone({ entries: [], ...w }), split: timeSplit(w, w.end - w.start),
      kcal: caloriesOf(w, { durationMs: w.end - w.start, kg: weightKgFor(w, S) }), media: workoutMediaOf(w),
      labels: (w.entries || []).map(e => e.sets.map(s => setLabel(e.id, s, e.target, S.speedUnit))),
    })),
    exercises: ids.map(id => ({
      id, history: exerciseHistory(S, id, { limit: Infinity }),
      charts: exerciseCharts(S, id), top: exerciseCharts(S, id, { relBasis: 'top' }).bodyweight, records: exerciseRecords(S, id),
    })),
    recent: recentExercises(S, Infinity),
    load: loadOfWorkouts(S.workouts),
    plan: loadOfWeeklyPlan(S),
    calendar: days.map(d => effectiveRoutineIds(S, d, TODAY)),
    fatigue: fatigueOf(S.workouts, NOW, opts),
    effort: effortSummary(S, 90),
    estimated: effortSummary(S, 90, (s, w, e) => resolveSetRir(s, s, e, w, anchors.get(w), opts)),
    scale: displayScale(S),
    totals: periodTotals(S, 28, TODAY),
    regions: regionShare(S.workouts, 28, TODAY),
    kinds: kindShare(S.workouts, 28, TODAY),
    assessment: latestAssessment(S, TODAY),
    fatSeries: assessmentSeries(S),
    bmi: bmiOf(S),
    fields: enabledMeasurementFields(S),
    series: ['waist', 'skChest', 'other:m1'].map(k => measurementSeries(S, k, 0, NOW)),
    customMedia: S.customEx.map(mediaOf),
    photos: dayPhotosOf(S),
  }
}

describe('the trainer reads what the student reads', () => {
  beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
  afterAll(() => { vi.useRealTimers(); registerCustom([]) })

  it('lists the measurements the app has', () => {
    expect(SERVER_KEYS).toEqual(MEASUREMENT_KEYS)
  })

  it('answers the same from the projection as from the document', () => {
    const own = { ...DEF, ...STATE }
    const sent = JSON.parse(JSON.stringify(projectState(STATE, ALL, '2000-01-01')))
    expect(JSON.stringify(sent)).not.toContain('SENTINEL')
    const expected = read(own)
    // Guard against comparing nothing with nothing.
    expect(expected.lifetime).toBeGreaterThan(1234)
    expect(expected.exercises.every(e => e.history.total > 0 && e.records.length > 0)).toBe(true)
    expect(expected.exercises.find(e => e.id === BENCH).charts.keys).toEqual(expect.arrayContaining(['volume', 'e1rm', 'top', 'max', 'effort', 'sets', 'bodyweight']))
    for (const m of ['upper-back', 'chest', 'calves']) expect(expected.load[m]).toBeGreaterThan(0)
    expect(expected.estimated.est).toBeGreaterThan(0)
    expect(expected.fatSeries.length).toBeGreaterThan(0)
    expect(expected.assessment.advanced).not.toBeNull()
    expect(expected.photos).toHaveLength(1)
    expect(read({ ...DEF, ...sent })).toEqual(expected)
  })
})
