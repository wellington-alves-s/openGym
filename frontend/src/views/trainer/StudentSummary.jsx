// The first tab of a student's page (spec section 8): the week, the last workout, the messages, the
// private notes, the plan, the questionnaires, the money and the options. An invited student has no `view`: the money, the
// notes and the phone. One who left has the money and the notes, only the money once the account is deleted.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUI } from '../../store/useUI.js'
import { t } from '../../lib/i18n.js'
import { DAYN, DAYS, fmtDate, fmtNum } from '../../lib/format.js'
import { workoutDay } from '../../lib/history.js'
import { weekOf } from '../../lib/engagement.js'
import { messageOf } from '../../lib/trainer-message.js'
import { monthTotals } from '../../lib/billing.js'
import { fmtBRL } from '../../lib/money.js'
import { flushNotes, notesOf, openNotes, typeNotes, watchNotes } from '../../lib/student-notes.js'
import { setStudentRecord } from '../../lib/student-session.js'
import { unlinkStudent, updateStudent } from '../../lib/trainer-api.js'
import { tappable } from '../../lib/use-sheet-keyboard.js'
import { confirmSheet, workoutDetailSheet } from '../../sheets.jsx'
import { Button, TextArea } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import DietCard from '../../components/DietCard.jsx'
import AgendaSheet from '../../components/AgendaSheet.jsx'
import StudentDetail from './StudentDetail.jsx'
import StudentFinance from './StudentFinance.jsx'
import StudentForms from './StudentForms.jsx'
import { askUnlink, hasLeft, lastWorkoutText, say } from './Students.jsx'
import { useBilling } from './use-billing.js'

const NOTES_MAX = 4000   // the server's own limit (api/trainer-routes.js)
const MARK = {
  trained: { label: () => t('Trained'), icon: 'check', style: { background: 'var(--acc)', color: 'var(--on-acc)' } },
  missed: { label: () => t('Missed'), icon: 'xmark', style: { background: 'var(--surface-2)', color: 'var(--red)' } },
  planned: { label: () => t('Planned'), icon: 'dumbbell', style: { background: 'var(--surface-2)', color: 'var(--label-2)' } },
  rest: { label: () => t('Rest'), icon: 'minus', style: { color: 'var(--label-3)' } },
}

function Week({ input, engagement: { sinceLast, perWeek } }) {
  return <div className="card">
    <h2>{t('Week')}</h2>
    <div data-week style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', justifyItems: 'center', gap: 4, marginBottom: 12 }}>
      {weekOf(input).map(({ iso, state }) => {
        const day = new Date(iso + 'T12:00:00').getDay()
        const { label, icon, style } = MARK[state]
        return <div key={iso} role="img" aria-label={t(DAYN[day]) + ': ' + label()} title={label()} style={{ textAlign: 'center' }}>
          <div className="small dim" style={{ marginBottom: 4 }}>{t(DAYS[day])}</div>
          <span style={{ width: 32, height: 32, borderRadius: '50%', display: 'grid', placeItems: 'center', ...style }}><Icon name={icon} /></span>
        </div>
      })}
    </div>
    <div>{lastWorkoutText(sinceLast)}</div>
    <div className="small muted">{t('{0} per week on average', fmtNum(perWeek))}</div>
  </div>
}

function Messages({ view }) {
  const list = view.S.workouts.filter(messageOf).sort((a, b) => (b.toTrainer.at || 0) - (a.toTrainer.at || 0)).slice(0, 5)
  if (!list.length) return null
  return <div className="card">
    <h2>{t('Recent messages')}</h2>
    {list.map((w, i) => <div key={w.id ?? i} className="row" style={{ padding: '8px 0' }} {...tappable(() => workoutDetailSheet(w, view))}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="tt" style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{messageOf(w)}</div>
        <div className="small dim">{fmtDate(workoutDay(w) || w.d, true)}</div>
      </div>
      <Icon name="chevronRight" className="chev" />
    </div>)}
  </div>
}

function PrivateNotes({ sid }) {
  const n = useSyncExternalStore(watchNotes, () => notesOf(sid))
  // The back button and a swipe take the field away without a blur.
  useEffect(() => { openNotes(sid); return () => { flushNotes(sid) } }, [sid])
  const problem = (text, retry) => <div role="alert" style={{ marginTop: 8 }}>
    <div className="small muted" style={{ marginBottom: 8 }}>{text}</div>
    <Button size="sm" icon="reset" onClick={() => retry(sid)}>{t('Try again')}</Button>
  </div>
  return <div className="card">
    <h2>{t('Private notes')}</h2>
    <div className="small muted" style={{ marginBottom: 8 }}>{t('Only you can see these.')}</div>
    {n?.status === 'failed' ? problem(t('Could not load'), openNotes)
      : n && n.status !== 'loading' && <TextArea style={{ background: 'var(--surface-2)' }} rows={4} maxLength={NOTES_MAX} aria-label={t('Private notes')} value={n.text}
        onChange={e => typeNotes(sid, e.target.value)} onBlur={() => flushNotes(sid)} />}
    {n?.status === 'unsaved' && problem(t('Could not save. Try again.'), flushNotes)}
  </div>
}

