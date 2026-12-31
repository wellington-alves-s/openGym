// The actions of one appointment of the trainer's agenda (`item`, an occurrence). `onChanged(answer)`
// reads the agenda again, after a failed write too, then with no answer. A sheet keeps the props it was opened with, so each action
// that succeeds closes it.
// The day is always named by `item.on`, the one the series gives, never by a moved `date`.
import { useUI } from '../store/useUI.js'
import { deleteAppointment, putDay } from '../lib/agenda-api.js'
import { KINDS, MARKS, itemName, timeSpan } from '../lib/agenda.js'
import { fmtDate, todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { confirmSheet } from '../sheets.jsx'
import AgendaSheet, { AppliesFrom, toastClash, useWrite } from './AgendaSheet.jsx'
import { Button } from './ui.jsx'

export default function AppointmentSheet({ item, students, onChanged, close }) {
  const { err, busy, inFlight, run } = useWrite(onChanged)
  const { id, on, date, st, repeats } = item
  const today = todayISO()
  const attendable = item.kind !== 'personal' && date <= today
  // The past does not change: not from a day before today, moved or not.
  const ahead = date >= today && on >= today
  // A series that has ended may still list a day already held after its end.
  const goesOn = ahead && !(item.until && on > item.until)
  const changed = answer => { onChanged(answer); close() }
  const mark = next => run(() => putDay(id, on, { st: next }), changed)
  const restore = () => run(() => putDay(id, on, { st: null }), answer => { changed(answer); toastClash(answer) })
  const edit = scope => {
    close()
    useUI.getState().openSheet(done => <AgendaSheet students={students} item={item} scope={scope} onSaved={onChanged} close={done} />)
  }
  // Not asked during a write: `run` would drop the confirmed delete without a word.
  const ask = (title, confirmText, from) => inFlight.current || confirmSheet({
    title, confirmText, danger: true,
    message: <div style={{ overflowWrap: 'anywhere' }}>{`${itemName(item)} · ${fmtDate(date, true)}`}{from && <AppliesFrom item={item} />}</div>,
    onConfirm: () => run(() => deleteAppointment(id, from), changed),
  })
  const action = (text, onClick, variant) => <><div style={{ height: 8 }} />
    <Button type="button" variant={variant} aria-disabled={busy} onClick={onClick}>{text}</Button></>

  return <div>
    <h3 style={{ marginBottom: 4, overflowWrap: 'anywhere' }}>{itemName(item)}</h3>
    <div className="small muted">{[fmtDate(date, true), timeSpan(item.time, item.minutes), KINDS[item.kind](), st && MARKS[st]()].filter(Boolean).join(' · ')}</div>
    {err && <div className="card small" role="alert" style={{ marginTop: 10, color: 'var(--red)' }}>{err}</div>}
    {attendable && <>{action(t('Attended'), () => mark('done'), 'primary')}{action(t('Missed'), () => mark('missed'))}</>}
    {(st === 'done' || st === 'missed') && action(t('Clear mark'), () => mark(null))}
    {repeats ? <>
      {action(t('Change this day'), () => edit('day'))}
      {goesOn && action(t('Change this and following'), () => edit('following'))}
      {st === 'cancelled' ? action(t('Restore'), restore) : action(t('Cancel this day'), () => mark('cancelled'))}
      {ahead && action(t('End from this day'), () => ask(t('End from this day?'), t('End from this day'), on), 'danger')}
    </> : <>
      {action(t('Edit'), () => edit('entry'))}
      {st === 'cancelled' ? action(t('Restore'), restore) : action(t('Cancel appointment'), () => mark('cancelled'))}
      {action(t('Delete'), () => ask(t('Delete this appointment?'), t('Delete')), 'danger')}
    </>}
  </div>
}
