// A student's food diary as their trainer reads it: the reports of a day, week or month and the
// recorded days. Read only, kept in this screen's state and nowhere else, and it reads no training data.
import { useContext, useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { Item, Totals } from '../../components/DietView.jsx'
import Icon from '../../components/Icon.jsx'
import Reports from '../../components/Reports.jsx'
import { dayView, monthSummary } from '../../lib/diary.js'
import { goalLine } from '../../lib/diet-print.js'
import { periodOf, reportOf } from '../../lib/diet-report.js'
import { mealTotals } from '../../lib/diet.js'
import { UnderPageContext } from '../../lib/draft-session.js'
import { fmtDate, todayISO, weekStartOf } from '../../lib/format.js'
import { prescribedGoal } from '../../lib/goals.js'
import { dateLocale, t } from '../../lib/i18n.js'
import { getStudentDiary, listStudents } from '../../lib/trainer-api.js'
import { tappable } from '../../lib/use-sheet-keyboard.js'
import { useStore } from '../../store/useStore.js'

const wrap = { minWidth: 0, overflowWrap: 'anywhere' }
const whole = n => Math.round(n).toLocaleString(dateLocale())
const kcalOf = (totals, target) => (target?.kcal !== undefined ? t('{0} of {1} kcal', whole(totals.kcal), whole(target.kcal)) : `${whole(totals.kcal)} kcal`)
const Partial = ({ when }) => when ? <div className="small dim">{t('Does not include items without values.')}</div> : null

function Meal({ row, hasMenu }) {
  const { name, time, planned, entry, extra } = row
  const eaten = entry && !entry.skipped ? mealTotals(entry) : null
  const target = planned ? prescribedGoal({ meals: [planned] }) : null   // no kcal when no item states it
  return <div data-slot={row.slot} style={{ borderTop: 'var(--hair) solid var(--sep)', paddingTop: 10, marginTop: 10 }}>
    <div className="row between" style={{ alignItems: 'flex-start' }}>
      <span style={wrap}><strong>{name}</strong>{time && <span className="dim"> · {time}</span>}</span>
      <span className="small dim" style={{ flex: 'none' }}>
        {eaten ? kcalOf(eaten, target) : <>{entry ? t('Skipped') : t('Not recorded')}{target?.kcal !== undefined && ' · ' + t('Plan: {0} kcal', whole(target.kcal))}</>}
      </span>
    </div>
    {eaten && <>
      {entry.items.map((item, i) => <Item key={i} item={item} />)}
      {planned && <div style={{ marginTop: 8 }}><span className={'tag nocap' + (entry.asPlanned ? ' acc' : '')}>{entry.asPlanned ? t('as planned') : t('with changes')}</span></div>}
      <Partial when={eaten.partial || (planned && mealTotals(planned).partial)} />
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
      <span className="small dim" style={{ flex: 'none' }}>{kcalOf(view.eaten, view.prescribed)}</span>
    </div>
    {view.adjusted && <div className="small dim" style={wrap}>{t('Student uses: {0}', goalLine(view.adjusted))}</div>}
    {open && <>
      {view.menu && <div className="small dim" style={{ ...wrap, marginTop: 10 }}>{view.menu.name}</div>}
      <Totals view={view} bare />
      {view.rows.map(row => <Meal key={row.slot} row={row} hasMenu={!!view.menu} />)}
    </>}
  </div>
}

function Summary({ data, month, today }) {
  const sum = monthSummary(data, month, { today, from: data.from })
  return <div className="card">
    <strong>{t('Recorded {0} of {1} days', sum.recorded, sum.of)}</strong>
    {sum.planned > 0 && <div className="small dim" style={{ marginTop: 4 }}>
      {[t('As planned: {0}', sum.asPlanned), t('With changes: {0}', sum.changed), t('Skipped: {0}', sum.skipped), t('Not recorded: {0}', sum.blank)].join(' · ')}
    </div>}
    {sum.extra > 0 && <div className="small dim" style={{ marginTop: 4 }}>{t('Extra meals: {0}', sum.extra)}</div>}
  </div>
}

function Diary({ sid }) {
  const nav = useNavigate()
  const under = useContext(UnderPageContext)
  // null while loading or when the list cannot be read, 'gone' when the student is not on it.
  const [student, setStudent] = useState(null)
  useEffect(() => { listStudents().then(list => setStudent(list.find(s => s.id === sid) || 'gone'), () => {}) }, [sid])
  const weekStart = useStore(s => weekStartOf(s.S))   // the trainer's own
  const today = todayISO()
  const [{ kind, anchor }, setShown] = useState(() => ({ kind: 'month', anchor: today }))
  // { [month]: { data } | { failed } }, no key while it is being read. A late answer lands under its own month.
  const [months, setMonths] = useState({})
  // Every read is audited, so a month is asked for once: only Try again takes it out.
  const asked = useRef(new Set())

  const loaded = Object.values(months).flatMap(m => m.data ?? [])
  const notShared = loaded.some(d => d.shared === false)
  const untracked = loaded.some(d => d.tracking === false)
  const from = loaded.find(d => d.from)?.from
  const period = periodOf(kind, anchor, weekStart)
  const need = period.months.filter(m => m <= today.slice(0, 7) && (!from || m >= from.slice(0, 7)))
  // The link day comes with the first answer: until then an earlier month could be from before it.
  const wanted = notShared ? [] : loaded.length ? need : [today.slice(0, 7)]
  const wantedKey = wanted.join()
  useEffect(() => {
    for (const month of wantedKey ? wantedKey.split(',') : []) {
      if (asked.current.has(month)) continue
      asked.current.add(month)
      const keep = answer => setMonths(old => ({ ...old, [month]: answer }))
      getStudentDiary(sid, month).then(data => keep({ data }), () => keep({ failed: true }))
    }
  }, [sid, wantedKey, months])

  const base = '/students/' + sid
  if (student === 'gone') return under ? null : <Navigate to="/students" replace />
  if (student && student.status !== 'active') return under ? null : <Navigate to={base} replace />

  const failed = wanted.filter(m => months[m]?.failed)
  // Never a part of a period under the name of the whole.
  const ready = !notShared && loaded.length > 0 && need.every(m => months[m]?.data)
  const retry = () => {
    failed.forEach(m => asked.current.delete(m))
    setMonths(old => Object.fromEntries(Object.entries(old).filter(([m]) => !failed.includes(m))))
  }
  const read = ready ? Object.fromEntries(need.map(m => [m, months[m].data])) : {}
  // no bar for a day before the link: it was never the trainer's to see, so not "not recorded"
  const report = ready ? reportOf({ months: read, from: from > period.from ? from : period.from, to: period.to, today, kind, measure: 'prescribed', mealNames: [] }) : null
  // the prescribed water is the trainer's own, but alone it would read as nothing logged
  if (untracked && report) {
    report.water = null
    delete report.goal.water
    delete report.uses?.water
  }
  const days = Object.entries(read)
    .flatMap(([month, data]) => Object.keys(data.days).filter(date => date.startsWith(month) && date >= period.from && date <= period.to))
    .sort().reverse()
    .map(date => ({ date, view: dayView({ date, today, month: read[date.slice(0, 7)], planRec: null, lastMenu: null, mealNames: [] }) }))
    .filter(d => d.view.rows.some(r => r.entry))

  return <div className="narrow">
    <div className="row" style={{ margin: '8px 0 16px', gap: 8 }}>
      <button type="button" className="iconbtn" data-back={base} onClick={() => nav(base)} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h2 style={{ margin: 0, overflowWrap: 'anywhere' }}>{student?.name}</h2>
        <div className="small dim">{t('Food diary')}</div>
      </div>
    </div>
    {notShared ? <div className="card muted">{t('The student does not share the diet.')}</div> : <>
      {untracked && <div className="card small muted">{t('The student does not share water or goal changes.')}</div>}
      <Reports kind={kind} anchor={anchor} onChange={(k, a) => setShown({ kind: k, anchor: a })} period={period}
        report={report} today={today} min={from ?? today} status={ready ? 'ready' : failed.length ? 'failed' : 'loading'} onRetry={retry} />
      {kind === 'month' && read[need[0]] && <Summary data={read[need[0]]} month={need[0]} today={today} />}
      {days.map(d => <Day key={d.date} date={d.date} view={d.view} today={today} />)}
    </>}
  </div>
}

// Keyed by student, so nothing of one is ever drawn for the next, a late answer included.
export default function StudentDiary() {
  const { sid } = useParams()
  return <Diary key={sid} sid={sid} />
}
