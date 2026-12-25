// @vitest-environment happy-dom
// The panel at the foot of the Focus layout, against the real stores: one button that logs the set
// whatever the timer shows, and never unticks one or logs one nobody did.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Workout, { _resetHintQuiet } from './Workout.jsx'
import RestTimer from '../components/RestTimer.jsx'
import FocusDock from '../components/FocusDock.jsx'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exercisePicker } from '../sheets.jsx'
import { applyEvents, _resetWatchSync } from '../lib/watch-sync.js'

vi.mock('../lib/sound.js', () => ({ beep: vi.fn(), chime: vi.fn(), vibrate: vi.fn(), alertBuzz: vi.fn(), unlock: vi.fn() }))
vi.mock('../sheets.jsx', async original => ({ ...(await original()), exercisePicker: vi.fn() }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})), beacon: vi.fn(), appBase: () => '/' }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const clone = v => JSON.parse(JSON.stringify(v))
const reps = (id, done, extra = {}) => ({ id, target: { sets: done.length, reps: 8, weight: 60 }, sets: done.map(d => ({ w: 60, r: 8, done: d })), ...extra })
const hold = (n, extra = {}) => ({ id: '1001', target: { mode: 'time', sets: n, sec: 30 }, sets: Array.from({ length: n }, () => ({ sec: 30, w: 0, done: false })), ...extra })
const sidedHold = () => ({
  id: '1001', target: { mode: 'time', sets: 2, sec: 30, side: true },
  sets: ['L', 'R', 'L', 'R'].map(side => ({ sec: 30, w: 0, done: false, side })),
})

let root, container
const active = () => useStore.getState().S.active
const doneOf = (idx = 0) => active().entries[idx].sets.map(s => s.done)
const dock = () => document.querySelector('#focus-dock')
const main = () => dock().querySelector('.focus-dock-main')
const dot = () => container.querySelector('.focus-dots .active')?.getAttribute('aria-label')
const click = el => { expect(el).toBeTruthy(); act(() => el.click()) }
const tap = label => click(document.querySelector(`[aria-label="${label}"]`))
const later = ms => act(() => { vi.advanceTimersByTime(ms) })
const watch = (entryIdx, setIdx, id = `${entryIdx}-${setIdx}`) => act(() => {
  applyEvents([{ id, type: 'setDone', wid: 'w-dock', exId: active().entries[entryIdx].id, entryIdx, setIdx, at: Date.now() }], () => useStore.getState())
})

function mount(entries, { active: over = {}, ...profile } = {}) {
  const S = { ...clone(DEF), hints: { swipeSets: true }, restSec: 90, ...profile }
  S.active = { id: 'w-dock', d: '2026-12-25', start: Date.now(), name: 'Dock', cur: 0, workoutView: 'focus', entries, ...over }
  useStore.setState({ S, user: null })
  act(() => root.render(<MemoryRouter><Workout /><RestTimer /></MemoryRouter>))
}

beforeEach(() => {
  _resetHintQuiet(); _resetWatchSync()
  vi.useFakeTimers()
  localStorage.clear()
  useUI.setState({ sheets: [], toastMsg: '', timer: null, work: null, swipeHint: null })
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount()); container.remove()
  useUI.getState().stopRest(); useUI.getState().stopWork()
  vi.clearAllTimers(); vi.useRealTimers()
})

