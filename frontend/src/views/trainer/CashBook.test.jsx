// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fmtBRL } from '../../lib/money.js'
import { bindUI } from '../../components/ui.jsx'
import Finance from './Finance.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* "My cash": the trainer's own entries and the paid invoices, month by month. */
const mocks = vi.hoisted(() => ({
  getBilling: vi.fn(), getCashbook: vi.fn(), putEntry: vi.fn(), deleteEntry: vi.fn(), putCategory: vi.fn(),
  toast: vi.fn(), openSheet: vi.fn(), confirmSheet: vi.fn(),
}))
vi.mock('../../lib/billing-api.js', () => Object.fromEntries(
  ['getBilling', 'invoiceAction', 'createInvoice', 'editInvoice', 'saveBillingSettings', 'createPlan', 'updatePlan', 'deletePlan']
    .map(k => [k, (...a) => mocks[k]?.(...a)])))
vi.mock('../../lib/cashbook-api.js', () => Object.fromEntries(
  ['getCashbook', 'putEntry', 'deleteEntry', 'putCategory', 'deleteCategory'].map(k => [k, (...a) => mocks[k]?.(...a)])))
vi.mock('../../store/useUI.js', () => {
  const snap = () => ({ toast: (...a) => mocks.toast(...a), openSheet: (...a) => mocks.openSheet(...a) })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('../../sheets.jsx', () => ({ confirmSheet: (...a) => mocks.confirmSheet(...a), menuSheet: vi.fn() }))

const TODAY = '2026-12-26'
const SETTINGS = { pix: null, tz: 'America/Sao_Paulo', advanceDays: 5, blockDays: 7, plans: [] }
const inv = (id, status, amount, due, extra) => ({ id, code: 'code-' + id, status, amount, due, description: '', planId: null, ...extra })
const student = (id, name, invoices, extra) => ({ id, name, status: 'active', inactive: false, phone: null, subscription: null, block: { on: false, paused: false }, invoices, ...extra })
const students = [
  student('s1', 'Ana', [inv('a3', 'paid', 30000, '2026-12-05', { paid: '2026-12-04', method: 'pix' })]),
  student('s3', 'Caio', [inv('c2', 'paid', 600, '2026-12-01', { paid: '2026-12-02', method: 'other' })]),
]
const entry = (id, type, amount, date, category, description = '') => ({ id, type, amount, date, category, description })
const RENT = entry('entry0000001', 'out', 60000, '2026-12-03', 'rent')
const MATS = entry('entry0000002', 'out', 5000, '2026-12-07', 'cat00000001', 'two of them')
const CLASS = entry('entry0000003', 'in', 9000, '2026-12-06', 'classes')
const OWN = { id: 'cat00000001', type: 'out', name: 'Mats' }
const BOOK = { categories: [OWN], entries: [RENT, MATS] }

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
let at
function Probe() {
  const { pathname, search } = useLocation()
  at = { path: pathname + search, how: useNavigationType() }
  return null
}
const open = async ({ path = '/finance?tab=cash', list = students, book = BOOK } = {}) => {
  mocks.getBilling.mockResolvedValue({ settings: SETTINGS, today: TODAY, students: list })
  if (book) mocks.getCashbook.mockResolvedValue(book)
  const host = mount(<MemoryRouter initialEntries={[path]}><Finance /><Probe /></MemoryRouter>)
  await settle()
  return host
}
const buttons = (el, text) => [...el.querySelectorAll('button')].filter(b => b.textContent === text)
const press = async (el, text) => { const b = buttons(el, text)[0]; expect(b, text).toBeTruthy(); act(() => b.click()); await settle() }
const labelled = (el, label) => el.querySelector(`[aria-label="${label}"]`)
const heading = host => host.querySelector('h3').textContent
const figure = (host, key) => host.querySelector(`[data-fig="${key}"] strong`)
const rows = host => [...host.querySelectorAll('[data-row]')].map(x => x.dataset.row)
const row = (host, id) => host.querySelector(`[data-row="${id}"]`)
function type(el, value) {
  act(() => {
    Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const submit = async host => { act(() => { host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }); await settle() }
const sheet = (close = vi.fn()) => mount(mocks.openSheet.mock.calls.at(-1)[0](close))
const newEntry = async host => { await press(host, 'New entry'); return sheet() }
const alert = host => host.querySelector('[role="alert"]')?.textContent
const lost = () => new TypeError('Failed to fetch')
const refused = code => Object.assign(new Error(code), { status: 400, data: { error: code, code } })

bindUI({ getState: () => ({ openSheet: mocks.openSheet }) })
beforeEach(() => { for (const m of Object.values(mocks)) m.mockReset() })
afterEach(() => { vi.useRealTimers(); act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) }) })

describe('My cash', () => {
  it('switches between Students and My cash, keeping the month', async () => {
    const host = await open({ path: '/finance' })
    expect(mocks.getCashbook).not.toHaveBeenCalled()
    act(() => labelled(host, 'Previous month').click())
    await press(host, 'My cash')
    expect(at).toEqual({ path: '/finance?tab=cash', how: 'REPLACE' })
    expect(heading(host)).toBe('November 2026')
    act(() => labelled(host, 'Previous month').click())
    await press(host, 'Students')
    expect(at).toEqual({ path: '/finance', how: 'REPLACE' })
    expect(heading(host)).toBe('October 2026')
  })

  it('shows the three figures with paid invoices in them', async () => {
    const host = await open()
    expect(figure(host, 'income').textContent).toBe(fmtBRL(30600))
    expect(figure(host, 'expense').textContent).toBe(fmtBRL(65000))
    expect(figure(host, 'balance').textContent).toBe(fmtBRL(-34400))
    expect(figure(host, 'balance').style.color).toBe('var(--red)')
    expect(row(host, 'entry0000001').textContent).toContain('Gym rent')
    expect(row(host, 'entry0000001').textContent).toContain('03/12')
    expect(row(host, 'entry0000001').textContent).toContain('− ' + fmtBRL(60000))
    expect(row(host, 'a3').textContent).toContain('Ana · Monthly fees')
    expect(row(host, 'a3').textContent).toContain('+ ' + fmtBRL(30000))
    await press(host, 'Students')
    expect(host.querySelector('[data-fig="received"]').textContent).toContain(fmtBRL(30600))
  })

  it('shows the description under an entry and under an invoice, when there is one', async () => {
    const list = [student('s1', 'Ana', [inv('a3', 'paid', 30000, '2026-12-05', { paid: '2026-12-04', description: 'December plan' })])]
    const host = await open({ list })
    const lines = id => [...row(host, id).querySelectorAll('.lrow-s')].map(x => x.textContent)
    expect(lines('entry0000002')).toEqual(['07/12', 'two of them'])
    expect(lines('a3')).toEqual(['04/12', 'December plan'])
    expect(lines('entry0000001')).toEqual(['03/12'])
  })

  it('says so for a month with nothing in it', async () => {
    const host = await open()
    act(() => labelled(host, 'Next month').click())
    expect(host.textContent).toContain('Nothing this month')
    expect(figure(host, 'balance').textContent).toBe(fmtBRL(0))
    expect(figure(host, 'balance').style.color).toBe('')
  })

  it('says No match when the chip hides all the month has', async () => {
    const host = await open({ list: [], book: { categories: [], entries: [RENT] } })
    await press(host, 'Income')
    expect(host.textContent).toContain('No match')
    expect(host.textContent).not.toContain('Nothing this month')
    act(() => labelled(host, 'Next month').click())
    expect(host.textContent).toContain('Nothing this month')
    expect(host.textContent).not.toContain('No match')
  })

  // With no zone saved the server's today is UTC's, already tomorrow late in a Brazilian evening.
  it('takes today from this device while no zone is saved, in My cash only', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 31, 21, 30))
    const saved = entry('entry0000009', 'out', 100, '2026-12-31', 'rent')
    mocks.putEntry.mockResolvedValue({ cashbook: { categories: [], entries: [saved] } })
    mocks.getBilling.mockResolvedValue({ settings: { ...SETTINGS, tz: null }, today: '2027-01-01', students })
    mocks.getCashbook.mockResolvedValue(BOOK)
    const host = mount(<MemoryRouter initialEntries={['/finance?tab=cash']}><Finance /></MemoryRouter>)
    await settle()
    expect(heading(host)).toBe('December 2026')
    const form = await newEntry(host)
    expect(labelled(form, 'Date').value).toBe('2026-12-31')
    // Saving in the month on screen picks no month: each tab still follows its own today.
    type(labelled(form, 'Amount (R$)'), '1')
    await press(form, 'Gym rent')
    await submit(form)
    await press(host, 'Students')
    expect(heading(host)).toBe('January 2027')
    await press(host, 'My cash')
    expect(heading(host)).toBe('December 2026')
  })

  it('filters the list and leaves the figures', async () => {
    const host = await open({ book: { categories: [OWN], entries: [RENT, MATS, CLASS] } })
    expect(rows(host)).toEqual(['entry0000002', 'entry0000003', 'a3', 'entry0000001', 'c2'])
    await press(host, 'Income')
    expect(rows(host)).toEqual(['entry0000003', 'a3', 'c2'])
    expect(buttons(host, 'Income')[0].getAttribute('aria-pressed')).toBe('true')
    expect(figure(host, 'expense').textContent).toBe(fmtBRL(65000))
    await press(host, 'Expenses')
    expect(rows(host)).toEqual(['entry0000002', 'entry0000001'])
    expect(figure(host, 'income').textContent).toBe(fmtBRL(39600))
    await press(host, 'All')
    expect(rows(host)).toHaveLength(5)
  })

  it('offers no edit on an invoice row and opens the student page from it', async () => {
    const host = await open()
    await press(host, 'Students')
    await press(host, 'My cash')
    act(() => row(host, 'a3').click())
    await settle()
    expect(at.path).toBe('/students/s1')
    expect(mocks.openSheet).not.toHaveBeenCalled()
    expect(mocks.confirmSheet).not.toHaveBeenCalled()
  })

  it('shows no balance when a student cannot be read, and names them', async () => {
    const host = await open({ list: [...students, { id: 's4', name: 'Dora', unreadable: true }] })
    expect(figure(host, 'income').textContent).toBe('–')
    expect(figure(host, 'balance').textContent).toBe('–')
    expect(figure(host, 'expense').textContent).toBe(fmtBRL(65000))
    expect(alert(host)).toBe('Income and balance are left out: could not load Dora.')
  })

  it('shows no balance for a student whose name cannot be read either', async () => {
    const host = await open({ list: [...students, { id: 's4', name: '', unreadable: true }] })
    expect(figure(host, 'balance').textContent).toBe('–')
    expect(alert(host)).toBe('Income and balance are left out: could not load A student.')
  })

  it('opens the categories, and a rename there shows behind the sheet', async () => {
    mocks.putCategory.mockResolvedValue({ cashbook: { categories: [{ ...OWN, name: 'Mat hire' }], entries: [RENT, MATS] } })
    const host = await open()
    await press(host, 'Categories')
    const form = sheet()
    act(() => buttons(form, 'Edit')[0].click())
    await submit(form)
    expect(mocks.putCategory).toHaveBeenCalledWith(OWN.id, { type: 'out', name: 'Mats' })
    expect(row(host, 'entry0000002').textContent).toContain('Mat hire')
  })

  it('reads the book again when a category write is lost', async () => {
    mocks.putCategory.mockRejectedValue(lost())
    const host = await open()
    await press(host, 'Categories')
    const form = sheet()
    act(() => buttons(form, 'Edit')[0].click())
    mocks.getCashbook.mockResolvedValue({ categories: [{ ...OWN, name: 'Mat hire' }], entries: [RENT, MATS] })
    await submit(form)
    expect(mocks.getCashbook).toHaveBeenCalledTimes(2)
    expect(row(host, 'entry0000002').textContent).toContain('Mat hire')
  })

  it('keeps the students view working when the cash book fails', async () => {
    mocks.getCashbook.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(BOOK)
    const host = await open({ book: null })
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not load')
    expect(host.querySelector('[data-fig]')).toBeNull()
    await press(host, 'Students')
    expect(host.querySelector('[data-fig="received"]').textContent).toContain(fmtBRL(30600))
    mocks.getCashbook.mockReset().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(BOOK)
    await press(host, 'My cash')
    await press(host, 'Try again')
    expect(figure(host, 'expense').textContent).toBe(fmtBRL(65000))
  })

  it('shows the failure in My cash when billing fails', async () => {
    mocks.getCashbook.mockResolvedValue(BOOK)
    mocks.getBilling.mockRejectedValue(new Error('offline'))
    const host = mount(<MemoryRouter initialEntries={['/finance?tab=cash']}><Finance /></MemoryRouter>)
    await settle()
    expect(alert(host)).toContain('Could not load your students.')
    expect(host.querySelector('[data-fig]')).toBeNull()
    expect(buttons(host, 'Students')).toHaveLength(1)
  })
})

