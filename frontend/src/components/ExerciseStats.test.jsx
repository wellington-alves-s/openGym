// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { fmtDateRange } from '../lib/format.js'
import ExerciseStats from './ExerciseStats.jsx'

const mocks = vi.hoisted(() => ({ charts: [] }))
vi.mock('./LineChart.jsx', () => ({ default: props => { mocks.charts.push(props); return null } }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const BENCH = '0025', BIKE = '2138', ASSISTED = '0017', PLANK = '0133', PUSH_UP = '0662'
const DAY = 86400000
// A day as the tab writes it: with its year once that is not the current one.
const day = iso => fmtDateRange(iso, iso, true)
const TOO_SHORT = 'Fewer than two workouts in this period. Pick a longer one.'
const isoAgo = ago => new Date(Date.now() - ago * DAY).toISOString().slice(0, 10)
const work = (w, r, extra = {}) => ({ w, r, done: true, ...extra })
// One workout `ago` days back holding the given entries.
const workout = (ago, entries, extra = {}) => {
  const start = Date.now() - ago * DAY
  return { id: 'w' + ago, d: isoAgo(ago), start, end: start + 3600000, name: 'Push', entries, ...extra }
}
const entry = (id, sets, target = {}) => ({ id, target: { id, mode: 'reps', ...target }, sets })
// Two bench sets at weight w, logged at body weight bw (when given).
const bench = (ago, w, bw) => workout(ago, [entry(BENCH, [work(w, 5), work(w, 4)])], bw ? { bw } : {})
const ride = (ago, speeds) => workout(ago, [{ id: BIKE, target: { id: BIKE, sets: speeds.length, min: 20, speed: 8 }, sets: speeds.map(speed => ({ min: 20, speed, done: true })) }])
const longBench = () => [bench(400, 100), bench(200, 90), bench(60, 70), bench(10, 75), bench(3, 80)]

let original, root, host
beforeEach(() => { original = useStore.getState().S; mocks.charts = [] })
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useStore.setState({ S: original })
})

function mount(exId, workouts, settings = {}) {
  useStore.setState({ S: { ...original, unit: 'kg', effort: 'none', bodyweight: [], workouts, ...settings } })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root.render(<ExerciseStats exId={exId} />))
}
const texts = list => [...list].map(b => b.textContent)
const chips = () => [...host.querySelectorAll('.chips button.chip')]
const pressed = () => texts(chips().filter(c => c.getAttribute('aria-pressed') === 'true'))
const click = el => act(() => el.click())
const pick = label => click(chips().find(b => b.textContent === label))
const press = label => click([...host.querySelectorAll('.seg button')].find(b => b.textContent === label))
const lastChart = () => mocks.charts.at(-1)
const lastPoints = () => lastChart().points
const ys = () => lastPoints().map(p => p.y)
const record = title => [...host.querySelectorAll('[data-record]')].find(r => r.textContent.includes(title))

