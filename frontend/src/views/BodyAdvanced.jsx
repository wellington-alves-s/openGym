// The Advanced tab of the Body screen: skinfold body fat, body composition and ideal weight from
// lib/body-assessment.js (kg in, shown in the profile's kg or lb), and what is missing for them.
import { useMemo } from 'react'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { fmtDate, fmtNum, todayISO } from '../lib/format.js'
import { assessmentOf, assessmentSeries, latestAssessment } from '../lib/body-assessment.js'
import { sheetSeries } from '../lib/assessment-merge.js'
import { ADVANCED_MEASUREMENT_KEYS, normalizeMeasurementsState } from '../lib/measurements.js'
import { latestWeighIn } from '../lib/bmi.js'
import { idealWeightRange } from '../lib/ideal-weight.js'
import LineChart from '../components/LineChart.jsx'
import { Button } from '../components/ui.jsx'

const MISSING = {
  'needs-sex': () => t('Enter your sex in the Diagnosis card'),
  'needs-age': () => t('Enter your birth date in the Diagnosis card'),
  'age-out-of-range': () => t('Skinfold formulas need an age from 18 to 61'),
  'needs-skinfolds': () => t('Log your skinfolds in Measurements'),
  'needs-height': () => t('Enter your height'),
  'needs-weight': () => t('Log your weight'),
  'needs-bones': () => t('Log your wrist and femur diameters for the advanced composition'),
}
// Indigo is no preset accent's --acc, so the two lines never share a colour. Bioimpedance is teal.
const COLORS = ['var(--acc)', 'var(--indigo)']

function Row({ label, value, extra }) {
  return <div className="row between" style={{ padding: '4px 0' }}>
    <span>{label}</span>
    <span><b>{value}</b>{extra && <span className="muted small"> {extra}</span>}</span>
  </div>
}

