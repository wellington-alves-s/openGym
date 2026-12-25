// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { workoutDetailSheet, finishWorkoutNow } from '../sheets.jsx'
import { TrainerMessageField } from './TrainerMessage.jsx'

vi.mock('../lib/sound.js', () => ({ beep: vi.fn(), vibrate: vi.fn(), unlock: vi.fn() }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const LABEL = 'Message to your trainer'
// Linked on 10 March 2026 at 15:00, local time.
const since = new Date(2026, 2, 10, 15).getTime()
const student = { id: 'u1', name: 'Ana', role: 'student', trainer: { name: 'Rui', since } }
const workout = (more = {}) => ({
  id: 'w1', d: '2026-03-12', start: new Date(2026, 2, 12, 18).getTime(), end: new Date(2026, 2, 12, 19).getTime(),
  name: 'Push', vol: 500, prs: [], entries: [{ id: '0025', sets: [{ w: 100, r: 5, done: true }] }], ...more,
})

let roots = []
function render(node) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(<MemoryRouter>{node}</MemoryRouter>))
  roots.push(root)
  return host
}
const renderSheet = () => {
  const sheet = useUI.getState().sheets.at(-1)
  return render(sheet.render(() => useUI.getState().closeSheet(sheet.id)))
}
const unmountAll = () => act(() => { roots.splice(0).forEach(r => r.unmount()) })
const field = host => host.querySelector(`textarea[aria-label="${LABEL}"]`)
const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const load = (user, workouts, more = {}) => useStore.setState({ S: { ...structuredClone(DEF), workouts, ...more }, user })
const stored = () => useStore.getState().S.workouts[0]

beforeEach(() => {
  useUI.setState({ sheets: [] })
  document.body.innerHTML = ''
})
afterEach(() => {
  unmountAll()
  useStore.setState({ user: null })
})

describe('TrainerMessageField', () => {
  it('is absent for an account without a trainer, wrapper included', () => {
    load({ id: 'u1', name: 'Ana' }, [workout()])
    expect(render(<TrainerMessageField w={stored()} />).innerHTML).toBe('')
    load(null, [workout()])
    expect(render(<TrainerMessageField w={stored()} />).innerHTML).toBe('')
  })

  it('is absent before the day of the link, and there on that day even earlier in it', () => {
    load(student, [workout()])
    expect(field(render(<TrainerMessageField w={workout({ d: '2026-03-09' })} />))).toBeNull()
    const sameDay = workout({ d: '2026-03-10', start: new Date(2026, 2, 10, 7).getTime() })
    expect(field(render(<TrainerMessageField w={sameDay} />))).not.toBeNull()
  })

  it('is absent when the link has no time, since the trainer would get nothing', () => {
    load({ ...student, trainer: { name: 'Rui', since: null } }, [workout()])
    expect(field(render(<TrainerMessageField w={stored()} />))).toBeNull()
  })

  it('keeps a typed message on the stored workout after unmount', () => {
    load(student, [workout()])
    const host = render(<TrainerMessageField w={stored()} />)
    type(field(host), '  knee felt fine ')
    unmountAll()
    expect(stored().toTrainer).toMatchObject({ text: 'knee felt fine' })
    expect(stored().toTrainer.at).toBeGreaterThan(0)
    expect(stored()._ts).toBeGreaterThan(0)
  })

  it('removes a cleared message', () => {
    load(student, [workout({ toTrainer: { text: 'old', at: 1 } })])
    const host = render(<TrainerMessageField w={stored()} />)
    type(field(host), ' ')
    unmountAll()
    expect('toTrainer' in stored()).toBe(false)
  })

  it('leaves a message alone that was not typed in here', () => {
    load(student, [workout()])
    render(<TrainerMessageField w={stored()} />)
    act(() => useStore.setState(s => ({ S: { ...s.S, workouts: [workout({ toTrainer: { text: 'synced', at: 5 } })] } })))
    unmountAll()
    expect(stored().toTrainer).toEqual({ text: 'synced', at: 5 })
  })
})

describe('where the field shows', () => {
  it('in the workout detail, above the session note', () => {
    load(student, [workout()])
    workoutDetailSheet(stored())
    const areas = [...renderSheet().querySelectorAll('textarea')].map(el => el.getAttribute('aria-label'))
    expect(areas).toEqual([LABEL, 'Session note'])
  })

  it('in the finish summary, above the session note', () => {
    const active = { id: 'a1', d: '2026-03-12', start: Date.now(), name: 'Push', entries: workout().entries }
    load(student, [], { active })
    act(() => finishWorkoutNow())
    const areas = [...renderSheet().querySelectorAll('textarea')].map(el => el.getAttribute('aria-label'))
    expect(areas).toEqual([LABEL, 'Session note'])
  })
})
