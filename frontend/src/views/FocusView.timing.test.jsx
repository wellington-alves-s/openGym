// @vitest-environment happy-dom
// What Focus measures and starts by itself, against the real stores: each set takes its rest, its
// countdown and its lifting, and no hold ever starts that nobody asked for (one ticks its set).
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Workout, { deleteActiveSet, removeActiveExercise, _resetHintQuiet } from './Workout.jsx'
import RestTimer from '../components/RestTimer.jsx'
import { DEF, useStore } from '../store/useStore.js'
import { restoreRest, useUI } from '../store/useUI.js'
import { exConfigSheet, finishWorkoutNow, saveWorkoutEdits, swapActiveWorkoutToBackup } from '../sheets.jsx'
import { editCompletedSession } from '../lib/session-edit.js'
import { applyEvents, _resetWatchSync } from '../lib/watch-sync.js'
import { applyLiveEvents } from '../lib/live-activity.js'
import { makeSideSet } from '../lib/workout-model.js'
import { TIME_KEYS } from '../lib/set-timing.js'

vi.mock('../lib/sound.js', () => ({ beep: vi.fn(), chime: vi.fn(), vibrate: vi.fn(), alertBuzz: vi.fn(), unlock: vi.fn() }))
vi.mock('../sheets.jsx', async original => ({ ...(await original()), exConfigSheet: vi.fn() }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})), beacon: vi.fn(), appBase: () => '/' }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const T0 = 1_800_000_000_000
const clone = v => JSON.parse(JSON.stringify(v))
const reps = (n, extra = {}) => ({ id: '0025', target: { sets: n, reps: 8, weight: 60 }, sets: Array.from({ length: n }, () => ({ w: 60, r: 8, done: false })), ...extra })
const hold = (n, extra = {}) => ({ id: '1001', target: { mode: 'time', sets: n, sec: 30 }, sets: Array.from({ length: n }, () => ({ sec: 30, w: 0, done: false })), ...extra })
const sided = target => ({ id: '0025', target: { sets: 1, reps: 16, weight: 20, side: true, ...target }, sets: [makeSideSet({ w: 20, r: 16 }), makeSideSet({ w: 20, r: 16 })] })

let root, container, hidden
const S = () => useStore.getState().S
const active = () => S().active
const row = (i, idx = 0) => active().entries[idx].sets[i]
const times = r => Object.fromEntries(TIME_KEYS.filter(k => k in r).map(k => [k, r[k]]))
const doneOf = (idx = 0) => active().entries[idx].sets.map(s => s.done)
const timer = () => useUI.getState().timer
const work = () => useUI.getState().work
const click = el => { expect(el).toBeTruthy(); act(() => el.click()) }
const tap = label => click(document.querySelector(`[aria-label="${label}"]`))
// Second by second, as it goes: one jump would make every end a late one.
const later = sec => { for (let k = 0; k < sec; k++) act(() => { vi.advanceTimersByTime(1000) }) }
const show = on => { hidden = !on; act(() => { document.dispatchEvent(new Event('visibilitychange')) }) }
let evId = 0
const event = (ev, from) => act(() => {
  const full = { id: 'e' + ++evId, type: 'setDone', wid: 'w-time', ...(ev.entryIdx != null ? { exId: active().entries[ev.entryIdx].id } : {}), ...ev }
  ;(from === 'live' ? applyLiveEvents : applyEvents)([full], () => useStore.getState())
})

const renderIt = () => act(() => root.render(<MemoryRouter><Workout /><RestTimer /></MemoryRouter>))
function mount(entries, { active: over = {}, ...profile } = {}) {
  const st = { ...clone(DEF), hints: { swipeSets: true }, restSec: 60, prepSec: 5, ...profile }
  st.active = { id: 'w-time', d: '2026-12-25', start: Date.now(), name: 'Time', cur: 0, workoutView: 'focus', entries, ...over }
  act(() => root.unmount())   // a screen of its own, for the tests that mount more than once
  act(() => { useUI.getState().stopRest(); useUI.getState().stopWork() })
  useStore.setState({ S: st, user: null })
  root = createRoot(container)
  renderIt()
}

