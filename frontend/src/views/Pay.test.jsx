// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Pay from './Pay.jsx'
import { useUI } from '../store/useUI.js'
import { payInfo, reportPaid } from '../lib/billing-api.js'
import { copyText } from '../lib/clipboard.js'
import { renderQrToCanvas } from '../lib/qr.js'
import { pixCode } from '../lib/pix.js'
import { fmtBRL } from '../lib/money.js'
import { fmtDate } from '../lib/format.js'

vi.mock('../lib/billing-api.js', () => ({ payInfo: vi.fn(), reportPaid: vi.fn() }))
vi.mock('../lib/clipboard.js', () => ({ copyText: vi.fn(async () => true) }))
vi.mock('../lib/qr.js', () => ({ renderQrToCanvas: vi.fn(async () => 33) }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const OPEN = { trainerName: 'Carla', description: 'Monthly plan', amount: 10000, due: '2027-01-05', status: 'open', overdue: false, paid: null,
  txid: 'inv123', pix: { key: 'a1b2c3d4-key', name: 'Carla Souza', city: 'Sao Paulo' } }
const CODE = pixCode({ ...OPEN.pix, amount: OPEN.amount, txid: OPEN.txid })
const fail = status => Object.assign(new Error('HTTP ' + status), { status })

let host, root, realToast, toast
beforeEach(() => {
  realToast = useUI.getState().toast
  toast = vi.fn()
  useUI.setState({ toast })
  for (const m of [payInfo, reportPaid, copyText, renderQrToCanvas]) m.mockClear()
  payInfo.mockReset()
  reportPaid.mockReset()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useUI.setState({ toast: realToast })
})

const open = async (answer, props = {}) => {
  if (answer) payInfo.mockResolvedValue(answer)
  await act(async () => root.render(<MemoryRouter><Pay code="abc" {...props} /></MemoryRouter>))
}
const button = text => [...host.querySelectorAll('button')].find(b => b.textContent === text)
const click = text => act(async () => button(text).click())

describe('Pay', () => {
  it('shows who charges what, when, and the Pix code as a QR and to copy', async () => {
    await open(OPEN)
    expect(payInfo).toHaveBeenCalledWith('abc')
    for (const s of ['Carla', 'Monthly plan', fmtBRL(10000), 'Due ' + fmtDate('2027-01-05', false, true)]) expect(host.textContent).toContain(s)
    expect(host.querySelector('canvas')).toBeTruthy()
    expect(renderQrToCanvas.mock.calls[0][1]).toBe(CODE)
    await click('Copy Pix code')
    expect(copyText).toHaveBeenCalledWith(CODE)
    expect(toast).toHaveBeenCalledWith('Pix code copied')
  })

  it('shows the code to select by hand when it cannot be copied', async () => {
    await open(OPEN)
    expect(host.querySelector('textarea')).toBeNull()
    copyText.mockResolvedValueOnce(false)
    await click('Copy Pix code')
    expect(toast).toHaveBeenCalledWith('Could not copy')
    const area = host.querySelector('textarea')
    expect(area.value).toBe(CODE)
    expect(area.readOnly).toBe(true)
    expect(area.getAttribute('aria-label')).toBe('Copy Pix code')
    await act(async () => area.focus())
    expect([area.selectionStart, area.selectionEnd]).toEqual([0, CODE.length])
  })

  it('reports the payment once, even on a double click, then waits for the trainer', async () => {
    await open(OPEN)
    reportPaid.mockResolvedValue({ ...OPEN, status: 'review' })
    await act(async () => { const b = button('I have paid'); b.click(); b.click() })
    expect(reportPaid).toHaveBeenCalledTimes(1)
    expect(reportPaid).toHaveBeenCalledWith('abc')
    expect(host.textContent).toContain('Waiting for your trainer to confirm.')
    expect(host.querySelector('canvas')).toBeNull()
  })

  it('a report that does not get through says so and can be tried again', async () => {
    await open(OPEN)
    reportPaid.mockRejectedValueOnce(fail(500))
    await click('I have paid')
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not reach the server.')
    reportPaid.mockResolvedValue({ ...OPEN, status: 'review' })
    await click('I have paid')
    expect(host.textContent).toContain('Waiting for your trainer to confirm.')
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it.each([409, 400])('a report refused with %s reads the invoice again', async status => {
    await open(OPEN)
    reportPaid.mockRejectedValue(fail(status))
    payInfo.mockResolvedValue({ ...OPEN, status: 'paid', paid: '2026-12-26' })
    await click('I have paid')
    expect(payInfo).toHaveBeenCalledTimes(2)
    expect(host.textContent).toContain('Paid on ' + fmtDate('2026-12-26', false, true))
  })

  it('a report on a link that died meanwhile says it is no longer valid', async () => {
    await open(OPEN)
    reportPaid.mockRejectedValue(fail(404))
    await click('I have paid')
    expect(host.textContent).toContain('This link is no longer valid.')
  })

  it('an overdue invoice says when it was due and can still be paid', async () => {
    await open({ ...OPEN, overdue: true })
    expect(host.textContent).toContain('Was due ' + fmtDate('2027-01-05', false, true))
    expect(host.querySelector('canvas')).toBeTruthy()
    expect(button('I have paid')).toBeTruthy()
  })

  it('a reported invoice says when it was due once the day has passed', async () => {
    await open({ ...OPEN, status: 'review', due: '2020-01-05' })
    expect(host.textContent).toContain('Was due ' + fmtDate('2020-01-05', false, true))
    act(() => root.unmount()); root = createRoot(host)
    await open({ ...OPEN, status: 'review', due: '2999-01-05' })
    expect(host.textContent).toContain('Due ' + fmtDate('2999-01-05', false, true))
  })

  it.each([
    [{ status: 'review' }, 'Waiting for your trainer to confirm.'],
    [{ status: 'review', pix: null }, 'Waiting for your trainer to confirm.'],
    [{ status: 'paid', paid: '2026-12-26' }, 'Paid on ' + fmtDate('2026-12-26', false, true)],
    [{ pix: null }, 'Arrange the payment with your trainer.'],
  ])('%j shows its text, no QR and no way to report', async (change, text) => {
    await open({ ...OPEN, ...change })
    expect(host.textContent).toContain(text)
    expect(host.querySelector('canvas')).toBeNull()
    expect(button('Copy Pix code')).toBeUndefined()
    expect(button('I have paid')).toBeUndefined()
  })

  it('a dead link says so', async () => {
    payInfo.mockRejectedValue(fail(404))
    await open(null)
    expect(host.textContent).toContain('This link is no longer valid.')
    expect(button('Try again')).toBeUndefined()
  })

  it('any other failure can be tried again', async () => {
    payInfo.mockRejectedValueOnce(fail(500)).mockResolvedValue(OPEN)
    await open(null)
    expect(host.textContent).toContain('Could not load')
    await click('Try again')
    expect(host.textContent).toContain('Carla')
  })

  describe('coming back to a page left open', () => {
    const show = (state = 'visible') => act(async () => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    afterEach(() => { delete document.visibilityState })

    it('reads the invoice again, only when it is visible', async () => {
      await open(OPEN)
      payInfo.mockResolvedValue({ ...OPEN, status: 'paid', paid: '2026-12-26' })
      await show('hidden')
      expect(payInfo).toHaveBeenCalledTimes(1)
      await show()
      expect(payInfo).toHaveBeenCalledTimes(2)
      expect(host.textContent).toContain('Paid on ' + fmtDate('2026-12-26', false, true))
    })

    it.each([
      ['no network', new TypeError('Failed to fetch')], ['a 500', fail(500)], ['a pause', fail(429)],
    ])('%s leaves the code on screen', async (_, e) => {
      await open(OPEN)
      payInfo.mockRejectedValue(e)
      await show()
      expect(payInfo).toHaveBeenCalledTimes(2)
      expect(host.querySelector('canvas')).toBeTruthy()
      expect(host.textContent).not.toContain('Could not load')
    })

    it('no network leaves "waiting" on screen after a report', async () => {
      await open(OPEN)
      reportPaid.mockResolvedValue({ ...OPEN, status: 'review' })
      await click('I have paid')
      payInfo.mockRejectedValue(new TypeError('Failed to fetch'))
      await show()
      expect(payInfo).toHaveBeenCalledTimes(2)
      expect(host.textContent).toContain('Waiting for your trainer to confirm.')
    })

    it('a 404 says the link is no longer valid, and is not asked about again', async () => {
      await open(OPEN)
      payInfo.mockRejectedValue(fail(404))
      await show()
      expect(host.textContent).toContain('This link is no longer valid.')
      await show()
      expect(payInfo).toHaveBeenCalledTimes(2)
    })

    it('an answer older than the report does not take it back', async () => {
      await open(OPEN)
      let answer, reported
      payInfo.mockReturnValue(new Promise(r => { answer = r }))
      reportPaid.mockReturnValue(new Promise(r => { reported = r }))
      await show()
      await click('I have paid')
      await show()
      expect(payInfo).toHaveBeenCalledTimes(2)
      await act(async () => reported({ ...OPEN, status: 'review' }))
      await act(async () => answer(OPEN))
      expect(host.textContent).toContain('Waiting for your trainer to confirm.')
    })
  })

  it('standalone links to the app without the query; inside the app it has a back button', async () => {
    await open(OPEN, { standalone: true })
    const a = [...host.querySelectorAll('a')].find(x => x.textContent === 'Go to the app')
    expect(a.getAttribute('href')).toBe(window.location.pathname)
    expect(host.querySelector('[data-back]')).toBeNull()
    await act(async () => root.render(<MemoryRouter><Pay code="abc" /></MemoryRouter>))
    expect(host.querySelector('[data-back="/invoices"]')).toBeTruthy()
    expect(host.textContent).not.toContain('Go to the app')
  })
})
