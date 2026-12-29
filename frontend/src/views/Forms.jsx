// The student's questionnaires, with a trainer or without one. Asked of the server each time, kept nowhere.
import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { myForms } from '../lib/forms-api.js'
import { Button, Row, Section } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { dateOf } from '../components/VersionsSheet.jsx'
import { exportForms } from '../components/forms-export.js'

export const statusText = (form, canSend) => (form.status === 'cancelled' ? t('Cancelled by your trainer')
  : form.status === 'sent' ? t('Sent {0}', dateOf(form.sentAt))
  : canSend ? t('Waiting for your answers') : t('Can no longer be sent'))

function List() {
  const nav = useNavigate()
  // null while loading, 'failed', else the server's list.
  const [forms, setForms] = useState(null)
  const load = useCallback(() => {
    setForms(null)
    myForms().then(setForms, () => setForms('failed'))
  }, [])
  useEffect(() => { load() }, [load])

  if (forms === null) return <div className="dim small" role="status">{t('Loading…')}</div>
  if (forms === 'failed') return <div className="card" role="alert">
    <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
    <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
  </div>
  if (!forms.length) return <div className="card muted">{t('No questionnaires yet')}</div>
  return <>
    <Section>
      {forms.map(f => <Row key={f.id} icon="clipboard" title={f.name} subtitle={statusText(f, f.linked)} accessory="chevron"
        onClick={() => nav('/forms/' + f.id, { state: { from: '/forms' } })} />)}
    </Section>
    <Button variant="ghost" icon="share" onClick={exportForms}>{t('Export (CSV)')}</Button>
  </>
}

export default function Forms() {
  const nav = useNavigate()
  // Set by Settings and My trainer, whose entry is then the one before. A notification has neither.
  const from = useLocation().state?.from
  const uid = useStore(s => s.user?.id)
  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" data-back={from || '/settings'} onClick={() => nav(from ? -1 : '/settings')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{t('Assessments')}</h1></div>
    </div>
    <List key={uid} />
  </div>
}
