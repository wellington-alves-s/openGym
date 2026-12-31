// A concluded physical assessment, read: what was measured and what the app works out from it. No verdicts. The
// trainer's page and the student's show it. `unit`: the reader's 'kg' or 'lb'.
import { measuredSections, resultSections, validContent } from '../lib/assessments.js'
import { partSections } from '../lib/assessment-tests.js'
import { fmtDate } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { dateOf } from './VersionsSheet.jsx'

// Labels repeat (two 1RMs), so the keys carry the position. `long`, for the tests and the posture: a value too long
// to sit beside its label goes under it, and the analysis goes under both.
const Sections = ({ sections, long }) => sections.map(s => <div className="card" key={s.title}>
  <h2>{s.title}</h2>
  {s.hint && <p className="small muted" style={{ marginTop: 0 }}>{s.hint}</p>}
  {s.rows.map(([label, value, note], i) => !long
    ? <div key={label + i} className="row between" style={{ padding: '4px 0', gap: 8 }}><span>{label}</span><b>{value}</b></div>
    : <div key={label + i} style={{ padding: '4px 0', overflowWrap: 'anywhere' }}>
      <div className="row between" style={{ gap: 8, flexWrap: 'wrap' }}><span style={{ minWidth: 0 }}>{label}</span><b style={{ minWidth: 0, marginInlineStart: 'auto', textAlign: 'end' }}>{value}</b></div>
      {note && <div className="small muted" style={{ whiteSpace: 'pre-wrap' }}>{note}</div>}
    </div>)}
</div>)

export const AssessmentResults = ({ content, unit }) => <Sections sections={resultSections(content, unit)} />

export default function AssessmentView({ record, unit }) {
  const { date, note } = validContent(record)
  return <>
    <div className="card">
      <strong>{t('Assessed on {0}', fmtDate(date, true, true))}</strong>
      {record.updatedAt > record.concludedAt && <div className="small dim">{t('Last changed {0}', dateOf(record.updatedAt))}</div>}
    </div>
    <Sections sections={measuredSections(record, unit, day => fmtDate(day, true, true))} />
    <AssessmentResults content={record} unit={unit} />
    {note && <div className="card">
      <h2>{t('Note')}</h2>
      <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{note}</div>
    </div>}
    <Sections long sections={partSections(record, unit, day => fmtDate(day, true, true))} />
  </>
}
