import { describe, expect, it } from 'vitest'
import * as server from '../../../api/assessments.js'
import {
  ASSESSMENT_LIMITS, CIRCUMFERENCES, CONTENT_KEYS, FORMULA_IDS, HEIGHT_RANGE, POSTURE, POSTURE_CONFLICTS, TEST_LIMITS,
  TEST_RANGES, VALUE_RANGES, assessmentGroups, assessmentsCsv, contentOfRecord, fieldLabel, fieldUnit, fromShown,
  hasContent, heartOf, outOfRange, prefillOf, resultsOf, setDeviation, setNoDeviation, shownRange, toShown, validContent,
  withoutPhysical,
} from './assessments.js'
import { bodyFatOf } from './body-fat.js'
import { csvField } from './export-csv.js'
import { FORMULAS } from './onerm.js'

const NOW = Date.parse('2026-12-29T12:00:00Z')
const FOLDS = { skChest: 20, skMidaxillary: 15, skTriceps: 10, skSubscapular: 15, skAbdominal: 20, skSuprailiac: 10, skThigh: 10 }
const content = (over = {}) => ({
  date: '2026-12-29', profile: { sex: 'm', birthDate: '1990-01-01', heightCm: 175 },
  values: { weightKg: 80, ...FOLDS, bnWrist: 5.6, bnFemur: 9.5 }, note: '', ...over,
})
const BENCH = { exId: '0025', name: 'barbell bench press', kg: 100, reps: 5 }
const TESTS = {
  custom: [{ value: -12.5, unit: ' s ', name: ' Plank ' }, { name: 'Plank', unit: '', value: 0, note: 'no unit' }],
  oneRm: [{ note: 'n', est: 116.7, formula: 'epley', ...BENCH }, { exId: '0001', name: 'x', kg: 20, reps: 20, bell: true }],
  vjump: { cm: 40 }, hjump: { cm: 180.50049 }, pushups: { knees: true, reps: 0 }, situps: { reps: 30, note: '' },
  wells: { note: 'a', zero: 23, cm: 30.5 },
}
const SEEN = { feet: { devs: {} }, knees: { note: 'x', devs: { varus: 'r', valgus: 'l' } }, head: { devs: { tilted: 'b', forward: true } } }
const full = (over = {}) => content({ tests: TESTS, posture: SEEN, nextDate: '2027-03-01', fatGoal: 15.0004, ...over })

