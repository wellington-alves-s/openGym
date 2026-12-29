// One physical assessment on the trainer's side: a draft in the form, saved by itself until it is concluded. It
// reads the student's name and the trainer's own assessments, never the student's data, so it opens without it.
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { assessmentDrafts, assessmentKey, changedText, isDraft, settled } from '../../lib/assessment-draft.js'
import { concludeAssessment, deleteStudentAssessment, listStudentAssessments, saveAssessment } from '../../lib/assessments-api.js'
import { prefillOf, resultSections, validContent } from '../../lib/assessments.js'
import { UnderPageContext } from '../../lib/draft-session.js'
import { fmtDate } from '../../lib/format.js'
import { t } from '../../lib/i18n.js'
import { listStudents } from '../../lib/trainer-api.js'
import { confirmSheet } from '../../sheets.jsx'
import AssessmentForm from '../../components/AssessmentForm.jsx'
import { DraftState } from '../../components/DietEditor.jsx'
import { Button } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'

const toast = text => useUI.getState().toast(text)

export function AssessmentResults({ content, unit }) {
  return resultSections(content, unit).map(s => <div className="card" key={s.title}>
    <h2>{s.title}</h2>
    {s.tables.map((rows, i) => <div key={i} style={i ? { borderTop: '1px solid var(--sep-op)', marginTop: 8, paddingTop: 8 } : undefined}>
      {rows.map(([label, value]) => <div key={label} className="row between" style={{ padding: '4px 0' }}><span>{label}</span><b>{value}</b></div>)}
    </div>)}
  </div>)
}

export default function StudentAssessment() {
  const { sid, aid } = useParams()
  return <Assessment key={assessmentKey(sid, aid)} sid={sid} aid={aid} />
}

function Assessment({ sid, aid }) {
  const nav = useNavigate()
  const location = useLocation()
  const under = useContext(UnderPageContext)
  const base = '/students/' + sid
  const key = assessmentKey(sid, aid)
  // null while loading or when the list cannot be read, 'gone' when the student is not on it.
  const [student, setStudent] = useState(null)
  useEffect(() => { listStudents().then(list => setStudent(list.find(s => s.id === sid) || 'gone'), () => {}) }, [sid])
  // This trainer's assessments of the student. null while loading, 'failed', or 'gone' when this one is not there.
  const [list, setList] = useState(null)
  // The editor is up for a draft, and for edits that did not go up last time, even with no connection.
  const [editing, setEditing] = useState(() => assessmentDrafts.has(key))
  const find = all => Array.isArray(all) && all.find(a => a.id === aid)
  const read = useCallback(async () => {
    try {
      const { shared, assessments } = await listStudentAssessments(sid)
      return shared && assessments.some(a => a.id === aid) ? assessments : 'gone'
    } catch (e) { return e?.status === 404 ? 'gone' : 'failed' }
  }, [sid, aid])
  const load = useCallback(async () => {
    const next = await read()
    setList(prev => (next === 'failed' && Array.isArray(prev) ? prev : next))
    const rec = find(next)
    if (rec && isDraft(rec)) setEditing(true)
  }, [read])
  useEffect(() => { load() }, [load])

  if (student === 'gone') return under ? null : <Navigate to="/students" replace />
  if ((student && student.status !== 'active') || list === 'gone') return under ? null : <Navigate to={base} replace />

  // After a conflict. What was typed is dropped only once the server's copy can be read. → false when it cannot
  const reload = async () => {
    const next = await read()
    if (next === 'failed') { toast(t('Could not load')); return false }
    const rec = find(next)
    flushSync(() => { setList(next); setEditing(!!rec && isDraft(rec)) })
    assessmentDrafts.drop(key)
    return true
  }
  // The editor goes first: dropped while it is up, the session would be opened again.
  const concluded = record => {
    flushSync(() => { setList(all => (Array.isArray(all) ? all.map(a => (a.id === aid ? record : a)) : [record])); setEditing(false) })
    assessmentDrafts.drop(key)
    toast(t('Assessment concluded'))
  }
  const remove = () => confirmSheet({
    title: t('Delete the assessment?'), message: t('The draft is deleted for good.'), confirmText: t('Delete'), danger: true,
    onConfirm: async () => {
      // Dropped before the editor goes, or its leaving would save what is left.
      flushSync(() => { assessmentDrafts.drop(key); setEditing(false) })
      try { await deleteStudentAssessment(sid, aid) } catch (e) {
        if (e?.status !== 404) { toast(t('Could not save. Try again.')); setEditing(true); return }
      }
      nav(base, { replace: true })
    },
  })

  const record = find(list)
  return <div className="narrow">
    <div className="row" style={{ margin: '8px 0 16px', gap: 8 }}>
      <button type="button" className="iconbtn" data-back={base} onClick={() => nav(base)} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h2 style={{ margin: 0, overflowWrap: 'anywhere' }}>{student?.name}</h2>
        <div className="small dim">{t('Physical assessment')}</div>
      </div>
    </div>
    {editing ? <Editor sid={sid} aid={aid} lastKg={location.state?.lastKg ?? prefillOf(null, Array.isArray(list) ? list : []).lastKg}
      load={load} reload={reload} onConcluded={concluded} onDelete={remove} />
      : list === 'failed' ? <div className="card" role="alert">
        <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load the assessment. Check your connection and try again.')}</div>
        <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
      </div>
      : record && !isDraft(record) ? <div className="card">{t('Assessed on {0}', fmtDate(record.date, true, true))}</div>
      : <div className="dim small" role="status">{t('Loading…')}</div>}
  </div>
}

