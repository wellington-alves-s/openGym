// The cash book's categories, one kind at a time: the built-in ones listed, the trainer's own with a form
// that adds one or renames the one picked. `onSaved(cashbook)` takes each write's answer; `onStale()` reads
// the book again and resolves to it.
// A sheet keeps the props it was opened with, so the book lives here.
import { useEffect, useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { deleteCategory, putCategory } from '../lib/cashbook-api.js'
import { cashError, categoriesOf, newId } from '../lib/cashbook.js'
import { t } from '../lib/i18n.js'
import { confirmSheet } from '../sheets.jsx'
import { Button, Segmented } from './ui.jsx'

export default function CategoriesSheet({ book: opened, onSaved, onStale }) {
  const [book, setBook] = useState(opened)
  const [type, setType] = useState('out')
  const [editing, setEditing] = useState(null)
  const [name, setName] = useState('')
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const shown = useRef(true)
  useEffect(() => { shown.current = true; return () => { shown.current = false } }, [])
  // The id a new category of each kind gets: kept until an answer has it, so an add tried again after a
  // lost answer updates instead of adding, and the next one never renames it.
  const [ids] = useState(() => ({ in: newId(), out: newId() }))

  const fill = c => { setEditing(c?.id || null); setName(c?.name || ''); setErr(null) }
  // One request at a time: nothing moves the form, or asks to delete, while one is out.
  const idle = act => () => { if (!inFlight.current) act() }
  // Every book that arrives, a write's answer or a read after a failure.
  const take = cashbook => {
    for (const kind of ['in', 'out']) {
      const added = cashbook.categories.find(c => c.id === ids[kind])
      if (!added) continue
      ids[kind] = newId()
      // A lost add it brings leaves the form, or Add would make a second one.
      if (kind === type && !editing) setName(typed => (typed.trim() === added.name ? '' : typed))
    }
    // Renaming a category that is gone would create it again.
    if (editing && !cashbook.categories.some(c => c.id === editing)) { setEditing(null); setName('') }
    setBook(cashbook)
  }
  // `adding` is the category an add sends, to tell whether a failed one was saved after all.
  const run = async (write, done, adding) => {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setErr(null)
    try {
      const { cashbook } = await write()
      take(cashbook); done?.(); onSaved(cashbook)
    } catch (e) {
      if (shown.current) setErr(cashError(e))
      else useUI.getState().toast(cashError(e))
      // It may have been saved: read the book again, for this list and for My cash's.
      const next = await onStale()
      if (!next) return
      take(next)
      if (next.categories.some(c => c.id === adding?.id && c.name === adding.name)) setErr(null)
    } finally { inFlight.current = false; setBusy(false) }
  }
  const submit = ev => {
    ev.preventDefault()
    const body = { type, name: name.trim() }
    if (!body.name) { setErr(t('Enter a name')); return }
    const id = editing || ids[type]
    run(() => putCategory(id, body), () => fill(null), editing ? undefined : { id, name: body.name })
  }
  const remove = c => {
    const used = book.entries.filter(e => e.category === c.id).length
    confirmSheet({
      title: t('Delete the category {0}?', c.name), message: used ? t('Its entries ({0}) move to Other.', used) : undefined,
      confirmText: t('Delete'), danger: true,
      onConfirm: () => run(() => deleteCategory(c.id)),
    })
  }
  const pickType = next => idle(() => { if (next !== type) { setType(next); fill(null) } })()

  return <div>
    <h3 style={{ marginBottom: 12 }}>{t('Categories')}</h3>
    <Segmented options={[{ value: 'out', label: t('Expenses') }, { value: 'in', label: t('Income') }]} value={type} onChange={pickType} />
    <ul style={{ listStyle: 'none', margin: '12px 0 16px', padding: 0 }}>
      {categoriesOf(book, type).map(c => <li key={c.id} className="row between" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
        <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{c.name}</span>
        {!c.builtin && <div className="row" style={{ gap: 4 }}>
          <Button size="sm" type="button" onClick={idle(() => fill(c))}>{t('Edit')}</Button>
          <Button size="sm" type="button" onClick={idle(() => remove(c))}>{t('Delete')}</Button>
        </div>}
      </li>)}
    </ul>
    <form onSubmit={submit} noValidate>
      <div className="small muted" style={{ marginBottom: 8 }}>{editing ? t('Edit') : t('New category')}</div>
      <input className="input" autoComplete="off" placeholder={t('Name')} aria-label={t('Name')} maxLength={40}
        value={name} onChange={e => setName(e.target.value)} />
      {err && <div className="card small" role="alert" style={{ marginTop: 10, color: 'var(--red)' }}>{err}</div>}
      <div style={{ height: 14 }} />
      <Button variant="primary" type="submit" aria-disabled={busy}>{editing ? t('Save') : t('Add')}</Button>
      {editing && <Button variant="ghost" type="button" onClick={idle(() => fill(null))}>{t('Cancel')}</Button>}
    </form>
  </div>
}
