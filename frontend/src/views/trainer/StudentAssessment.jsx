// One physical assessment on the trainer's side: a draft in the form, saved by itself until it is concluded, then
// read, printed, deleted, or corrected on a copy that only Save sends and that leaving the page keeps. It reads the
// student's name and the trainer's own assessments, never the student's data, so it opens without it.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { assessmentDrafts, assessmentKey, changedText, correctionChanged, corrections, dropPhysical, goneChecks, goneText, isDraft, isGone, isUnconsented, lastWeights, sameContent, settled, unconsentedText } from '../../lib/assessment-draft.js'
import { concludeAssessment, deleteStudentAssessment, listStudentAssessments, saveAssessment } from '../../lib/assessments-api.js'
import { assessmentPrintHTML } from '../../lib/assessment-print.js'
import { customSuggestions } from '../../lib/assessment-tests.js'
import { contentOfRecord, hasContent, outOfRange, prefillOf, validContent, withoutPhysical } from '../../lib/assessments.js'
import { UnderPageContext } from '../../lib/draft-session.js'
import { t } from '../../lib/i18n.js'
import { closeAllThen } from '../../lib/nav.js'
import { printDocument } from '../../lib/print-doc.js'
import { listStudents } from '../../lib/trainer-api.js'
import { confirmSheet } from '../../sheets.jsx'
import AssessmentForm from '../../components/AssessmentForm.jsx'
import AssessmentView, { AssessmentResults } from '../../components/AssessmentView.jsx'
import { DraftState } from '../../components/DietEditor.jsx'
import { Button } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'

const toast = text => useUI.getState().toast(text)
// What the server said of a save or a conclusion that did not go through, a 404 apart.
const saveError = e => {
  const code = e?.data?.code
  if (code === 'date-taken') return t('There is already an assessment on this date.')
  if (code === 'bad-date' || code === 'bad-next-date') return t('Choose a valid date')
  if (code === 'no-values') return t('Fill in at least one item')
  if (isUnconsented(e)) return unconsentedText()
  return e?.status === 409 ? changedText() : t('Could not save. Try again.')
}
// Nothing in it, as far as can be told here: a server that keeps tests and posture and did not send them, for want of
// the student's consent, may have some stored, and answers for itself.
const isEmpty = content => ('tests' in content || !('nextDate' in content)) && !hasContent(content)
// → the marked field, its section open and the focus on it, or null
const showMarked = box => {
  const marked = box.querySelector('[aria-invalid="true"]')
  if (marked) { marked.closest('details').open = true; marked.focus() }
  return marked
}
// A tap on a button leaves the focus in the field on iPhone, and with it a date that has not gone out. Flushed, so
// what that date makes wrong is marked before anyone looks.
const leaveField = box => { if (box?.contains(document.activeElement)) flushSync(() => document.activeElement.blur()) }

// The ways off the page. `from` is set by the screen that opened this one, whose entry is then the one before.
function useLeave(sid) {
  const nav = useNavigate()
  const from = useLocation().state?.from
  const base = '/students/' + sid
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  return {
    home: from || base,
    leave: () => nav(from ? -1 : base),
    // From a question just answered: its own history entry goes first, or going back would only spend that.
    leaveSheet: () => (from ? closeAllThen(() => {}, () => nav(-1)) : nav(base)),
    // Once deleted. The page may have been left while the server answered.
    leaveDeleted: () => { if (!from) nav(base, { replace: true }); else if (alive.current) nav(-1) },
  }
}

export default function StudentAssessment() {
  const { sid, aid } = useParams()
  return <Assessment key={assessmentKey(sid, aid)} sid={sid} aid={aid} />
}

