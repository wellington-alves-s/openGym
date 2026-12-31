import { afterAll, describe, expect, it } from 'vitest'
import { POSTURE, TEST_RANGES } from './assessments.js'
import {
  WELLS_SOURCE, WELLS_TABLE, customSuggestions, deviationName, estimateOf, exerciseLabel, loadsOf, oneRmEligible,
  partRows, partSections, regionName, sideName, testName, testSeries, wellsLabel, wellsRating,
} from './assessment-tests.js'
import { CATALOGUE, isAssisted, isBodyweightEq, isCardio, isHold, isLoadedEq, registerCustom } from './exercises.js'
import { exerciseNameText } from './format.js'
import { estimate1RM } from './onerm.js'

const find = test => CATALOGUE.find(test)
const barbell = find(e => e.eq === 'barbell' && !isHold(e) && !isCardio(e))
const dumbbell = find(e => e.eq === 'dumbbell' && !isHold(e) && !isCardio(e))
const own = { id: 'own-db', n: 'My press', eq: 'dumbbell', bp: 'chest', custom: true }
registerCustom([own])
afterAll(() => registerCustom([]))

const day = d => `day ${d}`
const rec = (date, tests, over = {}) => ({ id: date, date, profile: { sex: 'm', birthDate: '1996-01-01' }, values: {}, note: '', tests, concludedAt: 1, ...over })

describe('the sit and reach table', () => {
  const rows = [...WELLS_TABLE.m.map(r => ['m', ...r]), ...WELLS_TABLE.f.map(r => ['f', ...r])]

  it('has the numbers of the source', () => {
    expect(rows).toEqual([
      ['m', 20, 25, 30, 34, 40], ['m', 30, 23, 28, 33, 38], ['m', 40, 18, 24, 29, 35], ['m', 50, 16, 24, 28, 35], ['m', 60, 15, 20, 25, 33],
      ['f', 20, 28, 33, 37, 41], ['f', 30, 27, 32, 36, 41], ['f', 40, 25, 30, 34, 38], ['f', 50, 25, 30, 33, 39], ['f', 60, 23, 27, 31, 35],
    ])
    expect(WELLS_SOURCE).toBe("CSEP-Health & Fitness Program's Health-Related Appraisal and Counseling, 3rd ed., 2003, table 4-15")
  })

  it.each(rows)('%s from %i: each limit starts its level, with both zeros', (sex, from, ...limits) => {
    for (const [zero, shift] of [[26, 0], [23, 3]]) for (const age of [from, from + 9]) limits.forEach((limit, i) => {
      expect(wellsRating(limit - shift, zero, sex, age)).toEqual({ level: i + 1 })
      expect(wellsRating(limit - shift - 0.001, zero, sex, age)).toEqual({ level: i })
    })
  })

  it('says why there is no level', () => {
    expect(wellsRating(30, 26, undefined, 30)).toEqual({ reason: 'sex' })
    for (const age of [null, 19, 70]) expect(wellsRating(30, 26, 'm', age), String(age)).toEqual({ reason: 'age' })
  })

  it('names the five levels', () => {
    expect([0, 1, 2, 3, 4].map(wellsLabel)).toEqual(['Needs improvement', 'Fair', 'Good', 'Very good', 'Excellent'])
  })
})

describe('the 1RM estimate', () => {
  it('is the load itself for one repetition, not rounded', () => {
    expect(estimateOf(100.125, 1, 'epley')).toEqual({ formula: 'epley', est: 100.125 })
  })

  it('is what the formula says, or nothing past its cap', () => {
    expect(estimateOf(100, 10, 'brzycki')).toEqual({ formula: 'brzycki', est: estimate1RM(100, 10, 'brzycki') })
    expect(estimateOf(100, 14, 'weighted').formula).toBe('weighted')
    expect(estimateOf(100, 20, 'epley')).toEqual({})
  })

  it('is nothing with half a set', () => {
    for (const [kg, reps] of [[null, 1], ['', 5], [NaN, 1], [0, 1], [100, null], [100, 0]]) expect(estimateOf(kg, reps, 'epley')).toEqual({})
  })

  it('gives the loads from 50 to 90 percent', () => {
    expect(loadsOf(100)).toEqual([[50, 50], [60, 60], [70, 70], [80, 80], [90, 90]])
  })
})