function Editor({ sid, aid, lastKg, load, reload, onConcluded, onDelete }) {
  const key = assessmentKey(sid, aid)
  const unit = useStore(s => s.S.unit)
  const draft = assessmentDrafts.use(key)
  const { plan } = draft
  const latest = useRef(plan)
  if (plan) latest.current = plan
  const box = useRef(null)
  const moving = useRef(null)   // the new date on its way: a promise of whether it was taken
  const locked = useRef(false)
  const [concluding, setConcluding] = useState(false)

  const gone = () => { toast(t('This assessment is no longer available.')); load() }
  // Not with the other fields: a date the server refuses would hold back every save after it.
  const moveDate = date => {
    if (!assessmentDrafts.has(key)) return undefined   // deleted or reloaded: the form is on its way out
    const sent = assessmentDrafts.run(key, async rev => {
      const before = latest.current
      const content = validContent({ ...before, date })
      const { _rev } = await settled(saveAssessment(sid, aid, content, rev), content, false)
      // run() takes a returned plan as saved. With something typed meanwhile the date goes in as an edit, and all of it up.
      if (latest.current === before) return { rev: _rev, plan: { ...before, date } }
      draft.change(p => ({ ...p, date }))
      return { rev: _rev }
    })
    const task = moving.current = sent.then(() => true, () => false).finally(() => { if (moving.current === task) moving.current = null })
    return sent.catch(e => {
      const code = e?.data?.code
      if (code === 'date-taken') return toast(t('There is already an assessment on this date.'))
      if (code === 'bad-date') return toast(t('Choose a valid date'))
      if (e?.status === 404) gone()
      else toast(e?.status === 409 ? changedText() : t('Could not save. Try again.'))
      throw e
    })
  }
  const change = next => {
    if (locked.current) return undefined
    return next.date === plan.date ? draft.change(() => next) : moveDate(next.date)
  }

  // → the record, or null after saying why not
  const tryConclude = async () => {
    if (await moving.current === false) return null
    const marked = box.current.querySelector('[aria-invalid="true"]')
    if (marked) { toast(t('Correct the marked fields first.')); return { marked } }
    const content = validContent(latest.current)
    if (!Object.keys(content.values).length) { toast(t('Fill in at least one item')); return null }
    try {
      return await assessmentDrafts.run(key, async rev => {
        const record = await settled(concludeAssessment(sid, aid, content, rev), content, true)
        return { rev: record._rev, record }
      })
    } catch (e) {
      if (e?.status === 404) gone()
      else toast(e?.status === 409 ? changedText() : t('Could not save. Try again.'))
      return null
    }
  }
  const conclude = async () => {
    if (locked.current) return
    // A tap on a button leaves the focus in the field on iPhone, and with it a date that has not gone out.
    if (box.current.contains(document.activeElement)) document.activeElement.blur()
    // What is typed from here on would be saved into a concluded assessment.
    locked.current = true
    flushSync(() => setConcluding(true))
    const { record, marked } = await tryConclude() || {}
    if (record) return onConcluded(record)
    locked.current = false
    flushSync(() => setConcluding(false))
    if (marked) { marked.closest('details').open = true; marked.focus() }
  }

  // Trying again reads the list too: the assessment may be gone, or the student no longer allows it.
  const retry = async () => {
    if (draft.status === 'unsaved') { draft.retry(); load() } else if (await reload()) draft.retry()
  }
  return <>
    <DraftState draft={{ ...draft, retry, reload }} changedText={changedText()} loadFailed={t('Could not load the assessment. Check your connection and try again.')} />
    {plan && <>
      <fieldset ref={box} disabled={concluding} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <AssessmentForm content={plan} onChange={change} unit={unit} weightHint={lastKg} />
      </fieldset>
      <AssessmentResults content={plan} unit={unit} />
      <Button variant="primary" disabled={concluding} onClick={conclude}>{t('Conclude')}</Button>
      <Button variant="danger" disabled={concluding} style={{ marginTop: 8 }} onClick={onDelete}>{t('Delete')}</Button>
    </>}
  </>
}