describe('the copies of the server rules', () => {
  it('match api/assessments.js, key order included', () => {
    const ours = { ASSESSMENT_LIMITS, HEIGHT_RANGE, CIRCUMFERENCES, VALUE_RANGES, TEST_LIMITS, TEST_RANGES, FORMULA_IDS, POSTURE, POSTURE_CONFLICTS }
    for (const [name, value] of Object.entries(ours)) expect(JSON.stringify(value), name).toBe(JSON.stringify(server[name]))
  })

  it('knows the formulas of the 1RM estimate', () => {
    expect(FORMULA_IDS).toEqual([...Object.keys(FORMULAS), 'weighted'])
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
    'tests and posture': full(),
    'empty parts': content({ tests: {}, posture: {}, nextDate: null, fatGoal: null }),
    'broken parts': content({ tests: { wells: { cm: 500 }, oneRm: [null] }, posture: { head: 'x' }, nextDate: '2020-01-01', fatGoal: 90 }),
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

describe('the parts beside the values', () => {
  it('go out only when they came in', () => {
    expect(Object.keys(validContent(content()))).toEqual(['date', 'profile', 'values', 'note'])
    expect(Object.keys(validContent(full()))).toEqual(CONTENT_KEYS)
    expect(Object.keys(validContent(content({ fatGoal: null })))).toEqual(['date', 'profile', 'values', 'note', 'fatGoal'])
    expect(outOfRange(full())).toEqual([])
  })

  it('keeps a clean full record as it is, without touching what it was given', () => {
    const before = structuredClone(full())
    const given = full()
    const kept = validContent(given)
    expect(given).toEqual(before)
    expect(kept.tests.custom).toEqual([{ name: 'Plank', unit: 's', value: -12.5 }, { name: 'Plank', unit: '', value: 0, note: 'no unit' }])
    expect(kept.tests.pushups).toEqual({ reps: 0, knees: true })
  })

  it('comes out empty from a spoiled copy', () => {
    for (const spoiled of [{ tests: null, posture: 'x' }, { tests: { oneRm: {}, custom: 'x', wells: 5 }, posture: null }]) {
      const c = content(spoiled)
      expect(validContent(c)).toMatchObject({ tests: {}, posture: {} })
      expect(outOfRange(c)).toEqual([])
    }
  })

  const rows = (test, list) => ({ tests: { [test]: list } })
  const one = (test, row) => ({ tests: { [test]: row } })
  const custom = { name: 'Plank', unit: 's', value: 1 }
  // [what, the parts sent, what outOfRange points at]
  it.each([
    ['an empty result', one('situps', {}), []],
    ['a zero of the box chosen alone', one('wells', { zero: 26 }), []],
    ['knees ticked alone', one('pushups', { knees: true }), []],
    ['an empty 1RM row', rows('oneRm', [{}]), []],
    ['an empty own test', rows('custom', [{ name: '', unit: '', value: null, note: '' }]), []],
    ['an own test of spaces', rows('custom', [{ name: ' ', unit: '  ', note: ' \n ' }]), []],
    ['a note of spaces', one('situps', { note: '  ' }), []],
    ['a posture note of spaces without a state', { posture: { knees: { note: '  ' } } }, []],
    ['a note without a result', one('situps', { note: 'x' }), ['situps.reps']],
    ['a note and a zero without a reach', one('wells', { zero: 23, note: 'x' }), ['wells.cm']],
    ['a reach without the zero', one('wells', { cm: 20 }), ['wells.zero']],
    ['a reach out of range', one('wells', { cm: 101, zero: 26 }), ['wells.cm']],
    ['half a repetition', one('situps', { reps: 1.5 }), ['situps.reps']],
    ['too many push-ups', one('pushups', { reps: 301, knees: false }), ['pushups.reps']],
    ['a jump out of range', { tests: { hjump: { cm: 401 }, vjump: { cm: NaN } } }, ['hjump.cm', 'vjump.cm']],
    ['a load without repetitions', rows('oneRm', [{ ...BENCH, reps: null }]), ['oneRm.0.reps']],
    ['repetitions without a load', rows('oneRm', [{ ...BENCH, kg: '' }]), ['oneRm.0.kg']],
    ['an exercise alone', rows('oneRm', [{ exId: '0025', name: 'bench' }]), ['oneRm.0.kg', 'oneRm.0.reps']],
    ['a load below the range', rows('oneRm', [{ ...BENCH, kg: 0.4 }]), ['oneRm.0.kg']],
    ['a value without a name', rows('custom', [custom, { unit: 'm', value: 2 }]), ['custom.1.name']],
    ['a name without a value', rows('custom', [{ name: 'Plank', unit: 's' }]), ['custom.0.value']],
    ['a unit without name or value', rows('custom', [{ unit: 's' }]), ['custom.0.name', 'custom.0.value']],
    ['a name too long', rows('custom', [{ ...custom, name: 'x'.repeat(61) }]), ['custom.0.name']],
    ['a unit too long', rows('custom', [{ ...custom, unit: 'x'.repeat(13) }]), ['custom.0.unit']],
    ['a posture note without a state', { posture: { knees: { note: 'x' } } }, ['posture.knees']],
    ['a side missing', { posture: { knees: { devs: { valgus: true } } } }, ['posture.knees']],
    ['a side where there is none', { posture: { head: { devs: { forward: 'l' } } } }, ['posture.head']],
    ['an unknown deviation', { posture: { head: { devs: { nope: true } } } }, ['posture.head']],
    ['a pair that does not go together', { posture: { knees: { devs: { valgus: 'b', varus: 'l' } } } }, ['posture.knees']],
    ['a next date before the record', { nextDate: '2026-12-28' }, ['nextDate']],
    ['a next date that is no date', { nextDate: '2027-02-30' }, ['nextDate']],
    ['a fat goal too high', { fatGoal: 61 }, ['fatGoal']],
  ])('%s: is refused by the server, left out here and pointed at when half filled', (_, parts, marks) => {
    const c = content(parts)
    expect(server.contentOf(c, NOW).code).toBeDefined()
    expect(outOfRange(c)).toEqual(marks)
    expect(server.contentOf(validContent(c), NOW).code).toBeUndefined()
    if ('tests' in parts) expect(validContent(c).tests).toEqual('custom.1.name' === marks[0] ? { custom: [custom] } : {})
    if ('posture' in parts) expect(validContent(c).posture).toEqual({})
    if ('nextDate' in parts) expect(validContent(c)).toHaveProperty('nextDate', null)
    if ('fatGoal' in parts) expect(validContent(c)).toHaveProperty('fatGoal', null)
  })

  it('points at the row that repeats, by the index it came in', () => {
    const c = content({ tests: {
      oneRm: [{}, BENCH, { ...BENCH, kg: 90 }],
      custom: [custom, { ...custom, name: ' Plank ', unit: 's ' }, { ...custom, unit: 'm' }],
    } })
    expect(server.contentOf(c, NOW).code).toBe('bad-test')
    expect(outOfRange(c)).toEqual(['oneRm.2.exId', 'custom.1.name'])
    expect(validContent(c).tests.oneRm).toEqual([BENCH])
    expect(validContent(c).tests.custom).toEqual([custom, { ...custom, unit: 'm' }])
  })

  it('keeps ten rows and points at the rest', () => {
    const list = Array.from({ length: 11 }, (_, i) => ({ ...custom, name: 'T' + i }))
    expect(validContent(content(rows('custom', list))).tests.custom).toHaveLength(10)
    expect(outOfRange(content(rows('custom', list)))).toEqual(['custom.10.name'])
  })

  it.each([
    ['no estimate', {}],
    ['an unknown formula', { formula: 'x', est: 120 }],
    ['an estimate out of range', { formula: 'epley', est: 4000 }],
    ['a formula alone', { formula: 'epley' }],
  ])('keeps a 1RM row and never works out the estimate: %s', (_, extra) => {
    expect(validContent(content(rows('oneRm', [{ ...BENCH, ...extra }]))).tests.oneRm).toEqual([BENCH])
  })

  it('keeps the bell of a 1RM row only when it is true', () => {
    const of = bell => content(rows('oneRm', [{ ...BENCH, formula: 'epley', est: 120, bell }]))
    expect(Object.keys(validContent(of(true)).tests.oneRm[0])).toEqual(['exId', 'name', 'kg', 'reps', 'bell', 'formula', 'est'])
    expect(JSON.stringify(validContent(of(true)))).toBe(JSON.stringify(server.contentOf(of(true), NOW)))
    for (const bell of [false, 1, 'true']) {
      expect(server.contentOf(of(bell), NOW)).toEqual({ code: 'bad-test', field: 'oneRm.0.bell' })
      expect(validContent(of(bell)).tests.oneRm[0]).toEqual({ ...BENCH, formula: 'epley', est: 120 })
      expect(outOfRange(of(bell))).toEqual([])
    }
  })

  it('cuts the notes and the exercise name to what is kept', () => {
    const long = { ...BENCH, name: ' ' + 'x'.repeat(119) + '  y', note: 'n'.repeat(301) }
    const kept = validContent(content({ tests: { oneRm: [long] }, posture: { head: { devs: {}, note: 'p'.repeat(501) } } }))
    expect(kept.tests.oneRm[0].name).toBe('x'.repeat(119))
    expect(kept.tests.oneRm[0].note).toHaveLength(300)
    expect(kept.posture.head.note).toHaveLength(500)
    expect(server.contentOf(kept, NOW).code).toBeUndefined()
  })
})

describe('contentOfRecord, hasContent and withoutPhysical', () => {
  it('takes the content of a record, and only what the record has', () => {
    const rec = { id: 'a', _rev: 2, concludedAt: null, ...content() }
    expect(contentOfRecord(rec)).toEqual(content())
    expect(contentOfRecord({ ...rec, ...full() })).toEqual(full())
  })

  it('has content with a value, a test or a region, as the server', () => {
    for (const [rec, is] of [
      [{ values: {} }, false], [{ values: {}, tests: {}, posture: {}, nextDate: '2027-01-01', fatGoal: 10 }, false],
      [{ values: { weightKg: 80 } }, true], [{ values: {}, tests: { situps: { reps: 1 } } }, true], [{ values: {}, posture: { head: { devs: {} } } }, true],
    ]) expect([hasContent(rec), server.hasContent(rec)], JSON.stringify(rec)).toEqual([is, is])
  })

  it('drops tests and posture and nothing else', () => {
    expect(Object.keys(withoutPhysical(full()))).toEqual(['date', 'profile', 'values', 'note', 'nextDate', 'fatGoal'])
  })
})

describe('posture', () => {
  const knees = posture => posture.knees?.devs

  it('marks and unmarks, and leaves no empty region behind', () => {
    const marked = setDeviation({}, 'knees', 'valgus', 'l')
    expect(marked).toEqual({ knees: { devs: { valgus: 'l' } } })
    expect(setDeviation(marked, 'knees', 'valgus', null)).toEqual({})
    expect(setDeviation({ knees: { devs: { valgus: 'l' }, note: 'x' } }, 'knees', 'valgus', null)).toEqual({ knees: { note: 'x' } })
    expect(marked).toEqual({ knees: { devs: { valgus: 'l' } } })
  })

  it('leaves "no deviation" alone when what is cleared was not marked', () => {
    expect(setDeviation({ knees: { devs: {} } }, 'knees', 'valgus', null)).toEqual({ knees: { devs: {} } })
  })

  it('takes the sides in common from the other of a pair', () => {
    const both = setDeviation({}, 'knees', 'varus', 'b')
    expect(knees(setDeviation(both, 'knees', 'valgus', 'l'))).toEqual({ varus: 'r', valgus: 'l' })
    expect(knees(setDeviation(both, 'knees', 'valgus', 'b'))).toEqual({ valgus: 'b' })
    const left = setDeviation({}, 'knees', 'varus', 'l')
    expect(knees(setDeviation(left, 'knees', 'valgus', 'r'))).toEqual({ varus: 'l', valgus: 'r' })
    expect(knees(setDeviation(left, 'knees', 'valgus', 'l'))).toEqual({ valgus: 'l' })
    expect(setDeviation(setDeviation({}, 'hip', 'anteversion', true), 'hip', 'retroversion', true).hip.devs).toEqual({ retroversion: true })
  })

  it('sets and unsets "no deviation", keeping the note', () => {
    const had = { knees: { devs: { valgus: 'l' }, note: 'x' } }
    expect(setNoDeviation(had, 'knees', true)).toEqual({ knees: { devs: {}, note: 'x' } })
    expect(setNoDeviation({ knees: { devs: {}, note: 'x' } }, 'knees', false)).toEqual({ knees: { note: 'x' } })
    expect(setNoDeviation({ knees: { devs: {} } }, 'knees', false)).toEqual({})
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

  it('adds the rows of the other parts after each record, a negative number as a number', () => {
    const out = assessmentsCsv([{ date: '2026-12-29', profile: {}, values: { weightKg: 60 }, note: '' }], headers, () => [['=cmd', -5, 's']])
    expect(out.split('\r\n')).toEqual(['Date,Field,Value,Unit', '2026-12-29,Weight,60,kg', "2026-12-29,'=cmd,-5,s", ''])
  })

  it('escapes a formula as the workout export does, and leaves empty fields out', () => {
    expect(csv).toContain(csvField('=1+1'))
    expect(assessmentsCsv([{ date: '2026-12-29', profile: {}, values: {}, note: '' }], headers)).toBe('Date,Field,Value,Unit\r\n')
  })
})
