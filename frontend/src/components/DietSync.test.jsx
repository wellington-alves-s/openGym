// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'

const rev = vi.fn()
const diet = vi.fn()
vi.mock('../lib/trainer-api.js', () => ({
  studentDietRev: (...a) => rev(...a), studentDiet: (...a) => diet(...a),
  studentRxRev: vi.fn(async () => ({ v: null })), studentRx: vi.fn(), listStudents: vi.fn(async () => []), getEngagement: vi.fn(async () => ({ students: [] })),
}))
vi.mock('../lib/api.js', async importOriginal => ({
  ...await importOriginal(), api: vi.fn(() => Promise.resolve({})), beacon: vi.fn()
}))
const { default: DietSync } = await import('./DietSync.jsx')
const { default: App } = await import('../App.jsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let host, root, original

const PLAN = { until: null, note: '', menus: [{ id: 'a', name: 'Day', meals: [] }] }
const answer = v => ({ v, at: 1, note: '', plan: PLAN })
const ANA = { id: 'u1', name: 'Ana', role: 'student', trainer: { name: 'Rui' } }
const BIA = { id: 'u2', name: 'Bia', role: 'student', trainer: { name: 'Rui' } }
const stored = uid => localStorage.getItem('gym_diet_v1:' + uid)
const toast = vi.fn()

beforeEach(() => {
  original = useStore.getState()
  rev.mockReset(); diet.mockReset(); toast.mockReset()
  rev.mockResolvedValue({ v: null })
  window.scrollTo = vi.fn()
  location.hash = '#/home'
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  useStore.setState({ S: structuredClone(DEF), user: ANA, ready: true, boot: vi.fn() })
  useUI.setState({ toast })
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useStore.setState(original)
  localStorage.clear()
})

const mount = () => act(async () => root.render(<DietSync />))
const visibility = value => Object.defineProperty(document, 'visibilityState', { value, configurable: true })

describe('DietSync', () => {
  it('asks on mount, when the tab comes back and on online, and not after unmount', async () => {
    await mount()
    visibility('hidden')
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(rev).toHaveBeenCalledTimes(1)
    visibility('visible')
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(rev).toHaveBeenCalledTimes(3)
    act(() => root.unmount())
    root = createRoot(host)
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(rev).toHaveBeenCalledTimes(3)
  })

  it('keeps a new plan under the account and says so once', async () => {
    rev.mockResolvedValue({ v: 2 })
    diet.mockResolvedValue(answer(2))
    await mount()
    expect(JSON.parse(stored('u1')).v).toBe(2)
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(diet).toHaveBeenCalledTimes(1)
    expect(toast.mock.calls).toEqual([['Your trainer updated your diet plan']])
  })

  it('drops an answer that lands after another account signed in, and syncs that one', async () => {
    let done
    rev.mockResolvedValueOnce({ v: 2 }).mockResolvedValue({ v: null })
    diet.mockReturnValue(new Promise(r => { done = r }))
    await mount()
    await act(async () => useStore.setState({ user: BIA }))
    expect(rev).toHaveBeenCalledTimes(2)   // the new account is asked for at once
    await act(async () => done(answer(2)))
    expect(stored('u1')).toBeNull()
    expect(stored('u2')).toBeNull()
    expect(toast).not.toHaveBeenCalled()
  })

  it('drops an answer that lands after another tab took the browser over', async () => {
    let done
    localStorage.setItem('gym_owner', 'u1')
    rev.mockResolvedValue({ v: 2 })
    diet.mockReturnValue(new Promise(r => { done = r }))
    await mount()
    localStorage.setItem('gym_owner', 'u2')
    await act(async () => done(answer(2)))
    expect(stored('u1')).toBeNull()
    expect(toast).not.toHaveBeenCalled()
  })

  it('is mounted for a student, with or without a trainer, and for nobody else', async () => {
    await act(async () => root.render(<App />))
    expect(rev).toHaveBeenCalledTimes(1)
    await act(async () => useStore.setState({ user: { id: 'u3', name: 'C', role: 'student' } }))
    expect(rev).toHaveBeenCalledTimes(2)
    await act(async () => useStore.setState({ user: { id: 'u4', name: 'D' } }))
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(rev).toHaveBeenCalledTimes(2)
  })
})
