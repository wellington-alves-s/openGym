// The trainer's billing plans: the list, and one form that adds a plan or changes the one picked.
// A sheet keeps the props it was opened with, so the list lives here, taken from each answer.
import { useRef, useState } from 'react'
import { createPlan, deletePlan, updatePlan } from '../lib/billing-api.js'
import { billingError } from '../lib/billing.js'
import { centsText, fmtBRL, parseBRL } from '../lib/money.js'
import { t } from '../lib/i18n.js'
import { confirmSheet } from '../sheets.jsx'
import { Button, Segmented } from './ui.jsx'

const cycleLabel = c => (c === 'monthly' ? t('Monthly') : c === 'quarterly' ? t('Quarterly') : t('One-off'))

export default function PlansSheet({ settings, onSaved }) {
  const [plans, setPlans] = useState(settings.plans)
  const [editing, setEditing] = useState(null)
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [cycle, setCycle] = useState('monthly')
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)

  const fill = p => {
    setEditing(p?.id || null); setName(p?.name || ''); setAmount(p ? centsText(p.amount) : ''); setCycle(p?.cycle || 'monthly'); setErr(null)
  }
  const run = async (write, done) => {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setErr(null)
    try {
      const { settings: next } = await write()
      setPlans(next.plans); done?.(); onSaved(next)
    } catch (e) {
      setErr(billingError(e))
    } finally { inFlight.current = false; setBusy(false) }
  }
  const submit = ev => {
    ev.preventDefault()
    const cents = parseBRL(amount)
    if (cents === null) { setErr(t('Enter an amount like 100,00')); return }
    const plan = { name: name.trim(), amount: cents, cycle }
    run(() => (editing ? updatePlan(editing, plan) : createPlan(plan)), () => fill(null))
  }
  const remove = p => confirmSheet({
    title: t('Delete {0}?', p.name), confirmText: t('Delete'), danger: true,
    onConfirm: () => run(() => deletePlan(p.id), () => { if (editing === p.id) fill(null) }),
  })

  return <div>
    <h3 style={{ marginBottom: 12 }}>{t('Plans')}</h3>
    {!!plans.length && <ul style={{ listStyle: 'none', margin: '0 0 16px', padding: 0 }}>
      {plans.map(p => <li key={p.id} className="row between" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <strong style={{ overflowWrap: 'anywhere' }}>{p.name}</strong>
          <div className="small muted">{fmtBRL(p.amount)} · {cycleLabel(p.cycle)}</div>
        </div>
        <div className="row" style={{ gap: 4 }}>
          <Button size="sm" onClick={() => fill(p)}>{t('Edit')}</Button>
          <Button size="sm" onClick={() => remove(p)}>{t('Delete')}</Button>
        </div>
      </li>)}
    </ul>}
    <form onSubmit={submit} noValidate>
      <div className="small muted" style={{ marginBottom: 8 }}>{editing ? t('Edit') : t('New plan')}</div>
      <input className="input" autoComplete="off" placeholder={t('Plan name')} aria-label={t('Plan name')} maxLength={40}
        value={name} onChange={e => setName(e.target.value)} />
      <div style={{ height: 10 }} />
      <input className="input" inputMode="decimal" autoComplete="off" placeholder={t('Amount (R$)')} aria-label={t('Amount (R$)')}
        value={amount} onChange={e => setAmount(e.target.value)} />
      <div style={{ height: 10 }} />
      <Segmented options={['monthly', 'quarterly', 'once'].map(c => ({ value: c, label: cycleLabel(c) }))} value={cycle} onChange={setCycle} />
      {err && <div className="card small" role="alert" style={{ marginTop: 10, color: 'var(--red)' }}>{err}</div>}
      <div style={{ height: 14 }} />
      <Button variant="primary" type="submit" aria-disabled={busy}>{t('Save')}</Button>
      {editing && <Button variant="ghost" type="button" onClick={() => fill(null)}>{t('Cancel')}</Button>}
    </form>
  </div>
}
