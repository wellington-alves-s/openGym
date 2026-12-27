// The trainer's money: what came in, what is still to come and what is late, over the invoices behind
// each figure, and beside it the trainer's own cash book (CashBook.jsx, ?tab=cash). Nothing here is kept
// on the device.
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useUI } from '../../store/useUI.js'
import { isOverdue, monthTotals } from '../../lib/billing.js'
import { fmtBRL } from '../../lib/money.js'
import { MONTHS_LONG, isoOf, todayISO } from '../../lib/format.js'
import { t } from '../../lib/i18n.js'
import { Button, Segmented } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import InvoiceRow from '../../components/InvoiceRow.jsx'
import PixSheet from '../../components/PixSheet.jsx'
import PlansSheet from '../../components/PlansSheet.jsx'
import { LoadFailed } from './Students.jsx'
import { useBilling } from './use-billing.js'
import CashBook from './CashBook.jsx'

// Which invoices each filter lists. Open and paid follow the month shown, as their figures do.
const FILTERS = {
  open: (x, month, today) => (x.status === 'review' || (x.status === 'open' && !isOverdue(x, today))) && x.due.startsWith(month),
  paid: (x, month) => x.status === 'paid' && x.paid.startsWith(month),
  overdue: (x, month, today) => isOverdue(x, today),
  cancelled: (x, month) => x.status === 'cancelled' && x.due.startsWith(month),
}
const line = i => ({ padding: '12px 14px', borderTop: i ? '1px solid var(--separator, rgba(128,128,128,.2))' : 'none' })
const bare = { listStyle: 'none', margin: 0, padding: 0 }

export default function Finance() {
  const { data, load, apply, saved } = useBilling()
  const [picked, setPicked] = useState(null)
  const [filter, setFilter] = useState('open')
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'cash' ? 'cash' : 'students'
  const title = <>
    <h2 style={{ margin: '8px 0 16px' }}>{t('Finance')}</h2>
    <Segmented value={tab} onChange={v => setParams(v === 'cash' ? { tab: v } : {}, { replace: true })}
      options={[{ value: 'students', label: t('Students') }, { value: 'cash', label: t('My cash') }]} />
    <div style={{ height: 12 }} />
  </>
  if (!data?.students) return <div className="narrow">{title}{data === 'failed' && <LoadFailed load={load} />}</div>

  const { settings, students } = data
  // With no zone saved the server's today is UTC's, already tomorrow late in a Brazilian evening.
  const today = tab === 'cash' && !settings.tz ? todayISO() : data.today
  const month = picked || today.slice(0, 7)
  const year = +month.slice(0, 4), m = +month.slice(5, 7) - 1
  const step = n => setPicked(isoOf(new Date(year, m + n, 1)).slice(0, 7))
  const stepper = <div className="row between" style={{ marginBottom: 8 }}>
    <button type="button" className="iconbtn" onClick={() => step(-1)} aria-label={t('Previous month')}><Icon name="chevronLeft" /></button>
    <h3 style={{ margin: 0 }}>{t(MONTHS_LONG[m])} {year}</h3>
    <button type="button" className="iconbtn" onClick={() => step(1)} aria-label={t('Next month')}><Icon name="chevronRight" /></button>
  </div>
  if (tab === 'cash') return <div className="narrow">
    {title}
    <CashBook students={students} today={today} month={month} stepper={stepper} onMonth={setPicked} />
  </div>
  const totals = monthTotals(students, month, today)
  const unreadable = students.filter(s => s.unreadable)
  const newestFirst = filter === 'paid' || filter === 'cancelled'
  const when = x => (filter === 'paid' ? x.paid : x.due)
  const listed = students.filter(s => !s.unreadable)
    .flatMap(student => student.invoices.filter(x => FILTERS[filter](x, month, today)).map(invoice => ({ student, invoice })))
    .sort((a, b) => (newestFirst ? -1 : 1) * when(a.invoice).localeCompare(when(b.invoice)))
  const onChanged = student => (student ? apply(student) : load())
  const rows = list => list.map(({ student, invoice }, i) => <li key={student.id + invoice.id} style={line(i)}>
    <InvoiceRow student={student} invoice={invoice} today={today} onChanged={onChanged} showName />
  </li>)
  const openSheet = Sheet => useUI.getState().openSheet(close => <Sheet settings={settings} onSaved={saved} close={close} />)
  const figure = (key, label, cents, extra, color) => <div data-fig={key} style={{ marginBottom: 10 }}>
    <div className="row between">
      <span className="small muted">{label}</span>
      <strong style={{ fontSize: 22, color }}>{fmtBRL(cents)}</strong>
    </div>
    {extra && <div className="small dim" style={{ textAlign: 'end' }}>{extra}</div>}
  </div>

  return <div className="narrow">
    {title}
    {!settings.pix && <div className="card">
      <div className="small muted" style={{ marginBottom: 10 }}>{t('Set up Pix so your students can pay from the link.')}</div>
      <Button size="sm" onClick={() => openSheet(PixSheet)}>{t('Pix settings')}</Button>
    </div>}
    {!!unreadable.length && <div className="card small" role="alert" style={{ color: 'var(--red)' }}>
      {t('Could not load')}: {unreadable.map(s => s.name || t('A student')).join(', ')}
    </div>}
    {stepper}
    <div className="card">
      {figure('received', t('Received this month'), totals.received, t('This year: {0}', fmtBRL(totals.year)))}
      {figure('open', t('Open this month'), totals.open)}
      {figure('overdue', t('Overdue (all)'), totals.overdue, null, totals.overdue ? 'var(--red)' : undefined)}
    </div>
    <div data-fig="review">
      <h4 className="sec">{t('To confirm')} ({totals.review.length})</h4>
      {!!totals.review.length && <ul className="card" style={bare} aria-label={t('To confirm')}>{rows(totals.review)}</ul>}
    </div>
    <div className="chips" style={{ margin: '16px 0 12px' }}>
      {[['open', t('Open invoices')], ['paid', t('Paid invoices')], ['overdue', t('Overdue invoices')], ['cancelled', t('Cancelled invoices')]]
        .map(([key, label]) => <button key={key} className={'chip nocap' + (filter === key ? ' on' : '')} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
    </div>
    <div data-list>
      {listed.length ? <ul className="card" style={bare}>{rows(listed)}</ul> : <div className="card muted">{t('No match')}</div>}
    </div>
    <div className="row" style={{ flexWrap: 'wrap' }}>
      <Button size="sm" onClick={() => openSheet(PlansSheet)}>{t('Plans')}</Button>
      <Button size="sm" onClick={() => openSheet(PixSheet)}>{t('Pix settings')}</Button>
    </div>
  </div>
}
