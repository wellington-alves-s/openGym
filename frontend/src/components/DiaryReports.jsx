// The student's reports, from what the diary and the plan cache hold (as DiaryDay reads them). No
// number shows before the server answered for every month of the period up to today's: a month
// only partly here would pass for the whole.
import { useEffect, useReducer, useState, useSyncExternalStore } from 'react'
import { diarySession, useDiary } from '../lib/diary-session.js'
import { readDietCache, subscribeDiet } from '../lib/diet-cache.js'
import { periodOf, reportOf } from '../lib/diet-report.js'
import { todayISO, weekStartOf } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { useStore } from '../store/useStore.js'
import { goalsOf, mealNames } from './DiaryDay.jsx'
import { diaryRange } from './DiaryMealSheet.jsx'
import Reports from './Reports.jsx'

export default function DiaryReports({ uid }) {
  const session = diarySession(uid)
  const state = useDiary(uid)
  const planRec = useSyncExternalStore(subscribeDiet, () => readDietCache(uid))
  const weekStart = useStore(s => weekStartOf(s.S))
  const [{ kind, anchor }, setShown] = useState(() => ({ kind: 'week', anchor: todayISO() }))
  const [tries, retry] = useReducer(n => n + 1, 0)
  const [done, setDone] = useState(null)

  const today = todayISO()
  const period = periodOf(kind, anchor, weekStart)
  const need = period.months.filter(m => m <= today.slice(0, 7))
  const months = need.join()
  const asked = `${months}|${tries}`
  // Not on state.offline: with one month answering and another failing it would flip on every round.
  useEffect(() => {
    let live = true   // a period left behind may answer after the one on screen
    Promise.all(months.split(',').map(m => session.loadMonth(m).catch(() => false))).then(() => { if (live) setDone(asked) })
    return () => { live = false }
  }, [session, months, asked])
  const status = need.every(m => state.monthsRead.includes(m)) ? 'ready' : done === asked ? 'failed' : 'loading'

  const report = status === 'ready' ? reportOf({
    months: state.months, from: period.from, to: period.to, today, kind, planRec,
    goals: goalsOf(state), measure: 'own', mealNames: mealNames(),
  }) : null

  // the numbers count what this device shows, so what the server refused is in them
  const refused = Object.values(state.queue).some(c => c.refused && c.date >= period.from && c.date <= period.to)

  return <>
    {refused && <div className="card small" role="status" style={{ color: 'var(--red)' }}>{t('Food diary')}: {t('Not saved')}</div>}
    <Reports kind={kind} anchor={anchor} onChange={(k, a) => setShown({ kind: k, anchor: a })} period={period}
      report={report} today={today} min={diaryRange().min} status={status} onRetry={retry} />
  </>
}
