// A new invoice for a student, or the change of an open one (`invoice`). `onChanged` as in InvoiceRow.
// `plans`: the trainer's, to fill in a new one from.
import { useRef, useState } from 'react'
import { createInvoice, editInvoice } from '../lib/billing-api.js'
import { billingError } from '../lib/billing.js'
import { centsText, parseBRL } from '../lib/money.js'
import { t } from '../lib/i18n.js'
import { say } from '../views/trainer/Students.jsx'
import { Button } from './ui.jsx'

export default function InvoiceSheet({ sid, plans = [], invoice, onChanged, close }) {
  const [amount, setAmount] = useState(invoice ? centsText(invoice.amount) : '')
  const [due, setDue] = useState(invoice?.due || '')
  const [description, setDescription] = useState(invoice?.description || '')
  const [planId, setPlanId] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)

  // A second tap lets go of the plan and keeps the fields: with its planId, an invoice stands in for the
  // subscription's own on the same due date (api/billing.js), which a separate charge must not.
  const pick = p => {
    if (planId === p.id) { setPlanId(null); return }
    setPlanId(p.id); setAmount(centsText(p.amount)); setDescription(p.name); setErr(null)
  }
  const submit = async ev => {
    ev.preventDefault()
    if (inFlight.current) return
    const cents = parseBRL(amount)
    if (cents === null) { setErr(t('Enter an amount like 100,00')); return }
    inFlight.current = true; setBusy(true); setErr(null)
    // All three, always: a missing description would erase the stored one.
    const body = { amount: cents, due, description: description.trim() }
    try {
      const { student } = invoice ? await editInvoice(sid, invoice.id, body) : await createInvoice(sid, { ...body, ...(planId && { planId }) })
      onChanged(student); close()
    } catch (e) {
      // Paid, cancelled or gone meanwhile: there is nothing left to change here.
      // A new one with no answer at all may have been saved: sending the form again would charge twice,
      // so the fresh list has to be seen first.
      if (e?.status === 409 || e?.status === 404 || (!invoice && e?.status == null)) { say(e); onChanged(); close() }
      else setErr(billingError(e))
    } finally { inFlight.current = false; setBusy(false) }
  }
  return <form onSubmit={submit} noValidate>
    <h3 style={{ marginBottom: 12 }}>{invoice ? t('Edit invoice') : t('New invoice')}</h3>
    {!invoice && !!plans.length && <div className="chips" style={{ marginBottom: 10 }}>
      {plans.map(p => <button key={p.id} type="button" className={'chip nocap' + (planId === p.id ? ' on' : '')} aria-pressed={planId === p.id} onClick={() => pick(p)}>{p.name}</button>)}
    </div>}
    <input className="input" inputMode="decimal" autoComplete="off" placeholder={t('Amount (R$)')} aria-label={t('Amount (R$)')}
      value={amount} onChange={e => setAmount(e.target.value)} />
    <div className="small muted" style={{ margin: '10px 0 4px' }}>{t('Due date')}</div>
    <input className="input" type="date" aria-label={t('Due date')} value={due} onChange={e => setDue(e.target.value)} />
    <div style={{ height: 10 }} />
    <input className="input" autoComplete="off" placeholder={t('Description')} aria-label={t('Description')} maxLength={100}
      value={description} onChange={e => setDescription(e.target.value)} />
    {err && <div className="card small" role="alert" style={{ marginTop: 10, color: 'var(--red)' }}>{err}</div>}
    <div style={{ height: 14 }} />
    <Button variant="primary" type="submit" aria-disabled={busy}>{t('Save')}</Button>
  </form>
}
