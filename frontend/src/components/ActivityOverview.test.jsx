// @vitest-environment happy-dom
// The three blocks on top of Activities: period totals with mini-charts, regions and exercise types.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EXIDX } from '../lib/exercises.js'

const mocks = vi.hoisted(() => ({ nav: null, charts: [], map: null }))
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.nav }))
vi.mock('./LineChart.jsx', () => ({ default: props => { mocks.charts.push(props); return null } }))
vi.mock('./BodyMap.jsx', () => ({ default: props => { mocks.map = props; return null } }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const TODAY = '2026-12-24'
const BENCH = '0025'
const CARDIO = Object.values(EXIDX).find(e => e.cat === 'cardio').id
const work = () => ({ w: 100, r: 5, done: true })
const warm = () => ({ w: 40, r: 10, done: true, phase: 'warmup', warmup: true })
const entry = (id, sets = [work()]) => ({ id, target: { sets: sets.length, reps: 5 }, sets })
const workout = (d, entries, minutes = 60) => {
  const start = new Date(d + 'T10:00:00').getTime()
  return { id: d + entries.length, d, start, end: start + minutes * 60000, entries }
}

let root, host, ActivityOverview
beforeEach(async () => {
  mocks.nav = vi.fn(); mocks.charts = []; mocks.map = null
  vi.resetModules()   // the picked period is a module variable
  ;({ default: ActivityOverview } = await import('./ActivityOverview.jsx'))
})
afterEach(() => { act(() => root.unmount()); host.remove() })

function mount(workouts) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root.render(<ActivityOverview S={{ unit: 'kg', body: 'female', workouts }} today={TODAY} />))
}
const click = el => act(() => { el.click() })
const periods = () => [...host.querySelectorAll('.seg button')]
const total = key => host.querySelector(`[data-total="${key}"]`)
const names = attr => [...host.querySelectorAll(`[${attr}]`)].map(el => el.getAttribute(attr))

