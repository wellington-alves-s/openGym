// A trainer's questionnaire template: its name and questions, saved with the button. 'new' starts blank or from the
// anamnesis and exists on the server only after the first Save. Unsaved changes stay in lib/form-drafts.js.
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useUI } from '../../store/useUI.js'
import { t } from '../../lib/i18n.js'
import { uid } from '../../lib/format.js'
import { FORM_LIMITS as L, modelError, questionTypes, starterModel } from '../../lib/forms.js'
import { createFormModel, getFormModel, saveFormModel } from '../../lib/forms-api.js'
import { draftKey, formDrafts, formSaves, startSave } from '../../lib/form-drafts.js'
import { confirmSheet } from '../../sheets.jsx'
import { Button, Row, SelectRow, Switch, TextArea, TextField } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'

// A field inside a card, which has the field's own background colour.
const inCard = { background: 'var(--surface-2)' }
const isChoice = q => q.type === 'single' || q.type === 'multi'
const docOf = m => ({ name: m.name, questions: m.questions, _rev: m._rev })

// What goes to the server: options are kept as the lines typed, and trimmed only here.
const bodyOf = doc => ({
  name: doc.name.trim(),
  questions: doc.questions.map(q => ({ id: q.id, type: q.type, label: q.label.trim(), required: !!q.required,
    ...(isChoice(q) && { options: (q.options || []).map(o => o.trim()).filter(Boolean) }) }))
})

function errorText(body) {
  const code = modelError(body)
  if (!code) return null
  if (code === 'bad-name') return t('Enter a name')
  if (code === 'no-questions') return t('Add at least one question.')
  if (code === 'too-many-questions') return t('A questionnaire takes up to {0} questions.', L.questions)
  const n = body.questions.findIndex(q => modelError({ name: 'x', questions: [q] })) + 1
  const why = code === 'bad-options' ? t('A choice question needs {0} to {1} different options.', L.minOptions, L.maxOptions) : t('Write the question text.')
  return n ? t('Question {0}: {1}', n, why) : why
}

export default function FormModel() {
  const { mid } = useParams()
  const [params] = useSearchParams()
  const start = params.get('start') === 'anamnesis' ? 'anamnesis' : 'blank'
  const key = draftKey(mid === 'new' ? 'new:' + start : mid)
  return <Editor key={key} draft={key} mid={mid} start={start} />
}

