// The app's side of a physical assessment: the fields, their units, the results and the export of one record
// ({ id, date, profile, values, note, concludedAt }). Values are kept in kg, cm and mm, as in api/assessments.js,
// which this file copies the limits and the checks of (assessments.test.js compares them). Pure.
import { assessmentOf, sheetSource } from './body-assessment.js'
import { ageAt, normalizeBirthDate, normalizeSex } from './body-profile.js'
import { bmi, latestWeighIn, normalizeHeightCm } from './bmi.js'
import { csvField } from './export-csv.js'
import { MEASUREMENT_FIELDS, measurementUnit } from './measurements.js'
import { dateLocale, t } from './i18n-core.js'

export const ASSESSMENT_LIMITS = { records: 100, note: 2000 }
export const HEIGHT_RANGE = [50, 260]
export const CIRCUMFERENCES = ['neck', 'shoulders', 'chest', 'waist', 'hips', 'abdomen', 'upperArmLeft', 'upperArmRight', 'forearmLeft', 'forearmRight', 'wristLeft', 'wristRight', 'thighLeft', 'thighRight', 'calfLeft', 'calfRight', 'ankleLeft', 'ankleRight']

const ranged = (keys, min, max) => Object.fromEntries(keys.map(k => [k, [min, max]]))
export const VALUE_RANGES = {
  weightKg: [20, 400],
  ...ranged(['skChest', 'skMidaxillary', 'skTriceps', 'skSubscapular', 'skAbdominal', 'skSuprailiac', 'skThigh', 'skBiceps', 'skCalf'], 1, 80),
  ...ranged(CIRCUMFERENCES, 1, 300),
  ...ranged(['bnHumerus', 'bnWrist', 'bnFemur', 'bnAnkle'], 2, 20),
  bioFat: [2, 70], bioMuscle: [5, 150], bioWater: [20, 80], bioVisceral: [1, 60], bioBmr: [500, 5000], bioBone: [0.5, 10],
  hrRest: [25, 150], hrMax: [100, 230], vo2max: [5, 100],
}

export const TEST_LIMITS = { note: 300, postureNote: 500, rows: 10, name: 60, unit: 12, exId: 64, exName: 120 }
export const TEST_RANGES = { wells: [0, 100], situps: [0, 200], pushups: [0, 300], hjump: [0, 400], vjump: [0, 150],
  kg: [0.5, 1000], reps: [1, 30], est: [0.5, 3000], custom: [-100000, 100000], fatGoal: [2, 60] }
export const FORMULA_IDS = ['epley', 'brzycki', 'lombardi', 'oconner', 'mayhew', 'wathan', 'lander', 'weighted']
// Region, then deviation: true asks for a side ('l', 'r' or 'b' for both). The order here is the order they are kept in.
export const POSTURE = {
  head: { forward: false, tilted: true, rotated: true },
  shoulders: { protracted: false, elevated: true, winged: true },
  spine: { lordosisCervical: false, straightCervical: false, kyphosisThoracic: false, straightThoracic: false, lordosisLumbar: false, straightLumbar: false, lateral: true },
  hip: { anteversion: false, retroversion: false, lateralTilt: true, rotation: true },
  knees: { valgus: true, varus: true, hyperextended: true, flexed: true },
  feet: { flat: true, cavus: true, pronated: true, supinated: true, abducted: true, adducted: true },
}
export const POSTURE_CONFLICTS = [['lordosisCervical', 'straightCervical'], ['kyphosisThoracic', 'straightThoracic'],
  ['lordosisLumbar', 'straightLumbar'], ['anteversion', 'retroversion'], ['valgus', 'varus'], ['hyperextended', 'flexed'],
  ['flat', 'cavus'], ['pronated', 'supinated'], ['abducted', 'adducted']]

