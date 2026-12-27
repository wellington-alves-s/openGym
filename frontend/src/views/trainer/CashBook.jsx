// "My cash": the trainer's own income and expenses of the month, with the paid invoices counted in.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUI } from '../../store/useUI.js'
import { categoryLabel, monthBook } from '../../lib/cashbook.js'
import { fmtBRL } from '../../lib/money.js'
import { t } from '../../lib/i18n.js'
import { Button } from '../../components/ui.jsx'
import CashEntrySheet from '../../components/CashEntrySheet.jsx'
import CategoriesSheet from '../../components/CategoriesSheet.jsx'
import { useCashbook } from './use-cashbook.js'

// The type each filter keeps in the list; the figures are always of the whole month.
const TYPES = { all: null, in: 'in', out: 'out' }

export default function CashBook({ students, today, month, stepper, onMonth }) {
  const nav = useNavigate()
  const { book, load, saved } = useCashbook()
  const [filter, setFilter] = useState('all')
  if (book === 'failed') return <>
    {stepper}
    <div className="card" role="alert">
      <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
      <Button size="sm" icon="reset" type="button" onClick={load}>{t('Try again')}</Button>
    </div>
  </>
  if (!book) return stepper

  const { income, expense, balance, unread, rows } = monthBook(book, students, month)
  const listed = rows.filter(r => !TYPES[filter] || r.type === TYPES[filter])
  // An entry the screen would not show moves it there (month, and All over a chip that hides it), so it
  // does not seem lost. No `cashbook` when a read already brought it. A month is picked only to move.
  const onSaved = (cashbook, entry) => {
    if (cashbook) saved(cashbook)
    if (!entry) return
    if (!entry.date.startsWith(month)) onMonth(entry.date.slice(0, 7))
    setFilter(f => (TYPES[f] && TYPES[f] !== entry.type ? 'all' : f))
  }
  const openEntry = entry => useUI.getState().openSheet(close => <CashEntrySheet book={book} entry={entry} today={today}
    type={filter === 'in' ? 'in' : 'out'} onSaved={onSaved} onStale={load} close={close} />)
  const openCategories = () => useUI.getState().openSheet(close => <CategoriesSheet book={book} onSaved={saved} onStale={load} close={close} />)
  const figure = (key, label, cents, color) => <div data-fig={key} className="row between" style={{ marginBottom: 10 }}>
    <span className="small muted">{label}</span>
    <strong style={{ fontSize: 22, color }}>{cents === null ? '–' : fmtBRL(cents)}</strong>
  </div>

  return <>
    {stepper}
    <div className="card">
      {figure('income', t('Income'), income)}
      {figure('expense', t('Expenses'), expense)}
      {figure('balance', t('Balance'), balance, balance < 0 ? 'var(--red)' : undefined)}
      {!!unread.length && <div className="small" role="alert" style={{ color: 'var(--red)' }}>
        {t('Income and balance are left out: could not load {0}.', unread.join(', '))}
      </div>}
    </div>
    <div className="chips" style={{ margin: '16px 0 12px' }}>
      {[['all', t('All')], ['in', t('Income')], ['out', t('Expenses')]].map(([key, label]) =>
        <button type="button" key={key} className={'chip nocap' + (filter === key ? ' on' : '')} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
    </div>
    {listed.length ? <div className="sect-b" style={{ marginBottom: 12 }}>
      {listed.map(r => <button type="button" className="lrow tap" key={r.kind + r.id + (r.studentId || '')} data-row={r.id}
        onClick={() => (r.kind === 'invoice' ? nav('/students/' + r.studentId) : openEntry(r))}>
        <span className="lrow-m">
          <span className="lrow-t" style={{ overflowWrap: 'anywhere' }}>{r.kind === 'invoice' ? r.name + ' · ' + t('Monthly fees') : categoryLabel(book, r.type, r.category)}</span>
          <span className="lrow-s">{r.date.slice(8) + '/' + r.date.slice(5, 7)}</span>
          {r.description && <span className="lrow-s dim" style={{ overflowWrap: 'anywhere' }}>{r.description}</span>}
        </span>
        <span className="lrow-v" style={{ whiteSpace: 'nowrap' }}>{(r.type === 'in' ? '+ ' : '− ') + fmtBRL(r.amount)}</span>
      </button>)}
    </div> : <div className="card muted">{rows.length ? t('No match') : t('Nothing this month')}</div>}
    <div className="row" style={{ flexWrap: 'wrap' }}>
      <Button size="sm" icon="plus" type="button" onClick={() => openEntry()}>{t('New entry')}</Button>
      <Button size="sm" type="button" onClick={openCategories}>{t('Categories')}</Button>
    </div>
  </>
}
