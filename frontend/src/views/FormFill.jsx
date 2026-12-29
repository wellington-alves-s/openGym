// One questionnaire of the student's: the fields while it waits for an answer and their trainer can take it, else
// only reading. Answers are health data: held in memory alone, never in useStore, a file or a URL.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { FORM_LIMITS as L, answersFrom, missingOf, valuesFrom } from '../lib/forms.js'
import { deleteForm, myForm, saveFormDraft, sendForm, withdrawForm } from '../lib/forms-api.js'
import { confirmSheet } from '../sheets.jsx'
import { Button, TextArea, TextField } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { AnswersList } from '../components/FormAnswers.jsx'
import { statusText } from './Forms.jsx'

// What the server has not confirmed yet, by `uid:fid`: the fields as typed, so it survives leaving the screen.
const drafts = new Map()
// The screen showing each one, to say how its save went.
const screens = new Map()
// The send, withdraw or delete under way for each: a screen opened meanwhile waits for it before reading.
const pending = new Map()
const SAVE_AFTER = 1000
const STOPS = ['gone', 'cancelled', 'not-linked', 'already-sent']

const userId = () => useStore.getState().user?.id
const offline = e => !e?.status || e.status >= 500
// Why nothing more can be written to it, or null.
const stopOf = e => {
  const code = e?.data?.code
  return STOPS.includes(code) ? code : e?.status === 404 ? 'gone' : null
}
const messageOf = status => ({
  gone: t('This questionnaire is no longer available.'),
  cancelled: t('Your trainer cancelled this request'),
  'not-linked': t('Can no longer be sent'),
  'already-sent': t('Already sent from another device'),
  offline: t('Not saved yet. Check your connection.'),
  failed: t('Could not save. Try again.')
})[status]

// On the screen, or as a toast once there is none: or nobody would know.
function tell(key, status) {
  const show = screens.get(key)
  if (show) show(status)
  else if (messageOf(status)) useUI.getState().toast(messageOf(status))
}

function edit(uid, fid, questions, values) {
  const key = uid + ':' + fid
  const d = drafts.get(key) || { key, uid, fid, questions }
  drafts.set(key, d)
  d.values = values
  clearTimeout(d.timer)
  d.timer = setTimeout(() => flush(d), SAVE_AFTER)
}

// One save in the air for each at most. `held` is set while a send or a delete is under way.
function flush(d) {
  clearTimeout(d.timer)
  d.timer = null
  // Another account's session must never carry these.
  if (drafts.get(d.key) !== d || d.flight || d.held || d.values === d.refused || userId() !== d.uid) return
  const values = d.values
  const { answers, invalid } = answersFrom(d.questions, values)
  d.flight = saveFormDraft(d.fid, answers).then(
    () => {
      d.flight = null
      if (drafts.get(d.key) !== d) return
      if (d.values !== values) { if (!d.timer) flush(d); return }
      // A value that could not go is not confirmed: it stays here.
      if (!invalid.length) drafts.delete(d.key)
      else d.saved = values
      tell(d.key, invalid.length ? null : 'saved')
    },
    e => {
      d.flight = null
      if (drafts.get(d.key) !== d || d.held || userId() !== d.uid) return
      const stop = stopOf(e)
      // With nobody on the screen the text is kept, unsent, for the next one to say what became of it.
      if (stop) { clearTimeout(d.timer); if (screens.has(d.key)) drafts.delete(d.key); else d.refused = d.values }
      else if (e?.data?.code === 'bad-answers') d.refused = values
      tell(d.key, stop || (offline(e) ? 'offline' : 'failed'))
      // A change made while it was out, its timer already spent.
      if (!stop && d.values !== values && !d.timer) flush(d)
    }
  )
}

// Holds the draft's saves back and waits for the one in the air.
async function hold(key) {
  const d = drafts.get(key)
  if (!d) return null
  clearTimeout(d.timer)
  d.timer = null
  d.held = true
  await d.flight
  return d
}
const release = d => { if (d) { d.held = false; flush(d) } }

