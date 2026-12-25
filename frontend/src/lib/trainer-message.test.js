import { describe, expect, it } from 'vitest'
import { MESSAGE_MAX, messageOf, withMessage } from './trainer-message.js'
import { editCompletedSession, saveWorkoutEdit } from './session-edit.js'
import { completeBackfill } from './backfill.js'
import { mergeStates, stampChange, stampWorkout } from './sync-merge.js'

const workout = (more = {}) => ({
  id: 'w1', d: '2026-08-25', start: 1, end: 2, name: 'Push', vol: 500, prs: [],
  entries: [{ id: 'bench', sets: [{ w: 100, r: 5, done: true }] }], ...more,
})

describe('messageOf', () => {
  it('reads the text, and nothing from an odd shape', () => {
    expect(messageOf(workout({ toTrainer: { text: 'knee felt fine', at: 1 } }))).toBe('knee felt fine')
    for (const toTrainer of [undefined, null, 'x', {}, { text: 3 }, { text: '   ' }, { text: { a: 1 } }])
      expect(messageOf({ toTrainer })).toBe('')
    expect(messageOf(undefined)).toBe('')
  })
})

describe('withMessage', () => {
  it('trims, and cuts at 500', () => {
    expect(withMessage(workout(), '  sore  ', 7).toTrainer).toEqual({ text: 'sore', at: 7 })
    expect(MESSAGE_MAX).toBe(500)
    expect(withMessage(workout(), 'a'.repeat(600), 7).toTrainer.text).toHaveLength(500)
  })
  it('clearing removes it', () => {
    expect('toTrainer' in withMessage(workout({ toTrainer: { text: 'x', at: 1 } }), '  ', 7)).toBe(false)
  })
  it('keeps the time when the text did not change', () => {
    expect(withMessage(workout({ toTrainer: { text: 'x', at: 1 } }), ' x ', 7).toTrainer).toEqual({ text: 'x', at: 1 })
  })
})

describe('a message stays on its workout', () => {
  it('through an edit of the saved session', () => {
    const state = { workouts: [workout({ toTrainer: { text: 'x', at: 1 } })], exWeights: {}, active: null }
    editCompletedSession(state, 'w1')
    state.active.entries[0].sets[0].w = 105
    expect(saveWorkoutEdit(state, 9).toTrainer).toEqual({ text: 'x', at: 1 })
  })

  it('through logging that day again, stamped', () => {
    const old = workout({ toTrainer: { text: 'x', at: 1 } })
    const next = workout({ id: 'w2' })
    const [saved] = completeBackfill([old], { backfill: { replaceId: 'w1' } }, next, 9)
    expect(saved.toTrainer).toEqual({ text: 'x', at: 1 })
    expect(saved.toTrainer).not.toBe(old.toTrainer)
    expect(saved._ts).toBe(9)
  })

  it('also when the new record already holds the old note', () => {
    const old = workout({ note: 'knee', toTrainer: { text: 'x', at: 1 } })
    const [saved] = completeBackfill([old], { backfill: { replaceId: 'w1' } }, workout({ id: 'w2', note: 'knee, again' }), 9)
    expect(saved.toTrainer).toEqual({ text: 'x', at: 1 })
    expect(saved._ts).toBe(9)
  })

  it('but a message already on the new record wins', () => {
    const old = workout({ toTrainer: { text: 'old', at: 1 } })
    const next = workout({ id: 'w2', toTrainer: { text: 'new', at: 5 } })
    expect(completeBackfill([old], { backfill: { replaceId: 'w1' } }, next, 9)[0].toTrainer.text).toBe('new')
  })
})

describe('a message through a sync conflict', () => {
  // One device's copy after a change, stamped the way the store does it.
  const changed = (base, at, edit) => {
    const next = structuredClone(base)
    edit(next.workouts[0])
    stampWorkout(next.workouts[0], at)
    next._ts = stampChange(base, next, at)
    return next
  }
  const both = (a, b) => [mergeStates(a, b), mergeStates(b, a)].map(m => m.workouts[0])

  it('is kept against a later edit of another field', () => {
    const base = { workouts: [workout()], _ts: 1 }
    const a = changed(base, 10, w => withMessage(w, 'sore', 10))
    const b = changed(base, 20, w => { w.note = 'mine' })
    for (const w of both(a, b)) {
      expect(w.toTrainer).toEqual({ text: 'sore', at: 10 })
      expect(w.note).toBe('mine')
    }
  })

  it('stays removed against a later edit of another field', () => {
    const base = { workouts: [workout({ toTrainer: { text: 'sore', at: 1 } })], _ts: 1 }
    const a = changed(base, 10, w => withMessage(w, '', 10))
    const b = changed(base, 20, w => { w.note = 'mine' })
    for (const w of both(a, b)) {
      expect(w.toTrainer).toBeUndefined()
      expect(w.note).toBe('mine')
    }
  })
})
