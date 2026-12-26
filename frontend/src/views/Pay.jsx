// The payment page of one invoice: what a payment link (?pay=CODE, lib/student-link.js) opens,
// signed in or not, and what /invoices/:code shows inside the app. No money passes through here:
// it shows a Pix code and takes the payer's word, which the trainer then confirms. A wrong code and
// a cancelled invoice are one 404. Nothing it reads is kept on the device.
import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUI } from '../store/useUI.js'
import { payInfo, reportPaid } from '../lib/billing-api.js'
import { pixCode } from '../lib/pix.js'
import { fmtBRL } from '../lib/money.js'
import { fmtDate, todayISO } from '../lib/format.js'
import { copyText } from '../lib/clipboard.js'
import { t } from '../lib/i18n.js'
import { Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import QrCanvas from '../components/QrCanvas.jsx'

const date = iso => fmtDate(iso, false, true)

export default function Pay({ code, standalone }) {
  const nav = useNavigate()
  // null while loading; 'gone' for a link that is no good (404); 'failed' when the server could not
  // be asked, which may be tried again.
  const [info, setInfo] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [unsent, setUnsent] = useState(false)
  const [byHand, setByHand] = useState(false)
  // A ref, not `busy`: two taps can land before the button is drawn disabled.
  const sending = useRef(false)

  useEffect(() => {
    let live = true
    payInfo(code).then(i => {
      if (!i?.trainerName) throw new Error('bad answer')
      if (live) setInfo(i)
    }).catch(e => { if (live) setInfo(e?.status === 404 ? 'gone' : 'failed') })
    return () => { live = false }
  }, [code, attempt])

  // Whoever comes back from their bank app may find the invoice moved on. Only a dead link takes the
  // page away: no network or a server error leaves the code, or the report made, on screen.
  // Off whenever `info` changes, so an answer from before a report cannot take it back.
  useEffect(() => {
    if (!info?.trainerName) return
    let live = true
    const reread = () => {
      if (document.visibilityState !== 'visible' || sending.current) return
      payInfo(code).then(i => { if (live && i?.trainerName) setInfo(i) })
        .catch(e => { if (live && e?.status === 404) setInfo('gone') })
    }
    document.addEventListener('visibilitychange', reread)
    return () => { live = false; document.removeEventListener('visibilitychange', reread) }
  }, [code, info])

  const report = async () => {
    if (sending.current) return
    sending.current = true
    setBusy(true); setUnsent(false)
    try {
      setInfo(await reportPaid(code))
    } catch (e) {
      if (e?.status === 404) setInfo('gone')
      // The invoice moved on, or the Pix settings are gone: show how it stands now.
      else if (e?.status === 409 || e?.status === 400) setAttempt(a => a + 1)
      else setUnsent(true)
    } finally { sending.current = false; setBusy(false) }
  }

  // Whoever opened this on their phone cannot scan it: without a copy, the code has to be on screen.
  const copy = async brCode => {
    const ok = await copyText(brCode)
    setByHand(!ok)
    useUI.getState().toast(ok ? t('Pix code copied') : t('Could not copy'))
  }
  // iOS selects nothing on select() alone.
  const selectAll = e => { e.target.select(); e.target.setSelectionRange(0, e.target.value.length) }

  const invoice = () => {
    const pix = info.status === 'open' && info.pix
    const brCode = pix && pixCode({ ...pix, amount: info.amount, txid: info.txid })
    // Reported is not overdue, but its date can have passed: by this device's day, as the answer has none.
    const wasDue = info.overdue || (info.status === 'review' && info.due < todayISO())
    const note = text => <div className="card small muted" role="status">{text}</div>
    return <>
      <div className="card">
        <h3 style={{ overflowWrap: 'anywhere' }}>{info.trainerName}</h3>
        {info.description && <div className="muted" style={{ overflowWrap: 'anywhere' }}>{info.description}</div>}
        <div style={{ fontSize: 34, fontWeight: 700, margin: '8px 0 2px' }}>{fmtBRL(info.amount)}</div>
        {info.status !== 'paid' && <div className="small" style={{ color: info.overdue ? 'var(--red)' : 'var(--label-2)' }}>
          {wasDue ? t('Was due {0}', date(info.due)) : t('Due {0}', date(info.due))}
        </div>}
      </div>
      {info.status === 'paid' ? note(t('Paid on {0}', date(info.paid)))
        : info.status === 'review' ? note(t('Waiting for your trainer to confirm.'))
        : !pix ? note(t('Arrange the payment with your trainer.'))
        : <>
          {/* White around the code in every theme, or a bank app may not read it. */}
          <div className="ci-qr-plate" style={{ width: 'fit-content', margin: '0 auto 12px' }}><QrCanvas value={brCode} size={240} /></div>
          <Button variant="primary" onClick={() => copy(brCode)}>{t('Copy Pix code')}</Button>
          {byHand && <textarea className="input" readOnly rows={5} value={brCode} aria-label={t('Copy Pix code')} onFocus={selectAll}
            style={{ marginTop: 10, resize: 'none', wordBreak: 'break-all' }} />}
          <div style={{ height: 10 }} />
          <Button disabled={busy} onClick={report}>{t('I have paid')}</Button>
          {unsent && <div className="small" role="alert" style={{ color: 'var(--red)', marginTop: 10 }}>{t('Could not reach the server. Check your connection and try again.')}</div>}
        </>}
    </>
  }

  return <div className="narrow" style={{ paddingTop: standalone ? 24 : 0 }}>
    {!standalone && <div className="row" style={{ margin: '8px 0 16px' }}>
      <button className="iconbtn" data-back="/invoices" onClick={() => nav('/invoices')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
    </div>}
    {info === null ? <div className="dim small" role="status" style={{ textAlign: 'center' }}>{t('Loading…')}</div>
      : info === 'gone' ? <div className="card small muted" role="alert">{t('This link is no longer valid.')}</div>
      : info === 'failed' ? <div className="card" role="alert">
        <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
        <Button size="sm" icon="reset" onClick={() => { setInfo(null); setAttempt(a => a + 1) }}>{t('Try again')}</Button>
      </div>
      : invoice()}
    {standalone && <div style={{ textAlign: 'center', marginTop: 20 }}>
      <a className="small" style={{ color: 'var(--acc)' }} href={window.location.pathname}>{t('Go to the app')}</a>
    </div>}
  </div>
}
