// The physical tests of an assessment. Controlled: `tests` as in lib/assessments.js, blanks and half filled rows
// included, and every change goes out through onChange as a new one. `wrong` is outOfRange of the whole record: each
// of its test codes marks a field here, or what was typed would be left out without a word. `suggestions`: the own
// tests of the student's other assessments, [{ name, unit }]. No field goes inside a <details> of this file, which
// Conclude would not open.
import { useEffect, useId, useRef } from 'react'
import { TEST_LIMITS, TEST_RANGES, fieldUnit, fmtValue, fromShown, sexLabel, shownRange, toShown } from '../lib/assessments.js'
import { WELLS_SOURCE, WELLS_TABLE, customLabel, estimateOf, exerciseLabel, isBell, oneRmEligible, partSections, testName, wellsLabel } from '../lib/assessment-tests.js'
import { ageAt } from '../lib/body-profile.js'
import { isBellEx } from '../lib/dumbbells.js'
import { exerciseNameText } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { formulaOf } from '../lib/onerm.js'
import { exercisePicker } from '../sheets.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { FieldError, ValueField } from './AssessmentField.jsx'
import { Button, Switch, TextArea, TextField } from './ui.jsx'

const HOW_TO = {
  wells: () => t('Sit on the floor with straight legs and bare feet flat against the box. With one hand over the other, reach forward slowly, without jerking or bending the knees, and hold for two seconds. Record the best of three tries. The zero is the mark where the feet rest: 23 or 26 cm.'),
  situps: () => t('Lie on your back with bent knees, feet held to the floor and arms crossed on the chest. Count the complete sit-ups done in 60 seconds. One counts when the shoulder blades touch the floor again.'),
  pushups: () => t('Hands a little wider than the shoulders and the body in a straight line. Go down until the elbows are at 90 degrees and push back up. Count the correct ones in a row, with no time limit, and stop when the form breaks.'),
  hjump: () => t('Stand with both feet behind a line. Swing the arms, jump forward and land on both feet. Measure from the line to the nearest heel. Record the best of three jumps.'),
  vjump: () => t('Stand side on to a wall, reach up and mark where the fingers touch. Jump and touch as high as possible. The result is the distance between the two marks. Record the best of three jumps.'),
  oneRm: () => t('Warm up, then add load little by little, resting a few minutes between tries and with someone to spot. Record the heaviest load lifted with good form and its repetitions. With one repetition that load is the 1RM; with more, it is estimated.'),
}
const HowTo = ({ test }) => <details className="small">
  <summary style={{ cursor: 'pointer' }}>{t('How to do it')}</summary>
  <p className="muted" style={{ margin: '6px 0 0' }}>{HOW_TO[test]()}</p>
</details>

const Analysis = ({ name, value, onChange }) => <label className="measure-date" style={{ margin: 0 }}>
  <span>{t('Analysis')}</span>
  <TextArea rows={2} maxLength={TEST_LIMITS.note} aria-label={t('{0}: analysis', name)} value={value ?? ''} onChange={e => onChange(e.target.value)} />
</label>

// One test, or one row of a list.
const Block = ({ label, children }) => <div role="group" aria-label={label} style={{ display: 'grid', gap: 10, paddingBottom: 16, marginBottom: 16, borderBottom: '1px solid var(--sep)' }}>{children}</div>
const Lines = ({ rows }) => rows.map(([label, value]) => <div key={label} className="row between" style={{ gap: 8 }}><span>{label}</span><b>{value}</b></div>)

const rangeText = ([min, max], unit) => t('Between {0} and {1}. Not saved.', fmtValue(min), `${fmtValue(max)} ${unit}`.trim())
const isEmpty = v => v === null || v === undefined || v === ''