function Files({ sid }) {
  const nav = useNavigate()
  return <div className="card">
    <h2>{t('Files')}</h2>
    <Button size="sm" icon="folder" onClick={() => nav('/students/' + sid + '/files')}>{t('Files')}</Button>
  </div>
}

// Nothing to read again here: the agenda is read when it is next opened.
function Appointments({ student }) {
  const book = () => useUI.getState().openSheet(close => <AgendaSheet students={[student]} studentId={student.id} onSaved={() => {}} close={close} />)
  return <div className="card">
    <h2>{t('Appointments')}</h2>
    <Button size="sm" icon="calendar" onClick={book}>{t('Book appointment')}</Button>
  </div>
}

function Options({ student, onSaved }) {
  const nav = useNavigate()
  const [phone, setPhone] = useState(student.phone || '')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const save = async patch => {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true)
    try {
      const { student: next } = await updateStudent(student.id, patch)
      setStudentRecord(next)
      if ('phone' in patch) setPhone(next.phone || '')
      useUI.getState().toast(t('Saved'))
      onSaved()
    } catch (e) { say(e) } finally { inFlight.current = false; setBusy(false) }
  }
  // Not asked during a save: `save` would drop the confirmed one without a word.
  const deactivate = () => inFlight.current || confirmSheet({
    title: t('Deactivate {0}?', student.name),
    message: t('Appointments after today leave the agenda. Once reactivated, weekly ones go on from that day, but one-off ones on the days in between do not come back.'),
    confirmText: t('Deactivate'), danger: true, onConfirm: () => save({ inactive: true }),
  })
  const unlink = () => askUnlink(student, async () => {
    try { await unlinkStudent(student.id); nav('/students', { replace: true }) } catch (e) { say(e) }
  })
  return <div className="card">
    <h2>{t('Options')}</h2>
    <form className="row" noValidate onSubmit={e => { e.preventDefault(); save({ phone: phone.trim() }) }}>
      <input className="input" style={{ flex: 1, minWidth: 0, background: 'var(--surface-2)' }} type="tel" name="tel" autoComplete="off" inputMode="tel" placeholder={t('Phone (optional)')}
        aria-label={t('Phone (optional)')} maxLength={30} value={phone} onChange={e => setPhone(e.target.value)} />
      <Button size="sm" style={{ flex: 'none' }} type="submit" aria-disabled={busy}>{t('Save')}</Button>
    </form>
    <div className="small muted" style={{ marginTop: 6 }}>{t('Include the country code, e.g. +55.')}</div>
    <div className="row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
      <Button size="sm" aria-disabled={busy} onClick={student.inactive ? () => save({ inactive: false }) : deactivate}>{student.inactive ? t('Reactivate') : t('Deactivate')}</Button>
      {student.status === 'active' && <Button size="sm" variant="danger" onClick={unlink}>{t('Unlink')}</Button>}
    </div>
  </div>
}

export default function StudentSummary({ student, view, input, engagement }) {
  // Read once for the page: a write in the invoices also moves the card on top and what Publish says.
  const billing = useBilling()
  const { data } = billing
  const entry = data?.students?.find(s => s.id === student.id)
  const late = entry ? monthTotals([entry], data.today.slice(0, 7), data.today).overdue : 0
  const overdue = !!late && <div className="card row between" style={{ color: 'var(--red)' }}>
    <strong>{t('Overdue')}</strong><strong>{fmtBRL(late)}</strong>
  </div>
  const finance = <StudentFinance student={student} billing={billing} />
  if (hasLeft(student)) return <>{overdue}{finance}{!student.gone && <PrivateNotes sid={student.id} />}</>
  const plan = <>
    <StudentDetail student={student} paused={entry?.block?.paused} />
    <DietCard student={student} paused={entry?.block?.paused} />
    <StudentForms student={student} view={view} />
  </>
  // Reactivating a student may issue the invoice that is due.
  const options = <Options student={student} onSaved={billing.load} />
  const appointments = !student.inactive && <Appointments student={student} />
  if (!view) return <>{overdue}{plan}{finance}{appointments}{options}<PrivateNotes sid={student.id} /></>
  return <>
    {overdue}
    <Week input={input} engagement={engagement} />
    <Messages view={view} />
    <PrivateNotes sid={student.id} />
    {plan}
    {finance}
    {student.status === 'active' && <Files sid={student.id} />}
    {appointments}
    {options}
  </>
}
