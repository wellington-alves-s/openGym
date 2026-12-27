// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { monthTotals } from '../../lib/billing.js'
import { fmtBRL } from '../../lib/money.js'
import { fmtDate } from '../../lib/format.js'
import { payLinkUrl } from '../../lib/student-link.js'
import { bindUI } from '../../components/ui.jsx'
import InvoiceSheet from '../../components/InvoiceSheet.jsx'
import PixSheet from '../../components/PixSheet.jsx'
import PlansSheet from '../../components/PlansSheet.jsx'
import Finance from './Finance.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* The trainer's money: the month's figures, the invoices behind them and what can be done to each. */
const mocks = vi.hoisted(() => ({
  getBilling: vi.fn(), invoiceAction: vi.fn(), createInvoice: vi.fn(), editInvoice: vi.fn(), saveBillingSettings: vi.fn(),
  createPlan: vi.fn(), updatePlan: vi.fn(), deletePlan: vi.fn(),
  toast: vi.fn(), openSheet: vi.fn(), confirmSheet: vi.fn(), menuSheet: vi.fn(), copyText: vi.fn(),
}))
vi.mock('../../lib/billing-api.js', () => Object.fromEntries(
  ['getBilling', 'invoiceAction', 'createInvoice', 'editInvoice', 'saveBillingSettings', 'createPlan', 'updatePlan', 'deletePlan']
    .map(k => [k, (...a) => mocks[k](...a)])))
vi.mock('../../lib/clipboard.js', () => ({ copyText: (...a) => mocks.copyText(...a) }))
vi.mock('../../store/useUI.js', () => {
  const snap = () => ({ toast: (...a) => mocks.toast(...a), openSheet: (...a) => mocks.openSheet(...a) })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('../../sheets.jsx', () => ({ confirmSheet: (...a) => mocks.confirmSheet(...a), menuSheet: (...a) => mocks.menuSheet(...a) }))

const TODAY = '2026-12-26'
const PIX = { keyType: 'random', key: '123e4567-e12b-12d1-a456-426655440000', name: 'Carla', city: 'Brasilia' }
const SETTINGS = { pix: PIX, tz: 'America/Sao_Paulo', advanceDays: 5, blockDays: 7, plans: [] }
const inv = (id, status, amount, due, extra) => ({ id, code: 'code-' + id, status, amount, due, description: '', planId: null, ...extra })
const student = (id, name, invoices, extra) => ({ id, name, status: 'active', inactive: false, phone: null, subscription: null, block: { on: false, paused: false }, invoices, ...extra })
const ana = student('s1', 'Ana', [
  inv('a1', 'open', 10000, '2026-12-30', { description: 'Mensalidade' }),
  inv('a2', 'review', 20000, '2026-12-28'),
  inv('a3', 'paid', 30000, '2026-12-05', { paid: '2026-12-04', method: 'pix' }),
], { phone: '(61) 91234-5678' })
const bia = student('s2', 'Bia', [
  inv('b1', 'open', 5000, '2026-12-10'),
  inv('b2', 'paid', 7000, '2026-11-08', { paid: '2026-11-08', method: 'cash' }),
  inv('b3', 'cancelled', 900, '2026-12-15'),
])
const caio = student('s3', 'Caio', [
  inv('c1', 'open', 800, '2027-01-05'),
  inv('c2', 'paid', 600, '2026-12-01', { paid: '2026-12-02', method: 'other' }),
  inv('c3', 'open', 400, '2026-11-20'),
])
const students = [ana, bia, caio]
const answer = (over = {}) => ({ settings: SETTINGS, today: TODAY, students, ...over })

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
const finance = () => <MemoryRouter><Finance /></MemoryRouter>
const open = async (over) => { mocks.getBilling.mockResolvedValue(answer(over)); const host = mount(finance()); await settle(); return host }
const buttons = (el, text) => [...el.querySelectorAll('button')].filter(b => b.textContent === text)
const press = async (el, text) => { const b = buttons(el, text)[0]; expect(b, text).toBeTruthy(); act(() => b.click()); await settle() }
const labelled = (el, label) => el.querySelector(`[aria-label="${label}"]`)
const figure = (host, key) => host.querySelector(`[data-fig="${key}"]`).textContent
const listed = host => [...host.querySelectorAll('[data-list] [data-invoice]')].map(x => x.dataset.invoice)
const row = (host, id) => host.querySelector(`[data-list] [data-invoice="${id}"]`)
const actions = el => [...el.querySelectorAll('button')].map(b => b.textContent)
function type(el, value) {
  act(() => {
    Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const submit = async host => { act(() => { host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }); await settle() }
const sheet = (i = 0) => mount(mocks.openSheet.mock.calls[i][0](vi.fn()))
const refused = (status, error, data) => Object.assign(new Error(error), { status, data: { error, ...data } })

bindUI({ getState: () => ({ openSheet: mocks.openSheet }) })
beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset()
  window.open = vi.fn()
})
afterEach(() => { act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) }) })