export const CONTENT_KEYS = ['date', 'profile', 'values', 'note', 'tests', 'posture', 'nextDate', 'fatGoal']
/** The content of a record: what an older server does not return stays out. */
export const contentOfRecord = rec => Object.fromEntries(CONTENT_KEYS.filter(k => k in rec).map(k => [k, rec[k]]))
export const hasContent = rec => [rec.values, rec.tests, rec.posture].some(part => Object.keys(part ?? {}).length > 0)
export const withoutPhysical = ({ tests, posture, ...rest }) => rest

const keysOf = prefix => Object.keys(VALUE_RANGES).filter(k => k.startsWith(prefix))

export function assessmentGroups() {
  return [
    { id: 'skinfolds', title: t('Skinfolds'), keys: keysOf('sk') },
    { id: 'circumferences', title: t('Circumferences'), keys: [...CIRCUMFERENCES] },
    { id: 'bones', title: t('Diameters'), keys: keysOf('bn') },
    { id: 'bio', title: t('Bioimpedance'), keys: keysOf('bio') },
    { id: 'heart', title: t('Heart and fitness'), keys: ['hrRest', 'hrMax', 'vo2max'] },
  ]
}

const LABELS = {
  weightKg: () => t('Weight'), heightCm: () => t('Height'), sex: () => t('Sex'), birthDate: () => t('Birth date'), note: () => t('Note'),
  bioFat: () => t('Body fat (bioimpedance)'), bioMuscle: () => t('Muscle mass'), bioWater: () => t('Body water'),
  bioVisceral: () => t('Visceral fat level'), bioBmr: () => t('Basal metabolic rate'), bioBone: () => t('Bone mass'),
  hrRest: () => t('Resting heart rate'), hrMax: () => t('Maximum heart rate'), vo2max: () => t('VO2 max'),
}
const MEASURE_LABEL = Object.fromEntries(MEASUREMENT_FIELDS.map(f => [f.key, f.label]))
export const fieldLabel = key => LABELS[key]?.() ?? t(MEASURE_LABEL[key] ?? key)

const MASS = ['weightKg', 'bioMuscle', 'bioBone']
const LENGTH = ['heightCm', ...CIRCUMFERENCES]
const OTHER_UNITS = { bioFat: '%', bioWater: '%', bioBmr: 'kcal', hrRest: 'bpm', hrMax: 'bpm', vo2max: 'ml/kg/min' }

/** The unit a field is shown in for a profile in `unit` ('kg' or 'lb'); '' for one without. */
export function fieldUnit(key, unit) {
  if (MASS.includes(key)) return unit === 'lb' ? 'lb' : 'kg'
  // measurementUnit answers mm for a skinfold and cm for a diameter whatever the profile says.
  if (LENGTH.includes(key) || MEASURE_LABEL[key]) return measurementUnit(unit, { key })
  return OTHER_UNITS[key] ?? ''
}

const LB_PER_KG = 2.2046226218
// How many of the shown unit make one of the kept one.
const PER_CANONICAL = { lb: LB_PER_KG, in: 1 / 2.54 }
const factor = (key, unit) => PER_CANONICAL[fieldUnit(key, unit)] ?? 1
const round = (n, d) => Math.round(n * d) / d
const isBlank = v => v === undefined || v === null || v === ''

export const toShown = (key, value, unit) => isBlank(value) ? null : round(value * factor(key, unit), 100)
// Not fromMeasurementDisplay: that nulls an out of range number, and outOfRange has to see it.
export const fromShown = (key, shown, unit) => isBlank(shown) ? null : round(shown / factor(key, unit), 1000)

/** The range of a field in the shown unit, or `range` in place of its own, rounded inwards: 20 kg is 44.09 lb, which converts back to less than 20 kg. */
export function shownRange(key, unit, range = key === 'heightCm' ? HEIGHT_RANGE : VALUE_RANGES[key]) {
  const [min, max] = range
  return [Math.ceil(min * factor(key, unit) * 100) / 100, Math.floor(max * factor(key, unit) * 100) / 100]
}