beforeEach(() => {
  _resetHintQuiet(); _resetWatchSync()
  vi.useFakeTimers(); vi.setSystemTime(T0)
  localStorage.clear()
  hidden = false
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  exConfigSheet.mockClear()
  useUI.setState({ sheets: [], toastMsg: '', timer: null, work: null, swipeHint: null, restOver: null })
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount()); container.remove()
  useUI.getState().stopRest(); useUI.getState().stopWork()
  delete document.hidden
  vi.clearAllTimers(); vi.useRealTimers()
})

describe('what a set takes', () => {
  it('its rest, its countdown and its lifting', () => {
    mount([reps(3)])
    tap('Complete set')
    later(60)
    expect(timer()).toMatchObject({ kind: 'prep', left: 5, forIdx: 0, forSet: 1 })
    later(5)
    expect(timer()).toBeNull()
    expect(document.querySelector('#focus-dock').textContent).toContain('Do the set')
    later(30)
    tap('Complete set')
    expect(times(row(0))).toEqual({})
    expect(times(row(1))).toEqual({ tRest: 60, tPrep: 5, tWork: 30 })
    expect(active().timing).toBeUndefined()
  })

  it('ticked in the rest, only the rest so far; in the countdown, no lifting', () => {
    mount([reps(4)])
    tap('Complete set')
    later(20)
    tap('Complete set')
    expect(times(row(1))).toEqual({ tRest: 20 })
    later(62)
    tap('Complete set')
    expect(times(row(2))).toEqual({ tRest: 60, tPrep: 2 })
    expect(timer().kind).toBeUndefined()   // that set's own rest took the countdown's place
  })

  it('Start counts down first, or begins at once without a countdown', () => {
    mount([reps(2)])
    tap('Start set')
    expect(timer().kind).toBe('prep')
    later(5); later(10)
    tap('Complete set')
    expect(times(row(0))).toEqual({ tPrep: 5, tWork: 10 })
    act(() => useStore.getState().update(s => { s.prepSec = 0; s.restSec = 0 }))
    act(() => useUI.getState().stopRest())
    later(1)
    tap('Start set')
    later(12)
    tap('Complete set')
    expect(times(row(1))).toEqual({ tWork: 12 })
  })

  it('unticked, loses all three', () => {
    mount([reps(3)], { prepSec: 0 })
    tap('Complete set'); later(60); later(9); tap('Complete set')
    expect(times(row(1))).toEqual({ tRest: 60, tWork: 9 })
    tap('Set 2')
    click([...container.querySelectorAll('.focus-card button')].find(b => b.textContent === 'Completed'))
    expect(row(1).done).toBe(false)
    expect(TIME_KEYS.some(k => k in row(1))).toBe(false)
  })

  it('both sides add up on one row, with a pause between them or without', () => {
    for (const [target, want] of [[{ sideRestSec: 10 }, { tPrep: 10, tWork: 35, tRest: 10 }], [{}, { tPrep: 5, tWork: 35 }]]) {
      mount([sided(target)])
      const from = Date.now()
      tap('Start set'); later(5); later(20)
      tap('Complete left side')
      if (target.sideRestSec) { later(10); later(5) }
      later(15)
      tap('Complete right side')
      expect(row(0).done).toBe(true)
      expect(times(row(0))).toEqual(want)
      expect(Object.values(times(row(0))).reduce((a, b) => a + b) * 1000).toBeLessThanOrEqual(Date.now() - from)
      act(() => useUI.getState().stopRest())
    }
  })

  it('Complete set on both sides at once counts nothing twice', () => {
    mount([sided({ sideRestSec: 10 })])
    tap('Start set'); later(5); later(20)
    tap('Complete set')
    expect(times(row(0))).toEqual({ tPrep: 5, tWork: 20 })
  })

  it('nothing in another layout, a past workout or the editor', () => {
    for (const over of [{ workoutView: 'cards' }, { backfill: {} }, { editingWorkoutId: 'x' }]) {
      mount([reps(2)], { active: over })
      if (over.backfill || over.editingWorkoutId) expect(document.querySelector('[aria-label="Start set"]')).toBeNull()
      const tick = () => click(document.querySelector('.focus-dock-main') || container.querySelectorAll('.chk')[doneOf().indexOf(false)])
      tick(); later(70); tick()
      expect(doneOf()).toEqual([true, true])
      expect(active().timing).toBeUndefined()
      expect(active().entries[0].sets.flatMap(r => Object.keys(times(r)))).toEqual([])
      act(() => { useUI.getState().stopRest(); useUI.getState().closeAll() })
    }
  })

  it('is kept by the finish, without the marks, and by an edit of the saved workout', () => {
    mount([reps(3)])
    tap('Complete set'); later(60); later(5); later(30); tap('Complete set'); later(60)
    expect(active().timing).toBeTruthy()
    act(() => finishWorkoutNow())
    const saved = () => S().workouts.at(-1)
    expect(saved()).not.toHaveProperty('timing')
    expect(times(saved().entries[0].sets[1])).toEqual({ tRest: 60, tPrep: 5, tWork: 30 })
    act(() => useStore.getState().update(s => { editCompletedSession(s, saved().id) }))
    act(() => useStore.getState().update(s => { s.active.entries[0].sets[0].w = 70 }))
    act(() => saveWorkoutEdits(() => {}))
    expect(saved().entries[0].sets[0].w).toBe(70)
    expect(times(saved().entries[0].sets[1])).toEqual({ tRest: 60, tPrep: 5, tWork: 30 })
  })
})

