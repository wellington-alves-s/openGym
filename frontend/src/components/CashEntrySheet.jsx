// A new entry of the trainer's cash book, or the change of one (`entry`). `onSaved(cashbook, entry)` takes
// a write's answer (no entry after a delete, no cashbook when only the read after it showed the write);
// `onStale()` reads the book again and resolves to it.
// A sheet keeps the props it was opened with, so the book lives here.
import { useEffect, useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { deleteEntry, putEntry } from '../lib/cashbook-api.js'
import { cashError, categoriesOf, newId } from '../lib/cashbook.js'
import { centsText, parseBRL } from '../lib/money.js'
import { t } from '../lib/i18n.js'
import { useRevealActiveChip } from '../lib/use-sheet-keyboard.js'
import { confirmSheet } from '../sheets.jsx'
import { Button, Segmented } from './ui.jsx'

export default function CashEntrySheet({ book: opened, entry, today, type: startType, onSaved, onStale, close }) {
  const [book, setBook] = useState(opened)
  const [type, setType] = useState(entry?.type || startType)
  const [amount, setAmount] = useState(entry ? centsText(entry.amount) : '')
  const [date, setDate] = useState(entry?.date || today)
  const [category, setCategory] = useState(entry?.category || null)
  const [description, setDescription] = useState(entry?.description || '')
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const shown = useRef(true)
  useEffect(() => { shown.current = true; return () => { shown.current = false } }, [])
  // One id for the life of the sheet: sent again after a lost answer, it updates instead of adding.
  const [id] = useState(() => entry?.id || newId())
  const categories = categoriesOf(book, type)
  const picked = categories.some(c => c.id === category) ? category : null
  // An entry of a far category must not open with nothing looking picked.
  const strip = useRef(null)
  useRevealActiveChip(strip, picked)

  const run = async (write, sent) => {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setErr(null)
    try {
      const { cashbook } = await write()
      onSaved(cashbook, sent); close()
    } catch (e) {
      // It may have been saved with only the answer lost, or the category deleted on another device.
      const next = await onStale()
      // `sent` is what the server would keep; with none it was a delete. A read that failed proves nothing.
      const done = next && (sent
        ? next.entries.some(x => Object.keys(sent).every(k => x[k] === sent[k]))
        : !next.entries.some(x => x.id === id))
      // The read put the book on screen, unless a later write has: not to be handed over again.
      if (done) { onSaved(null, sent); close(); return }
      if (next) setBook(next)
      if (shown.current) setErr(cashError(e))
      else useUI.getState().toast(cashError(e))
    } finally { inFlight.current = false; setBusy(false) }
  }
  const submit = ev => {
    ev.preventDefault()
    const cents = parseBRL(amount)
    if (cents === null) { setErr(t('Enter an amount like 100,00')); return }
    if (!picked) { setErr(t('Choose a category')); return }
    const body = { type, amount: cents, date, category: picked, description: description.trim() }
    run(() => putEntry(id, body), { id, ...body })
  }
  // Not asked during a write: `run` would drop the confirmed delete without a word.
  const remove = () => inFlight.current || confirmSheet({
    title: t('Delete this entry?'), confirmText: t('Delete'), danger: true, onConfirm: () => run(() => deleteEntry(id)),
  })
  const pickType = next => { if (next !== type) { setType(next); setCategory(null) } }

  return <form onSubmit={submit} noValidate>
    <h3 style={{ marginBottom: 12 }}>{entry ? t('Edit entry') : t('New entry')}</h3>
    <Segmented options={[{ value: 'out', label: t('Expense entry') }, { value: 'in', label: t('Income entry') }]} value={type} onChange={pickType} />
    <div style={{ height: 10 }} />
    <input className="input" inputMode="decimal" autoComplete="off" placeholder={t('Amount (R$)')} aria-label={t('Amount (R$)')}
      value={amount} onChange={e => setAmount(e.target.value)} />
    <div className="small muted" style={{ margin: '10px 0 4px' }}>{t('Date')}</div>
    <input className="input" type="date" aria-label={t('Date')} value={date} onChange={e => setDate(e.target.value)} />
    <div className="chips" ref={strip} style={{ margin: '10px 0' }}>
      {categories.map(c => <button key={c.id} type="button" className={'chip nocap' + (picked === c.id ? ' on' : '')} aria-pressed={picked === c.id}
        onClick={() => { setCategory(c.id); setErr(null) }}>{c.name}</button>)}
    </div>
    <input className="input" autoComplete="off" placeholder={t('Description')} aria-label={t('Description')} maxLength={100}
      value={description} onChange={e => setDescription(e.target.value)} />
    {type === 'in' && <div className="small muted" style={{ marginTop: 8 }}>{t('Paid student invoices are already counted.')}</div>}
    {err && <div className="card small" role="alert" style={{ marginTop: 10, color: 'var(--red)' }}>{err}</div>}
    <div style={{ height: 14 }} />
    <Button variant="primary" type="submit" aria-disabled={busy}>{t('Save')}</Button>
    {entry && <><div style={{ height: 8 }} /><Button variant="danger" type="button" aria-disabled={busy} onClick={remove}>{t('Delete')}</Button></>}
  </form>
}