describe('ExerciseStats', () => {
  it('shows only the chips with data, in order, and opens on the first', () => {
    mount(BENCH, [bench(10, 75), bench(3, 80)])
    expect(texts(chips())).toEqual(['Total volume', 'Est. 1RM', 'Load', 'Reps', 'Per set'])
    expect(pressed()).toEqual(['Total volume'])
    expect(ys()).toEqual([675, 720])
    expect(host.textContent).toContain('Weight times reps lifted, per workout')
    pick('Reps')
    expect(pressed()).toEqual(['Reps'])
    expect(ys()).toEqual([9, 9])
    expect(host.textContent).toContain('Total reps of your work sets, per workout')
  })

  it('opens cardio on Minutes and calls the speed chip Best set', () => {
    mount(BIKE, [ride(10, [8, 9.66]), ride(3, [16.09])])
    expect(texts(chips())).toEqual(['Best set', 'Minutes'])
    expect(pressed()).toEqual(['Minutes'])
    expect(ys()).toEqual([40, 20])
    expect(host.textContent).toContain('Minutes per workout')
    expect(host.textContent).not.toContain('Estimated 1RM')
  })

  it('shows each record with its date, and its sentence on request', () => {
    mount(BENCH, longBench())
    expect(texts(host.querySelectorAll('[data-record] .nm'))).toEqual(['Best volume', 'Best est. 1RM', 'Heaviest load', 'Most reps in a set'])
    const load = record('Heaviest load')
    expect(load.textContent).toContain('100 kg')
    expect(load.textContent).toContain(day(isoAgo(400)))
    const sentence = 'The heaviest weight you completed a work set with.'
    const details = load.querySelector('button[aria-label="Details"]')
    expect(details.getAttribute('aria-expanded')).toBe('false')
    expect(host.textContent).not.toContain(sentence)
    click(details)
    expect(details.getAttribute('aria-expanded')).toBe('true')
    expect(host.textContent).toContain(sentence)
    click(details)
    expect(host.textContent).not.toContain(sentence)
  })

  it('gives the year of a record from another year only', () => {
    const now = new Date(), y = now.getFullYear()
    const on = (d, w) => ({ ...bench(0, w), id: d, d, start: Date.parse(d + 'T00:00:00Z') })
    mount(BENCH, [on(`${y - 2}-03-04`, 100)])
    expect(record('Heaviest load').textContent).toContain(String(y - 2))
    act(() => useStore.setState(s => ({ S: { ...s.S, workouts: [on(`${y}-01-01`, 100)] } })))
    expect(record('Heaviest load').textContent).not.toContain(String(y))
  })

  it('tells the Details buttons apart by the record they describe', () => {
    mount(BENCH, longBench())
    const described = [...host.querySelectorAll('[data-record] button[aria-label="Details"]')]
      .map(b => document.getElementById(b.getAttribute('aria-describedby'))?.textContent)
    expect(described).toEqual(['Best volume', 'Best est. 1RM', 'Heaviest load', 'Most reps in a set'])
  })

  it('reads a plank by its longest hold', () => {
    const plank = (ago, ...secs) => workout(ago, [{ id: PLANK, target: { id: PLANK, mode: 'time' }, sets: secs.map(sec => ({ sec, w: 0, done: true })) }])
    mount(PLANK, [plank(10, 45, 60), plank(3, 50)])
    expect(texts(chips())).toEqual(['Best set'])
    expect(ys()).toEqual([60, 50])
    expect(lastChart().unit).toBe('s')
    expect(texts(host.querySelectorAll('[data-record] .nm'))).toEqual(['Longest hold'])
    expect(record('Longest hold').textContent).toContain('60 s')
  })

  it('reads a push-up that was never loaded by its reps', () => {
    const pushUps = (ago, ...reps) => workout(ago, [entry(PUSH_UP, reps.map(r => work(0, r)), { bodyweight: true })])
    mount(PUSH_UP, [pushUps(10, 12, 10), pushUps(3, 15)])
    expect(texts(chips())).toEqual(['Best set', 'Reps', 'Per set'])
    expect(ys()).toEqual([12, 15])
    expect(lastChart().unit).toBe('reps')
    pick('Reps')
    expect(ys()).toEqual([22, 15])
    expect(texts(host.querySelectorAll('[data-record] .nm'))).toEqual(['Most reps in a set'])
    expect(record('Most reps in a set').textContent).toContain('15 reps')
  })

  it('asks for a longer period when fewer than two sessions are in it', () => {
    mount(BENCH, [bench(400, 100), bench(200, 90), bench(5, 80)])
    pick('Load')
    press('1M')
    expect(host.textContent).toContain(TOO_SHORT)
    expect(record('Heaviest load').textContent).toContain('100 kg')
    press('1Y')
    expect(host.textContent).not.toContain(TOO_SHORT)
    expect(ys()).toEqual([90, 80])
  })

  it('says there are no workouts yet and keeps the calculator', () => {
    mount(BENCH, [])
    expect(host.textContent).toContain('No sessions logged yet')
    expect(host.textContent).toContain('Estimated 1RM')
    expect(chips()).toHaveLength(0)
    expect(host.textContent).not.toContain('Personal records')
  })

  it('says there is no data, not no sessions, when the sessions carry no figure', () => {
    mount(BIKE, [workout(3, [{ id: BIKE, target: { mode: 'cardio' }, sets: [{ done: true, min: 0, speed: 0 }] }])])
    expect(host.textContent).toContain('No data yet')
    expect(host.textContent).not.toContain('No sessions logged yet')
  })

  it('keeps the chart points while a set is ticked in the workout', () => {
    mount(BENCH, longBench(), { active: { id: 'a', start: Date.now(), entries: [entry(BENCH, [{ w: 80, r: 5, done: false }])] } })
    pick('Load')
    const before = lastPoints()
    const drawn = mocks.charts.length
    act(() => useStore.getState().update(s => { s.active.entries[0].sets[0].done = true }))
    expect(useStore.getState().S.active.entries[0].sets[0].done).toBe(true)
    expect(mocks.charts.length).toBeGreaterThan(drawn)
    expect(lastPoints()).toBe(before)
  })

  it('explains the fuller dots on Load, and has an effort curve that runs down in RIR', () => {
    mount(BENCH, [12, 8, 4].map((ago, i) => workout(ago, [entry(BENCH, [work(60, 5, { rir: 2 - i })])])), { effort: 'rir' })
    pick('Load')
    expect(host.textContent).toContain('A fuller dot means less left in the tank.')
    pick('Effort')
    expect(ys()).toEqual([2, 1, 0])
    expect(lastChart()).toMatchObject({ unit: 'RIR', invert: true })
    expect(host.textContent).not.toContain('A fuller dot')
  })

  it('names the set and the day the best 1RM estimate came from', () => {
    mount(BENCH, longBench())
    pick('Est. 1RM')
    expect(host.textContent).toContain('Best estimate from 100 kg × 5 on ' + day(isoAgo(400)))
  })

  it('keeps the best of the Max sets, which no record shows', () => {
    mount(BENCH, [workout(5, [entry(BENCH, [work(60, 5), work(50, 12, { max: true })])])])
    pick('Max reps')
    expect(ys()).toEqual([12])
    expect(host.textContent).toContain('Best: 12 reps')
  })
})

