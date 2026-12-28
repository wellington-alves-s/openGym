// The Meal plan card on a student's page, beside the Training one: the published version, whether the
// draft has changes since, the way into the editor, where everything else is done, and into the food diary.
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { studentDietDrafts } from '../lib/diet-draft.js'
import { t } from '../lib/i18n.js'
import { getDiet } from '../lib/trainer-api.js'
import { Button } from './ui.jsx'
import { dateOf } from './VersionsSheet.jsx'

export default function DietCard({ student, paused }) {
  const sid = student.id
  const joined = student.status === 'active'
  const nav = useNavigate()
  // null while loading, 'failed', else the server's document.
  const [diet, setDiet] = useState(null)
  const load = useCallback(async () => {
    if (!joined) return
    // The editor may still be saving the last change: read the document once it is in.
    await studentDietDrafts.whenSaved(sid).catch(() => {})   // edits that cannot go up stay in the editor
    try { setDiet((await getDiet(sid)).diet) } catch { setDiet('failed') }
  }, [sid, joined])
  useEffect(() => { load() }, [load])

  if (!joined || diet == null) return null
  const diary = <Button size="sm" onClick={() => nav('/students/' + sid + '/diary')}>{t('Food diary')}</Button>
  if (diet === 'failed') return <div className="card" role="alert">
    <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load the meal plan. Check your connection and try again.')}</div>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}><Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>{diary}</div>
  </div>

  const current = diet.versions.find(x => x.v === diet.current)
  return <div className="card">
    <strong>{t('Meal plan')}</strong>
    <div className="small muted" style={{ marginTop: 4 }}>{current ? t('Version {0}, published {1}', current.v, dateOf(current.at)) : t('Nothing published yet')}</div>
    {diet.draft.updated > (current?.at || 0) && <div className="small" style={{ marginTop: 4 }}>{t('Draft has changes')}</div>}
    {paused && <div className="small" style={{ marginTop: 4, color: 'var(--red)' }}>{t('New training and meal plans are paused for this student.')}</div>}
    <div className="row" style={{ marginTop: 12, gap: 8, flexWrap: 'wrap' }}>
      <Button size="sm" variant="primary" onClick={() => nav('/students/' + sid + '/diet')}>{t('Edit meal plan')}</Button>
      {diary}
    </div>
  </div>
}