describe('holds', () => {
  it('with the switch on, the next one starts after the countdown and ticks itself', () => {
    mount([hold(2)], { autoHold: true })
    tap('Complete set')
    later(60)
    expect(timer().kind).toBe('prep')
    expect(work()).toBeNull()
    later(5)
    expect(work().owner).toMatchObject({ idx: 0, i: 1 })
    later(30)
    expect(row(1)).toMatchObject({ done: true, sec: 30, tRest: 60, tPrep: 5 })
    expect(row(1)).not.toHaveProperty('tWork')
  })

  it('with it off, none starts; Start then counts down to the hold it was asked for', () => {
    mount([hold(2)])
    tap('Complete set')
    later(70)
    expect(timer()?.kind).toBeUndefined()
    expect(work()).toBeNull()
    tap('Start set')
    expect(timer().kind).toBe('prep')
    later(5)
    expect(work().owner).toMatchObject({ idx: 0, i: 1 })
  })

  it('a hold started in the rest banks the rest and is not started twice', () => {
    mount([hold(2)], { autoHold: true, prepSec: 0 })
    tap('Complete set')
    later(20)
    tap('Start set')
    expect(work().owner).toMatchObject({ i: 1 })
    later(10)
    click(document.querySelector('.focus-dock-main'))
    expect(row(1)).toMatchObject({ done: true, sec: 10, tRest: 20 })
  })

  it('never one that was skipped before the set on screen', () => {
    mount([hold(3)], { autoHold: true, prepSec: 0 })
    tap('Skip set')
    tap('Complete set')
    later(70)
    expect(work()).toBeNull()
    expect(doneOf()).toEqual([false, true, false])
  })

  it('per side: the pause leads to the other side', () => {
    const e = hold(2); e.target.side = true; e.sets[0].side = 'L'; e.sets[1].side = 'R'
    mount([e], { autoHold: true })
    tap('Complete set')
    expect(timer().kind).toBe('switch')
    later(10); later(5)
    expect(work().owner).toMatchObject({ i: 1 })
  })

  it('a warm-up put above during the countdown does not start in its place', () => {
    mount([hold(2)])
    tap('Start set')
    tap('More')
    const host = document.createElement('div'), sheet = createRoot(host)
    act(() => sheet.render(useUI.getState().sheets.at(-1).render(() => {})))
    click([...host.querySelectorAll('.menu-item')].find(el => el.textContent.includes('Add warm-up set')))
    act(() => sheet.unmount())
    expect(active().timing.hold).toMatchObject({ idx: 0, i: 1 })
    later(6)
    expect(timer()).toBeNull()
    expect(work()).toBeNull()
    expect(doneOf()).toEqual([false, false, false])
  })

  it('the last hold of an exercise: on to the next, and the countdown there', () => {
    mount([hold(1), hold(1, { id: '0464' })], { autoHold: true })
    tap('Complete set')
    later(60)
    expect(active().cur).toBe(1)
    expect(timer()).toMatchObject({ kind: 'prep', forIdx: 1, forSet: 0 })
    later(5)
    expect(work().owner).toMatchObject({ idx: 1, i: 0, id: '0464' })
  })

  it('the same when the screen was still on the finished exercise', () => {
    mount([hold(1), hold(1, { id: '0464' })], { autoHold: true, prepSec: 0 })
    tap('Complete set')
    act(() => useStore.getState().update(s => { s.active.cur = 0 }))
    later(60)
    expect(active().cur).toBe(1)
    expect(work().owner).toMatchObject({ idx: 1, i: 0 })
  })

  it('not when the exercise it moves on to was left on a later set', () => {
    for (const prepSec of [0, 5]) {
      mount([hold(1), hold(2, { id: '0464' })], { autoHold: true, prepSec })
      tap('Complete set')
      expect(active().cur).toBe(1)
      tap('Skip set')
      click([...container.querySelectorAll('button')].find(b => b.textContent === 'Prev'))
      later(60)
      expect(active().cur).toBe(1)
      expect(container.querySelector('.focus-dots .active').getAttribute('aria-label')).toBe('Set 2')
      expect(active().timing).toEqual({ restMs: 60_000 })   // the rest's end is dealt with, not left waiting
      later(40)
      expect(work()).toBeNull()
      expect(doneOf(1)).toEqual([false, false])
    }
  })
})