// The lowest reach of each level. `rows`: [[sex, row of WELLS_TABLE]]. The table is for the zero at 26 cm.
const WellsTable = ({ rows, zero }) => <table className="small" style={{ width: '100%', textAlign: 'center', borderCollapse: 'collapse' }}>
  <caption className="muted" style={{ textAlign: 'start', paddingBottom: 6 }}>{t('From how many cm each level starts, with the zero at {0} cm.', zero)}</caption>
  <thead><tr><th scope="col">{t('Age')}</th>{[1, 2, 3, 4].map(level => <th key={level} scope="col">{wellsLabel(level)}</th>)}</tr></thead>
  <tbody>{rows.map(([sex, [from, ...limits]]) => <tr key={sex + from}>
    <th scope="row" style={{ textAlign: 'start', fontWeight: 400 }}>{sexLabel(sex)}, {from}–{from + 9}</th>
    {limits.map((limit, i) => <td key={i} style={{ padding: '4px 0' }}>{limit - (zero === 23 ? 3 : 0)}</td>)}
  </tr>)}</tbody>
</table>

function Wells({ row, wrong, lines, profile, date, onChange }) {
  const zero = row.zero ?? 26
  const age = ageAt(profile.birthDate, date)
  const mine = WELLS_TABLE[profile.sex]?.find(([from]) => age >= from && age <= from + 9)
  const noZero = !wrong.includes('wells.cm') && wrong.includes('wells.zero')
  return <Block label={testName('wells')}>
    <Result test="wells" of="cm" unit="cm" row={row} wrong={wrong} onChange={onChange} missing={noZero && t('Choose the zero of the box.')} />
    <div className="row between" role="group" aria-label={t('Zero of the box')}>
      <span>{t('Zero of the box')}</span>
      <span className="row" style={{ gap: 6 }}>
        {[23, 26].map(v => <Button key={v} type="button" size="sm" variant={row.zero === v ? 'tinted' : 'ghost'} aria-pressed={row.zero === v}
          onClick={() => onChange({ ...row, zero: row.zero === v ? null : v })}>{v} cm</Button>)}
      </span>
    </div>
    <Lines rows={lines} />
    {lines.length > 0 && mine && <WellsTable rows={[[profile.sex, mine]]} zero={zero} />}
    <details className="small">
      <summary style={{ cursor: 'pointer' }}>{t('Full table')}</summary>
      <WellsTable rows={['m', 'f'].flatMap(sex => WELLS_TABLE[sex].map(r => [sex, r]))} zero={zero} />
    </details>
    <div className="small muted">{t('Source: {0}', WELLS_SOURCE)}</div>
    <Analysis name={testName('wells')} value={row.note} onChange={note => onChange({ ...row, note })} />
    <HowTo test="wells" />
  </Block>
}

// The result of a fixed test. `missing`: what else it lacks, said here as the only field there is to go to.
function Result({ test, of, unit, row, wrong, missing, onChange }) {
  const bad = wrong.includes(`${test}.${of}`)
  const error = missing || (bad && (isEmpty(row[of]) ? t('Fill in the result or clear the analysis.') : rangeText(TEST_RANGES[test], unit)))
  return <ValueField label={testName(test)} unit={unit} decimal={of === 'cm'} value={row[of]} wrong={!!error} error={error} onChange={n => onChange({ ...row, [of]: n })} />
}

