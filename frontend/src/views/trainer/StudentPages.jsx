// The trainer's page of a student: the header, the tabs and the screen of the route. The student is
// in lib/student-session.js; the screens are the app's own, given the student's `view`.
import { useContext, useMemo } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { t } from '../../lib/i18n.js'
import { todayISO, weekStartOf } from '../../lib/format.js'
import { UnderPageContext } from '../../lib/draft-session.js'
import { engagementOf } from '../../lib/engagement.js'
import { engagementInput } from '../../lib/roster.js'
import { studentBack } from '../../lib/nav.js'
import { reloadStudentSession, useStudentSession } from '../../lib/student-session.js'
import { whatsappLink } from '../../lib/whatsapp.js'
import { Button, Segmented } from '../../components/ui.jsx'
import { openExternal } from '../../components/CustomMedia.jsx'
import Icon from '../../components/Icon.jsx'
import LevelChip from '../../components/LevelChip.jsx'
import StudentSummary from './StudentSummary.jsx'
import { STATUS } from './Students.jsx'

/** `tab`: the route's last segment, none on the summary. `Screen`: what draws it, given the view. */
export default function StudentPage({ tab = '', Screen }) {
  const { sid } = useParams()
  const nav = useNavigate()
  const under = useContext(UnderPageContext)
  const { status, student, view } = useStudentSession(sid)
  const today = todayISO()
  const input = useMemo(() => view && {
    ...engagementInput({ student, linkedAt: view.linkedAt, trained: view.S.workouts, versions: view.versions, today }), weekStart: weekStartOf(view.S),
  }, [view, student, today])
  const engagement = useMemo(() => input && engagementOf(input), [input])
  if (status === 'gone') return under ? null : <Navigate to="/students" replace />

  const base = '/students/' + sid
  const gallery = tab === 'photos' && !!view   // one step deeper: its arrow goes to Body
  const recordOnly = status === 'invited' || status === 'unlinked'   // nothing of the student to read
  const wide = Screen && tab !== 'history' && !recordOnly   // as the screen below: History is a .narrow page itself
  const back = gallery ? view.paths.body : studentBack(sid)
  const backPath = back.split('?')[0]   // data-back is a bare path (App.jsx previewLoc)
  const whatsapp = status !== 'unlinked' && whatsappLink(student?.phone)
  return <>
    <div className={wide ? undefined : 'narrow'}>
      <div className="row" style={{ margin: '8px 0 16px', gap: 8 }}>
        <button className="iconbtn" data-back={backPath} onClick={() => nav(back)} aria-label={gallery ? t('Body') : backPath === '/home' ? t('Home') : t('Students')}><Icon name="chevronLeft" /></button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ margin: 0, overflowWrap: 'anywhere' }}>{student?.name}</h2>
          <div className="row small dim" style={{ gap: 8 }}>
            {engagement && <LevelChip level={engagement.level} />}
            {view && tab && <span>{t('Read only')}</span>}
            {recordOnly && STATUS[status]()}
          </div>
        </div>
        {whatsapp && <Button size="sm" icon="chat" style={{ flex: 'none' }} onClick={() => openExternal(whatsapp)}>WhatsApp</Button>}
      </div>
      {view && !gallery && <Segmented className="seg-range" value={tab}
        onChange={to => { if (to !== tab) nav(to ? base + '/' + to : base, { replace: true }) }}
        options={[{ value: '', label: t('Summary') }, { value: 'activity', label: t('Activities') }, { value: 'history', label: t('History') }, { value: 'body', label: t('Body') }]} />}
      {status === 'loading' && <div className="dim small" role="status">{t('Loading…')}</div>}
      {status === 'failed' && <div className="card" role="alert">
        <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
        <Button size="sm" icon="reset" onClick={reloadStudentSession}>{t('Try again')}</Button>
      </div>}
      {(recordOnly || (view && !Screen)) && <StudentSummary key={sid} student={student} view={view} input={input} engagement={engagement} />}
    </div>
    {view && Screen && <Screen key={sid} view={view} />}
  </>
}