describe('the Focus panel', () => {
  it('logs a set during the rest with one tap', () => {
    mount([reps('0025', [false, false, false])])
    tap('Complete set')
    expect(useUI.getState().timer).toBeTruthy()
    expect(dock().querySelector('#timer.rest')).toBeTruthy()
    tap('Complete set')
    expect(doneOf()).toEqual([true, true, false])
  })

  it('never unticks: a done set is unticked from its card', () => {
    mount([reps('0025', [true, false])])
    tap('Set 1')
    expect(main().disabled).toBe(true)
    click(main())
    expect(doneOf()).toEqual([true, false])
    click([...container.querySelectorAll('.focus-card button')].find(b => b.textContent === 'Completed'))
    expect(doneOf()).toEqual([false, false])
    // An open set has no button of its own on the card.
    expect([...container.querySelectorAll('.focus-card button')].some(b => /^Complete/.test(b.textContent))).toBe(false)
  })

  it('replaces the floating bar only while it is mounted', () => {
    mount([reps('0025', [false, false])])
    tap('Complete set')
    expect(document.querySelectorAll('#timer')).toHaveLength(1)
    expect(dock().querySelector('#timer')).toBeTruthy()
    expect(document.body.classList.contains('focus-docked')).toBe(true)
    expect(document.body.classList.contains('resting')).toBe(false)
    act(() => root.render(<MemoryRouter><RestTimer /></MemoryRouter>))   // minimised
    expect(dock()).toBeNull()
    expect(document.querySelectorAll('#timer')).toHaveLength(1)
    expect(document.body.classList.contains('focus-docked')).toBe(false)
    expect(document.body.classList.contains('resting')).toBe(true)
  })

  it('drops the Ready bar: the next set is under way', () => {
    mount([reps('0025', [false, false])], { restSec: 5 })
    tap('Complete set')
    later(6000)
    expect(useUI.getState().timer.ready).toBe(true)
    expect(document.querySelector('#timer')).toBeNull()
    expect(dock().textContent).toContain('Do the set')
    expect(dot()).toBe('Set 2')
  })

  it('goes back a set without unticking, and not before the first', () => {
    mount([reps('0025', [false, false])])
    const back = () => dock().querySelector('.focus-dock-prev')
    expect(back().disabled).toBe(true)
    tap('Complete set')
    click(back())
    expect(dot()).toBe('Set 1')
    expect(doneOf()).toEqual([true, false])
  })

  it('goes back through the rounds of a superset', () => {
    mount([reps('0025', [false], { sg: 'a' }), reps('0043', [false], { sg: 'a' })])
    tap('Complete set')
    expect(active().cur).toBe(1)
    click(dock().querySelector('.focus-dock-prev'))
    expect(active().cur).toBe(0)
    expect(doneOf()).toEqual([true])
  })

  it('offers Finish workout once every set is done, a rest still running or not', () => {
    mount([reps('0025', [false])])
    act(() => useUI.getState().startRest(60, 0))
    act(() => useStore.getState().update(s => { s.active.entries[0].sets[0].done = true }))
    expect(dock().querySelector('#timer')).toBeTruthy()
    expect(main().textContent).toBe('Finish workout')
    act(() => useUI.getState().stopRest())
    expect(dock().textContent).toContain('Workout done')
    later(1000)
    click(main())
    expect(active()).toBeNull()
  })

  it('ends with a warm-up left out, which can still be logged when it is on screen', () => {
    const e = reps('0025', [false, true])
    e.sets[0].phase = 'warmup'
    mount([e])
    expect(main().textContent).toBe('Complete set')   // the warm-up is on screen
    tap('Set 2')
    expect(main().textContent).toBe('Finish workout')
    expect(main().disabled).toBe(false)
    expect(dock().textContent).toContain('Workout done')
    tap('Set 1')
    later(1000)
    click(main())
    expect(doneOf()).toEqual([true, true])
  })

  it('has no end while another exercise has a work set left', () => {
    mount([reps('0025', [true]), reps('0043', [false])])
    expect(main().textContent).toBe('Complete set')
    expect(main().disabled).toBe(true)
  })

  it('has no end and no Start in the editor', () => {
    mount([hold(1)], { active: { editingWorkoutId: 'w1' } })
    expect(document.querySelector('[aria-label="Start set"]')).toBeNull()
    tap('Complete set')
    expect(doneOf()).toEqual([true])
    expect(main().getAttribute('aria-label')).toBe('Complete set')
    expect(main().disabled).toBe(true)
  })

  it('starts no reps in a past workout, but still times a hold', () => {
    mount([reps('0025', [false]), hold(1)], { active: { backfill: {} } })
    expect(document.querySelector('[aria-label="Start set"]')).toBeNull()
    tap('Complete set')
    expect(useUI.getState().timer).toBeNull()
    tap('Start set')
    expect(useUI.getState().work).toBeTruthy()
    expect(active().timing).toBeUndefined()
  })

  it('shows the time of the set while one is under way', () => {
    act(() => root.render(<FocusDock workAt={Date.now() - 65_000} setNo={1} setCount={3} onComplete={() => {}} />))
    expect(dock().textContent).toContain('1:05')
    expect(dock().textContent).toContain('Do the set')
  })
})

