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

let roots = []
const row = done => ({ w: 60, r: 5, done })
const entry = (id, done, over = {}) => ({ id, target: { mode: 'reps', sets: done.length, reps: 5, weight: 60 }, sets: done.map(row), ...over })

function render(node) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(node))
  roots.push([root, host])
  return host
}

// A superset (part done, not started) and then a finished exercise.
function mount(active = {}) {
  const S = JSON.parse(JSON.stringify(DEF))
  S.active = {
    id: 'a', d: '2026-12-25', start: Date.now(), name: 'Test', cur: 0,
    entries: [entry('0025', [true, false], { sg: 'g' }), entry('0043', [false, false, false], { sg: 'g' }), entry('0001', [true])],
    ...active,
  }
  useStore.setState({ S, user: null })
  return render(<MemoryRouter><Workout /></MemoryRouter>)
}

const openList = host => {
  const button = [...host.querySelectorAll('[data-workout-views] button')].find(b => b.textContent === 'Exercise list')
  act(() => button.click())
  const sheet = useUI.getState().sheets.at(-1)
  return { id: sheet.id, body: render(sheet.render(() => useUI.getState().closeSheet(sheet.id))) }
}
const rows = sheet => [...sheet.body.querySelectorAll('[data-list-row]')]
const click = el => act(() => el.click())
const done = () => useStore.getState().S.active.entries.map(e => e.sets.map(s => s.done))

beforeEach(() => { useUI.setState({ sheets: [], toastMsg: '', timer: null, work: null }) })
afterEach(() => {
  for (const [root, host] of roots.reverse()) { act(() => root.unmount()); host.remove() }
  roots = []
})

describe('workout exercise list sheet', () => {
  it('lists the exercises in workout order, supersets grouped, with their state', () => {
    const sheet = openList(mount())
    const list = rows(sheet)
    expect(list).toHaveLength(3)
    expect(sheet.body.querySelectorAll('.wd-ss [data-list-row]')).toHaveLength(2)
    expect(sheet.body.querySelector('.wd-ss').textContent).toContain('Superset')
    expect(list.map(r => r.querySelector('.ss').textContent)).toEqual(['2 × 5', '3 × 5', '1 × 5'])
    expect(list.map(r => r.querySelector('[data-count]').textContent)).toEqual(['1/2', '0/3', '1/1'])
    expect(list.map(r => r.querySelector('[role="img"]').getAttribute('aria-label'))).toEqual(['Started', 'Not started yet', 'Finished'])
    expect(list.map(r => r.querySelector('.wmark').className)).toEqual(['wmark partial', 'wmark todo', 'wmark done'])
    expect(list.map(r => r.textContent.includes('In progress'))).toEqual([true, false, false])
    expect(list.every(r => r.querySelector('.thumb'))).toBe(true)
  })

  // A saved or imported workout opened in the editor may carry no target.
  it('counts the sets of an exercise that has no target', () => {
    const sheet = openList(mount({ editingWorkoutId: 'w1', entries: [{ id: '0025', target: null, sets: [row(true), row(true)] }] }))
    expect(rows(sheet)[0].querySelector('.ss').textContent).toBe('2 sets')
  })

  it('says one set in the singular', () => {
    const sheet = openList(mount({ editingWorkoutId: 'w1', entries: [{ id: '0025', target: null, sets: [row(true)] }] }))
    expect(rows(sheet)[0].querySelector('.ss').textContent).toBe('1 set')
  })

  it('marks an exercise finished when only its warm-up was skipped, as the chip does', () => {
    const warm = { w: 20, r: 5, phase: 'warmup', done: false }
    const host = mount({ entries: [{ id: '0025', target: { mode: 'reps', sets: 3, reps: 5 }, sets: [warm, row(true), row(true), row(true)] }] })
    const first = rows(openList(host))[0]
    expect(first.querySelector('.wmark').className).toBe('wmark done')
    expect(first.querySelector('.wmark').getAttribute('aria-label')).toBe('Finished')
    expect(host.querySelector('.wchip').getAttribute('aria-label')).toContain('(Finished)')
    expect(first.querySelector('[data-count]').textContent).toBe('3/4')
  })

  // As the routine list counts them: work sets only, a timed Left/Right pair as one.
  it('leaves warm-ups out of the summary and counts a per-side hold once', () => {
    const warm = { w: 20, r: 5, phase: 'warmup', done: false }
    const hold = (side, done) => ({ sec: 45, w: 0, side, done })
    const sheet = openList(mount({
      entries: [
        { id: '0025', target: { mode: 'reps', sets: 3, reps: 10 }, sets: [warm, row(false), row(false), row(false)] },
        { id: '0001', target: { mode: 'time', sets: 2, sec: 45, side: true }, sets: [hold('L', true), hold('R', false), hold('L', false), hold('R', false)] },
      ],
    }))
    expect(rows(sheet).map(r => r.querySelector('.ss').textContent)).toEqual(['3 × 10', '2 × 0:45'])
    expect(rows(sheet).map(r => r.querySelector('[data-count]').textContent)).toEqual(['0/4', '1/4'])
  })

  it('goes to the second member of a superset', () => {
    const sheet = openList(mount({ cur: 2 }))
    click(rows(sheet)[1])
    expect(useStore.getState().S.active.cur).toBe(1)
    expect(useUI.getState().sheets.find(s => s.id === sheet.id)).toBeUndefined()
  })

  it('does not tick anything from the list', () => {
    const sheet = openList(mount({ cur: 2 }))
    const before = done()
    const mark = rows(sheet)[1].querySelector('.wmark')
    expect(mark.closest('button')).toBe(rows(sheet)[1])
    click(mark)
    expect(done()).toEqual(before)
  })

  it('closes and adds an exercise from the plus', () => {
    const sheet = openList(mount())
    click(sheet.body.querySelector('button[aria-label="Add exercise"]'))
    const sheets = useUI.getState().sheets
    expect(sheets.find(s => s.id === sheet.id)).toBeUndefined()
    expect(sheets).toHaveLength(1) // the exercise picker
  })

  it('closes itself when the workout is gone', () => {
    openList(mount())
    act(() => useStore.getState().update(s => { s.active = null }))
    expect(useUI.getState().sheets).toHaveLength(0)
  })
})