describe('a countdown whose set or exercise is left', () => {
  it('starts nothing once the set whose rest runs is deleted', () => {
    mount([hold(3)], { autoHold: true })
    tap('Complete set')
    later(10)
    act(() => { deleteActiveSet(0, 0) })
    expect(timer()).toBeNull()
    later(70)
    expect(timer()).toBeNull()
    expect(work()).toBeNull()
    expect(active().timing?.workAt).toBeUndefined()
  })

  it('starts nothing once its own set, exercise or workout is gone', () => {
    const gone = [() => deleteActiveSet(0, 0), () => removeActiveExercise(0), () => finishWorkoutNow()]
    for (const go of gone) {
      mount([hold(2), hold(1)], { autoHold: true })
      tap('Start set')
      later(2)
      act(() => { go() })
      expect(timer()).toBeNull()
      later(10)
      expect(work()).toBeNull()
      act(() => useUI.getState().closeAll())
    }
  })

  it('stops for another exercise, with the marks; a rest goes on', () => {
    mount([reps(2), hold(2)])
    tap('Start set')
    click([...container.querySelectorAll('button')].find(b => b.textContent === 'Next'))
    expect(active().cur).toBe(1)
    expect(timer()).toBeNull()
    later(10)
    expect(work()).toBeNull()
    click([...container.querySelectorAll('button')].find(b => b.textContent === 'Prev'))
    tap('Start set'); later(6)
    expect(active().timing.workAt).toBeTruthy()
    click(container.querySelector('.focus-next'))
    expect(active().timing.workAt).toBeUndefined()
    act(() => useUI.getState().startRest(30, 0))
    event({ type: 'next', fromEntryIdx: 1 }, 'live')
    expect(active().cur).toBe(0)
    expect(timer()).toBeTruthy()
  })

  it('in a superset: a countdown for the reps member starts no hold on the timed one', () => {
    mount([hold(2, { sg: 'a' }), reps(2, { sg: 'a' })])
    tap('Complete set')
    expect(active().cur).toBe(1)
    expect(timer()).toMatchObject({ kind: 'prep', forIdx: 1 })   // no rest inside the round
    tap('Next superset set')
    expect(active().cur).toBe(0)
    later(10)
    expect(work()).toBeNull()
    expect(doneOf(0)).toEqual([true, false])
  })

  it('inside a round, a hold gets its countdown only with the switch on', () => {
    for (const autoHold of [false, true]) {
      mount([reps(2, { sg: 'a' }), hold(2, { sg: 'a' })], { autoHold })
      tap('Complete set')
      expect(active().cur).toBe(1)
      expect(timer()?.kind).toBe(autoHold ? 'prep' : undefined)
      later(5)
      expect(!!work()).toBe(autoHold)
      act(() => { useUI.getState().stopWork(); useUI.getState().stopRest() })
    }
  })

  it('in another layout starts nothing', () => {
    mount([hold(2)])
    tap('Start set')
    act(() => useStore.getState().update(s => { s.active.workoutView = 'cards' }))
    later(10)
    expect(timer()).toBeNull()
    expect(work()).toBeNull()
  })
})

