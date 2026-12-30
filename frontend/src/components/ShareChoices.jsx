// What a student's trainer sees: what always goes, what never does, and the four switches. One
// text for joining (views/Join.jsx) and for My trainer.
import { t } from '../lib/i18n.js'
import { Switch } from './ui.jsx'

// The version of the text below (CONSENT_TEXT in api/student-projection.js). Sent only when the
// student says yes to it: by joining, or with Confirm in My trainer.
export const CONSENT_TEXT = 6

export default function ShareChoices({ trainer, consent, busy, onFlip }) {
  return <>
    <p className="small muted">{t('{0} always sees your workouts and routines, body weight and goal, exercises you created and the messages you write.', trainer)} {t('Your notes are not shared.')}</p>
    <div className="card">
      <div className="row between small" style={{ marginBottom: 10 }}>
        <span>{t('Workouts')}</span><span className="dim">{t('Always on')}</span>
      </div>
      <div className="dim small" style={{ marginBottom: 8 }}>{t('You can also share')}</div>
      {[
        ['measures', t('Body measurements'), t('Includes sex, birth date and height.')],
        ['photos', t('Progress photos'), t('Includes photos and videos of workouts and exercises.')],
        ['diet', t('Diet'), t('What you log in the diary: meals, foods, amounts, water and your goal changes. Your notes do not go.')],
        ['assessments', t('Physical assessment'), t('Your trainer records physical assessments of you: weight, height, sex, birth date, skinfolds, measurements, bioimpedance, heart and fitness data, physical tests (flexibility, endurance, jump, strength) and posture observations. They can make and share a PDF of them. You can read, export and delete.')],
      ].map(([key, label, includes]) => <div key={key} className="row between" style={{ margin: '8px 0' }}>
        <div style={{ minWidth: 0 }}>{label}{includes && <div className="small dim">{includes}</div>}</div>
        <Switch aria-label={label} checked={!!consent[key]} aria-disabled={busy} onChange={() => onFlip(key)} />
      </div>)}
    </div>
  </>
}
