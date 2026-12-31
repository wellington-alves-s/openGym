// The fields of a physical assessment, in sections that open. Controlled: `content` is { date, profile, values,
// note } in kg, cm and mm, shown in `unit` ('kg' or 'lb'), and every change goes out through onChange as a new one.
// An out of range value goes out too and is marked here (aria-invalid); validContent leaves it out of what is sent.
// The date is the exception: it goes out once the field is left, if it is real and not in the future. onChange may
// answer it with a promise: the text stays, marked, if that rejects, else the field shows `content.date` again.
// `weightHint`: the last known weight in kg, said beside an empty weight. `suggestions`: see AssessmentTests.
// The tests, the posture and the next assessment (with the fat goal) show when `content` has them. With `nextDate` and
// no tests the student's consent is missing, and a card says so, or `notice` in its place.
import { useEffect, useId, useRef, useState } from 'react'
import { ASSESSMENT_LIMITS, TEST_RANGES, assessmentGroups, fieldLabel, fieldUnit, fmtValue, fromShown, outOfRange, sexLabel, showValue, shownRange, toShown } from '../lib/assessments.js'
import { normalizeBirthDate } from '../lib/body-profile.js'
import { todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { FieldError, ValueField } from './AssessmentField.jsx'
import AssessmentPosture from './AssessmentPosture.jsx'
import AssessmentTests from './AssessmentTests.jsx'
import { Button, TextArea } from './ui.jsx'

// A real date from 1900 on and not after today, which is also what an assessment's own date has to be.
export const isAssessmentDate = d => normalizeBirthDate(d) !== null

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

// A date that goes out as typed. `error`: what a `wrong` one is told.
function DateField({ label, value, min, max, wrong, error, onChange }) {
  const id = useId()
  // A date with a part still missing reads as '', the same as an empty field.
  const [partial, setPartial] = useState(false)
  const see = e => setPartial(!!e.target.validity?.badInput)
  const bad = wrong || partial
  return <div>
    <label className="measure-date" style={{ marginBottom: 0 }}>
      <span>{label}</span>
      <input className="field" type="date" min={min} max={max} value={value || ''} aria-invalid={bad || undefined} aria-describedby={bad ? id : undefined}
        onChange={e => { see(e); onChange(e.target.value) }} onBlur={see} />
    </label>
    {bad && <FieldError id={id}>{(!partial && error) || t('Choose a valid date')}</FieldError>}
  </div>
}

function Measure({ field, value, unit, wrong, hint, onChange }) {
  const [min, max] = shownRange(field, unit)
  const shownUnit = fieldUnit(field, unit)
  return <ValueField label={fieldLabel(field)} unit={shownUnit} value={toShown(field, value, unit)} onChange={n => onChange(fromShown(field, n, unit))}
    wrong={wrong} error={wrong && t('Between {0} and {1}. Not saved.', fmtValue(min), `${fmtValue(max)} ${shownUnit}`.trim())} hint={hint} />
}

// The mark is on the title too: a closed section would hide a value that is not being saved.
const Group = ({ title, open, wrong, mark = t('Value out of range'), children }) => <details className="card" open={open}>
  <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
    {title}{wrong && <span className="small" style={{ color: 'var(--red)', marginInlineStart: 8 }}> {mark}</span>}
  </summary>
  <div style={{ marginTop: 12 }}>{children}</div>
</details>

export default function AssessmentForm({ content, onChange, unit, weightHint, suggestions = [], notice }) {
  const { date, profile, values, note, tests } = content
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
        <DateField label={fieldLabel('birthDate')} value={profile.birthDate} max={date} wrong={wrong.includes('birthDate')} onChange={v => setProfile('birthDate', v)} />
        <div className="measure-form">
          <Measure field="heightCm" value={profile.heightCm} unit={unit} wrong={wrong.includes('heightCm')} onChange={v => setProfile('heightCm', v)} />
          {value('weightKg', values.weightKg == null && weightHint != null && t('Last known: {0}', showValue('weightKg', weightHint, unit)))}
        </div>
      </div>
    </Group>
    {assessmentGroups().map(g => <Group key={g.id} title={g.title} wrong={g.keys.some(k => wrong.includes(k))}><div className="measure-form">{g.keys.map(k => value(k))}</div></Group>)}
    {'tests' in content && <Group title={t('Tests')} wrong={wrong.some(k => k.includes('.') && !k.startsWith('posture.'))} mark={t('Incomplete or out of range')}>
      <AssessmentTests tests={tests} onChange={next => onChange({ ...content, tests: next })} profile={profile} date={date} unit={unit} wrong={wrong} suggestions={suggestions} />
    </Group>}
    {'posture' in content && <Group title={t('Posture')} wrong={wrong.some(k => k.startsWith('posture.'))} mark={t('Incomplete or out of range')}>
      <AssessmentPosture posture={content.posture} onChange={next => onChange({ ...content, posture: next })} wrong={wrong} />
    </Group>}
    {'nextDate' in content && !('tests' in content) && <div className="card small">{notice || t('Tests and posture need the student to accept the new text in My trainer.')}</div>}
    {'nextDate' in content && <Group title={t('Next assessment')} wrong={wrong.includes('nextDate') || wrong.includes('fatGoal')}>
      <div style={{ display: 'grid', gap: 12 }}>
        {/* Not isAssessmentDate, which refuses the future. */}
        <DateField label={t('Next assessment')} value={content.nextDate} min={date} wrong={wrong.includes('nextDate')}
          error={content.nextDate < date && t('Before the date of this assessment. Not saved.')}
          onChange={nextDate => onChange({ ...content, nextDate })} />
        <ValueField label={t('Body fat goal')} unit="%" value={content.fatGoal} wrong={wrong.includes('fatGoal')}
          error={wrong.includes('fatGoal') && t('Between {0} and {1}. Not saved.', fmtValue(TEST_RANGES.fatGoal[0]), `${fmtValue(TEST_RANGES.fatGoal[1])} %`)}
          onChange={fatGoal => onChange({ ...content, fatGoal })} />
      </div>
    </Group>}
    <Group title={fieldLabel('note')}>
      <TextArea style={{ background: 'var(--surface-2)' }} rows={4} maxLength={ASSESSMENT_LIMITS.note} aria-label={fieldLabel('note')} value={note}
        onChange={e => onChange({ ...content, note: e.target.value })} />
    </Group>
  </>
}