// Not fmtNum: it rounds to one decimal by default, and the record shows what was measured.
export const fmtValue = n => n.toLocaleString(dateLocale(), { maximumFractionDigits: 2 })
/** A kept value as text, in the unit it is shown in. */
export const showValue = (key, value, unit) => {
  const u = fieldUnit(key, unit)
  return fmtValue(toShown(key, value, unit)) + (!u ? '' : u === '%' ? u : ' ' + u)
}

// As the server keeps it, or undefined when it is not a number inside the range.
const numberIn = (v, [min, max]) => {
  if (!Number.isFinite(v)) return undefined
  const n = round(v, 1000)
  return n >= min && n <= max ? n : undefined
}

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const isDate = d => { if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false; const x = new Date(d + 'T00:00:00Z'); return !isNaN(x) && x.toISOString().slice(0, 10) === d }

// How each field of a result is kept; undefined drops the row.
const num = range => v => numberIn(v, range)
const whole = range => v => (Number.isInteger(v) ? numberIn(v, range) : undefined)
const textIn = (v, max) => { const x = typeof v === 'string' ? v.trim() : ''; return x && x.length <= max ? x : undefined }
const TEST_FIELDS = {
  wells: { cm: num(TEST_RANGES.wells), zero: v => (v === 23 || v === 26 ? v : undefined) },
  situps: { reps: whole(TEST_RANGES.situps) },
  pushups: { reps: whole(TEST_RANGES.pushups), knees: v => v === true },
  hjump: { cm: num(TEST_RANGES.hjump) },
  vjump: { cm: num(TEST_RANGES.vjump) },
  oneRm: {
    exId: v => (typeof v === 'string' && v !== '' && v.length <= TEST_LIMITS.exId ? v : undefined),
    // Cut, not refused: it is the exercise's own name, not something typed here.
    name: v => textIn(typeof v === 'string' ? v.trim().slice(0, TEST_LIMITS.exName) : v, TEST_LIMITS.exName),
    kg: num(TEST_RANGES.kg), reps: whole(TEST_RANGES.reps),
  },
  custom: {
    name: v => textIn(v, TEST_LIMITS.name),
    unit: v => (isBlank(v) || (typeof v === 'string' && !v.trim()) ? '' : textIn(v, TEST_LIMITS.unit)),
    value: num(TEST_RANGES.custom),
  },
}
// Picked beside the result: a row with only these has nothing typed in, and goes without a mark.
const CHOICES = ['zero', 'knees']
// The tests that are lists: the field marked when a row cannot be added, and what makes it the same row.
const LISTS = { oneRm: ['exId', r => r.exId], custom: ['name', r => JSON.stringify([r.name, r.unit])] }
const noteOf = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')

// One result, or null. Every field that stops a typed row is added to `marks`.
function rowOf(sent, fields, at, marks) {
  if (!isObj(sent)) return null
  const note = noteOf(sent.note, TEST_LIMITS.note)
  const empty = v => isBlank(v) || (typeof v === 'string' && !v.trim())
  if (empty(note) && Object.keys(fields).every(k => CHOICES.includes(k) || empty(sent[k]))) return null
  const row = {}
  const wrong = []
  for (const [key, keep] of Object.entries(fields)) {
    const kept = keep(sent[key])
    if (kept === undefined) wrong.push(`${at}.${key}`)
    else row[key] = kept
  }
  if (wrong.length) { marks.push(...wrong); return null }
  if ('exId' in fields && sent.bell === true) row.bell = true
  // The estimate is kept as it was made, never worked out here.
  const est = numberIn(sent.est, TEST_RANGES.est)
  if ('exId' in fields && FORMULA_IDS.includes(sent.formula) && est !== undefined) Object.assign(row, { formula: sent.formula, est })
  return note ? { ...row, note } : row
}

