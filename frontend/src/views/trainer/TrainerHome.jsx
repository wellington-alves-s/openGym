// The Home of an approved trainer: how many students are at each level, who needs attention, what they
// wrote and answered this week, and which payments wait for a yes. Read from the server on every visit and kept nowhere else.
import { useNavigate } from 'react-router-dom'
import { t } from '../../lib/i18n.js'
import { fmtDate } from '../../lib/format.js'
import { isOverdue, monthTotals } from '../../lib/billing.js'
import { fmtBRL } from '../../lib/money.js'
import { workoutDay } from '../../lib/history.js'
import { openedStudentFrom } from '../../lib/nav.js'
import { tappable } from '../../lib/use-sheet-keyboard.js'
import { Button } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import LevelChip from '../../components/LevelChip.jsx'
import TodayAgenda from '../../components/TodayAgenda.jsx'
import { formAnswersSheet } from '../../components/FormAnswers.jsx'
import { dateOf } from '../../components/VersionsSheet.jsx'
import { BillingTags, LoadFailed, lastWorkoutText, newStudentSheet, useStudents } from './Students.jsx'
import { useBilling } from './use-billing.js'

const COUNTED = ['lapsed', 'risk', 'returned', 'wavering', 'engaged']   // new and no plan are neutral

export default function TrainerHome() {
  const nav = useNavigate()
  const { list, linked, levelsKnown, load } = useStudents()
  const students = linked.filter(s => !s.inactive)
  // Money is owed whatever the status: the invited, the inactive and those who left count here.
  const { data: billing } = useBilling()
  const bills = new Map(billing?.students?.map(s => [s.id, s]))
  const review = billing?.students ? monthTotals(billing.students, billing.today.slice(0, 7), billing.today).review : []
  const slipping = students.filter(s => s.level === 'lapsed' || s.level === 'risk').sort((a, b) => b.stopped - a.stopped)
  const overdue = [...bills.values()].filter(b => b.invoices?.some(x => isOverdue(x, billing.today)) && !slipping.some(s => s.id === b.id))
  const attention = [...slipping, ...overdue.map(b => students.find(s => s.id === b.id) || b)]
  const messages = students.flatMap(s => s.messages.map(m => ({ ...m, student: s }))).sort((a, b) => b.at - a.at)
  // From `linked`: being inactive hides no answers.
  const answered = linked.flatMap(s => s.forms.map(f => ({ ...f, student: s }))).sort((a, b) => b.sentAt - a.sentAt)
  const open = sid => { openedStudentFrom(sid, '/home'); nav('/students/' + sid) }
  const row = (key, student, children, onTap = () => open(student.id)) => <div key={key} className="row" style={{ padding: '8px 0' }} {...tappable(onTap)}>
    <div style={{ flex: 1, minWidth: 0 }}>
      <strong style={{ overflowWrap: 'anywhere' }}>{student.name}</strong>
      {children}
    </div>
    <Icon name="chevronRight" className="chev" />
  </div>

  const toConfirm = !!review.length && <div className="card">
    <h2>{t('To confirm')}</h2>
    {review.map(({ student, invoice }) => row(student.id + invoice.id, student, <div className="small dim">{fmtBRL(invoice.amount)}</div>))}
  </div>

  return <div className="narrow">
    <h2 style={{ margin: '8px 0 16px' }}>{t('Home')}</h2>
    <TodayAgenda students={Array.isArray(list) ? list : []} />
    {list === null ? null
      : list === 'failed' ? <LoadFailed load={load} />
      : !list.length ? <div className="card">
        <div className="muted" style={{ marginBottom: 10 }}>{t('No students yet. Add your first student to send them an invite link.')}</div>
        <Button variant="primary" size="sm" icon="plus" onClick={() => newStudentSheet(load)}>{t('New student')}</Button>
      </div>
      : !levelsKnown ? <><LoadFailed load={load} levels />{toConfirm}</>
      : <>
        <div className="tiles">
          {COUNTED.map(level => <div key={level} className="tile tappable" {...tappable(() => nav('/students?level=' + level))}>
            <div className="l"><LevelChip level={level} /></div>
            <div className="v">{students.filter(s => s.level === level).length}</div>
          </div>)}
        </div>
        {toConfirm}
        {!!attention.length && <div className="card">
          <h2>{t('Needs attention')}</h2>
          {attention.map(s => row(s.id, s, <div className="row small dim" style={{ gap: 8, flexWrap: 'wrap' }}>
            {s.level && <LevelChip level={s.level} />}<BillingTags entry={bills.get(s.id)} today={billing?.today} />{s.level && <span>{lastWorkoutText(s.sinceLast)}</span>}
          </div>))}
        </div>}
        {!!messages.length && <div className="card">
          <h2>{t('Messages this week')}</h2>
          {messages.map((m, i) => row(i, m.student, <>
            <div style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{m.text}</div>
            <div className="small dim">{fmtDate(workoutDay(m), true)}</div>
          </>))}
        </div>}
        {!!answered.length && <div className="card">
          <h2>{t('Answered questionnaires')}</h2>
          {answered.map(f => row(f.id, f.student, <>
            <div style={{ overflowWrap: 'anywhere' }}>{f.name}</div>
            <div className="small dim">{dateOf(f.sentAt)}</div>
          </>, () => formAnswersSheet(f.student.id, f.id, f.student.name)))}
        </div>}
      </>}
  </div>
}
