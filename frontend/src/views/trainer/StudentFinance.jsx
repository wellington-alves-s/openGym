// What one student owes, on their page: the situation, the billing plan, the block and the invoices.
// `student` is the trainer's record of them; `billing` is the page's one useBilling().
import { useRef, useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { setBlock, setSubscription } from '../../lib/billing-api.js'
import { billingStatus } from '../../lib/billing.js'
import { fmtBRL } from '../../lib/money.js'
import { fmtDate, todayISO } from '../../lib/format.js'
import { t } from '../../lib/i18n.js'
import { confirmSheet } from '../../sheets.jsx'
import { Button, Switch } from '../../components/ui.jsx'
import InvoiceRow from '../../components/InvoiceRow.jsx'
import InvoiceSheet from '../../components/InvoiceSheet.jsx'
import PlansSheet from '../../components/PlansSheet.jsx'
import { hasLeft, say } from './Students.jsx'

const SITUATION = {
  overdue: { label: () => t('Overdue'), color: 'var(--red)' },
  due: { label: () => t('Due soon'), color: 'var(--orange)' },
  ok: { label: () => t('Up to date'), color: 'var(--acc)' },
  none: { label: () => t('No billing plan') },
}

function AssignPlanSheet({ sid, plans, planId, onChanged, close }) {
  const [picked, setPicked] = useState(planId || plans[0].id)
  const [firstDue, setFirstDue] = useState('')
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const submit = async ev => {
    ev.preventDefault()
    if (inFlight.current) return
    // The device's own day: the write sends its time zone, and the server goes by that.
    if (!firstDue || firstDue < todayISO()) { setErr(t('Choose a valid date')); return }
    inFlight.current = true; setBusy(true); setErr(null)
    try {
      onChanged((await setSubscription(sid, { planId: picked, firstDue })).student); close()
    } catch (e) {
      setErr(e?.data?.error || e?.message || t('Could not save. Try again.'))
    } finally { inFlight.current = false; setBusy(false) }
  }
  return <form onSubmit={submit} noValidate>
    <h3 style={{ marginBottom: 12 }}>{t('Assign plan')}</h3>
    <div className="chips" style={{ marginBottom: 10 }}>
      {plans.map(p => <button key={p.id} type="button" className={'chip nocap' + (picked === p.id ? ' on' : '')} aria-pressed={picked === p.id}
        onClick={() => setPicked(p.id)}>{p.name} · {fmtBRL(p.amount)}</button>)}
    </div>
    <div className="small muted" style={{ marginBottom: 4 }}>{t('First due date')}</div>
    <input className="input" type="date" aria-label={t('First due date')} min={todayISO()} value={firstDue} onChange={e => setFirstDue(e.target.value)} />
    {err && <div className="card small" role="alert" style={{ marginTop: 10, color: 'var(--red)' }}>{err}</div>}
    <div style={{ height: 14 }} />
    <Button variant="primary" type="submit" aria-disabled={busy}>{t('Save')}</Button>
  </form>
}

export default function StudentFinance({ student, billing }) {
  const { data, load, apply, saved } = billing
  const [cancelled, setCancelled] = useState(false)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  if (data === null) return null
  const entry = data.students?.find(s => s.id === student.id)
  if (!entry || entry.unreadable) return <div className="card" role="alert">
    <h2>{t('Finance')}</h2>
    <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
    <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
  </div>

  const { settings, today } = data
  const { subscription, block, invoices } = entry
  const sid = student.id
  const left = hasLeft(student)   // the server ends the plan of one who left, and the block has nothing to hold back
  const status = billingStatus(entry, today, settings.advanceDays)
  const plan = subscription && settings.plans.find(p => p.id === subscription.planId)
  const recurring = settings.plans.filter(p => p.cycle !== 'once')
  const onChanged = next => (next ? apply(next) : load())
  const run = async write => {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true)
    try { apply((await write()).student) } catch (e) { say(e); load() } finally { inFlight.current = false; setBusy(false) }
  }
  const openSheet = render => useUI.getState().openSheet(render)
  const assign = () => openSheet(close => <AssignPlanSheet sid={sid} plans={recurring} planId={plan?.id} onChanged={onChanged} close={close} />)
  const stop = () => confirmSheet({
    title: t('Stop billing plan'), message: t('No more invoices are created. The ones already created stay.'),
    confirmText: t('Stop billing plan'), cancelText: t('Back'), danger: true, onConfirm: () => run(() => setSubscription(sid, { planId: null })),
  })
  const create = () => openSheet(close => <InvoiceSheet sid={sid} plans={settings.plans} onChanged={onChanged} close={close} />)
  const { label, color } = SITUATION[status]
  const listed = invoices.filter(x => (x.status === 'cancelled') === cancelled).sort((a, b) => b.due.localeCompare(a.due))
  // The record's phone: the options below may have just changed it.
  const payer = { ...entry, phone: student.phone }

  return <div className="card">
    <h2>{t('Finance')}</h2>
    <strong style={{ color }}>{label()}</strong>
    {subscription && <div className="small muted" style={{ marginTop: 4, overflowWrap: 'anywhere' }}>
      {plan && <div>{plan.name} · {fmtBRL(plan.amount)}</div>}
      <div>{t('Next due date: {0}', fmtDate(subscription.next, false, true))}</div>
    </div>}
    {!left && !subscription && status !== 'none' && <div className="small muted" style={{ marginTop: 4 }}>{t('No billing plan')}</div>}
    <div className="row" style={{ marginTop: 12, flexWrap: 'wrap', gap: 8 }}>
      <Button size="sm" variant="primary" onClick={create}>{t('New invoice')}</Button>
      {!left && (recurring.length ? <Button size="sm" onClick={assign}>{t('Assign plan')}</Button>
        : <Button size="sm" onClick={() => openSheet(() => <PlansSheet settings={settings} onSaved={saved} />)}>{t('Plans')}</Button>)}
      {!left && subscription && <Button size="sm" aria-disabled={busy} onClick={stop}>{t('Stop billing plan')}</Button>}
    </div>
    {!left && <div className="row between" style={{ marginTop: 14 }}>
      <div style={{ minWidth: 0 }}>
        {t('Pause new training plans when overdue')}
        {block.paused && <div className="small" style={{ color: 'var(--red)' }}>{t('New training plans are paused for this student.')}</div>}
      </div>
      <Switch aria-label={t('Pause new training plans when overdue')} checked={block.on} aria-disabled={busy} onChange={on => run(() => setBlock(sid, on))} />
    </div>}
    {invoices.some(x => x.status === 'cancelled') && <div className="chips" style={{ marginTop: 14 }}>
      <button className={'chip nocap' + (cancelled ? ' on' : '')} aria-pressed={cancelled} onClick={() => setCancelled(!cancelled)}>{t('Cancelled invoices')}</button>
    </div>}
    {!!listed.length && <ul aria-label={t('Invoices')} style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
      {listed.map(x => <li key={x.id} style={{ padding: '12px 0', borderTop: '1px solid var(--separator, rgba(128,128,128,.2))' }}>
        <InvoiceRow student={payer} invoice={x} today={today} onChanged={onChanged} />
      </li>)}
    </ul>}
  </div>
}
