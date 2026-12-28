// Kcal per day against each day's goal. A day with no record has no bar and keeps its goal mark.
import { fmtDate } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { whole } from './DiaryMealSheet.jsx'

const W = 340, H = 120, TOP = 6, BASE = 104

export default function DayBars({ bars, label }) {
  const max = Math.max(1, ...bars.flatMap(b => [b.kcal ?? 0, b.goal ?? 0]))
  const slot = W / Math.max(bars.length, 7)   // the first days of a period stay narrow
  const y = v => BASE - v / max * (BASE - TOP)
  return <>
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={label} style={{ display: 'block', marginTop: 8 }}>
      {bars.map((b, i) => <g key={b.date}>
        <title>{[
          `${fmtDate(b.date)}: ${b.kcal === null ? t('Not recorded') : `${whole(b.kcal)} kcal`}`,
          b.goal !== undefined && t('Goal: {0}', `${whole(b.goal)} kcal`),
        ].filter(Boolean).join(' · ')}</title>
        <rect x={i * slot} y="0" width={slot} height={BASE} fill="transparent" />
        {b.kcal > 0 && <rect x={i * slot + slot * 0.2} y={y(b.kcal)} width={slot * 0.6} height={BASE - y(b.kcal)} rx="2" fill="var(--acc)" />}
        {b.goal !== undefined && <line x1={i * slot + slot * 0.1} x2={i * slot + slot * 0.9} y1={y(b.goal)} y2={y(b.goal)} stroke="var(--yellow)" strokeWidth="2" />}
        {(bars.length <= 10 || i % 5 === 0) && <text x={i * slot + slot / 2} y={H - 4} textAnchor="middle" fontSize="9.5" fill="var(--label-2)">{+b.date.slice(8)}</text>}
      </g>)}
    </svg>
    {bars.some(b => b.goal !== undefined) && <div className="small dim"><span aria-hidden="true" style={{ color: 'var(--yellow)' }}>━ </span>{t('Goal')}</div>}
  </>
}