describe('Finance', () => {
  const expectFigures = (host, month, list = students) => {
    const totals = monthTotals(list, month, TODAY)
    expect(figure(host, 'received')).toContain(fmtBRL(totals.received))
    expect(figure(host, 'received')).toContain(`This year: ${fmtBRL(totals.year)}`)
    expect(figure(host, 'open')).toContain(fmtBRL(totals.open))
    expect(figure(host, 'overdue')).toContain(fmtBRL(totals.overdue))
    expect(figure(host, 'review')).toContain(`To confirm (${totals.review.length})`)
  }

  it('shows the figures of the month, and the arrows move it', async () => {
    const host = await open()
    expect(host.textContent).toContain('December 2026')
    expectFigures(host, '2026-12')
    act(() => labelled(host, 'Previous month').click())
    expect(host.textContent).toContain('November 2026')
    expectFigures(host, '2026-11')
    act(() => labelled(host, 'Next month').click())
    act(() => labelled(host, 'Next month').click())
    expect(host.textContent).toContain('January 2027')
    expectFigures(host, '2027-01')
  })

  it('a payment to confirm says when it was due once the day has passed', async () => {
    const host = await open({ students: [student('s1', 'Ana', [inv('r1', 'review', 100, '2026-12-10'), inv('r2', 'review', 100, '2026-12-30')])] })
    const text = id => host.querySelector(`[data-fig="review"] [data-invoice="${id}"]`).textContent
    expect(text('r1')).toContain('Was due ' + fmtDate('2026-12-10', false, true))
    expect(text('r2')).toContain('Due ' + fmtDate('2026-12-30', false, true))
  })

  it('lists the invoices of each filter', async () => {
    const host = await open()
    expect(listed(host)).toEqual(['a2', 'a1'])   // open and to confirm, due this month, not late
    await press(host, 'Paid invoices')
    expect(listed(host)).toEqual(['a3', 'c2'])   // paid this month, newest first
    await press(host, 'Overdue invoices')
    expect(listed(host)).toEqual(['c3', 'b1'])   // every month, oldest first
    await press(host, 'Cancelled invoices')
    expect(listed(host)).toEqual(['b3'])
    expect(row(host, 'b3').textContent).toContain('Cancelled')
    expect(actions(row(host, 'b3'))).toEqual([])
  })

  it('gives each state its own buttons', async () => {
    const host = await open()
    expect(actions(row(host, 'a1'))).toEqual(['Send', 'Mark as paid', 'Edit', 'Cancel invoice'])
    expect(actions(row(host, 'a2'))).toEqual(['Confirm payment', 'Not received', 'Cancel invoice'])
    await press(host, 'Paid invoices')
    expect(actions(row(host, 'a3'))).toEqual(['Undo'])
  })

  it('confirms a reported payment once and updates the figures', async () => {
    const paid = { ...ana, invoices: ana.invoices.map(x => x.id === 'a2' ? { ...x, status: 'paid', paid: TODAY, method: 'pix' } : x) }
    mocks.invoiceAction.mockResolvedValue({ student: paid })
    const host = await open()
    const confirm = buttons(host.querySelector('[data-fig="review"]'), 'Confirm payment')[0]
    act(() => { confirm.click(); confirm.click() })
    await settle()
    expect(mocks.invoiceAction.mock.calls).toEqual([['s1', 'a2', 'confirm']])
    expectFigures(host, '2026-12', [paid, bia, caio])
    expect(mocks.getBilling).toHaveBeenCalledTimes(1)
  })

  it('shows what a refused action answered, and reads again', async () => {
    mocks.invoiceAction.mockRejectedValue(refused(409, 'bad transition'))
    const host = await open()
    await press(host, 'Not received')
    expect(mocks.invoiceAction).toHaveBeenCalledWith('s1', 'a2', 'deny')
    expect(mocks.toast).toHaveBeenCalledWith('bad transition')
    expect(mocks.getBilling).toHaveBeenCalledTimes(2)
  })

  it('asks how it was paid', async () => {
    mocks.invoiceAction.mockResolvedValue({ student: ana })
    const host = await open()
    await press(row(host, 'a1'), 'Mark as paid')
    const { items } = mocks.menuSheet.mock.calls[0][0]
    expect(items.map(i => i.label)).toEqual(['Pix', 'Cash', 'Other'])
    act(() => { items[1].onClick() })
    await settle()
    expect(mocks.invoiceAction).toHaveBeenCalledWith('s1', 'a1', 'pay', 'cash')
  })

  it('cancels only after asking', async () => {
    mocks.invoiceAction.mockResolvedValue({ student: ana })
    const host = await open()
    await press(row(host, 'a1'), 'Cancel invoice')
    expect(mocks.invoiceAction).not.toHaveBeenCalled()
    const asked = mocks.confirmSheet.mock.calls[0][0]
    expect(asked.title).toBe('Cancel this invoice?')
    act(() => { asked.onConfirm() })
    await settle()
    expect(mocks.invoiceAction).toHaveBeenCalledWith('s1', 'a1', 'cancel')
  })

  it('undoes a payment only after asking', async () => {
    mocks.invoiceAction.mockResolvedValue({ student: ana })
    const host = await open()
    await press(host, 'Paid invoices')
    await press(row(host, 'a3'), 'Undo')
    expect(mocks.invoiceAction).not.toHaveBeenCalled()
    const asked = mocks.confirmSheet.mock.calls[0][0]
    expect(asked.message).toBe('The record of this payment is removed and the invoice is open again.')
    act(() => { asked.onConfirm() })
    await settle()
    expect(mocks.invoiceAction.mock.calls).toEqual([['s1', 'a3', 'undo']])
  })

  it('sends the payment link on WhatsApp', async () => {
    const host = await open()
    await press(row(host, 'a1'), 'Send')
    const url = window.open.mock.calls[0][0]
    expect(url.startsWith('https://wa.me/5561912345678?text=')).toBe(true)
    const message = decodeURIComponent(url.split('?text=')[1])
    expect(message).toContain('Hi Ana! Your invoice of R$')
    expect(message).toContain('is due')
    expect(message).toContain(payLinkUrl('code-a1'))
  })

  it('copies the link for a student without a number, and shows it when it cannot', async () => {
    mocks.copyText.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    const host = await open()
    await press(host, 'Overdue invoices')
    await press(row(host, 'b1'), 'Send')
    expect(window.open).not.toHaveBeenCalled()
    expect(mocks.copyText).toHaveBeenCalledWith(payLinkUrl('code-b1'))
    expect(mocks.toast).toHaveBeenCalledWith('Link copied')
    await press(row(host, 'b1'), 'Send')
    expect(row(host, 'b1').textContent).toContain(payLinkUrl('code-b1'))
  })

  it('asks for Pix settings while there are none', async () => {
    const host = await open({ settings: { ...SETTINGS, pix: null } })
    expect(host.textContent).toContain('Set up Pix so your students can pay from the link.')
    await press(host, 'Pix settings')
    expect(sheet().textContent).toContain('Anyone with a payment link sees this key')
  })

  it('keeps saved settings even when reading again fails', async () => {
    mocks.saveBillingSettings.mockResolvedValue({ settings: SETTINGS })
    const host = await open({ settings: { ...SETTINGS, pix: null } })
    mocks.getBilling.mockRejectedValue(new Error('offline'))
    await press(host, 'Pix settings')
    const form = sheet()
    type(labelled(form, 'Pix key'), PIX.key)
    await submit(form)
    expect(mocks.getBilling).toHaveBeenCalledTimes(2)
    expect(host.textContent).not.toContain('Set up Pix so your students can pay from the link.')
    await press(host, 'Pix settings')
    expect(labelled(sheet(1), 'Pix key').value).toBe(PIX.key)
  })

  it('names a student whose file cannot be read', async () => {
    const host = await open({ students: [...students, { id: 's4', name: 'Dora', status: 'active', unreadable: true }, { id: 's5', name: '', unreadable: true }] })
    expect(host.textContent).toContain('Could not load: Dora, A student')
    expectFigures(host, '2026-12')
  })

  it('offers to try again when nothing can be read', async () => {
    mocks.getBilling.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(answer())
    const host = mount(finance())
    await settle()
    await press(host, 'Try again')
    expect(figure(host, 'open')).toContain(fmtBRL(30000))
  })
})

