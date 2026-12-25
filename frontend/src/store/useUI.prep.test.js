// @vitest-environment happy-dom
// The countdown before a set (kind 'prep') runs on the rest timer but is no rest: nothing announces
// its end outside the app. And every countdown that ends by itself or is skipped says so in
// `restOver`, with when it began and ended; one that is just taken away says nothing.
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({ ok: true })) }))
vi.mock('../lib/sound.js', () => ({ beep: vi.fn(), chime: vi.fn(), vibrate: vi.fn(), alertBuzz: vi.fn() }))

import { api } from '../lib/api.js'
import { alertBuzz, beep, chime } from '../lib/sound.js'
import { useUI, restoreRest, REST_KEY } from './useUI.js'
import { useStore } from './useStore.js'

const ui = () => useUI.getState()
const pushes = () => api.mock.calls.filter(([p]) => p === '/api/push/rest-timer')

let original
beforeEach(() => {
  vi.useFakeTimers()
  original = { S: useStore.getState().S, user: useStore.getState().user }
  useStore.setState({ S: { ...original.S, sound: true, timerFlash: true, active: { id: 'a', entries: [] } }, user: { id: 'u1' } })
  useUI.setState({ timer: null, work: null, restOver: null, toastMsg: '', timerFlashId: 0 })
  localStorage.clear()
  for (const f of [api, beep, chime, alertBuzz]) f.mockClear()
})
afterEach(() => {
  ui().stopRest()
  ui().stopWork()
  useStore.setState(original)
  vi.useRealTimers()
})

describe('the prep countdown', () => {
  it('ends quietly and says when', () => {
    const t0 = Date.now()
    ui().startRest(5, 0, { kind: 'prep' })
    expect(ui().timer).toMatchObject({ kind: 'prep', startedAt: t0, left: 5 })
    vi.advanceTimersByTime(6000)
    expect(pushes()).toEqual([])
    expect(ui().timer).toBeNull()
    expect(ui().restOver).toEqual({ kind: 'prep', forIdx: 0, startedAt: t0, at: t0 + 5000 })
    expect(ui().toastMsg).toBe('')
    expect(beep).toHaveBeenCalledTimes(3)
    expect(chime).toHaveBeenCalledTimes(1)
    expect(alertBuzz).toHaveBeenCalledTimes(1)
    expect(ui().timerFlashId).toBe(1)
  })

  it('stays a prep countdown, with no push, through pause, resume and added time', () => {
    const t0 = Date.now()
    ui().startRest(15, 0, { kind: 'prep' })
    vi.advanceTimersByTime(2000)
    ui().pauseRest()
    vi.advanceTimersByTime(3000)
    ui().resumeRest()
    ui().addRest(15)
    expect(ui().timer).toMatchObject({ kind: 'prep', startedAt: t0, left: 28 })
    expect(pushes()).toEqual([])
  })

  it('comes back from a reload, running or held', () => {
    ui().startRest(15, 0, { kind: 'prep' })
    const { startedAt } = ui().timer
    const saved = localStorage.getItem(REST_KEY)
    vi.advanceTimersByTime(4000)
    useUI.setState({ timer: null })
    localStorage.setItem(REST_KEY, saved)
    expect(restoreRest()).toBe(true)
    expect(ui().timer).toMatchObject({ kind: 'prep', startedAt, left: 11 })
    ui().pauseRest()
    const held = localStorage.getItem(REST_KEY)
    useUI.setState({ timer: null })
    localStorage.setItem(REST_KEY, held)
    expect(restoreRest()).toBe(true)
    expect(ui().timer).toMatchObject({ kind: 'prep', startedAt, left: 11, paused: true })
    expect(pushes()).toEqual([])
  })
})

