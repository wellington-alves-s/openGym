// The student's own files, with a trainer or without one. Sending needs the trainer.
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import Icon from '../components/Icon.jsx'
import FilesView from '../components/FilesView.jsx'

export default function Files() {
  const nav = useNavigate()
  // Set by Settings and My trainer, whose entry is then the one before. A notification has neither.
  const from = useLocation().state?.from
  const user = useStore(s => s.user)
  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" data-back={from || '/settings'} onClick={() => nav(from ? -1 : '/settings')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{t('Files')}</h1></div>
    </div>
    <FilesView key={user.id} sid={user.id} role="student" canAdd={!!user.trainer} />
  </div>
}
