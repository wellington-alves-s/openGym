// The student's questionnaires and physical assessments in one list by date, with a trainer or without one. The
// questionnaires are asked of the server each time and kept nowhere; the assessments open from the device copy.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { myForms } from '../lib/forms-api.js'
import { nextAssessmentOf } from '../lib/assessments.js'
import { readAssessmentCache, subscribeAssessments } from '../lib/assessment-cache.js'
import { refreshAssessments } from '../lib/assessment-sync.js'
import { fmtDate, isoOf } from '../lib/format.js'
import { Button, Row, Section } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { dateOf } from '../components/VersionsSheet.jsx'
import { exportForms } from '../components/forms-export.js'
import { exportAssessments } from '../components/assessment-export.js'

export const statusText = (form, canSend) => (form.status === 'cancelled' ? t('Cancelled by your trainer')
  : form.status === 'sent' ? t('Sent {0}', dateOf(form.sentAt))
  : canSend ? t('Waiting for your answers') : t('Can no longer be sent'))

function List() {
  const nav = useNavigate()
  const uid = useStore(s => s.user?.id)
  const assessments = useSyncExternalStore(subscribeAssessments, () => readAssessmentCache(uid))
  // Whether the server has been asked for them: until then the device copy says nothing of there being none.
  const [refreshed, setRefreshed] = useState(false)
  useEffect(() => { refreshAssessments(uid).then(() => setRefreshed(true)) }, [uid])
  // null while loading, 'failed', else the server's list.
  const [forms, setForms] = useState(null)
  const load = useCallback(() => {
    setForms(null)
    myForms().then(setForms, () => setForms('failed'))
  }, [])
  useEffect(() => { load() }, [load])

  const asked = Array.isArray(forms) ? forms : []
  const next = nextAssessmentOf(assessments)
  // Newest first by local day. The sort is stable and the server lists the questionnaires newest first.
  const rows = [
    ...asked.map(f => ({ day: isoOf(new Date(f.askedAt)), to: '/forms/' + f.id, title: f.name, subtitle: statusText(f, f.linked) })),
    ...assessments.map(a => ({ day: a.date, to: '/assessments/' + a.id, title: t('Physical assessment'),
      subtitle: [t('Assessed on {0}', fmtDate(a.date, false, true)), next?.id === a.id && t('Next assessment {0}', fmtDate(next.date, false, true))].filter(Boolean).join(' · ') })),
  ].sort((a, b) => b.day.localeCompare(a.day))

  return <>
    {forms === null || (forms !== 'failed' && !rows.length && !refreshed) ? <div className="dim small" role="status">{t('Loading…')}</div>
      : forms === 'failed' ? <div className="card" role="alert">
        <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load the questionnaires')}</div>
        <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
      </div>
      : !rows.length && <div className="card muted">{t('No questionnaires or physical assessments yet')}</div>}
    {rows.length > 0 && <Section>
      {rows.map(r => <Row key={r.to} icon="clipboard" title={r.title} subtitle={r.subtitle} accessory="chevron"
        onClick={() => nav(r.to, { state: { from: '/forms' } })} />)}
    </Section>}
    {asked.length > 0 && <Button variant="ghost" icon="share" onClick={exportForms}>{t('Export (CSV)')}</Button>}
    {assessments.length > 0 && <Button variant="ghost" icon="share" onClick={exportAssessments}>{t('Export physical assessments (CSV)')}</Button>}
  </>
}

export default function Forms() {
  const nav = useNavigate()
  // Set by Settings and My trainer, whose entry is then the one before. A notification has neither.
  const from = useLocation().state?.from
  const uid = useStore(s => s.user?.id)
  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" data-back={from || '/settings'} onClick={() => nav(from ? -1 : '/settings')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{t('Assessments')}</h1></div>
    </div>
    <List key={uid} />
  </div>
}