function OneRm({ row, at, wrong, lines, unit, onChange, onRemove }) {
  const id = useId()
  const name = exerciseLabel(row)
  const has = key => wrong.includes(`${at}.${key}`)
  // The exercise has no field of its own: what is wrong with it is marked on the load.
  const other = has('exId') || has('name')
  const half = other || ['kg', 'reps'].some(k => has(k) && isEmpty(row[k]))
  // Only a load or repetitions that change on screen make a new estimate: the kept one may be of another formula.
  const measured = patch => {
    const { formula, est, ...rest } = { ...row, ...patch }
    onChange({ ...rest, ...estimateOf(rest.kg, rest.reps, formulaOf(useStore.getState().S)) })
  }
  // As kept in kg: toShown stops at two decimals.
  const load = unit === 'lb' ? toShown('weightKg', row.kg, unit) : row.kg
  const field = (key, range, u) => {
    const bad = has(key) || (key === 'kg' && other)
    return { unit: u, wrong: bad, errorId: bad && half ? id : undefined, error: has(key) && !isEmpty(row[key]) && rangeText(range, u) }
  }
  return <Block label={name}>
    <div className="row between" style={{ gap: 8 }}>
      <strong style={{ overflowWrap: 'anywhere' }}>{name}</strong>
      <Button type="button" size="sm" variant="ghost" onClick={onRemove}>{t('Remove')}</Button>
    </div>
    {/* The label for a dumbbell takes two lines in half the width, and the two fields would not line up. */}
    <div className="measure-form" style={isBell(row) ? { gridTemplateColumns: '1fr' } : undefined}>
      <ValueField label={isBell(row) ? t('Load of one dumbbell or kettlebell') : t('Load')} value={load} {...field('kg', shownRange('weightKg', unit, TEST_RANGES.kg), fieldUnit('weightKg', unit))}
        onChange={n => { if (n !== load) measured({ kg: fromShown('weightKg', n, unit) }) }} />
      <ValueField label={t('Reps')} decimal={false} value={row.reps} {...field('reps', TEST_RANGES.reps, '')}
        onChange={n => { if (n !== row.reps) measured({ reps: n }) }} />
    </div>
    {half && <FieldError id={id}>{t('Fill in or remove this row.')}</FieldError>}
    <Lines rows={lines} />
    <Analysis name={name} value={row.note} onChange={note => onChange({ ...row, note })} />
  </Block>
}

function Custom({ row, at, wrong, onChange, onRemove }) {
  const id = useId()
  const has = key => wrong.includes(`${at}.${key}`)
  const name = (row.name ?? '').trim()
  // A name that is there and marked is one the list already has.
  const twice = has('name') && !!name
  const half = (has('name') && !name) || (has('value') && isEmpty(row.value)) || has('unit')
  const text = (key, label, max) => <label className="measure-date" style={{ margin: 0, minWidth: 0 }}>
    <span>{label}</span>
    <TextField maxLength={max} value={row[key] ?? ''} aria-invalid={has(key) || undefined} aria-describedby={has(key) ? id : undefined}
      onChange={e => onChange({ ...row, [key]: e.target.value })} />
  </label>
  return <Block label={name || t('Test')}>
    {text('name', t('Name'), TEST_LIMITS.name)}
    <div className="measure-form">
      <ValueField signed label={t('Value')} value={row.value} wrong={has('value')} errorId={has('value') ? id : undefined}
        error={has('value') && !isEmpty(row.value) && rangeText(TEST_RANGES.custom, (row.unit ?? '').trim())} onChange={value => onChange({ ...row, value })} />
      {text('unit', t('Unit'), TEST_LIMITS.unit)}
    </div>
    {(half || twice) && <FieldError id={id}>{twice ? t('“{0}” is already in this assessment.', name) : t('Fill in or remove this row.')}</FieldError>}
    <Analysis name={name || t('Test')} value={row.note} onChange={note => onChange({ ...row, note })} />
    <Button type="button" size="sm" variant="ghost" onClick={onRemove}>{t('Remove')}</Button>
  </Block>
}

