// What only a trainer's assessment has, over time, on the Measurements tab: the values (muscle mass, resting heart
// rate...) and the physical tests. `S` is the joined data (lib/use-body-state.js); nothing shows without any.
import { useMemo, useState } from 'react'
import { t, tn, useLang } from '../lib/i18n.js'
import { sheetSeries } from '../lib/assessment-merge.js'
import { exact, testSeries } from '../lib/assessment-tests.js'
import { VALUE_RANGES, fieldLabel, fieldUnit, showValue } from '../lib/assessments.js'
import { fmtDate } from '../lib/format.js'
import { MEASUREMENT_KEYS } from '../lib/measurements.js'
import LineChart from './LineChart.jsx'
import { SelectRow } from './ui.jsx'

// The weight and the measurements are in the other charts, and bioFat in the Advanced tab.
const KEYS = Object.keys(VALUE_RANGES).filter(k => k !== 'weightKg' && k !== 'bioFat' && !MEASUREMENT_KEYS.includes(k))

const REP_TESTS = ['situps', 'pushups', 'pushupsKnees']

// The values, then the tests: [{ id, label, unit, points, text }], `text` the value of the last point.
function entriesOf(S) {
  const values = KEYS.map(k => ({ id: k, label: fieldLabel(k), unit: fieldUnit(k, S.unit), points: sheetSeries(S, k) }))
    .filter(e => e.points.length)
    .map(e => ({ ...e, text: showValue(e.id, S.sheets[e.points.at(-1).d].values[e.id], S.unit) }))
  const tests = testSeries(S).map(e => {
    const { y } = e.points.at(-1)
    return { ...e, text: REP_TESTS.includes(e.id) ? tn('{0} rep', '{0} reps', y) : `${exact(y)} ${e.unit}`.trim() }
  })
  const note = t('Trainer assessment')
  return [...values, ...tests].map(e => ({ ...e, points: e.points.map(p => ({ ...p, note })) }))
}

// A test of the trainer's may have a long name, one without spaces too: it wraps, in the row and in the list.
const wrapped = text => <span style={{ display: 'block', whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{text}</span>

export default function SheetValuesCard({ S }) {
  const [selected, setSelected] = useState(null)
  // Memoised: LineChart drops its hover on a new points array. The words come with a language pack, which may load later.
  const lang = useLang()
  const entries = useMemo(() => entriesOf(S), [S, lang])
  const entry = entries.find(e => e.id === selected) ?? entries[0]
  if (!entry) return null
  return <div className="card">
    <h2>{t('Assessment')}</h2>
    <div className="row between" style={{ marginBottom: 10 }}>
      <b style={{ fontSize: 22, minWidth: 0, overflowWrap: 'anywhere' }}>{entry.text}</b>
      <span className="muted small">{fmtDate(entry.points.at(-1).d, true)}</span>
    </div>
    <div className="sect-b measure-select"><SelectRow title={t('Measurement')} sheetTitle={t('Choose measurement')} value={entry.id}
      onChange={setSelected} options={entries.map(e => ({ value: e.id, label: wrapped(e.label) }))} /></div>
    <div className="chart"><LineChart points={entry.points} h={150} unit={entry.unit} color="var(--teal)" /></div>
  </div>
}
