// The physical assessments of a student, inside the Assessments card (StudentForms): the ones this trainer made,
// by date, and a new one. Nothing is made while the student has not allowed it.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUI } from '../../store/useUI.js'
import { t } from '../../lib/i18n.js'
import { ASSESSMENT_LIMITS, nextAssessmentOf, prefillOf, validContent } from '../../lib/assessments.js'
import { createAssessment, listStudentAssessments } from '../../lib/assessments-api.js'
import { assessmentKey, corrections, goneText, isDraft, isGone, lastWeights } from '../../lib/assessment-draft.js'
import { fmtDate, todayISO } from '../../lib/format.js'
import { closeThenNav } from '../../lib/nav.js'
import { tappable } from '../../lib/use-sheet-keyboard.js'
import { FieldError } from '../../components/AssessmentField.jsx'
import { isAssessmentDate } from '../../components/AssessmentForm.jsx'
import { Button } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'

const pathOf = (sid, aid) => `/students/${sid}/assessments/${aid}`

function NewAssessmentSheet({ sid, start, onGone, close }) {
  const [date, setDate] = useState(todayISO())
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const open = useRef(false)
  useEffect(() => { open.current = true; return () => { open.current = false } }, [])
  const create = async e => {
    e.preventDefault()
    if (inFlight.current) return
    if (!isAssessmentDate(date)) { setErr(t('Choose a valid date')); return }
    inFlight.current = true; setBusy(true); setErr(null)
    try {
      // A date already used opens the assessment it has. The weight is only a hint: it is measured on the day.
      const { assessment } = await createAssessment(sid, validContent({ date, profile: start.profile, values: {}, note: '' }))
      if (open.current) { lastWeights.set(sid, start.lastKg); closeThenNav(close, pathOf(sid, assessment.id)) }
      else onGone()   // put away meanwhile: the list shows it
    } catch (e) {
      if (isGone(e)) { close(); useUI.getState().toast(t('The physical assessments of this student are no longer available.')); onGone(); return }
      setErr(e?.data?.code === 'too-many-assessments' ? t('You can keep up to {0} assessments of one student.', ASSESSMENT_LIMITS.records)
        : e?.data?.code === 'bad-date' ? t('Choose a valid date') : t('Could not save. Try again.'))
    }
    inFlight.current = false; setBusy(false)
  }
  return <form noValidate onSubmit={create}>
    <h3>{t('New physical assessment')}</h3>
    <label className="measure-date">
      <span>{t('Date')}</span>
      <input className="field" type="date" max={todayISO()} value={date} aria-invalid={!isAssessmentDate(date) || undefined} aria-describedby={err ? 'new-assessment-error' : undefined}
        onChange={e => { setDate(e.target.value); setErr(null) }} />
    </label>
    {err && <FieldError id="new-assessment-error">{err}</FieldError>}
    <Button variant="primary" type="submit" aria-disabled={busy} style={{ marginTop: 12 }}>{t('Continue')}</Button>
  </form>
}

export default function PhysicalAssessments({ sid, view }) {
  const nav = useNavigate()
  // null while loading, 'failed', else { shared, assessments }.
  const [data, setData] = useState(null)
  const load = useCallback(() => {
    listStudentAssessments(sid).then(next => {
      // A kept correction whose record is gone has no page left to be saved or dropped on.
      const lost = [...corrections.keys()].filter(key => key.startsWith(sid + '/') && !next.assessments.some(a => assessmentKey(sid, a.id) === key))
      lost.forEach(key => corrections.delete(key))
      if (lost.length) useUI.getState().toast(goneText())
      setData(next)
    }, () => setData(prev => (prev?.assessments ? prev : 'failed')))
  }, [sid])
  useEffect(load, [load])

  if (data === null) return null
  const start = data !== 'failed' && prefillOf(view?.S, data.assessments)
  const next = data !== 'failed' && nextAssessmentOf(data.assessments)
  const open = aid => { lastWeights.set(sid, start.lastKg); nav(pathOf(sid, aid)) }
  const add = () => useUI.getState().openSheet(close => <NewAssessmentSheet sid={sid} start={start} onGone={load} close={close} />)
  return <div style={{ marginTop: 16 }}>
    <strong>{t('Physical assessments')}</strong>
    {data === 'failed' ? <div role="alert">
      <div className="small muted" style={{ margin: '4px 0 10px' }}>{t('Could not load')}</div>
      <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
    </div>
      : !data.shared ? <div className="small muted" style={{ marginTop: 4 }}>{t('The student has not authorised physical assessments yet. The student turns it on in My trainer.')}</div>
      : <>
        {!!data.assessments.length && <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
          {[...data.assessments].sort((a, b) => (a.date < b.date ? 1 : -1)).map(a => <li key={a.id}>
            <div className="row" style={{ padding: '8px 0' }} {...tappable(() => open(a.id))}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="tt">{fmtDate(a.date, true, true)}</div>
                {isDraft(a) && <div className="small dim">{t('Draft')}</div>}
                {next?.id === a.id && <div className="small dim">{t('Next assessment {0}', fmtDate(next.date, true, true))}</div>}
              </div>
              <Icon name="chevronRight" className="chev" />
            </div>
          </li>)}
        </ul>}
        <div style={{ marginTop: 12 }}><Button size="sm" onClick={add}>{t('New physical assessment')}</Button></div>
      </>}
  </div>
}
