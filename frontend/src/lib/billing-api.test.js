import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./api.js', () => ({ api: vi.fn(async () => ({})) }))

const { api } = await import('./api.js')
const b = await import('./billing-api.js')

beforeEach(() => api.mockClear())

const call = () => { const [path, opts] = api.mock.calls.at(-1); return [opts?.method || 'GET', path, opts?.body && JSON.parse(opts.body)] }
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
const S = '/api/trainer/students/s%2F1/billing'

describe('billing-api', () => {
  it('sends every trainer write with the device’s time zone, over any stored one', async () => {
    const writes = [
      [() => b.saveBillingSettings({ pix: null, advanceDays: 3, tz: null }), 'PUT', '/api/trainer/billing/settings', { pix: null, advanceDays: 3 }],
      [() => b.createPlan({ name: 'M' }), 'POST', '/api/trainer/billing/plans', { name: 'M' }],
      [() => b.updatePlan('p/1', { name: 'M' }), 'PUT', '/api/trainer/billing/plans/p%2F1', { name: 'M' }],
      [() => b.deletePlan('p1'), 'DELETE', '/api/trainer/billing/plans/p1', {}],
      [() => b.setSubscription('s/1', { planId: 'p', firstDue: '2027-01-05' }), 'PUT', S + '/subscription', { planId: 'p', firstDue: '2027-01-05' }],
      [() => b.setBlock('s/1', true), 'PUT', S + '/block', { on: true }],
      [() => b.createInvoice('s/1', { amount: 1 }), 'POST', S + '/invoices', { amount: 1 }],
      [() => b.editInvoice('s/1', 'i/1', { amount: 2 }), 'PUT', S + '/invoices/i%2F1', { amount: 2 }],
      [() => b.invoiceAction('s/1', 'i1', 'pay', 'cash'), 'POST', S + '/invoices/i1/pay', { method: 'cash' }],
      [() => b.invoiceAction('s/1', 'i1', 'confirm'), 'POST', S + '/invoices/i1/confirm', {}]
    ]
    for (const [run, method, path, body] of writes) {
      await run()
      expect(call()).toEqual([method, path, { ...body, tz }])
    }
  })

  it('reads without a body, and reports a payment with no time zone', async () => {
    await b.getBilling()
    expect(call()).toEqual(['GET', '/api/trainer/billing', undefined])
    await b.myInvoices()
    expect(call()).toEqual(['GET', '/api/student/invoices', undefined])
    await b.payInfo('a/b')
    expect(call()).toEqual(['GET', '/api/pay/a%2Fb', undefined])
    await b.reportPaid('a/b')
    expect(call()).toEqual(['POST', '/api/pay/a%2Fb/reported', undefined])
  })
})
