// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'

const calls = []
vi.mock('../lib/diary-session.js', () => ({
  diarySession: uid => ({ flush: async () => { calls.push('flush ' + uid) }, load: async () => { calls.push('load ' + uid) } }),
}))
const { default: DiarySync } = await import('./DiarySync.jsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let host, root, original
const visibility = value => Object.defineProperty(document, 'visibilityState', { value, configurable: true })

beforeEach(() => {
  original = useStore.getState()
  calls.length = 0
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
})
