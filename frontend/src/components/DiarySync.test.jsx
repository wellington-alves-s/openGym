// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEF, useStore } from '../store/useStore.js'

const calls = []
let waiting = 0
vi.mock('../lib/diary-session.js', () => ({
  diarySession: uid => ({ flush: async () => { calls.push('flush ' + uid) }, load: async () => { calls.push('load ' + uid) } }),
  diaryPending: () => waiting,
  flushDiary: async uid => { calls.push('retry ' + uid) },
}))
vi.mock('../lib/trainer-api.js', () => ({
  studentDietRev: vi.fn(async () => ({ v: null })), studentDiet: vi.fn(),
  studentRxRev: vi.fn(async () => ({ v: null })), studentRx: vi.fn(), listStudents: vi.fn(async () => []), getEngagement: vi.fn(async () => ({ students: [] })),
}))
vi.mock('../lib/api.js', async importOriginal => ({
  ...await importOriginal(), api: vi.fn(() => Promise.resolve({})), beacon: vi.fn()
}))
const { default: DiarySync } = await import('./DiarySync.jsx')
const { default: App } = await import('../App.jsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let host, root, original
const visibility = value => Object.defineProperty(document, 'visibilityState', { value, configurable: true })

beforeEach(() => {
  original = useStore.getState()
  calls.length = 0
  waiting = 0
  host = document.createElement('div')
  root = createRoot(host)
  useStore.setState({ user: { id: 'u1', role: 'student' } })
})
afterEach(() => {
  act(() => root.unmount())
  useStore.setState(original)
})

describe('DiarySync', () => {
  it('sends and loads on mount, when the tab comes back and on online, and not after unmount', async () => {
    await act(async () => root.render(<DiarySync />))
    expect(calls).toEqual(['flush u1', 'load u1'])
    visibility('hidden')
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(calls).toHaveLength(2)
    visibility('visible')
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(calls).toHaveLength(6)
    await act(async () => useStore.setState({ user: { id: 'u2', role: 'student' } }))
    expect(calls.slice(6)).toEqual(['flush u2', 'load u2'])
    act(() => root.unmount())
    root = createRoot(host)
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(calls).toHaveLength(8)
  })

  it('sends what waits each time the workouts are synced, without reading the diary again', async () => {
    await act(async () => root.render(<DiarySync />))
    const synced = at => act(async () => useStore.setState(s => ({ sync: { ...s.sync, lastSynced: at } })))
    await synced(1)
    expect(calls).toEqual(['flush u1', 'load u1'])
    waiting = 1
    await synced(2)
    expect(calls.slice(2)).toEqual(['retry u1'])
  })

  it('is mounted for a student, with or without a trainer, and for nobody else', async () => {
    window.scrollTo = vi.fn()
    location.hash = '#/home'
    useStore.setState({ S: structuredClone(DEF), user: { id: 's1', name: 'Ana', role: 'student', trainer: { name: 'Rui' } }, ready: true, boot: vi.fn() })
    await act(async () => root.render(<App />))
    await act(async () => useStore.setState({ user: { id: 's2', name: 'Bia', role: 'student' } }))
    await act(async () => useStore.setState({ user: { id: 'u3', name: 'C' } }))
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(calls).toEqual(['flush s1', 'load s1', 'flush s2', 'load s2'])
  })
})