describe('ActivityOverview', () => {
  it('offers 7 to 90 days, 28 picked, and recounts on a tap', () => {
    mount([workout('2026-12-14', [entry(BENCH)])])   // 10 days ago
    expect(periods().map(b => b.textContent)).toEqual(['7d', '14d', '28d', '90d'])
    expect(periods().find(b => b.getAttribute('aria-pressed') === 'true').textContent).toBe('28d')
    expect(total('sets').textContent).toContain('1')
    click(periods()[0])
    expect(host.textContent).toContain('No workouts in this period.')
    expect(total('sets')).toBeNull()
  })

  it('keeps the picked period after leaving and coming back', () => {
    const list = [workout('2026-12-20', [entry(BENCH)])]
    mount(list)
    click(periods()[3])
    act(() => root.unmount()); host.remove()
    mount(list)
    expect(periods().find(b => b.getAttribute('aria-pressed') === 'true').textContent).toBe('90d')
  })

  it('shows the four totals with the change against the period before', () => {
    mount([
      workout('2026-12-20', [entry(BENCH, [work(), work()])], 60),
      workout('2026-11-20', [entry(BENCH)], 30),
    ])
    const rows = [['time', 'Time', '1h 0m'], ['sets', 'Sets', '2'], ['reps', 'Reps', '10'], ['volume', 'Volume', '1,000 kg']]
    for (const [key, label, value] of rows) {
      expect(total(key).querySelector('.muted').textContent).toBe(label)
      expect(total(key).querySelector('.stat-v').textContent).toBe(value)
      const delta = total(key).querySelector('[data-delta]')
      expect(delta.textContent).toBe('+100%')
      // Readable, and the sign stays in front in a right-to-left language.
      expect(delta.classList.contains('muted')).toBe(true)
      expect(delta.getAttribute('dir')).toBe('ltr')
    }
  })

  it('shows a dash and no change for time when no workout has a clock', () => {
    mount([workout('2026-12-20', [entry(BENCH)], 0), workout('2026-11-20', [entry(BENCH)], 30)])
    expect(total('time').querySelector('.stat-v').textContent).toBe('–')
    expect(total('time').querySelector('[data-delta]')).toBeNull()
    expect(total('sets').querySelector('[data-delta]')).not.toBeNull()
  })

  it('draws no mini-chart for a total of zero', () => {
    mount([workout('2026-12-20', [entry(BENCH, [warm()])])])
    expect(total('time').querySelector('.chart')).not.toBeNull()
    for (const key of ['sets', 'reps', 'volume']) {
      expect(total(key).querySelector('.chart')).toBeNull()
      expect(total(key).querySelector('.stat-v')).not.toBeNull()
    }
    expect(mocks.charts).toHaveLength(1)
  })

  it('shows no change when the period before is empty', () => {
    mount([workout('2026-12-20', [entry(BENCH)])])
    expect(host.querySelector('[data-delta]')).toBeNull()
  })

  it('gives each mini-chart one point per day, time in minutes', () => {
    mount([workout('2026-12-24', [entry(BENCH)])])
    const [time, sets, reps, volume] = mocks.charts.slice(-4)
    for (const chart of [time, sets, reps, volume]) {
      expect(chart.axes).toBe(false)
      expect(chart.points).toHaveLength(28)
      expect(chart.points[0]).toEqual({ t: new Date('2026-11-27T12:00:00').getTime(), y: 0, d: '2026-11-27' })
      expect(chart.points.at(-1).d).toBe(TODAY)
    }
    expect([time.unit, time.points.at(-1).y]).toEqual(['min', 60])
    expect([sets.points.at(-1).y, reps.points.at(-1).y]).toEqual([1, 5])
    expect([volume.unit, volume.points.at(-1).y]).toEqual(['kg', 500])
  })

  it('lists the trained regions, largest first, and a tap opens its exercises', () => {
    mount([workout('2026-12-20', [entry(BENCH, [work(), work(), work()])])])
    expect(host.textContent).toContain('Most trained regions')
    const rows = [...host.querySelectorAll('[data-region]')]
    const pcts = rows.map(r => parseInt(r.querySelector('.v').textContent, 10))
    expect(rows.length).toBeGreaterThan(1)
    expect(rows[0].getAttribute('data-region')).toBe('chest')
    expect(pcts).toEqual([...pcts].sort((a, b) => b - a))
    expect(rows[0].querySelector('.v').textContent).toMatch(/^\d+%$/)
    expect(mocks.map.body).toBe('female')
    expect(mocks.map.onMuscle).toBeUndefined()
    expect(Object.keys(mocks.map.load)).toEqual(names('data-region'))
    // The bars are scaled to the largest region, the labels and the map keep the true share.
    const bars = rows.map(r => parseFloat(r.querySelector('.bar i').style.width))
    const shares = Object.values(mocks.map.load)
    expect(bars[0]).toBe(100)
    bars.forEach((bar, i) => expect(bar).toBeCloseTo(shares[i] / shares[0] * 100))
    expect(shares[0]).toBeLessThan(100)
    // Tappable like every other row, and its name still carries the share.
    expect(rows[0].querySelector('svg.chev')).not.toBeNull()
    expect(rows[0].hasAttribute('aria-label')).toBe(false)
    expect(rows[0].textContent).toContain(pcts[0] + '%')
    click(rows[0])
    expect(mocks.nav).toHaveBeenCalledWith('/muscles?m=chest', { state: { from: '/stats' } })
  })

  it('lists the exercise types in catalogue order, other last, only those present', () => {
    mount([workout('2026-12-20', [entry('not-in-the-catalogue'), entry(CARDIO), entry(BENCH, [work(), work()])])])
    expect(host.textContent).toContain('Exercise types')
    expect(names('data-kind')).toEqual(['strength', 'cardio', 'other'])
    const other = host.querySelector('[data-kind="other"]')
    expect([other.querySelector('.nm').textContent, other.querySelector('.v').textContent]).toEqual(['Other', '25%'])
    // A type's bar is its true share, and it has nowhere to go.
    expect(other.querySelector('.bar i').style.width).toBe('25%')
    expect(other.querySelector('svg')).toBeNull()
  })

  it('says "<1%" for a share that rounds to zero', () => {
    const many = Array.from({ length: 250 }, work)
    mount([workout('2026-12-20', [entry(BENCH, many), entry(CARDIO)])])
    expect(host.querySelector('[data-kind="cardio"] .v').textContent).toBe('<1%')
    const regions = [...host.querySelectorAll('[data-region] .v')].map(v => v.textContent)
    expect(regions).not.toContain('0%')
  })

  it('keeps the types when no exercise has a mapped muscle', () => {
    mount([workout('2026-12-20', [entry('not-in-the-catalogue')])])
    expect(host.textContent).not.toContain('Most trained regions')
    expect(host.textContent).toContain('Exercise types')
  })

  it('a warm-up only workout keeps the totals and drops the two lists', () => {
    mount([workout('2026-12-20', [entry(BENCH, [warm()])])])
    expect(total('time').querySelector('.stat-v').textContent).toBe('1h 0m')
    expect(total('sets').querySelector('.stat-v').textContent).toBe('0')
    expect(host.textContent).not.toContain('Most trained regions')
    expect(host.textContent).not.toContain('Exercise types')
    expect(host.textContent).not.toContain('NaN')
  })
})
