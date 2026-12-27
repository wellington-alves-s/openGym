// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fmtDate } from '../../lib/format.js'
import { fmtBRL } from '../../lib/money.js'
import { useUI } from '../../store/useUI.js'
import StudentFinance from './StudentFinance.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* What one student owes, on their page. The page around it, and the "Overdue" card: StudentPages.test.jsx. */
const mocks = vi.hoisted(() => ({ setSubscription: vi.fn(), setBlock: vi.fn(), createInvoice: vi.fn(), confirmSheet: vi.fn() }))
vi.mock('../../lib/billing-api.js', async load => ({ ...(await load()),
  setSubscription: mocks.setSubscription, setBlock: mocks.setBlock, createInvoice: mocks.createInvoice }))
vi.mock('../../sheets.jsx', () => ({ confirmSheet: (...a) => mocks.confirmSheet(...a), menuSheet: vi.fn() }))

const TODAY = '2026-12-26'
const monthly = { id: 'p1', name: 'Online', amount: 15000, cycle: 'monthly' }
const once = { id: 'p2', name: 'Assessment', amount: 8050, cycle: 'once' }
const inv = (id, status, due, extra) => ({ id, code: 'code-' + id, status, amount: 10000, due, description: '', planId: null, ...extra })
const entry = over => ({ id: 's1', name: 'Ana', status: 'active', inactive: false, phone: null, subscription: null, block: { on: false, paused: false }, invoices: [], ...over })
const record = over => ({ id: 's1', name: 'Ana', status: 'active', phone: null, inactive: false, ...over })

let billing
const mounted = []
function mount(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(el))
  return host
}
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const show = (over, rec, plans = [monthly, once]) => {
  billing.data = { settings: { pix: null, advanceDays: 5, blockDays: 7, plans }, today: TODAY, students: [entry(over)] }
  return mount(<StudentFinance student={record(rec)} billing={billing} />)
}
const button = (el, text) => [...el.querySelectorAll('button')].find(b => b.textContent === text)
const press = async (el, text) => { expect(button(el, text), text).toBeTruthy(); act(() => button(el, text).click()); await settle() }
const sheet = () => mount(useUI.getState().sheets.at(-1).render(vi.fn()))
const field = (el, label) => el.querySelector(`[aria-label="${label}"]`)
const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const submit = el => el.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
const listed = host => [...host.querySelectorAll('[data-invoice]')].map(x => x.dataset.invoice)

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(TODAY + 'T12:00:00'))
  useUI.setState({ sheets: [], toastMsg: '' })
  billing = { data: null, load: vi.fn(), apply: vi.fn(), saved: vi.fn() }
})
afterEach(() => {
  act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) })
  useUI.setState({ sheets: [] })
  vi.useRealTimers()
})

