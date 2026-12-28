// A student's meal plan on the trainer's side: the draft in the diet editor, its validity date, and
// what is done with it (publish, versions, preview, PDF, models). It reads the student's name and
// status only, never their training data, so it opens without it.
import { useCallback, useContext, useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useUI } from '../../store/useUI.js'
import { studentDietDrafts } from '../../lib/diet-draft.js'
import { planHasContent, planPublishable } from '../../lib/diet.js'
import { dietPrintHTML } from '../../lib/diet-print.js'
import { UnderPageContext } from '../../lib/draft-session.js'
import { t } from '../../lib/i18n.js'
import { printDocument } from '../../lib/print-doc.js'
import { createDietModel, getDiet, getDietModel, getDietVersion, listDietModels, listStudents } from '../../lib/trainer-api.js'
import { confirmSheet } from '../../sheets.jsx'
import DietEditor, { DietHeader, DraftState } from '../../components/DietEditor.jsx'
import DietPublishSheet from '../../components/DietPublishSheet.jsx'
import DietVersionsSheet from '../../components/DietVersionsSheet.jsx'
import DietView from '../../components/DietView.jsx'
import ModelPickerSheet, { dietCounts } from '../../components/ModelPickerSheet.jsx'
import SaveModelSheet from '../../components/SaveModelSheet.jsx'
import { Button } from '../../components/ui.jsx'
import { useBilling } from './use-billing.js'

export default function StudentDiet() {
  const { sid } = useParams()
  const nav = useNavigate()
  const under = useContext(UnderPageContext)
  const draft = studentDietDrafts.use(sid)
  const { plan } = draft
  // null while loading or when the list cannot be read, 'gone' when the student is not on it.
  const [student, setStudent] = useState(null)
  useEffect(() => { listStudents().then(list => setStudent(list.find(s => s.id === sid) || 'gone'), () => {}) }, [sid])
  const paused = useBilling().data?.students?.find(s => s.id === sid)?.block?.paused
  // The versions, which the draft session does not keep. null while loading, or 'failed'.
  const [diet, setDiet] = useState(null)
  // Never an older revision over a newer one: a slow read can answer after the publish did.
  const adoptDiet = useCallback(next => setDiet(prev => (prev?.sid === sid && prev._rev > next._rev ? prev : { ...next, sid })), [sid])
  const loadDiet = useCallback(() => {
    getDiet(sid).then(r => adoptDiet(r.diet), () => setDiet(prev => (prev?.versions ? prev : 'failed')))
  }, [sid, adoptDiet])
  useEffect(loadDiet, [loadDiet])

  const base = '/students/' + sid
  if (student === 'gone') return under ? null : <Navigate to="/students" replace />
  if (student && student.status !== 'active') return under ? null : <Navigate to={base} replace />

  const open = render => useUI.getState().openSheet(render)
  const publish = () => open(close => <DietPublishSheet sid={sid} empty={!planPublishable(plan)} paused={paused} onPublished={adoptDiet} onDone={loadDiet} close={close} />)
  const versions = () => open(close => <DietVersionsSheet sid={sid} versions={diet.versions} onDone={loadDiet} close={close} />)
  const preview = () => open(() => <><h3 style={{ marginBottom: 12 }}>{t('Preview')}</h3><DietView plan={plan} /></>)
  const pdf = async () => {
    try {
      const { version } = await getDietVersion(sid, diet.current)
      await printDocument(dietPrintHTML(version, { owner: student.name }), t('Meal plan'))
    } catch { useUI.getState().toast(t('Could not load the meal plan. Check your connection and try again.')) }
  }
  const startFrom = () => open(close => <ModelPickerSheet close={close} title={t('Start from a model')} list={listDietModels} get={getDietModel}
    read={model => model.plan} counts={dietCounts} empty={t('No models yet. Save a meal plan as a model to use it here.')}
    onPick={(model, name) => {
      // The validity date is the student's, never the model's.
      const adopt = () => draft.change(p => ({ ...model, until: p.until }))
      if (!planHasContent(plan)) return adopt()
      confirmSheet({ title: t('Replace the draft with {0}?', name), message: t('What is in the draft now is lost.'), confirmText: t('Replace'), danger: true, onConfirm: adopt })
    }} />)
  const saveAs = () => open(close => <SaveModelSheet close={close} hint={t('The plan note and meal notes are copied into the model too.')} create={name => createDietModel({ name, plan })} />)
  const setUntil = e => {
    const v = e.target.value
    // The server refuses a year of five digits, and every later save along with it.
    if (!v || /^\d{4}-\d{2}-\d{2}$/.test(v)) draft.change(p => ({ ...p, until: v || null }))
  }

  return <div className="narrow">
    <DietHeader back={base} onBack={() => nav(base)} title={student?.name} />
    <DraftState draft={{ ...draft, reload: () => { draft.reload(); loadDiet() } }} changedText={t('The meal plan changed somewhere else')} loadFailed={t('Could not load the meal plan. Check your connection and try again.')} />
    {plan && <>
      {diet === 'failed' && <div className="card" role="alert">
        <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
        <Button size="sm" icon="reset" onClick={loadDiet}>{t('Try again')}</Button>
      </div>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        {diet?.versions && <>
          <Button size="sm" variant="primary" onClick={publish}>{t('Publish')}</Button>
          <Button size="sm" onClick={versions}>{t('Versions')}</Button>
        </>}
        <Button size="sm" onClick={preview}>{t('Preview')}</Button>
        {!!diet?.current && student && <Button size="sm" icon="download" onClick={pdf}>{t('Create PDF')}</Button>}
        <Button size="sm" onClick={startFrom}>{t('Start from a model')}</Button>
        <Button size="sm" onClick={saveAs}>{t('Save as model')}</Button>
      </div>
      <label className="card row between" style={{ gap: 10 }}>
        <span>{t('Valid until')}</span>
        <input className="input" type="date" style={{ background: 'var(--surface-2)', width: 'auto', minWidth: 0 }} value={plan.until || ''} onChange={setUntil} />
      </label>
      <DietEditor plan={plan} onChange={next => draft.change(() => next)} />
    </>}
  </div>
}
