// One concluded physical assessment of the student's own, with a trainer or without one. It opens from the
// device copy; deleting it needs the server.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { readAssessmentCache, removeFromAssessmentCache, subscribeAssessments } from '../lib/assessment-cache.js'
import { assessmentPrintHTML } from '../lib/assessment-print.js'
import { refreshAssessments } from '../lib/assessment-sync.js'
import { deleteMyAssessment } from '../lib/assessments-api.js'
import { t } from '../lib/i18n.js'
import { printDocument } from '../lib/print-doc.js'
import { confirmSheet } from '../sheets.jsx'
import AssessmentView from '../components/AssessmentView.jsx'
import { Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'

export default function Assessment() {
  const nav = useNavigate()
  const { aid } = useParams()
  // Set by the screen that opened this one, whose entry is then the one before.
  const from = useLocation().state?.from
  const user = useStore(s => s.user)
  const uid = user?.id
  const unit = useStore(s => s.S.unit)
  const record = useSyncExternalStore(subscribeAssessments, () => readAssessmentCache(uid)).find(r => r.id === aid)
  // Whether the server has been asked: only then is a record the device does not have gone.
  const [asked, setAsked] = useState(false)
  useEffect(() => { refreshAssessments(uid).then(() => setAsked(true)) }, [uid])
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  // Set while a delete is on its way, and kept once it went: the record leaves the copy before the screen does.
  const deleting = useRef(false)
  const [busy, setBusy] = useState(false)

  const remove = () => confirmSheet({
    title: t('Delete the assessment?'), message: user?.trainer ? t('The assessment is deleted for good, also from what your trainer sees.') : t('The assessment is deleted for good.'),
    confirmText: t('Delete'), danger: true,
    // The sheet can outlive this screen and be confirmed twice.
    onConfirm: async () => {
      if (deleting.current || !alive.current || useStore.getState().user?.id !== uid) return
      deleting.current = true; setBusy(true)
      try { await deleteMyAssessment(aid) } catch {
        deleting.current = false; setBusy(false)
        useUI.getState().toast(t('Could not delete. Try again.'))
        return
      }
      if (useStore.getState().user?.id !== uid) return
      removeFromAssessmentCache(uid, aid)
      if (!alive.current) return
      if (from) nav(-1)
      else nav('/forms', { replace: true })
    },
  })

  if (!record && asked && !deleting.current) return <Navigate to="/forms" replace />

  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" data-back={from || '/forms'} onClick={() => nav(from ? -1 : '/forms')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{t('Physical assessment')}</h1></div>
    </div>
    {record ? <>
      <AssessmentView record={record} unit={unit} />
      <Button icon="download" onClick={() => printDocument(assessmentPrintHTML(record, { owner: user.name, unit }), t('Physical assessment'))}>{t('Create PDF')}</Button>
      <Button variant="danger" disabled={busy} style={{ marginTop: 8 }} onClick={remove}>{t('Delete')}</Button>
    </> : !asked && <div className="dim small" role="status">{t('Loading…')}</div>}
  </div>
}