describe('an end nobody saw', () => {
  it('a rest over with the page hidden: the set counts from its end, with no countdown', () => {
    mount([reps(2)])
    tap('Complete set')
    show(false)
    later(100)
    expect(timer()?.kind).toBeUndefined()
    expect(active().timing.workAt).toBeUndefined()
    show(true)
    expect(timer()?.kind).toBeUndefined()
    expect(active().timing).toEqual({ restMs: 60_000, workAt: T0 + 60_000 })
  })

  it('and no hold starts, not even one counted down to', () => {
    for (const start of ['Complete set', 'Start set']) {
      mount([hold(2)], { autoHold: true })
      tap(start)
      show(false); later(100); show(true)
      later(10)
      expect(work()).toBeNull()
      act(() => useUI.getState().stopRest())
    }
  })

  it('a reload during the countdown carries it on, or begins the set where it ended', () => {
    for (const away of [2, 40]) {
      mount([hold(1), reps(1)], { active: { cur: 1 } })
      tap('Start set')
      const saved = localStorage.getItem('gym_rest')
      const started = Date.now()
      act(() => root.unmount())
      useUI.getState().stopRest()
      localStorage.setItem('gym_rest', saved)
      vi.setSystemTime(started + away * 1000)
      act(() => { restoreRest() })
      root = createRoot(container)
      renderIt()
      expect(!!timer()).toBe(away === 2)
      later(4)
      expect(active().timing).toEqual({ prepMs: 5000, workAt: started + 5000 })
    }
  })
})

