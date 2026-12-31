// A student's page for their trainer (Settings → My trainer, only with a trainer): who it is, what
// else they share besides the workouts, and leaving. The four switches save at once; the server
// has the last word, so a refused save puts the switch back. A yes from before the text named all
// that goes is asked for again (the card with Confirm).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { api } from '../lib/api.js'
import { fmtDate, isoOf } from '../lib/format.js'
import { myTrainer, setConsent, leaveTrainer } from '../lib/trainer-api.js'
import { appliedVersion } from '../lib/prescription.js'
import { clearDietCache, readDietCache, subscribeDiet } from '../lib/diet-cache.js'
import { clearAgendaCache } from '../lib/agenda-cache.js'
import { confirmSheet } from '../sheets.jsx'
import { whatsappLink } from '../lib/whatsapp.js'
import { Button } from '../components/ui.jsx'
import { openExternal } from '../components/CustomMedia.jsx'
import ShareChoices, { CONSENT_TEXT } from '../components/ShareChoices.jsx'
import { programNow, monthLabel } from '../components/ProgramCard.jsx'

const say = e => useUI.getState().toast(e?.data?.error || e?.message || t('Could not save. Try again.'))

export default function MyTrainer() {
  const nav = useNavigate()
  // null while loading, 'failed' when it could not be read, else the server's answer.
  const [info, setInfo] = useState(null)
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)
  const planVersion = useStore(s => appliedVersion(s.S || {}))
  const uid = useStore(s => s.user?.id)
  const hasDiet = !!useSyncExternalStore(subscribeDiet, () => readDietCache(uid))
  const load = useCallback(async () => {
    setInfo(null)
    try { setInfo(await myTrainer()) } catch { setInfo('failed') }
  }, [])
  useEffect(() => { load() }, [load])

  if (info === null) return <div className="dim small" role="status">{t('Loading…')}</div>
  if (info === 'failed') return <div className="card" role="alert">
    <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load your trainer. Check your connection and try again.')}</div>
    <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
  </div>
  if (!info.trainer) return <div className="card muted">{t('You are not linked to a trainer.')}</div>

  const { consent } = info
  const month = programNow(uid)
  const whatsapp = whatsappLink(info.trainer.whatsapp)
  const save = async patch => {
    if (inFlight.current) return
    inFlight.current = true; setSaving(true)
    // All four go every time. `text` only ever comes from Confirm.
    const next = { measures: !!consent.measures, photos: !!consent.photos, diet: !!consent.diet, assessments: !!consent.assessments, ...patch }
    const show = c => setInfo(i => ({ ...i, consent: { ...i.consent, ...c } }))
    if (!patch.text) show(next)   // a switch moves at once; the card waits for the server
    try { await setConsent(next); show(next) } catch (e) {
      show(consent)
      say(e)
    } finally { inFlight.current = false; setSaving(false) }
  }
  const leave = () => confirmSheet({
    title: t('Leave trainer?'), message: t('{0} will no longer see your workouts. You keep your own account and data.', info.trainer.name),
    confirmText: t('Leave trainer'), danger: true,
    onConfirm: async () => {
      try {
        await leaveTrainer()
        clearDietCache(uid)   // at once: the plan was the trainer's
        clearAgendaCache(uid)   // and so were the appointments
        // The same /api/me the app boots with: the user no longer has a trainer, so the app stops showing one.
        try {
          const me = await api('/api/me')
          if (me?.user?.id) useStore.getState().setUser(me.user)
        } catch { /* the next sign-in reads it; the unlink itself is done */ }
        nav('/settings', { replace: true })
      } catch (e) { say(e) }
    },
  })

  return <>
    <div className="card">
      <div className="row between">
        <strong style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{info.trainer.name}</strong>
        {whatsapp && <Button size="sm" icon="chat" style={{ flex: 'none' }} onClick={() => openExternal(whatsapp)}>WhatsApp</Button>}
      </div>
      {info.since && <div className="small dim">{fmtDate(isoOf(new Date(info.since)), false, true)}</div>}
      {planVersion > 0 && <div className="small dim">{t('Training plan: version {0}', planVersion)}</div>}
      {planVersion > 0 && month && <div className="small dim prog-line">{month.now.state === 'after' ? t('Program finished') : monthLabel(month.now, month.program.phases.length)}</div>}
      <div className="row" style={{ marginTop: 10, gap: 8, flexWrap: 'wrap' }}>
        <Button size="sm" icon="calendar" onClick={() => nav('/agenda', { state: { from: '/settings/my-trainer' } })}>{t('Appointments')}</Button>
        <Button size="sm" icon="wallet" onClick={() => nav('/invoices', { state: { from: '/settings/my-trainer' } })}>{t('Invoices')}</Button>
        <Button size="sm" icon="folder" onClick={() => nav('/files', { state: { from: '/settings/my-trainer' } })}>{t('Files')}</Button>
        <Button size="sm" icon="clipboard" onClick={() => nav('/forms', { state: { from: '/settings/my-trainer' } })}>{t('Assessments')}</Button>
        {hasDiet && <Button size="sm" icon="clipboard" onClick={() => nav('/diet?tab=plan', { state: { from: '/settings/my-trainer' } })}>{t('Meal plan')}</Button>}
      </div>
    </div>
    {consent.text < CONSENT_TEXT && <div className="card">
      {consent.text < 4 && <div className="small" style={{ marginBottom: 10 }}>
        {/* Only what still waits is named: from text 2 on the diary, from 3 on water and goal changes. */}
        {consent.text >= 3
          ? t('What you share has changed. With Diet on, your water and your goal changes only go once you confirm.')
          : consent.text >= 2
            ? t('What you share has changed. With Diet on, your food diary, with water and goal changes, only goes once you confirm.')
            : t('What you share has changed. Sex, birth date, height, the photos of workouts and exercises and, with Diet on, your food diary, with water and goal changes, only go once you confirm.')}
      </div>}
      <div className="small" style={{ marginBottom: 10 }}>{consent.text < 5
        ? t('Physical assessment is new. Your trainer can only record one once you confirm and turn it on.')
        : consent.assessments
          ? t('Physical assessment now includes physical tests and posture observations. Your trainer can only record them once you confirm.')
          : t('Physical assessment now includes physical tests and posture observations. Your trainer can only record them once you confirm and turn it on.')}</div>
      <Button size="sm" variant="primary" aria-disabled={saving} onClick={() => save({ text: CONSENT_TEXT })}>{t('Confirm')}</Button>
    </div>}
    <ShareChoices trainer={info.trainer.name} consent={consent} busy={saving} onFlip={key => save({ [key]: !consent[key] })} />
    <div style={{ height: 14 }} />
    <Button variant="danger" icon="signOut" onClick={leave}>{t('Leave trainer')}</Button>
  </>
}
