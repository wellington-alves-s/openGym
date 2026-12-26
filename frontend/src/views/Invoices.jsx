// The student's own invoices: the ones still to pay, then the paid ones. An open one opens its
// payment page (views/Pay.jsx). Read from the server each time and kept nowhere on the device.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { myInvoices } from '../lib/billing-api.js'
import { fmtBRL } from '../lib/money.js'
import { fmtDate } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'

const date = iso => fmtDate(iso, false, true)
const bare = { listStyle: 'none', margin: 0, padding: 0 }
const line = i => ({ padding: '12px 14px', borderTop: i ? '1px solid var(--separator, rgba(128,128,128,.2))' : 'none' })

export default function Invoices() {
  const nav = useNavigate()
  // Set by My trainer, whose entry is then the one before. Anything else (Home's notice, the way
  // back from a payment page) goes Home.
  const from = useLocation().state?.from
  // null while loading, 'failed' when it could not be read, else the server's answer.
  const [data, setData] = useState(null)
  const uid = useStore(s => s.user?.id)
  const latest = useRef(0)
  const load = useCallback(() => {
    const mine = ++latest.current   // an answer for the profile before is dropped
    const show = v => { if (mine === latest.current) setData(v) }
    setData(null)
    myInvoices().then(r => show(Array.isArray(r?.invoices) ? r : 'failed'), () => show('failed'))
  }, [])
  useEffect(() => { load() }, [load, uid])

  const card = x => <div className="row between">
    <div style={{ minWidth: 0 }}>
      <div style={{ color: x.overdue ? 'var(--red)' : undefined }}>
        {x.status === 'paid' ? t('Paid on {0}', date(x.paid)) : x.overdue || (x.status === 'review' && x.due < data.today) ? t('Was due {0}', date(x.due)) : t('Due {0}', date(x.due))}
      </div>
      {x.description && <div className="small dim" style={{ overflowWrap: 'anywhere' }}>{x.description}</div>}
      {x.status === 'review' && <div className="small muted">{t('Waiting for your trainer to confirm.')}</div>}
    </div>
    <div className="row" style={{ flex: 'none', gap: 6 }}>
      <strong>{fmtBRL(x.amount)}</strong>
      {x.status !== 'paid' && <Icon name="chevronRight" className="chev" />}
    </div>
  </div>
  const section = (title, items) => !!items.length && <>
    <h4 className="sec">{title}</h4>
    <ul className="card" style={bare} aria-label={title}>{items.map((x, i) => <li key={x.code} style={line(i)}>
      {x.status === 'paid' ? card(x)
        : <div style={{ cursor: 'pointer' }} {...tappable(() => nav('/invoices/' + encodeURIComponent(x.code)))}>{card(x)}</div>}
    </li>)}</ul>
  </>

  const body = () => {
    if (data === null) return <div className="dim small" role="status">{t('Loading…')}</div>
    if (data === 'failed') return <div className="card" role="alert">
      <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
      <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
    </div>
    const list = data.invoices
    if (!list.length) return <div className="card muted">{t('You have no invoices.')}</div>
    return <>
      {section(t('Open invoices'), list.filter(x => x.status !== 'paid').sort((a, b) => a.due.localeCompare(b.due)))}
      {section(t('Paid invoices'), list.filter(x => x.status === 'paid').sort((a, b) => b.paid.localeCompare(a.paid)))}
    </>
  }

  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" data-back={from || '/home'} onClick={() => nav(from ? -1 : '/home')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{t('Invoices')}</h1></div>
    </div>
    {body()}
  </div>
}
