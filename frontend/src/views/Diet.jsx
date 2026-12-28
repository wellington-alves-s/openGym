// The student's food diary and, under ?tab=plan and ?tab=reports, their diet plan as the device
// keeps it and the reports of the diary.
import { useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { readDietCache, subscribeDiet } from '../lib/diet-cache.js'
import { dietPrintHTML } from '../lib/diet-print.js'
import { printDocument } from '../lib/print-doc.js'
import { t } from '../lib/i18n.js'
import Icon from '../components/Icon.jsx'
import DietView from '../components/DietView.jsx'
import DiaryDay from '../components/DiaryDay.jsx'
import DiaryReports from '../components/DiaryReports.jsx'
import { Button, Segmented } from '../components/ui.jsx'

export default function Diet() {
  const nav = useNavigate()
  // Set by Home and My trainer, whose entry is then the one before.
  const { state, search } = useLocation()
  const from = state?.from
  const asked = new URLSearchParams(search).get('tab')
  const tab = asked === 'plan' || asked === 'reports' ? asked : 'diary'
  const user = useStore(s => s.user)
  const rec = useSyncExternalStore(subscribeDiet, () => readDietCache(user?.id))
  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" data-back={from || '/home'} onClick={() => nav(from ? -1 : '/home')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{tab === 'plan' ? t('Meal plan') : tab === 'reports' ? t('Reports') : t('Food diary')}</h1></div>
    </div>
    {/* replace, with the state: Back still leaves for where the screen was opened from */}
    <Segmented className="seg-range" value={tab} onChange={v => nav(v === 'diary' ? '/diet' : `/diet?tab=${v}`, { replace: true, state })}
      options={[{ value: 'diary', label: t('Diary') }, { value: 'plan', label: t('Plan') }, { value: 'reports', label: t('Reports') }]} />
    {tab === 'diary' ? <DiaryDay key={user.id} uid={user.id} /> : tab === 'reports' ? <DiaryReports key={user.id} uid={user.id} /> : !rec ? <div className="card muted">{t('Nothing published yet')}</div> : <>
      <DietView plan={rec.plan} publishedAt={rec.at} />
      <Button icon="download" onClick={() => printDocument(dietPrintHTML(rec, { owner: user.name }), t('Meal plan'))}>{t('Create PDF')}</Button>
    </>}
  </div>
}
