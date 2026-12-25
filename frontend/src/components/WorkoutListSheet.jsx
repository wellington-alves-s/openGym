import { useEffect } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exOr } from '../lib/exercises.js'
import { supersetUnits, setsRepsOf, modeOf, setSpanAt } from '../lib/history.js'
import { progressOf } from '../lib/workout-figures.js'
import { isWarmupRow } from '../lib/workout-model.js'
import { isPyramid } from '../lib/pyramid.js'
import { entryProgress } from '../lib/exercise-chips.js'
import { t, tn, exerciseNameFor, exerciseNameClass } from '../lib/i18n.js'
import { Thumb } from './Media.jsx'
import Icon from './Icon.jsx'
import { STATE_WORD } from './WorkoutChips.jsx'

/** An exercise of the session in a line: its sets and reps, seconds or minutes. */
export function entrySummary(entry) {
  const cfg = { ...(entry.target || {}), id: entry.id }
  const mode = modeOf(cfg)
  // Counted as the routine list counts them: no warm-ups, a timed Left/Right pair as one set.
  const sets = entry.sets.filter((s, i) => !isWarmupRow(s) && setSpanAt(entry.sets, i)[0] === i).length
  // A saved or imported workout in the editor may have no target, so no reps to name.
  return !sets || (mode === 'reps' && cfg.reps == null && !isPyramid(cfg))
    ? tn('{0} set', '{0} sets', sets)
    : setsRepsOf({ ...cfg, mode, sets })
}

function List({ close, onGo, onAdd }) {
  const A = useStore(s => s.S.active)
  // The watch can finish or discard the session behind the sheet.
  useEffect(() => { if (!A) close() }, [!A])
  if (!A) return null
  const row = idx => {
    const entry = A.entries[idx]
    const ex = exOr(entry.id)
    const { done, total } = progressOf([entry])
    const state = entryProgress(entry)   // the chips' rule: the two must not disagree
    return <button type="button" key={idx} className="item" data-list-row onClick={() => { close(); onGo(idx) }}>
      {/* The state only: ticking the whole exercise from here would log sets nobody did. */}
      <span className={'wmark ' + state} role="img" aria-label={STATE_WORD[state]()} />
      <Thumb ex={ex} />
      <span className="grow">
        <span className={'tt ' + exerciseNameClass(ex)}>{exerciseNameFor(ex)}</span>
        <span className="ss">{entrySummary(entry)}</span>
        {idx === A.cur && <span className="tag acc nocap">{t('In progress')}</span>}
      </span>
      <span className="muted small" data-count dir="ltr">{done}/{total}</span>
    </button>
  }
  return <div className="wlist">
    <div className="row between">
      <h3>{t('Exercise list')}</h3>
      <button className="iconbtn" aria-label={t('Add exercise')} title={t('Add exercise')} onClick={() => { close(); onAdd() }}><Icon name="plus" /></button>
    </div>
    <div className="list">{supersetUnits(A.entries).map(unit => unit.length < 2 ? row(unit[0])
      : <div key={'ss' + unit[0]} className="wd-ss">
        <div className="ss-label"><Icon name="link" />{t('Superset')}</div>
        <div className="list">{unit.map(row)}</div>
      </div>)}</div>
  </div>
}

export function workoutListSheet({ onGo, onAdd }) {
  return useUI.getState().openSheet(close => <List close={close} onGo={onGo} onAdd={onAdd} />)
}
