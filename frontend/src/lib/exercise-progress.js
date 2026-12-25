// What the exercise sheet's Statistics tab and the short list in Activities show: the charts, the
// all-time records and the current figure of one exercise. Sessions are read by the History tab's own
// rules (lib/exercise-history.js), so a chart, a record and that tab never disagree.
import { exerciseHistory, readWorkout } from './exercise-history.js'
import { EXIDX, beatsWeight, isAssisted } from './exercises.js'
import { completedRepsOf, metricEntriesForExercise, workoutAt } from './history.js'
import { fmtNum } from './format.js'
import { speedUnitOf, speedLabel, toSpeed } from './speed.js'
import { t, exerciseNameFor } from './i18n-core.js'
import { e1rmSeries, formulaOf } from './onerm.js'
import { currentDbLoad, historyAs, workoutAs } from './dumbbells.js'
import { maxRepsSeries } from './pyramid.js'
import { perSetSessions, perSetLines, dropOffSet } from './per-set.js'
import { relativeSeries } from './relative-strength.js'
import { avgRir, displayScale, scaleName, toScale } from './effort.js'

// Set 1 to 5 on the per-set chart: system colours, so each line keeps its hue in dark mode.
export const SET_COLORS = ['var(--blue)', 'var(--green)', 'var(--orange)', 'var(--purple)', 'var(--pink)']

const KEYS = ['volume', 'e1rm', 'top', 'reps', 'sets', 'max', 'min', 'effort', 'bodyweight']

// The series helpers answer in stored order, and a backfilled workout can be stored out of date order.
const byTime = list => list.sort((a, b) => a.t - b.t)
const mostReps = sets => Math.max(0, ...sets.map(completedRepsOf))

/** The exercise's name: the catalogue's, else the one it was logged under, else its id. */
export function loggedName(S, exId) {
  if (EXIDX[exId]) return exerciseNameFor(EXIDX[exId])
  for (const w of S?.workouts || []) {
    for (const e of w.entries || []) {
      const name = e?.id === exId && (e.muscleSnapshot?.n || e.n)
      if (name) return name
    }
  }
  return exId
}

// The sessions of the mode logged most recently, oldest first, and the plain per-session numbers
// that both the charts and the records read. A 0 is a session without that figure, so no point.
function readSessions(S, exId) {
  const { mode, metric, sessions: all } = exerciseHistory(S, exId, { limit: Infinity })
  const sessions = all.filter(s => s.mode === mode).reverse()
  const points = valueOf => sessions.map(s => ({ t: s.t, d: s.d, y: valueOf(s), sets: s.sets })).filter(p => p.y > 0)
  const speedUnit = speedUnitOf(S)
  return {
    mode, metric, points, total: all.length,
    // On an assistance machine volume would reward taking more help.
    volume: metric === 'weight' && !isAssisted(exId) ? points(s => s.volume) : [],
    // Only reps-mode training produces an estimate, so cardio and timed work have no points.
    e1rm: mode === 'reps' ? byTime(e1rmSeries(S, exId)) : [],
    top: points(s => mode === 'cardio' ? toSpeed(s.speed || 0, speedUnit) : s.value),
    min: mode === 'cardio' ? points(s => s.value) : [],
  }
}
const plain = ({ t, d, y }) => ({ t, d, y })

