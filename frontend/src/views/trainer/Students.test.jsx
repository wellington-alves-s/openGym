// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../../lib/program.js'
import { todayISO } from '../../lib/format.js'
import Students from './Students.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* The trainer's list: who was invited, who is linked, who left; and only the actions that fit
   each state. The invite link itself is shown by a sheet (components/NewStudentSheet.jsx). */
const mocks = vi.hoisted(() => ({
  listStudents: vi.fn(), newInvite: vi.fn(), removeStudent: vi.fn(), unlinkStudent: vi.fn(), getEngagement: vi.fn(), getBilling: vi.fn(),
  toast: vi.fn(), openSheet: vi.fn(), confirmSheet: vi.fn(),
}))
vi.mock('../../lib/trainer-api.js', () => ({
  listStudents: (...a) => mocks.listStudents(...a), newInvite: (...a) => mocks.newInvite(...a),
  removeStudent: (...a) => mocks.removeStudent(...a), unlinkStudent: (...a) => mocks.unlinkStudent(...a),
  getEngagement: (...a) => mocks.getEngagement(...a),
}))
vi.mock('../../lib/billing-api.js', async load => ({ ...(await load()), getBilling: (...a) => mocks.getBilling(...a) }))
vi.mock('../../store/useUI.js', () => {
  const snap = () => ({ toast: (...a) => mocks.toast(...a), openSheet: (...a) => mocks.openSheet(...a) })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('../../sheets.jsx', () => ({ confirmSheet: (...a) => mocks.confirmSheet(...a) }))

const T = Date.UTC(2026, 9, 5, 12)
const ana = { id: 'a1', name: 'Ana', status: 'invited', phone: null, created: T, linkedAt: null }
const bia = { id: 'b2', name: 'Bia', status: 'active', phone: '+55 11 9999', created: T, linkedAt: T }
const caio = { id: 'c3', name: 'Caio', status: 'unlinked', phone: null, created: T, linkedAt: T }

const mounted = []
function mount(el, at = '/students') {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(<MemoryRouter initialEntries={[at]}>
    <Routes>
      <Route path="/students" element={el} />
      <Route path="/students/:sid" element={<p>student page</p>} />
    </Routes>
  </MemoryRouter>))
  return host
}
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const names = host => [...host.querySelectorAll('li')].map(li => li.querySelector('strong').textContent)
const row = (host, name) => [...host.querySelectorAll('li')].find(li => li.querySelector('strong').textContent === name)
const actions = li => [...li.querySelectorAll('button')].map(b => b.textContent)
const press = (li, text) => act(() => [...li.querySelectorAll('button')].find(b => b.textContent === text).click())

beforeEach(() => {
  for (const k of ['listStudents', 'newInvite', 'removeStudent', 'unlinkStudent', 'getEngagement', 'getBilling', 'toast', 'openSheet', 'confirmSheet']) mocks[k].mockReset()
  mocks.removeStudent.mockResolvedValue({ ok: true })
  mocks.unlinkStudent.mockResolvedValue({ ok: true })
  mocks.confirmSheet.mockImplementation(() => {})
  mocks.getEngagement.mockResolvedValue({ students: [] })
  mocks.getBilling.mockRejectedValue(new Error('offline'))   // the list is the same without it
})
afterEach(() => { act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) }) })

