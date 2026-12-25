import { useId, useMemo, useState } from 'react'
import { exOr, isAssisted, isCardio } from '../lib/exercises.js'
import { exerciseCharts, exerciseRecords } from '../lib/exercise-progress.js'
import { estimate1RM, best1RM, REP_CAP, formulaOf, FORMULA_NAMES } from '../lib/onerm.js'
import { rangeOptions, rangeStart } from '../lib/ranges.js'
import { scaleName } from '../lib/effort.js'
import { speedLabel, speedUnitOf } from '../lib/speed.js'
import { fmtDateRange, fmtNum, fmtVol } from '../lib/format.js'
import { t, useLang } from '../lib/i18n.js'
import { useViewS } from '../lib/student-view.js'
import Icon from './Icon.jsx'
import LineChart from './LineChart.jsx'
import Stepper from './Stepper.jsx'
import { Segmented } from './ui.jsx'

// A day of the whole history: with its year once that is not the current one.
const dayText = d => fmtDateRange(d, d, true)

// Estimated 1RM for one exercise (issue #18): what the log already implies, plus a calculator
// for a set you have not done — so the number is reachable before there is any history.
function OneRM({ ex, view }) {
  const st = useViewS(view)
  const best = best1RM(st, ex.id)
  const [w, setW] = useState(best ? best.w : (st.exWeights[ex.id] || {}).w || 20)
  const [r, setR] = useState(best ? best.r : 5)
  const est = estimate1RM(w, r, formulaOf(st))
  return <>
    <h4 className="sec">{t('Estimated 1RM')}</h4>
    {best && <div className="small" style={{ marginBottom: 8 }}>
      {view ? t('Best:') : t('From your log:')} <b className="accent">{fmtNum(best.est)} {st.unit}</b>
      <span className="dim"> · {t('{0} × {1} on {2}', fmtNum(best.w) + ' ' + st.unit, best.r, dayText(best.d))}</span>
    </div>}
    <div className="row cfgrow" style={{ marginBottom: 10 }}>
      <Stepper label={t('Weight ({0})', st.unit)} value={w} step={2.5} onChange={setW} />
      <Stepper label={t('Reps')} value={r} step={1} decimal={false} onChange={setR} />
    </div>
    <div className="row between" style={{ marginBottom: 4 }}>
      <span className="muted small">{t('Estimate')}</span>
      <b className="accent" style={{ fontSize: 20 }}>{est === null ? '–' : fmtNum(est) + ' ' + st.unit}</b>
    </div>
    <div className="small dim">{est === null
      ? t('Enter a weight and 1–{0} reps. Beyond that it’s basically guesswork.', REP_CAP)
      : formulaOf(st) === 'weighted'
        ? t('A blend of seven formulas: calculated from one set, not a tested max.')
        : t('{0} formula: calculated from one set, not a tested max.', FORMULA_NAMES[formulaOf(st)])}</div>
  </>
}

const chipLabel = (key, loadLabel) => ({
  volume: t('Total volume'), e1rm: t('Est. 1RM'), top: loadLabel ? t('Load') : t('Best set'), reps: t('Reps'),
  sets: t('Per set'), max: t('Max reps'), min: t('Minutes'), effort: t('Effort'), bodyweight: t('Bodyweight'),
})[key]

// A record's title and the sentence its Details button shows.
const recordText = (kind, assisted) => ({
  volume: [t('Best volume'), t('The most weight times reps you lifted in one workout.')],
  e1rm: [t('Best est. 1RM'), t('The highest one-rep max estimated from any of your sets.')],
  load: assisted
    ? [t('Least assistance'), t('The least help from the machine you completed a work set with.')]
    : [t('Heaviest load'), t('The heaviest weight you completed a work set with.')],
  reps: [t('Most reps in a set'), t('The most reps you did in a single work set.')],
  hold: [t('Longest hold'), t('Your longest completed hold.')],
  minutes: [t('Most minutes'), t('The longest you kept at it in one workout.')],
  speed: [t('Top speed'), t('The fastest speed you logged.')],
})[kind]

// The best set of a session is one of the records; which one follows what the exercise is measured by.
const TOP_RECORD = { weight: 'load', reps: 'reps', sec: 'hold', min: 'speed' }