describe('StudentFinance', () => {
  it('shows the situation, the plan and its next due date', () => {
    const host = show({ subscription: { planId: 'p1', day: 5, next: '2027-01-05' }, invoices: [inv('a', 'open', '2026-12-28')] })
    expect(host.textContent).toContain('Due soon')
    expect(host.textContent).toContain('Online')
    expect(host.textContent).toContain(fmtBRL(15000))
    expect(host.textContent).toContain('Next due date: ' + fmtDate('2027-01-05', false, true))
    expect(show().textContent).toContain('No billing plan')
  })

  it('assigns a recurring plan from a first due date', async () => {
    const next = entry({ subscription: { planId: 'p1', day: 5, next: '2027-01-05' } })
    mocks.setSubscription.mockResolvedValue({ student: next })
    const host = show()
    await press(host, 'Assign plan')
    const form = sheet()
    expect(form.textContent).not.toContain('Assessment')   // a one-off plan has no next date
    act(() => { submit(form) }); await settle()
    expect(form.querySelector('[role="alert"]').textContent).toBe('Choose a valid date')
    type(field(form, 'First due date'), '2026-12-25')
    act(() => { submit(form) }); await settle()
    expect(mocks.setSubscription).not.toHaveBeenCalled()
    type(field(form, 'First due date'), '2027-01-05')
    act(() => { submit(form); submit(form) }); await settle()
    expect(mocks.setSubscription.mock.calls).toEqual([['s1', { planId: 'p1', firstDue: '2027-01-05' }]])
    expect(billing.apply).toHaveBeenCalledWith(next)
  })

  it('opens the plans while there is none to assign', async () => {
    const host = show({}, {}, [once])
    expect(button(host, 'Assign plan')).toBeUndefined()
    await press(host, 'Plans')
    expect(sheet().textContent).toContain('New plan')
  })

  it('stops the plan only after asking', async () => {
    mocks.setSubscription.mockResolvedValue({ student: entry() })
    const host = show({ subscription: { planId: 'p1', day: 5, next: '2027-01-05' } })
    await press(host, 'Stop billing plan')
    expect(mocks.setSubscription).not.toHaveBeenCalled()
    act(() => { mocks.confirmSheet.mock.calls[0][0].onConfirm() }); await settle()
    expect(mocks.setSubscription).toHaveBeenCalledWith('s1', { planId: null })
    expect(billing.apply).toHaveBeenCalledWith(entry())
  })

  it('turns the block on, and says when it is in force', async () => {
    const paused = entry({ block: { on: true, paused: true } })
    mocks.setBlock.mockResolvedValue({ student: paused })
    const host = show()
    const flip = el => el.querySelector('[role="switch"]')
    expect(flip(host).getAttribute('aria-label')).toBe('Pause new training and meal plans when overdue')
    expect(host.textContent).not.toContain('are paused')
    act(() => { flip(host).click(); flip(host).click() }); await settle()
    expect(mocks.setBlock.mock.calls).toEqual([['s1', true]])
    expect(billing.apply).toHaveBeenCalledWith(paused)
    expect(show(paused).textContent).toContain('New training and meal plans are paused for this student.')
  })

  it('says what failed, and reads again', async () => {
    mocks.setBlock.mockRejectedValue(Object.assign(new Error('x'), { status: 500, data: { error: 'disk full' } }))
    const host = show()
    act(() => { host.querySelector('[role="switch"]').click() }); await settle()
    expect(useUI.getState().toastMsg).toBe('disk full')
    expect(billing.load).toHaveBeenCalled()
  })

  it('lists the invoices newest first, the cancelled ones only behind their chip', async () => {
    const host = show({ invoices: [inv('old', 'paid', '2026-10-05', { paid: '2026-10-05' }), inv('new', 'open', '2027-01-05'), inv('no', 'cancelled', '2026-12-01'), inv('mid', 'open', '2026-12-05')] })
    expect(listed(host)).toEqual(['new', 'mid', 'old'])
    await press(host, 'Cancelled invoices')
    expect(listed(host)).toEqual(['no'])
    await press(host, 'Cancelled invoices')
    expect(listed(host)).toEqual(['new', 'mid', 'old'])
    expect(button(show(), 'Cancelled invoices')).toBeUndefined()
  })

  it('a new invoice sends centavos, once on a double tap', async () => {
    let release
    mocks.createInvoice.mockReturnValue(new Promise(r => { release = r }))
    const host = show()
    await press(host, 'New invoice')
    const form = sheet()
    type(field(form, 'Amount (R$)'), '1.234,56')
    type(field(form, 'Due date'), '2027-01-05')
    act(() => { submit(form); submit(form) })
    await act(async () => release({ student: entry() }))
    expect(mocks.createInvoice.mock.calls).toEqual([['s1', { amount: 123456, due: '2027-01-05', description: '' }]])
    expect(billing.apply).toHaveBeenCalledWith(entry())
  })

  it.each([[once, '80,50'], [monthly, '150,00']])('a plan fills in the amount and the description (%#)', async (plan, amount) => {
    mocks.createInvoice.mockResolvedValue({ student: entry() })
    const host = show()
    await press(host, 'New invoice')
    const form = sheet()
    await press(form, plan.name)
    expect(mocks.createInvoice).not.toHaveBeenCalled()
    expect(field(form, 'Amount (R$)').value).toBe(amount)
    type(field(form, 'Due date'), '2027-01-05')
    act(() => { submit(form) }); await settle()
    // With its plan, so the server does not issue the same due date of a subscription again.
    expect(mocks.createInvoice).toHaveBeenCalledWith('s1', { amount: plan.amount, due: '2027-01-05', description: plan.name, planId: plan.id })
  })

  it('a second tap on the plan lets go of it and keeps the fields, so the charge is not taken for the plan\'s own', async () => {
    mocks.createInvoice.mockResolvedValue({ student: entry() })
    const host = show()
    await press(host, 'New invoice')
    const form = sheet()
    await press(form, 'Online')
    expect(button(form, 'Online').getAttribute('aria-pressed')).toBe('true')
    type(field(form, 'Amount (R$)'), '30')
    type(field(form, 'Description'), 'T-shirt')
    type(field(form, 'Due date'), '2027-01-05')
    await press(form, 'Online')
    expect(button(form, 'Online').getAttribute('aria-pressed')).toBe('false')
    act(() => { submit(form) }); await settle()
    expect(mocks.createInvoice.mock.calls).toEqual([['s1', { amount: 3000, due: '2027-01-05', description: 'T-shirt' }]])
  })

  it.each([[{ status: 'unlinked' }], [{ status: 'active', gone: true }]])('one who left keeps the invoices, with no plan and no block to set', rec => {
    const host = show({ invoices: [inv('a', 'open', '2026-12-05')] }, rec)
    expect(listed(host)).toEqual(['a'])
    expect(button(host, 'New invoice')).toBeTruthy()
    for (const no of ['Assign plan', 'Stop billing plan', 'Plans']) expect(button(host, no)).toBeUndefined()
    expect(host.querySelector('[role="switch"]')).toBeNull()
  })

  it('sends to the phone of the record, which the options may have just changed', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const host = show({ phone: '+55 11 90000-0000', invoices: [inv('a', 'open', '2027-01-05')] }, { phone: '+351 912 345 678' })
    await press(host, 'Send')
    expect(open.mock.calls[0][0]).toContain('wa.me/351912345678')
    open.mockRestore()
  })

  it.each([
    ['nothing could be read', () => 'failed'],
    ['this file could not be read', () => ({ settings: { plans: [] }, today: TODAY, students: [{ id: 's1', name: 'Ana', status: 'active', unreadable: true }] })],
  ])('when %s it says so, and tries again', async (_, data) => {
    billing.data = data()
    const host = mount(<StudentFinance student={record()} billing={billing} />)
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not load')
    expect(button(host, 'New invoice')).toBeUndefined()
    await press(host, 'Try again')
    expect(billing.load).toHaveBeenCalled()
  })
})