describe('holds in the Focus panel', () => {
  it('starts one from the line at the top, and from the main button during the rest', () => {
    mount([hold(3)])
    tap('Start set')
    expect([...dock().querySelectorAll('#timer button')].map(b => b.textContent)).toEqual(['Cancel'])
    later(10_000)
    expect(main().textContent).toBe('Complete')
    click(main())
    expect(active().entries[0].sets[0]).toMatchObject({ done: true, sec: 10 })
    expect(dot()).toBe('Set 2')
    later(1000)
    expect(main().getAttribute('aria-label')).toBe('Start set')
    click(main())
    expect(useUI.getState().work.owner).toMatchObject({ idx: 0, i: 1 })
  })

  it('a double tap neither ends the hold it began nor starts the next one', () => {
    mount([hold(3)])
    act(() => useUI.getState().startRest(60, 0))
    later(1000)
    click(main())
    click(main())
    expect(useUI.getState().work).toBeTruthy()
    expect(doneOf()).toEqual([false, false, false])
    later(10_000)
    click(main())
    click(main())
    expect(useUI.getState().work).toBeNull()
    expect(doneOf()).toEqual([true, false, false])
  })

  it('a late tap on Complete does not log the next hold when no rest follows', () => {
    mount([hold(2)], { restSec: 0 })
    tap('Start set')
    later(30_000)
    expect(doneOf()).toEqual([true, false])
    click(main())
    expect(doneOf()).toEqual([true, false])
    later(1000)
    click(main())
    expect(doneOf()).toEqual([true, true])
  })

  it('cannot start a locked or a done one', () => {
    mount([hold(2)])
    tap('Next set')
    expect(document.querySelector('[aria-label="Start set"]').disabled).toBe(true)
    tap('Set 1')
    tap('Complete set')
    tap('Set 1')
    expect(document.querySelector('[aria-label="Start set"]').disabled).toBe(true)
  })

  it('logs a hold during the rest with one tap when an earlier one was skipped', () => {
    mount([hold(3)])
    tap('Skip set')
    tap('Complete set')
    expect(useUI.getState().timer).toBeTruthy()
    expect(dot()).toBe('Set 3')
    expect(main().disabled).toBe(false)
    later(1000)
    click(main())
    expect(doneOf()).toEqual([false, true, true])
  })

  const quick = () => dock().querySelector('.focus-dock-quick')
  it('logs a hold with one tap during the rest, beside Start', () => {
    mount([hold(3)])
    expect(quick()).toBeNull()              // the main button is Complete set already
    tap('Complete set')
    expect(main().getAttribute('aria-label')).toBe('Start set')
    expect(quick().getAttribute('aria-label')).toBe('Complete set')
    click(quick())                          // the second tap of the one that logged set 1
    expect(doneOf()).toEqual([true, false, false])
    later(1000)
    click(quick())
    expect(doneOf()).toEqual([true, true, false])
    tap('Set 1')
    expect(quick()).toBeNull()              // a done set
  })

  it('shows no quick button on reps or on a locked hold', () => {
    mount([hold(3), reps('0025', [false])])
    act(() => useUI.getState().startRest(60, 0))
    expect(quick()).toBeTruthy()
    tap('Next set')
    expect(quick()).toBeNull()
    act(() => useStore.getState().update(s => { s.active.cur = 1 }))
    expect(quick()).toBeNull()
  })

  const lineButton = text => [...dock().querySelectorAll('#timer button')].find(b => b.textContent === text)
  it('logs the set on screen while a hold runs on another exercise, and leaves the hold its Done', () => {
    mount([hold(1), reps('0025', [false, false])])
    tap('Start set')
    expect(lineButton('Done')).toBeUndefined()
    act(() => useStore.getState().update(s => { s.active.cur = 1 }))
    later(5000)
    expect(main().textContent).toBe('Complete set')
    click(main())
    expect(doneOf(1)).toEqual([true, false])
    expect(doneOf(0)).toEqual([false])
    expect(useUI.getState().work).toBeTruthy()
    expect(useUI.getState().timer).toBeNull()
    click(lineButton('Done'))
    expect(active().entries[0].sets[0]).toMatchObject({ done: true, sec: 5 })
    expect(doneOf(1)).toEqual([true, false])
    expect(active().cur).toBe(1)
  })

  it('tells the sets of one exercise and the members of a superset apart', () => {
    mount([hold(2, { sg: 'a' }), reps('0025', [false, false], { sg: 'a' })])
    tap('Start set')
    tap('Set 2')
    expect(main().textContent).toBe('Complete set')
    tap('Set 1')
    expect(main().textContent).toBe('Complete')
    tap('Next superset set')
    expect(main().textContent).toBe('Complete set')
  })

  it('follows a hold whose exercise moved down for one added above it', () => {
    mount([reps('0025', [false]), hold(1)], { active: { cur: 1 } })
    tap('Start set')
    act(() => useStore.getState().update(s => { s.active.cur = 0 }))
    click([...container.querySelectorAll('button')].find(b => b.textContent === 'Add exercise'))
    act(() => exercisePicker.mock.calls.at(-1)[0]({ id: '0043', n: 'squat' }, true))
    expect(active().entries.map(e => e.id)).toEqual(['0025', '0043', '1001'])
    act(() => useStore.getState().update(s => { s.active.cur = 2 }))
    expect(main().textContent).toBe('Complete')
    later(5000)
    click(main())
    expect(active().entries[2].sets[0]).toMatchObject({ done: true, sec: 5 })
    expect(active().entries[1].sets.some(s => s.done)).toBe(false)
  })

  const addWarmup = () => {
    tap('More')
    const host = document.createElement('div'), sheet = createRoot(host)
    act(() => sheet.render(useUI.getState().sheets.at(-1).render(() => {})))
    click([...host.querySelectorAll('.menu-item')].find(el => el.textContent.includes('Add warm-up set')))
    act(() => sheet.unmount())
  }
  it('follows a hold whose row moved down for a warm-up added above it', () => {
    mount([hold(2)])
    tap('Start set')
    addWarmup()
    expect(doneOf()).toHaveLength(3)
    expect(useUI.getState().work.owner).toMatchObject({ idx: 0, i: 1 })
    expect(dot()).toBe('Set 1')
    expect(main().textContent).toBe('Complete set')   // the warm-up is on screen, not the hold
    later(5000)
    click(lineButton('Done'))
    expect(doneOf()).toEqual([false, true, false])
    expect(active().entries[0].sets.map(s => s.sec)).toEqual([30, 5, 30])
  })

  it('a second warm-up goes under the first, and the rest follows its set too', () => {
    const e = hold(2)
    e.sets.unshift({ sec: 30, w: 0, done: true, phase: 'warmup' })
    mount([e])
    tap('Complete set')
    expect(useUI.getState().timer.forSet).toBe(1)
    addWarmup()
    expect(doneOf()).toEqual([true, false, true, false])
    expect(useUI.getState().timer.forSet).toBe(2)
  })

  it('a double tap on Skip starts no hold', () => {
    mount([hold(2)])
    act(() => useUI.getState().startRest(60, 0))
    click(dock().querySelector('#timer .skip'))
    const start = () => dock().querySelector('.focus-dock-line [aria-label="Start set"]')
    click(start())
    expect(useUI.getState().work).toBeNull()
    later(1000)
    click(start())
    expect(useUI.getState().work).toBeTruthy()
  })

  it('moves to the other side of a per-side hold, on every pair', () => {
    mount([sidedHold()])
    const seen = []
    for (let k = 0; k < 3; k++) {
      act(() => useUI.getState().stopRest())
      later(1000)
      tap('Complete set')
      seen.push(dot())
    }
    expect(seen).toEqual(['Set 2', 'Set 3', 'Set 4'])
  })

  it('goes back to the left side when the right one was done first', () => {
    mount([sidedHold()])
    tap('Next set')
    tap('Complete set')
    expect(dot()).toBe('Set 1')
  })

  it('moves to the other side with no pause between the sides', () => {
    const e = sidedHold(); e.target.sideRestOff = true
    e.sets[0].done = e.sets[1].done = true
    mount([e])
    tap('Set 3')
    tap('Complete set')
    expect(dot()).toBe('Set 4')
  })

  it('a hold that ends while another exercise is on screen leaves the screen there', () => {
    mount([hold(1), reps('0025', [false]), reps('0043', [false])])
    tap('Start set')
    act(() => useStore.getState().update(s => { s.active.cur = 1 }))
    later(30_000)
    expect(doneOf(0)).toEqual([true])
    expect(active().cur).toBe(1)
  })
})

