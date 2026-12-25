import { describe, it, expect } from 'vitest'
import { ENGAGEMENT, LEVELS, calendarOf, isPlanned, engagementOf, weekOf } from './engagement.js'
import { addDays } from './program.js'

const TODAY = '2026-12-25' // a Friday
const ago = n => addDays(TODAY, -n)
const ALL = [0, 1, 2, 3, 4, 5, 6]
const WORKDAYS = [1, 2, 3, 4, 5]
const phase = (days, weeks = 0) => ({ weeks, days })
const plan = (days, day = ago(100), start = null, phases = [phase(days)]) => ({ day, start, phases })
const run = ({ trained = [], versions = [], linkedDay = ago(100) } = {}) =>
  engagementOf({ today: TODAY, linkedDay, trained, versions })
// `n` trained days in each of the four 7-day blocks before today.
const perBlock = n => [0, 1, 2, 3].flatMap(b => Array.from({ length: n }, (_, i) => ago(b * 7 + 1 + i)))

it('keeps the limits and the levels in one place', () => {
  expect(ENGAGEMENT).toEqual({ windowDays: 28, blockDays: 7, lapsedDays: 30, riskDays: 14, returnedDays: 14, newLinkDays: 14, newPlanDays: 7, engaged: 0.8, atRisk: 0.4 })
  expect(LEVELS).toEqual(['lapsed', 'risk', 'returned', 'wavering', 'engaged', 'new', 'noplan'])
})

describe('calendarOf', () => {
  const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime()

  it('turns `at` into the local day and sorts, the later publication of a day last', () => {
    const input = [
      { at: at(10, 18), start: '2026-12-14', phases: [phase([2], 4)] },
      { at: at(10, 9), start: null, phases: [phase([1])] },
      { at: at(1, 23, 30), start: null, phases: [phase([3])] }
    ]
    const out = calendarOf(input)
    expect(out.map(v => v.day)).toEqual(['2026-12-01', '2026-12-10', '2026-12-10'])
    expect(out[2]).toEqual({ day: '2026-12-10', start: '2026-12-14', phases: [phase([2], 4)] })
    expect(input[0].at).toBe(at(10, 18)) // the input is not reordered
  })

  it('is empty with no version', () => {
    expect(calendarOf([])).toEqual([])
    expect(calendarOf(undefined)).toEqual([])
  })
})

describe('isPlanned', () => {
  // 2026-12-21 is a Monday
  it('needs a version published by that day', () => {
    const versions = [plan(ALL, '2026-12-21')]
    expect(isPlanned(versions, '2026-12-20')).toBe(false)
    expect(isPlanned(versions, '2026-12-21')).toBe(true)
    expect(isPlanned([], '2026-12-21')).toBe(false)
  })

  it('takes the latest version in force, the last one of the same day', () => {
    const versions = [plan([1], '2026-12-01'), plan([2], '2026-12-21'), plan([3], '2026-12-21')]
    expect(isPlanned(versions, '2026-12-14')).toBe(true)
    expect(isPlanned(versions, '2026-12-21')).toBe(false) // Monday, the version in force trains Wednesdays
    expect(isPlanned(versions, '2026-12-22')).toBe(false)
    expect(isPlanned(versions, '2026-12-23')).toBe(true)
  })

  it('plans nothing before the start date or after the end', () => {
    const versions = [plan(null, '2026-11-01', '2026-12-07', [phase(ALL, 1), phase(ALL, 1)])]
    expect(isPlanned(versions, '2026-12-06')).toBe(false)
    expect(isPlanned(versions, '2026-12-07')).toBe(true)
    expect(isPlanned(versions, '2026-12-20')).toBe(true)
    expect(isPlanned(versions, '2026-12-21')).toBe(false)
  })

  it('stays in the first phase forever with no start date', () => {
    const versions = [plan(null, '2026-01-01', null, [phase([1], 4), phase([2], 4)])]
    expect(isPlanned(versions, '2027-06-07')).toBe(true) // a Monday
    expect(isPlanned(versions, '2027-06-08')).toBe(false)
  })
})