describe('oneRmEligible', () => {
  it('takes the catalogue exercises that carry their own load', () => {
    expect(oneRmEligible(barbell)).toBe(true)
    expect(oneRmEligible(find(e => isBodyweightEq(e) && !isHold(e) && !isCardio(e)))).toBe(false)
    expect(oneRmEligible(find(e => !isLoadedEq(e) && !isBodyweightEq(e) && !isHold(e) && !isCardio(e)))).toBe(false)
  })

  it('takes no cardio, hold or assisted exercise, loaded or not', () => {
    for (const test of [isCardio, isHold, isAssisted]) expect(oneRmEligible(find(e => test(e))), test.name).toBe(false)
    expect(oneRmEligible({ ...own, bp: 'cardio' })).toBe(false)
    expect(oneRmEligible({ ...own, assisted: true })).toBe(false)
    expect(oneRmEligible(undefined)).toBe(false)
  })

  it("takes the trainer's own unless it is body weight or a band", () => {
    for (const eq of ['dumbbell', 'custom', '']) expect(oneRmEligible({ ...own, eq }), eq).toBe(true)
    for (const eq of ['body weight', 'band', 'resistance band']) expect(oneRmEligible({ ...own, eq }), eq).toBe(false)
  })
})

describe('labels', () => {
  it('names a catalogue exercise in the reader’s language and another by the kept name', () => {
    expect(exerciseLabel({ exId: barbell.id, name: 'old' })).toBe(exerciseNameText(barbell))
    expect(exerciseLabel({ exId: 'own-db', name: 'Kept name' })).toBe('Kept name')
    for (const exId of ['gone', 'constructor']) expect(exerciseLabel({ exId, name: 'Kept name' })).toBe('Kept name')
  })

  it('has a name for every test, region, deviation and side', () => {
    for (const test of ['wells', 'situps', 'pushups', 'hjump', 'vjump', 'oneRm', 'custom']) expect(testName(test), test).not.toBe(test)
    const devs = []
    for (const [region, known] of Object.entries(POSTURE)) {
      expect(regionName(region), region).not.toBe(region)
      for (const dev of Object.keys(known)) devs.push(deviationName(dev))
    }
    expect(devs.every(Boolean)).toBe(true)
    expect(new Set(devs).size).toBe(devs.length)
    expect(['l', 'r', 'b'].map(sideName)).toEqual(['Left', 'Right', 'Both'])
    // Left or right means nothing for these two without saying of what.
    expect([deviationName('lateral'), deviationName('lateralTilt')]).toEqual(['Lateral deviation of the spine (convex side)', 'Lateral pelvic tilt (higher side)'])
  })

  it('suggests each own test of the other records once', () => {
    const custom = (...rows) => ({ custom: rows.map(([name, unit]) => ({ name, unit, value: 1 })) })
    const records = [rec('2026-02-01', custom(['Plank', 's'], ['Grip', 'kg'])), rec('2026-01-01', custom(['Plank', 's'], ['Plank', 'min'])), rec('2026-01-02')]
    expect(customSuggestions(records)).toEqual([{ name: 'Plank', unit: 's' }, { name: 'Grip', unit: 'kg' }, { name: 'Plank', unit: 'min' }])
  })

  it('suggests nothing from a spoiled record', () => {
    const spoiled = [{}, 'x', 5, [null]].map(custom => rec('2026-01-01', { custom }))
    expect(customSuggestions([...spoiled, rec('2026-01-02', null)])).toEqual([])
  })
})

