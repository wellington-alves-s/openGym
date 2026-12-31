// The trainer's appointments, a week at a time. Read from the server on every visit and kept in memory only.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { getAgenda } from '../../lib/agenda-api.js'
import { byDay, weekDays } from '../../lib/agenda.js'
import { fmtDate, todayISO, weekStartOf } from '../../lib/format.js'
import { addDays } from '../../lib/program.js'
import { listStudents } from '../../lib/trainer-api.js'
import { t } from '../../lib/i18n.js'
import { Button } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import { AgendaFailed, AppointmentRow, DueRow, useAgenda } from '../../components/AgendaRows.jsx'
import AgendaSheet from '../../components/AgendaSheet.jsx'
import AppointmentSheet from '../../components/AppointmentSheet.jsx'

export default function TrainerAgenda() {
  const nav = useNavigate()
  const weekStart = useStore(s => weekStartOf(s.S))
  const [day, setDay] = useState(todayISO)
  const [typed, setTyped] = useState(day)
  const days = weekDays(day, weekStart)
  const today = todayISO()
  const from = days[0]
  const { shown: week, reload, retry } = useAgenda(from, () =>
    Promise.all([getAgenda(from, addDays(from, 6)), listStudents()]).then(([agenda, students]) => ({ ...agenda, students })))

  const go = date => { setDay(date); setTyped(date) }
  // A year half typed reads as 0002: it stays in the field and asks for nothing.
  const pick = value => { setTyped(value); if (value.length === 10 && value >= '2000-01-01') setDay(value) }
  const open = item => useUI.getState().openSheet(close => <AppointmentSheet item={item} students={week.students} onChanged={reload} close={close} />)
  const book = start => useUI.getState().openSheet(close => <AgendaSheet students={week.students} {...start} onSaved={reload} close={close} />)

  return <div className="narrow">
    <div className="row" style={{ margin: '8px 0 16px' }}>
      <button type="button" className="iconbtn" data-back="/home" onClick={() => nav('/home')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <h2 style={{ margin: 0, flex: 1 }}>{t('Appointments')}</h2>
      <button type="button" className="iconbtn" disabled={!week?.items} onClick={() => book({ date: day })} aria-label={t('Book appointment')}><Icon name="plus" /></button>
    </div>
    <div className="row" style={{ marginBottom: 8 }}>
      <button type="button" className="iconbtn" onClick={() => go(addDays(day, -7))} aria-label={t('Previous week')}><Icon name="chevronLeft" /></button>
      <Button size="sm" onClick={() => go(todayISO())}>{t('Today')}</Button>
      <input className="input" type="date" style={{ flex: 1, minWidth: 0 }} aria-label={t('Go to date')} value={typed} onChange={e => pick(e.target.value)} />
      <button type="button" className="iconbtn" onClick={() => go(addDays(day, 7))} aria-label={t('Next week')}><Icon name="chevronRight" /></button>
    </div>
    {!week ? <div className="card muted">{t('Loading…')}</div>
      : !week.items ? <div className="card"><AgendaFailed retry={retry} /></div>
      : <>{!week.items.length && <div className="card muted">{t('No appointments booked.')}</div>}
      {byDay(week.items, days).map(({ date, items }) => {
        const due = week.due.filter(d => d.date === date)
        return <section key={date}>
          {date === today ? <h4 className="sec" aria-current="date" style={{ color: 'var(--acc)', fontWeight: 600 }}>{t('Today')} · {fmtDate(date, true)}</h4>
            : <h4 className="sec">{fmtDate(date, true)}</h4>}
          {!!(items.length || due.length) && <div className="card">
            {items.map(item => <AppointmentRow key={item.id + item.on} item={item} onOpen={() => open(item)} />)}
            {due.map(d => <DueRow key={'due' + d.studentId} due={d} onBook={() => book({ kind: 'assessment', studentId: d.studentId, date: d.date })} />)}
          </div>}
        </section>
      })}</>}
  </div>
}
