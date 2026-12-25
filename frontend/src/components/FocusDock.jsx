import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useUI } from '../store/useUI.js'
import { focusPhase } from '../lib/focus-phase.js'
import { finishWorkout } from '../sheets.jsx'
import { t } from '../lib/i18n.js'
import { TimerBar } from './RestTimer.jsx'
import { Button } from './ui.jsx'
import Elapsed from './Elapsed.jsx'

// Start, Complete and Complete set take turns in one place, and so do Skip, Cancel and Start on the
// line above, some of it by a countdown running out. A tap this soon after a change was meant for
// the button before: it would end the hold it just began, log the next one, or start one unseen.
const SETTLE_MS = 700
const useSettled = key => {
  const shown = useRef({ key, at: 0 })
  if (shown.current.key !== key) shown.current = { key, at: Date.now() }
  return run => () => { if (Date.now() - shown.current.at >= SETTLE_MS) run() }
}

/**
 * The Focus layout's panel: the timer line, and under it the button that logs the set. In the body,
 * like the timer bar it stands in for: the card it belongs to moves with a swipe, and a fixed
 * element inside would ride along. `data-swipe-ignore` keeps SwipeCards off it; its events still
 * bubble there, which is what clears a click left to swallow.
 */
export default function FocusDock({ workAt, allDone, editing, isHold, canStart, entryIdx, setNo, setCount, done, locked, onPrev, prevLabel, onStart, onComplete }) {
  const phase = useUI(s => focusPhase({ work: s.work, timer: s.timer, allDone, editing, workAt }))
  // The running hold belongs to another set than the one on screen: the main button is not its Done.
  const elsewhere = useUI(s => !!s.work?.owner && (s.work.owner.idx !== entryIdx || s.work.owner.i !== setNo - 1))
  const { setFocusDock, finishWorkEarly } = useUI.getState()
  useLayoutEffect(() => {
    setFocusDock(true)
    document.body.classList.add('focus-docked')
    return () => { setFocusDock(false); document.body.classList.remove('focus-docked') }
  }, [])

  const canHold = isHold && !editing
  const action = phase === 'hold' ? (elsewhere ? 'complete' : 'hold')
    : allDone && !editing ? 'end'
    : phase === 'rest' && canHold && !locked ? 'start' : 'complete'
  const settled = useSettled(action)
  const settledLine = useSettled(phase)

  const start = { icon: 'play', 'aria-label': t('Start set'), disabled: done || locked, children: t('Start') }
  const log = { icon: 'check', 'aria-label': t('Complete set'), disabled: done, onClick: settled(onComplete) }
  const button = {
    hold: { icon: 'check', onClick: settled(finishWorkEarly), children: t('Complete') },
    end: { icon: 'flag', onClick: settled(finishWorkout), children: t('Finish workout') },
    start: { ...start, onClick: settled(onStart) },
    // A done set is unticked on its card, never from here.
    complete: { ...log, children: t('Complete set') },
  }[action]

  return createPortal(<div id="focus-dock" data-swipe-ignore>
    {phase === 'hold' || phase === 'rest' || phase === 'prep' ? <TimerBar hideDone={!elsewhere} /> : <div className="focus-dock-line">
      {phase === 'work' && <strong className="focus-dock-clock"><Elapsed start={workAt} /></strong>}
      <span>{phase === 'end' ? t('Workout done') : phase === 'work' ? t('Do the set') : t('Set {0} of {1}', setNo, setCount)}</span>
      {phase === 'idle' && canStart && <Button size="sm" variant="tinted" {...start} onClick={settledLine(onStart)} />}
    </div>}
    <div className="focus-dock-row">
      <Button className="focus-dock-prev" icon="chevronLeft" aria-label={prevLabel} disabled={!onPrev} onClick={onPrev} />
      <Button className="focus-dock-main" variant="primary" {...button} />
      {/* Start takes the main place, so logging the hold untimed keeps its one tap here. */}
      {action === 'start' && !done && <Button className="focus-dock-quick" variant="tinted" {...log} />}
    </div>
  </div>, document.body)
}