describe('Focus moves on', () => {
  it('after a tick from outside', () => {
    mount([reps('0025', [false, false, false]), reps('0043', [false])])
    tap('Complete set')
    watch(0, 1)
    expect(dot()).toBe('Set 3')
    watch(0, 2)
    expect(active().cur).toBe(1)
  })

  it('to the set after the one ticked, whichever was on screen', () => {
    mount([reps('0025', [false, false, false])])
    tap('Set 3')
    watch(0, 0)
    expect(dot()).toBe('Set 2')
  })

  it('not for a tick on another exercise', () => {
    mount([reps('0025', [false, false]), reps('0043', [false])])
    watch(1, 0)
    expect(active().cur).toBe(0)
    expect(dot()).toBe('Set 1')
  })

  it('past a warm-up that was skipped, not back to it', () => {
    const e = reps('0025', [false, false, false])
    e.sets[0].phase = 'warmup'
    mount([e])
    tap('Skip set')
    tap('Complete set')
    expect(dot()).toBe('Set 3')
    tap('Complete set')
    expect(dot()).toBe('Set 3')
    expect(doneOf()).toEqual([false, true, true])
  })
})

describe('around the Focus card', () => {
  const next = () => container.querySelector('.focus-next')
  it('offers the next exercise and hides it on the last', () => {
    mount([reps('0025', [false]), reps('0043', [false])], { wc: { ...DEF.wc, exerciseChips: false } })
    expect(container.textContent).toContain('Exercise 1 of 2')
    expect(container.textContent).not.toContain('Exercise 1 / 2')
    expect(next().textContent).toContain('Next exercise')
    expect(next().textContent).toContain('1 × 8')
    click(next())
    expect(active().cur).toBe(1)
    expect(container.textContent).toContain('Exercise 2 of 2')
    expect(next()).toBeNull()
  })

  it('counts a superset as one', () => {
    mount([reps('0025', [false]), reps('0043', [false], { sg: 'a' }), reps('0032', [false], { sg: 'a' })])
    expect(container.querySelector('.focus-count').textContent).toBe('Exercise 1 of 2')
    click(next())
    expect(active().cur).toBe(1)
    expect(container.querySelector('.focus-count').textContent).toBe('Exercise 2 of 2')
  })

  it('a swipe on the panel turns no card, and the panel works right after a card swipe', () => {
    mount([reps('0025', [false, false]), reps('0043', [false])])
    const send = (el, type, x) => act(() => { el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch', clientX: x, clientY: 100 })) })
    const swipe = (el, dx) => { send(el, 'pointerdown', 200); send(el, 'pointermove', 200 + dx); send(el, 'pointerup', 200 + dx) }
    swipe(main(), -120)
    later(300)
    expect(active().cur).toBe(0)
    swipe(container.querySelector('.focus-card h2'), -20)   // moves, settles back, swallows a click
    send(main(), 'pointerdown', 200)
    click(main())
    expect(doneOf()).toEqual([true, false])
  })
})

describe('the button at the end of the page', () => {
  const end = () => [...container.querySelectorAll('button')].find(b => b.textContent.startsWith('Finish workout'))
  it('counts exercises as the chips do: a skipped warm-up holds none back', () => {
    const e = reps('0025', [false, true])
    e.sets[0].phase = 'warmup'
    mount([e, reps('0043', [false])])
    expect(end().textContent).toBe('Finish workout early · 1/2 exercises')
    act(() => useStore.getState().update(s => { s.active.entries[1].sets[0].done = true }))
    expect(end().textContent).toBe('Finish workout')
  })
})