describe('a tick heard of late', () => {
  it('from the Lock Screen, its rest long over: the set counts from the end of that rest', () => {
    for (const [e, workAt] of [[reps(2), T0 - 90_000], [hold(2), undefined]]) {
      mount([e], { restSec: 90, autoHold: true })
      event({ entryIdx: 0, setIdx: 0, at: Date.now() - 180_000 }, 'live')
      expect(timer()).toBeNull()
      expect(work()).toBeNull()
      expect(active().timing.workAt).toBe(workAt)
      expect(active().timing.restMs).toBe(90_000)
    }
  })

  it('from the watch: its times are those at the tick', () => {
    mount([reps(3)])
    tap('Complete set')
    later(40)
    event({ entryIdx: 0, setIdx: 1, at: T0 + 25_000 })
    expect(times(row(1))).toEqual({ tRest: 25 })
    expect(timer()).toMatchObject({ startedAt: T0 + 25_000, left: 60 })
    event({ entryIdx: 0, setIdx: 2, at: T0 + 10_000 })   // from before that rest
    expect(times(row(2))).toEqual({})
  })

  it('the rest that runs on inside a round counts from the tick, one begun after it stays', () => {
    const round = () => mount([reps(2, { sg: 'a' }), reps(2, { sg: 'a' })])
    round()
    act(() => useUI.getState().startRest(60, 1))
    later(30)
    event({ entryIdx: 0, setIdx: 0, at: T0 + 20_000 })
    expect(times(row(0))).toEqual({ tRest: 20 })
    expect(timer()).toMatchObject({ startedAt: T0 + 20_000, endsAt: T0 + 60_000 })
    act(() => useUI.getState().stopRest())
    round()
    const began = Date.now()
    act(() => useUI.getState().startRest(60, 1))
    later(30)
    for (const [setIdx, from] of [[0, 'live'], [1, 'watch']]) {
      event({ entryIdx: 0, setIdx, at: began - 5000 }, from)
      expect(times(row(setIdx))).toEqual({})
      expect(timer().startedAt).toBe(began)
    }
  })

  it('no countdown inside a round after a tick a minute old, nor on a hidden page', () => {
    const e = () => [reps(1, { sg: 'a' }), reps(1, { sg: 'a' })]
    mount(e())
    event({ entryIdx: 0, setIdx: 0, at: T0 - 60_000 })
    expect(active().cur).toBe(1)
    expect(timer()).toBeNull()
    mount(e())
    hidden = true
    event({ entryIdx: 0, setIdx: 0, at: T0 })
    expect(timer()).toBeNull()
    mount(e())
    hidden = false
    event({ entryIdx: 0, setIdx: 0, at: T0 - 2000 }, 'live')
    expect(timer()).toMatchObject({ kind: 'prep', left: 5 })   // not shortened like a rest
  })

  it('Skip rest on the Lock Screen ends the rest when it was tapped', () => {
    mount([reps(2)])
    tap('Complete set')
    later(50)
    event({ type: 'restSkip', at: T0 + 30_000 }, 'live')
    expect(timer()).toBeNull()
    expect(active().timing).toEqual({ restMs: 30_000, workAt: T0 + 30_000 })
  })
})

describe('a trip away from the workout screen', () => {
  const two = extra => [hold(1), hold(1, { id: '0464' }), ...(extra || [])]
  const leave = () => act(() => root.unmount())
  const back = () => { root = createRoot(container); renderIt() }
  const main = () => document.querySelector('.focus-dock-main')

  it('the last hold of an exercise ends on the screen that is back: on to the next one', () => {
    for (const restSec of [60, 0]) {
      mount(two(), { restSec, prepSec: 0 })
      tap('Start set'); later(10); leave(); later(5); back(); later(15)
      expect(work()).toBeNull()
      expect(row(0)).toMatchObject({ done: true, sec: 30 })
      expect(!!timer()).toBe(restSec > 0)
      expect(active().cur).toBe(1)
      expect(main().disabled).toBe(false)
    }
  })

  it('an exercise put in above after coming back: the hold still ticks its own set', () => {
    mount(two(), { prepSec: 0, active: { cur: 1 } })
    tap('Start set'); later(10); leave(); back()
    act(() => useStore.getState().update(s => { s.active.cur = 0 }))
    click([...container.querySelectorAll('button')].find(b => b.textContent === 'Add exercise'))
    const host = document.createElement('div'), sheet = createRoot(host)
    act(() => sheet.render(useUI.getState().sheets.at(-1).render(() => {})))
    click(host.querySelector('[aria-label^="Add"]'))
    act(() => sheet.unmount())
    expect(active().entries).toHaveLength(3)
    expect(work().owner).toMatchObject({ idx: 2, i: 0, id: '0464' })
    later(20)
    expect(work()).toBeNull()
    expect(row(0, 2)).toMatchObject({ done: true, sec: 30 })
    expect(doneOf(0)).toEqual([false])
  })

  it('a hold that ends while away ticks its set, starts its rest and leads on', () => {
    for (const restSec of [60, 0]) {
      mount(two(), { restSec, prepSec: 0 })
      tap('Start set'); later(10); leave(); later(20)
      expect(work()).toBeNull()
      expect(row(0)).toMatchObject({ done: true, sec: 30 })
      expect(!!timer()).toBe(restSec > 0)
      expect(active().cur).toBe(1)
      back()
      expect(main().disabled).toBe(false)
    }
  })
})