describe('InvoiceSheet', () => {
  const field = (host, label) => labelled(host, label)

  it('edits an invoice, sending all three fields', async () => {
    mocks.editInvoice.mockResolvedValue({ student: ana })
    const onChanged = vi.fn(), close = vi.fn()
    const invoice = inv('a1', 'open', 123456, '2026-12-30', { description: 'Mensalidade' })
    const host = mount(<InvoiceSheet sid="s1" invoice={invoice} onChanged={onChanged} close={close} />)
    expect(field(host, 'Amount (R$)').value).toBe('1234,56')
    await submit(host)
    expect(mocks.editInvoice).toHaveBeenCalledWith('s1', 'a1', { amount: 123456, due: '2026-12-30', description: 'Mensalidade' })
    expect(onChanged).toHaveBeenCalledWith(ana)
    expect(close).toHaveBeenCalled()
  })

  it('creates one, after refusing an amount that is not one', async () => {
    mocks.createInvoice.mockResolvedValue({ student: ana })
    const host = mount(<InvoiceSheet sid="s1" onChanged={vi.fn()} close={vi.fn()} />)
    type(field(host, 'Amount (R$)'), 'abc')
    await submit(host)
    expect(host.querySelector('[role="alert"]').textContent).toBe('Enter an amount like 100,00')
    expect(mocks.createInvoice).not.toHaveBeenCalled()
    type(field(host, 'Amount (R$)'), '100')
    type(field(host, 'Due date'), '2027-01-05')
    await submit(host)
    expect(mocks.createInvoice).toHaveBeenCalledWith('s1', { amount: 10000, due: '2027-01-05', description: '' })
  })

  it('a new one whose answer was lost closes on a fresh list, so it is not saved twice', async () => {
    mocks.createInvoice.mockRejectedValueOnce(refused(500, 'server error')).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const onChanged = vi.fn(), close = vi.fn()
    const host = mount(<InvoiceSheet sid="s1" onChanged={onChanged} close={close} />)
    type(field(host, 'Amount (R$)'), '100')
    await submit(host)
    expect(onChanged).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    await submit(host)
    expect(mocks.toast).toHaveBeenCalledWith('Failed to fetch')
    expect(onChanged).toHaveBeenCalledWith()
    expect(close).toHaveBeenCalled()
  })

  it('keeps the form on a bad value, and leaves it when the invoice moved on', async () => {
    mocks.editInvoice.mockRejectedValueOnce(refused(400, 'bad date', { code: 'bad-date' })).mockRejectedValueOnce(refused(409, 'not open'))
    const onChanged = vi.fn(), close = vi.fn()
    const host = mount(<InvoiceSheet sid="s1" invoice={ana.invoices[0]} onChanged={onChanged} close={close} />)
    await submit(host)
    expect(host.querySelector('[role="alert"]').textContent).toBe('Choose a valid date')
    expect(close).not.toHaveBeenCalled()
    await submit(host)
    expect(mocks.toast).toHaveBeenCalledWith('not open')
    expect(onChanged).toHaveBeenCalledWith()
    expect(close).toHaveBeenCalled()
  })
})

