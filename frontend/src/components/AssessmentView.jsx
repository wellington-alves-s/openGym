// A concluded physical assessment, read: what was measured and what the app works out from it. No verdicts. The
// trainer's page and the student's show it. `unit`: the reader's 'kg' or 'lb'.
import { measuredSections, resultSections, validContent } from '../lib/assessments.js'
import { fmtDate } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { dateOf } from './VersionsSheet.jsx'

const Sections = ({ sections }) => sections.map(s => <div className="card" key={s.title}>
  <h2>{s.title}</h2>
  {s.tables.map((rows, i) => <div key={i} style={i ? { borderTop: '1px solid var(--sep-op)', marginTop: 8, paddingTop: 8 } : undefined}>
    {rows.map(([label, value]) => <div key={label} className="row between" style={{ padding: '4px 0', gap: 8 }}><span>{label}</span><b>{value}</b></div>)}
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
  </>
}