describe('testSeries', () => {
  const bench = (est, name = 'x') => ({ exId: barbell.id, name, kg: 100, reps: 5, ...(est ? { formula: 'epley', est } : {}) })
  const sheets = Object.fromEntries([
    rec('2026-03-01', { wells: { cm: 20, zero: 26 }, pushups: { reps: 10, knees: true }, oneRm: [bench(120)], custom: [{ name: 'Plank', unit: 's', value: 60 }] }),
    rec('2026-01-01', {
      wells: { cm: 20.1, zero: 23 }, situps: { reps: 30 }, pushups: { reps: 8, knees: false }, hjump: { cm: 180 }, vjump: { cm: 40 },
      oneRm: [bench(100), { exId: 'own-db', name: 'My press', kg: 20, reps: 30 }],
    }),
    rec('2026-02-01', undefined),
  ].map(r => [r.date, r]))

  it('is one line per test, by date, the reach on the 26 cm zero', () => {
    const series = testSeries({ unit: 'kg', sheets })
    expect(series.map(s => [s.id, s.label, s.unit, s.points.map(p => p.y)])).toEqual([
      ['wells', 'Sit and reach (zero at 26 cm)', 'cm', [23.1, 20]],
      ['situps', 'Sit-ups in 1 minute', 'reps', [30]],
      ['pushups', 'Push-ups', 'reps', [8]],
      ['pushupsKnees', 'Push-ups on the knees', 'reps', [10]],
      ['hjump', 'Horizontal jump', 'cm', [180]],
      ['vjump', 'Vertical jump', 'cm', [40]],
      [`oneRm:${barbell.id}`, `Estimated 1RM: ${exerciseNameText(barbell)}`, 'kg', [100, 120]],
      ['custom:["Plank","s"]', 'Plank (s)', 's', [60]],
    ])
    expect(series[0].points[0]).toEqual({ t: new Date('2026-01-01T12:00:00').getTime(), d: '2026-01-01', y: 23.1 })
  })

  it('shows the 1RM in the unit of the profile', () => {
    expect(testSeries({ unit: 'lb', sheets }).find(s => s.id.startsWith('oneRm')).unit).toBe('lb')
    expect(testSeries({ unit: 'lb', sheets }).find(s => s.id.startsWith('oneRm')).points[0].y).toBe(220.46)
  })

  it('keeps two own tests apart whatever is in the name and the unit', () => {
    const custom = [{ name: 'a|b', unit: 'c', value: 1 }, { name: 'a', unit: 'b|c', value: 2 }]
    const series = testSeries({ unit: 'kg', sheets: { a: rec('2026-01-01', { custom }) } })
    expect(series.map(s => [s.label, s.unit, s.points.map(p => p.y)])).toEqual([['a|b (c)', 'c', [1]], ['a (b|c)', 'b|c', [2]]])
    expect(new Set(series.map(s => s.id)).size).toBe(2)
  })

  it('tells two own tests of one name apart by the unit, and adds nothing to one without', () => {
    const custom = [{ name: 'Plank', unit: 's', value: 60 }, { name: 'Plank', unit: 'min', value: 1 }, { name: 'Plank', unit: '', value: 2 }]
    expect(testSeries({ unit: 'kg', sheets: { a: rec('2026-01-01', { custom }) } }).map(s => s.label)).toEqual(['Plank (s)', 'Plank (min)', 'Plank'])
  })

  it('is empty without sheets', () => {
    expect(testSeries({ unit: 'kg' })).toEqual([])
  })
})

