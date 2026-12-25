// "Message to your trainer" on a saved workout: the finish summary and History detail.
import React, { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { isoOf } from '../lib/format.js'
import { workoutDay } from '../lib/history.js'
import { sameWorkout } from '../lib/workout-date.js'
import { stampWorkout } from '../lib/sync-merge.js'
import { useSheetKeyboard } from '../lib/use-sheet-keyboard.js'
import { MESSAGE_MAX, messageOf, withMessage } from '../lib/trainer-message.js'

// Only for a linked student, and only from the day of the link: the server sends the trainer no
// message of an earlier workout, nor any without a link day.
export function TrainerMessageField({ w }) {
  const since = useStore(s => s.user?.trainer?.since)
  if (!Number.isFinite(since) || !(workoutDay(w) >= isoOf(new Date(since)))) return null
  return <Field w={w} />
}

// Saves the way the session note does (useSavedNote in sheets.jsx).
function Field({ w }) {
  const ref = useRef(null)
  const onFocus = useSheetKeyboard(ref)
  const update = useStore(s => s.update)
  const [text, setText] = useState(messageOf(w))
  const latest = useRef(text)
  latest.current = text
  const saved = useRef(messageOf(w))
  const save = () => {
    const value = latest.current.trim()
    if (value === saved.current) return
    saved.current = value
    update(s => {
      const rec = s.workouts.find(x => sameWorkout(x, w))
      if (!rec || value === messageOf(rec)) return
      stampWorkout(withMessage(rec, value))
    })
  }
  // Escape, the back gesture and swipe-to-dismiss close a sheet without a blur.
  useEffect(() => save, [])
  return <div style={{ textAlign: 'start', marginBottom: 8 }}>
    <div className="small muted" style={{ margin: '4px 0 6px' }}>{t('Message to your trainer')}</div>
    <textarea ref={ref} className="input" rows={2} maxLength={MESSAGE_MAX} value={text} aria-label={t('Message to your trainer')}
      placeholder={t('How did it go? Your trainer reads this.')}
      onFocus={onFocus} onChange={e => setText(e.target.value)} onBlur={save} />
  </div>
}
