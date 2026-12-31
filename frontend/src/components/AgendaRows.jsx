// What the trainer's week and the Home card of today share: the rows, the read and its failure.
import { useEffect, useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { KINDS, MARKS, itemName, timeSpan } from '../lib/agenda.js'
import { t } from '../lib/i18n.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import { Tag } from './LevelChip.jsx'

/** What `read()` answers for the period starting at `from`. `shown` is null while on the way and has no
    `items` when it failed. A sheet keeps what it was opened with, so `reload` only bumps a number: it
    reads whatever period is shown by then. It is given the answer of the write it follows, or nothing
    after one that failed, which has its own message. */
export function useAgenda(from, read) {
  const [data, setData] = useState(null)
  const [tick, setTick] = useState(0)
  const saved = useRef(false)
  useEffect(() => {
    let live = true
    const kept = data?.from === from && !!data.items
    read().then(
      answer => { if (live) setData({ from, ...answer }) },
      // A reload that failed leaves what is shown of the same period, and says so.
      () => {
        if (!live) return
        if (!kept) setData({ from })
        else if (saved.current) useUI.getState().toast(t('The agenda could not be refreshed. What you see may be out of date.'))
      })
    return () => { live = false }
  }, [from, tick])
  const reload = answer => { saved.current = !!answer; setTick(n => n + 1) }
  const shown = data?.from === from ? data : null
  const retry = () => { setData(null); reload() }
  const failed = !!shown && !shown.items
  useEffect(() => {
    if (!failed) return
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [failed])
  return { shown, reload, retry }
}

export function AppointmentRow({ item, onOpen }) {
  const struck = item.st === 'cancelled' ? { textDecoration: 'line-through' } : undefined
  return <div data-appt="" className="row" style={{ padding: '8px 0' }} {...tappable(onOpen)}>
    <span className="small" style={{ ...struck, whiteSpace: 'nowrap' }}>{timeSpan(item.time, item.minutes)}</span>
    <div style={{ flex: 1, minWidth: 0 }}>
      <strong style={{ ...struck, overflowWrap: 'anywhere' }}>{itemName(item)}</strong>
      <div className="row small dim" style={{ gap: 8, flexWrap: 'wrap' }}>
        <span>{KINDS[item.kind]()}</span>
        {item.st && <Tag>{MARKS[item.st]()}</Tag>}
        {item.clash && <Tag color="var(--orange)">{t('Overlaps')}</Tag>}
        {item.repeats && <span role="img" aria-label={t('Repeats')}><Icon name="repeat" /></span>}
      </div>
    </div>
    <Icon name="chevronRight" className="chev" />
  </div>
}

/** The reminder of a next assessment; `onBook` opens the form filled in. */
export function DueRow({ due, onBook, disabled }) {
  return <div className="row" style={{ padding: '8px 0' }}>
    <div className="small" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{t('Next assessment: {0}', due.name || t('A student'))}</div>
    <Button size="sm" disabled={disabled} onClick={onBook}>{t('Book a time')}</Button>
  </div>
}

export function AgendaFailed({ retry }) {
  return <div role="alert">
    <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load the agenda. Check your connection and try again.')}</div>
    <Button size="sm" icon="reset" onClick={retry}>{t('Try again')}</Button>
  </div>
}
