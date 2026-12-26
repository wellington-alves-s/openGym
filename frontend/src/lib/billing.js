// What a trainer's screens read off GET /api/trainer/billing. A student the server marked `unreadable`
// carries no invoices: check that first, it is not the same as having none.
import { addDays } from './program.js'

// The same rule as api/billing.js. Never stored.
export const isOverdue = (inv, today) => inv.status === 'open' && inv.due < today

export function billingStatus(student, today, advanceDays) {
  const { invoices, subscription } = student
  if (invoices.some(x => isOverdue(x, today))) return 'overdue'
  const soon = addDays(today, advanceDays)
  if (invoices.some(x => x.status === 'open' && x.due <= soon)) return 'due'
  return subscription || invoices.length ? 'ok' : 'none'
}

// `month` is 'YYYY-MM'. `overdue` and `review` take every month.
export function monthTotals(students, month, today) {
  const totals = { received: 0, year: 0, open: 0, overdue: 0, review: [] }
  for (const student of students) {
    if (student.unreadable) continue
    for (const invoice of student.invoices) {
      const { status, amount, due, paid } = invoice
      if (status === 'paid') {
        if (paid.startsWith(month)) totals.received += amount
        if (paid.startsWith(month.slice(0, 4))) totals.year += amount
      } else if (isOverdue(invoice, today)) totals.overdue += amount
      else if (status === 'open' || status === 'review') {
        if (due.startsWith(month)) totals.open += amount
        if (status === 'review') totals.review.push({ student, invoice })
      }
    }
  }
  return totals
}
