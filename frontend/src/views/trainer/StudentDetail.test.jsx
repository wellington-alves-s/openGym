// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StudentDetail from './StudentDetail.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* The Training card of a student who joined: the published version, whether the draft has changes, and
   the ways to edit, publish and browse versions. The page around it: StudentPages.test.jsx. */
const mocks = vi.hoisted(() => ({ reload: vi.fn(), getRx: vi.fn(), openSheet: vi.fn(), toast: vi.fn() }))
vi.mock('../../lib/trainer-api.js', () => ({
  getRx: (...a) => mocks.getRx(...a),
}))
vi.mock('../../lib/student-session.js', () => ({ reloadStudentSession: () => mocks.reload() }))
vi.mock('../../store/useUI.js', () => {
  const snap = () => ({ toast: (...a) => mocks.toast(...a), openSheet: (...a) => mocks.openSheet(...a) })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('../../components/PublishSheet.jsx', () => ({ default: () => null, rxErrorText: () => '' }))
vi.mock('../../components/VersionsSheet.jsx', () => ({ default: () => null, dateOf: () => '5 Oct 2026' }))

const T = Date.UTC(2026, 9, 5, 12)
const bia = { id: 'b2', name: 'Bia', status: 'active', created: T, linkedAt: T }
const ana = { id: 'a1', name: 'Ana', status: 'invited', created: T, linkedAt: null }
const bundle = (ex = 1) => ({ opengym_plan: 1, unit: 'kg', week: {}, routines: [{ id: 'r1', name: 'Push', ex: Array.from({ length: ex }, () => ({ id: '0025' })) }], customEx: [] })
const rx = ({ updated = T + 1000, current = 2, ex = 1 } = {}) => ({ rx: {
  _rev: 4, draft: { program: { start: null, phases: [{ id: 'p1', name: '', weeks: 0, bundle: bundle(ex) }] }, updated }, current,
  versions: current ? [{ v: 1, at: T - 1000, note: '' }, { v: 2, at: T, note: 'x' }] : [],
} })

let host, root
function mount(student = bia, paused) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root.render(<MemoryRouter initialEntries={['/students/' + student.id]}>
    <Routes>
      <Route path="/students/:sid" element={<StudentDetail student={student} paused={paused} />} />
      <Route path="/students/:sid/plan" element={<p>the plan</p>} />
    </Routes>
  </MemoryRouter>))
}
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const buttons = () => [...host.querySelectorAll('.card button')].map(b => b.textContent)
const press = text => act(() => [...host.querySelectorAll('button')].find(b => b.textContent === text).click())

beforeEach(() => { for (const k of Object.keys(mocks)) mocks[k].mockReset() })
afterEach(() => { act(() => root.unmount()); host.remove() })

describe('StudentDetail', () => {
  it('shows the published version, that the draft has changes, and the three actions', async () => {
    mocks.getRx.mockResolvedValue(rx())
    mount(); await settle()
    expect(mocks.getRx).toHaveBeenCalledWith('b2')
    expect(host.textContent).toContain('Training')
    expect(host.textContent).toContain('Version 2, published 5 Oct 2026')
    expect(host.textContent).toContain('Draft has changes')
    expect(buttons()).toEqual(['Edit plan', 'Publish', 'Versions'])
  })

  it('says nothing about the draft when it is what was published, and says when nothing is', async () => {
    mocks.getRx.mockResolvedValue(rx({ updated: T - 5 }))
    mount(); await settle()
    expect(host.textContent).not.toContain('Draft has changes')
    act(() => root.unmount()); host.remove()
    mocks.getRx.mockResolvedValue(rx({ current: null, updated: 0 }))
    mount(); await settle()
    expect(host.textContent).toContain('Not published yet')
    expect(host.textContent).not.toContain('Draft has changes')
  })

  it('Edit plan opens the plan, Publish and Versions open their sheets', async () => {
    mocks.getRx.mockResolvedValue(rx())
    mount(); await settle()
    press('Publish'); press('Versions')
    expect(mocks.openSheet).toHaveBeenCalledTimes(2)
    press('Edit plan')
    expect(host.textContent).toContain('the plan')
  })

  it('tells Publish that the new plans are paused', async () => {
    mocks.getRx.mockResolvedValue(rx())
    mount(bia, true); await settle()
    press('Publish')
    expect(mocks.openSheet.mock.calls[0][0](() => {}).props.paused).toBe(true)
  })

  it('says how many months the program has, and Publish knows when no month has an exercise', async () => {
    const two = ex => { const r = rx({ ex: 0 }); r.rx.draft.program.phases.push({ id: 'p2', name: '', weeks: 4, bundle: bundle(ex) }); return r }
    mocks.getRx.mockResolvedValue(two(0))
    mount(); await settle()
    expect(host.textContent).toContain('2 months')
    press('Publish')
    expect(mocks.openSheet.mock.calls[0][0](() => {}).props.empty).toBe(true)
    act(() => root.unmount()); host.remove()
    mocks.getRx.mockResolvedValue(two(1))
    mount(); await settle()
    press('Publish')
    expect(mocks.openSheet.mock.calls[1][0](() => {}).props.empty).toBe(false)
    expect(mocks.openSheet.mock.calls[1][0](() => {}).props.noStart).toBe(true)   // two months, no start date
    act(() => root.unmount()); host.remove()
    mocks.getRx.mockResolvedValue(rx())
    mount(); await settle()
    expect(host.textContent).toContain('1 month')
  })

  it('an open sheet asks for the revision read last, so a retry after a 409 does not conflict again', async () => {
    mocks.getRx.mockResolvedValue(rx())
    mount(); await settle()
    press('Publish')
    const sheet = mocks.openSheet.mock.calls[0][0](() => {})
    expect(await sheet.props.latestRev()).toBe(4)
    mocks.getRx.mockResolvedValue({ rx: { ...rx().rx, _rev: 7 } })
    await act(async () => { await sheet.props.onDone() }); await settle()
    expect(await sheet.props.latestRev()).toBe(7)
    expect(mocks.reload).toHaveBeenCalledTimes(1)   // the week and the level follow the new version
  })

  it('a student who has not joined gets the explanation and no actions', async () => {
    mount(ana); await settle()
    expect(host.textContent).toContain('This student has not joined yet')
    expect(buttons()).toEqual([])
    expect(mocks.getRx).not.toHaveBeenCalled()
  })

  it('says when the plan could not be read, and tries again', async () => {
    mocks.getRx.mockRejectedValueOnce(new Error('offline'))
    mocks.getRx.mockResolvedValue(rx())
    mount(); await settle()
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    press('Try again'); await settle()
    expect(host.textContent).toContain('Training')
  })
})
