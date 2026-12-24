import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { periodTotals, workoutsInPeriod, regionShare, kindShare, deltaPct } from '../lib/activity.js'
import { fmtDur, fmtVol, fmtNum, todayISO, isoOf } from '../lib/format.js'
import { MUSCLE_NAME } from '../lib/muscles.js'
import { t } from '../lib/i18n.js'
import { Segmented } from './ui.jsx'
import LineChart from './LineChart.jsx'
import BodyMap from './BodyMap.jsx'
import { SeasonDeco } from './Seasonal.jsx'

const PERIODS = [7, 14, 28, 90].map(value => ({ value, label: value + 'd' }))
const TOTALS = ['time', 'sets', 'reps', 'volume']

// One point per day at local noon. The chart reads time in minutes.
function pointsOf({ daily, from }, key) {
  return daily[key].map((y, i) => {
    const d = new Date(from + 'T12:00:00')
    d.setDate(d.getDate() + i)
    return { t: +d, y: key === 'time' ? y / 60000 : y, d: isoOf(d) }
  })
}

function ShareRow({ name, nameClass = '', pct }) {
  return <>
    <span className={'nm ' + nameClass}>{name}</span>
    <span className="bar"><i style={{ width: pct + '%' }} /></span>
    <span className="v">{Math.round(pct)}%</span>
  </>
}

// The period totals, the regions and the exercise types on top of Activities. The period is only
// kept while the screen is open.
export default function ActivityOverview({ S, today = todayISO() }) {
  const nav = useNavigate()
  const [days, setDays] = useState(28)
  // Memoised together: LineChart drops its hover whenever `points` changes identity.
  const { empty, totals, points, regions, kinds } = useMemo(() => {
    const totals = periodTotals(S, days, today)
    return {
      empty: !workoutsInPeriod(S.workouts, days, today).length,
      totals,
      points: Object.fromEntries(TOTALS.map(k => [k, pointsOf(totals, k)])),
      regions: regionShare(S.workouts, days, today),
      kinds: kindShare(S.workouts, days, today),
    }
  }, [S, days, today])
  const shown = {
    time: [t('Time'), fmtDur(totals.time), 'min'],
    sets: [t('Sets'), fmtNum(totals.sets), ''],
    reps: [t('Reps'), fmtNum(totals.reps), ''],
    volume: [t('Volume'), fmtVol(Math.round(totals.volume), S.unit), S.unit],
  }

  return <>
    <div className="card">
      <SeasonDeco spot="stats-heatmap" />
      <Segmented className="seg-range" value={days} onChange={setDays} options={PERIODS} />
      {empty ? <div className="muted small">{t('No workouts in this period.')}</div> : <div className="act-totals">
        {TOTALS.map(key => {
          const [label, value, unit] = shown[key]
          const delta = deltaPct(totals[key], totals.prev[key])
          return <div key={key} data-total={key}>
            <div className="small muted">{label}</div>
            <div className="row" style={{ alignItems: 'baseline' }}>
              <span className="stat-v">{value}</span>
              {delta != null && <span className="small dim" data-delta>{(delta > 0 ? '+' : '') + delta}%</span>}
            </div>
            <div className="chart"><LineChart points={points[key]} h={48} axes={false} unit={unit} /></div>
          </div>
        })}
      </div>}
    </div>
    {regions.length > 0 && <div className="card">
      <h2>{t('Most trained regions')}</h2>
      {/* The map beside the list on a computer, above it on a phone. */}
      <div className="cols">
        <BodyMap load={Object.fromEntries(regions.map(r => [r.muscle, r.pct]))} body={S.body} />
        <div>{regions.map(({ muscle, pct }) => <button type="button" key={muscle} className="mrow" data-region={muscle}
          onClick={() => nav('/muscles?m=' + encodeURIComponent(muscle), { state: { from: '/stats' } })}>
          <ShareRow name={t(MUSCLE_NAME[muscle])} pct={pct} />
        </button>)}</div>
      </div>
    </div>}
    {kinds.length > 0 && <div className="card">
      <h2>{t('Exercise types')}</h2>
      {/* Two columns on a computer, so a name stays near its bar. */}
      <div className="cols">
        {kinds.map(({ kind, pct }) => <div key={kind} className="mrow" data-kind={kind}>
          {/* The catalogue's type keys are lower case. */}
          <ShareRow name={t(kind === 'other' ? 'Other' : kind)} nameClass="capitalize" pct={pct} />
        </div>)}
      </div>
    </div>}
  </>
}
