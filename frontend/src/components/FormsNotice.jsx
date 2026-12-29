// A linked student's notice on Home while a questionnaire waits for their answer. Asked of the server each
// time and kept nowhere; offline, or with nothing to answer, it is not there.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { myForms } from '../lib/forms-api.js'
import { isStudent } from '../lib/roles.js'
import { t } from '../lib/i18n.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import Icon from './Icon.jsx'

export default function FormsNotice() {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const linked = isStudent(user) && !!user.trainer
  const [form, setForm] = useState(null)

  useEffect(() => {
    setForm(null)   // the profile before's
    if (!linked) return
    let live = true
    myForms().then(forms => {
      if (live) setForm(forms.find(f => f.status === 'pending' && f.linked) || null)
    }).catch(() => {})   // offline, or not this server's answer: Home goes without
    return () => { live = false }
  }, [linked, user?.id])

  if (!linked || !form) return null
  return <div className="card tappable" style={{ cursor: 'pointer' }} {...tappable(() => nav('/forms/' + form.id, { state: { from: '/home' } }))}>
    <div className="row between">
      <div className="row" style={{ gap: 9, minWidth: 0 }}>
        <span className="lrow-i" style={{ background: 'var(--blue)' }}><Icon name="clipboard" /></span>
        <div style={{ minWidth: 0 }}>
          <div className="ttl">{t('Your trainer asked you to answer a questionnaire')}</div>
          <div className="small dim" style={{ overflowWrap: 'anywhere' }}>{form.name}</div>
        </div>
      </div>
      <Icon name="chevronRight" className="chev" />
    </div>
  </div>
}
