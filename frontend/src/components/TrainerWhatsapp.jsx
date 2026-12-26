// Settings, for an approved trainer: the WhatsApp number their students are given in My trainer.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { getTrainerProfile, saveTrainerProfile } from '../lib/trainer-api.js'
import { whatsappLink } from '../lib/whatsapp.js'
import { Button } from './ui.jsx'

export default function TrainerWhatsapp() {
  // null while loading, 'failed' when it could not be read: no field then, since saving an empty
  // one would take away the number the server has.
  const [state, setState] = useState(null)
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const load = useCallback(async () => {
    setState(null)
    try { setPhone((await getTrainerProfile()).whatsapp || ''); setState('ready') } catch { setState('failed') }
  }, [])
  useEffect(() => { load() }, [load])
  const save = async e => {
    e.preventDefault()
    if (inFlight.current) return
    inFlight.current = true; setBusy(true)
    try {
      const whatsapp = phone.trim()
      await saveTrainerProfile({ whatsapp })
      useUI.getState().toast(whatsapp && !whatsappLink(whatsapp) ? t('This number cannot open WhatsApp. Include the country code.') : t('Saved'))
    } catch (err) { useUI.getState().toast(err?.data?.error || err?.message || t('Could not save. Try again.')) } finally { inFlight.current = false; setBusy(false) }
  }
  return <div className="card">
    <h2>{t('WhatsApp for students')}</h2>
    {state === null && <div className="dim small" role="status">{t('Loading…')}</div>}
    {state === 'failed' && <div role="alert">
      <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
      <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
    </div>}
    {state === 'ready' && <>
      <form className="row" noValidate onSubmit={save}>
        <input className="input" style={{ flex: 1, minWidth: 0, background: 'var(--surface-2)' }} type="tel" name="tel" autoComplete="tel" inputMode="tel"
          aria-label={t('WhatsApp for students')} maxLength={30} value={phone} onChange={e => setPhone(e.target.value)} />
        <Button size="sm" style={{ flex: 'none' }} type="submit" aria-disabled={busy}>{t('Save')}</Button>
      </form>
      <div className="small muted" style={{ marginTop: 6 }}>{t('Include the country code, e.g. +55.')}</div>
    </>}
  </div>
}
