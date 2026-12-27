// The student's own diet plan, as the device keeps it: it opens without a network.
import { useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { readDietCache, subscribeDiet } from '../lib/diet-cache.js'
import { dietPrintHTML } from '../lib/diet-print.js'
import { printDocument } from '../lib/print-doc.js'
import { t } from '../lib/i18n.js'
import Icon from '../components/Icon.jsx'
import DietView from '../components/DietView.jsx'
import { Button } from '../components/ui.jsx'

export default function Diet() {
  const nav = useNavigate()
  // Set by Home and My trainer, whose entry is then the one before.
  const from = useLocation().state?.from
  const user = useStore(s => s.user)
  const rec = useSyncExternalStore(subscribeDiet, () => readDietCache(user?.id))
  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" data-back={from || '/home'} onClick={() => nav(from ? -1 : '/home')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{t('Meal plan')}</h1></div>
    </div>
    {!rec ? <div className="card muted">{t('Nothing published yet')}</div> : <>
      <DietView plan={rec.plan} publishedAt={rec.at} />
      <Button icon="download" onClick={() => printDocument(dietPrintHTML(rec, { owner: user.name }), t('Meal plan'))}>{t('Create PDF')}</Button>
    </>}
  </div>
}
