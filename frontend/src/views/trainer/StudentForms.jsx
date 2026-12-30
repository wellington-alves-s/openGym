// The Assessments card on a student's page: what was asked of them, to send another, cancel one not yet
// answered or read one that was, and their physical assessments (PhysicalAssessments). A student who has not
// joined has none of it. `view`: the student's data (lib/student-view.js), absent while it is not read.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { t, tn } from '../../lib/i18n.js'
import { FORM_LIMITS } from '../../lib/forms.js'
import { askForm, cancelForm, listFormModels, listStudentForms } from '../../lib/forms-api.js'
import { closeThenNav } from '../../lib/nav.js'
import { tappable } from '../../lib/use-sheet-keyboard.js'
import { confirmSheet } from '../../sheets.jsx'
import { Button } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import ModelPickerSheet from '../../components/ModelPickerSheet.jsx'
import { formAnswersSheet } from '../../components/FormAnswers.jsx'
import { dateOf } from '../../components/VersionsSheet.jsx'
import PhysicalAssessments from './PhysicalAssessments.jsx'

const errorText = e => {
  // The student deleted it, the template is gone or the link ended: trying again would not help.
  if (e?.status === 404) return t('This questionnaire is no longer available.')
  const code = e?.data?.code
  if (code === 'too-many-pending') return t('This student already has {0} questionnaires to answer. Cancel one to send another.', FORM_LIMITS.pending)
  if (code === 'too-many-forms') return t('You can send up to {0} questionnaires to one student.', FORM_LIMITS.records)
  if (code === 'already-sent') return t('The student already sent the answers.')
  return t('Could not save. Try again.')
}

export default function StudentForms({ student, view }) {
  const sid = student.id
  const joined = student.status === 'active'
  // null while loading, 'failed', else the server's list, newest first.
  const [forms, setForms] = useState(null)
  const asking = useRef(false)
  const [busy, setBusy] = useState(false)
  const heading = useRef(null)
  const load = useCallback(async () => {
    if (!joined) return
    try { setForms(await listStudentForms(sid)) } catch (e) {
      // A 404 on reading again: the link ended, and the old rows go with it.
      setForms(prev => (!Array.isArray(prev) ? 'failed' : e?.status === 404 ? [] : prev))
    }
  }, [sid, joined])
  useEffect(() => { load() }, [load])

  if (!joined || forms === null) return null
  // The list is read again whatever the answer was: a lost one may still have made or cancelled it.
  const run = async (fn, done) => {
    try { await fn(); if (done) useUI.getState().toast(done) } catch (e) { useUI.getState().toast(errorText(e)) }
    await load()
  }
  const ask = async modelId => {
    if (asking.current) return
    asking.current = true; setBusy(true)
    await run(() => askForm(sid, modelId), t('Questionnaire sent'))
    asking.current = false; setBusy(false)
  }
  // Not while one is going up: a second pick would be dropped without a word.
  const send = () => asking.current || useUI.getState().openSheet(close => <ModelPickerSheet close={close} onPick={ask}
    list={listFormModels} get={async id => ({ model: { id } })} read={model => model.id}
    title={t('Send questionnaire')} counts={m => tn('{0} question', '{0} questions', m.questions)}
    empty={<>
      <div style={{ marginBottom: 10 }}>{t('No questionnaires yet. Make one in Models to send it.')}</div>
      <Button size="sm" onClick={() => closeThenNav(close, '/models?tab=forms')}>{t('Models')}</Button>
    </>} />)
  const cancel = f => confirmSheet({
    title: t('Cancel the request?'), message: t('Your student will no longer be asked to answer it.'),
    confirmText: t('Cancel request'), cancelText: t('Close'), danger: true,
    onConfirm: async () => {
      await run(() => cancelForm(sid, f.id))
      heading.current?.focus()   // the row's button is gone
    },
  })

  // The physical assessments stay in one place: trying the questionnaires again must not mount them anew.
  return <div className="card">
    {forms === 'failed' ? <div role="alert">
      <strong>{t('Assessments')}</strong>
      <div className="small muted" style={{ margin: '4px 0 10px' }}>{t('Could not load')}</div>
      <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
    </div> : <>
      <strong ref={heading} tabIndex={-1}>{t('Assessments')}</strong>
      {!!forms.length && <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
        {forms.map(f => {
          const sent = f.status === 'sent'
          return <li key={f.id} style={{ padding: '8px 0' }}>
            <div className="row" {...(sent ? tappable(() => formAnswersSheet(sid, f.id, student.name)) : {})}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="tt" style={{ overflowWrap: 'anywhere' }}>{f.name}</div>
                <div className="small dim">{sent ? t('Answered {0}', dateOf(f.sentAt)) : t('Asked {0}', dateOf(f.askedAt))}</div>
                {!sent && !!f.withdrawnAt && <div className="small dim">{t('The student withdrew the answers')}</div>}
              </div>
              {sent ? <Icon name="chevronRight" className="chev" />
                : <Button size="sm" style={{ flex: 'none' }} aria-label={t('Cancel request') + ': ' + f.name} onClick={() => cancel(f)}>{t('Cancel request')}</Button>}
            </div>
          </li>
        })}
      </ul>}
      <div style={{ marginTop: 12 }}>
        <Button size="sm" variant="primary" aria-disabled={busy} onClick={send}>{t('Send questionnaire')}</Button>
      </div>
    </>}
    <PhysicalAssessments sid={sid} view={view} />
  </div>
}
