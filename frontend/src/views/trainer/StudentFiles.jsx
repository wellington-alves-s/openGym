// The files exchanged with one student, on the trainer's side. Only the student's record is needed,
// from the same session as their other pages (App.jsx opens it for this address too).
import { useContext } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { t } from '../../lib/i18n.js'
import { UnderPageContext } from '../../lib/draft-session.js'
import { reloadStudentSession, useStudentSession } from '../../lib/student-session.js'
import { Button } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import FilesView from '../../components/FilesView.jsx'

export default function StudentFiles() {
  const { sid } = useParams()
  const nav = useNavigate()
  const under = useContext(UnderPageContext)
  const { status, student } = useStudentSession(sid)
  if (status === 'gone') return under ? null : <Navigate to="/students" replace />
  const base = '/students/' + sid
  if (student && student.status !== 'active') return under ? null : <Navigate to={base} replace />

  return <div className="narrow">
    <div className="row" style={{ margin: '8px 0 16px', gap: 8 }}>
      <button className="iconbtn" data-back={base} onClick={() => nav(base)} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h2 style={{ margin: 0, overflowWrap: 'anywhere' }}>{student?.name}</h2>
        <div className="small dim">{t('Files')}</div>
      </div>
    </div>
    {status === 'failed' ? <div className="card" role="alert">
      <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
      <Button size="sm" icon="reset" onClick={reloadStudentSession}>{t('Try again')}</Button>
    </div>
      : student ? <FilesView key={sid} sid={sid} role="trainer" canAdd />
        : <div className="dim small" role="status">{t('Loading…')}</div>}
  </div>
}