describe('CashEntrySheet', () => {
  it('saves a new entry with today and an id, and sends the same id when tried again', async () => {
    mocks.putEntry.mockRejectedValueOnce(lost()).mockResolvedValue({ cashbook: BOOK })
    const host = await open()
    const close = vi.fn()
    await press(host, 'New entry')
    const form = sheet(close)
    expect(buttons(form, 'Expense entry')[0].getAttribute('aria-pressed')).toBe('true')
    expect(labelled(form, 'Date').value).toBe(TODAY)
    type(labelled(form, 'Amount (R$)'), '100')
    type(labelled(form, 'Description'), '  june  ')
    await press(form, 'Gym rent')
    await submit(form)
    expect(alert(form)).toBe('Could not save. Try again.')
    expect(close).not.toHaveBeenCalled()
    expect(mocks.getCashbook).toHaveBeenCalledTimes(2)
    await submit(form)
    const [first, second] = mocks.putEntry.mock.calls
    expect(first[0]).toMatch(/^[0-9a-f]{32}$/)
    expect(second[0]).toBe(first[0])
    expect(second[1]).toEqual({ type: 'out', amount: 10000, date: TODAY, category: 'rent', description: 'june' })
    expect(close).toHaveBeenCalled()
  })

  it('sends one write at a time', async () => {
    mocks.putEntry.mockReturnValue(new Promise(() => {}))
    const form = await newEntry(await open())
    type(labelled(form, 'Amount (R$)'), '100')
    await press(form, 'Gym rent')
    await submit(form)
    await submit(form)
    expect(mocks.putEntry).toHaveBeenCalledTimes(1)
  })

  it('refuses an amount that is not one', async () => {
    const form = await newEntry(await open())
    await press(form, 'Gym rent')
    type(labelled(form, 'Amount (R$)'), 'abc')
    await submit(form)
    expect(alert(form)).toBe('Enter an amount like 100,00')
    expect(mocks.putEntry).not.toHaveBeenCalled()
  })

  it('starts on an income with the Income filter, and says invoices are counted', async () => {
    const host = await open()
    await press(host, 'Income')
    const form = await newEntry(host)
    expect(buttons(form, 'Income entry')[0].getAttribute('aria-pressed')).toBe('true')
    expect(form.textContent).toContain('Paid student invoices are already counted.')
    expect(buttons(form, 'Single classes')).toHaveLength(1)
    await press(form, 'Expense entry')
    expect(form.textContent).not.toContain('Paid student invoices are already counted.')
  })

  it('moves to the month of an entry saved outside it', async () => {
    const later = entry('entry0000009', 'out', 100, '2027-01-15', 'rent')
    mocks.putEntry.mockResolvedValue({ cashbook: { categories: [], entries: [later] } })
    const host = await open()
    const form = await newEntry(host)
    type(labelled(form, 'Amount (R$)'), '1')
    type(labelled(form, 'Date'), '2027-01-15')
    await press(form, 'Gym rent')
    await submit(form)
    expect(heading(host)).toBe('January 2027')
    expect(rows(host)).toEqual(['entry0000009'])
  })

  it.each([
    ['Income', 'Expense entry', 'Gym rent', 'out', 'All'],
    ['Expenses', 'Income entry', 'Single classes', 'in', 'All'],
    ['Income', 'Income entry', 'Single classes', 'in', 'Income'],
    ['Expenses', 'Expense entry', 'Gym rent', 'out', 'Expenses'],
  ])('with %s on, saving an %s leaves the chip on what shows it', async (chip, kind, category, side, after) => {
    const added = entry('entry0000009', side, 100, TODAY, side === 'in' ? 'classes' : 'rent')
    mocks.putEntry.mockResolvedValue({ cashbook: { categories: [], entries: [added] } })
    const host = await open()
    await press(host, chip)
    const form = await newEntry(host)
    await press(form, kind)
    type(labelled(form, 'Amount (R$)'), '1')
    await press(form, category)
    await submit(form)
    expect(buttons(host, after)[0].getAttribute('aria-pressed')).toBe('true')
    expect(rows(host)).toContain('entry0000009')
  })

  it('drops the category when the type changes', async () => {
    const form = await newEntry(await open())
    type(labelled(form, 'Amount (R$)'), '100')
    await press(form, 'Gym rent')
    await press(form, 'Expense entry')
    expect(buttons(form, 'Gym rent')[0].getAttribute('aria-pressed')).toBe('true')
    await press(form, 'Income entry')
    await submit(form)
    expect(alert(form)).toBe('Choose a category')
    expect(mocks.putEntry).not.toHaveBeenCalled()
  })

  it('reads the categories again when the picked one is gone', async () => {
    mocks.putEntry.mockRejectedValue(refused('bad-category'))
    const form = await newEntry(await open())
    type(labelled(form, 'Amount (R$)'), '100')
    await press(form, 'Mats')
    mocks.getCashbook.mockResolvedValue({ categories: [], entries: [] })
    await submit(form)
    expect(alert(form)).toBe('Choose a category')
    expect(buttons(form, 'Mats')).toHaveLength(0)
    await submit(form)
    expect(mocks.putEntry).toHaveBeenCalledTimes(1)
  })

  it('changes an entry under its own id', async () => {
    mocks.putEntry.mockResolvedValue({ cashbook: BOOK })
    const host = await open()
    act(() => row(host, 'entry0000002').click())
    const form = sheet()
    expect(form.querySelector('h3').textContent).toBe('Edit entry')
    expect(labelled(form, 'Amount (R$)').value).toBe('50,00')
    expect(buttons(form, 'Mats')[0].getAttribute('aria-pressed')).toBe('true')
    await submit(form)
    const { id, ...body } = MATS
    expect(mocks.putEntry).toHaveBeenCalledWith(id, body)
  })

  it('asks before deleting', async () => {
    mocks.deleteEntry.mockResolvedValue({ cashbook: { categories: [], entries: [MATS] } })
    const host = await open()
    act(() => labelled(host, 'Previous month').click())
    act(() => labelled(host, 'Next month').click())
    act(() => row(host, 'entry0000001').click())
    const close = vi.fn()
    const form = sheet(close)
    await press(form, 'Delete')
    expect(mocks.deleteEntry).not.toHaveBeenCalled()
    const asked = mocks.confirmSheet.mock.calls[0][0]
    expect(asked.title).toBe('Delete this entry?')
    act(() => { asked.onConfirm() })
    await settle()
    expect(mocks.deleteEntry).toHaveBeenCalledWith('entry0000001')
    expect(close).toHaveBeenCalled()
    expect(row(host, 'entry0000001')).toBeNull()
  })

  it('does not ask to delete while a save is in flight, which would drop the delete', async () => {
    mocks.putEntry.mockReturnValue(new Promise(() => {}))
    const host = await open()
    act(() => row(host, 'entry0000001').click())
    const form = sheet()
    await submit(form)
    await press(form, 'Delete')
    expect(mocks.putEntry).toHaveBeenCalledTimes(1)
    expect(mocks.confirmSheet).not.toHaveBeenCalled()
  })

  it('has no Delete on a new one', async () => {
    const form = await newEntry(await open())
    expect(buttons(form, 'Delete')).toHaveLength(0)
  })

  // The first add's answer is lost and the book is being read again when another sheet saves a second one.
  it.each([
    ['a stale read without the lost entry', false],
    ['a stale read with the lost entry', true],
  ])('%s does not undo a later write', async (_, landed) => {
    const added = entry('entry0000009', 'out', 100, TODAY, 'rent')
    let answer
    mocks.putEntry.mockRejectedValueOnce(lost()).mockResolvedValue({ cashbook: { categories: [], entries: [added] } })
    const host = await open()
    const first = await newEntry(host)
    type(labelled(first, 'Amount (R$)'), '1')
    await press(first, 'Gym rent')
    mocks.getCashbook.mockReturnValue(new Promise(r => { answer = r }))
    await submit(first)
    const second = await newEntry(host)
    type(labelled(second, 'Amount (R$)'), '1')
    await press(second, 'Gym rent')
    await submit(second)
    const [id, body] = mocks.putEntry.mock.calls[0]
    await act(async () => { answer({ categories: [], entries: landed ? [{ id, ...body }] : [] }) })
    await settle()
    expect(rows(host).filter(x => x.startsWith('entry'))).toEqual(['entry0000009'])
  })

  // Only the answer was lost: the write is in the book, so it did not fail.
  it('takes a save that the book shows as done', async () => {
    mocks.putEntry.mockImplementation((id, body) => {
      mocks.getCashbook.mockResolvedValue({ categories: [OWN], entries: [RENT, MATS, { id, ...body }] })
      return Promise.reject(lost())
    })
    const host = await open()
    const close = vi.fn()
    await press(host, 'New entry')
    const form = sheet(close)
    type(labelled(form, 'Amount (R$)'), '1')
    type(labelled(form, 'Date'), '2027-01-15')
    type(labelled(form, 'Description'), '  june  ')
    await press(form, 'Gym rent')
    await submit(form)
    expect(close).toHaveBeenCalled()
    expect(alert(form)).toBeUndefined()
    expect(heading(host)).toBe('January 2027')
    expect(row(host, mocks.putEntry.mock.calls[0][0]).textContent).toContain('june')
  })

  const confirmDelete = async close => {
    const host = await open()
    act(() => row(host, 'entry0000001').click())
    const form = sheet(close)
    await press(form, 'Delete')
    return { host, form, confirm: async () => { act(() => { mocks.confirmSheet.mock.calls[0][0].onConfirm() }); await settle() } }
  }

  it('takes a delete that the book shows as done', async () => {
    mocks.deleteEntry.mockImplementation(() => {
      mocks.getCashbook.mockResolvedValue({ categories: [OWN], entries: [MATS] })
      return Promise.reject(lost())
    })
    const close = vi.fn()
    const { host, form, confirm } = await confirmDelete(close)
    await confirm()
    expect(close).toHaveBeenCalled()
    expect(alert(form)).toBeUndefined()
    expect(row(host, 'entry0000001')).toBeNull()
  })

  it('says a change failed when the book still has the old values', async () => {
    mocks.putEntry.mockRejectedValue(lost())
    const host = await open()
    act(() => row(host, 'entry0000002').click())
    const close = vi.fn()
    const form = sheet(close)
    type(labelled(form, 'Amount (R$)'), '51')
    await submit(form)
    expect(alert(form)).toBe('Could not save. Try again.')
    expect(close).not.toHaveBeenCalled()
  })

  it('never takes a failed read as the save or the delete done', async () => {
    mocks.putEntry.mockRejectedValue(lost())
    mocks.deleteEntry.mockRejectedValue(lost())
    const close = vi.fn()
    const { form, confirm } = await confirmDelete(close)
    mocks.getCashbook.mockRejectedValue(lost())
    await confirm()
    expect(alert(form)).toBe('Could not save. Try again.')
    await submit(form)
    expect(mocks.putEntry).toHaveBeenCalledTimes(1)
    expect(alert(form)).toBe('Could not save. Try again.')
    expect(close).not.toHaveBeenCalled()
  })

  it('toasts a failure that arrives after the sheet was dismissed', async () => {
    let fail
    mocks.putEntry.mockReturnValue(new Promise((_, r) => { fail = r }))
    const form = await newEntry(await open())
    type(labelled(form, 'Amount (R$)'), '1')
    await press(form, 'Gym rent')
    await submit(form)
    const at = mounted.findIndex(m => m.host === form)
    act(() => { mounted[at].root.unmount() })
    mounted.splice(at, 1)
    await act(async () => { fail(lost()) })
    expect(mocks.toast).toHaveBeenCalledWith('Could not save. Try again.')
  })
})