describe('partSections and partRows', () => {
  const content = rec('2026-12-29', {
    wells: { cm: 27, zero: 23, note: 'tight' },
    situps: { reps: 30 }, pushups: { reps: 12, knees: true }, hjump: { cm: 180.5 }, vjump: { cm: 40 },
    oneRm: [
      { exId: barbell.id, name: 'x', kg: 100, reps: 5, formula: 'weighted', est: 116 },
      { exId: dumbbell.id, name: 'y', kg: 30, reps: TEST_RANGES.reps[1], note: '=1+1' },
    ],
    custom: [{ name: 'Plank', unit: '', value: -5, note: 'n' }],
  }, { posture: { head: { devs: {} }, knees: { devs: { valgus: 'l', flexed: 'b' }, note: 'watch' } }, nextDate: '2027-03-01', fatGoal: 15 })

  it('writes the tests, the posture and what comes next', () => {
    expect(partSections(content, 'kg', day)).toEqual([
      { title: 'Tests', rows: [
        ['Sit and reach', '27 cm, zero at 23 cm', 'tight'],
        ['Classification', 'Good', `Source: ${WELLS_SOURCE}`],
        ['Sit-ups in 1 minute', '30 reps'],
        ['Push-ups on the knees', '12 reps'],
        ['Horizontal jump', '180.5 cm'],
        ['Vertical jump', '40 cm'],
        [`1RM: ${exerciseNameText(barbell)}`, '100 kg × 5 reps'],
        ['Estimated 1RM (Blend of all)', '116 kg'],
        ['Training loads', '50%:\u00a058\u00a0kg\u00a0· 60%:\u00a069.6\u00a0kg\u00a0· 70%:\u00a081.2\u00a0kg\u00a0· 80%:\u00a092.8\u00a0kg\u00a0· 90%:\u00a0104.4\u00a0kg'],
        [`1RM: ${exerciseNameText(dumbbell)}`, '30 kg per dumbbell or kettlebell × 30 reps', '=1+1'],
        ['Plank', '-5', 'n'],
      ] },
      { title: 'Posture', hint: 'Observation, not a diagnosis.', rows: [['Head and neck', 'No deviation'], ['Knees', 'Valgus: Left, Flexed knee: Both', 'watch']] },
      { title: 'Follow-up', rows: [['Next assessment', 'day 2027-03-01'], ['Body fat goal', '15%']] },
    ])
  })

  it('shows loads in lb to a lb profile and an own exercise by its kept name', () => {
    const c = rec('2026-12-29', { oneRm: [{ exId: 'trainer-only', name: 'Sled thing', kg: 100, reps: 2 }] })
    expect(partSections(c, 'lb', day)[0].rows).toEqual([['1RM: Sled thing', '220.46 lb × 2 reps']])
    const single = rec('2026-12-29', { situps: { reps: 1 }, oneRm: [{ exId: 'trainer-only', name: 'Sled thing', kg: 100, reps: 1 }] })
    expect(partSections(single, 'kg', day)[0].rows.map(r => r[1])).toEqual(['1 rep', '100 kg × 1 rep'])
  })

  it('says per dumbbell or kettlebell for a row marked so, of an exercise the reader does not have', () => {
    const c = rec('2026-12-29', { oneRm: [{ exId: 'trainer-only', name: 'Curl', kg: 20, reps: 5, bell: true, formula: 'epley', est: 23.3 }] })
    expect(partSections(c, 'kg', day)[0].rows).toEqual([
      ['1RM: Curl', '20 kg per dumbbell or kettlebell × 5 reps'],
      ['Estimated 1RM (Epley)', '23.3 kg per dumbbell or kettlebell'],
      ['Training loads per dumbbell or kettlebell', '50%:\u00a011.65\u00a0kg\u00a0· 60%:\u00a013.98\u00a0kg\u00a0· 70%:\u00a016.31\u00a0kg\u00a0· 80%:\u00a018.64\u00a0kg\u00a0· 90%:\u00a020.97\u00a0kg'],
    ])
    expect(partRows(c)).toEqual([
      ['1RM: Curl: load', 20, 'kg per dumbbell or kettlebell'], ['1RM: Curl: repetitions', 5, 'reps'], ['1RM: Curl: estimated 1RM (Epley)', 23.3, 'kg per dumbbell or kettlebell'],
    ])
    expect(testSeries({ unit: 'kg', sheets: { a: c } }).map(s => s.label)).toEqual(['Estimated 1RM: Curl per dumbbell or kettlebell'])
  })

  it('shows a test value as it is kept, to three decimals', () => {
    const c = rec('2026-12-29', {
      wells: { cm: 22.996, zero: 26 }, hjump: { cm: 180.125 }, oneRm: [{ exId: 'trainer-only', name: 'Sled', kg: 100.125, reps: 1 }],
      custom: [{ name: 'Gap', unit: 'm', value: 0.004 }],
    })
    expect(partSections(c, 'kg', day)[0].rows.map(r => r[1])).toEqual(['22.996 cm, zero at 26 cm', 'Needs improvement', '180.125 cm', '100.125 kg × 1 rep', '0.004 m'])
  })

  it('says why a reach is not classified', () => {
    const of = profile => partSections(rec('2026-12-29', { wells: { cm: 30, zero: 26 } }, { profile }), 'kg', day)[0].rows[1]
    expect(of({})).toEqual(['Classification', 'Not classified: the sex is missing'])
    expect(of({ sex: 'f' })).toEqual(['Classification', 'Not classified: needs a birth date and an age from 20 to 69'])
  })

  it('has one CSV row per field, in kg and cm, with the analyses', () => {
    const bar = exerciseNameText(barbell), dumb = exerciseNameText(dumbbell)
    expect(partRows(content)).toEqual([
      ['Sit and reach', 27, 'cm'], ['Sit and reach: zero of the box', 23, 'cm'], ['Sit and reach: classification', 'Good', ''], ['Sit and reach: analysis', 'tight', ''],
      ['Sit-ups in 1 minute', 30, 'reps'], ['Push-ups on the knees', 12, 'reps'], ['Horizontal jump', 180.5, 'cm'], ['Vertical jump', 40, 'cm'],
      [`1RM: ${bar}: load`, 100, 'kg'], [`1RM: ${bar}: repetitions`, 5, 'reps'], [`1RM: ${bar}: estimated 1RM (Blend of all)`, 116, 'kg'],
      [`1RM: ${dumb}: load`, 30, 'kg per dumbbell or kettlebell'], [`1RM: ${dumb}: repetitions`, 30, 'reps'], [`1RM: ${dumb}: analysis`, '=1+1', ''],
      ['Plank', -5, ''], ['Plank: analysis', 'n', ''],
      ['Head and neck', 'No deviation', ''], ['Knees', 'Valgus: Left, Flexed knee: Both', ''], ['Knees: note', 'watch', ''],
      ['Next assessment', '2027-03-01', ''], ['Body fat goal', 15, '%'],
    ])
  })

  it('has nothing for a record without them', () => {
    for (const c of [{ date: '2026-12-29', profile: {}, values: { weightKg: 80 }, note: '' }, rec('2026-12-29', {}, { posture: {}, nextDate: null, fatGoal: null })]) {
      expect(partSections(c, 'kg', day)).toEqual([])
      expect(partRows(c)).toEqual([])
    }
  })
})