describe('Students', () => {
  it('invites the trainer to add the first student when there are none', async () => {
    mocks.listStudents.mockResolvedValue([])
    const host = mount(<Students />)
    await settle()
    expect(host.textContent).toContain('No students yet. Add your first student to send them an invite link.')
    expect(host.querySelector('li')).toBeNull()
    act(() => [...host.querySelectorAll('button')].find(b => b.textContent === 'New student').click())
    expect(mocks.openSheet).toHaveBeenCalledTimes(1)
  })

  it('lists each student with a state label and only the actions that state allows', async () => {
    mocks.listStudents.mockResolvedValue([ana, bia, caio])
    const host = mount(<Students />)
    await settle()
    expect(names(host)).toEqual(['Ana', 'Bia', 'Caio'])
    expect(row(host, 'Ana').textContent).toContain('Invite pending')
    expect(row(host, 'Bia').textContent).toContain('Active')
    expect(row(host, 'Caio').textContent).toContain('Unlinked')
    expect(row(host, 'Ana').textContent).toContain('Oct')   // the date, in the app's own format
    expect(actions(row(host, 'Ana'))).toEqual(['New link', 'Remove invite'])
    expect(actions(row(host, 'Bia'))).toEqual(['Unlink'])
    expect(actions(row(host, 'Caio'))).toEqual([])
  })

  it('"New link" asks for a fresh invite and opens it in a sheet, then reloads', async () => {
    mocks.listStudents.mockResolvedValue([ana])
    mocks.newInvite.mockResolvedValue('ABCD-EFGH-JKLM')
    const host = mount(<Students />)
    await settle()
    press(row(host, 'Ana'), 'New link')
    await settle()
    expect(mocks.newInvite).toHaveBeenCalledWith('a1')
    expect(mocks.openSheet).toHaveBeenCalledTimes(1)
    expect(mocks.listStudents).toHaveBeenCalledTimes(2)
  })

  it('"Remove invite" asks first, and removes only once confirmed', async () => {
    mocks.listStudents.mockResolvedValue([ana])
    const host = mount(<Students />)
    await settle()
    press(row(host, 'Ana'), 'Remove invite')
    expect(mocks.confirmSheet).toHaveBeenCalledTimes(1)
    expect(mocks.removeStudent).not.toHaveBeenCalled()
    mocks.listStudents.mockResolvedValue([])
    await act(async () => { await mocks.confirmSheet.mock.calls[0][0].onConfirm() })
    expect(mocks.removeStudent).toHaveBeenCalledWith('a1')
    await settle()
    expect(mocks.listStudents).toHaveBeenCalledTimes(2)
    expect(host.textContent).toContain('No students yet.')
  })

  it('says why an invite with invoices cannot be removed', async () => {
    mocks.listStudents.mockResolvedValue([ana])
    mocks.removeStudent.mockRejectedValue(Object.assign(new Error('x'), { status: 400, data: { error: 'cancel the invoices or mark this student inactive', code: 'has-invoices' } }))
    const host = mount(<Students />)
    await settle()
    press(row(host, 'Ana'), 'Remove invite')
    await act(async () => { await mocks.confirmSheet.mock.calls[0][0].onConfirm() })
    expect(mocks.toast).toHaveBeenCalledWith('This student has invoices. Cancel them or make the student inactive.')
  })

  it('"Unlink" asks first, and unlinks only once confirmed', async () => {
    mocks.listStudents.mockResolvedValue([bia])
    const host = mount(<Students />)
    await settle()
    press(row(host, 'Bia'), 'Unlink')
    expect(mocks.confirmSheet).toHaveBeenCalledTimes(1)
    expect(mocks.unlinkStudent).not.toHaveBeenCalled()
    await act(async () => { await mocks.confirmSheet.mock.calls[0][0].onConfirm() })
    expect(mocks.unlinkStudent).toHaveBeenCalledWith('b2')
    await settle()
    expect(mocks.listStudents).toHaveBeenCalledTimes(2)
  })

  it('a student row opens their page, one who left included, and one whose account is gone', async () => {
    mocks.listStudents.mockResolvedValue([ana, bia, caio, { ...caio, id: 'd4', name: 'Davi', gone: true }])
    const host = mount(<Students />)
    await settle()
    expect(row(host, 'Ana').querySelector('[role="button"]')).not.toBeNull()
    expect(row(host, 'Caio').querySelector('[role="button"]')).not.toBeNull()
    expect(row(host, 'Davi').textContent).toContain('Unlinked')
    act(() => row(host, 'Davi').querySelector('[role="button"]').click())
    expect(host.textContent).toContain('student page')
  })

  it('says what the server said when an action fails', async () => {
    mocks.listStudents.mockResolvedValue([bia])
    mocks.unlinkStudent.mockRejectedValue(Object.assign(new Error('x'), { status: 404, data: { error: 'no such student', code: 'not-found' } }))
    const host = mount(<Students />)
    await settle()
    press(row(host, 'Bia'), 'Unlink')
    await act(async () => { await mocks.confirmSheet.mock.calls[0][0].onConfirm() })
    expect(mocks.toast).toHaveBeenCalledWith('no such student')
  })

  it('says when the list could not be loaded, and tries again on request', async () => {
    mocks.listStudents.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }))
    mocks.listStudents.mockResolvedValue([ana])
    const host = mount(<Students />)
    await settle()
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    act(() => [...host.querySelectorAll('button')].find(b => b.textContent === 'Try again').click())
    await settle()
    expect(names(host)).toEqual(['Ana'])
  })
})

