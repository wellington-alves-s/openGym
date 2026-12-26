// What a trainer's screens read off GET /api/trainer/billing. A student the server marked `unreadable`
// carries no invoices: check that first, it is not the same as having none.
import { addDays } from './program.js'
import { t } from './i18n.js'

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

// The server's refusals are English; the ones a person can run into, in theirs.
const REFUSALS = {
  'bad-key': () => t('Check the Pix key for the type you picked.'),
  'bad-name': () => t('Enter a name'),
  'bad-city': () => t('Enter a city'),
  'bad-date': () => t('Choose a valid date'),
  'plan-in-use': () => t('A student is on this plan. Stop their billing plan first.'),
  'bad-transition': () => t('The invoice changed somewhere else'),
  'not-open': () => t('The invoice changed somewhere else'),
  'has-invoices': () => t('This student has invoices. Cancel them or make the student inactive.'),
}
export const billingError = e => REFUSALS[e?.data?.code]?.() || e?.data?.error || e?.message || t('Could not save. Try again.')
