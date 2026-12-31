// The physical tests and the posture of an assessment as the app shows them: the sit and reach table, the 1RM
// estimate, the series of the body charts and the text of one record. The rules of what is kept are in
// assessments.js. Pure.
import { POSTURE, fmtValue, showValue, toShown, validContent, fieldUnit } from './assessments.js'
import { ageAt } from './body-profile.js'
import { isBellEx } from './dumbbells.js'
import { EXIDX, isAssisted, isBodyweightEq, isCardio, isCustomEx, isHold, isLoadedEq } from './exercises.js'
import { exerciseNameText } from './format.js'
import { dateLocale, t, tn } from './i18n-core.js'
import { FORMULA_NAMES, estimate1RM } from './onerm.js'

// [from age, fair, good, very good, excellent] in cm with the zero of the box at 26 cm; each row covers ten years.
export const WELLS_TABLE = {
  m: [[20, 25, 30, 34, 40], [30, 23, 28, 33, 38], [40, 18, 24, 29, 35], [50, 16, 24, 28, 35], [60, 15, 20, 25, 33]],
  f: [[20, 28, 33, 37, 41], [30, 27, 32, 36, 41], [40, 25, 30, 34, 38], [50, 25, 30, 33, 39], [60, 23, 27, 31, 35]],
}
export const WELLS_SOURCE = 'CSEP-Health & Fitness Program\'s Health-Related Appraisal and Counseling, 3rd ed., 2003, table 4-15'

/** { level: 0..4 } for a reach, or { reason: 'sex' | 'age' } when the table has no row. */
export function wellsRating(cm, zero, sex, age) {
  if (!WELLS_TABLE[sex]) return { reason: 'sex' }
  const row = age >= 20 && age <= 69 ? WELLS_TABLE[sex][Math.floor(age / 10) - 2] : null
  if (!row) return { reason: 'age' }
  const shift = zero === 23 ? 3 : 0
  return { level: row.slice(1).filter(limit => cm >= limit - shift).length }
}

export const wellsLabel = level => [t('Needs improvement'), t('Fair'), t('Good'), t('Very good'), t('Excellent')][level]

/** { formula, est } to keep with a 1RM row, or {} when there is nothing honest to say. One repetition is the load. */
export function estimateOf(kg, reps, formula) {
  if (!(kg > 0) || !(reps >= 1)) return {}
  const est = reps === 1 ? kg : estimate1RM(kg, reps, formula)
  return est === null ? {} : { formula, est }
}

export const loadsOf = est => [50, 60, 70, 80, 90].map(p => [p, est * p / 100])

/** Whether a 1RM can be recorded for this exercise: one that is loaded, and not cardio, held or assisted. */
export const oneRmEligible = ex => !!ex && !isCardio(ex) && !isHold(ex) && !isAssisted(ex)
  && (isCustomEx(ex) ? !isBodyweightEq(ex) : isLoadedEq(ex))

/** A catalogue exercise in the reader's language; any other by the name kept in the record. */
export const exerciseLabel = row => {
  const ex = Object.hasOwn(EXIDX, row.exId) ? EXIDX[row.exId] : null
  return ex && !isCustomEx(ex) ? exerciseNameText(ex) : row.name
}

const TEST_NAMES = {
  wells: () => t('Sit and reach'), situps: () => t('Sit-ups in 1 minute'), pushups: () => t('Push-ups'),
  hjump: () => t('Horizontal jump'), vjump: () => t('Vertical jump'), oneRm: () => t('1RM test'), custom: () => t('Own tests'),
}
const REGION_NAMES = {
  head: () => t('Head and neck'), shoulders: () => t('Shoulders and shoulder blades'), spine: () => t('Spine'),
  hip: () => t('Hip'), knees: () => t('Knees'), feet: () => t('Feet'),
}
const DEVIATION_NAMES = {
  forward: () => t('Head forward'), tilted: () => t('Head tilted'), rotated: () => t('Head rotated'),
  protracted: () => t('Protracted shoulders'), elevated: () => t('Elevated shoulder'), winged: () => t('Winged scapula'),
  lordosisCervical: () => t('Cervical hyperlordosis'), straightCervical: () => t('Cervical straightening'),
  kyphosisThoracic: () => t('Thoracic hyperkyphosis'), straightThoracic: () => t('Thoracic straightening'),
  lordosisLumbar: () => t('Lumbar hyperlordosis'), straightLumbar: () => t('Lumbar straightening'),
  lateral: () => t('Lateral deviation of the spine (convex side)'),
  anteversion: () => t('Anteversion'), retroversion: () => t('Retroversion'), lateralTilt: () => t('Lateral pelvic tilt (higher side)'), rotation: () => t('Pelvic rotation'),
  valgus: () => t('Valgus'), varus: () => t('Varus'), hyperextended: () => t('Hyperextended knee'), flexed: () => t('Flexed knee'),
  flat: () => t('Flat foot'), cavus: () => t('Cavus foot'), pronated: () => t('Pronated foot'), supinated: () => t('Supinated foot'),
  abducted: () => t('Abducted foot'), adducted: () => t('Adducted foot'),
}
const SIDE_NAMES = { l: () => t('Left'), r: () => t('Right'), b: () => t('Both') }
export const testName = key => TEST_NAMES[key]()
export const regionName = region => REGION_NAMES[region]()
export const deviationName = dev => DEVIATION_NAMES[dev]()
export const sideName = side => SIDE_NAMES[side]()

