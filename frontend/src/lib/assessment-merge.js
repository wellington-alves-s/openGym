// The trainer's concluded assessments joined into the student's body data, only to be read: what comes out is never
// saved, synced or exported. `own` is the student's data as it was. Pure.
import { toShown } from './assessments.js'
import { MEASUREMENT_KEYS, emptyMeasurement } from './measurements.js'

const noon = d => new Date(d + 'T12:00:00').getTime()
const byDate = (a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)

/**
 * S (normalized) with the concluded `records` on top; S itself without one. Of two on one date the last concluded
 * counts, whole. `sheets[d]` does not say that the weight or a measurement of `d` is the trainer's: `values` does.
 */
export function mergeAssessments(S, records) {
  const done = (records || []).filter(r => r.concludedAt != null).sort((a, b) => a.concludedAt - b.concludedAt)
  if (!done.length) return S
  const sheets = Object.fromEntries(done.map(r => [r.date, r]))

  const weighIns = new Map()
  const entries = new Map()
  for (const { date: d, values } of Object.values(sheets)) {
    if (values.weightKg != null) weighIns.set(d, { d, w: toShown('weightKg', values.weightKg, S.unit), t: noon(d) })
    const read = MEASUREMENT_KEYS.filter(k => values[k] != null)
    if (!read.length) continue
    const entry = (S.measurements || []).find(e => e.d === d) ?? emptyMeasurement(d, S.customMeasurements)
    entries.set(d, { ...entry, ...Object.fromEntries(read.map(k => [k, values[k]])) })
  }
  const over = (mine, theirs) => [...(mine || []).filter(e => !theirs.has(e.d)), ...theirs.values()].sort(byDate)

  return { ...S, bodyweight: over(S.bodyweight, weighIns), measurements: over(S.measurements, entries), sheets, own: S }
}

/** The id of the sheet that one of `keys` on date `d` came from; null when they are the student's own. */
export const sheetIdOf = (S, d, keys) => {
  const rec = S.sheets?.[d]
  return rec && keys.some(k => rec.values[k] != null) ? rec.id : null
}

/** [{ t, d, y }] of one value of the sheets, by date, masses in the unit of the profile. */
export function sheetSeries(S, key) {
  return Object.values(S.sheets || {})
    .filter(r => r.values[key] != null)
    .map(r => ({ t: noon(r.date), d: r.date, y: toShown(key, r.values[key], S.unit) }))
    .sort(byDate)
}
