// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { myInvoices } from '../lib/billing-api.js'
import { fmtBRL } from '../lib/money.js'
import { fmtDate } from '../lib/format.js'
import Invoices from './Invoices.jsx'

vi.mock('../lib/billing-api.js', () => ({ myInvoices: vi.fn() }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const inv = (code, due, over = {}) => ({ code, amount: 10000, due, description: '', status: 'open', overdue: false, paid: null, ...over })
const answer = invoices => ({ invoices, today: '2027-01-10', advanceDays: 5, paused: false })
const date = iso => fmtDate(iso, false, true)

let host, root, at
beforeEach(() => {
  myInvoices.mockReset()
  localStorage.clear()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const Where = () => { at = useLocation().pathname; return null }
const open = async (entries = ['/invoices']) => {
  await act(async () => root.render(<MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
    <Where />
    <Routes><Route path="/invoices" element={<Invoices />} /><Route path="*" element={null} /></Routes>
  </MemoryRouter>))
}
const rows = () => [...host.querySelectorAll('li')]
const click = el => act(async () => el.click())
const back = () => host.querySelector('[data-back]')

describe('Invoices', () => {
  it('lists the open ones first, overdue marked, then the paid ones, newest first', async () => {
    myInvoices.mockResolvedValue(answer([
      inv('p1', '2026-11-05', { status: 'paid', paid: '2026-11-04' }),
      inv('soon', '2027-01-12', { description: 'Monthly plan', amount: 12345 }),
      inv('late', '2027-01-05', { overdue: true }),
      inv('told', '2027-01-08', { status: 'review' }), inv('early', '2027-01-10', { status: 'review' }),
      inv('p2', '2026-12-05', { status: 'paid', paid: '2026-12-05' }),
    ]))
    await open()
    expect(rows().map(r => r.textContent.match(/Was due|Due|Paid on/)[0])).toEqual(['Was due', 'Was due', 'Due', 'Due', 'Paid on', 'Paid on'])
    expect(rows()[0].textContent).toContain('Was due ' + date('2027-01-05'))
    expect(rows()[1].textContent).toContain('Waiting for your trainer to confirm.')
    for (const s of ['Monthly plan', fmtBRL(12345), 'Due ' + date('2027-01-12')]) expect(rows()[3].textContent).toContain(s)
    expect(rows()[4].textContent).toContain(date('2026-12-05'))
    const text = host.textContent
    expect(text.indexOf('Open invoices')).toBeLessThan(text.indexOf('Paid invoices'))
    expect(JSON.stringify(localStorage)).not.toMatch(/12345|Monthly plan/)
  })

  it('opens an open invoice, and does nothing on a paid one', async () => {
    myInvoices.mockResolvedValue(answer([inv('a b', '2027-01-12'), inv('p', '2026-12-05', { status: 'paid', paid: '2026-12-05' })]))
    await open()
    expect(rows()[1].querySelector('[role="button"]')).toBeNull()
    await click(rows()[0].querySelector('[role="button"]'))
    expect(at).toBe('/invoices/a%20b')
  })

  it('says there are none', async () => {
    myInvoices.mockResolvedValue(answer([]))
    await open()
    expect(host.textContent).toContain('You have no invoices.')
  })

  it.each([
    ['a failed call', () => myInvoices.mockRejectedValueOnce(new TypeError('Failed to fetch'))],
    ['an answer with no list', () => myInvoices.mockResolvedValueOnce({})],
  ])('says it could not load after %s, and tries again', async (_, fail) => {
    myInvoices.mockResolvedValue(answer([]))
    fail()
    await open()
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not load')
    expect(host.textContent).not.toContain('You have no invoices.')
    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Try again'))
    expect(host.textContent).toContain('You have no invoices.')
  })

  it("a switch to another student's profile reads theirs, and a late answer for the first is dropped", async () => {
    let late
    myInvoices.mockResolvedValueOnce(answer([inv('one', '2027-01-12', { description: 'First' })]))
    useStore.setState({ user: { id: 's1' } })
    await open()
    expect(host.textContent).toContain('First')
    myInvoices.mockReturnValueOnce(new Promise(r => { late = r }))
    await act(async () => useStore.setState({ user: { id: 's2' } }))
    expect(host.textContent).not.toContain('First')
    myInvoices.mockResolvedValueOnce(answer([inv('three', '2027-01-12', { description: 'Third' })]))
    await act(async () => useStore.setState({ user: { id: 's3' } }))
    await act(async () => late(answer([inv('two', '2027-01-12', { description: 'Second' })])))
    expect(host.textContent).toContain('Third')
    expect(host.textContent).not.toContain('Second')
    useStore.setState({ user: null })
  })

  it('goes back to where it was opened from, else Home', async () => {
    myInvoices.mockResolvedValue(answer([]))
    await open()
    expect(back().getAttribute('data-back')).toBe('/home')
    await click(back())
    expect(at).toBe('/home')
    act(() => root.unmount()); root = createRoot(host)
    await open(['/settings/my-trainer', { pathname: '/invoices', state: { from: '/settings/my-trainer' } }])
    expect(back().getAttribute('data-back')).toBe('/settings/my-trainer')
    await click(back())
    expect(at).toBe('/settings/my-trainer')
  })
})