const pushupsName = row => (row.knees ? t('Push-ups on the knees') : testName('pushups'))
const formulaName = id => FORMULA_NAMES[id] ?? t('Blend of all')
const devsText = devs => Object.entries(devs).map(([dev, side]) => deviationName(dev) + (side === true ? '' : `: ${sideName(side)}`)).join(', ')
  || t('No deviation')

// The load of a dumbbell or kettlebell is that of one. `bell` says so where the exercise is unknown to the reader.
export const isBell = row => row.bell || isBellEx(row.exId)
const perBell = text => t('{0} per dumbbell', text)
// A test value as it is kept: fmtValue stops at two decimals, which can round a reach across a limit.
const exact = n => n.toLocaleString(dateLocale(), { maximumFractionDigits: 3 })

// From the sex and the age on the date of the record.
const ratingOf = ({ date, profile }, { cm, zero }) => wellsRating(cm, zero, profile.sex, ageAt(profile.birthDate, date))

// The level of a reach, or why it has none.
function wellsText(record, wells) {
  const { level, reason } = ratingOf(record, wells)
  if (reason === 'sex') return t('Not classified: the sex is missing')
  if (reason === 'age') return t('Not classified: needs a birth date and an age from 20 to 69')
  return wellsLabel(level)
}

/** The tests of the person's own that the records hold, each name and unit once. */
export function customSuggestions(records) {
  const seen = new Map()
  for (const record of records) {
    for (const { name, unit } of validContent(record).tests?.custom ?? []) seen.set(JSON.stringify([name, unit]), { name, unit })
  }
  return [...seen.values()]
}

const SERIES_ORDER = ['wells', 'situps', 'pushups', 'pushupsKnees', 'hjump', 'vjump', 'oneRm', 'custom']

/** [{ id, label, unit, points: [{ t, d, y }] }] of the tests in S.sheets (lib/assessment-merge.js), by date. */
export function testSeries(S) {
  const series = new Map()
  for (const sheet of Object.values(S.sheets || {}).sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const { date: d, tests = {} } = validContent(sheet)
    const point = { t: new Date(d + 'T12:00:00').getTime(), d }
    // The label of the newest record stays.
    const add = (id, label, unit, y) => {
      const line = series.get(id) ?? { id, points: [] }
      series.set(id, { ...line, label, unit, points: [...line.points, { ...point, y }] })
    }
    const { wells, situps, pushups, hjump, vjump, oneRm = [], custom = [] } = tests
    // One zero for the whole line, so that two boxes compare.
    if (wells) add('wells', t('Sit and reach (zero at 26 cm)'), 'cm', Math.round((wells.cm + (wells.zero === 23 ? 3 : 0)) * 1000) / 1000)
    if (situps) add('situps', testName('situps'), t('reps'), situps.reps)
    if (pushups) add(pushups.knees ? 'pushupsKnees' : 'pushups', pushupsName(pushups), t('reps'), pushups.reps)
    if (hjump) add('hjump', testName('hjump'), 'cm', hjump.cm)
    if (vjump) add('vjump', testName('vjump'), 'cm', vjump.cm)
    for (const row of oneRm) {
      if (row.est === undefined) continue
      const name = t('1RM: {0}', exerciseLabel(row))
      add(`oneRm:${row.exId}`, isBell(row) ? perBell(name) : name, fieldUnit('weightKg', S.unit), toShown('weightKg', row.est, S.unit))
    }
    // As JSON: a name or a unit may hold any separator.
    for (const row of custom) add(`custom:${JSON.stringify([row.name, row.unit])}`, row.name, row.unit, row.value)
  }
  const rank = line => SERIES_ORDER.indexOf(line.id.split(':')[0])
  return [...series.values()].sort((a, b) => rank(a) - rank(b))
}

/**
 * The tests, the posture and what comes next as text: [{ title, rows: [[label, value, note?]] }], loads in the
 * unit of the profile. `day` writes a date.
 */
