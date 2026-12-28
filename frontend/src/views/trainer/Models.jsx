// The trainer's models: reusable training plans, each opened in the routine editor (ModelWorkspace),
// and reusable diet plans, opened in the diet editor (DietModel). Made, renamed and deleted here; a
// month of a program or a student's meal plan can be saved as one too. Questionnaire templates are
// listed and deleted here, and made and renamed in their own editor (FormModel).
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { t } from '../../lib/i18n.js'
import { exCount, routineCount } from '../../lib/format.js'
import { tn } from '../../lib/i18n.js'
import { deleteFormModel, listFormModels } from '../../lib/forms-api.js'
import { draftKey, formDrafts } from '../../lib/form-drafts.js'
import { createDietModel, createModel, deleteDietModel, deleteModel, getDietModel, getModel, listDietModels, listModels, saveDietModel, saveModel } from '../../lib/trainer-api.js'
import { dietModelDrafts } from '../../lib/diet-draft.js'
import { emptyPlan } from '../../lib/diet.js'
import { tappable } from '../../lib/use-sheet-keyboard.js'
import { confirmSheet } from '../../sheets.jsx'
import { Button, Segmented } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import { dateOf } from '../../components/VersionsSheet.jsx'
import { dietCounts } from '../../components/ModelPickerSheet.jsx'
import { dropSession, sessionOf, watchSessions, whenSaved } from './ModelWorkspace.jsx'

// What differs between the kinds. A kind without `save` is not renamed here; without `create`, a new one starts in its editor. Arrows, so a call is looked up only when it is made.
const KINDS = {
  training: {
    list: () => listModels(), get: id => getModel(id), save: (id, body) => saveModel(id, body), remove: id => deleteModel(id),
    create: (name, unit) => createModel({ name, bundle: { opengym_plan: 1, unit, week: {}, routines: [], customEx: [] } }),
    path: id => '/models/' + id + '/plan',
    counts: m => `${routineCount(m.routines)} · ${exCount(m.exercises)}`,
    none: () => t('No models yet. Make one here, or save a month of a program as a model.'),
    open: sessionOf, watch: watchSessions, whenSaved, drop: dropSession,
  },
  diet: {
    list: () => listDietModels(), get: id => getDietModel(id), save: (id, body) => saveDietModel(id, body), remove: id => deleteDietModel(id),
    create: name => createDietModel({ name, plan: emptyPlan(t('Menu {0}', 1)) }),
    path: id => '/diet-models/' + id,
    counts: dietCounts,
    none: () => t('No models yet. Make one here, or save a meal plan as a model.'),
    open: dietModelDrafts.has, watch: dietModelDrafts.watch, whenSaved: dietModelDrafts.whenSaved, drop: dietModelDrafts.drop,
  },
  forms: {
    list: () => listFormModels(), remove: id => deleteFormModel(id),
    path: id => '/form-models/' + id,
    counts: m => tn('{0} question', '{0} questions', m.questions),
    none: () => t('No questionnaires yet. Make one here, blank or from the anamnesis.'),
    open: () => false, watch: () => () => {}, whenSaved: async () => {}, drop: id => formDrafts.delete(draftKey(id)),
  },
}

const sayOf = e => (e?.status === 409 ? t('The model changed somewhere else') : e?.data?.error || e?.message || t('Could not save. Try again.'))

// A model's name, for a new model or a rename. onSubmit(name) throws to keep the form open.
function NameForm({ initial = '', onSubmit, onCancel }) {
  const [name, setName] = useState(initial)
  const [err, setErr] = useState(null)
  const busy = useRef(false)
  const submit = async ev => {
    ev.preventDefault()
    if (busy.current) return
    const n = name.trim()
    if (!n) { setErr(t('Enter a name')); return }   // the field stops at 40
    busy.current = true; setErr(null)
    try { await onSubmit(n) } catch (e) { setErr(sayOf(e)) } finally { busy.current = false }
  }
  return <form onSubmit={submit} noValidate>
    <input className="input" name="name" autoComplete="off" autoFocus placeholder={t('Model name')} aria-label={t('Model name')} maxLength={40}
      value={name} onChange={e => setName(e.target.value)} />
    {err && <div className="small" role="alert" style={{ marginTop: 8, color: 'var(--danger, #ff453a)' }}>{err}</div>}
    <div className="row" style={{ marginTop: 10, gap: 8 }}>
      <Button size="sm" variant="primary" type="submit">{t('Save')}</Button>
      <Button size="sm" type="button" onClick={onCancel}>{t('Cancel')}</Button>
    </div>
  </form>
}

