// @vitest-environment happy-dom
// "Statistics" on the exercise settings of an own routine: the exercise sheet opens over them, and
// nothing on it may drop what is typed there and not saved yet.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RoutineEdit from './RoutineEdit.jsx'
import Modals from '../components/Modals.jsx'
import { exerciseHistorySheet } from '../sheets.jsx'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { WorkspaceContext, createWorkspaceStore } from '../lib/workspace.js'
import { registerCustom } from '../lib/exercises.js'
import { setNav } from '../lib/nav.js'

vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }))
vi.mock('../components/Media.jsx', () => ({ default: () => null, Thumb: () => null }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const BENCH = '0025'
const MINE = { id: 'cx1', n: 'My press', bp: 'chest', eq: 'barbell', tg: 'pectorals' }
const slot = id => ({ id, sets: 3, reps: 8, weight: 40, mode: 'reps' })
let root, host, go

function mount({ trainer = false, ex = [slot(BENCH), slot(MINE.id)] } = {}) {
  const S = { ...structuredClone(DEF), unit: 'kg', customEx: [MINE], routines: [{ id: 'own', name: 'Mine', emoji: 'dumbbell', ex }] }
  registerCustom(S.customEx)
  useStore.setState({ S, user: null })
  const ws = trainer && createWorkspaceStore(S, { unit: 'kg', week: {}, routines: S.routines }, { backTo: '/trainer' })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root.render(<WorkspaceContext.Provider value={ws || null}>
    <MemoryRouter initialEntries={['/plan/r/own']}><Routes><Route path="/plan/r/:id" element={<RoutineEdit />} /></Routes></MemoryRouter>
    <Modals />
  </WorkspaceContext.Provider>))
}
const sheets = () => [...host.querySelectorAll('.sheet')]
const top = () => sheets().at(-1)
const button = (el, text) => [...el.querySelectorAll('button')].find(b => b.textContent.trim() === text)
const click = el => act(() => el.click())
const openRow = i => click(host.querySelectorAll('.item-open')[i])
const weight = () => [...sheets()[0].querySelectorAll('.stp-w')].find(w => w.querySelector('.stp-l')?.textContent === 'Weight (kg)').querySelector('input.num')
function type(el, value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(() => {
  localStorage.clear()
  useUI.setState({ sheets: [] })
  go = vi.spyOn(history, 'go').mockImplementation(() => {})
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  go.mockRestore()
  useUI.setState({ sheets: [] })
  registerCustom([])
})

describe('Statistics on a routine\'s exercise settings', () => {
  it('is there for the own routine and not for a trainer editor', () => {
    mount()
    openRow(0)
    expect(button(top(), 'Statistics')).toBeTruthy()
    act(() => { root.unmount(); host.remove(); useUI.setState({ sheets: [] }) })
    mount({ trainer: true })
    openRow(0)
    expect(button(top(), 'Save')).toBeTruthy()
    expect(button(top(), 'Statistics')).toBeUndefined()
  })

  it('opens the exercise sheet over the settings and keeps what was typed', () => {
    mount()
    openRow(0)
    act(() => type(weight(), '55'))
    click(button(top(), 'Statistics'))
    expect(sheets()).toHaveLength(2)
    expect(top().querySelector('.ex-tabs [aria-pressed="true"]').textContent).toBe('Statistics')
    act(() => useUI.getState().closeSheet(useUI.getState().sheets.at(-1).id))
    expect(sheets()).toHaveLength(1)
    expect(weight().value).toBe('55')
    click(button(top(), 'Save'))
    expect(useStore.getState().S.routines[0].ex[0]).toMatchObject({ id: BENCH, weight: 55 })
  })

  it('adds it to a new routine without leaving the settings', () => {
    const went = vi.fn()
    setNav(went)
    mount()
    openRow(1)
    act(() => type(weight(), '55'))
    click(button(top(), 'Statistics'))
    click(button(top(), 'Add to my plan'))
    click([...top().querySelectorAll('.item')].at(-1))
    click(button(top(), 'Add to routine'))
    setNav(() => {})
    const routines = () => useStore.getState().S.routines
    expect(went).not.toHaveBeenCalled()
    expect(routines()[1].ex.map(e => e.id)).toEqual([MINE.id])
    expect(sheets()).toHaveLength(2)
    expect(top().querySelector('.ex-tabs')).toBeTruthy()
    act(() => useUI.getState().closeSheet(useUI.getState().sheets.at(-1).id))
    expect(weight().value).toBe('55')
    click(button(top(), 'Save'))
    expect(routines()[0].ex[0]).toEqual(slot(BENCH))
    expect(routines()[0].ex[1]).toMatchObject({ id: MINE.id, weight: 55 })
    expect(routines()[1].ex[0].weight).not.toBe(55)
  })

  it('offers no past workout there, which would close the settings', () => {
    mount()
    openRow(0)
    click(button(top(), 'Statistics'))
    click(button(top(), 'History'))
    expect(top().textContent).toContain('History is empty')
    expect(button(top(), 'Log a past workout')).toBeUndefined()
  })

  // Deleting it would take the slot out from under the open settings, and Save would then write
  // over the next exercise. The settings have their own button for it, which closes them first.
  it('offers no edit or delete of an own exercise there, only when opened elsewhere', () => {
    mount()
    openRow(1)
    click(button(top(), 'Statistics'))
    click(button(top(), 'Instructions'))
    expect(top().textContent).toContain('Target muscles')
    expect(button(top(), 'Delete')).toBeUndefined()
    act(() => { exerciseHistorySheet(MINE.id, 'howto') })
    expect(button(top(), 'Edit')).toBeTruthy()
    expect(button(top(), 'Delete')).toBeTruthy()
  })
})

// "Add to my plan" opens a second settings sheet, and its "Edit or delete this exercise" can still
// take the slot out from under the first one.
describe('settings left open on a slot whose exercise was deleted', () => {
  const plan = () => useStore.getState().S.routines[0].ex
  const deleteMine = () => {
    click(button(top(), 'Statistics'))
    click(button(top(), 'Add to my plan'))
    click([...top().querySelectorAll('.item')].find(x => x.textContent.includes('Mine')))
    click(button(top(), 'Edit or delete this exercise'))
    click(button(top(), 'Delete exercise'))
    click(button(host.querySelector('.center'), 'Delete'))
    act(() => useUI.getState().closeSheet(useUI.getState().sheets.at(-1).id))
    expect(sheets()).toHaveLength(1)
  }
  const next = { ...slot('0289'), sets: 5, reps: 12, weight: 20, note: 'slow' }

  it.each(['Save', 'Remove from routine'])('%s leaves the next exercise alone', name => {
    mount({ ex: [slot(BENCH), slot(MINE.id), next] })
    openRow(1)
    deleteMine()
    click(button(top(), name))
    expect(plan()).toEqual([slot(BENCH), next])
  })

  it.each(['Save', 'Remove from routine'])('%s does nothing when it was the last slot', name => {
    mount()
    openRow(1)
    deleteMine()
    const threw = vi.fn(e => e.preventDefault())   // React reports a handler's error on the window
    window.addEventListener('error', threw)
    click(button(top(), name))
    window.removeEventListener('error', threw)
    expect(threw).not.toHaveBeenCalled()
    expect(plan()).toEqual([slot(BENCH)])
  })
})
