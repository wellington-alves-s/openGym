// The posture of an assessment. Controlled: `posture` as in lib/assessments.js, with a note that has no state yet
// included, and every change goes out through onChange as a new one. `wrong` is outOfRange of the whole record: a
// region's code marks its note, or what was typed would be left out without a word. No field goes inside a <details>
// of this file, which Conclude would not open.
import { useId } from 'react'
import { POSTURE, TEST_LIMITS, setDeviation, setNoDeviation } from '../lib/assessments.js'
import { deviationName, regionName, sideName } from '../lib/assessment-tests.js'
import { t } from '../lib/i18n.js'
import { FieldError } from './AssessmentField.jsx'
import { Button, Segmented, TextArea } from './ui.jsx'

const Toggle = ({ on, onClick, children }) => <Button type="button" size="sm" variant={on ? 'tinted' : 'ghost'} aria-pressed={on} style={{ justifySelf: 'start' }} onClick={onClick}>{children}</Button>

function Region({ region, state, wrong, onChange, onNone, onDeviation }) {
  const id = useId()
  const name = regionName(region)
  const devs = state?.devs
  const none = !!devs && !Object.keys(devs).length
  return <div role="group" aria-label={name} style={{ display: 'grid', gap: 10, paddingBottom: 16, marginBottom: 16, borderBottom: '1px solid var(--sep)' }}>
    <strong>{name}</strong>
    <Toggle on={none} onClick={() => onNone(!none)}>{t('No deviation')}</Toggle>
    {Object.entries(POSTURE[region]).map(([dev, sided]) => sided
      ? <div key={dev} role="group" aria-label={deviationName(dev)}>
        <div className="small" style={{ marginBottom: 6 }}>{deviationName(dev)}</div>
        <Segmented options={[{ value: '', label: '–', ariaLabel: t('Not marked') }, ...['l', 'r', 'b'].map(value => ({ value, label: sideName(value) }))]}
          value={devs?.[dev] ?? ''} onChange={side => onDeviation(dev, side || null)} />
      </div>
      : <Toggle key={dev} on={!!devs?.[dev]} onClick={() => onDeviation(dev, devs?.[dev] ? null : true)}>{deviationName(dev)}</Toggle>)}
    {state && <div>
      <label className="measure-date" style={{ margin: 0 }}>
        <span>{t('Note')}</span>
        <TextArea rows={2} maxLength={TEST_LIMITS.postureNote} aria-label={t('{0}: note', name)} value={state.note ?? ''}
          aria-invalid={wrong || undefined} aria-describedby={wrong ? id : undefined} onChange={e => onChange(e.target.value)} />
      </label>
      {wrong && <FieldError id={id}>{t('Choose “No deviation” or a deviation, or clear the note.')}</FieldError>}
    </div>}
  </div>
}

export default function AssessmentPosture({ posture, onChange, wrong }) {
  return <>
    <p className="small muted" style={{ marginTop: 0 }}>{t('Observation, not a diagnosis.')}</p>
    {Object.keys(POSTURE).map(region => <Region key={region} region={region} state={posture[region]} wrong={wrong.includes(`posture.${region}`)}
      // An emptied note stays as '', or the field would leave while being typed over.
      onChange={note => onChange({ ...posture, [region]: { ...posture[region], note } })}
      onNone={on => onChange(setNoDeviation(posture, region, on))}
      onDeviation={(dev, side) => onChange(setDeviation(posture, region, dev, side))} />)}
  </>
}