export default function Models() {
  const [params, setParams] = useSearchParams()
  const tab = Object.hasOwn(KINDS, params.get('tab')) ? params.get('tab') : 'training'
  return <div className="narrow">
    <div style={{ marginTop: 8 }}>
      <Segmented value={tab} onChange={v => setParams(v === 'training' ? {} : { tab: v }, { replace: true })}
        options={[{ value: 'training', label: t('Training') }, { value: 'diet', label: t('Nutrition') }, { value: 'forms', label: t('Questionnaires') }]} />
    </div>
    <ModelList key={tab} kind={KINDS[tab]} />
  </div>
}

function ModelList({ kind }) {
  const nav = useNavigate()
  const unit = useStore(s => s.S.unit) === 'lb' ? 'lb' : 'kg'
  // null while loading, 'failed' when the list could not be read, else the summaries.
  const [list, setList] = useState(null)
  // 'new', or the id of the model being renamed.
  const [editing, setEditing] = useState(null)
  const heading = useRef(null)
  const load = useCallback(async () => {
    try { setList(await kind.list()) } catch { setList(prev => (Array.isArray(prev) ? prev : 'failed')) }
  }, [kind])
  useEffect(() => { load() }, [load])
  // An editor just left saves on its way out: read the list again once that session is gone.
  useEffect(() => {
    const open = Array.isArray(list) ? list.filter(m => kind.open(m.id)).map(m => m.id) : []
    if (open.length) return kind.watch(() => { if (open.some(id => !kind.open(id))) load() })
  }, [list, load, kind])

  const create = async name => {
    const { model } = await kind.create(name, unit)
    nav(kind.path(model.id))
  }
  // The summaries carry no _rev: read the model first, and once more if it changed in between.
  // Edits a failed save left in the model's session go up first, or that session would meet a 409.
  const rename = async (m, name) => {
    await kind.whenSaved(m.id)
    const put = async () => kind.save(m.id, { name, _rev: (await kind.get(m.id)).model._rev })
    await put().catch(e => (e?.status === 409 ? put() : Promise.reject(e)))
    setEditing(null)
    load()
  }
  const remove = m => confirmSheet({
    title: t('Delete {0}?', m.name), confirmText: t('Delete model'), danger: true,
    onConfirm: async () => {
      try { await kind.remove(m.id); kind.drop(m.id) } catch (e) { useUI.getState().toast(sayOf(e)) }
      await load()
      heading.current?.focus()   // the row and its button are gone
    },
  })

  return <>
    <div className="row between" style={{ margin: '16px 0' }}>
      <h2 ref={heading} tabIndex={-1} style={{ margin: 0 }}>{t('Models')}</h2>
      <Button variant="primary" size="sm" icon="plus" onClick={() => setEditing('new')}>{t('New model')}</Button>
    </div>
    {editing === 'new' && <div className="card" style={{ marginBottom: 12 }}>
      {kind.create ? <NameForm onSubmit={create} onCancel={() => setEditing(null)} />
        : <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <Button size="sm" variant="primary" onClick={() => nav(kind.path('new?start=blank'))}>{t('Blank')}</Button>
          <Button size="sm" variant="primary" onClick={() => nav(kind.path('new?start=anamnesis'))}>{t('Anamnesis')}</Button>
          <Button size="sm" onClick={() => setEditing(null)}>{t('Cancel')}</Button>
        </div>}
    </div>}
    {list === null ? <div className="muted small">{t('Loading…')}</div>
      : list === 'failed' ? <div className="card" role="alert">
        <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load the models. Check your connection and try again.')}</div>
        <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
      </div>
      : !list.length ? <div className="card muted">{kind.none()}</div>
      : <ul className="card" style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label={t('Models')}>
        {list.map((m, i) => <li key={m.id} style={{ padding: '12px 14px', borderTop: i ? '1px solid var(--separator, rgba(128,128,128,.2))' : 'none' }}>
          {editing === m.id ? <NameForm initial={m.name} onSubmit={name => rename(m, name)} onCancel={() => setEditing(null)} />
            : <div className="row" style={{ gap: 10 }}>
              <div className="grow" {...tappable(() => nav(kind.path(m.id)))}>
                <div className="tt">{m.name}</div>
                <div className="small dim">{kind.counts(m)} · {dateOf(m.updated)}</div>
              </div>
              {kind.save && <button className="iconbtn" aria-label={t('Rename {0}', m.name)} onClick={() => setEditing(m.id)}><Icon name="pencil" /></button>}
              <button className="iconbtn" aria-label={t('Delete {0}', m.name)} onClick={() => remove(m)}><Icon name="trash" /></button>
            </div>}
        </li>)}
      </ul>}
  </>
}
