import { useState } from 'react'
import { t, tn } from '../lib/i18n.js'
import { WorkoutRow, DayNoteRow, workoutDetailSheet, logPastWorkoutSheet } from '../sheets.jsx'
import { Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import ActivityTabs from '../components/ActivityTabs.jsx'
import MonthCalendar from '../components/MonthCalendar.jsx'
import { dayNoteOf } from '../lib/day-notes.js'
import { workoutDay } from '../lib/history.js'
import { todayISO } from '../lib/format.js'
import { reportSheet } from '../components/ReportSheet.jsx'
import { useViewS } from '../lib/student-view.js'

// Newest first: every workout, and in between them the days off you left a note on (#261). A
// note on a day that has a workout too stays in the day sheet; the workout speaks for that day.
export function historyRows(S) {
  // The calendar's day (an old record without a usable `d` goes by its start).
  const workouts = (S.workouts || []).map(w => ({ d: workoutDay(w) || w.d, w }))
  const trained = new Set(workouts.map(r => r.d))
  const notes = Object.keys(S.dayNotes || {}).filter(d => !trained.has(d)).map(d => ({ d, note: dayNoteOf(S, d) })).filter(x => x.note)
  const rows = [...workouts, ...notes]
  // Stable, so workouts keep the order they are stored in (by day, then start) within a day.
  return rows.map((r, i) => [r, i]).sort((a, b) => (a[0].d < b[0].d ? 1 : a[0].d > b[0].d ? -1 : b[1] - a[1])).map(([r]) => r)
}

// The rows of one month ('YYYY-MM'). A workout with no day at all is in none, as on the calendar.
export const monthRows = (S, month) => historyRows(S).filter(r => (r.w ? workoutDay(r.w) : r.d)?.startsWith(month))

// The month picked, kept for the session so coming back shows it again.
let pickedMonth = null

// With a `view` (lib/student-view.js) it is a student's history, read by the trainer.
export default function History({ view }) {
  const S = useViewS(view)
  const [picked, setPicked] = useState(view ? null : pickedMonth)
  const month = picked || todayISO().slice(0, 7)
  // The current month is not a pick: kept as one, an app left open past month end stayed on it.
  const onMonth = m => {
    const next = m === todayISO().slice(0, 7) ? null : m
    if (!view) pickedMonth = next
    setPicked(next)
  }
  const rows = monthRows(S, month).filter(r => r.w || !view)
  return <>
    {!view && <div className="hdr">
      <div style={{ flex: 1 }}><h1>{t('History')}</h1><div className="sub">{tn('{0} workout', '{0} workouts', S.workouts.length)}</div></div>
      {S.workouts.length > 0 && <button className="iconbtn" onClick={reportSheet} aria-label={t('Performance report')} title={t('Performance report')}><Icon name="note" /></button>}</div>}
    {!view && <ActivityTabs />}
    {/* One column on a computer: the calendar's square cells filled a full-width window. */}
    <div className="narrow">
      {!view && <Button icon="plus" onClick={logPastWorkoutSheet} style={{ marginBottom: 12 }}>{t('Log a past workout')}</Button>}
      <div className="card"><MonthCalendar month={month} onMonth={onMonth} view={view} /></div>
      {rows.length > 0 && <div className="list">{rows.map(r => r.w
        ? <WorkoutRow key={r.w.id} w={r.w} view={view} onClick={() => workoutDetailSheet(r.w, view)} />
        : <DayNoteRow key={'note-' + r.d} iso={r.d} note={r.note} />)}</div>}
      {/* A welcome for an empty history only: the calendar already says an empty month is one. */}
      {!(view ? S.workouts : historyRows(S)).length && <div className="empty"><div className="ico"><Icon name="history" /></div>{view ? t('No workouts logged.') : t('No workouts yet. Your first one will land here.')}</div>}
    </div>
  </>
}
