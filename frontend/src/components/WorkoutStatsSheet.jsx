import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { fmtNum, fmtVol } from '../lib/format.js'
import { numbersOf } from '../lib/activity.js'
import { profileBodyweightKg } from '../lib/recovery.js'
import { liveRecord, progressOf, weightKgFor, caloriesOf, trainedFatigue, historyWithout } from '../lib/workout-figures.js'
import Elapsed from './Elapsed.jsx'
import { FatigueBars } from './WorkoutFigures.jsx'

// Time and calories: the only part of the sheet that re-renders each second.
function Clock({ record, start, kg }) {
  const [, setTick] = useState(0)
  useEffect(() => {
    const iv = setInterval(() => { if (!document.hidden) setTick(n => n + 1) }, 1000)
    return () => clearInterval(iv)
  }, [])
  return <div className="tiles">
    <div className="tile" data-figure="time"><div className="l">{t('Workout time')}</div><div className="v"><Elapsed start={start} /></div></div>
    <div className="tile" data-figure="calories"><div className="l">{t('Calories (estimated)')}</div>
      {kg > 0
        ? <div className="v"><bdi dir="ltr">≈ {fmtNum(caloriesOf(record, { durationMs: Date.now() - start, kg }) ?? 0)} kcal</bdi></div>
        : <div className="small muted">{t('Log your body weight to see calories.')}</div>}
    </div>
  </div>
}

function Stats({ close }) {
  const S = useStore(s => s.S)
  const A = S.active
  // The watch can finish or discard the session behind the sheet.
  useEffect(() => { if (!A) close() }, [!A])
  // The store clones the state on every write, so `S` changes exactly when the sets may have.
  const data = useMemo(() => {
    if (!S.active) return null
    const now = Date.now()
    const record = liveRecord(S.active, now)
    return {
      record,
      progress: progressOf(S.active.entries),
      numbers: numbersOf(record, S),
      fatigue: trainedFatigue([...historyWithout(S.workouts, S.active), record], record, now, { bodyweightKg: profileBodyweightKg(S), unit: S.unit }),
    }
  }, [S])
  if (!data) return null
  const { record, progress, numbers, fatigue } = data
  const tiles = [
    ['exercises', t('Exercises'), t('{0} of {1}', progress.exDone, progress.exTotal)],
    ['sets', t('Sets'), fmtNum(numbers.sets)],
    ['reps', t('Reps'), fmtNum(numbers.reps)],
    ['volume', t('Volume'), fmtVol(numbers.volume, S.unit)],
  ]
  return <div className="wstats">
    <h3>{t('Statistics')}</h3>
    <div className="row between"><span className="muted">{t('Done')}</span><span className="stat-v" data-figure="pct">{progress.pct}%</span></div>
    <div className="wprog"><i style={{ width: progress.pct + '%' }} /></div>
    {/* A past workout and the editor have no running clock. */}
    {!A.backfill && !A.editingWorkoutId && <Clock record={record} start={A.start} kg={weightKgFor(A, S)} />}
    <div className="tiles">{tiles.map(([key, label, value]) => <div key={key} className="tile" data-figure={key}>
      <div className="l">{label}</div><div className="v">{value}</div>
    </div>)}</div>
    <h4 className="sec">{t('Muscle fatigue')}</h4>
    {fatigue.length ? <FatigueBars rows={fatigue} /> : <p className="muted small">{t('Tick a set to see the muscles you worked.')}</p>}
  </div>
}

export function workoutStatsSheet() {
  return useUI.getState().openSheet(close => <Stats close={close} />)
}