export default function AssessmentTests({ tests, onChange, profile, date, unit, wrong, suggestions }) {
  const { oneRm = [], custom = [] } = tests
  const set = (test, value) => onChange({ ...tests, [test]: value })
  const inList = (test, i) => ({
    onChange: row => set(test, tests[test].map((r, j) => (j === i ? row : r))),
    onRemove: () => set(test, tests[test].filter((_, j) => j !== i)),
  })
  // What is worked out from one result, worded as the finished assessment has it: its rows after the result itself.
  const derived = only => partSections({ date, profile, values: {}, tests: only }, unit)[0]?.rows.slice(1) ?? []
  const fixed = test => ({ test, row: tests[test] ?? {}, wrong, onChange: row => set(test, row) })
  const simple = (test, of, resultUnit, more) => <Block label={testName(test)}>
    <Result {...fixed(test)} of={of} unit={resultUnit} />
    {more}
    <Analysis name={testName(test)} value={tests[test]?.note} onChange={note => set(test, { ...tests[test], note })} />
    <HowTo test={test} />
  </Block>

  // The picker outlives the render that opened it: the record may change under it, or lose its tests.
  const live = useRef(null)
  live.current = { tests, onChange }
  const here = useRef(false)
  useEffect(() => { here.current = true; return () => { here.current = false } }, [])
  const addExercise = () => {
    const picker = exercisePicker(ex => {
      const toast = useUI.getState().toast
      // One just made in the picker comes here too, whatever it is.
      if (!oneRmEligible(ex)) return toast(t('A 1RM needs an exercise with a load to lift.'))
      picker.close()
      if (!here.current) return undefined
      const now = live.current
      const rows = now.tests.oneRm ?? []
      if (rows.some(r => r.exId === ex.id)) return toast(t('“{0}” is already in this assessment.', exerciseNameText(ex)))
      return now.onChange({ ...now.tests, oneRm: [...rows, { exId: ex.id, name: exerciseNameText(ex), ...(isBellEx(ex) && { bell: true }) }] })
    }, { only: oneRmEligible })
  }
  const addCustom = row => set('custom', [...custom, row])
  const same = (a, b) => (a.name ?? '').trim() === b.name && (a.unit ?? '').trim() === b.unit
  const offered = suggestions.filter(s => !custom.some(r => same(r, s)))

  return <>
    <Wells {...fixed('wells')} lines={tests.wells ? derived({ wells: tests.wells }) : []} profile={profile} date={date} />
    {simple('situps', 'reps', t('reps'))}
    {simple('pushups', 'reps', t('reps'), <div className="row between">
      <span>{t('Knees on the floor')}</span>
      <Switch type="button" aria-label={t('Knees on the floor')} checked={!!tests.pushups?.knees} onChange={knees => set('pushups', { ...tests.pushups, knees })} />
    </div>)}
    {simple('hjump', 'cm', 'cm')}
    {simple('vjump', 'cm', 'cm')}

    <h3 style={{ margin: '0 0 10px' }}>{testName('oneRm')}</h3>
    <div style={{ marginBottom: 12 }}><HowTo test="oneRm" /></div>
    {oneRm.map((row, i) => <OneRm key={row.exId} row={row} at={`oneRm.${i}`} wrong={wrong} unit={unit} lines={derived({ oneRm: [row] })} {...inList('oneRm', i)} />)}
    {oneRm.length < TEST_LIMITS.rows && <Button type="button" icon="plus" onClick={addExercise}>{t('Add exercise')}</Button>}

    <h3 style={{ margin: '20px 0 10px' }}>{testName('custom')}</h3>
    {custom.map((row, i) => <Custom key={i} row={row} at={`custom.${i}`} wrong={wrong} {...inList('custom', i)} />)}
    {custom.length < TEST_LIMITS.rows && <>
      {offered.length > 0 && <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        {offered.map(s => {
          const label = customLabel(s)
          return <Button key={JSON.stringify([s.name, s.unit])} type="button" size="sm" variant="tinted" icon="plus" aria-label={t('Add “{0}”', label)}
            style={{ maxWidth: '100%', overflowWrap: 'anywhere' }} onClick={() => addCustom(s)}>{label}</Button>
        })}
      </div>}
      <Button type="button" icon="plus" onClick={() => addCustom({ name: '', unit: '' })}>{t('Add test')}</Button>
    </>}
  </>
}