function Assessment({ sid, aid }) {
  const { home, leave, leaveDeleted } = useLeave(sid)
  const under = useContext(UnderPageContext)
  const base = '/students/' + sid
  const key = assessmentKey(sid, aid)
  // A value out of range, or a row half filled in, is not saved and goes with the page, which the arrow, a swipe or the system back can leave.
  const typed = useRef(null)   // what the editor has on screen
  const isUnder = useRef(under)
  isUnder.current = under
  useEffect(() => () => {
    if (!isUnder.current && typed.current && assessmentDrafts.has(key) && outOfRange(typed.current).length) toast(t('What is out of range or incomplete was not saved.'))
  }, [key])
  const over = useRef(false)   // deleted here, or already said to be gone
  // Every way of learning that the record is out of reach ends here. The draft goes with the editor, whose leaving
  // would send it once more; the correction after its form, whose date field writes to it on the way out.
  const gone = useCallback(mark => {
    flushSync(() => { assessmentDrafts.drop(key); mark() })
    corrections.delete(key)
    if (!over.current) toast(goneText())
    over.current = true
  }, [key])
  // null while loading or when the list cannot be read, 'gone' when the student is not on it.
  const [student, setStudent] = useState(null)
  useEffect(() => {
    listStudents().then(list => {
      const found = list.find(s => s.id === sid) || 'gone'
      if (found.status === 'active') setStudent(found)
      else gone(() => setStudent(found))
    }, () => {})
  }, [sid, gone])
  // This trainer's assessments of the student. null while loading, 'failed', or 'gone' when this one is not there.
  const [list, setList] = useState(null)
  // The editor is up for a draft, and for edits that did not go up last time, even with no connection.
  const [editing, setEditing] = useState(() => assessmentDrafts.has(key))
  const suggestions = useMemo(() => customSuggestions(Array.isArray(list) ? list.filter(a => a.id !== aid) : []), [list, aid])
  const find = all => Array.isArray(all) && all.find(a => a.id === aid)
  const read = useCallback(async () => {
    try {
      const { shared, assessments } = await listStudentAssessments(sid)
      return shared && assessments.some(a => a.id === aid) ? assessments : 'gone'
    } catch (e) { return isGone(e) ? 'gone' : 'failed' }
  }, [sid, aid])
  // → what was read
  const load = useCallback(async () => {
    const next = await read()
    if (next === 'gone') { gone(() => setList(next)); return next }
    setList(prev => (next === 'failed' && Array.isArray(prev) ? prev : next))
    const rec = find(next)
    if (rec && isDraft(rec)) setEditing(true)
    return next
  }, [read, gone])
  useEffect(() => { load() }, [load])
  // A 404 on a save: the record is read again before anything is dropped.
  const checking = useRef(null)
  const check = useCallback(() => (checking.current = load()), [load])
  useEffect(() => {
    goneChecks.set(key, check)
    return () => { if (goneChecks.get(key) === check) goneChecks.delete(key) }
  }, [key, check])
  const saveFailed = async e => {
    if (isGone(e)) check()
    if (await checking.current === 'gone') return
    // There is one toast: that tests and posture were not saved, just said, must not go unread.
    const text = saveError(e), said = useUI.getState().toastMsg
    toast(said === unconsentedText() && text !== said ? `${said} ${text}` : text)
  }

  if (student === 'gone') return under ? null : <Navigate to="/students" replace />
  if ((student && student.status !== 'active') || list === 'gone') return under ? null : <Navigate to={base} replace />

  // After a conflict. What was typed is dropped only once the server's copy can be read. → false when it cannot
  const reload = async () => {
    const next = await read()
    if (next === 'failed') { toast(t('Could not load')); return false }
    if (next === 'gone') { gone(() => setList(next)); return false }
    const rec = find(next)
    flushSync(() => { setList(next); setEditing(!!rec && isDraft(rec)) })
    assessmentDrafts.drop(key)
    return true
  }
  const keep = record => setList(all => (Array.isArray(all) ? all.map(a => (a.id === aid ? record : a)) : [record]))
  // The editor goes first: dropped while it is up, the session would be opened again.
  const concluded = record => {
    flushSync(() => { keep(record); setEditing(false) })
    assessmentDrafts.drop(key)
    toast(t('Assessment concluded'))
  }
  // → false after saying it could not be deleted
  const destroy = () => deleteStudentAssessment(sid, aid).then(() => (over.current = true), e => {
    if (isGone(e)) return (over.current = true)
    toast(t('Could not delete. Try again.'))
    return false
  })
  const remove = () => confirmSheet({
    title: t('Delete the assessment?'), message: t('The draft is deleted for good.'), confirmText: t('Delete'), danger: true,
    onConfirm: async () => {
      // Dropped before the editor goes, or its leaving would save what is left.
      flushSync(() => { assessmentDrafts.drop(key); setEditing(false) })
      if (await destroy()) leaveDeleted()
      else setEditing(true)
    },
  })

  const record = find(list)
  // No path while there is something to lose: an edge swipe must not preview a page the question may not go to.
  const header = (onBack = leave, dirty = false) => <div className="row" style={{ margin: '8px 0 16px', gap: 8 }}>
    <button type="button" className="iconbtn" data-back={dirty ? '' : home} onClick={onBack} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
    <div style={{ flex: 1, minWidth: 0 }}>
      <h2 style={{ margin: 0, overflowWrap: 'anywhere' }}>{student?.name}</h2>
      <div className="small dim">{t('Physical assessment')}</div>
    </div>
  </div>
  return <div className="narrow">
    {!editing && record && !isDraft(record)
      ? <Concluded sid={sid} aid={aid} record={record} owner={student?.name} header={header} onSaved={keep} onFailed={saveFailed} load={load} reload={reload}
        destroy={destroy} suggestions={suggestions} />
      : <>
        {header()}
        {editing ? <Editor sid={sid} aid={aid} typed={typed} suggestions={suggestions} lastKg={lastWeights.get(sid) ?? prefillOf(null, Array.isArray(list) ? list : []).lastKg}
          onFailed={saveFailed} load={load} reload={reload} onConcluded={concluded} onDelete={remove} />
          : list === 'failed' ? <div className="card" role="alert">
            <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load the assessment. Check your connection and try again.')}</div>
            <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
          </div>
          : <div className="dim small" role="status">{t('Loading…')}</div>}
      </>}
  </div>
}

