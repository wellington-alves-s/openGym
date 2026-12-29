import { describe, expect, it } from 'vitest'
import * as server from '../../../api/assessments.js'
import {
  ASSESSMENT_LIMITS, CIRCUMFERENCES, HEIGHT_RANGE, VALUE_RANGES, assessmentGroups, assessmentsCsv, fieldLabel, fieldUnit,
  fromShown, heartOf, outOfRange, prefillOf, resultsOf, shownRange, toShown, validContent,
} from './assessments.js'
import { bodyFatOf } from './body-fat.js'
import { csvField } from './export-csv.js'

const NOW = Date.parse('2026-12-29T12:00:00Z')
const FOLDS = { skChest: 20, skMidaxillary: 15, skTriceps: 10, skSubscapular: 15, skAbdominal: 20, skSuprailiac: 10, skThigh: 10 }
const content = (over = {}) => ({
  date: '2026-12-29', profile: { sex: 'm', birthDate: '1990-01-01', heightCm: 175 },
  values: { weightKg: 80, ...FOLDS, bnWrist: 5.6, bnFemur: 9.5 }, note: '', ...over,
})

describe('the copies of the server rules', () => {
  it('match api/assessments.js, key order included', () => {
    const ours = { ASSESSMENT_LIMITS, HEIGHT_RANGE, CIRCUMFERENCES, VALUE_RANGES }
    for (const [name, value] of Object.entries(ours)) expect(JSON.stringify(value), name).toBe(JSON.stringify(server[name]))
  })
})

describe('validContent', () => {
  const messy = {
    note: 'ok',
    values: { vo2max: 42.12345, waist: 80.5, weightKg: 8, skChest: null, skThigh: '', hrMax: NaN, bmi: 22, hips: '90' },
    profile: { heightCm: 175.00049, birthDate: '1990-01-01', sex: 'x' },
    date: '2026-12-29',
    id: 'abc',
  }
  const cases = {
    messy,
    full: content(),
    empty: { date: '2026-12-29' },
    'null note': content({ note: null }),
    'long note': content({ note: 'x'.repeat(2001) }),
    'all out': content({ profile: { heightCm: 20, birthDate: '2027-01-01', sex: '' }, values: { weightKg: 401 } }),
  }

  it.each(Object.entries(cases))('%s: is accepted by contentOf, in its key order', (_, c) => {
    const clean = validContent(c)
    const kept = server.contentOf(clean, NOW)
    expect(kept.code).toBeUndefined()
    expect(JSON.stringify(clean)).toBe(JSON.stringify(kept))
  })

  it('keeps the good values and leaves the rest out, without touching what it was given', () => {
    const before = structuredClone(messy)
    expect(validContent(messy)).toEqual({ date: '2026-12-29', profile: { birthDate: '1990-01-01', heightCm: 175 }, values: { waist: 80.5, vo2max: 42.123 }, note: 'ok' })
    expect(messy).toEqual(before)
  })
})

describe('outOfRange', () => {
  it('points at a half typed birth date, which is not sent', () => {
    const c = content({ profile: { birthDate: '0019-05-01' } })
    expect(outOfRange(c)).toEqual(['birthDate'])
    expect(validContent(c).profile).toEqual({})
  })

  it.each(['1899-12-31', '2026-12-30', '1990-02-30', '199-01-01'])('birth date %s', birthDate => {
    expect(outOfRange(content({ profile: { birthDate } }))).toEqual(['birthDate'])
  })

  it('names the height and the values, and not what is empty', () => {
    const c = content({ profile: { heightCm: 17 }, values: { weightKg: 8, waist: 80, hips: null, neck: '', hrMax: NaN } })
    expect(outOfRange(c)).toEqual(['heightCm', 'weightKg', 'hrMax'])
    expect(outOfRange(content())).toEqual([])
  })
})

