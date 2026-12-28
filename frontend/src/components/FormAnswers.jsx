// A questionnaire's answers: the list both sides show, and the sheet the trainer reads them in. Health data:
// held by the sheet alone, and only while it is open. Nothing here reads anything into an answer.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { answerText } from '../lib/forms.js'
import { getStudentForm } from '../lib/forms-api.js'
import { Button } from './ui.jsx'
import { dateOf } from './VersionsSheet.jsx'

export function AnswersList({ questions, answers }) {
  return <dl className="card" style={{ margin: 0, padding: 0 }}>
    {questions.map((q, i) => <div key={q.id} style={{ padding: '12px 14px', borderTop: i ? '1px solid var(--separator, rgba(128,128,128,.2))' : 'none' }}>
      <dt className="small muted" style={{ overflowWrap: 'anywhere' }}>{q.label}</dt>
      {/* hasOwn: "constructor" is a valid question id. */}
      <dd style={{ margin: '4px 0 0', whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
        {(Object.hasOwn(answers, q.id) && answerText(q, answers[q.id])) || '—'}
      </dd>
    </div>)}
  </dl>
}

function FormAnswers({ sid, fid, studentName, close }) {
  // It is drawn at the app's root, so it would outlive the page it was opened from: any move, another
  // user or a refused session closes it.
  const { pathname } = useLocation()
  const who = useStore(s => (s.sync?.auth ? null : s.user?.id))
  const here = pathname + ' ' + who
  const opened = useRef(here)
  useEffect(() => { if (here !== opened.current) close() }, [here, close])

  // null while loading, 'failed', 'gone' (withdrawn, deleted or no longer the trainer's), else the form.
  const [form, setForm] = useState(null)
  const load = useCallback(() => {
    setForm(null)
    getStudentForm(sid, fid).then(r => setForm(r.form), e => setForm(e?.status === 404 ? 'gone' : 'failed'))
  }, [sid, fid])
  useEffect(() => { load() }, [load])
  const ready = typeof form === 'object' && form

  return <div>
    <h3 style={{ marginBottom: 4, overflowWrap: 'anywhere' }}>{studentName}</h3>
    {ready ? <>
      <div className="small muted" style={{ marginBottom: 12, overflowWrap: 'anywhere' }}>{form.name} · {t('Answered {0}', dateOf(form.sentAt))}</div>
      <AnswersList questions={form.questions} answers={form.answers} />
    </>
      : form === 'gone' ? <div className="card muted" role="alert">{t('These answers are no longer available.')}</div>
      : form === 'failed' ? <div className="card" role="alert">
        <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
        <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
      </div>
      : <div className="muted small" role="status">{t('Loading…')}</div>}
  </div>
}

export function formAnswersSheet(sid, fid, studentName) {
  useUI.getState().openSheet(close => <FormAnswers sid={sid} fid={fid} studentName={studentName} close={close} />)
}