function Editor({ draft, mid, start }) {
  const nav = useNavigate()
  const isNew = mid === 'new'
  const [doc, setDoc] = useState(() => formDrafts.get(draft) || (!isNew ? null : start === 'anamnesis' ? starterModel() : { name: '', questions: [] }))
  const [failed, setFailed] = useState(false)
  const [err, setErr] = useState(null)
  const [theirs, setTheirs] = useState(null)   // the saved model, after a 409
  const [pending] = useState(() => formSaves.get(draft))   // read once: it may settle before the effect runs
  const [saving, setSaving] = useState(!!pending)
  const shown = useRef(false)
  const latest = useRef(doc)
  latest.current = doc
  const dirty = formDrafts.has(draft)

  const show = next => { latest.current = next; setDoc(next) }
  const load = () => {
    setFailed(false)
    getFormModel(mid).then(r => show(docOf(r.model)), () => setFailed(true))
  }
  // The editor on screen takes a save's result, whether or not it is the one that asked.
  const follow = save => save.then(({ model, typed }) => {
    if (!shown.current) return
    // The first save changes the address, and the screen for it reads the model again. Save stays off until it goes.
    if (isNew) return nav('/form-models/' + model.id, { replace: true })
    setSaving(false)
    show(typed || docOf(model))
  }, e => {
    if (!shown.current) return
    setSaving(false)
    if (e?.status === 409 && e.data?.model) {
      if (latest.current) setTheirs(e.data.model)
      else show(docOf(e.data.model))   // nothing on screen to lose
    } else if (!latest.current) load()
  })
  useEffect(() => {
    if (pending) follow(pending)
    else if (!latest.current) load()
  }, [])
  useEffect(() => { shown.current = true; return () => { shown.current = false } }, [])

  const change = fn => {
    if (!shown.current) return   // a sheet opened here can outlive the editor
    const next = fn(latest.current)
    formDrafts.set(draft, next)
    show(next)
    setErr(null)
  }
  const setQuestions = fn => change(d => ({ ...d, questions: fn(d.questions) }))
  const patch = (id, p) => setQuestions(list => list.map(q => (q.id === id ? { ...q, ...p } : q)))
  const move = (i, by) => setQuestions(list => { const out = [...list]; const [q] = out.splice(i, 1); out.splice(i + by, 0, q); return out })
  const remove = (q, name) => {
    const gone = () => setQuestions(list => list.filter(x => x.id !== q.id))
    if (!q.label.trim() && !q.options?.some(o => o.trim())) return gone()
    confirmSheet({ title: t('Delete {0}?', name), confirmText: t('Delete'), danger: true, onConfirm: gone })
  }
  const add = () => setQuestions(list => [...list, { id: uid(), type: 'text', label: '', required: false }])

  const save = () => {
    if (formSaves.has(draft)) return
    const body = bodyOf(latest.current)
    const wrong = errorText(body)
    if (wrong) { setErr(wrong); return }
    setErr(null); setSaving(true)
    const _rev = latest.current._rev
    const out = startSave(draft, () => (isNew ? createFormModel(body) : saveFormModel(mid, { ...body, _rev })))
    follow(out)
    // Said by the editor that asked, gone or not: or nobody would know how it went.
    out.then(() => useUI.getState().toast(t('Saved')), e => {
      if (!shown.current) useUI.getState().toast(e?.status === 409 ? t('The model changed somewhere else') : t('Could not save. Try again.'))
      else if (!(e?.status === 409 && e.data?.model)) setErr(e?.data?.code === 'too-many-models' ? t('You can keep up to {0} questionnaires. Delete one to make room.', L.models) : t('Could not save. Try again.'))
    })
  }
  // The same loss as the back arrow's, so it asks the same way.
  const discard = then => confirmSheet({
    title: t('Discard changes?'), message: t('What you typed and did not save will be lost.'), confirmText: t('Discard'), danger: true,
    onConfirm: () => { formDrafts.delete(draft); then() }
  })
  const adopt = () => { if (shown.current) { show(docOf(theirs)); setTheirs(null) } }
  const reload = () => (formDrafts.has(draft) ? discard(adopt) : adopt())

  const leave = () => nav('/models?tab=forms')
  const back = () => (dirty ? discard(leave) : leave())

  return <div className="narrow">
    <div className="row" style={{ margin: '8px 0 16px', gap: 8 }}>
      {/* No path while dirty: an edge swipe must not preview a page the confirm may not go to. */}
      <button type="button" className="iconbtn" data-back={dirty ? '' : '/models'} onClick={back} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <h2 style={{ margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>{t('Questionnaire')}</h2>
    </div>
    {!doc ? (failed
      ? <div className="card" role="alert">
        <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load the model. Check your connection and try again.')}</div>
        <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
      </div>
      : <div className="dim small" role="status">{t('Loading…')}</div>)
      : <>
        <TextField aria-label={t('Questionnaire name')} placeholder={t('Questionnaire name')} autoComplete="off" maxLength={L.name}
          value={doc.name} onChange={e => change(d => ({ ...d, name: e.target.value }))} />
        {doc.questions.map((q, i) => {
          const name = t('Question {0}', i + 1)
          return <div className="card" key={q.id} style={{ marginTop: 12 }}>
            <div className="row" style={{ gap: 6, marginBottom: 8 }}>
              <h3 style={{ margin: 0, flex: 1, minWidth: 0 }}>{name}</h3>
              <button type="button" className="iconbtn" aria-label={t('Move {0} up', name)} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="chevronUp" /></button>
              <button type="button" className="iconbtn" aria-label={t('Move {0} down', name)} disabled={i === doc.questions.length - 1} onClick={() => move(i, 1)}><Icon name="chevronDown" /></button>
              <button type="button" className="iconbtn" aria-label={t('Delete {0}', name)} onClick={() => remove(q, name)}><Icon name="trash" /></button>
            </div>
            <TextArea aria-label={t('Question text')} placeholder={t('Question text')} rows={2} maxLength={L.label} style={{ ...inCard, minHeight: 0 }}
              value={q.label} onChange={e => patch(q.id, { label: e.target.value.replace(/\n/g, ' ') })} />
            <div className="sect-b" style={{ ...inCard, marginTop: 8 }}>
              <SelectRow title={t('Answer type')} value={q.type} options={questionTypes()} onChange={type => patch(q.id, { type })} />
              <Row title={t('Required')}>
                <Switch aria-label={`${t('Required')}: ${name}`} checked={q.required} onChange={required => patch(q.id, { required })} />
              </Row>
            </div>
            {isChoice(q) && <TextArea aria-label={t('Options, one per line')} placeholder={t('Options, one per line')} rows={4} style={{ ...inCard, marginTop: 8 }}
              value={(q.options || []).join('\n')} onChange={e => patch(q.id, { options: e.target.value.split('\n').map(o => o.slice(0, L.option)) })} />}
          </div>
        })}
        <Button icon="plus" style={{ marginTop: 12 }} disabled={doc.questions.length >= L.questions} onClick={add}>{t('Add question')}</Button>
        {theirs && <div className="card" role="alert" style={{ marginTop: 12 }}>
          <div className="small muted" style={{ marginBottom: 10 }}>{t('The model changed somewhere else')}</div>
          <Button size="sm" icon="reset" onClick={reload}>{t('Reload')}</Button>
        </div>}
        {err && <div className="small" role="alert" style={{ marginTop: 12, color: 'var(--danger, #ff453a)' }}>{err}</div>}
        <Button variant="primary" style={{ marginTop: 12 }} disabled={saving} onClick={save}>{t('Save')}</Button>
      </>}
  </div>
}
