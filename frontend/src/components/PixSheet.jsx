// The Pix key the payment page charges to, and the two day settings of billing.
import { useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { saveBillingSettings } from '../lib/billing-api.js'
import { billingError } from '../lib/billing.js'
import { t } from '../lib/i18n.js'
import { Button, Stepper } from './ui.jsx'

export default function PixSheet({ settings, onSaved, close }) {
  const [keyType, setKeyType] = useState(settings.pix?.keyType || 'random')
  const [key, setKey] = useState(settings.pix?.key || '')
  const [name, setName] = useState(settings.pix?.name || '')
  const [city, setCity] = useState(settings.pix?.city || '')
  const [advanceDays, setAdvanceDays] = useState(settings.advanceDays)
  const [blockDays, setBlockDays] = useState(settings.blockDays)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const types = [['random', t('Random key')], ['cpf', 'CPF'], ['cnpj', 'CNPJ'], ['email', t('E-mail')], ['phone', t('Phone')]]

  const submit = async ev => {
    ev.preventDefault()
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setErr(null)
    // Nothing typed is no key (and takes a saved one away), so the days can be set without Pix.
    const pix = key.trim() || name.trim() || city.trim() ? { keyType, key: key.trim(), name: name.trim(), city: city.trim() } : null
    try {
      const { settings: next } = await saveBillingSettings({ pix, advanceDays, blockDays })
      useUI.getState().toast(t('Saved'))
      onSaved(next); close()
    } catch (e) {
      setErr(billingError(e))
    } finally { inFlight.current = false; setBusy(false) }
  }
  const field = (label, value, set, props) => <>
    <input className="input" autoComplete="off" placeholder={label} aria-label={label} value={value} onChange={e => set(e.target.value)} {...props} />
    <div style={{ height: 10 }} />
  </>
  const days = (label, value, set, min, max) => <div style={{ marginTop: 10 }}>
    <Stepper label={label} ariaLabel={label} value={value} onChange={set} min={min} max={max} decimal={false} />
  </div>

  return <form onSubmit={submit} noValidate>
    <h3 style={{ marginBottom: 12 }}>{t('Pix settings')}</h3>
    <div className="small muted" style={{ marginBottom: 6 }}>{t('Pix key type')}</div>
    <div className="row" role="group" aria-label={t('Pix key type')} style={{ flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
      {types.map(([value, label]) => <button key={value} type="button" className={'chip nocap' + (keyType === value ? ' on' : '')}
        aria-pressed={keyType === value} onClick={() => setKeyType(value)}>{label}</button>)}
    </div>
    <div className="small muted" style={{ marginBottom: 10, lineHeight: 1.5 }}>{t('Anyone with a payment link sees this key. A random key is safest.')}</div>
    {field(t('Pix key'), key, setKey, { autoCapitalize: 'none', spellCheck: false, maxLength: 77 })}
    {field(t('Receiver name'), name, setName, { maxLength: 25 })}
    {field(t('City'), city, setCity, { maxLength: 15 })}
    {days(t('Create invoices this many days before'), advanceDays, setAdvanceDays, 0, 30)}
    {days(t('Pause after this many days overdue'), blockDays, setBlockDays, 1, 90)}
    {err && <div className="card small" role="alert" style={{ marginTop: 10, color: 'var(--red)' }}>{err}</div>}
    <div style={{ height: 14 }} />
    <Button variant="primary" type="submit" aria-disabled={busy}>{t('Save')}</Button>
  </form>
}