it('after a switch to Cards, a tick follows the Cards rules, not what Focus left behind', () => {
  mount([reps(1), reps(1, { id: '0464' })], { prepSec: 0, restSec: 0 })
  act(() => useStore.getState().update(s => { s.active.workoutView = 'cards' }))
  event({ entryIdx: 0, setIdx: 0, at: Date.now() })
  expect(doneOf()).toEqual([true])
  expect(active().cur).toBe(0)
})

describe('the exercise under way goes', () => {
  const lifting = entries => { mount(entries, { prepSec: 0, restSec: 0 }); tap('Start set'); later(100) }

  it('removed: the next one does not take its time', () => {
    lifting([reps(2), reps(2, { id: '0464' })])
    act(() => { removeActiveExercise(0) })
    later(20)
    tap('Complete set')
    expect(times(row(0))).toEqual({})
  })

  it('swapped: nor does its replacement', () => {
    lifting([reps(2)])
    act(() => { swapActiveWorkoutToBackup(0, '0047') })
    expect(active().entries[0].id).toBe('0047')
    later(20)
    tap('Complete set')
    expect(times(row(0))).toEqual({})
  })

  it('another one removed, below or above: the set under way goes on', () => {
    for (const gone of [1, 0]) {
      mount([reps(2), reps(2, { id: '0464' })], { prepSec: 0, restSec: 0, active: { cur: 1 - gone } })
      tap('Start set'); later(100)
      act(() => { removeActiveExercise(gone) })
      later(20)
      tap('Complete set')
      expect(times(row(0))).toEqual({ tWork: 120 })
    }
  })
})

describe('a running hold', () => {
  it('goes with its row on Remove set, unlogged, and stays for another one', () => {
    mount([hold(3)], { active: { workoutView: 'cards' }, wc: { setShortcuts: true } })
    const start = i => click(container.querySelectorAll('[aria-label="Start set"]')[i])
    const remove = () => click([...container.querySelectorAll('button')].find(b => b.textContent === 'Remove set'))
    start(2); later(5); remove()
    expect(work()).toBeNull()
    expect(active().entries[0].sets).toEqual(hold(2).sets)
    start(0); later(5); remove()
    expect(work()).toBeTruthy()
    act(() => useUI.getState().finishWorkEarly())
    expect(active().entries[0].sets).toHaveLength(1)
    expect(row(0)).toMatchObject({ done: true, sec: 5 })
  })

  it('stops unlogged when the progression settings build its rows again, and so does a countdown', () => {
    for (const prepSec of [0, 5]) {
      mount([hold(2)], { prepSec })
      tap('Start set'); later(3)
      expect(!!work()).toBe(prepSec === 0)
      tap('More')
      const host = document.createElement('div'), sheet = createRoot(host)
      act(() => sheet.render(useUI.getState().sheets.at(-1).render(() => {})))
      click([...host.querySelectorAll('.menu-item')].find(el => el.textContent.includes('Progression settings')))
      act(() => sheet.unmount())
      const [, opened, save] = exConfigSheet.mock.calls.at(-1)
      act(() => save({ ...opened, mode: 'time', sets: 3, sec: 40, warmupSets: 1 }))
      expect(work()).toBeNull()
      expect(timer()).toBeNull()
      later(10)
      expect(work()).toBeNull()
      expect(active().entries[0].sets.every(s => !s.done && s.sec !== 3)).toBe(true)
    }
  })
})
