// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { myInvoices } from '../lib/billing-api.js'
import { fmtDate } from '../lib/format.js'
import InvoiceNotice from './InvoiceNotice.jsx'
import Home from '../views/Home.jsx'

const nav = vi.fn()
vi.mock('react-router-dom', () => ({ useNavigate: () => nav }))
vi.mock('../lib/billing-api.js', () => ({ myInvoices: vi.fn() }))
vi.mock('../lib/forms-api.js', () => ({ myForms: vi.fn(async () => []) }))
vi.mock('../sheets.jsx', () => ({
  starterPlanSheet: vi.fn(), bwSheet: vi.fn(), goalSheet: vi.fn(), dayOverrideSheet: vi.fn(),
  calendarSheet: vi.fn(), startFlow: vi.fn(), bwDeltaColor: () => '', weighInsSheet: vi.fn(),
}))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const STUDENT = { id: 's1', name: 'Ana', role: 'student', trainer: { name: 'Rui' } }
const PAUSED = 'New training and meal plans are paused until it is paid.'
const inv = (due, over = {}) => ({ code: 'c' + due, amount: 10000, due, description: '', status: 'open', overdue: due < '2027-01-10', paid: null, ...over })
const answer = (invoices, over = {}) => ({ invoices, today: '2027-01-10', advanceDays: 5, paused: false, ...over })
const date = iso => fmtDate(iso, false, true)

let host, root
beforeEach(() => {
  nav.mockClear()
  myInvoices.mockReset()
  localStorage.clear()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const mount = async (got, { user = STUDENT, el = <InvoiceNotice /> } = {}) => {
  if (got) myInvoices.mockResolvedValue(got)
  useStore.setState({ user })
  await act(async () => root.render(el))
}

describe('InvoiceNotice', () => {
  it.each([
    ['nobody', null],
    ['an account with no role', { id: 'u1', name: 'Ana' }],
    ['a trainer', { id: 't1', name: 'Rui', role: 'trainer', trainerStatus: 'approved' }],
    ['a student without a trainer', { id: 's1', name: 'Ana', role: 'student' }],
  ])('asks nothing and shows nothing for %s', async (_, user) => {
    await mount(answer([inv('2027-01-01')]), { user })
    expect(myInvoices).not.toHaveBeenCalled()
    expect(host.innerHTML).toBe('')
  })

  it.each([
    ['a failed call', () => myInvoices.mockRejectedValue(new TypeError('Failed to fetch'))],
    ['an answer with no list', () => myInvoices.mockResolvedValue({})],
  ])('renders nothing after %s', async (_, set) => {
    set()
    await mount(null)
    expect(host.innerHTML).toBe('')
  })

  it('names the overdue one before one coming due, and opens the list', async () => {
    await mount(answer([inv('2027-01-12'), inv('2027-01-02'), inv('2027-01-05')]))
    expect(host.textContent).toContain('Your invoice is overdue')
    expect(host.textContent).not.toContain('Your invoice is due')
    expect(host.textContent).not.toContain(PAUSED)
    act(() => host.querySelector('[role="button"]').click())
    expect(nav).toHaveBeenCalledWith('/invoices')
  })

  it('names the nearest one due within the advance days, the last of them included', async () => {
    await mount(answer([inv('2027-01-15'), inv('2027-01-13')]))
    expect(host.textContent).toContain('Your invoice is due ' + date('2027-01-13'))
  })

  it('counts an invoice due on the last advance day', async () => {
    await mount(answer([inv('2027-01-15')]))
    expect(host.textContent).toContain('Your invoice is due ' + date('2027-01-15'))
  })

  it('says nothing about a later, paid or reported invoice', async () => {
    await mount(answer([
      inv('2027-01-16'), inv('2027-01-02', { status: 'paid', overdue: false, paid: '2027-01-02' }),
      inv('2027-01-03', { status: 'review', overdue: false }),
    ]))
    expect(host.innerHTML).toBe('')
  })

  it('adds that new plans are paused', async () => {
    await mount(answer([inv('2027-01-02')], { paused: true }))
    expect(host.textContent).toContain('Your invoice is overdue')
    expect(host.textContent).toContain(PAUSED)
  })

  it("a switch to another student's profile drops the notice at once", async () => {
    await mount(answer([inv('2027-01-02')]))
    myInvoices.mockRejectedValue(new TypeError('Failed to fetch'))
    await act(async () => useStore.setState({ user: { ...STUDENT, id: 's2' } }))
    expect(host.innerHTML).toBe('')
  })

  it('keeps nothing on the device', async () => {
    await mount(answer([inv('2027-01-02', { description: 'Plan X' })]))
    expect(JSON.stringify(localStorage)).not.toMatch(/10000|Plan X|c2027/)
  })

  it('sits on Home', async () => {
    await mount(answer([inv('2027-01-02')]), { el: <Home /> })
    expect(host.textContent).toContain('Your invoice is overdue')
  })
})
