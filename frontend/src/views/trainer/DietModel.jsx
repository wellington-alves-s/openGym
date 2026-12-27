// A trainer's diet model in the diet editor. A model has no validity date.
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { dietModelDrafts } from '../../lib/diet-draft.js'
import { t } from '../../lib/i18n.js'
import { getDietModel } from '../../lib/trainer-api.js'
import DietEditor, { DietHeader, DraftState } from '../../components/DietEditor.jsx'

export default function DietModel() {
  const { mid } = useParams()
  const nav = useNavigate()
  const draft = dietModelDrafts.use(mid)
  // The draft session keeps only the plan.
  const [name, setName] = useState('')
  useEffect(() => { getDietModel(mid).then(r => setName(r.model.name), () => {}) }, [mid])
  return <div className="narrow">
    <DietHeader back="/models" onBack={() => nav('/models?tab=diet')} title={name} />
    <DraftState draft={draft} changedText={t('The model changed somewhere else')} loadFailed={t('Could not load the model. Check your connection and try again.')} />
    {draft.plan && <DietEditor plan={draft.plan} onChange={next => draft.change(() => next)} />}
  </div>
}