describe('PixSheet', () => {
  it('saves the key, starting on a random one', async () => {
    mocks.saveBillingSettings.mockResolvedValue({ settings: SETTINGS })
    const onSaved = vi.fn(), close = vi.fn()
    const host = mount(<PixSheet settings={{ ...SETTINGS, pix: null }} onSaved={onSaved} close={close} />)
    expect(buttons(host, 'Random key')[0].getAttribute('aria-pressed')).toBe('true')
    type(labelled(host, 'Pix key'), PIX.key)
    type(labelled(host, 'Receiver name'), PIX.name)
    type(labelled(host, 'City'), PIX.city)
    await submit(host)
    expect(mocks.saveBillingSettings).toHaveBeenCalledWith({ pix: PIX, advanceDays: 5, blockDays: 7 })
    expect(onSaved).toHaveBeenCalledWith(SETTINGS)
    expect(close).toHaveBeenCalled()
  })

  it('shows what the server refused', async () => {
    mocks.saveBillingSettings.mockRejectedValue(refused(400, 'bad key', { code: 'bad-key' }))
    const close = vi.fn()
    const host = mount(<PixSheet settings={SETTINGS} onSaved={vi.fn()} close={close} />)
    await submit(host)
    expect(host.querySelector('[role="alert"]').textContent).toBe('Check the Pix key for the type you picked.')
    expect(close).not.toHaveBeenCalled()
  })

  it('changes a day count without saving yet', async () => {
    mocks.saveBillingSettings.mockResolvedValue({ settings: SETTINGS })
    const host = mount(<PixSheet settings={SETTINGS} onSaved={vi.fn()} close={vi.fn()} />)
    act(() => labelled(host, 'Increase Create invoices this many days before').click())
    await settle()
    expect(mocks.saveBillingSettings).not.toHaveBeenCalled()
    await submit(host)
    expect(mocks.saveBillingSettings).toHaveBeenCalledWith({ pix: PIX, advanceDays: 6, blockDays: 7 })
  })

  it('saves the days alone, with no key', async () => {
    mocks.saveBillingSettings.mockResolvedValue({ settings: SETTINGS })
    const host = mount(<PixSheet settings={{ ...SETTINGS, pix: null }} onSaved={vi.fn()} close={vi.fn()} />)
    await submit(host)
    expect(mocks.saveBillingSettings).toHaveBeenCalledWith({ pix: null, advanceDays: 5, blockDays: 7 })
  })
})

