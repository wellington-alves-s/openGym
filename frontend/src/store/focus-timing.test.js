// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from './useStore.js'
import { useUI } from './useUI.js'

vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})), beacon: vi.fn(), appBase: () => '/' }))

const over = (at, kind) => ({ kind, startedAt: at - 30_000, at, forIdx: 0 })
const timing = () => useStore.getState().S.active?.timing
const session = (extra = {}) => useStore.setState({ user: null, S: { ...useStore.getState().S, active: { id: 'w', cur: 0, workoutView: 'focus', entries: [], ...extra } } })

beforeEach(() => { useUI.setState({ restOver: null }) })

describe('the time of a countdown', () => {
  it('goes to the running session: one that ended before, then each new one', async () => {
    session()
    // Loaded only here: what it does on load is the first half of this test.
    useUI.setState({ restOver: over(100_000) })
    await import('./focus-timing.js')
    expect(timing()).toEqual({ restMs: 30_000, over: { kind: 'rest', at: 100_000 } })
    useUI.setState({ toastMsg: 'x' })
    useUI.setState({ restOver: over(140_000, 'prep') })
    expect(timing()).toEqual({ restMs: 30_000, prepMs: 30_000, over: { kind: 'prep', at: 140_000 } })
    useUI.setState({ restOver: null })
    expect(timing().restMs).toBe(30_000)
  })

  it('is measured in a live Focus session only', async () => {
    await import('./focus-timing.js')
    for (const extra of [{ workoutView: 'cards' }, { workoutView: undefined }, { backfill: {} }, { editingWorkoutId: 'x' }]) {
      session(extra)
      useUI.setState({ restOver: over(100_000) })
      expect(timing()).toBeUndefined()
    }
    useStore.setState({ S: { ...useStore.getState().S, active: null } })
    useUI.setState({ restOver: over(1) })
    expect(useStore.getState().S.active).toBeNull()
  })

  it('follows the saved layout when the session has none of its own', async () => {
    await import('./focus-timing.js')
    session({ workoutView: undefined })
    useStore.setState({ S: { ...useStore.getState().S, workoutView: 'focus' } })
    useUI.setState({ restOver: over(100_000) })
    expect(timing().restMs).toBe(30_000)
  })
})
