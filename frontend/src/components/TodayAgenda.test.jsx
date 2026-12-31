// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bindUI } from './ui.jsx'
import { useUI } from '../store/useUI.js'
import TodayAgenda from './TodayAgenda.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
bindUI(useUI)

const api = vi.hoisted(() => ({ getAgenda: vi.fn(), putAppointment: vi.fn(), putDay: vi.fn(), deleteAppointment: vi.fn() }))
vi.mock('../lib/agenda-api.js', () => api)
vi.mock('../sheets.jsx', () => ({ confirmSheet: vi.fn() }))

const WED = '2027-03-10'
const item = (name, over) => ({ id: 'id-' + name, on: WED, date: WED, time: '07:00', minutes: 60, kind: 'session', studentId: 's-' + name, name, st: null, repeats: false, clash: false, ...over })
const STUDENTS = [{ id: 's-Ana', name: 'Ana', status: 'active', inactive: false }]
const today = (items, due = []) => api.getAgenda.mockResolvedValue({ items, due })

let host, root
const Sheets = () => useUI(s => s.sheets).map(s => <div key={s.id} data-sheet="">{s.render(() => useUI.getState().closeSheet(s.id))}</div>)
const Where = () => <output>{useLocation().pathname}</output>
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const mount = async (students = STUDENTS) => {
  await act(async () => root.render(<MemoryRouter initialEntries={['/home']}><TodayAgenda students={students} /><Sheets /><Where /></MemoryRouter>))
  await settle()
}
const click = async el => { await act(async () => { el.click() }); await settle() }
const buttons = (within = host) => [...within.querySelectorAll('button')]
const button = (text, within) => buttons(within).find(b => b.textContent === text)
const rows = () => [...host.querySelectorAll('[data-appt]')]
const sheet = () => host.querySelector('[data-sheet]')
// A row's own buttons sit beside it, under the same parent.
const marks = name => buttons(rows().find(r => r.textContent.includes(name)).parentElement).map(b => b.textContent)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(WED + 'T12:00:00'))
  for (const fn of Object.values(api)) fn.mockReset()
  api.putDay.mockResolvedValue({ ok: true, clash: false })
  today([])
  useUI.setState({ sheets: [], toastMsg: '' })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useUI.setState({ sheets: [] }); vi.useRealTimers() })