describe('engagementOf: days stopped', () => {
  it.each([[13, 'noplan'], [14, 'risk'], [29, 'risk'], [30, 'lapsed']])('%i days without training is %s', (n, level) => {
    expect(run({ trained: [ago(n)] })).toMatchObject({ level, sinceLast: n })
  })

  it('counts from the link when the last workout is older, so nobody joins as lapsed', () => {
    expect(run({ trained: [ago(200)], linkedDay: TODAY })).toMatchObject({ level: 'new', sinceLast: 200 })
  })

  it('counts from the link when there is no workout at all', () => {
    expect(run({ linkedDay: ago(30) })).toMatchObject({ level: 'lapsed', sinceLast: null, perWeek: 0 })
    expect(run({ linkedDay: ago(14) }).level).toBe('risk')
  })

  it('never gives a negative count for a student a day ahead', () => {
    expect(run({ trained: [addDays(TODAY, 1)] }).sinceLast).toBe(0)
  })
})

describe('engagementOf: returned', () => {
  it('is back after 14 days stopped, not after 13', () => {
    expect(run({ trained: [ago(19), ago(5)] }).level).toBe('returned')
    expect(run({ trained: [ago(18), ago(5)] }).level).toBe('noplan')
  })

  it('looks at every pair, not only the last one', () => {
    expect(run({ trained: [ago(2), ago(27), ago(13)] }).level).toBe('returned')
  })

  it('ends 14 days after the comeback', () => {
    expect(run({ trained: [ago(27), ago(13)] }).level).toBe('returned')
    expect(run({ trained: [ago(28), ago(14), ago(3)] }).level).toBe('noplan')
  })

  it('does not count a first workout ever', () => {
    expect(run({ trained: [ago(2)] }).level).toBe('noplan')
  })

  it('needs the comeback after the link, the stop may have begun before it', () => {
    expect(run({ trained: [ago(40), ago(10)], linkedDay: ago(4) }).level).toBe('new')
    expect(run({ trained: [ago(40), ago(2)], linkedDay: ago(10) }).level).toBe('returned')
  })
})

describe('engagementOf: new and no plan', () => {
  it('is new while the link is younger than 14 days', () => {
    expect(run({ linkedDay: ago(13) }).level).toBe('new')
    expect(run({ trained: [ago(1)], linkedDay: ago(14) }).level).toBe('noplan')
  })

  it('is new while the first planned day is less than 7 days ago', () => {
    expect(run({ trained: [ago(1)], versions: [plan(ALL, ago(6))] }).level).toBe('new')
    expect(run({ trained: [ago(1)], versions: [plan(ALL, ago(7))] })).toMatchObject({ level: 'risk', adherence: 1 / 7 })
  })

  it('is new with a plan published today', () => {
    expect(run({ trained: [ago(1)], versions: [plan(ALL, TODAY)] })).toMatchObject({ level: 'new', adherence: null })
  })

  it('is new with a program that starts months ahead', () => {
    const versions = [plan(null, ago(50), addDays(TODAY, 60), [phase(ALL, 4)])]
    expect(run({ trained: [ago(1)], versions }).level).toBe('new')
  })

  it('looks past a first phase with no training day', () => {
    const phases = [phase([], 4), phase(ALL, 4)]
    expect(run({ trained: [ago(1)], versions: [plan(null, ago(50), ago(3), phases)] }).level).toBe('new')
    expect(run({ trained: [ago(1)], versions: [plan(null, ago(70), ago(60), phases)] }).level).toBe('risk')
  })

  it('does not make an established student new by publishing again', () => {
    const versions = [plan(ALL, ago(60)), plan(ALL, TODAY)]
    expect(run({ trained: perBlock(7), versions }).level).toBe('engaged')
  })

  it('has no plan when nothing is planned in the window', () => {
    expect(run({ trained: [ago(1)] })).toMatchObject({ level: 'noplan', adherence: null })
    expect(run({ trained: [ago(1)], versions: [plan([])] })).toMatchObject({ level: 'noplan', adherence: null })
    // a program that ended before the window
    expect(run({ trained: [ago(1)], versions: [plan(null, ago(90), ago(90), [phase(ALL, 2)])] }).level).toBe('noplan')
  })
})