describe('restOver', () => {
  it('comes with Ready when a rest runs out, and once only', () => {
    const t0 = Date.now()
    ui().startRest(2, 3)
    vi.advanceTimersByTime(2000)
    expect(ui().timer).toMatchObject({ ready: true, startedAt: t0 })
    const over = ui().restOver
    expect(over).toEqual({ at: t0 + 2000, startedAt: t0, forIdx: 3, kind: undefined })
    vi.advanceTimersByTime(5000)
    ui().skipRest()   // Dismiss
    expect(ui().timer).toBeNull()
    expect(ui().restOver).toBe(over)
  })

  it('gives the end of a rest that ran out while the page was frozen, not the moment it woke', () => {
    ui().startRest(60, 0)
    const { endsAt } = ui().timer
    vi.setSystemTime(endsAt + 40_000)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(ui().restOver.at).toBe(endsAt)
  })

  it('names a switch-sides pause', () => {
    ui().startRest(1, 0, { kind: 'switch' })
    vi.advanceTimersByTime(1000)
    expect(ui().restOver).toMatchObject({ kind: 'switch', forIdx: 0 })
  })

  it('comes on skip but not when the rest is just removed or replaced', () => {
    ui().startRest(90, 0)
    ui().stopRest()
    ui().startRest(90, 0)
    ui().startRest(60, 1)
    expect(ui().restOver).toBeNull()
    ui().addRest(-120)
    const first = ui().restOver
    expect(first).toMatchObject({ forIdx: 1, at: Date.now() })
    expect(ui().timer).toBeNull()
    ui().startRest(90, 1)
    ui().pauseRest()   // a held rest is skipped like a running one
    ui().skipRest()
    expect(ui().restOver).not.toBe(first)
  })

  it('comes when a hold starts over the rest', () => {
    ui().startRest(90, 2)
    vi.advanceTimersByTime(5000)
    ui().startWork(30, 'Plank', vi.fn())
    expect(ui().timer).toBeNull()
    expect(ui().restOver).toMatchObject({ forIdx: 2, at: Date.now() })
  })

  it('reports a rest that ran out while the app was closed', () => {
    const endsAt = Date.now() - 30_000
    const saved = { endsAt, startedAt: endsAt - 95_000, total: 90, forIdx: 1, kind: null, paused: false, left: 90 }
    localStorage.setItem(REST_KEY, JSON.stringify(saved))
    expect(restoreRest()).toBe(false)
    expect(ui().timer).toBeNull()
    expect(ui().restOver).toMatchObject({ at: endsAt, startedAt: endsAt - 95_000, forIdx: 1 })
    expect(localStorage.getItem(REST_KEY)).toBeNull()

    // no session running: nothing to tell
    useUI.setState({ restOver: null })
    useStore.setState({ S: { ...useStore.getState().S, active: null } })
    localStorage.setItem(REST_KEY, JSON.stringify(saved))
    restoreRest()
    expect(ui().restOver).toBeNull()
  })
})

describe('when a rest began', () => {
  it('survives pause, resume, added time and the notification moving it', () => {
    const t0 = Date.now()
    ui().startRest(90, 0)
    vi.advanceTimersByTime(10_000)
    ui().pauseRest()
    vi.advanceTimersByTime(10_000)
    ui().resumeRest()
    ui().addRest(15)
    ui().followNativeRest({ endsAt: Date.now() + 50_000, left: 50, total: 105, paused: false })
    expect(ui().timer.startedAt).toBe(t0)
    ui().followNativeRest({ endsAt: 0, left: 50, total: 105, paused: true })
    expect(ui().timer.startedAt).toBe(t0)
  })

  it('is now when the notification reopens a finished one, so the old rest is not counted twice', () => {
    ui().startRest(1, 0)
    vi.advanceTimersByTime(20_000)
    expect(ui().timer.ready).toBe(true)
    ui().followNativeRest({ endsAt: Date.now() + 15_000, left: 15, total: 16, paused: false })
    expect(ui().timer.startedAt).toBe(Date.now())
  })

  it('is worked out for a rest saved by an older version', () => {
    const endsAt = Date.now() + 40_000
    localStorage.setItem(REST_KEY, JSON.stringify({ endsAt, total: 90, forIdx: 1, paused: false, left: 50 }))
    restoreRest()
    expect(ui().timer.startedAt).toBe(endsAt - 90_000)

    // held from the Android notification, which sends no end: now, not 1969
    useUI.setState({ timer: null })
    localStorage.setItem(REST_KEY, JSON.stringify({ endsAt: 0, total: 90, forIdx: 1, paused: true, left: 33 }))
    restoreRest()
    expect(ui().timer).toMatchObject({ left: 33, paused: true, startedAt: Date.now() })
  })

  it('backdateRest moves it and leaves the countdown as it is, kept across a reload', () => {
    ui().startRest(90, 0)
    const { endsAt } = ui().timer
    const at = Date.now() - 20_000
    ui().backdateRest(at)
    expect(ui().timer).toMatchObject({ startedAt: at, endsAt, left: 90 })
    expect(JSON.parse(localStorage.getItem(REST_KEY)).startedAt).toBe(at)
  })

  it('backdateRest leaves a prep countdown and a finished rest alone', () => {
    ui().backdateRest(1)
    expect(ui().timer).toBeNull()
    ui().startRest(5, 0, { kind: 'prep' })
    const prep = ui().timer
    ui().backdateRest(Date.now() - 20_000)
    expect(ui().timer).toBe(prep)
    ui().startRest(1, 0)
    vi.advanceTimersByTime(1000)
    const ready = ui().timer
    ui().backdateRest(Date.now() - 20_000)
    expect(ui().timer).toBe(ready)
  })

  it('restCounted starts it over from now', () => {
    ui().startRest(90, 0)
    const { endsAt } = ui().timer
    vi.advanceTimersByTime(30_000)
    ui().restCounted()
    expect(ui().timer).toMatchObject({ startedAt: Date.now(), endsAt, left: 60 })
  })

  it('ends a rest heard of late at its real end', () => {
    const now = Date.now()
    ui().startRest(90, 0)
    ui().backdateRest(now - 180_000)
    ui().endRest(now - 90_000)
    expect(ui().timer).toBeNull()
    expect(ui().restOver).toMatchObject({ startedAt: now - 180_000, at: now - 90_000 })
  })
})