describe('units', () => {
  it('shows mass and length in the profile unit, skinfolds in mm and diameters in cm', () => {
    const of = unit => ['weightKg', 'bioMuscle', 'bioBone', 'heightCm', 'waist', 'skChest', 'bnWrist', 'bioFat', 'bioWater', 'bioVisceral', 'bioBmr', 'hrRest', 'hrMax', 'vo2max', 'sex'].map(k => fieldUnit(k, unit))
    expect(of('kg')).toEqual(['kg', 'kg', 'kg', 'cm', 'cm', 'mm', 'cm', '%', '%', '', 'kcal', 'bpm', 'bpm', 'ml/kg/min', ''])
    expect(of('lb')).toEqual(['lb', 'lb', 'lb', 'in', 'in', 'mm', 'cm', '%', '%', '', 'kcal', 'bpm', 'bpm', 'ml/kg/min', ''])
  })

  it('goes there and back without drifting', () => {
    expect(toShown('weightKg', fromShown('weightKg', 181.3, 'lb'), 'lb')).toBe(181.3)
    expect(toShown('waist', fromShown('waist', 35.45, 'lb'), 'lb')).toBe(35.45)
    expect(fromShown('waist', 35.45, 'lb')).toBe(90.043)
    expect(fromShown('skChest', 12, 'lb')).toBe(12)
    expect(toShown('waist', 80.126, 'kg')).toBe(80.13)
  })

  it('keeps empty empty, and leaves an out of range number to outOfRange', () => {
    for (const v of [null, undefined, '']) expect([fromShown('waist', v, 'kg'), toShown('waist', v, 'kg')]).toEqual([null, null])
    expect(fromShown('weightKg', 8, 'kg')).toBe(8)
  })
})

describe('shownRange', () => {
  it('is rounded inwards in the shown unit', () => {
    expect(shownRange('weightKg', 'kg')).toEqual([20, 400])
    expect(shownRange('weightKg', 'lb')).toEqual([44.1, 881.84])   // 44.09 lb is 19.999 kg
    expect(shownRange('heightCm', 'lb')).toEqual([19.69, 102.36])
    expect(shownRange('bioBone', 'kg')).toEqual([0.5, 10])
  })

  it('every bound it shows is accepted when typed', () => {
    for (const unit of ['kg', 'lb']) for (const key of ['heightCm', ...Object.keys(VALUE_RANGES)]) for (const shown of shownRange(key, unit)) {
      const v = fromShown(key, shown, unit)
      const content = { date: '2026-12-20', profile: key === 'heightCm' ? { heightCm: v } : {}, values: key === 'heightCm' ? {} : { [key]: v }, note: '' }
      expect(outOfRange(content), `${key} ${shown} ${unit}`).toEqual([])
    }
  })
})

describe('labels and groups', () => {
  it('groups every value but the weight', () => {
    const groups = assessmentGroups()
    expect(groups.map(g => [g.id, g.title])).toEqual([['skinfolds', 'Skinfolds'], ['circumferences', 'Circumferences'], ['bones', 'Diameters'], ['bio', 'Bioimpedance'], ['heart', 'Heart and fitness']])
    expect(['weightKg', ...groups.flatMap(g => g.keys)]).toEqual(Object.keys(VALUE_RANGES))
  })

  it('has a name for every field', () => {
    for (const key of [...Object.keys(VALUE_RANGES), 'heightCm', 'sex', 'birthDate', 'note']) expect(fieldLabel(key), key).not.toBe(key)
    expect(fieldLabel('skChest')).toBe('Chest skinfold')
    expect(fieldLabel('bioFat')).not.toBe('Body fat')
  })
})

describe('heartOf', () => {
  const profile = { birthDate: '1990-01-01' }

  it('estimates the maximum from the age on the date', () => {
    expect(heartOf({}, profile, '2026-12-29')).toEqual({ max: 184, estimated: true, low: 110, high: 138, limit: 166 })
  })

  it('takes the informed maximum over the estimate', () => {
    expect(heartOf({ hrMax: 190 }, profile, '2026-12-29')).toEqual({ max: 190, estimated: false, low: 114, high: 143, limit: 171 })
    expect(heartOf({ hrMax: 190 }, {}, '2026-12-29')?.max).toBe(190)
  })

  it('is null with neither', () => {
    expect(heartOf({}, {}, '2026-12-29')).toBeNull()
  })
})

