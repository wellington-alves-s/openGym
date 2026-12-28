// A day, week or month report as reportOf (lib/diet-report.js) gives it. It only shows: the period,
// the numbers and how far the reading got all come by props. `report` is read when `status` is
// 'ready' and never before.
import { Fragment, useState } from 'react'
import { stepPeriod } from '../lib/diet-report.js'
import { MONTHS_LONG, fmtDate, fmtDateRange } from '../lib/format.js'
import { t, tn } from '../lib/i18n.js'
import DayBars from './DayBars.jsx'
import { whole } from './DiaryMealSheet.jsx'
import { litres } from './GoalPanel.jsx'
import Icon from './Icon.jsx'
import { Button, Segmented } from './ui.jsx'

const VALUES = [['kcal', () => t('Calories'), 'kcal'], ['p', () => t('Protein'), 'g'], ['c', () => t('Carbohydrate'), 'g'], ['f', () => t('Fat'), 'g']]
const ARROWS = {
  day: [() => t('Previous day'), () => t('Next day')],
  week: [() => t('Previous week'), () => t('Next week')],
  month: [() => t('Previous month'), () => t('Next month')],
}

// A goal of 0 is one too, with no percentage of it.
function against(eaten, goal, unit) {
  if (goal === undefined) return `${whole(eaten)} ${unit}`
  const of = unit === 'kcal' ? t('{0} of {1} kcal', whole(eaten), whole(goal)) : `${t('{0} of {1}', whole(eaten), whole(goal))} ${unit}`
  return goal > 0 ? `${of} · ${Math.round(100 * eaten / goal)}%` : of
}

const Line = ({ label, value }) => <div className="row between small" style={{ gap: 8, marginTop: 6 }}>
  <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{label}</span>
  <span className="dim" style={{ flex: 'none' }}>{value}</span>
</div>

const Uses = ({ value }) => <div className="small dim" style={{ textAlign: 'end' }}>{t('Student uses: {0}', value)}</div>

function Numbers({ kind, report, today }) {
  const [by, setBy] = useState('kcal')
  // `uses` is the student's own goal on the fields they adjusted, only on the trainer's report
  const { days, eaten, goal, uses = {}, bars, planned, done, meals, top, water, partial } = report
  const single = kind === 'day'
  const eatenMeals = meals.filter(m => m.kcal > 0)
  const unit = by === 'kcal' ? 'kcal' : 'g'
  // a week or a month leaves today out of its numbers, not out of its bars
  const todayOut = !single && bars.some(b => b.date === today) && t('today not included')

  return <>
    <div className="card">
      {!days ? <div className="muted">{[t('Nothing recorded in this period'), todayOut].filter(Boolean).join(' · ')}</div> : <>
        {!single && <strong>{[tn('Average of {0} recorded day', 'Average of {0} recorded days', days), todayOut].filter(Boolean).join(' · ')}</strong>}
        {VALUES.map(([key, label, u]) => <Fragment key={key}>
          <Line label={label()} value={against(eaten[key], goal[key], u)} />
          {uses[key] !== undefined && <Uses value={`${whole(uses[key])} ${u}`} />}
        </Fragment>)}
        {planned > 0 && <Line label={t('Plan meals: {0} of {1} ({2}%)', done, planned, Math.round(100 * done / planned))} />}
      </>}
      {(water || goal.water !== undefined || uses.water !== undefined) && <Line label={single ? t('Water') : t('Water per day')}
        value={water ? `${goal.water === undefined ? litres(water.avg) : t('{0} of {1}', litres(water.avg), litres(goal.water))} L`
          : goal.water !== undefined && t('Goal: {0}', `${litres(goal.water)} L`)} />}
      {uses.water !== undefined && <Uses value={`${litres(uses.water)} L`} />}
      {partial && <div className="small dim" style={{ marginTop: 8 }}>{t('Does not include items without values.')}</div>}
    </div>
    {!single && bars.some(b => b.kcal > 0 || b.goal !== undefined) && <div className="card">
      <strong>{t('Calories per day')}</strong>
      <DayBars bars={bars} label={t('Calories per day')} />
    </div>}
    {eatenMeals.length > 0 && <div className="card">
      <strong>{t('Calories per meal')}</strong>
      {/* the kcal of a week or a month are its totals, so there only the share is said */}
      {eatenMeals.map(m => <Line key={m.name} label={m.name}
        value={`${single ? `${whole(m.kcal)} kcal · ` : ''}${Math.round(100 * m.share)}%`} />)}
    </div>}
    {VALUES.some(([key]) => top[key].length) && <div className="card">
      <strong>{t('What weighs most')}</strong>
      <div className="chips" style={{ marginTop: 8, flexWrap: 'wrap' }}>
        {VALUES.map(([key, label]) => <button type="button" key={key} className={'chip nocap' + (by === key ? ' on' : '')} aria-pressed={by === key}
          onClick={() => setBy(key)}>{label()}</button>)}
      </div>
      {top[by].map(x => <Line key={x.name} label={x.name} value={`${whole(x.value)} ${unit}`} />)}
    </div>}
  </>
}

export default function Reports({ kind, anchor, onChange, period, report, today, min, status, onRetry }) {
  const { from, to } = period
  const year = from.slice(0, 4) !== today.slice(0, 4)
  const title = kind === 'month' ? `${t(MONTHS_LONG[+from.slice(5, 7) - 1])} ${from.slice(0, 4)}`
    : kind === 'week' ? fmtDateRange(from, to)
    : (from === today ? t('Today') + ' · ' : '') + fmtDate(from, true, year)
  // never past today nor before the diary, so the other kinds open on a date inside it too: today itself
  // in its month, whose step is to the 1st
  const step = n => {
    const next = stepPeriod(kind, anchor, n)
    const back = kind === 'month' && next.slice(0, 7) === today.slice(0, 7)
    onChange(kind, back || next > today ? today : next < min ? min : next)
  }
  const [previous, following] = ARROWS[kind]

  return <>
    <div className="row between" style={{ marginBottom: 10 }}>
      <button className="iconbtn" disabled={from <= min} onClick={() => step(-1)} aria-label={previous()}><Icon name="chevronLeft" /></button>
      <strong style={{ textAlign: 'center' }}>{title}</strong>
      <button className="iconbtn" disabled={to >= today} onClick={() => step(1)} aria-label={following()}><Icon name="chevronRight" /></button>
    </div>
    <Segmented className="seg-range" value={kind} onChange={k => onChange(k, anchor)}
      options={[{ value: 'day', label: t('Day') }, { value: 'week', label: t('Week') }, { value: 'month', label: t('Month') }]} />
    {status === 'ready' ? <Numbers kind={kind} report={report} today={today} />
      : <div className="card muted" role="status">
        {status === 'loading' ? t('Loading…') : <>
          {t('This month needs a connection.')}
          <div style={{ marginTop: 8 }}><Button size="sm" icon="reset" onClick={onRetry}>{t('Try again')}</Button></div>
        </>}
      </div>}
  </>
}