// With a `view` (lib/student-view.js) `S` is a student's: nothing to turn on, and no line telling the
// reader what to log. `S` may have the trainer's assessments joined in (lib/use-body-state.js).
export default function BodyAdvanced({ S, view }) {
  const a = latestAssessment(S, todayISO())
  // Undated, like the BMI card below it: the height of the profile, a sheet's only without one.
  const ideal = idealWeightRange(S.heightCm) ?? a.ideal
  const bio = useMemo(() => sheetSeries(S, 'bioFat'), [S])
  // Memoised: LineChart drops its hover on a new points array.
  const chart = useMemo(() => {
    const series = assessmentSeries(S)
    const pt = (p, y) => ({ t: new Date(p.d + 'T12:00:00').getTime(), y, d: p.d })
    const lines = ['jp7', 'jp3'].map((k, i) => ({ points: series.filter(p => p[k] !== null).map(p => pt(p, p[k])), color: COLORS[i] }))
      .concat({ points: bio, color: 'var(--teal)' })
      .filter(s => s.points.length)
    // One per date of any line: the chart takes its span and its hover from these.
    const folds = new Map(series.map(p => [p.d, p])), bioAt = new Map(bio.map(p => [p.d, p.y]))
    const mark = t('Trainer assessment')
    const anchors = [...new Set([...folds.keys(), ...bioAt.keys()])].sort().map(d => {
      const p = folds.get(d), b = bioAt.get(d)
      const own = !!p && !assessmentOf(S, d).sheet   // the skinfolds are the student's own
      const note = [
        p && p.jp7 !== null && '7: ' + fmtNum(p.jp7) + '%',
        p && p.jp3 !== null && '3: ' + fmtNum(p.jp3) + '%',
        b !== undefined && t('Bioimpedance') + (own ? ` (${mark})` : '') + ': ' + fmtNum(b) + '%',
        !own && mark,
      ]
      return { ...pt({ d }, p ? p.jp7 ?? p.jp3 : b), note: note.filter(Boolean).join(' · ') }
    })
    return { lines, anchors }
  }, [S, bio])
  const inUnit = v => (S.unit === 'lb' ? v * 2.2046226218 : v)
  const kg = v => fmtNum(inUnit(v)) + ' ' + S.unit
  const part = (label, v) => <Row key={label} label={label} value={kg(v)} extra={fmtNum(v / a.weightKg * 100) + '%'} />
  const enabled = S.measurementEnabled || []
  const offKeys = ADVANCED_MEASUREMENT_KEYS.filter(k => !enabled.includes(k))
  const turnOn = () => useStore.getState().update(s => {
    normalizeMeasurementsState(s)
    s.measurementEnabled.push(...ADVANCED_MEASUREMENT_KEYS.filter(k => !s.measurementEnabled.includes(k)))
  })
  const switchButton = !view && offKeys.length > 0 && <Button size="sm" variant="tinted" onClick={turnOn}>{t('Turn on skinfolds and bones')}</Button>
  const { jp7, jp3 } = a.fat
  const hasFat = jp7 !== null || jp3 !== null
  const lastBio = bio.at(-1)
  // What a sheet lacks is not the student's to fill in.
  const missing = view || a.sheet ? a.missing.filter(m => m === 'age-out-of-range') : a.missing
  if (!missing.length && !hasFat && !ideal && !lastBio) return <div className="card">
    <div className="muted small" style={switchButton ? { marginBottom: 10 } : undefined}>{t('No data yet')}</div>
    {switchButton}
  </div>
  // The invitation only when nothing is logged; logged skinfolds get the list of what is missing.
  if (!view && missing.includes('needs-skinfolds') && !hasFat && !a.simple && !ideal && !lastBio) return <div className="card">
    <div className="muted small" style={{ marginBottom: 10 }}>{t('Log your skinfolds to estimate your body fat and body composition.')}</div>
    {switchButton}
  </div>
  const last = latestWeighIn(S)
  const fatDay = hasFat ? a.d : lastBio?.d
  // Compared with the bounds as shown: 175 cm gives 125.002 lb, shown as 125, and 125 is within.
  const shownBound = kgv => Math.round(inUnit(kgv) * 10) / 10
  return <>
    {fatDay && <div className="card">
      <div className="row between"><h2 style={{ margin: 0 }}>{t('Body fat')}</h2><span className="muted small">{fmtDate(fatDay, true)}</span></div>
      {jp7 !== null && <Row label={t('Jackson and Pollock 7 skinfolds')} value={fmtNum(jp7) + '%'} />}
      {jp3 !== null && <Row label={t('Jackson and Pollock 3 skinfolds')} value={fmtNum(jp3) + '%'} />}
      {lastBio && <Row label={t('Bioimpedance')} value={fmtNum(lastBio.y) + '%'} extra={lastBio.d !== fatDay && fmtDate(lastBio.d, true)} />}
      {chart.lines.length > 0 && <div className="chart"><LineChart points={chart.anchors} series={chart.lines} h={150} unit="%" /></div>}
      {hasFat && <div className="muted small" style={{ marginTop: 6 }}>{t('Estimates for adults from 18 to 61. They depend on how the skinfolds are measured.')}</div>}
    </div>}
    {a.simple && <div className="card">
      <h2>{t('Body composition')}</h2>
      {part(t('Fat mass'), a.simple.fat)}
      {part(t('Lean mass'), a.simple.lean)}
      {a.advanced && <div style={{ borderTop: '1px solid var(--sep-op)', marginTop: 8, paddingTop: 8 }}>
        {part(t('Fat mass'), a.advanced.fat)}
        {part(t('Bone mass'), a.advanced.bone)}
        {part(t('Residual mass'), a.advanced.residual)}
        {part(t('Muscle mass'), a.advanced.muscle)}
      </div>}
    </div>}
    {ideal && <div className="card">
      <h2>{t('Ideal weight')}</h2>
      <div style={{ fontSize: 22, fontWeight: 700 }}>{kg(ideal.minKg) + ' – ' + kg(ideal.maxKg)}</div>
      {!view && last && <div className="muted small" style={{ marginTop: 4 }}>{Number(last.w) < shownBound(ideal.minKg) ? t('Your latest weight is below this range')
        : Number(last.w) > shownBound(ideal.maxKg) ? t('Your latest weight is above this range') : t('Your latest weight is within this range')}</div>}
    </div>}
    {(missing.length > 0 || switchButton) && <div className="card">
      {missing.map(m => <div key={m} className="muted small" style={{ marginBottom: 6 }}>{MISSING[m]()}</div>)}
      {switchButton}
    </div>}
  </>
}
