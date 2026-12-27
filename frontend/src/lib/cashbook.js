// The trainer's cash book, computed from GET /api/trainer/cashbook and the invoices of
// GET /api/trainer/billing. Money is whole centavos, the sign comes from `type`.
import { monthTotals } from './billing.js'
import { t } from './i18n.js'

// The ids of BUILTIN in api/cashbook.js, "Other" last. Change both together.
const BUILTIN = {
  in: { classes: () => t('Single classes'), 'other-in': () => t('Other') },
  out: {
    rent: () => t('Gym rent'),
    transport: () => t('Transport'),
    equipment: () => t('Equipment'),
    taxes: () => t('Taxes and fees'),
    marketing: () => t('Advertising'),
    courses: () => t('Courses'),
    'other-out': () => t('Other')
  }
}

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')

export function categoriesOf(book, type) {
  const builtins = Object.entries(BUILTIN[type]).map(([id, name]) => ({ id, name: name(), builtin: true }))
  const own = book.categories.filter(c => c.type === type).map(c => ({ id: c.id, name: c.name, builtin: false }))
  return [...builtins.slice(0, -1), ...own, builtins.at(-1)]
}

export const categoryLabel = (book, type, id) => categoriesOf(book, type).find(c => c.id === id)?.name ?? t('Other')

// `month` is 'YYYY-MM'. With a student unread, income and balance are null: they would look complete.
export function monthBook(book, students, month) {
  const unread = students.filter(s => s.unreadable).map(s => s.name || t('A student'))
  // Of one day the one added last comes first: reverse() is of filter's copy, never of the book.
  const rows = book.entries.filter(e => e.date.startsWith(month)).reverse().map(e => ({ kind: 'entry', ...e }))
  for (const { id: studentId, name, unreadable, invoices } of students) {
    if (unreadable) continue
    for (const { id, status, amount, paid, description } of invoices) {
      if (status === 'paid' && paid.startsWith(month)) rows.push({ kind: 'invoice', id, type: 'in', amount, date: paid, category: null, description, studentId, name })
    }
  }
  rows.sort((a, b) => b.date.localeCompare(a.date))
  const sum = list => list.reduce((total, r) => total + r.amount, 0)
  const expense = sum(rows.filter(r => r.type === 'out'))
  // The invoices' share is "Received this month" itself; `today` does not change it.
  const income = unread.length ? null : monthTotals(students, month, '').received + sum(rows.filter(r => r.kind === 'entry' && r.type === 'in'))
  return { income, expense, balance: income === null ? null : income - expense, unread, rows }
}

const REFUSALS = {
  'bad-category': () => t('Choose a category'),
  'bad-amount': () => t('Enter an amount like 100,00'),
  'bad-date': () => t('Choose a valid date'),
  'bad-name': () => t('Enter a name'),
  'too-many-entries': () => t('The cash book is full. Delete old entries first.'),
  'too-many-categories': () => t('Up to 30 categories of each kind.'),
}
// Never the server's English: some of its refusals carry no code.
export const cashError = e => REFUSALS[e?.data?.code]?.() || t('Could not save. Try again.')
