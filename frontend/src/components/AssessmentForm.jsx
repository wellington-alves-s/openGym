// The fields of a physical assessment, in sections that open. Controlled: `content` is { date, profile, values,
// note } in kg, cm and mm, shown in `unit` ('kg' or 'lb'), and every change goes out through onChange as a new one.
// An out of range value goes out too and is marked here (aria-invalid); validContent leaves it out of what is sent.
// The date is the exception: it goes out once the field is left, if it is real and not in the future. onChange may
// answer it with a promise: the text stays, marked, if that rejects, else the field shows `content.date` again.
// `weightHint`: the last known weight in kg, said beside an empty weight.
import { useEffect, useId, useRef, useState } from 'react'
import { ASSESSMENT_LIMITS, assessmentGroups, fieldLabel, fieldUnit, fmtValue, fromShown, outOfRange, sexLabel, showValue, shownRange, toShown } from '../lib/assessments.js'
import { normalizeBirthDate } from '../lib/body-profile.js'
import { todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { Button, NumberField, TextArea } from './ui.jsx'

// A real date from 1900 on and not after today, which is also what an assessment's own date has to be.
export const isAssessmentDate = d => normalizeBirthDate(d) !== null

export const FieldError = ({ id, children }) => <div id={id} className="small" role="alert" style={{ marginTop: 4, color: 'var(--red)' }}>{children}</div>

function AssessmentDate({ value, onCommit }) {
  const id = useId()
  const [text, setText] = useState(null)   // null: nothing typed that has not gone out
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const busy = useRef(false)
  const wrong = text !== null && !isAssessmentDate(text)
  const commit = async () => {
    if (text === null || wrong || busy.current) return
    busy.current = true; setSending(true); setFailed(false)
    try {
      if (text !== value) await onCommit(text)
      setText(null)
    } catch { setFailed(true) }
    busy.current = false; setSending(false)
  }
  // The back button and a swipe take the field away without a blur.
  const last = useRef(commit)
  last.current = commit
  useEffect(() => () => { last.current() }, [])

  return <div>
    <label className="measure-date" style={{ marginBottom: 0 }}>
      <span>{t('Date')}</span>
      <input className="field" type="date" max={todayISO()} value={text ?? value} disabled={sending}
        aria-invalid={wrong || failed || undefined} aria-describedby={wrong || failed ? id : undefined}
        onChange={e => { setText(e.target.value); setFailed(false) }} onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
    </label>
    {wrong && <FieldError id={id}>{t('Choose a valid date')}</FieldError>}
    {failed && <FieldError id={id}>
      <div style={{ marginBottom: 6 }}>{t('Could not save. Try again.')}</div>
      <Button type="button" size="sm" icon="reset" onClick={commit}>{t('Try again')}</Button>
    </FieldError>}
  </div>
}

function BirthDate({ value, max, wrong, onChange }) {
  const id = useId()
  // A date with a part still missing reads as '', the same as an empty field.
  const [partial, setPartial] = useState(false)
  const see = e => setPartial(!!e.target.validity?.badInput)
  const bad = wrong || partial
  return <div>
    <label className="measure-date" style={{ marginBottom: 0 }}>
      <span>{fieldLabel('birthDate')}</span>
      <input className="field" type="date" max={max} value={value || ''} aria-invalid={bad || undefined} aria-describedby={bad ? id : undefined}
        onChange={e => { see(e); onChange(e.target.value) }} onBlur={see} />
    </label>
    {bad && <FieldError id={id}>{t('Choose a valid date')}</FieldError>}
  </div>
}

function Measure({ field, value, unit, wrong, hint, onChange }) {
  const id = useId()
  const [min, max] = shownRange(field, unit)
  const shownUnit = fieldUnit(field, unit)
  return <div style={{ minWidth: 0 }}>
    <label className="measure-field">
      <span>{fieldLabel(field)}</span>
      <span className="measure-input">
        <NumberField nullable value={toShown(field, value, unit)} onChange={n => onChange(fromShown(field, n, unit))}
          aria-invalid={wrong || undefined} aria-describedby={wrong || hint ? id : undefined} />
        <i>{shownUnit}</i>
      </span>
    </label>
    {wrong ? <FieldError id={id}>{t('Between {0} and {1}. Not saved.', fmtValue(min), `${fmtValue(max)} ${shownUnit}`.trim())}</FieldError>
      : hint && <div id={id} className="small dim" style={{ marginTop: 4 }}>{hint}</div>}
  </div>
}

// The mark is on the title too: a closed section would hide a value that is not being saved.
const Group = ({ title, open, wrong, children }) => <details className="card" open={open}>
  <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
    {title}{wrong && <span className="small" style={{ color: 'var(--red)', marginInlineStart: 8 }}> {t('Value out of range')}</span>}
  </summary>
  <div style={{ marginTop: 12 }}>{children}</div>
</details>

export default function AssessmentForm({ content, onChange, unit, weightHint }) {
  const { date, profile, values, note } = content
  const wrong = outOfRange(content)
  const setProfile = (key, v) => onChange({ ...content, profile: { ...profile, [key]: v } })
  const value = (key, hint) => <Measure key={key} field={key} value={values[key]} unit={unit} wrong={wrong.includes(key)} hint={hint}
    onChange={v => onChange({ ...content, values: { ...values, [key]: v } })} />

  return <>
    <Group title={t('Data')} open wrong={['birthDate', 'heightCm', 'weightKg'].some(k => wrong.includes(k))}>
      <div style={{ display: 'grid', gap: 12 }}>
        <AssessmentDate value={date} onCommit={d => onChange({ ...content, date: d })} />
        <div className="row between" role="group" aria-label={fieldLabel('sex')}>
          <span>{fieldLabel('sex')}</span>
          <span className="row" style={{ gap: 6 }}>
            {['m', 'f'].map(v => <Button key={v} type="button" size="sm" variant={profile.sex === v ? 'tinted' : 'ghost'} aria-pressed={profile.sex === v}
              onClick={() => setProfile('sex', profile.sex === v ? null : v)}>{sexLabel(v)}</Button>)}
          </span>
        </div>
        <BirthDate value={profile.birthDate} max={date} wrong={wrong.includes('birthDate')} onChange={v => setProfile('birthDate', v)} />
        <div className="measure-form">
          <Measure field="heightCm" value={profile.heightCm} unit={unit} wrong={wrong.includes('heightCm')} onChange={v => setProfile('heightCm', v)} />
          {value('weightKg', values.weightKg == null && weightHint != null && t('Last known: {0}', showValue('weightKg', weightHint, unit)))}
        </div>
      </div>
    </Group>
    {assessmentGroups().map(g => <Group key={g.id} title={g.title} wrong={g.keys.some(k => wrong.includes(k))}><div className="measure-form">{g.keys.map(k => value(k))}</div></Group>)}
    <Group title={fieldLabel('note')}>
      <TextArea style={{ background: 'var(--surface-2)' }} rows={4} maxLength={ASSESSMENT_LIMITS.note} aria-label={fieldLabel('note')} value={note}
        onChange={e => onChange({ ...content, note: e.target.value })} />
    </Group>
  </>
}