function Concluded({ sid, aid, record, owner, header, onSaved, onFailed, load, reload, destroy, suggestions }) {
  const { leave, leaveSheet, leaveDeleted } = useLeave(sid)
  const unit = useStore(s => s.S.unit)
  const key = assessmentKey(sid, aid)
  // The correction under way, else null, as `corrections` keeps it.
  const [copy, setCopy] = useState(() => corrections.get(key) ?? null)
  const latest = useRef(copy)   // the same, read right after the blur that changes it
  const put = next => {
    latest.current = next
    setCopy(next)
    if (next) corrections.set(key, next)
    else corrections.delete(key)
  }
  const [saving, setSaving] = useState(false)
  const locked = useRef(false)
  const box = useRef(null)

  const correct = () => put({ from: record, content: contentOfRecord(record), lost: [] })
  // Ignored once the copy is closed: the date field still gives its text on the way out.
  const change = content => { if (!locked.current && latest.current) put({ ...latest.current, content }) }
  const changed = () => !!latest.current && correctionChanged(latest.current)

  // A try is in `lost` from before it goes out, as the page may be left meanwhile, until it is surely not stored.
  // A 409 that holds one is that try, its answer lost: send again over it, if its revision is another, or this
  // would not end.
  const send = (content, rev, lost) => {
    const tried = JSON.stringify(content)
    lost.push(tried)
    return settled(saveAssessment(sid, aid, content, rev), content, true).catch(e => {
      if ([400, 404, 409].includes(e?.status)) lost.splice(lost.lastIndexOf(tried), 1)
      const theirs = e?.status === 409 && e.data?.assessment
      if (theirs && theirs._rev !== rev && lost.some(out => sameContent(theirs, JSON.parse(out)))) return send(content, theirs._rev, lost)
      throw e
    })
  }
  const save = async () => {
    if (locked.current) return
    leaveField(box.current)
    if (showMarked(box.current)) return toast(t('Correct the marked fields first.'))
    const sent = latest.current
    const content = validContent(sent.content)
    if (isEmpty(content)) return toast(t('Fill in at least one item'))
    // Sent with nothing changed it would still say the record was changed.
    if (!sent.lost.length && JSON.stringify(content) === JSON.stringify(validContent(sent.from))) return put(null)
    // Not what was typed on coming back to this page while the save was still out.
    corrections.set(key, sent)   // the answer to a save sent before the page was left may have put another there
    const close = () => { if ((corrections.get(key) ?? sent) === sent) put(null) }
    locked.current = true
    setSaving(true)
    try {
      onSaved(await send(content, sent.from._rev, sent.lost))
      close()
    } catch (e) {
      // The correction as it is now, which the page may have been left and opened again to go on with. Not one begun
      // since from a newer record.
      const kept = corrections.get(key)
      const now = kept?.from._rev === sent.from._rev ? kept : null
      if (e?.status === 409) {
        // What was typed stays for the trainer to look at until Reload.
        if (e.data?.assessment) onSaved(e.data.assessment)
        if (now) put({ ...now, conflict: true })
      } else if (isUnconsented(e)) {
        // Out of the record too, or their absence would count as a change and a new correction would bring them back.
        onSaved(withoutPhysical(record))
        if (now) put({ ...now, from: withoutPhysical(now.from), content: withoutPhysical(now.content) })
      }
      await onFailed(e)
    }
    locked.current = false
    setSaving(false)
  }
  // Only the copy in conflict: Cancel and Correct may have begun another before the answer.
  const takeTheirs = async () => { if (await reload() && corrections.get(key)?.conflict) put(null) }
  // After a lost answer the server may hold what is being dropped here, and after a conflict another record: it is
  // read again.
  const cancel = () => {
    const { lost, conflict } = latest.current
    put(null)
    if (lost.length || conflict) load()
  }

  const back = () => {
    if (locked.current) return
    leaveField(box.current)
    if (!changed() && !box.current?.querySelector('[aria-invalid="true"]')) { put(null); return leave() }
    confirmSheet({
      title: t('Discard changes?'), message: t('What you typed and did not save will be lost.'), confirmText: t('Discard'), danger: true,
      onConfirm: () => { put(null); leaveSheet() },
    })
  }
  const remove = () => confirmSheet({
    title: t('Delete the assessment?'), message: t('It is deleted for good, for the student too.'), confirmText: t('Delete'), danger: true,
    onConfirm: async () => { if (await destroy()) leaveDeleted() },
  })
  const print = () => printDocument(assessmentPrintHTML(record, { owner, unit }), t('Physical assessment'))

  return <>
    {header(back, changed())}
    {copy ? <>
      {copy.conflict && <DraftState draft={{ status: 'conflict', reload: takeTheirs }} changedText={changedText()} />}
      <fieldset ref={box} disabled={saving} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <AssessmentForm content={copy.content} onChange={change} unit={unit} suggestions={suggestions} />
      </fieldset>
      <AssessmentResults content={copy.content} unit={unit} />
      <Button variant="primary" disabled={saving || !!copy.conflict} onClick={save}>{t('Save')}</Button>
      <Button variant="ghost" disabled={saving} style={{ marginTop: 8 }} onClick={cancel}>{t('Cancel')}</Button>
    </> : <>
      <AssessmentView record={record} unit={unit} />
      {/* Whether or not some are stored, which is not told here: a record left almost empty must not look like lost data. */}
      {'nextDate' in record && !('tests' in record) && <div className="card small">{t('Tests and posture need the student to accept the new text in My trainer.')}</div>}
      <Button variant="primary" onClick={correct}>{t('Correct')}</Button>
      <Button icon="download" style={{ marginTop: 8 }} onClick={print}>{t('Create PDF')}</Button>
      <Button variant="danger" style={{ marginTop: 8 }} onClick={remove}>{t('Delete')}</Button>
    </>}
  </>
}