function testsOf(sent, marks) {
  const tests = {}
  for (const [test, fields] of Object.entries(TEST_FIELDS)) {
    const given = isObj(sent) ? sent[test] : undefined
    if (!LISTS[test]) {
      const row = rowOf(given, fields, test, marks)
      if (row) tests[test] = row
      continue
    }
    const [field, idOf] = LISTS[test]
    const rows = [], seen = new Set()
    for (const [i, one] of (Array.isArray(given) ? given : []).entries()) {
      const row = rowOf(one, fields, `${test}.${i}`, marks)
      if (!row) continue
      if (seen.has(idOf(row)) || rows.length === TEST_LIMITS.rows) { marks.push(`${test}.${i}.${field}`); continue }
      seen.add(idOf(row))
      rows.push(row)
    }
    if (rows.length) tests[test] = rows
  }
  return tests
}

// A region that is wrong goes whole: what is left of it would say something that was not seen.
function postureOf(sent, marks) {
  const posture = {}
  for (const [region, known] of Object.entries(POSTURE)) {
    const given = isObj(sent) ? sent[region] : undefined
    if (!isObj(given)) continue
    const note = noteOf(given.note, TEST_LIMITS.postureNote)
    if (!isObj(given.devs)) { if (note.trim()) marks.push(`posture.${region}`); continue }
    const devs = {}
    for (const dev of Object.keys(known)) if (given.devs[dev] !== undefined) devs[dev] = given.devs[dev]
    const wrong = Object.keys(given.devs).some(k => !Object.hasOwn(known, k))
      || Object.entries(devs).some(([k, side]) => (known[k] ? !['l', 'r', 'b'].includes(side) : side !== true))
      || POSTURE_CONFLICTS.some(([x, y]) => devs[x] && devs[y] && (devs[x] === devs[y] || devs[x] === 'b' || devs[y] === 'b'))
    if (wrong) marks.push(`posture.${region}`)
    else posture[region] = note ? { devs, note } : { devs }
  }
  return posture
}

// The content that can be sent, and the fields that are filled in and left out of it.
function cleaned({ date, profile, values, note, tests, posture, nextDate, fatGoal }) {
  const kept = { date, profile: {}, values: {}, note: noteOf(note, ASSESSMENT_LIMITS.note) }
  if (normalizeSex(profile?.sex)) kept.profile.sex = profile.sex
  // ageAt is null for a date that is not real and for a birth after the assessment.
  const born = profile?.birthDate
  if (ageAt(born, date) !== null && born >= '1900-01-01') kept.profile.birthDate = born
  const height = numberIn(profile?.heightCm, HEIGHT_RANGE)
  if (height !== undefined) kept.profile.heightCm = height
  for (const [key, range] of Object.entries(VALUE_RANGES)) {
    const n = numberIn(values?.[key], range)
    if (n !== undefined) kept.values[key] = n
  }

  const dropped = (given, ok, keys) => keys.filter(k => !isBlank(given?.[k]) && !(k in ok))
  const marks = [
    ...dropped(profile, kept.profile, ['birthDate', 'heightCm']),
    ...dropped(values, kept.values, Object.keys(VALUE_RANGES)),
  ]
  if (tests !== undefined) kept.tests = testsOf(tests, marks)
  if (posture !== undefined) kept.posture = postureOf(posture, marks)
  // These two keep their key when wrong: the server always returns them, and records are compared as text.
  if (nextDate !== undefined) {
    kept.nextDate = isDate(nextDate) && nextDate >= date ? nextDate : null
    if (kept.nextDate === null && !isBlank(nextDate)) marks.push('nextDate')
  }
  if (fatGoal !== undefined) {
    kept.fatGoal = numberIn(fatGoal, TEST_RANGES.fatGoal) ?? null
    if (kept.fatGoal === null && !isBlank(fatGoal)) marks.push('fatGoal')
  }
  return { kept, marks }
}

/** What goes to the server: the content without empty, half filled or out of range fields, in contentOf's key order. */
export const validContent = content => cleaned(content).kept

/** The fields that are filled in and that validContent leaves out. Rows are numbered as they came in. */
export const outOfRange = content => cleaned(content).marks

