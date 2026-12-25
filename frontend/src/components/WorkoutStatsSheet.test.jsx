// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Workout from '../views/Workout.jsx'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'

vi.mock('../lib/sound.js', () => ({ beep: vi.fn(), vibrate: vi.fn(), unlock: vi.fn() }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const SQUAT = '0043'
const BENCH = '0025'

let roots = []
const entry = (id, over = {}) => ({ id, target: { mode: 'reps', sets: 2, reps: 5, weight: 100 }, sets: [{ w: 100, r: 5, done: false }, { w: 100, r: 5, done: false }], ...over })

function render(node) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(node))
  roots.push([root, host])
  return host
}

function mount({ active = {}, S: over = {} } = {}) {
  const S = JSON.parse(JSON.stringify(DEF))
  Object.assign(S, over)
  S.active = { id: 'a', d: '2026-12-25', start: Date.now() - 10 * 60000, name: 'Test', bw: null, cur: 0, entries: [entry(SQUAT)], ...active }
  useStore.setState({ S, user: null })
  return render(<MemoryRouter><Workout /></MemoryRouter>)
}

const openStats = host => {
  const button = [...host.querySelectorAll('[data-workout-views] button')].find(b => b.textContent === 'Statistics')
  act(() => button.click())
  const sheet = useUI.getState().sheets.at(-1)
  return render(sheet.render(() => useUI.getState().closeSheet(sheet.id)))
}

const figure = (host, name) => host.querySelector(`[data-figure="${name}"] .v`)?.textContent
const tick = (e, i) => act(() => useStore.getState().update(s => { s.active.entries[e].sets[i].done = true }))

beforeEach(() => { useUI.setState({ sheets: [], toastMsg: '', timer: null, work: null }) })
afterEach(() => {
  for (const [root, host] of roots.reverse()) { act(() => root.unmount()); host.remove() }
  roots = []
})

describe('workout statistics sheet', () => {
  it('shows the two buttons in every layout and in the editor', () => {
    for (const active of [{ workoutView: 'cards' }, { workoutView: 'list' }, { workoutView: 'compact' }, { workoutView: 'focus' }, { editingWorkoutId: 'w1' }]) {
      const host = mount({ active })
      expect([...host.querySelectorAll('[data-workout-views] button')].map(b => b.textContent)).toEqual(['Statistics', 'Exercise list'])
      expect(host.querySelector('.whdr [data-workout-views]')).toBeNull()
    }
  })

  it('hides the buttons while the workout has no exercises', () => {
    expect(mount({ active: { entries: [] } }).querySelector('[data-workout-views]')).toBeNull()
  })

  it('updates while open', () => {
    mount()
    const sheet = openStats(document.body.firstChild)
    const pct = () => sheet.querySelector('[data-figure="pct"]').textContent
    expect(pct()).toBe('0%')
    expect(sheet.textContent).toContain('Tick a set to see the muscles you worked.')
    expect(sheet.querySelector('.mrow')).toBeNull()

    tick(0, 0)

    expect(pct()).toBe('50%')
    expect(sheet.querySelector('.wprog i').style.width).toBe('50%')
    expect(figure(sheet, 'exercises')).toBe('0 of 1')
    expect(figure(sheet, 'sets')).toBe('1')
    expect(figure(sheet, 'reps')).toBe('5')
    expect(figure(sheet, 'volume')).toBe('500 kg')
    expect(sheet.textContent).not.toContain('Tick a set')
    const bars = [...sheet.querySelectorAll('.mrow')]
    expect(bars.length).toBeGreaterThan(0)
    expect(bars[0].querySelector('.v').textContent).toMatch(/^\d+%$/)
  })

  it('invites to log a body weight in place of the calories, then estimates them', () => {
    mount()
    const without = openStats(document.body.firstChild)
    expect(without.textContent).toContain('Workout time')
    expect(figure(without, 'time')).toBe('10:00')
    expect(without.textContent).toContain('Log your body weight to see calories.')
    expect(without.textContent).not.toContain('≈')

    // 3.5 MET × 3.5 × 80 kg / 200 × 10 min
    act(() => useStore.getState().update(s => { s.active.bw = 80 }))
    expect(figure(without, 'calories')).toBe('≈ 49 kcal')
  })

  it.each([['a past workout', { backfill: { durationMin: 60 } }], ['the editor', { editingWorkoutId: 'w1' }]])('has no time or calories in %s', (_, active) => {
    mount({ active: { bw: 80, ...active } })
    const sheet = openStats(document.body.firstChild)
    expect(sheet.textContent).not.toContain('Workout time')
    expect(sheet.textContent).not.toContain('Calories (estimated)')
    expect(sheet.textContent).not.toContain('≈')
  })

  it('counts the record being edited once in the muscle fatigue', () => {
    const done = entry(BENCH, { sets: [{ w: 100, r: 5, done: true }, { w: 100, r: 5, done: true }] })
    const saved = { id: 'w1', d: '2026-12-25', start: Date.now() - 3600000, end: Date.now() - 1800000, entries: [done] }
    const bars = over => {
      mount({ active: { start: saved.start, entries: [done], ...over.active }, S: { workouts: over.workouts } })
      const sheet = openStats(roots.at(-1)[1])
      return [...sheet.querySelectorAll('.mrow')].map(r => r.textContent)
    }
    const alone = bars({ active: {}, workouts: [] })
    expect(bars({ active: { editingWorkoutId: 'w1' }, workouts: [saved] })).toEqual(alone)
  })

  it('closes itself when the workout is gone', () => {
    mount()
    openStats(document.body.firstChild)
    act(() => useStore.getState().update(s => { s.active = null }))
    expect(useUI.getState().sheets).toHaveLength(0)
  })
})