// Per set (issue #145): one line per set number, to see which set you drop off on, often not the
// last. Offered once two sessions are logged and one of them has two sets or more.
// Loaded work is drawn as each set's estimated 1RM, so straight sets at one weight still part
// where reps were lost. Reps instead for unloaded work, an assistance machine (where a 1RM
// reads backwards), or a history of sets all past the estimate's rep cap.
function perSetChart(S, exId, workouts, repsOnly) {
  const usable = list => list.length >= 2 && list.some(s => s.sets.length >= 2)
  let metric = repsOnly || isAssisted(exId) ? 'reps' : 'e1rm'
  let sessions = perSetSessions(workouts, exId, { metric, formula: formulaOf(S) })
  if (metric === 'e1rm' && !usable(sessions)) sessions = perSetSessions(workouts, exId, { metric: metric = 'reps' })
  if (!usable(sessions)) return null
  byTime(sessions)
  const { lines, hidden } = perSetLines(sessions)
  const shown = new Set(lines.map(l => l.n))
  return {
    series: lines.map(l => ({ n: l.n, points: l.points, color: SET_COLORS[l.n - 1] })),
    anchors: sessions.map(s => ({
      t: s.t, d: s.d, y: Math.max(...s.sets.map(x => x.y)),
      note: s.sets.filter(x => shown.has(x.n)).map(x => x.n + ': ' + (repsOnly ? x.r : fmtNum(x.w) + '×' + x.r)).join(' · '),
    })),
    ns: lines.map(l => l.n),
    hidden,
    metric,
    drop: dropOffSet(sessions),
  }
}

// Progress against body weight: the lift's effective load (body weight included for bodyweight
// and assisted work) as a share of the body weight at the time, so it only rises when you got
// stronger for your size. On a top-set basis a bare bodyweight exercise is a flat 100%, so that
// basis is only offered when it actually varies.
function bodyweightChart(S, exId, relBasis) {
  const relE1 = byTime(relativeSeries(S, exId, { basis: 'e1rm' }))
  const relTop = byTime(relativeSeries(S, exId, { basis: 'top' }))
  const canE1 = relE1.length >= 2 && !relE1.some(p => p.assisted)
  const canTop = relTop.length >= 2 && relTop.some(p => Math.abs(p.y - relTop[0].y) > 1e-9)
  if (!canE1 && !canTop) return null
  const used = relBasis === 'top' ? (canTop ? 'top' : 'e1rm') : (canE1 ? 'e1rm' : 'top')
  return {
    points: (used === 'top' ? relTop : relE1).map(p => ({
      t: p.t, d: p.d, y: p.y * 100, bw: p.bw,
      note: (used === 'e1rm' ? t('Est. 1RM') + ' ' : '') + fmtNum(p.load) + ' ' + S.unit + ' @ ' + fmtNum(p.bw) + ' ' + S.unit,
    })),
    used, canE1, canTop,
  }
}

/**
 * Every chart of one exercise, over its whole history (the period is cut by whoever draws it).
 * `keys` are the ones with data, in the order they are offered; `initial` the one to open on.
 * `total` counts every session logged, `scale` is what effort is read in ('rir' or 'rpe').
 * `relBasis` is what the body weight chart measures the lift by: 'e1rm' or 'top'.
 */
export function exerciseCharts(S, exId, { relBasis = 'e1rm' } = {}) {
  const { mode, metric, total, points, volume, e1rm, top, min } = readSessions(S, exId)
  const isReps = mode === 'reps'
  const workouts = isReps ? historyAs(S, exId, currentDbLoad(S, exId))?.workouts : []
  // Effort on this exercise, per session. It rides on the top-set curve as well as having a
  // curve of its own, because the two only mean something together: the same weight moved
  // with more left in the tank is progress a weight-only chart draws as a flat line.
  const kind = displayScale(S)
  const rated = top.map(p => ({ ...p, rir: avgRir(p.sets) })).filter(p => p.rir != null)
  const charts = {
    volume: volume.map(plain),
    e1rm,
    top: top.map(p => {
      const rir = avgRir(p.sets)
      // 0 RIR (nothing left) is a full dot, 4+ a faint one; unrated sessions keep the plain line.
      return {
        ...plain(p),
        m: rir == null ? null : 1 - Math.min(4, Math.max(0, rir)) / 4,
        note: rir == null ? undefined : scaleName(kind) + ' ' + fmtNum(toScale(kind, rir)),
      }
    }),
    reps: isReps ? points(s => s.reps).map(plain) : [],
    // Pyramid sets' Max sets: the most reps in one, per workout. The point of a Max set is seeing
    // that number climb, which the top-set weight line does not show.
    max: isReps ? byTime(maxRepsSeries(workouts, exId).map(p => ({
      t: workoutAt({ start: p.t, d: p.d }), d: p.d, y: p.y, note: p.w > 0 ? fmtNum(p.w) + ' ' + S.unit : undefined,
    }))) : [],
    min: min.map(plain),
    // The one chart where 0 is a figure: RIR 0 is a session taken to failure.
    effort: rated.length >= 3 ? rated.map(p => ({ t: p.t, d: p.d, y: toScale(kind, p.rir) })) : [],
    sets: isReps ? perSetChart(S, exId, workouts, metric === 'reps') : null,
    bodyweight: isReps ? bodyweightChart(S, exId, relBasis) : null,
  }
  const keys = KEYS.filter(k => Array.isArray(charts[k]) ? charts[k].length : charts[k])
  return { mode, metric, total, scale: kind, keys, initial: keys.includes('min') ? 'min' : keys[0] ?? null, loadLabel: metric === 'weight', ...charts }
}