// A save that failed is tried again once the connection or the page is back, as DiarySync does. Not one that was
// saved (a number that is not one keeps its draft), nor one whose send, withdraw or delete is under way; flush holds
// back the rest. Sent again it could overwrite what was typed since on another device.
function retry() { for (const d of drafts.values()) if (d.values !== d.saved && !pending.has(d.key)) flush(d) }
if (typeof window !== 'undefined') {
  window.addEventListener('online', retry)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retry() })
}

// Whether the fields hold something the server's record does not.
function unsent(d, record) {
  const { answers, invalid } = answersFrom(d.questions, d.values)
  const shown = a => JSON.stringify(valuesFrom(d.questions, a))
  return invalid.length > 0 || shown(answers) !== shown(record)
}

const fieldStyle = { background: 'var(--surface-2)' }
const red = { color: 'var(--red)' }

function Chips({ label, options, isOn, onPick }) {
  return <div className="row" role="group" aria-label={label} style={{ flexWrap: 'wrap', gap: 8 }}>
    {options.map(([value, text]) => <button key={String(value)} type="button" className={'chip nocap' + (isOn(value) ? ' on' : '')}
      style={isOn(value) ? null : fieldStyle} aria-pressed={isOn(value)} onClick={() => onPick(value)}>{text}</button>)}
  </div>
}

function Field({ q, value, wrong, onChange }) {
  const common = { 'aria-label': q.label, 'aria-invalid': wrong ? true : undefined, style: fieldStyle }
  const type = e => onChange(e.target.value)
  if (q.type === 'text') return <TextArea {...common} rows={3} maxLength={L.text} value={value} onChange={type} />
  if (q.type === 'number') return <TextField {...common} inputMode="decimal" autoComplete="off" maxLength={20} value={value} onChange={type} />
  if (q.type === 'date') return <input {...common} className="field" type="date" max="9999-12-31" value={value} onChange={type} />
  if (q.type === 'yesno') return <>
    {/* A second tap takes the answer back. */}
    <Chips label={q.label} options={[[true, t('Yes')], [false, t('No')]]} isOn={v => value.yes === v}
      onPick={v => onChange({ ...value, yes: value.yes === v ? null : v })} />
    {value.yes === true && <TextArea aria-label={t('Details (optional)')} placeholder={t('Details (optional)')} rows={2} maxLength={L.detail}
      style={{ ...fieldStyle, marginTop: 8 }} value={value.detail} onChange={e => onChange({ ...value, detail: e.target.value })} />}
  </>
  const multi = q.type === 'multi'
  const isOn = o => (multi ? value.includes(o) : value === o)
  return <Chips label={q.label} options={q.options.map(o => [o, o])} isOn={isOn}
    onPick={o => onChange(multi ? q.options.filter(x => (x === o ? !isOn(o) : value.includes(x))) : isOn(o) ? '' : o)} />
}

