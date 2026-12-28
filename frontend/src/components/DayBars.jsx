// Kcal per day against each day's goal. A day with no record has no bar and keeps its goal mark.
import { fmtDate } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { whole } from './DiaryMealSheet.jsx'

const W = 340, TOP = 6, BASE = 104   // the width stretches to the card, the height does not

export default function DayBars({ bars, label }) {
  const max = Math.max(1, ...bars.flatMap(b => [b.kcal ?? 0, b.goal ?? 0]))
  const slots = Math.max(bars.length, 7)   // the first days of a period stay narrow
  const slot = W / slots
  const y = v => BASE - v / max * (BASE - TOP)
  return <>
    <svg viewBox={`0 0 ${W} ${BASE}`} width="100%" height={BASE} preserveAspectRatio="none" role="img" aria-label={label} style={{ display: 'block', marginTop: 8 }}>
      {bars.map((b, i) => <g key={b.date}>
        <title>{[
          `${fmtDate(b.date)}: ${b.kcal === null ? t('Not recorded') : `${whole(b.kcal)} kcal`}`,
          b.goal !== undefined && t('Goal: {0}', `${whole(b.goal)} kcal`),
        ].filter(Boolean).join(' · ')}</title>
        <rect x={i * slot} y="0" width={slot} height={BASE} fill="transparent" />
        {b.kcal > 0 && <rect x={i * slot + slot * 0.2} y={y(b.kcal)} width={slot * 0.6} height={BASE - y(b.kcal)} rx="2" fill="var(--acc)" />}
        {b.goal !== undefined && <line x1={i * slot + slot * 0.1} x2={i * slot + slot * 0.9} y1={y(b.goal)} y2={y(b.goal)} stroke="var(--yellow)" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
      </g>)}
    </svg>
    {/* outside the drawing, so the text keeps its size; ltr as the drawing is */}
    <div className="small dim" dir="ltr" aria-hidden="true" style={{ display: 'flex', marginTop: 4 }}>
      {bars.map((b, i) => <span key={b.date} style={{ flex: 'none', width: `${100 / slots}%`, display: 'flex', justifyContent: 'center' }}>{(bars.length <= 10 || i % 5 === 0) && +b.date.slice(8)}</span>)}
    </div>
    {bars.some(b => b.goal !== undefined) && <div className="small dim"><span aria-hidden="true" style={{ display: 'inline-block', width: 14, height: 2, marginInlineEnd: 6, verticalAlign: 'middle', background: 'var(--yellow)' }} />{t('Goal')}</div>}
  </>
}
