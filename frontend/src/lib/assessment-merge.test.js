import { describe, it, expect } from 'vitest'
import { mergeAssessments, sheetSeries } from './assessment-merge.js'
import { assessmentOf, assessmentSeries } from './body-assessment.js'
import { emptyMeasurement, normalizeMeasurementsState } from './measurements.js'

const D = '2026-11-01'
const noon = d => new Date(d + 'T12:00:00').getTime()
const rec = (id, date, values, extra) => ({ id, date, profile: {}, values, note: '', concludedAt: 1, ...extra })
const state = (over = {}) => normalizeMeasurementsState({ unit: 'kg', bodyweight: [], measurements: [], ...over })
const freeze = o => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o) } return o }

const MAN = { sex: 'm', birthDate: '1990-01-01' }
const S7 = state({
  ...MAN, heightCm: 175,
  bodyweight: [{ d: D, w: 80, t: 1 }],
  measurements: [{ d: D, skChest: 20, skMidaxillary: 15, skTriceps: 10, skSubscapular: 15, skAbdominal: 20, skSuprailiac: 10, skThigh: 10, bnWrist: 5.6, bnFemur: 9.5 }],
})
const FOLDS3 = { skChest: 10, skAbdominal: 20, skThigh: 15 }

describe('mergeAssessments', () => {
  it('is the same object without a concluded assessment', () => {
    const S = state()
    expect(mergeAssessments(S, [rec('a', D, { weightKg: 90 }, { concludedAt: null })])).toBe(S)
    expect(mergeAssessments(S, [])).toBe(S)
    expect(mergeAssessments(S, undefined)).toBe(S)
  })

  it('shows the trainer weight in the profile unit and keeps the student one in own', () => {
    const S = state({ unit: 'lb', bodyweight: [{ d: D, w: 170 }] })
    const m = mergeAssessments(S, [rec('a', D, { weightKg: 80 })])
    expect(m.bodyweight).toEqual([{ d: D, w: 176.37, t: noon(D) }])
    expect(m.own).toBe(S)
    expect(m.own.bodyweight[0].w).toBe(170)
    expect(m.sheets[D].id).toBe('a')
  })

  it('merges measurements field by field over the student entry', () => {
    const custom = [{ id: 'c1', name: 'Score', unit: 'none' }]
    const S = state({ customMeasurements: custom, measurements: [{ d: D, waist: 90, hips: 100, other: [{ id: 'c1', value: 7 }] }] })
    const [entry] = mergeAssessments(S, [rec('a', D, { waist: 82 })]).measurements
    expect(entry.waist).toBe(82)
    expect(entry.hips).toBe(100)
    expect(entry.other[0].value).toBe(7)
  })

  it('takes the last concluded of two on one date, whole, in either order', () => {
    const two = [rec('a', D, { waist: 70, hips: 90, weightKg: 60 }, { concludedAt: 1 }), rec('b', D, { waist: 71 }, { concludedAt: 2 })]
    for (const records of [two, [...two].reverse()]) {
      const m = mergeAssessments(state(), records)
      expect(m.sheets[D].id).toBe('b')
      expect(m.measurements[0].waist).toBe(71)
      expect(m.measurements[0].hips).toBeNull()
      expect(m.bodyweight).toEqual([])
    }
  })

  it('creates no measurement entry for weight or bioimpedance alone', () => {
    const S = state()
    expect(mergeAssessments(S, [rec('a', D, { weightKg: 80 })]).measurements).toEqual([])
    expect(mergeAssessments(S, [rec('a', D, { bioFat: 20 })]).measurements).toEqual([])
  })

  it('leaves the student weigh-in alone when the sheet has no weight', () => {
    const S = state({ bodyweight: [{ d: D, w: 81, t: 5 }] })
    expect(mergeAssessments(S, [rec('a', D, { waist: 82 })]).bodyweight).toEqual([{ d: D, w: 81, t: 5 }])
  })

  it('adds a sheet-only date in order, with a diameter whose field is off', () => {
    const S = state({ customMeasurements: [{ id: 'c1', name: 'Score', unit: 'none' }], measurements: [{ d: '2026-10-01', waist: 90 }, { d: '2026-12-01', waist: 88 }] })
    const m = mergeAssessments(S, [rec('a', D, { bnWrist: 5.6, bioFat: 20 })])
    expect(S.measurementEnabled).not.toContain('bnWrist')
    expect(m.measurements.map(e => e.d)).toEqual(['2026-10-01', D, '2026-12-01'])
    expect(m.measurements[1]).toEqual({ ...emptyMeasurement(D, S.customMeasurements), bnWrist: 5.6 })
  })

  it('does not change what it is given', () => {
    const S = freeze({ unit: 'kg', bodyweight: [{ d: '2026-12-01', w: 80 }, { d: D, w: 81 }], measurements: [{ d: '2026-12-01', waist: 1 }, { d: D, waist: 2 }] })
    const records = freeze([rec('b', D, { weightKg: 90, waist: 3 }, { concludedAt: 2 }), rec('a', D, { waist: 4 })])
    const m = mergeAssessments(S, records)
    expect(m.bodyweight.map(b => b.d)).toEqual([D, '2026-12-01'])
    expect(m.measurements.map(e => e.waist)).toEqual([3, 1])
  })
})

describe('sheetSeries', () => {
  it('lists the sheets by date, masses in the profile unit', () => {
    const m = mergeAssessments(state({ unit: 'lb' }), [
      rec('b', '2026-12-01', { bioMuscle: 41, bioFat: 18, hrRest: 58 }),
      rec('a', D, { bioMuscle: 40, bioFat: 20 }),
    ])
    expect(sheetSeries(m, 'bioMuscle')).toEqual([{ t: noon(D), d: D, y: 88.18 }, { t: noon('2026-12-01'), d: '2026-12-01', y: 90.39 }])
    expect(sheetSeries(m, 'bioFat').map(p => p.y)).toEqual([20, 18])
    expect(sheetSeries(m, 'hrRest')).toEqual([{ t: noon('2026-12-01'), d: '2026-12-01', y: 58 }])
  })

  it('is empty without sheets', () => {
    expect(sheetSeries(state(), 'bioFat')).toEqual([])
  })
})

describe('assessmentOf on joined data', () => {
  const join = (date, values, profile = MAN) => mergeAssessments(S7, [rec('a', date, values, { profile })])

  it('works out a date with skinfolds from the sheet only', () => {
    const a = assessmentOf(join(D, FOLDS3), D)
    expect(a.fat.jp7).toBeNull()
    expect(a.fat.jp3).not.toBeNull()
    expect(a.sheet).toBe('a')
  })

  it('gives nothing, not the student numbers, for a sheet with skinfolds and no sex', () => {
    const a = assessmentOf(join(D, FOLDS3, {}), D)
    expect(a.fat).toEqual({ jp7: null, jp3: null })
    expect(a.sheet).toBe('a')
  })

  it('uses only the student data, weight included, for a sheet without skinfolds', () => {
    const m = join(D, { weightKg: 100, waist: 80 })
    expect(assessmentOf(m, D)).toEqual(assessmentOf(S7, D))
    expect(assessmentOf(m, D)).not.toHaveProperty('sheet')
  })

  it('does not lend an earlier trainer weight to a later student date', () => {
    expect(assessmentOf(join('2026-10-01', { weightKg: 100 }), D)).toEqual(assessmentOf(S7, D))
  })

  it('puts a sheet-only date with skinfolds in the series', () => {
    expect(assessmentSeries(join('2026-12-01', FOLDS3)).map(p => p.d)).toEqual([D, '2026-12-01'])
  })
})