describe('ExerciseStats: period', () => {
  it('starts on All and cuts the line to the picked range, Best staying all-time', () => {
    mount(BENCH, longBench())
    pick('Load')
    expect(texts(host.querySelectorAll('.seg button.on'))).toEqual(['All'])
    expect(ys()).toEqual([100, 90, 70, 75, 80])
    press('1M')
    expect(ys()).toEqual([75, 80])
    press('3M')
    expect(ys()).toEqual([70, 75, 80])
    expect(host.textContent).toContain('Best: 100 kg')
  })

  it('applies to the other charts too', () => {
    mount(BENCH, longBench())
    pick('Est. 1RM')
    expect(lastPoints()).toHaveLength(5)
    press('1M')
    expect(lastPoints()).toHaveLength(2)
    pick('Per set')
    expect(lastPoints()).toHaveLength(2)
    expect(lastChart().series.map(s => s.points.length)).toEqual([2, 2])
    expect(host.textContent).toContain('Set 1')
    expect(host.textContent).toContain('Set 2')
  })
})

describe('ExerciseStats: cardio speed', () => {
  it('charts and names the best speed in mph for a pound profile', () => {
    mount(BIKE, [ride(10, [8, 9.66]), ride(3, [16.09])], { unit: 'lb' })
    pick('Best set')
    expect(lastChart().unit).toBe('mph')
    expect(ys()).toEqual([6, 10])
    expect(record('Top speed').textContent).toContain('10 mph')
    expect(record('Most minutes').textContent).toContain('40 min')
  })

  it('keeps km/h for a kg profile', () => {
    mount(BIKE, [ride(10, [8, 9.66]), ride(3, [16.09])])
    pick('Best set')
    expect(lastChart().unit).toBe('km/h')
    expect(ys()).toEqual([9.66, 16.09])
    expect(record('Top speed').textContent).toContain('16.1 km/h')
  })
})