// A region with its deviations (null: not looked at) and its note; gone with neither.
function withRegion(posture, region, devs, note) {
  const next = { ...posture }
  if (devs) next[region] = note ? { devs, note } : { devs }
  else if (note) next[region] = { note }
  else delete next[region]
  return next
}

/** The posture with one deviation set (true, 'l', 'r' or 'b') or cleared (null). The sides in common leave the other of a pair. */
export function setDeviation(posture, region, key, side) {
  const devs = { ...posture?.[region]?.devs }
  if (side) {
    devs[key] = side
    for (const pair of POSTURE_CONFLICTS.filter(p => p.includes(key))) {
      const other = pair[0] === key ? pair[1] : pair[0]
      if (!devs[other]) continue
      if (side === true || side === 'b' || devs[other] === side) delete devs[other]
      else if (devs[other] === 'b') devs[other] = side === 'l' ? 'r' : 'l'
    }
  } else if (key in devs) delete devs[key]
  else return posture   // clearing what was not marked must not undo "no deviation"
  return withRegion(posture, region, Object.keys(devs).length ? devs : null, posture?.[region]?.note)
}

export const setNoDeviation = (posture, region, on) => withRegion(posture, region, on ? {} : null, posture?.[region]?.note)

/** { max, estimated, low, high, limit } in bpm: the informed maximum, else 220 minus the age; null with neither. */
export function heartOf(values, profile, date) {
  const informed = values?.hrMax ?? null
  const age = ageAt(profile?.birthDate, date)
  const max = informed ?? (age === null ? null : 220 - age)
  if (max === null) return null
  const at = percent => Math.round(max * percent / 100)
  return { max, estimated: informed === null, low: at(60), high: at(75), limit: at(90) }
}

/** Everything worked out from one record, and from nothing else. Masses in kg, the sum of skinfolds in mm. */
export function resultsOf(content) {
  const { date, profile, values } = validContent(content)
  const folds = keysOf('sk').filter(k => k in values)
  const { fat, simple, advanced, ideal } = assessmentOf(sheetSource({ date, profile, values }), date)
  return {
    foldSum: folds.length ? round(folds.reduce((sum, k) => sum + values[k], 0), 100) : null,
    foldCount: folds.length,
    fat, simple, advanced, ideal,
    bmi: bmi(values.weightKg, profile.heightCm),
    heart: heartOf(values, profile, date),
    vo2max: values.vo2max ?? null,
  }
}

/** What was filled in, in resultSections' shape: the account data with the weight, then each group. `day` writes a date. */
export function measuredSections(content, unit, day) {
  const { profile, values } = validContent(content)
  const rowsOf = keys => keys.filter(k => k in values).map(k => [fieldLabel(k), showValue(k, values[k], unit)])
  const data = [
    profile.sex && [fieldLabel('sex'), sexLabel(profile.sex)],
    profile.birthDate && [fieldLabel('birthDate'), day(profile.birthDate)],
    profile.heightCm !== undefined && [fieldLabel('heightCm'), showValue('heightCm', profile.heightCm, unit)],
    ...rowsOf(['weightKg']),
  ].filter(Boolean)
  return [{ title: t('Data'), rows: data }, ...assessmentGroups().map(g => ({ title: g.title, rows: rowsOf(g.keys) }))].filter(s => s.rows.length)
}

