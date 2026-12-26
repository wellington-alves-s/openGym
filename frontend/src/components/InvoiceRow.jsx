// One invoice as its trainer sees it, with the buttons of its state.
// `onChanged(student)` receives the server's view; `onChanged()` with nothing asks for a fresh read, after
// a change the server refused.
import { useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { invoiceAction } from '../lib/billing-api.js'
import { isOverdue } from '../lib/billing.js'
import { fmtBRL } from '../lib/money.js'
import { fmtDate } from '../lib/format.js'
import { payLinkUrl } from '../lib/student-link.js'
import { whatsappLink } from '../lib/whatsapp.js'
import { copyText } from '../lib/clipboard.js'
import { t } from '../lib/i18n.js'
import { confirmSheet, menuSheet } from '../sheets.jsx'
import { say } from '../views/trainer/Students.jsx'
import { openExternal } from './CustomMedia.jsx'
import InvoiceSheet from './InvoiceSheet.jsx'
import { Button } from './ui.jsx'

const date = iso => fmtDate(iso, false, true)

export default function InvoiceRow({ student, invoice, today, onChanged, showName }) {
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState(null)
  // A ref, not `busy`: two taps can land before the button is drawn disabled.
  const inFlight = useRef(false)
  const { status, amount, due } = invoice
  const overdue = isOverdue(invoice, today)

  const act = async (...action) => {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true)
    try {
      onChanged((await invoiceAction(student.id, invoice.id, ...action)).student)
    } catch (e) {
      say(e); onChanged()
    } finally { inFlight.current = false; setBusy(false) }
  }
  const send = async () => {
    const url = payLinkUrl(invoice.code)
    const chat = whatsappLink(student.phone)
    if (chat) {
      const words = overdue ? t('Hi {0}! Your invoice of {1} was due {2}: {3}', student.name, fmtBRL(amount), date(due), url)
        : t('Hi {0}! Your invoice of {1} is due {2}: {3}', student.name, fmtBRL(amount), date(due), url)
      openExternal(chat + '?text=' + encodeURIComponent(words))
      return
    }
    const copied = await copyText(url)
    // Without a copy the link has to be on screen.
    setLink(copied ? null : url)
    useUI.getState().toast(copied ? t('Link copied') : t('Could not copy. Select the link and copy it.'))
  }
  const markPaid = () => menuSheet({
    title: t('Mark as paid'),
    items: [['pix', 'Pix'], ['cash', t('Cash')], ['other', t('Other')]].map(([method, label]) => ({ label, onClick: () => act('pay', method) })),
  })
  const edit = () => useUI.getState().openSheet(close => <InvoiceSheet sid={student.id} invoice={invoice} onChanged={onChanged} close={close} />)
  const cancel = () => confirmSheet({
    title: t('Cancel this invoice?'), message: t('Its link stops working and it leaves the totals.'),
    confirmText: t('Cancel invoice'), cancelText: t('Back'), danger: true, onConfirm: () => act('cancel'),
  })
  // Asked too: the server drops when and how it was paid, and paying again stamps today.
  const undo = () => confirmSheet({
    title: t('Undo'), message: t('The record of this payment is removed and the invoice is open again.'),
    confirmText: t('Undo'), cancelText: t('Back'), danger: true, onConfirm: () => act('undo'),
  })
  const button = (label, onClick) => <Button size="sm" disabled={busy} onClick={onClick}>{label}</Button>

  const when = status === 'paid' ? t('Paid on {0}', date(invoice.paid))
    : overdue || (status === 'review' && due < today) ? t('Was due {0}', date(due)) : t('Due {0}', date(due))
  return <div role="group" aria-label={[showName && student.name, fmtBRL(amount), when].filter(Boolean).join(', ')} data-invoice={invoice.id}>
    <div className="row between">
      <strong style={{ overflowWrap: 'anywhere', minWidth: 0 }}>{showName && student.name}</strong>
      <strong style={{ flex: 'none', textDecoration: status === 'cancelled' ? 'line-through' : 'none' }}>{fmtBRL(amount)}</strong>
    </div>
    <div className="small" style={{ color: overdue ? 'var(--red)' : 'var(--label-2)' }}>
      {status === 'review' ? when + ' · ' + t('To confirm') : status === 'cancelled' ? t('Cancelled') + ' · ' + when : when}
    </div>
    {invoice.description && <div className="small dim" style={{ overflowWrap: 'anywhere' }}>{invoice.description}</div>}
    {status !== 'cancelled' && <div className="row" style={{ marginTop: 8, flexWrap: 'wrap', gap: 4 }}>
      {status === 'open' && <>{button(t('Send'), send)}{button(t('Mark as paid'), markPaid)}{button(t('Edit'), edit)}</>}
      {status === 'review' && <>{button(t('Confirm payment'), () => act('confirm'))}{button(t('Not received'), () => act('deny'))}</>}
      {status === 'paid' ? button(t('Undo'), undo) : button(t('Cancel invoice'), cancel)}
    </div>}
    {link && <div className="small" style={{ wordBreak: 'break-all', userSelect: 'all', marginTop: 8 }}>{link}</div>}
  </div>
}
