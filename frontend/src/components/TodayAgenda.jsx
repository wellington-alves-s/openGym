// Today's appointments on the trainer's Home, and the way into the agenda. Kept in memory only.
// `students` are only for the booking form; the names come on the items.
import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUI } from '../store/useUI.js'
import { getAgenda, putDay } from '../lib/agenda-api.js'
import { byDay, itemName } from '../lib/agenda.js'
import { todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { AgendaFailed, AppointmentRow, DueRow, useAgenda } from './AgendaRows.jsx'
import AgendaSheet, { useWrite } from './AgendaSheet.jsx'
import AppointmentSheet from './AppointmentSheet.jsx'
import { Button } from './ui.jsx'

export default function TodayAgenda({ students }) {
  const nav = useNavigate()
  const today = todayISO()
  const { shown, reload, retry } = useAgenda(today, () => getAgenda(today, today))
  const { err, busy, run, clearErr } = useWrite(reload)
  // The reason a mark here was refused is old once something else was done.
  const changed = answer => { clearErr(); reload(answer) }
  useEffect(clearErr, [today])
  const open = item => useUI.getState().openSheet(close => <AppointmentSheet item={item} students={students} onChanged={changed} close={close} />)
  const book = due => useUI.getState().openSheet(close => <AgendaSheet students={students} kind="assessment" studentId={due.studentId} date={due.date} onSaved={changed} close={close} />)
  const mark = (item, st) => run(() => putDay(item.id, item.on, { st }), reload)

  const row = item => <div key={item.id + item.on}>
    <AppointmentRow item={item} onOpen={() => open(item)} />
    {item.kind !== 'personal' && !item.st && <div className="row" style={{ marginBottom: 8 }}>
      <Button size="sm" style={{ minHeight: 40 }} aria-disabled={busy} aria-label={`${t('Attended')}: ${itemName(item)}`} onClick={() => mark(item, 'done')}>{t('Attended')}</Button>
      <Button size="sm" style={{ minHeight: 40 }} aria-disabled={busy} aria-label={`${t('Missed')}: ${itemName(item)}`} onClick={() => mark(item, 'missed')}>{t('Missed')}</Button>
    </div>}
  </div>
  const list = () => {
    const [{ items }] = byDay(shown.items, [today])
    const due = shown.due.filter(d => d.date === today)
    if (!items.length && !due.length) return <div className="muted" style={{ marginBottom: 10 }}>{t('Nothing today')}</div>
    return <>
      {items.map(row)}
      {/* A sheet keeps the students it was opened with: not before this one is among them. */}
      {due.map(d => <DueRow key={'due' + d.studentId} due={d} disabled={!students.some(s => s.id === d.studentId)} onBook={() => book(d)} />)}
    </>
  }

  return <div className="card">
    <h2>{t('Today')}</h2>
    {err && <div className="small" role="alert" style={{ marginBottom: 10, color: 'var(--red)' }}>{err}</div>}
    {!shown ? <div className="muted" style={{ marginBottom: 10 }}>{t('Loading…')}</div>
      : !shown.items ? <div style={{ marginBottom: 10 }}><AgendaFailed retry={retry} /></div>
        : list()}
    <Button size="sm" icon="calendar" onClick={() => nav('/agenda')}>{t('Open agenda')}</Button>
  </div>
}