export function partSections(content, unit, day) {
  const record = validContent(content)
  const { tests = {}, posture = {}, nextDate, fatGoal } = record
  const { wells, situps, pushups, hjump, vjump, oneRm = [], custom = [] } = tests
  const row = (label, value, note) => (note ? [label, value, note] : [label, value])
  // Pounds are a conversion, rounded as every weight in the app; kilograms are the kept number.
  const kg = v => (unit === 'lb' ? showValue('weightKg', v, unit) : exact(v) + ' kg')
  const reps = n => tn('{0} rep', '{0} reps', n)

  const done = [
    ...(wells ? [row(testName('wells'), t('{0} cm, zero at {1} cm', exact(wells.cm), wells.zero), wells.note), [t('Classification'), wellsText(record, wells)]] : []),
    ...(situps ? [row(testName('situps'), reps(situps.reps), situps.note)] : []),
    ...(pushups ? [row(pushupsName(pushups), reps(pushups.reps), pushups.note)] : []),
    ...(hjump ? [row(testName('hjump'), exact(hjump.cm) + ' cm', hjump.note)] : []),
    ...(vjump ? [row(testName('vjump'), exact(vjump.cm) + ' cm', vjump.note)] : []),
    ...oneRm.flatMap(r => [
      row(t('1RM: {0}', exerciseLabel(r)), `${isBell(r) ? perBell(kg(r.kg)) : kg(r.kg)} × ${reps(r.reps)}`, r.note),
      ...(r.est !== undefined ? [
        [t('Estimated 1RM ({0})', formulaName(r.formula)), isBell(r) ? perBell(kg(r.est)) : kg(r.est)],
        [isBell(r) ? perBell(t('Training loads')) : t('Training loads'), loadsOf(r.est).map(([p, load]) => `${p}%: ${kg(load)}`).join(' · ')],
      ] : []),
    ]),
    ...custom.map(r => row(r.name, `${exact(r.value)} ${r.unit}`.trim(), r.note)),
  ]
  const seen = Object.keys(POSTURE).filter(k => posture[k])
    .map(k => row(regionName(k), devsText(posture[k].devs), posture[k].note))
  const next = [
    ...(nextDate ? [[t('Next assessment'), day(nextDate)]] : []),
    ...(fatGoal != null ? [[t('Body fat goal'), fmtValue(fatGoal) + '%']] : []),
  ]
  return [{ title: t('Tests'), rows: done }, { title: t('Posture'), rows: seen }, { title: t('Follow-up'), rows: next }].filter(s => s.rows.length)
}

/** partSections for the screen and the paper: a classified reach cites its table. */
export function citedSections(content, unit, day) {
  const sections = partSections(content, unit, day)
  const record = validContent(content)
  const wells = record.tests?.wells
  // The classification is the second row of the first section whenever there is a reach.
  if (wells && ratingOf(record, wells).level !== undefined) sections[0].rows[1].push(t('Source: {0}', WELLS_SOURCE))
  return sections
}

/** The same as CSV rows [field, value, unit], in kg and cm with ISO dates, for assessmentsCsv. */
export function partRows(record) {
  const content = validContent(record)
  const { tests = {}, posture = {}, nextDate, fatGoal } = content
  const { wells, situps, pushups, hjump, vjump, oneRm = [], custom = [] } = tests
  const reps = t('reps')
  const analysis = (name, note) => (note ? [[t('{0}: analysis', name), note, '']] : [])
  const one = (name, value, unit, note) => [[name, value, unit], ...analysis(name, note)]

  return [
    ...(wells ? [
      [testName('wells'), wells.cm, 'cm'],
      [t('{0}: zero of the box', testName('wells')), wells.zero, 'cm'],
      [t('{0}: classification', testName('wells')), wellsText(content, wells), ''],
      ...analysis(testName('wells'), wells.note),
    ] : []),
    ...(situps ? one(testName('situps'), situps.reps, reps, situps.note) : []),
    ...(pushups ? one(pushupsName(pushups), pushups.reps, reps, pushups.note) : []),
    ...(hjump ? one(testName('hjump'), hjump.cm, 'cm', hjump.note) : []),
    ...(vjump ? one(testName('vjump'), vjump.cm, 'cm', vjump.note) : []),
    ...oneRm.flatMap(r => {
      const name = t('1RM: {0}', exerciseLabel(r))
      const unit = isBell(r) ? perBell('kg') : 'kg'
      return [
        [t('{0}: load', name), r.kg, unit],
        [t('{0}: repetitions', name), r.reps, reps],
        ...(r.est !== undefined ? [[t('{0}: estimated 1RM ({1})', name, formulaName(r.formula)), r.est, unit]] : []),
        ...analysis(name, r.note),
      ]
    }),
    ...custom.flatMap(r => one(r.name, r.value, r.unit, r.note)),
    ...Object.keys(POSTURE).filter(k => posture[k]).flatMap(k => [
      [regionName(k), devsText(posture[k].devs), ''],
      ...(posture[k].note ? [[t('{0}: note', regionName(k)), posture[k].note, '']] : []),
    ]),
    ...(nextDate ? [[t('Next assessment'), nextDate, '']] : []),
    ...(fatGoal != null ? [[t('Body fat goal'), fatGoal, '%']] : []),
  ]
}