describe('the card of today', () => {
  it('asks for today alone and lists time and name', async () => {
    today([item('Bia', { time: '18:00' }), item('Ana')])
    await mount()
    expect(api.getAgenda).toHaveBeenCalledWith(WED, WED)
    expect(host.querySelector('h2').textContent).toBe('Today')
    expect(rows().map(r => r.querySelector('strong').textContent)).toEqual(['Ana', 'Bia'])
    expect(rows()[0].textContent).toContain('07:00–08:00')
    expect(host.textContent).not.toContain('Nothing today')
  })

  it('says there is nothing today, and opens the agenda', async () => {
    await mount()
    expect(host.textContent).toContain('Nothing today')
    await click(button('Open agenda'))
    expect(host.querySelector('output').textContent).toBe('/agenda')
  })

  it('has the mark buttons on unmarked sessions and assessments only', async () => {
    today([item('Ana'), item('Bia', { kind: 'assessment' }), item('Caio', { st: 'done' }), item('Dora', { st: 'cancelled' }),
      item('x', { kind: 'personal', studentId: undefined, name: '', title: 'Dentist' })])
    await mount()
    expect(marks('Ana')).toEqual(['Attended', 'Missed'])
    expect(marks('Bia')).toEqual(['Attended', 'Missed'])
    expect(button('Attended').style.minHeight).toBe('40px')
    expect(button('Missed').style.minHeight).toBe('40px')
    for (const name of ['Caio', 'Dora', 'Dentist']) expect(marks(name)).toEqual([])
  })

  it('marks by the day the series gives, then reads again, with no sheet', async () => {
    today([item('Ana', { on: '2027-03-09', repeats: true })])
    await mount()
    today([item('Ana', { on: '2027-03-09', repeats: true, st: 'done' })])
    await click(button('Attended'))
    expect(api.putDay).toHaveBeenCalledWith('id-Ana', '2027-03-09', { st: 'done' })
    expect(api.putDay.mock.calls[0][2]).toStrictEqual({ st: 'done' })
    expect(api.getAgenda).toHaveBeenCalledTimes(2)
    expect(button('Attended')).toBeUndefined()
    expect(sheet()).toBeNull()
  })

  it('marks a missed one', async () => {
    today([item('Ana')])
    await mount()
    await click(button('Missed'))
    expect(api.putDay).toHaveBeenCalledWith('id-Ana', WED, { st: 'missed' })
  })

  it('says why a mark was refused, keeps the rows and reads again', async () => {
    today([item('Ana')])
    api.putDay.mockRejectedValue(Object.assign(new Error('unlinked'), { data: { code: 'unlinked' } }))
    await mount()
    await click(button('Attended'))
    expect(host.querySelector('[role="alert"]').textContent).toBe('This student is no longer linked to you.')
    expect(rows()).toHaveLength(1)
    expect(api.getAgenda).toHaveBeenCalledTimes(2)
  })

  it('names the person in the label of each mark button', async () => {
    today([item('Ana'), item('Bia')])
    await mount()
    expect(buttons().map(b => b.getAttribute('aria-label')).filter(Boolean)).toEqual(['Attended: Ana', 'Missed: Ana', 'Attended: Bia', 'Missed: Bia'])
  })

  it('drops the reason of a refused mark once something is changed from a sheet', async () => {
    today([item('Ana')])
    api.putDay.mockRejectedValueOnce(new Error('offline'))
    await mount()
    await click(button('Attended'))
    expect(host.querySelector('[role="alert"]')).toBeTruthy()
    await click(rows()[0])
    await click(button('Attended', sheet()))
    expect(sheet()).toBeNull()
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('says when today could not be read again after a mark', async () => {
    today([item('Ana')])
    await mount()
    api.getAgenda.mockRejectedValue(new Error('offline'))
    await click(button('Attended'))
    expect(useUI.getState().toastMsg).toBe('The agenda could not be refreshed. What you see may be out of date.')
    expect(rows()).toHaveLength(1)
  })

  it('a row opens its actions', async () => {
    today([item('Ana', { st: 'done' })])
    await mount()
    await click(rows()[0])
    await click(button('Clear mark', sheet()))
    expect(api.putDay).toHaveBeenCalledWith('id-Ana', WED, { st: null })
    expect(api.getAgenda).toHaveBeenCalledTimes(2)
  })

  it('lists the assessment due today and books it, only once its student is at hand', async () => {
    today([], [{ studentId: 's-Ana', date: WED, name: 'Ana' }])
    await mount([])
    expect(host.textContent).not.toContain('Nothing today')
    expect(button('Book a time').disabled).toBe(true)
    await act(async () => root.render(<MemoryRouter><TodayAgenda students={STUDENTS} /><Sheets /></MemoryRouter>))
    await click(button('Book a time'))
    expect(sheet().querySelector('[aria-label="Date"]').value).toBe(WED)
    expect(button('Assessment', sheet()).getAttribute('aria-pressed')).toBe('true')
    expect(sheet().textContent).toContain('StudentAna')
  })

  it('reads again by itself when the network returns after a failure', async () => {
    api.getAgenda.mockRejectedValueOnce(new Error('offline'))
    await mount()
    today([item('Ana')])
    await act(async () => { window.dispatchEvent(new Event('online')) }); await settle()
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(rows()).toHaveLength(1)
  })

  it('says the load failed, keeps the way to the agenda, and tries again', async () => {
    api.getAgenda.mockRejectedValueOnce(new Error('offline'))
    await mount()
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not load the agenda.')
    expect(button('Open agenda')).toBeTruthy()
    expect(host.textContent).not.toContain('Nothing today')
    await click(button('Try again'))
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(host.textContent).toContain('Nothing today')
  })
})
