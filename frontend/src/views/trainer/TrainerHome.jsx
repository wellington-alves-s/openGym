// The Home of an approved trainer: how many students are at each level, who needs attention and what
// they wrote this week. Read from the server on every visit and kept nowhere else.
import { useNavigate } from 'react-router-dom'
import { t } from '../../lib/i18n.js'
import { fmtDate } from '../../lib/format.js'
import { workoutDay } from '../../lib/history.js'
import { openedStudentFrom } from '../../lib/nav.js'
import { tappable } from '../../lib/use-sheet-keyboard.js'
import { Button } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import LevelChip from '../../components/LevelChip.jsx'
import { LoadFailed, lastWorkoutText, newStudentSheet, useStudents } from './Students.jsx'

const COUNTED = ['lapsed', 'risk', 'returned', 'wavering', 'engaged']   // new and no plan are neutral

export default function TrainerHome() {
  const nav = useNavigate()
  const { list, linked, levelsKnown, load } = useStudents()
  const students = linked.filter(s => !s.inactive)
  const attention = students.filter(s => s.level === 'lapsed' || s.level === 'risk').sort((a, b) => b.stopped - a.stopped)
  const messages = students.flatMap(s => s.messages.map(m => ({ ...m, student: s }))).sort((a, b) => b.at - a.at)
  const open = sid => { openedStudentFrom(sid, '/home'); nav('/students/' + sid) }
  const row = (key, student, children) => <div key={key} className="row" style={{ padding: '8px 0' }} {...tappable(() => open(student.id))}>
    <div style={{ flex: 1, minWidth: 0 }}>
      <strong style={{ overflowWrap: 'anywhere' }}>{student.name}</strong>
      {children}
    </div>
    <Icon name="chevronRight" className="chev" />
  </div>

  return <div className="narrow">
    <h2 style={{ margin: '8px 0 16px' }}>{t('Home')}</h2>
    {list === null ? null
      : list === 'failed' ? <LoadFailed load={load} />
      : !list.length ? <div className="card">
        <div className="muted" style={{ marginBottom: 10 }}>{t('No students yet. Add your first student to send them an invite link.')}</div>
        <Button variant="primary" size="sm" icon="plus" onClick={() => newStudentSheet(load)}>{t('New student')}</Button>
      </div>
      : !levelsKnown ? <LoadFailed load={load} levels />
      : <>
        <div className="tiles">
          {COUNTED.map(level => <div key={level} className="tile tappable" {...tappable(() => nav('/students?level=' + level))}>
            <div className="l"><LevelChip level={level} /></div>
            <div className="v">{students.filter(s => s.level === level).length}</div>
          </div>)}
        </div>
        {!!attention.length && <div className="card">
          <h2>{t('Needs attention')}</h2>
          {attention.map(s => row(s.id, s, <div className="row small dim" style={{ gap: 8, flexWrap: 'wrap' }}>
            <LevelChip level={s.level} /><span>{lastWorkoutText(s.sinceLast)}</span>
          </div>))}
        </div>}
        {!!messages.length && <div className="card">
          <h2>{t('Messages this week')}</h2>
          {messages.map((m, i) => row(i, m.student, <>
            <div style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{m.text}</div>
            <div className="small dim">{fmtDate(workoutDay(m), true)}</div>
          </>))}
        </div>}
      </>}
  </div>
}
