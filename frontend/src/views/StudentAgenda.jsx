// The student's appointments from today on, read only. They open from the device copy.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { readAgendaCache, subscribeAgenda } from '../lib/agenda-cache.js'
import { refreshAgenda } from '../lib/agenda-sync.js'
import { KINDS, MARKS, byDay, timeSpan } from '../lib/agenda.js'
import { fmtDate, todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { AgendaFailed } from '../components/AgendaRows.jsx'
import { Tag } from '../components/LevelChip.jsx'
import Icon from '../components/Icon.jsx'

function Row({ item }) {
  const struck = item.cancelled ? { textDecoration: 'line-through' } : undefined
  return <div data-appt="" className="row" style={{ padding: '8px 0' }}>
    <span className="small" style={{ ...struck, whiteSpace: 'nowrap' }}>{timeSpan(item.time, item.minutes)}</span>
    <strong style={{ ...struck, flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{KINDS[item.kind]()}</strong>
    {item.cancelled && <Tag>{MARKS.cancelled()}</Tag>}
  </div>
}

function List({ uid, linked }) {
  const copy = useSyncExternalStore(subscribeAgenda, () => readAgendaCache(uid))
  const today = useSyncExternalStore(subscribeAgenda, todayISO)
  // null while asking; then what refreshAgenda answered.
  const [answered, setAnswered] = useState(null)
  const ask = useCallback(() => { setAnswered(null); refreshAgenda(uid).then(setAnswered) }, [uid])
  useEffect(() => { ask() }, [ask])

  // With no copy, "none booked" would be a guess.
  if (!copy) {
    if (answered === null) return <div className="dim small" role="status">{t('Loading…')}</div>
    if (answered === 'gone' || !linked) return <div className="card muted">{t('You are not linked to a trainer.')}</div>
    return <div className="card"><AgendaFailed retry={ask} /></div>
  }
  const coming = copy.items.filter(x => x.date >= today)
  const days = [...new Set(coming.map(x => x.date))].sort()
  return <>
    <div className="small muted" style={{ overflowWrap: 'anywhere' }}>{copy.trainer.name}</div>
    {!days.length ? <div className="card muted">{t('No appointments booked.')}</div>
      : byDay(coming, days).map(({ date, items }) => <section key={date}>
        <h4 className="sec">{fmtDate(date, true)}</h4>
        <div className="card">{items.map((item, i) => <Row key={item.time + i} item={item} />)}</div>
      </section>)}
    <div className="small muted" style={{ marginTop: 12 }}>{t('Showing the next 60 days.')}</div>
  </>
}

export default function StudentAgenda() {
  const nav = useNavigate()
  // Set by Home and My trainer, whose entry is then the one before. A notification has neither.
  const from = useLocation().state?.from
  const user = useStore(s => s.user)
  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" data-back={from || '/home'} onClick={() => nav(from ? -1 : '/home')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{t('Appointments')}</h1></div>
    </div>
    <List key={user?.id} uid={user?.id} linked={!!user?.trainer} />
  </div>
}