/** The all-time records of one exercise, each with the first day it was reached. */
export function exerciseRecords(S, exId) {
  const { mode, metric, points, volume, e1rm, top, min } = readSessions(S, exId)
  const record = (kind, pts, beats = (y, best) => y > best) => {
    const best = pts.reduce((b, p) => (!b || beats(p.y, b.y) ? p : b), null)
    return best ? [{ kind, value: best.y, d: best.d }] : []
  }
  if (mode === 'cardio') return [...record('minutes', min), ...record('speed', top)]
  if (mode === 'time') return record('hold', top)
  return [
    ...record('volume', volume),
    ...record('e1rm', e1rm),
    // The smallest load is the best one on an assistance machine (issue #232).
    ...(metric === 'weight' ? record('load', top, (y, best) => beatsWeight(exId, y, best)) : []),
    ...record('reps', points(s => mostReps(s.sets))),
  ]
}

// The order of the History tab: of two workouts at the same time, the one stored last comes first.
const newestFirst = S => [...(S?.workouts || [])].sort((a, b) => workoutAt(a) - workoutAt(b)).reverse()

/** The latest figure of an exercise, as the lists quote it; `mx` is 0 when no session has one.
 *  It stops at the first one it finds: a list asks for every exercise ever trained. */
export function currentValue(S, exId, workouts = newestFirst(S)) {
  const as = currentDbLoad(S, exId)
  const speedUnit = speedUnitOf(S)
  for (const w of workouts) {
    const s = readWorkout(workoutAs(w, exId, as), exId)
    if (!s) continue
    if (s.mode === 'cardio') {
      const speed = Math.max(0, ...s.rows.map(x => Number(x.speed) || 0))
      if (speed > 0) return { mx: toSpeed(speed, speedUnit), unit: speedLabel(speedUnit) }
    } else if (s.mode === 'time') {
      const sec = Math.max(0, ...s.rows.map(x => Number(x.sec) || 0))
      if (sec > 0) return { mx: sec, unit: 's' }
    } else {
      if (s.load > 0) return { mx: s.load, unit: S.unit }
      // Unloaded reps work still has a current figure, its rep count.
      const reps = mostReps(s.rows)
      if (reps > 0) return { mx: reps, unit: t('reps') }
    }
  }
  return { mx: 0, unit: S.unit }
}

/** The `n` exercises trained last, newest first. An id nothing gives a name to is left out. */
export function recentExercises(S, n = 5) {
  const seen = new Set(), out = [], sorted = newestFirst(S)
  for (const w of [...(S?.workouts || [])].sort((a, b) => workoutAt(b) - workoutAt(a))) {
    for (const e of w.entries || []) {
      if (out.length >= n) return out
      const id = e?.id
      if (seen.has(id) || !metricEntriesForExercise(w, id).length) continue
      seen.add(id)
      const name = loggedName(S, id)
      if (EXIDX[id] || name !== id) out.push({ id, name, d: w.d, ...currentValue(S, id, sorted) })
    }
  }
  return out
}