describe('engagementOf: adherence', () => {
  it.each([[4, 0.8, 'engaged'], [2, 0.4, 'wavering']])('%i of 5 a week is %f, %s', (n, adherence, level) => {
    expect(run({ trained: perBlock(n), versions: [plan(WORKDAYS)] })).toMatchObject({ adherence, level })
  })

  it('is wavering just under 80% and at risk just under 40%', () => {
    const versions = [plan(WORKDAYS)]
    expect(run({ trained: perBlock(4).slice(1), versions })).toMatchObject({ adherence: 0.75, level: 'wavering' })
    expect(run({ trained: perBlock(2).slice(1), versions })).toMatchObject({ adherence: 0.35, level: 'risk' })
  })

  it('counts a day swapped inside a week', () => {
    // planned on Mondays, trained on Tuesdays
    expect(run({ trained: [ago(3), ago(10), ago(17), ago(24)], versions: [plan([1])] })).toMatchObject({ adherence: 1, level: 'engaged' })
  })

  it('does not let extra days of one week make up for another', () => {
    expect(run({ trained: [ago(1), ago(2), ago(3), ago(4)], versions: [plan([1])] })).toMatchObject({ adherence: 0.25, level: 'risk' })
  })

  it('counts a day once and leaves today out', () => {
    expect(run({ trained: [TODAY, ago(1), ago(1), ago(1)], versions: [plan(ALL)] }).adherence).toBe(1 / 28)
  })

  it('follows a new version in the middle of the window', () => {
    const versions = [plan(WORKDAYS), plan([1], ago(14))] // 5 + 5 + 1 + 1
    expect(run({ trained: perBlock(1), versions }).adherence).toBe(4 / 12)
  })

  it('plans nothing before the link', () => {
    expect(run({ trained: perBlock(7).slice(0, 14), versions: [plan(ALL)], linkedDay: ago(14) }).adherence).toBe(1)
  })

  it('does not let workouts before the link make up for days after it', () => {
    const trained = [...Array.from({ length: 17 }, (_, i) => ago(i + 1)), ago(25), ago(26), ago(27)]
    expect(run({ trained, versions: [plan(ALL)], linkedDay: ago(24) })).toMatchObject({ adherence: 17 / 24, level: 'wavering' })
  })
})

describe('engagementOf: per week', () => {
  it('averages the last 28 days over four weeks', () => {
    expect(run({ trained: perBlock(3) }).perWeek).toBe(3)
    expect(run({ trained: [ago(27), ago(28)] }).perWeek).toBe(0.3)
  })

  it('divides by the weeks since the link, one at least, and leaves out days before it', () => {
    expect(run({ trained: [TODAY], linkedDay: TODAY }).perWeek).toBe(1)
    expect(run({ trained: [ago(1), ago(3), ago(12)], linkedDay: ago(10) }).perWeek).toBe(1.4)
  })
})

describe('weekOf', () => {
  const week = over => weekOf({ today: TODAY, weekStart: 1, linkedDay: ago(100), trained: ['2026-12-21', '2026-12-22'], versions: [plan([1, 3, 5])], ...over })

  it('marks each day of the week from Monday', () => {
    expect(week()).toEqual([
      { iso: '2026-12-21', state: 'trained' },
      { iso: '2026-12-22', state: 'trained' }, // not planned, still trained
      { iso: '2026-12-23', state: 'missed' },
      { iso: '2026-12-24', state: 'rest' },
      { iso: '2026-12-25', state: 'planned' }, // today is not missed yet
      { iso: '2026-12-26', state: 'rest' },
      { iso: '2026-12-27', state: 'rest' }
    ])
  })

  it('starts on Sunday when the student does, and on Monday when unsaid', () => {
    expect(week({ weekStart: 0 }).map(d => d.iso)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'])
    expect(week({ weekStart: undefined })[0].iso).toBe('2026-12-21')
  })

  it('plans nothing before the link and shows later days as planned', () => {
    const out = week({ linkedDay: '2026-12-24', trained: [TODAY], versions: [plan(ALL)] })
    expect(out.map(d => d.state)).toEqual(['rest', 'rest', 'rest', 'missed', 'trained', 'planned', 'planned'])
  })
})
