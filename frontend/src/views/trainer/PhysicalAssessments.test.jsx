// @vitest-environment happy-dom
// The physical assessments inside a student's Assessments card.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PhysicalAssessments from './PhysicalAssessments.jsx'
import { fmtDate } from '../../lib/format.js'
import { setNav } from '../../lib/nav.js'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { corrections, lastWeights } from '../../lib/assessment-draft.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const api = vi.hoisted(() => ({ listStudentAssessments: vi.fn(), createAssessment: vi.fn() }))
vi.mock('../../lib/assessments-api.js', async load => ({ ...(await load()), ...api }))

const recOf = (id, date, over) => ({ id, date, profile: {}, values: {}, note: '', concludedAt: null, _rev: 1, ...over })
const listed = (...assessments) => ({ shared: true, assessments })
const bia = { S: { unit: 'lb', sex: 'f', birthDate: '1990-05-03', heightCm: 165, bodyweight: [{ d: '2026-12-01', w: 154 }] } }

let host, root, nav
function Sheets() {
  const sheets = useUI(s => s.sheets)
  return sheets.map(s => <div key={s.id} data-sheet="">{s.render(() => useUI.getState().closeSheet(s.id))}</div>)
}
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const mount = async view => { await act(async () => root.render(<MemoryRouter><PhysicalAssessments sid="b" view={view} /><Sheets /></MemoryRouter>)); await settle() }
const button = (name, el = host) => [...el.querySelectorAll('button')].find(b => b.textContent.trim() === name)
const press = async (name, el) => { await act(async () => button(name, el).click()); await settle() }
const sheet = () => host.querySelector('[data-sheet]')
const submit = async (times = 1) => {
  await act(async () => { for (let i = 0; i < times; i++) sheet().querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  await settle()
}
const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-29T12:00:00'))
  for (const f of Object.values(api)) f.mockReset()
  api.listStudentAssessments.mockResolvedValue(listed())
  api.createAssessment.mockResolvedValue({ assessment: recOf('n', '2026-12-29') })
  nav = vi.fn(); setNav(nav)
  useUI.setState({ sheets: [], toast: vi.fn() })
  lastWeights.clear()
  corrections.clear()
  useStore.setState({ user: { id: 't1' } })
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useUI.setState({ sheets: [] }); setNav(() => {}); vi.useRealTimers() })