describe('Students, a double tap', () => {
  it('"New link" runs once while the call is in flight and the button says it is busy', async () => {
    mocks.listStudents.mockResolvedValue([ana])
    let release
    mocks.newInvite.mockImplementation(() => new Promise(r => { release = r }))
    const host = mount(<Students />)
    await settle()
    const li = row(host, 'Ana')
    const btn = () => [...li.querySelectorAll('button')].find(b => b.textContent === 'New link')
    act(() => { btn().click() })
    // Not `disabled`: the button keeps keyboard focus, and the tap itself is what is ignored.
    expect(btn().disabled).toBe(false)
    expect(btn().getAttribute('aria-disabled')).toBe('true')
    act(() => { btn().click() })
    expect(mocks.newInvite).toHaveBeenCalledTimes(1)
    await act(async () => { release('ABCD-EFGH-JKLM') })
    await settle()
    expect(mocks.openSheet).toHaveBeenCalledTimes(1)
    expect(btn().getAttribute('aria-disabled')).toBe('false')
  })
})

/* The level of each linked student, and the filters. */
describe('Students, levels and filters', () => {
  const ago = n => addDays(todayISO(), -n)
  const at = n => new Date(ago(n) + 'T12:00:00').getTime()
  const linked = (id, name, over) => ({ id, name, status: 'active', phone: null, created: at(100), linkedAt: at(100), inactive: false, ...over })
  const sent = (id, day, over) => ({ id, linkedAt: at(100), trained: [{ d: ago(day), start: null, end: null }], versions: [], messages: [], ...over })
  const chip = (host, text) => [...host.querySelectorAll('.chip')].find(b => b.textContent === text)
  const tap = (host, text) => act(() => chip(host, text).click())
  const dora = linked('d', 'Dora')
  const enzo = linked('e', 'Enzo')
  const fred = linked('f', 'Fred', { inactive: true })
  const gina = linked('g', 'Gina')
  beforeEach(() => {
    mocks.listStudents.mockResolvedValue([ana, dora, enzo, fred, gina, caio])
    mocks.getEngagement.mockResolvedValue({ students: [sent('d', 40), sent('e', 16), sent('f', 40), sent('g', 0, { unreadable: true })] })
  })
  const show = async at => { const host = mount(<Students />, at); await settle(); return host }

  it('shows the level and the last workout of a linked student, none for one who could not be read', async () => {
    const host = await show()
    expect(row(host, 'Dora').textContent).toContain('Dropped off')
    expect(row(host, 'Dora').textContent).toContain('40 days since the last workout')
    expect(row(host, 'Enzo').textContent).toContain('At risk')
    expect(row(host, 'Gina').querySelector('.tag')).toBeNull()
    expect(row(host, 'Gina').textContent).not.toMatch(/workout|trained/i)
    expect(row(host, 'Ana').querySelector('.tag')).toBeNull()
  })

  it('marks who is overdue and who has a payment to confirm, beside the level', async () => {
    const inv = (status, due) => ({ id: status + due, status, due, amount: 100 })
    const bill = (id, ...invoices) => ({ id, name: id, invoices, subscription: null })
    mocks.getBilling.mockResolvedValue({ settings: { advanceDays: 5 }, today: '2026-12-26', students: [
      bill('d', inv('open', '2026-12-01'), inv('review', '2026-12-02')), bill('e', inv('open', '2026-12-28')), bill('a1', inv('review', '2026-12-28')),
      bill('c3', inv('open', '2026-11-01')), { id: 'g', name: 'Gina', status: 'active', unreadable: true }] })
    const host = await show()
    const tags = name => [...row(host, name).querySelectorAll('.tag')].map(x => x.textContent)
    expect(tags('Dora')).toEqual(['Dropped off', 'Overdue', 'To confirm'])
    expect(tags('Enzo')).toEqual(['At risk'])
    expect(tags('Ana')).toEqual(['To confirm'])
    expect(tags('Caio')).toEqual(['Overdue'])
    expect(tags('Gina')).toEqual([])
  })

  it('leaves the inactive out until they are asked for', async () => {
    const host = await show()
    expect(names(host)).toEqual(['Ana', 'Dora', 'Enzo', 'Gina', 'Caio'])
    tap(host, 'Inactive')
    expect(names(host)).toEqual(['Fred'])
    expect(chip(host, 'Inactive').getAttribute('aria-pressed')).toBe('true')
    tap(host, 'Active')
    expect(names(host)).toEqual(['Dora', 'Enzo', 'Gina'])
    tap(host, 'Active')
    expect(names(host)).toHaveLength(5)
  })

  it('an inactive invited student is under Inactive only, still as a pending invite', async () => {
    mocks.listStudents.mockResolvedValue([{ ...ana, inactive: true }, dora])
    const host = await show()
    expect(names(host)).toEqual(['Dora'])
    tap(host, 'Inactive')
    expect(names(host)).toEqual(['Ana'])
    expect(row(host, 'Ana').textContent).toContain('Invite pending')
  })

  it('opens on the level of the address, and a chip changes or clears it', async () => {
    const host = await show('/students?level=lapsed')
    expect(names(host)).toEqual(['Dora'])
    expect(chip(host, 'Dropped off').getAttribute('aria-pressed')).toBe('true')
    tap(host, 'Inactive')
    expect(names(host)).toEqual(['Fred'])
    tap(host, 'Inactive')
    tap(host, 'At risk')
    expect(names(host)).toEqual(['Enzo'])
    tap(host, 'Engaged')
    expect(names(host)).toEqual([])
    expect(host.textContent).toContain('No match')
    tap(host, 'Engaged')
    expect(names(host)).toHaveLength(5)
  })

  it('ignores a level that does not exist', async () => {
    expect(names(await show('/students?level=toString'))).toHaveLength(5)
  })

  it('works without levels when only they failed, says so, and tries again', async () => {
    mocks.getEngagement.mockRejectedValueOnce(new Error('boom'))
    const host = await show('/students?level=lapsed')
    expect(names(host)).toEqual(['Ana', 'Dora', 'Enzo', 'Gina', 'Caio'])
    expect(host.querySelector('.tag')).toBeNull()
    expect(chip(host, 'Dropped off')).toBeUndefined()
    expect(chip(host, 'Inactive')).toBeDefined()
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    act(() => [...host.querySelectorAll('button')].find(b => b.textContent === 'Try again').click())
    await settle()
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(names(host)).toEqual(['Dora'])
  })

  it('an answer overtaken by a newer one is dropped', async () => {
    const host = await show()
    let old
    mocks.listStudents.mockImplementationOnce(() => new Promise(r => { old = r }))
    for (const name of ['Dora', 'Enzo']) press(row(host, name), 'Unlink')
    mocks.listStudents.mockResolvedValue([ana])
    await act(async () => { for (const [arg] of mocks.confirmSheet.mock.calls) await arg.onConfirm() })
    await settle()
    await act(async () => old([ana, enzo]))
    await settle()
    expect(names(host)).toEqual(['Ana'])
  })
})
