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

/** The range of a field in the shown unit, rounded inwards: 20 kg is 44.09 lb, which converts back to less than 20 kg. */
export function shownRange(key, unit) {
  const [min, max] = key === 'heightCm' ? HEIGHT_RANGE : VALUE_RANGES[key]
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

/** What goes to the server: the content without empty or out of range fields, in contentOf's key order. */
export function validContent({ date, profile, values, note }) {
  const kept = { date, profile: {}, values: {}, note: typeof note === 'string' ? note.slice(0, ASSESSMENT_LIMITS.note) : '' }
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
  return kept
}

/** The keys that are filled in and that validContent leaves out. */
export function outOfRange(content) {
  const kept = validContent(content)
  const dropped = (given, ok, keys) => keys.filter(k => !isBlank(given?.[k]) && !(k in ok))
  return [
    ...dropped(content.profile, kept.profile, ['birthDate', 'heightCm']),
    ...dropped(content.values, kept.values, Object.keys(VALUE_RANGES)),
  ]
}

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

export const sexLabel = sex => sex === 'm' ? t('Male') : t('Female')

const CSV_KEYS = ['sex', 'birthDate', 'heightCm', ...Object.keys(VALUE_RANGES), 'note']

/** One row per filled field of each record, in kg, cm and mm. ISO dates and dots, no BOM, as formsCsv. */
export function assessmentsCsv(records, headers) {
  const rows = [headers]
  for (const r of records) {
    const all = { ...r.profile, ...r.values, note: r.note }
    for (const key of CSV_KEYS) {
      if (isBlank(all[key])) continue
      rows.push([r.date, fieldLabel(key), key === 'sex' ? sexLabel(all[key]) : all[key], fieldUnit(key, 'kg')])
    }
  }
  return rows.map(cells => cells.map(csvField).join(',')).join('\r\n') + '\r\n'
}
