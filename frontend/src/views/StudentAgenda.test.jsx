// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { myAgenda } from '../lib/agenda-api.js'
import { readAgendaCache, writeAgendaCache } from '../lib/agenda-cache.js'
import { fmtDate, todayISO } from '../lib/format.js'
import { addDays } from '../lib/program.js'
import NextAppointment from '../components/NextAppointment.jsx'
import AgendaSync from '../components/AgendaSync.jsx'
import StudentAgenda from './StudentAgenda.jsx'

vi.mock('../lib/agenda-api.js', () => ({ myAgenda: vi.fn() }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const day = n => addDays(todayISO(), n)
const item = (date, over = {}) => ({ date, time: '07:00', minutes: 60, kind: 'session', cancelled: false, ...over })
const agenda = items => ({ trainer: { name: 'Carla' }, items })
const student = (over = {}) => ({ id: 's1', name: 'Ana', role: 'student', trainer: { name: 'Carla' }, ...over })

let host, root, at, state
beforeEach(() => {
  localStorage.clear()
  myAgenda.mockReset()
  myAgenda.mockRejectedValue(new TypeError('Failed to fetch'))
  useStore.setState({ user: student() })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useStore.setState({ user: null }) })

const Where = () => { const loc = useLocation(); at = loc.pathname; state = loc.state; return null }
const show = (el, entry = '/agenda') => act(async () => root.render(<MemoryRouter initialEntries={[entry]}><Where />{el}</MemoryRouter>))
const click = el => act(async () => el.click())

describe('the student reads the appointments', () => {
  it('offline it shows the copy, by day, with the trainer on top and what was called off marked', async () => {
    writeAgendaCache('s1', agenda([item(day(2), { time: '18:00', kind: 'assessment' }), item(day(0), { cancelled: true }), item(day(2))]))
    await show(<StudentAgenda />)
    const text = host.textContent
    expect(text).toContain('Carla')
    expect([...host.querySelectorAll('h4')].map(h => h.textContent)).toEqual([fmtDate(day(0), true), fmtDate(day(2), true)])
    expect(text.indexOf('07:00–08:00')).toBeGreaterThan(-1)
    expect(text).toContain('18:00–19:00')
    expect(text).toContain('In-person session')
    expect(text).toContain('Assessment')
    const rows = [...host.querySelectorAll('[data-appt]')]
    expect(rows).toHaveLength(3)
    expect(rows[0].textContent).toContain('Called off')
    expect(rows[0].querySelector('strong').style.textDecoration).toBe('line-through')
    expect(rows[1].textContent).not.toContain('Called off')
    expect(rows[1].querySelector('strong').style.textDecoration).toBe('')
    expect(text).not.toContain('No appointments booked.')
    expect(text.endsWith('Showing the next 60 days.')).toBe(true)
  })

  it('does not show yesterday, and says so when nothing is left', async () => {
    writeAgendaCache('s1', agenda([item(day(-1))]))
    await show(<StudentAgenda />)
    expect(host.querySelectorAll('[data-appt]')).toHaveLength(0)
    expect(host.textContent).toContain('No appointments booked.')
    expect(host.textContent).toContain('Showing the next 60 days.')
  })

  it('opened cold, waits for the server before saying anything', async () => {
    let answer
    myAgenda.mockReturnValue(new Promise(r => { answer = r }))
    await show(<StudentAgenda />)
    expect(host.textContent).toContain('Loading…')
    expect(host.textContent).not.toContain('No appointments booked.')
    await act(async () => answer(agenda([item(day(1))])))
    expect(host.querySelectorAll('[data-appt]')).toHaveLength(1)
  })

  it('offline with no copy does not claim there is nothing, and tries again', async () => {
    await show(<StudentAgenda />)
    expect(host.textContent).toContain('Could not load the agenda.')
    expect(host.textContent).not.toContain('No appointments booked.')
    myAgenda.mockResolvedValue(agenda([]))
    await click([...host.querySelectorAll('button')].find(b => b.textContent.includes('Try again')))
    expect(host.textContent).toContain('No appointments booked.')
  })

  it('without a trainer says so', async () => {
    useStore.setState({ user: student({ trainer: null }) })
    myAgenda.mockRejectedValue(Object.assign(new Error('not found'), { status: 404, data: { error: 'not found' } }))
    await show(<StudentAgenda />)
    expect(host.textContent).toContain('You are not linked to a trainer.')
  })

  it('does not call a student unlinked over an answer the device could not keep', async () => {
    myAgenda.mockResolvedValue({})
    await show(<StudentAgenda />)
    expect(host.textContent).toContain('Could not load the agenda.')
    expect(host.textContent).not.toContain('You are not linked to a trainer.')
  })

  it('goes back where it was opened from, and home from a notification', async () => {
    await show(<StudentAgenda />, { pathname: '/agenda', state: { from: '/settings/my-trainer' } })
    expect(host.querySelector('[data-back]').getAttribute('data-back')).toBe('/settings/my-trainer')
    act(() => root.unmount()); root = createRoot(host)
    await show(<StudentAgenda />)
    await click(host.querySelector('[data-back]'))
    expect(at).toBe('/home')
  })
})

describe('the next appointment on Home', () => {
  it('shows the first one still to come and opens the agenda', async () => {
    writeAgendaCache('s1', agenda([item(day(1), { cancelled: true }), item(day(3)), item(day(2), { time: '09:30' }), item(day(-1))]))
    await show(<NextAppointment />, '/home')
    expect(host.textContent).toContain('Appointments')
    expect(host.textContent).toContain(fmtDate(day(2), true))
    expect(host.textContent).toContain('09:30')
    await click(host.querySelector('.card'))
    expect(at).toBe('/agenda')
    expect(state).toEqual({ from: '/home' })
  })

  it('is not there without one, nor for an account that is no student', async () => {
    writeAgendaCache('s1', agenda([item(day(-1)), item(day(1), { cancelled: true })]))
    await show(<NextAppointment />, '/home')
    expect(host.innerHTML).toBe('')
    await act(async () => writeAgendaCache('s1', agenda([item(day(1))])))
    expect(host.textContent).toContain(fmtDate(day(1), true))
    await act(async () => useStore.setState({ user: { id: 's1', name: 'Ana' } }))
    expect(host.innerHTML).toBe('')
  })
})

describe('AgendaSync', () => {
  it('refreshes when the app opens, comes back and the network returns', async () => {
    myAgenda.mockResolvedValue(agenda([item(day(1))]))
    await show(<AgendaSync />)
    expect(readAgendaCache('s1').items).toHaveLength(1)
    await act(async () => { window.dispatchEvent(new Event('online')); document.dispatchEvent(new Event('visibilitychange')) })
    expect(myAgenda).toHaveBeenCalledTimes(3)
    // A trainer gone or new is asked about at once.
    await act(async () => useStore.setState({ user: student({ trainer: null }) }))
    expect(myAgenda).toHaveBeenCalledTimes(4)
  })
})