describe('the physical assessments of a student', () => {
  it('not authorised: says so, with no button', async () => {
    api.listStudentAssessments.mockResolvedValue({ shared: false, assessments: [] })
    await mount(bia)
    expect(host.textContent).toContain('The student has not authorised physical assessments yet.')
    expect(host.textContent).toContain('The student turns it on in My trainer.')
    expect(host.querySelector('button')).toBeNull()
  })

  it('lists them by date, newest first, drafts marked', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf('a', '2026-10-01', { concludedAt: 5 }), recOf('b', '2026-12-20')))
    await mount(bia)
    const rows = [...host.querySelectorAll('li')].map(li => li.textContent)
    expect(rows).toEqual([fmtDate('2026-12-20', true, true) + 'Draft', fmtDate('2026-10-01', true, true)])
  })

  it('the newest concluded one says when the next is, and no other', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf('a', '2026-10-01', { concludedAt: 5, nextDate: '2027-01-01' }),
      recOf('b', '2026-11-01', { concludedAt: 4, nextDate: '2027-02-01' }), recOf('c', '2026-12-20', { nextDate: '2027-03-01' })))
    await mount(bia)
    const rows = [...host.querySelectorAll('li')].map(li => li.textContent)
    expect(rows).toEqual([fmtDate('2026-12-20', true, true) + 'Draft',
      fmtDate('2026-11-01', true, true) + 'Next assessment ' + fmtDate('2027-02-01', true, true), fmtDate('2026-10-01', true, true)])
  })

  it('an older next date is not shown when the newest concluded has none', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf('a', '2026-10-01', { concludedAt: 5, nextDate: '2027-01-01' }),
      recOf('b', '2026-11-01', { concludedAt: 6, nextDate: null })))
    await mount(bia)
    expect(host.textContent).not.toContain('Next assessment')
  })

  it('a new one takes sex, birth date and height from the student, and the weight only as a hint', async () => {
    await mount(bia)
    await press('New physical assessment')
    expect(sheet().querySelector('input').value).toBe('2026-12-29')
    expect(sheet().querySelector('input').max).toBe('2026-12-29')
    await submit(2)   // a double tap
    expect(api.createAssessment.mock.calls).toEqual([['b', { date: '2026-12-29', profile: { sex: 'f', birthDate: '1990-05-03', heightCm: 165 }, values: {}, note: '' }]])
    // Health data: the weight stays in memory, not in the history entry the browser may write to disk.
    expect(nav.mock.calls).toEqual([['/students/b/assessments/n']])
    expect(lastWeights.get('b')).toBe(69.853)
  })

  it('opening one from the list hands the weight over in memory', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf('a', '2026-10-01')))
    await mount(bia)
    await act(async () => host.querySelector('li [role="button"]').click())
    expect(lastWeights.get('b')).toBe(69.853)
  })

  it('a date already used opens the assessment it has', async () => {
    api.createAssessment.mockResolvedValue({ assessment: recOf('old', '2026-12-20'), existed: true })
    await mount()
    await press('New physical assessment')
    type(sheet().querySelector('input'), '2026-12-20')
    await submit()
    expect(nav.mock.calls[0][0]).toBe('/students/b/assessments/old')
  })

  it('a date in the future or typed halfway is not sent', async () => {
    await mount()
    await press('New physical assessment')
    for (const d of ['2027-01-05', '0202-12-01', '']) {
      type(sheet().querySelector('input'), d)
      await submit()
      expect(sheet().querySelector('[role="alert"]').textContent).toBe('Choose a valid date')
    }
    expect(api.createAssessment).not.toHaveBeenCalled()
  })

  it('says when the student has as many as fit', async () => {
    api.createAssessment.mockRejectedValue(Object.assign(new Error('x'), { status: 400, data: { code: 'too-many-assessments' } }))
    await mount()
    await press('New physical assessment')
    await submit()
    expect(sheet().querySelector('[role="alert"]').textContent).toBe('You can keep up to 100 assessments of one student.')
  })

  it('no longer allowed on creating: closes, says so and reads again', async () => {
    api.createAssessment.mockRejectedValue(Object.assign(new Error('x'), { status: 404, data: { error: 'not found' } }))
    await mount()
    await press('New physical assessment')
    api.listStudentAssessments.mockResolvedValue({ shared: false, assessments: [] })
    await submit()
    expect(sheet()).toBeNull()
    expect(useUI.getState().toast).toHaveBeenCalledWith('The physical assessments of this student are no longer available.')
    expect(host.textContent).toContain('has not authorised')
  })

  it('a 404 that is not the API\'s keeps the sheet open and the corrections', async () => {
    corrections.set('b/gone', { from: {}, content: {}, lost: [] })
    const proxied = Object.assign(new Error('x'), { status: 404, data: {} })
    api.listStudentAssessments.mockResolvedValue(listed(recOf('gone', '2026-10-01')))
    await mount()
    await press('New physical assessment')
    api.createAssessment.mockRejectedValue(proxied)
    api.listStudentAssessments.mockRejectedValue(proxied)
    await submit()
    expect(sheet().querySelector('[role="alert"]').textContent).toBe('Could not save. Try again.')
    expect(corrections.size).toBe(1)
  })

  it('a kept correction of an assessment no longer there goes, and only that one', async () => {
    for (const key of ['b/a', 'b/gone', 'c/other']) corrections.set(key, { from: {}, content: {}, lost: [] })
    api.listStudentAssessments.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(listed(recOf('a', '2026-10-01', { concludedAt: 5 })))
    await mount()
    expect(corrections.size).toBe(3)
    await press('Try again')
    expect([...corrections.keys()]).toEqual(['b/a', 'c/other'])
    expect(useUI.getState().toast).toHaveBeenCalledWith('This assessment is no longer available.')
  })

  it('a sheet put away before the answer opens nothing; the list has the draft', async () => {
    let done
    api.createAssessment.mockReturnValue(new Promise(r => { done = r }))
    await mount()
    await press('New physical assessment')
    await submit()
    act(() => useUI.setState({ sheets: [] }))
    api.listStudentAssessments.mockResolvedValue(listed(recOf('n', '2026-12-29')))
    await act(async () => done({ assessment: recOf('n', '2026-12-29') })); await settle()
    expect(nav).not.toHaveBeenCalled()
    expect(host.querySelectorAll('li')).toHaveLength(1)
  })

  it('says when the list could not be read and tries again', async () => {
    api.listStudentAssessments.mockRejectedValueOnce(new Error('offline'))
    await mount()
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not load')
    await press('Try again')
    expect(button('New physical assessment')).toBeTruthy()
  })
})
