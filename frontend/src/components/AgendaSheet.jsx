// Books an appointment, or changes one (`item`, an occurrence). `scope` says how much of it: 'entry' a
// one-off, 'day' one day of a series, 'following' that day of the series and the ones after it.
// `students` are the trainer's records; `onSaved(answer)` reads the agenda again. It also runs after a failed
// write, with no answer and the sheet still open: the write may have landed with only its answer lost.
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { putAppointment, putDay } from '../lib/agenda-api.js'
import { KINDS, agendaError, itemName } from '../lib/agenda.js'
import { newId } from '../lib/cashbook.js'
import { DAYN, DAYS, todayISO, weekOrder, weekStartOf } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { Button, Segmented, SelectRow } from './ui.jsx'

/** One write at a time. A failure stays in the sheet, or goes to a toast once the sheet is gone, and
    `reload()` shows what the server kept. */
export function useWrite(reload) {
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const shown = useRef(true)
  useEffect(() => { shown.current = true; return () => { shown.current = false } }, [])
  const run = async (write, then) => {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setErr(null)
    try { then(await write()) }
    catch (e) {
      if (shown.current) setErr(agendaError(e))
      else useUI.getState().toast(agendaError(e))
      reload()
    } finally { inFlight.current = false; setBusy(false) }
  }
  return { err, busy, inFlight, run, clearErr: () => setErr(null) }
}

export const toastClash = answer => { if (answer.clash) useUI.getState().toast(t('Saved. It overlaps another appointment.')) }

const label = text => <div className="small muted" style={{ margin: '10px 0 4px' }}>{text}</div>

export default function AgendaSheet({ students, item, scope, kind: startKind, studentId: startStudent, date: startDate, onSaved, close }) {
  const mode = item ? scope : 'new'
  const weekStart = useStore(s => weekStartOf(s.S))
  const bookable = students.filter(s => (s.status === 'invited' || s.status === 'active') && !s.inactive && !s.gone)
  const [kind, setKind] = useState(item?.kind || startKind || 'session')
  const [studentId, setStudentId] = useState(item ? item.studentId : bookable.some(s => s.id === startStudent) ? startStudent : '')
  const [title, setTitle] = useState(item?.title || '')
  const [date, setDate] = useState(item?.date || startDate || todayISO())
  const [time, setTime] = useState(item?.time || '')
  const [minutes, setMinutes] = useState(String(item?.minutes || 60))
  const [days, setDays] = useState(mode === 'following' ? item.days : [])
  const [until, setUntil] = useState((mode === 'following' && item.until) || '')
  // One id each for the life of the sheet: sent again after a lost answer, it does not add another.
  const [id] = useState(() => item?.id || newId())
  const [nextSeries] = useState(newId)
  const { err, busy, run } = useWrite(onSaved)
  const repeating = mode === 'new' || mode === 'following'

  const submit = ev => {
    ev.preventDefault()
    const who = kind === 'personal' ? { title: title.trim() } : { studentId }
    const slot = { time, minutes: Number(minutes) }
    const repeat = days.length ? { days, ...(until && { until }) } : {}
    run(() => (mode === 'day' ? putDay(id, item.on, { date, ...slot })
      : mode === 'following' ? putAppointment(id, { from: item.on, newId: nextSeries, kind, ...who, ...slot, ...repeat })
        : putAppointment(id, { kind, ...who, date, ...slot, ...repeat })),
    answer => { onSaved(answer); close(); toastClash(answer) })
  }
  const toggle = d => setDays(days.includes(d) ? days.filter(x => x !== d) : [...days, d].sort())
  const heading = { new: () => t('New appointment'), entry: () => t('Edit appointment'), day: () => t('Change this day'), following: () => t('Change this and following') }

  return <form onSubmit={submit} noValidate>
    <h3 style={{ marginBottom: 12 }}>{heading[mode]()}</h3>
    {(mode === 'day' || mode === 'following') && <div className="small muted" style={{ overflowWrap: 'anywhere' }}>{itemName(item)}</div>}
    {mode === 'new' && <>
      <Segmented options={Object.entries(KINDS).map(([value, name]) => ({ value, label: name() }))} value={kind} onChange={setKind} />
      <div style={{ height: 10 }} />
      {kind !== 'personal' && <div className="sect-b">
        <SelectRow title={studentId ? t('Student') : t('Choose a student')} value={studentId} onChange={setStudentId}
          options={bookable.map(s => ({ value: s.id, label: s.name }))} />
      </div>}
    </>}
    {kind === 'personal' && mode !== 'day' && <input className="input" autoComplete="off" maxLength={80}
      placeholder={t('Title')} aria-label={t('Title')} value={title} onChange={e => setTitle(e.target.value)} />}
    {mode !== 'following' && <>
      {label(t('Date'))}
      <input className="input" type="date" aria-label={t('Date')} value={date} onChange={e => setDate(e.target.value)} />
    </>}
    {label(t('Start time'))}
    <input className="input" type="time" aria-label={t('Start time')} value={time} onChange={e => setTime(e.target.value)} />
    {label(t('Duration (min)'))}
    <input className="input" type="number" inputMode="numeric" min={15} max={480} aria-label={t('Duration (min)')} value={minutes} onChange={e => setMinutes(e.target.value)} />
    {repeating && <>
      {label(t('Repeats on'))}
      <div className="chips" style={{ flexWrap: 'wrap' }}>
        {weekOrder(weekStart).map(d => <button key={d} type="button" className={'chip nocap' + (days.includes(d) ? ' on' : '')}
          aria-label={t(DAYN[d])} aria-pressed={days.includes(d)} onClick={() => toggle(d)}>{t(DAYS[d])}</button>)}
      </div>
      {!!days.length && <>
        {label(t('Ends on (optional)'))}
        <input className="input" type="date" aria-label={t('Ends on (optional)')} value={until} onChange={e => setUntil(e.target.value)} />
      </>}
    </>}
    {err && <div className="card small" role="alert" style={{ marginTop: 10, color: 'var(--red)' }}>{err}</div>}
    <div style={{ height: 14 }} />
    <Button variant="primary" type="submit" aria-disabled={busy}>{t('Save')}</Button>
  </form>
}
