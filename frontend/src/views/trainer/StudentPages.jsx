// The trainer's page of a student: the header, the tabs and the screen of the route. The student is
// in lib/student-session.js; the screens are the app's own, given the student's `view`.
import { useContext, useMemo } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { t } from '../../lib/i18n.js'
import { isoOf, todayISO, weekStartOf } from '../../lib/format.js'
import { workoutDay } from '../../lib/history.js'
import { UnderPageContext } from '../../lib/draft-session.js'
import { calendarOf, engagementOf } from '../../lib/engagement.js'
import { reloadStudentSession, useStudentSession } from '../../lib/student-session.js'
import { whatsappLink } from '../../lib/whatsapp.js'
import { Button, Segmented } from '../../components/ui.jsx'
import { openExternal } from '../../components/CustomMedia.jsx'
import Icon from '../../components/Icon.jsx'
import LevelChip from '../../components/LevelChip.jsx'
import StudentSummary from './StudentSummary.jsx'
import { STATUS } from './Students.jsx'

// What lib/engagement.js needs of an open student.
const engagementInput = (view, student, today) => ({
  today, weekStart: weekStartOf(view.S),
  linkedDay: isoOf(new Date(view.linkedAt || student.linkedAt || student.created)),
  trained: view.S.workouts.map(workoutDay).filter(Boolean),
  versions: calendarOf(view.versions),
})

/** `tab`: the route's last segment, none on the summary. `Screen`: what draws it, given the view. */
export default function StudentPage({ tab = '', Screen }) {
  const { sid } = useParams()
  const nav = useNavigate()
  const under = useContext(UnderPageContext)
  const { status, student, view } = useStudentSession(sid)
  const today = todayISO()
  const input = useMemo(() => view && engagementInput(view, student, today), [view, student, today])
  const engagement = useMemo(() => input && engagementOf(input), [input])
  if (status === 'gone') return under ? null : <Navigate to="/students" replace />

  const base = '/students/' + sid
  const gallery = tab === 'photos'   // has a back button of its own, to Body
  const whatsapp = whatsappLink(student?.phone)
  return <>
    <div className="narrow">
      <div className="row" style={{ margin: '8px 0 16px', gap: 8 }}>
        {!gallery && <button className="iconbtn" data-back="/students" onClick={() => nav('/students')} aria-label={t('Students')}><Icon name="chevronLeft" /></button>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ margin: 0, overflowWrap: 'anywhere' }}>{student?.name}</h2>
          <div className="row small dim" style={{ gap: 8 }}>
            {engagement && <LevelChip level={engagement.level} />}
            {view && tab && <span>{t('Read only')}</span>}
            {status === 'invited' && STATUS.invited()}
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
      {(status === 'invited' || (view && !Screen)) && <StudentSummary key={sid} student={student} view={view} input={input} engagement={engagement} />}
    </div>
    {view && Screen && <Screen key={sid} view={view} />}
  </>
}
