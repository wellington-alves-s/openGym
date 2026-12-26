import { describe, expect, it } from 'vitest'
import { billingStatus, isOverdue, monthTotals } from './billing.js'

const today = '2026-12-26'
const inv = (status, due, amount, more) => ({ id: status + due, status, due, amount, ...more })

describe('isOverdue', () => {
  it('is an open invoice whose day has passed', () => {
    expect(isOverdue(inv('open', '2026-12-25'), today)).toBe(true)
    expect(isOverdue(inv('open', today), today)).toBe(false)
    for (const status of ['review', 'paid', 'cancelled']) expect(isOverdue(inv(status, '2026-12-01'), today)).toBe(false)
  })
})

describe('billingStatus', () => {
  const status = (invoices, subscription = null) => billingStatus({ invoices, subscription }, today, 5)

  it('puts overdue before due, due before ok, and none last', () => {
    expect(status([inv('open', '2026-12-27'), inv('open', '2026-12-01')])).toBe('overdue')
    expect(status([inv('paid', '2026-11-01'), inv('open', '2026-12-31')])).toBe('due')
    expect(status([inv('open', today)])).toBe('due')
    expect(status([inv('open', '2027-01-01')])).toBe('ok')
    expect(status([inv('review', '2026-12-01')])).toBe('ok')
    expect(status([inv('cancelled', '2026-12-01')])).toBe('ok')
    expect(status([], { planId: 'p', day: 5, next: '2027-01-05' })).toBe('ok')
    expect(status([])).toBe('none')
  })
})

describe('monthTotals', () => {
  const ana = {
    id: 'a', invoices: [
      inv('paid', '2026-11-28', 1, { paid: '2026-12-02' }),
      inv('paid', '2026-12-05', 2, { paid: '2026-11-30' }),
      inv('paid', '2025-12-05', 4, { paid: '2025-12-05' }),
      inv('open', '2026-12-30', 8),
      inv('open', '2027-01-05', 16),
      inv('open', '2026-10-05', 32),
      inv('open', '2026-12-10', 64),
      inv('review', '2026-12-01', 128),
      inv('cancelled', '2026-12-01', 256)
    ]
  }
  const bia = { id: 'b', invoices: [inv('review', '2026-09-01', 512)] }

  it('sums what came in, what is open in the month and what is overdue from any month', () => {
    const totals = monthTotals([ana, { id: 'x', unreadable: true }, bia], '2026-12', today)
    expect(totals).toEqual({
      received: 1,
      year: 3,
      open: 8 + 128,
      overdue: 32 + 64,
      review: [{ student: ana, invoice: ana.invoices[7] }, { student: bia, invoice: bia.invoices[0] }]
    })
  })
})