describe('PlansSheet', () => {
  const plan = { id: 'p1', name: 'Online', amount: 15000, cycle: 'monthly' }

  it('refuses an amount that is not one, without asking the server', async () => {
    const host = mount(<PlansSheet settings={SETTINGS} onSaved={vi.fn()} />)
    type(labelled(host, 'Plan name'), 'Online')
    type(labelled(host, 'Amount (R$)'), 'abc')
    await submit(host)
    expect(host.querySelector('[role="alert"]').textContent).toBe('Enter an amount like 100,00')
    expect(mocks.createPlan).not.toHaveBeenCalled()
  })

  it('picks a cycle without saving yet', async () => {
    mocks.createPlan.mockResolvedValue({ settings: SETTINGS })
    const host = mount(<PlansSheet settings={SETTINGS} onSaved={vi.fn()} />)
    type(labelled(host, 'Plan name'), 'Online')
    type(labelled(host, 'Amount (R$)'), '150')
    await press(host, 'Quarterly')
    expect(mocks.createPlan).not.toHaveBeenCalled()
    await submit(host)
    expect(mocks.createPlan).toHaveBeenCalledWith({ name: 'Online', amount: 15000, cycle: 'quarterly' })
  })

  it('adds, changes and deletes a plan, showing what the server answered', async () => {
    mocks.createPlan.mockResolvedValue({ settings: { ...SETTINGS, plans: [plan] } })
    mocks.updatePlan.mockResolvedValue({ settings: { ...SETTINGS, plans: [{ ...plan, amount: 20000 }] } })
    mocks.deletePlan.mockRejectedValueOnce(refused(400, 'plan in use', { code: 'plan-in-use' })).mockResolvedValue({ settings: SETTINGS })
    const onSaved = vi.fn()
    const host = mount(<PlansSheet settings={SETTINGS} onSaved={onSaved} />)
    type(labelled(host, 'Plan name'), 'Online')
    type(labelled(host, 'Amount (R$)'), '150,00')
    await submit(host)
    expect(mocks.createPlan).toHaveBeenCalledWith({ name: 'Online', amount: 15000, cycle: 'monthly' })
    expect(host.querySelector('li').textContent).toContain(fmtBRL(15000))
    expect(onSaved).toHaveBeenCalledTimes(1)

    await press(host, 'Edit')
    expect(labelled(host, 'Amount (R$)').value).toBe('150,00')
    type(labelled(host, 'Amount (R$)'), '200')
    await submit(host)
    expect(mocks.updatePlan).toHaveBeenCalledWith('p1', { name: 'Online', amount: 20000, cycle: 'monthly' })

    await press(host, 'Delete')
    act(() => { mocks.confirmSheet.mock.calls[0][0].onConfirm() })
    await settle()
    expect(host.querySelector('[role="alert"]').textContent).toBe('A student is on this plan. Stop their billing plan first.')
    await press(host, 'Delete')
    act(() => { mocks.confirmSheet.mock.calls[1][0].onConfirm() })
    await settle()
    expect(mocks.deletePlan).toHaveBeenCalledWith('p1')
    expect(host.querySelector('li')).toBeNull()
  })
})