describe('resultsOf', () => {
  it('works out the numbers from the record alone', () => {
    const c = content()
    const r = resultsOf(c)
    expect(r.foldSum).toBe(100)
    expect(r.foldCount).toBe(7)
    expect(r.fat).toEqual(bodyFatOf(c.values, { age: 36, sex: 'm' }))
    expect(r.simple).not.toBeNull()
    expect(r.advanced).not.toBeNull()
    expect(r.ideal).toEqual({ minKg: 56.7, maxKg: 76.3 })
    expect(r.bmi).toBe(26.1)
    expect(r.heart.max).toBe(184)
    expect(r.vo2max).toBeNull()
  })

  it('has no composition without a weight', () => {
    const r = resultsOf(content({ values: FOLDS }))
    expect(r.fat.jp7).not.toBeNull()
    expect([r.simple, r.advanced, r.bmi]).toEqual([null, null, null])
  })

  it('has nothing to say about an empty record', () => {
    expect(resultsOf({ date: '2026-12-29', profile: {}, values: {}, note: '' })).toEqual({
      foldSum: null, foldCount: 0, fat: { jp7: null, jp3: null }, simple: null, advanced: null, ideal: null, bmi: null, heart: null, vo2max: null,
    })
  })
})

describe('prefillOf', () => {
  const rec = (date, profile, values = {}, concludedAt = 1) => ({ date, profile, values, concludedAt })
  const previous = [
    rec('2026-01-10', { sex: 'f', birthDate: '1980-01-01', heightCm: 160 }, { weightKg: 60 }),
    rec('2026-03-10', { sex: 'f', birthDate: '1981-01-01', heightCm: 161 }, { weightKg: 61 }),
    rec('2026-02-10', { heightCm: 150 }, { weightKg: 50 }),
    rec('2026-05-10', { sex: 'm', heightCm: 199 }, { weightKg: 99 }, null),
  ]

  it('takes the student first', () => {
    const S = { unit: 'lb', sex: 'm', birthDate: '1990-01-01', heightCm: 175, bodyweight: [{ d: '2026-12-01', w: 181.3 }, { d: '2026-11-01', w: 200 }] }
    expect(prefillOf(S, previous)).toEqual({ profile: { sex: 'm', birthDate: '1990-01-01', heightCm: 175 }, lastKg: 82.236 })
  })

  it('falls back to the newest concluded assessment, field by field', () => {
    expect(prefillOf(null, previous)).toEqual({ profile: { sex: 'f', birthDate: '1981-01-01', heightCm: 161 }, lastKg: 61 })
    expect(prefillOf({ unit: 'kg', heightCm: 170, bodyweight: [] }, previous)).toEqual({ profile: { sex: 'f', birthDate: '1981-01-01', heightCm: 170 }, lastKg: 61 })
  })

  it('is empty with neither', () => {
    expect(prefillOf(null, [])).toEqual({ profile: {}, lastKg: null })
  })
})

describe('assessmentsCsv', () => {
  const headers = ['Date', 'Field', 'Value', 'Unit']
  const csv = assessmentsCsv([{ date: '2026-12-29', profile: { sex: 'f', birthDate: '1990-01-01', heightCm: 165 }, values: { weightKg: 60.5, skChest: 12 }, note: '=1+1' }], headers)

  it('has one row per field, in canonical units', () => {
    expect(csv.split('\r\n')).toEqual([
      'Date,Field,Value,Unit',
      '2026-12-29,Sex,Female,',
      '2026-12-29,Birth date,1990-01-01,',
      '2026-12-29,Height,165,cm',
      '2026-12-29,Weight,60.5,kg',
      '2026-12-29,Chest skinfold,12,mm',
      "2026-12-29,Note,'=1+1,",
      '',
    ])
  })

  it('escapes a formula as the workout export does, and leaves empty fields out', () => {
    expect(csv).toContain(csvField('=1+1'))
    expect(assessmentsCsv([{ date: '2026-12-29', profile: {}, values: {}, note: '' }], headers)).toBe('Date,Field,Value,Unit\r\n')
  })
})