/** resultsOf as text: [{ title, rows: [[label, value], ...] }], without what has nothing to show. */
export function resultSections(content, unit) {
  const r = resultsOf(content)
  const mass = (label, kg) => [label, showValue('weightKg', kg, unit)]
  const results = [
    r.foldSum !== null && [t('Sum of skinfolds ({0})', r.foldCount), fmtValue(r.foldSum) + ' mm'],
    r.fat.jp7 !== null && [t('Jackson and Pollock 7 skinfolds'), fmtValue(r.fat.jp7) + '%'],
    r.fat.jp3 !== null && [t('Jackson and Pollock 3 skinfolds'), fmtValue(r.fat.jp3) + '%'],
    r.bmi !== null && [t('BMI'), fmtValue(r.bmi)],
    r.ideal && [t('Ideal weight'), `${fmtValue(toShown('weightKg', r.ideal.minKg, unit))} – ${showValue('weightKg', r.ideal.maxKg, unit)}`],
    ...(r.heart ? [
      r.heart.estimated && [t('Estimated maximum heart rate'), r.heart.max + ' bpm'],
      [t('Ideal heart rate range'), `${r.heart.low} – ${r.heart.high} bpm`],
      [t('Heart rate limit'), r.heart.limit + ' bpm'],
    ] : []),
  ].filter(Boolean)
  const simple = r.simple ? [mass(t('Fat mass'), r.simple.fat), mass(t('Lean mass'), r.simple.lean)] : []
  const advanced = r.advanced ? [
    mass(t('Fat mass'), r.advanced.fat), mass(t('Bone mass'), r.advanced.bone),
    mass(t('Residual mass'), r.advanced.residual), mass(t('Muscle mass'), r.advanced.muscle),
  ] : []
  // Each says it is calculated: the bioimpedance has a muscle mass too, as the device gave it.
  return [
    { title: t('Results'), rows: results },
    { title: t('Simple composition, calculated from skinfolds'), rows: simple },
    { title: t('Advanced composition, calculated from skinfolds and bones'), rows: advanced },
  ].filter(s => s.rows.length)
}

/** What a new assessment starts from: the student's profile, else the newest concluded one. `lastKg` is a hint, never sent. */
export function prefillOf(studentS, previous) {
  const last = (previous || []).filter(r => r.concludedAt != null)
    .reduce((best, r) => (!best || r.date > best.date ? r : best), null)
  const from = {
    sex: normalizeSex(studentS?.sex) ?? last?.profile.sex,
    birthDate: normalizeBirthDate(studentS?.birthDate) ?? last?.profile.birthDate,
    heightCm: normalizeHeightCm(studentS?.heightCm) ?? last?.profile.heightCm,
  }
  const weighIn = latestWeighIn(studentS)
  return {
    profile: Object.fromEntries(Object.entries(from).filter(([, v]) => v !== undefined)),
    lastKg: weighIn ? fromShown('weightKg', weighIn.w, studentS.unit) : last?.values.weightKg ?? null,
  }
}

/** { id, date } of the next assessment, as the newest concluded record has it (of two on one date, the last concluded), or null. */
export function nextAssessmentOf(records) {
  const last = records.filter(r => r.concludedAt != null)
    .sort((a, b) => a.date.localeCompare(b.date) || a.concludedAt - b.concludedAt).at(-1)
  const date = last && validContent(last).nextDate
  return date ? { id: last.id, date } : null
}

export const sexLabel = sex => sex === 'm' ? t('Male') : t('Female')

const CSV_KEYS = ['sex', 'birthDate', 'heightCm', ...Object.keys(VALUE_RANGES), 'note']

/**
 * One row per filled field of each record, in kg, cm and mm. ISO dates and dots, no BOM, as formsCsv. `partRows`
 * (lib/assessment-tests.js) gives the [field, value, unit] rows of the tests, the posture and what comes next.
 */
export function assessmentsCsv(records, headers, partRows = () => []) {
  const rows = [headers]
  for (const r of records) {
    const all = { ...r.profile, ...r.values, note: r.note }
    for (const key of CSV_KEYS) {
      if (isBlank(all[key])) continue
      rows.push([r.date, fieldLabel(key), key === 'sex' ? sexLabel(all[key]) : all[key], fieldUnit(key, 'kg')])
    }
    for (const row of partRows(r)) rows.push([r.date, ...row])
  }
  return rows.map(cells => cells.map(csvField).join(',')).join('\r\n') + '\r\n'
}