describe('ExerciseStats: body weight', () => {
  const basis = () => [...host.querySelectorAll('.seg')].find(s => texts(s.querySelectorAll('button')).join() === 'Est. 1RM,Top set')

  it('is not offered without a body weight to compare with', () => {
    mount(BENCH, [bench(20, 80), bench(10, 85)])
    expect(texts(chips())).not.toContain('Bodyweight')
  })

  it('is not offered with a single workout', () => {
    mount(BENCH, [bench(10, 80, 80)])
    expect(texts(chips())).not.toContain('Bodyweight')
  })

  it('draws the lift as a percentage of the body weight it was logged at', () => {
    mount(BENCH, [bench(20, 80, 80), bench(10, 100, 80)])
    pick('Bodyweight')
    expect(lastChart().unit).toBe('% BW')
    expect(ys()).toHaveLength(2)
    expect(ys()[1]).toBeGreaterThan(ys()[0])
    expect(lastPoints().every(p => p.note.startsWith('Est. 1RM '))).toBe(true)
    expect(host.textContent).toContain('Body weight over this period: 80 kg → 80 kg.')
  })

  it('offers the basis choice, and the top set reads the heaviest set over body weight', () => {
    mount(BENCH, [bench(20, 80, 80), bench(10, 100, 80)])
    expect(basis()).toBeUndefined()
    pick('Bodyweight')
    press('Top set')
    expect(ys()).toEqual([100, 125])
    expect(host.textContent).toContain('Heaviest set as a share of body weight, per workout')
    expect(host.textContent).toContain('Best: 125 % BW')
  })

  it('offers no Est. 1RM basis for an exercise assisted by its routine setting', () => {
    const assisted = (ago, help) => workout(ago, [entry(BENCH, [work(help, 5), work(help, 4)], { assisted: true })], { bw: 80 })
    mount(BENCH, [assisted(20, 30), assisted(10, 10)])
    pick('Bodyweight')
    expect(basis()).toBeUndefined()
    expect(host.textContent).toContain('Heaviest set as a share of body weight, per workout')
    expect(ys()).toEqual([62.5, 87.5])
  })

  it('is still offered for sets above the 1RM estimate cap, on the heaviest set', () => {
    const high = (ago, w) => workout(ago, [entry(BENCH, [work(w, 20)])], { bw: 80 })
    mount(BENCH, [high(20, 100), high(10, 120)])
    pick('Bodyweight')
    expect(ys()).toEqual([125, 150])
    expect(host.textContent).toContain('Heaviest set as a share of body weight, per workout')
  })

  it('follows the period, its sentence too', () => {
    mount(BENCH, [bench(200, 70, 70), bench(20, 80, 80), bench(5, 90, 81)])
    pick('Bodyweight')
    expect(lastPoints()).toHaveLength(3)
    press('1M')
    expect(lastPoints()).toHaveLength(2)
    expect(host.textContent).toContain('Body weight over this period: 80 kg → 81 kg.')
  })
})

describe('ExerciseStats: how sessions are read', () => {
  const topW = w => ({ id: BENCH, target: { mode: 'reps' }, topW: w, sets: [] })

  it.each([
    ['a legacy record whose load is only in topW', [topW(70)]],
    ['the strongest topW of repeated legacy records', [topW(70), topW(60)]],
    ['a legacy topW beside a modern occurrence', [entry(BENCH, [work(50, 5)]), topW(70)]],
    ['duplicate occurrences as one point', [entry(BENCH, [work(60, 5)]), entry(BENCH, [work(70, 5)])]],
  ])('keeps %s', (_, entries) => {
    mount(BENCH, [workout(3, entries)])
    pick('Load')
    expect(ys()).toEqual([70])
    expect(record('Heaviest load').textContent).toContain('70 kg')
  })

  it('reads an assistance machine by the least help, with no volume, 1RM or calculator', () => {
    mount(ASSISTED, [workout(3, [entry(ASSISTED, [work(30, 8)]), entry(ASSISTED, [work(20, 8)])])])
    expect(texts(chips())).toEqual(['Load', 'Reps'])
    expect(ys()).toEqual([20])
    expect(host.textContent).toContain('Best: 20 kg')
    expect(record('Least assistance').textContent).toContain('20 kg')
    expect(host.textContent).not.toContain('Estimated 1RM')
  })
})
