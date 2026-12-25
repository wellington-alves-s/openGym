import { useState } from 'react'
import { useUI } from '../store/useUI.js'
import { fmtDate, fmtVol, fmtDur, todayISO, isoOf, DAYS, weekOrder, weekStartOf, weekDayOffset, MONTHS_LONG } from '../lib/format.js'
import { effectiveRoutineIds, workoutDay, workoutDuration, sessionVolume } from '../lib/history.js'
import { pinState } from '../lib/queue.js'
import { dayNoteOf, dayNoteLine } from '../lib/day-notes.js'
import { t, tn } from '../lib/i18n.js'
import { useViewS } from '../lib/student-view.js'
import Icon from './Icon.jsx'
// sheets.jsx imports this file back: safe, nothing from either is used before it renders.
import { dayOverrideSheet, workoutDetailSheet, WorkoutRow } from '../sheets.jsx'

// With a `view` (lib/student-view.js) it only reads: a day without a workout is no button.
export default function MonthCalendar({ start, close, month, onMonth, view }) {
  const st = useViewS(view)
  // A day as 'YYYY-MM-DD' is read at local noon: new Date('2026-09-01') is UTC midnight, which is
  // still August west of UTC, so a tap on the 1st in Stats opened the month before (found by the
  // weekly run in America/Los_Angeles, .github/workflows/audit.yml).
  const [own, setOwn] = useState(() => { const d = start ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(start) ? start + 'T12:00:00' : start) : new Date(); return isoOf(d).slice(0, 7) })
  // 'YYYY-MM', the owner's when it passes one.
  const [cur, setCur] = month ? [month, onMonth] : [own, setOwn]
  const y = +cur.slice(0, 4), mo = +cur.slice(5, 7) - 1
  const step = n => setCur(isoOf(new Date(y, mo + n, 1)).slice(0, 7))
  const byDay = {}
  st.workouts.forEach(w => {
    const day = workoutDay(w)
    if (day) (byDay[day] = byDay[day] || []).push(w)
  })
  // Which column the 1st sits in, and therefore how many blanks come before it.
  const ws = weekStartOf(st)
  const startOffset = weekDayOffset(new Date(y, mo, 1).getDay(), ws)
  const daysIn = new Date(y, mo + 1, 0).getDate()
  const monthWs = st.workouts.filter(w => workoutDay(w)?.startsWith(y + '-' + String(mo + 1).padStart(2, '0')))
  const monthVol = monthWs.reduce((a, w) => a + sessionVolume(w, st), 0)
  const monthMs = monthWs.reduce((a, w) => a + workoutDuration(w), 0)
  const cells = []
  for (let i = 0; i < startOffset; i++) cells.push(<div key={'e' + i} />)
  for (let d = 1; d <= daysIn; d++) {
    const iso = y + '-' + String(mo + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0')
    // A fulfilled pin (a coach session pinned here and since done) reads as no override, as it does everywhere else.
    const ws = byDay[iso], planned = effectiveRoutineIds(st, iso).length > 0, ovr = st.dayPlan[iso] !== undefined && pinState(st, st.dayPlan[iso]) !== 'done'
    // A day off with a note on it (#261) shows the note's dot instead of the plan's, and its
    // note as the tooltip; tapping it opens the day sheet, where the note is.
    const note = !ws && !view && dayNoteOf(st, iso)
    const dotCls = ws ? 'done' : note ? 'noted' : ovr && planned ? 'ovr' : planned ? 'plan' : ''
    const Day = view && !ws ? 'div' : 'button'
    cells.push(<Day key={d} className={'cal-d' + (ws ? ' has' : '') + (note ? ' noted' : '') + (iso === todayISO() ? ' today' : '')}
      title={note ? dayNoteLine(note, t) : undefined} onClick={Day === 'div' ? undefined : () => {
      if (!ws) { close?.(); dayOverrideSheet(iso); return }
      if (ws.length === 1) { close?.(); workoutDetailSheet(ws[0], view); return }
      close?.(); useUI.getState().openSheet(c2 => <><h3>{fmtDate(iso, true)}</h3><div className="list">{ws.map(w => <WorkoutRow key={w.id} w={w} view={view} onClick={() => { c2(); workoutDetailSheet(w, view) }} />)}</div></>)
    }}><span>{d}</span><i className={dotCls} /></Day>)
  }
  return <>
    <div className="row between" style={{ marginBottom: 2 }}>
      <button className="iconbtn" onClick={() => step(-1)} aria-label={t('Previous month')}><Icon name="chevronLeft" /></button>
      <h3 style={{ margin: 0 }}>{t(MONTHS_LONG[mo])} {y}</h3>
      <button className="iconbtn" onClick={() => step(1)} aria-label={t('Next month')}><Icon name="chevronRight" /></button>
    </div>
    <div className="small muted" style={{ textAlign: 'center' }}>{monthWs.length ? `${tn('{0} workout', '{0} workouts', monthWs.length)} · ${fmtDur(monthMs)} · ${fmtVol(monthVol, st.unit)}` : t('No workouts this month')}</div>
    <div className="cal-grid">{weekOrder(ws).map(d => <div key={d} className="cal-h">{t(DAYS[d])}</div>)}{cells}</div>
    <div className="cal-legend">
      <span><i style={{ background: 'var(--acc)' }} />{t('Trained')}</span>
      <span><i style={{ background: 'var(--label-3)' }} />{t('Planned')}</span>
      <span><i style={{ background: 'var(--orange)' }} />{t('Rescheduled')}</span>
      {!view && Object.keys(st.dayNotes || {}).some(k => k.startsWith(y + '-' + String(mo + 1).padStart(2, '0')) && dayNoteOf(st, k)) &&
        <span><i style={{ background: 'var(--indigo)' }} />{t('Day note')}</span>}
    </div>
    {!view && <div className="small dim" style={{ textAlign: 'center', marginTop: 10 }}>{t('Tap a trained day for details · tap any other day to plan a session')}</div>}
  </>
}
