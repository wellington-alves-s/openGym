// The trainer's appointments, a week at a time. Read from the server on every visit and kept in memory only.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { getAgenda } from '../../lib/agenda-api.js'
import { KINDS, MARKS, byDay, endTime, itemName, weekDays } from '../../lib/agenda.js'
import { fmtDate, todayISO, weekStartOf } from '../../lib/format.js'
import { addDays } from '../../lib/program.js'
import { listStudents } from '../../lib/trainer-api.js'
import { t } from '../../lib/i18n.js'
import { tappable } from '../../lib/use-sheet-keyboard.js'
import { Button } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import { Tag } from '../../components/LevelChip.jsx'
import AgendaSheet from '../../components/AgendaSheet.jsx'
import AppointmentSheet from '../../components/AppointmentSheet.jsx'

export default function TrainerAgenda() {
  const nav = useNavigate()
  const weekStart = useStore(s => weekStartOf(s.S))
  const [day, setDay] = useState(todayISO)
  const [typed, setTyped] = useState(day)
  const days = weekDays(day, weekStart)
  const from = days[0]
  const [data, setData] = useState(null)
  // A sheet keeps what it was opened with: a number to bump reads whatever week is shown by then.
  const [tick, setTick] = useState(0)
  const reload = () => setTick(n => n + 1)

  useEffect(() => {
    let live = true
    Promise.all([getAgenda(from, addDays(from, 6)), listStudents()]).then(
      ([agenda, students]) => { if (live) setData({ from, ...agenda, students }) },
      // A reload that failed leaves what is shown of the same week.
      () => { if (live) setData(prev => (prev?.from === from && prev.items ? prev : { from })) })
    return () => { live = false }
  }, [from, tick])
  const week = data?.from === from ? data : null

  const go = date => { setDay(date); setTyped(date) }
  // A year half typed reads as 0002: it stays in the field and asks for nothing.
  const pick = value => { setTyped(value); if (value.length === 10 && value >= '2000-01-01') setDay(value) }
  const open = item => useUI.getState().openSheet(close => <AppointmentSheet item={item} students={week.students} onChanged={reload} close={close} />)
  const book = start => useUI.getState().openSheet(close => <AgendaSheet students={week.students} {...start} onSaved={reload} close={close} />)

  const row = item => {
    const struck = item.st === 'cancelled' ? { textDecoration: 'line-through' } : undefined
    return <div key={item.id + item.on} data-appt="" className="row" style={{ padding: '8px 0' }} {...tappable(() => open(item))}>
      <span className="small" style={{ ...struck, whiteSpace: 'nowrap' }}>{item.time}–{endTime(item.time, item.minutes)}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <strong style={{ ...struck, overflowWrap: 'anywhere' }}>{itemName(item)}</strong>
        <div className="row small dim" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span>{KINDS[item.kind]()}</span>
          {item.st && <Tag>{MARKS[item.st]()}</Tag>}
          {item.clash && <Tag color="var(--orange)">{t('Overlaps')}</Tag>}
          {item.repeats && <span role="img" aria-label={t('Repeats')}><Icon name="repeat" /></span>}
        </div>
      </div>
      <Icon name="chevronRight" className="chev" />
    </div>
  }
  const dueRow = due => <div key={'due' + due.studentId} className="row" style={{ padding: '8px 0' }}>
    <div className="small" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{t('Next assessment: {0}', due.name || t('A student'))}</div>
    <Button size="sm" onClick={() => book({ kind: 'assessment', studentId: due.studentId, date: due.date })}>{t('Book a time')}</Button>
  </div>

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
      : !week.items ? <div className="card" role="alert">
        <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load the agenda. Check your connection and try again.')}</div>
        <Button size="sm" icon="reset" onClick={() => { setData(null); reload() }}>{t('Try again')}</Button>
      </div>
      : byDay(week.items, days).map(({ date, items }) => {
        const due = week.due.filter(d => d.date === date)
        return <section key={date}>
          <h4 className="sec">{fmtDate(date, true)}</h4>
          {!!(items.length || due.length) && <div className="card">{items.map(row)}{due.map(dueRow)}</div>}
        </section>
      })}
  </div>
}