function Editor({ sid, aid, typed, suggestions, lastKg, onFailed, load, reload, onConcluded, onDelete }) {
  const key = assessmentKey(sid, aid)
  const unit = useStore(s => s.S.unit)
  const draft = assessmentDrafts.use(key)
  const { plan } = draft
  const latest = useRef(plan)
  if (plan) latest.current = typed.current = plan
  // Tests and posture were here and were taken out, for want of the student's consent: said for as long as the page is open.
  const had = useRef(false)
  had.current = !!plan && (had.current || 'tests' in plan)
  const dropped = had.current && !('tests' in plan)
  const box = useRef(null)
  const moving = useRef(null)   // the new date on its way: a promise of whether it was taken
  const locked = useRef(false)
  const [concluding, setConcluding] = useState(false)

  // Without the session the draft was dropped, and what there was to say has been said.
  const failed = async e => { if (isGone(e) || assessmentDrafts.has(key)) await onFailed(e) }

  // Not with the other fields: a date the server refuses would hold back every save after it.
  const moveDate = date => {
    if (!assessmentDrafts.has(key)) return undefined   // deleted or reloaded: the form is on its way out
    const sent = assessmentDrafts.run(key, async rev => {
      let before = latest.current
      const send = () => {
        const content = validContent({ ...before, date })
        return settled(saveAssessment(sid, aid, content, rev), content, false)
      }
      const { _rev } = await send().catch(e => {
        if (!dropPhysical(e, key)) throw e
        before = withoutPhysical(before)   // no longer the plan on screen: the date goes in as an edit, below
        return send()
      })
      // run() takes a returned plan as saved. With something typed meanwhile the date goes in as an edit, and all of it up.
      if (latest.current === before) return { rev: _rev, plan: { ...before, date } }
      draft.change(p => ({ ...p, date }))
      return { rev: _rev }
    })
    const task = moving.current = sent.then(() => true, () => false).finally(() => { if (moving.current === task) moving.current = null })
    return sent.catch(async e => {
      await failed(e)
      // A date the server refused: the field goes back to the one it has.
      if (e?.data?.code !== 'date-taken' && e?.data?.code !== 'bad-date') throw e
    })
  }
  const change = next => {
    if (locked.current) return undefined
    return next.date === plan.date ? draft.change(() => next) : moveDate(next.date)
  }

  // → the record, or null after saying why not
  const tryConclude = async () => {
    const had = 'tests' in latest.current
    if (await moving.current === false) return null
    // Taken out by the save of the date, which said so: the trainer sees it before concluding.
    if (had && !('tests' in latest.current)) return null
    if (box.current.querySelector('[aria-invalid="true"]')) { toast(t('Correct the marked fields first.')); return { marked: true } }
    const content = validContent(latest.current)
    if (isEmpty(content)) { toast(t('Fill in at least one item')); return null }
    try {
      return await assessmentDrafts.run(key, async rev => {
        const record = await settled(concludeAssessment(sid, aid, content, rev), content, true)
        return { rev: record._rev, record }
      })
    } catch (e) {
      if (!dropPhysical(e, key)) await failed(e)
      return null
    }
  }
  const conclude = async () => {
    if (locked.current) return
    leaveField(box.current)
    // What is typed from here on would be saved into a concluded assessment.
    locked.current = true
    flushSync(() => setConcluding(true))
    const { record, marked } = await tryConclude() || {}
    if (record) return onConcluded(record)
    locked.current = false
    flushSync(() => setConcluding(false))
    if (marked) showMarked(box.current)
  }

  // Trying again reads the list too: the assessment may be gone, or the student no longer allows it.
  const retry = async () => {
    if (draft.status === 'unsaved') { draft.retry(); load() } else if (await reload()) draft.retry()
  }
  return <>
    <DraftState draft={{ ...draft, retry, reload }} changedText={changedText()} loadFailed={t('Could not load the assessment. Check your connection and try again.')} />
    {plan && <>
      <fieldset ref={box} disabled={concluding} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <AssessmentForm content={plan} onChange={change} unit={unit} weightHint={lastKg} suggestions={suggestions} notice={dropped && unconsentedText()} />
      </fieldset>
      <AssessmentResults content={plan} unit={unit} />
      <Button variant="primary" disabled={concluding} onClick={conclude}>{t('Conclude')}</Button>
      <Button variant="danger" disabled={concluding} style={{ marginTop: 8 }} onClick={onDelete}>{t('Delete')}</Button>
    </>}
  </>
}
