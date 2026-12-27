// Save as model: a month's plan (the program view), or with `create(name)` a diet plan, kept under a name.
import { useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { createModel } from '../lib/trainer-api.js'
import { Button } from './ui.jsx'

export default function SaveModelSheet({ bundle, defaultName = '', hint, close, onSaved, create = name => createModel({ name, bundle }) }) {
  const [name, setName] = useState(defaultName.slice(0, 40))
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const submit = async ev => {
    ev.preventDefault()
    if (inFlight.current) return
    const n = name.trim()
    if (!n || n.length > 40) { setErr(t('Enter a name')); return }   // the field stops at 40
    inFlight.current = true; setBusy(true); setErr(null)
    try {
      const { model } = await create(n)
      close()
      useUI.getState().toast(t('Saved as a model'))
      onSaved?.(model)
    } catch (e) {
      const code = e?.data?.code
      setErr(code === 'too-many-models' ? t('You can keep up to 100 models. Delete one to make room.') : code === 'bad-name' ? t('Enter a name')
        : e?.data?.error || e?.message || t('Could not save. Try again.'))
    } finally { inFlight.current = false; setBusy(false) }
  }
  return <form onSubmit={submit} noValidate>
    <h3 style={{ marginBottom: 12 }}>{t('Save as model')}</h3>
    <input className="input" name="name" autoComplete="off" placeholder={t('Model name')} aria-label={t('Model name')} maxLength={40}
      value={name} onChange={e => setName(e.target.value)} />
    {hint && <div className="small muted" style={{ marginTop: 8 }}>{hint}</div>}
    {err && <div className="card small" role="alert" style={{ marginTop: 10, color: 'var(--danger, #ff453a)' }}>{err}</div>}
    <div style={{ height: 14 }} />
    <Button variant="primary" type="submit" aria-disabled={busy}>{t('Save')}</Button>
  </form>
}