function Fill({ uid, fid }) {
  const nav = useNavigate()
  // Set by the list and by Home's notice, whose entry is then the one before. A notification has neither.
  const from = useLocation().state?.from
  const key = uid + ':' + fid
  // Taken now, not when the GET answers: a save still going up may confirm and drop it before then, and the
  // GET's answer be the older one.
  const [values, setValues] = useState(() => drafts.get(key)?.values ?? null)
  // null while loading, 'failed', 'gone', else { form, trainerName }.
  const [doc, setDoc] = useState(null)
  const [status, setStatus] = useState(null)
  const [tried, setTried] = useState(false)
  const [sending, setSending] = useState(false)
  // Typed text was dropped, as nothing more can be written to it.
  const [lost, setLost] = useState(false)
  const alive = useRef(true)
  const sent = useRef(false)   // so a second confirmation left open sends nothing
  const box = useRef(null)

  const load = useCallback(async () => {
    setDoc(null)
    const under = pending.get(key)
    if (under) { await under; if (!alive.current) return }
    myForm(fid).then(({ form, trainerName }) => {
      if (!alive.current) return
      setDoc({ form, trainerName })
      sent.current = form.status === 'sent'
      if (form.status === 'pending' && trainerName) {
        setValues(v => v ?? valuesFrom(form.questions, form.answers))
        const d = drafts.get(key)
        if (d) {
          flush(d)
          // Refused while nobody was here: it goes again only once it is changed.
          if (d.values === d.refused) setStatus('failed')
        }
      } else {   // nothing can be written to it any more
        const d = drafts.get(key)
        if (d && unsent(d, form.answers)) setLost(true)
        drafts.delete(key)
      }
    }, e => {
      // Left already: the save on its way out still has the draft, and says how it went.
      if (!alive.current) return
      if (e?.status === 404 && drafts.delete(key)) setLost(true)
      setDoc(e?.status === 404 ? 'gone' : 'failed')
    })
  }, [fid, key])

  useEffect(() => {
    alive.current = true
    screens.set(key, setStatus)
    load()
    return () => {
      alive.current = false
      screens.delete(key)
      const d = drafts.get(key)
      if (d) flush(d)
    }
  }, [key, load])

  const toast = message => useUI.getState().toast(message)
  const leave = () => nav(from ? -1 : '/forms')
  const merge = patch => setDoc(d => ({ ...d, form: { ...d.form, ...patch } }))

  // For a confirm sheet, which can outlive this screen and be confirmed twice.
  const once = fn => async () => {
    if (pending.has(key) || !alive.current || userId() !== uid) return
    const run = fn()
    pending.set(key, run.catch(() => {}).finally(() => pending.delete(key)))
    await run
  }

  const ready = doc && typeof doc === 'object' ? doc : null
  const form = ready?.form
  const trainerName = ready?.trainerName
  const open = form?.status === 'pending' && !!trainerName && !!values
  const stopped = STOPS.includes(status)

  const change = (id, value) => {
    const next = { ...values, [id]: value }
    setValues(next)
    if (stopped) return
    if (status === 'saved') setStatus(null)
    edit(uid, fid, form.questions, next)
  }

  const typed = open ? answersFrom(form.questions, values) : { answers: {}, invalid: [] }
  const missing = open && tried ? missingOf(form.questions, typed.answers) : []

  const send = answers => once(async () => {
    if (sent.current) return
    setSending(true)
    const d = await hold(key)
    try {
      if (userId() !== uid) { release(d); return }
      const done = await sendForm(fid, answers)
      sent.current = true
      drafts.delete(key)
      toast(t('Answers sent'))
      merge({ ...done.form, answers })
    } catch (e) {
      const stop = stopOf(e)
      if (stop) { drafts.delete(key); tell(key, stop); return }
      // No answer: it may have gone through all the same.
      const now = offline(e) && userId() === uid ? await myForm(fid).catch(() => null) : null
      if (now?.form.status === 'sent') { sent.current = true; drafts.delete(key); setDoc(now); return }
      toast(t('Could not send. Try again.'))
      release(d)
    } finally { setSending(false) }
  })()

  const trySend = () => {
    const bad = new Set([...typed.invalid, ...missingOf(form.questions, typed.answers)])
    const first = form.questions.find(q => bad.has(q.id))
    if (first) {
      setTried(true)
      const el = box.current?.querySelector(`[data-q="${first.id}"]`)
      el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
      el?.querySelector('input, textarea, button')?.focus({ preventScroll: true })
      return
    }
    confirmSheet({
      message: t('{0} will see these answers. They are information about your health. You can withdraw them later.', trainerName),
      confirmText: t('Send'),
      onConfirm: () => send(typed.answers)
    })
  }

  const withdraw = () => confirmSheet({
    title: t('Withdraw answers?'), message: t('{0} will no longer see these answers. You can change them and send again.', trainerName),
    confirmText: t('Withdraw'), danger: true,
    onConfirm: once(async () => {
      setLost(false)   // read by now, and a new send must not bring it back
      try {
        const done = await withdrawForm(fid)
        sent.current = false
        setValues(valuesFrom(form.questions, form.answers))
        setStatus(null)
        setTried(false)
        merge(done.form)
      } catch (e) {
        toast(e?.data?.code === 'not-linked' ? t('Can no longer be sent') : t('Could not save. Try again.'))
        load()
      }
    })
  })

  const remove = () => confirmSheet({
    title: t('Delete questionnaire?'), message: t('This removes it for good, also from what your trainer sees.'),
    confirmText: t('Delete'), danger: true,
    onConfirm: once(async () => {
      const d = await hold(key)
      try { await deleteForm(fid) } catch {
        toast(t('Could not save. Try again.'))
        release(d)
        return
      }
      drafts.delete(key)
      // Not alive from here: a second confirmation must not go back twice.
      if (alive.current) { alive.current = false; leave() }
    })
  })

  const reading = ready && !open
  return <div className="narrow" ref={box}>
    <div className="hdr">
      <button className="iconbtn" data-back={from || '/forms'} onClick={leave} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, minWidth: 0, marginInlineStart: 12 }}><h1 style={{ overflowWrap: 'anywhere' }}>{form ? form.name : t('Questionnaire')}</h1></div>
    </div>

    {/* `stopped` too: the save on leaving can be refused while this loads. */}
    {doc && !open && (lost || stopped) && <div className="card small" role="alert" style={{ marginBottom: 12, ...red }}>{t('Your last changes were not saved.')}</div>}

    {!ready && (doc === 'gone' ? <div className="card muted" role="alert">{t('This questionnaire is no longer available.')}</div>
      : doc === 'failed' ? <div className="card" role="alert">
        <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
        <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
      </div>
      : <div className="dim small" role="status">{t('Loading…')}</div>)}

    {open && <fieldset disabled={sending} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      {form.questions.map(q => {
        const notNumber = typed.invalid.includes(q.id)
        const unanswered = !notNumber && missing.includes(q.id)
        return <div className="card" key={q.id} data-q={q.id}>
          <div style={{ marginBottom: 4, overflowWrap: 'anywhere' }}>{q.label}</div>
          {q.required && <div className="small muted" style={unanswered ? red : null} role={unanswered ? 'alert' : undefined}>{t('Required')}</div>}
          <div style={{ marginTop: 8 }}>
            <Field q={q} value={values[q.id]} wrong={notNumber || unanswered} onChange={v => change(q.id, v)} />
          </div>
          {notNumber && <div className="small" style={{ ...red, marginTop: 6 }} role="alert">{t('Type a number')}</div>}
        </div>
      })}
    </fieldset>}

    {reading && <>
      <div className="small muted" style={{ marginBottom: 12 }}>{statusText(form, !!trainerName)}</div>
      <AnswersList questions={form.questions} answers={form.answers} />
    </>}

    {ready && <>
      {open && <>
        {stopped && <div className="card small" role="alert" style={{ marginTop: 12, ...red }}>{messageOf(status)}</div>}
        <div className="small muted" role="status" style={{ marginTop: 12 }}>
          {status === 'saved' && !typed.invalid.length ? t('Saved') : !stopped ? messageOf(status) : null}
        </div>
        {!stopped && <Button variant="primary" style={{ marginTop: 8 }} aria-disabled={sending} onClick={trySend}>{t('Send')}</Button>}
      </>}
      {reading && form.status === 'sent' && trainerName && <Button style={{ marginTop: 12 }} onClick={withdraw}>{t('Withdraw')}</Button>}
      <Button variant="danger" icon="trash" style={{ marginTop: 12 }} onClick={remove}>{t('Delete')}</Button>
    </>}
  </div>
}

export default function FormFill() {
  const { fid } = useParams()
  const uid = useStore(s => s.user?.id)
  // Another account or another questionnaire starts from nothing.
  return <Fill key={uid + ':' + fid} uid={uid} fid={fid} />
}
