// The student's next appointment on Home, from the device copy. Not there when none is to come.
import { useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { readAgendaCache, subscribeAgenda } from '../lib/agenda-cache.js'
import { KINDS, nextUp } from '../lib/agenda.js'
import { fmtDate, todayISO } from '../lib/format.js'
import { isStudent } from '../lib/roles.js'
import { t } from '../lib/i18n.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import Icon from './Icon.jsx'

export default function NextAppointment() {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const uid = isStudent(user) ? user.id : undefined
  const next = useSyncExternalStore(subscribeAgenda, () =>
    nextUp(readAgendaCache(uid)?.items || [], { date: todayISO(), hhmm: new Date().toTimeString().slice(0, 5) }))

  if (!next) return null
  return <div className="card tappable" style={{ cursor: 'pointer' }} {...tappable(() => nav('/agenda', { state: { from: '/home' } }))}>
    <div className="row between">
      <div className="row" style={{ gap: 9, minWidth: 0 }}>
        <span className="lrow-i" style={{ background: 'var(--blue)' }}><Icon name="calendar" /></span>
        <div style={{ minWidth: 0 }}>
          <div className="lbl2">{t('Appointments')}</div>
          <div className="ttl">{fmtDate(next.date, true)}, {next.time}</div>
          <div className="small dim">{KINDS[next.kind]()}</div>
        </div>
      </div>
      <Icon name="chevronRight" className="chev" />
    </div>
  </div>
}