function PersonalRecords({ records, assisted, valueText }) {
  const [open, setOpen] = useState(null)
  const id = useId()
  return <>
    <h4 className="sec">{t('Personal records')}</h4>
    {records.map(({ kind, value, d }) => {
      const [title, sentence] = recordText(kind, assisted)
      return <div key={kind} data-record={kind}>
        <div className="row between" style={{ gap: 10, minHeight: 44 }}>
          <span className="lrow-m"><span className="nm" id={id + kind}>{title}</span><span className="small dim">{dayText(d)}</span></span>
          <b className="accent">{valueText(kind, value)}</b>
          <button className="helpbtn" aria-label={t('Details')} aria-describedby={id + kind} aria-expanded={open === kind} onClick={() => setOpen(open === kind ? null : kind)}><Icon name="info" /></button>
        </div>
        {open === kind && <div className="small dim" style={{ marginBottom: 8 }}>{sentence}</div>}
      </div>
    })}
  </>
}

/** The Statistics tab of the exercise sheet: one chart at a time, the all-time records, the calculator.
 *  `view` (lib/student-view.js): a student's numbers. */
export default function ExerciseStats({ exId, view }) {
  const S = useViewS(view)
  const lang = useLang()
  const ex = exOr(exId)
  const [picked, setPicked] = useState(null)
  // What the body weight chart measures the lift by: 'e1rm' (default) or the heaviest set.
  const [relBasis, setRelBasis] = useState('e1rm')
  // Only the chart follows the period: the records and "Best:" stay all-time.
  const [range, setRange] = useState(0)
  const from = useMemo(() => rangeStart(range), [range])
  // Keyed on the fields these read, never on S: the sheet re-renders on every set ticked in a
  // workout, and LineChart drops its hover whenever `points` changes identity.
  const { charts, records } = useMemo(
    () => ({ charts: exerciseCharts(S, exId, { relBasis }), records: exerciseRecords(S, exId) }),
    [S.workouts, S.bodyweight, S.dbLoad, S.volumeWarmups, S.unit, S.oneRmFormula, S.speedUnit, S.effort, S.showRir, lang, exId, relBasis],
  )
  const { keys, metric, sets, bodyweight: rel } = charts
  const on = keys.includes(picked) ? picked : charts.initial
  const { points, series } = useMemo(() => {
    const cut = pts => pts.filter(p => p.t >= from)
    if (on === 'sets') {
      // A set number with nothing left in the period drops out of the legend too.
      return { points: cut(sets.anchors), series: sets.series.map(s => ({ ...s, points: cut(s.points) })).filter(s => s.points.length) }
    }
    return { points: cut((on === 'bodyweight' ? rel.points : charts[on]) || []) }
  }, [charts, on, from])

  const calculator = !isCardio(ex) && charts.mode !== 'cardio' && !isAssisted(ex) && <OneRM ex={ex} view={view} />
  if (!keys.length) return <>
    <div className="empty small">{charts.total ? t('No data yet') : t('No sessions logged yet')}</div>
    {calculator}
  </>

  const reps = t('reps')
  const speed = speedLabel(speedUnitOf(S))
  const topUnit = { weight: S.unit, reps, sec: 's', min: speed }[metric]
  const hd = scaleName(charts.scale)
  const recordUnit = { e1rm: S.unit, load: S.unit, reps, hold: 's', minutes: t('min'), speed }
  const valueText = (kind, v) => (kind === 'volume' ? fmtVol(v, S.unit) : fmtNum(v) + ' ' + recordUnit[kind])
  const recordOf = kind => records.find(r => r.kind === kind)?.value

  // A line needs two workouts. A period that holds fewer says so, instead of a lone dot or an empty box.
  const tooShort = range !== 0 && points.length < 2
  const chart = {
    sets: { series, unit: sets?.metric === 'reps' ? reps : S.unit },
    bodyweight: { unit: '% BW' },
    effort: { unit: hd, color: 'var(--yellow)', invert: charts.scale === 'rir' },
  }[on] || { unit: { top: topUnit, reps, max: reps, min: t('min') }[on] || S.unit, color: 'var(--blue)' }

  const caption = {
    volume: () => t('Weight times reps lifted, per workout'),
    e1rm: () => t('Estimated 1RM per workout'),
    top: () => ({ weight: t('Best set weight per workout'), reps: t('Most reps in a set per workout'), sec: t('Longest hold per workout'), min: t('Top speed per workout') })[metric],
    reps: () => t('Total reps of your work sets, per workout'),
    sets: () => (sets.metric === 'reps' ? t('Reps in each working set, one line per set number') : t('Estimated 1RM of each working set, one line per set number')),
    max: () => t('Most reps in a Max set per workout'),
    min: () => t('Minutes per workout'),
    effort: () => t('Average effort per workout'),
    bodyweight: () => (rel.used === 'top' ? t('Heaviest set as a share of body weight, per workout') : t('Estimated 1RM as a share of body weight, per workout')),
  }[on]?.()
  const highest = pts => fmtNum(Math.max(...pts.map(p => p.y)))
  const best = {
    e1rm: () => valueText('e1rm', recordOf('e1rm')),
    top: () => valueText(TOP_RECORD[metric], recordOf(TOP_RECORD[metric])),
    max: () => highest(charts.max) + ' ' + reps,
    bodyweight: () => highest(rel.points) + ' % BW',
  }[on]?.()
  const bestEst = on === 'e1rm' && charts.e1rm.find(p => p.y === recordOf('e1rm'))

  return <>
    <h4 className="sec">{t('Progress')}</h4>
    <Segmented className="seg-range" value={range} onChange={setRange} options={rangeOptions()} />
    {on === 'bodyweight' && rel.canE1 && rel.canTop && <Segmented className="seg-range" value={rel.used} onChange={setRelBasis}
      options={[{ value: 'e1rm', label: t('Est. 1RM') }, { value: 'top', label: t('Top set') }]} />}
    <div className="chart">
      {tooShort
        ? <div className="empty small">{t('Fewer than two workouts in this period. Pick a longer one.')}</div>
        : <LineChart points={points} h={150} {...chart} />}
    </div>
    {series && !tooShort && <div className="row small" style={{ gap: 12, flexWrap: 'wrap', marginTop: 6 }}>
      {series.map(({ n, color }) => <span key={n} className="row" style={{ gap: 5, alignItems: 'center' }}>
        <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: color }} />{t('Set {0}', n)}
      </span>)}
    </div>}
    <div className="chips" style={{ marginTop: 8 }}>
      {keys.map(k => <button key={k} className={'chip nocap' + (k === on ? ' on' : '')} aria-pressed={k === on} onClick={() => setPicked(k)}>{chipLabel(k, charts.loadLabel)}</button>)}
    </div>
    {caption && <div className="small dim" style={{ marginTop: 8 }}>
      {caption}{best && <> · {t('Best:')}{' '}<b className="accent">{best}</b></>}
    </div>}
    {on === 'bodyweight' && !tooShort && points.length > 0 && <div className="small dim" style={{ marginTop: 4 }}>
      {t('Body weight over this period: {0} → {1}. Bodyweight and assisted exercises count your body weight as part of the load.', fmtNum(points[0].bw) + ' ' + S.unit, fmtNum(points.at(-1).bw) + ' ' + S.unit)}
    </div>}
    {on === 'sets' && (sets.drop || sets.hidden > 0) && <div className="small dim" style={{ marginTop: 4 }}>
      {sets.drop && t('Where you most often drop off: set {0} ({1} of {2} workouts)', sets.drop.n, sets.drop.count, sets.drop.of)}
      {sets.drop && sets.hidden > 0 ? ' · ' : ''}
      {sets.hidden > 0 && t('Only the first {0} sets are drawn.', sets.ns.length)}
    </div>}
    {bestEst && <div className="small dim" style={{ marginTop: 4 }}>
      {t('Best estimate from {0} on {1}. An estimate, not a tested max.', fmtNum(bestEst.w) + ' ' + S.unit + ' × ' + bestEst.r, dayText(bestEst.d))}
    </div>}
    {on === 'top' && keys.includes('effort') && <div className="small dim" style={{ marginTop: 4 }}>
      {t('A fuller dot means less left in the tank. The same weight at a lower {0} is progress the line alone doesn’t show.', hd)}
    </div>}
    {records.length > 0 && <PersonalRecords records={records} assisted={isAssisted(ex)} valueText={valueText} />}
    {calculator}
  </>
}
