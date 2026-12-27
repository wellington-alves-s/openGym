import { describe, expect, it } from 'vitest'
import { monthTotals } from './billing.js'
import { cashError, categoriesOf, categoryLabel, monthBook, newId } from './cashbook.js'

const paid = (id, amount, date) => ({ id, status: 'paid', amount, paid: date, due: date, description: 'Monthly ' + id })
const students = [
  { id: 's1', name: 'Ana', invoices: [paid('i1', 30000, '2026-12-04'), paid('i2', 7000, '2026-11-30'), { id: 'i3', status: 'open', amount: 100, due: '2026-12-30', description: '' }] },
  { id: 's2', name: 'Bia', invoices: [paid('i4', 600, '2026-12-31')] }
]
const entry = (id, type, amount, date, category) => ({ id, type, amount, date, category, description: '' })
const book = {
  categories: [{ id: 'own-in-1', type: 'in', name: 'Events' }, { id: 'own-out1', type: 'out', name: 'Snacks' }],
  entries: [
    entry('e1', 'in', 5000, '2026-12-10', 'classes'),
    entry('e2', 'out', 65000, '2026-12-03', 'rent'),
    entry('e3', 'out', 900, '2027-01-01', 'own-out1')
  ]
}
const none = { categories: [], entries: [] }

describe('monthBook', () => {
  it('adds paid invoices to hand-made entries', () => {
    const m = monthBook(book, students, '2026-12')
    expect([m.income, m.expense, m.balance]).toEqual([35600, 65000, -29400])
    expect(m.unread).toEqual([])
    expect(m.rows.map(r => r.date)).toEqual(['2026-12-31', '2026-12-10', '2026-12-04', '2026-12-03'])
    expect(m.rows[0]).toEqual({ kind: 'invoice', id: 'i4', type: 'in', amount: 600, date: '2026-12-31', category: null, description: 'Monthly i4', studentId: 's2', name: 'Bia' })
    expect(m.rows[1]).toEqual({ kind: 'entry', ...book.entries[0] })
  })

  it('counts exactly what "Received this month" counts', () => {
    for (const month of ['2026-11', '2026-12', '2027-01']) {
      const m = monthBook(none, students, month)
      const { received } = monthTotals(students, month, '2026-12-26')
      expect(m.income).toBe(received)
      expect(m.rows.reduce((sum, r) => sum + r.amount, 0)).toBe(received)
    }
  })

  it('takes each month by itself, future ones too, and is all zeros when empty', () => {
    expect(monthBook(book, students, '2027-01')).toMatchObject({ income: 0, expense: 900, balance: -900 })
    expect(monthBook(none, [], '2026-12')).toEqual({ income: 0, expense: 0, balance: 0, unread: [], rows: [] })
  })

  it('shows no income or balance when a student cannot be read', () => {
    const m = monthBook(book, [...students, { id: 's9', name: 'Caio', unreadable: true }], '2026-12')
    expect(m).toMatchObject({ income: null, balance: null, expense: 65000, unread: ['Caio'] })
    expect(m.rows).toHaveLength(4)
  })

  it('names a student with no readable name, and still leaves income and balance out', () => {
    const m = monthBook(book, [...students, { id: 's9', name: '', unreadable: true }], '2026-12')
    expect(m).toMatchObject({ income: null, balance: null, unread: ['A student'] })
  })

  it('lists the newest first, of one day too, without touching the book', () => {
    const day = { categories: [], entries: ['e1', 'e2', 'e3'].map(id => entry(id, 'out', 100, '2026-12-05', 'rent')) }
    expect(monthBook(day, [], '2026-12').rows.map(r => r.id)).toEqual(['e3', 'e2', 'e1'])
    expect(day.entries.map(e => e.id)).toEqual(['e1', 'e2', 'e3'])
  })

  it('keeps and counts an entry whose category is gone', () => {
    const gone = { categories: [], entries: [entry('e9', 'out', 250, '2026-12-05', 'gone0000')] }
    const m = monthBook(gone, [], '2026-12')
    expect(m.expense).toBe(250)
    expect(m.rows).toHaveLength(1)
    expect(categoryLabel(gone, 'out', m.rows[0].category)).toBe('Other')
  })
})

describe('categories', () => {
  it('lists own categories before Other', () => {
    expect(categoriesOf(book, 'in')).toEqual([
      { id: 'classes', name: 'Single classes', builtin: true },
      { id: 'own-in-1', name: 'Events', builtin: false },
      { id: 'other-in', name: 'Other', builtin: true }
    ])
    // The ids are the server's, api/cashbook.js.
    expect(categoriesOf(book, 'out').map(c => c.id)).toEqual(['rent', 'transport', 'equipment', 'taxes', 'marketing', 'courses', 'own-out1', 'other-out'])
    expect(categoriesOf(none, 'out').map(c => c.name)).toEqual(['Gym rent', 'Transport', 'Equipment', 'Taxes and fees', 'Advertising', 'Courses', 'Other'])
  })

  it('names a category of its own type only', () => {
    expect(categoryLabel(book, 'out', 'rent')).toBe('Gym rent')
    expect(categoryLabel(book, 'out', 'own-out1')).toBe('Snacks')
    expect(categoryLabel(book, 'in', 'own-out1')).toBe('Other')
  })
})

it('makes ids the server takes', () => {
  expect(newId()).toMatch(/^[0-9a-f]{32}$/)
  expect(newId()).not.toBe(newId())
})

it('words every refusal', () => {
  const failed = 'Could not save. Try again.'
  const words = {
    'bad-category': 'Choose a category',
    'bad-amount': 'Enter an amount like 100,00',
    'bad-date': 'Choose a valid date',
    'bad-name': 'Enter a name',
    'too-many-entries': 'The cash book is full. Delete old entries first.',
    'too-many-categories': 'Up to 30 categories of each kind.',
    'bad-id': failed,
    'bad-type': failed,
    'bad-description': failed
  }
  for (const [code, text] of Object.entries(words)) expect(cashError({ data: { code } }), code).toBe(text)
  // Some of the server's 400s and 413s carry no code; its English never reaches the screen.
  expect(cashError({ data: { error: 'payload too large' }, message: 'payload too large' })).toBe(failed)
  expect(cashError({ data: { code: 'something-new', error: 'something new' } })).toBe(failed)
  expect(cashError(new Error('Failed to fetch'))).toBe(failed)
})
