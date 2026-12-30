// The values only a trainer's assessment has (muscle mass, resting heart rate...), over time, on the
// Measurements tab. `S` is the joined data (lib/use-body-state.js); nothing shows without any.
import { useMemo, useState } from 'react'
import { t } from '../lib/i18n.js'
import { sheetSeries } from '../lib/assessment-merge.js'
import { VALUE_RANGES, fieldLabel, fieldUnit, showValue } from '../lib/assessments.js'
import { fmtDate } from '../lib/format.js'
import { MEASUREMENT_KEYS } from '../lib/measurements.js'
import LineChart from './LineChart.jsx'
import { SelectRow } from './ui.jsx'

// The weight and the measurements are in the other charts, and bioFat in the Advanced tab.
const KEYS = Object.keys(VALUE_RANGES).filter(k => k !== 'weightKg' && k !== 'bioFat' && !MEASUREMENT_KEYS.includes(k))

export default function SheetValuesCard({ S }) {
  const [selected, setSelected] = useState(null)
  const keys = KEYS.filter(k => sheetSeries(S, k).length)
  const key = keys.includes(selected) ? selected : keys[0]
  // Memoised: LineChart drops its hover on a new points array.
  const points = useMemo(() => key ? sheetSeries(S, key).map(p => ({ ...p, note: t('Trainer assessment') })) : [], [S, key])
  if (!key) return null
  const { d } = points.at(-1)
  return <div className="card">
    <h2>{t('Assessment')}</h2>
    <div className="row between" style={{ marginBottom: 10 }}>
      <b style={{ fontSize: 22 }}>{showValue(key, S.sheets[d].values[key], S.unit)}</b>
      <span className="muted small">{fmtDate(d, true)}</span>
    </div>
    <div className="sect-b measure-select"><SelectRow title={t('Measurement')} sheetTitle={t('Choose measurement')} value={key}
      onChange={setSelected} options={keys.map(k => ({ value: k, label: fieldLabel(k) }))} /></div>
    <div className="chart"><LineChart points={points} h={150} unit={fieldUnit(key, S.unit)} color="var(--teal)" /></div>
  </div>
}
