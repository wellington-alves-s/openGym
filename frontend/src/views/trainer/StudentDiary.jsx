// A student's food diary as their trainer reads it: a month's numbers and its recorded days. Read
// only, kept in this screen's state and nowhere else, and it reads no training data.
import { useContext, useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { Item, Totals } from '../../components/DietView.jsx'
import Icon from '../../components/Icon.jsx'
import { Button } from '../../components/ui.jsx'
import { dayView, monthSummary } from '../../lib/diary.js'
import { mealTotals } from '../../lib/diet.js'
import { UnderPageContext } from '../../lib/draft-session.js'
import { MONTHS_LONG, fmtDate, isoOf, todayISO } from '../../lib/format.js'
import { dateLocale, t } from '../../lib/i18n.js'
import { getStudentDiary, listStudents } from '../../lib/trainer-api.js'
import { tappable } from '../../lib/use-sheet-keyboard.js'

const wrap = { minWidth: 0, overflowWrap: 'anywhere' }
const whole = n => Math.round(n).toLocaleString(dateLocale())
const kcalOf = (totals, target) => (target ? t('{0} of {1} kcal', whole(totals.kcal), whole(target.kcal)) : `${whole(totals.kcal)} kcal`)
const Partial = ({ when }) => when ? <div className="small dim">{t('Does not include items without values.')}</div> : null

function Meal({ row, hasMenu }) {
  const { name, time, planned, entry, extra } = row
  const eaten = entry && !entry.skipped ? mealTotals(entry) : null
  const target = planned ? mealTotals(planned) : null
  return <div data-slot={row.slot} style={{ borderTop: 'var(--hair) solid var(--sep)', paddingTop: 10, marginTop: 10 }}>
    <div className="row between" style={{ alignItems: 'flex-start' }}>
      <span style={wrap}><strong>{name}</strong>{time && <span className="dim"> · {time}</span>}</span>
      <span className="small dim" style={{ flex: 'none' }}>
        {eaten ? kcalOf(eaten, target) : <>{entry ? t('Skipped') : t('Not recorded')}{target && ' · ' + t('Plan: {0} kcal', whole(target.kcal))}</>}
      </span>
    </div>
    {eaten && <>
      {entry.items.map((item, i) => <Item key={i} item={item} />)}
      {planned && <div style={{ marginTop: 8 }}><span className={'tag nocap' + (entry.asPlanned ? ' acc' : '')}>{entry.asPlanned ? t('as planned') : t('with changes')}</span></div>}
      <Partial when={eaten.partial || target?.partial} />
    </>}
    {/* with no menu that day there is nothing to be extra to */}
    {hasMenu && extra && <div style={{ marginTop: 8 }}><span className="tag nocap">{t('extra')}</span></div>}
  </div>
}

function Day({ date, view, today }) {
  const [open, setOpen] = useState(false)
  return <div className="card" data-day={date}>
    <div className="row between" style={{ cursor: 'pointer' }} aria-expanded={open} {...tappable(() => setOpen(!open))}>
      <strong style={wrap}>{fmtDate(date, true, date.slice(0, 4) !== today.slice(0, 4))}</strong>
      <span className="small dim" style={{ flex: 'none' }}>{kcalOf(view.eaten, view.target)}</span>
    </div>
    {open && <>
      {view.menu && <div className="small dim" style={{ ...wrap, marginTop: 10 }}>{view.menu.name}</div>}
      <Totals view={view} bare />
      {view.rows.map(row => <Meal key={row.slot} row={row} hasMenu={!!view.menu} />)}
    </>}
  </div>
}

function Month({ data, month, today }) {
  const sum = monthSummary(data, month, { today, from: data.from })
  const days = Object.keys(data.days).filter(date => date.startsWith(month)).sort().reverse()
    .map(date => ({ date, view: dayView({ date, today, month: data, planRec: null, lastMenu: null, mealNames: [] }) }))
    .filter(d => d.view.rows.some(r => r.entry))
  return <>
    <div className="card">
      <strong>{t('Recorded {0} of {1} days', sum.recorded, sum.of)}</strong>
      {sum.planned > 0 && <>
        <div style={{ marginTop: 4 }}>{t('Plan meals done: {0} of {1} ({2}%)', sum.done, sum.planned, Math.round(sum.adherence * 100))}</div>
        <div className="small dim" style={{ marginTop: 4 }}>
          {[t('As planned: {0}', sum.asPlanned), t('With changes: {0}', sum.changed), t('Skipped: {0}', sum.skipped), t('Not recorded: {0}', sum.blank)].join(' · ')}
        </div>
      </>}
      {sum.extra > 0 && <div className="small dim" style={{ marginTop: 4 }}>{t('Extra meals: {0}', sum.extra)}</div>}
    </div>
    {days.map(d => <Day key={d.date} date={d.date} view={d.view} today={today} />)}
  </>
}

function Diary({ sid }) {
  const nav = useNavigate()
  const under = useContext(UnderPageContext)
  // null while loading or when the list cannot be read, 'gone' when the student is not on it.
  const [student, setStudent] = useState(null)
  useEffect(() => { listStudents().then(list => setStudent(list.find(s => s.id === sid) || 'gone'), () => {}) }, [sid])
  const today = todayISO()
  const [month, setMonth] = useState(() => today.slice(0, 7))
  const [attempt, setAttempt] = useState(0)
  const [answer, setAnswer] = useState(null)   // { month, data } or { month, failed }
  // The link day, kept apart so the arrows still work after a month that did not load.
  const [from, setFrom] = useState(null)
  useEffect(() => {
    let live = true
    getStudentDiary(sid, month).then(
      data => { if (live) { setAnswer({ month, data }); if (data.from) setFrom(data.from) } },
      () => { if (live) setAnswer({ month, failed: true }) })
    return () => { live = false }
  }, [sid, month, attempt])

  const base = '/students/' + sid
  if (student === 'gone') return under ? null : <Navigate to="/students" replace />
  if (student && student.status !== 'active') return under ? null : <Navigate to={base} replace />

  // Never one month's numbers under another's name.
  const now = answer?.month === month ? answer : null
  const step = n => setMonth(isoOf(new Date(+month.slice(0, 4), +month.slice(5) - 1 + n, 1)).slice(0, 7))
  const retry = () => { setAnswer(null); setAttempt(attempt + 1) }

  return <div className="narrow">
    <div className="row" style={{ margin: '8px 0 16px', gap: 8 }}>
      <button type="button" className="iconbtn" data-back={base} onClick={() => nav(base)} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h2 style={{ margin: 0, overflowWrap: 'anywhere' }}>{student?.name}</h2>
        <div className="small dim">{t('Food diary')}</div>
      </div>
    </div>
    {now?.data?.shared === false ? <div className="card muted">{t('The student does not share the diet.')}</div> : <>
      <div className="row between" style={{ marginBottom: 10 }}>
        <button type="button" className="iconbtn" disabled={!from || month <= from.slice(0, 7)} onClick={() => step(-1)} aria-label={t('Previous month')}><Icon name="chevronLeft" /></button>
        <strong>{t(MONTHS_LONG[+month.slice(5) - 1])} {month.slice(0, 4)}</strong>
        <button type="button" className="iconbtn" disabled={month >= today.slice(0, 7)} onClick={() => step(1)} aria-label={t('Next month')}><Icon name="chevronRight" /></button>
      </div>
      {!now ? <div className="dim small" role="status">{t('Loading…')}</div>
        : now.failed ? <div className="card" role="alert">
          <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
          <Button size="sm" icon="reset" onClick={retry}>{t('Try again')}</Button>
        </div>
          : <Month key={month} data={now.data} month={month} today={today} />}
    </>}
  </div>
}

// Keyed by student, so nothing of one is ever drawn for the next, a late answer included.
export default function StudentDiary() {
  const { sid } = useParams()
  return <Diary key={sid} sid={sid} />
}
