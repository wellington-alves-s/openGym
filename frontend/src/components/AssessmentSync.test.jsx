// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEF, useStore } from '../store/useStore.js'

const refresh = vi.fn(async () => {})
vi.mock('../lib/assessment-sync.js', () => ({ refreshAssessments: (...a) => refresh(...a) }))
vi.mock('../lib/api.js', async importOriginal => ({
  ...await importOriginal(), api: vi.fn(() => Promise.resolve({})), beacon: vi.fn()
}))
const { default: AssessmentSync } = await import('./AssessmentSync.jsx')
const { default: App } = await import('../App.jsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let host, root, original

const ANA = { id: 'u1', name: 'Ana', role: 'student', trainer: { name: 'Rui' } }
const visibility = value => Object.defineProperty(document, 'visibilityState', { value, configurable: true })
const event = (target, name) => act(async () => { target.dispatchEvent(new Event(name)) })

beforeEach(() => {
  original = useStore.getState()
  refresh.mockClear()
  window.scrollTo = vi.fn()
  location.hash = '#/home'
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  useStore.setState({ S: structuredClone(DEF), user: ANA, ready: true, boot: vi.fn() })
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useStore.setState(original)
  visibility('visible')
  localStorage.clear()
})

describe('AssessmentSync', () => {
  it('refreshes on mount, when the tab comes back and on online, for the account signed in', async () => {
    await act(async () => root.render(<AssessmentSync />))
    visibility('hidden')
    await event(document, 'visibilitychange')
    expect(refresh.mock.calls).toEqual([['u1']])
    visibility('visible')
    await event(document, 'visibilitychange')
    await event(window, 'online')
    expect(refresh).toHaveBeenCalledTimes(3)
    await act(async () => useStore.setState({ user: { ...ANA, id: 'u2' } }))
    expect(refresh).toHaveBeenLastCalledWith('u2')
    act(() => root.unmount())
    root = createRoot(host)
    await event(window, 'online')
    expect(refresh).toHaveBeenCalledTimes(4)
  })

  it('is mounted for a student, with or without a trainer, and for nobody else', async () => {
    await act(async () => root.render(<App />))
    expect(refresh).toHaveBeenCalledTimes(1)
    await act(async () => useStore.setState({ user: { id: 'u3', name: 'C', role: 'student' } }))
    expect(refresh).toHaveBeenCalledTimes(2)
    await act(async () => useStore.setState({ user: { id: 'u4', name: 'D' } }))
    await event(window, 'online')
    expect(refresh).toHaveBeenCalledTimes(2)
  })
})
