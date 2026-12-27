// A linked student's invoice notice on Home: the oldest overdue one, else the next one coming due.
// Asked of the server each time and kept nowhere; offline, or with nothing to say, it is not there.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { myInvoices } from '../lib/billing-api.js'
import { isStudent } from '../lib/roles.js'
import { addDays } from '../lib/program.js'
import { fmtDate } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import Icon from './Icon.jsx'

export default function InvoiceNotice() {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const linked = isStudent(user) && !!user.trainer
  const [notice, setNotice] = useState(null)

  useEffect(() => {
    setNotice(null)   // the profile before's
    if (!linked) return
    let live = true
    myInvoices().then(({ invoices, today, advanceDays, paused }) => {
      // Oldest first, so an overdue one comes before any still to fall due.
      const next = invoices.filter(x => x.status === 'open').sort((a, b) => a.due.localeCompare(b.due))[0]
      if (live) setNotice(next && (next.overdue || next.due <= addDays(today, advanceDays)) ? { ...next, paused } : null)
    }).catch(() => {})   // offline, or not this server's answer: Home goes without
    return () => { live = false }
  }, [linked, user?.id])

  if (!linked || !notice) return null
  return <div className="card tappable" style={{ cursor: 'pointer' }} {...tappable(() => nav('/invoices'))}>
    <div className="row between">
      <div className="row" style={{ gap: 9, minWidth: 0 }}>
        <span className="lrow-i" style={{ background: notice.overdue ? 'var(--red)' : 'var(--orange)' }}><Icon name="wallet" /></span>
        <div style={{ minWidth: 0 }}>
          <div className="ttl">{notice.overdue ? t('Your invoice is overdue') : t('Your invoice is due {0}', fmtDate(notice.due, false, true))}</div>
          {notice.paused && <div className="small dim">{t('New training and meal plans are paused until it is paid.')}</div>}
        </div>
      </div>
      <Icon name="chevronRight" className="chev" />
    </div>
  </div>
}
