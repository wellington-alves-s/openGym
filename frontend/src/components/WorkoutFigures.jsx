import { t } from '../lib/i18n.js'
import { MUSCLE_NAME } from '../lib/muscles.js'
import { fmtNum } from '../lib/format.js'
import { fmtDuration } from '../lib/duration.js'

/** One bar per muscle, `rows` as trainedFatigue gives them. */
export function FatigueBars({ rows }) {
  return <div>{rows.map(({ muscle, pct }) => <div key={muscle} className="mrow" data-muscle={muscle}>
    <span className="nm">{t(MUSCLE_NAME[muscle])}</span>
    <span className="bar"><i style={{ width: pct + '%' }} /></span>
    <span className="v"><bdi dir="ltr">{pct}%</bdi></span>
  </div>)}</div>
}

/** `kcal` as caloriesOf gives it for the body weight `kg`; without one, the invitation to log it. */
export function CaloriesTile({ kcal, kg, className = '' }) {
  return <div className={'tile ' + className} data-figure="calories">
    <div className="l">{t('Calories (estimated)')}</div>
    {kg > 0
      ? <div className="v"><bdi dir="ltr">≈ {fmtNum(kcal ?? 0)} kcal</bdi></div>
      : <div className="small muted">{t('Log your body weight to see calories.')}</div>}
  </div>
}

/** Where the time went, `split` as timeSplit gives it: nothing when no set was measured. */
export function TimeSplitBar({ split }) {
  if (!split) return null
  const parts = [['prep', t('Preparation')], ['exec', t('Execution')], ['rest', t('Rest')], ['other', t('Other')]]
    .filter(([key]) => split[key] > 0)
  return <div className="tsplit">
    <h4 className="sec">{t('Time split')}</h4>
    <div className="tsplit-bar" aria-hidden="true">{parts.map(([key]) => <i key={key} className={key} style={{ flexGrow: split[key] }} />)}</div>
    <ul>{parts.map(([key, label]) => <li key={key} data-part={key}>
      <i className={key} aria-hidden="true" /><span>{label}</span><bdi dir="ltr">{fmtDuration(split[key])}</bdi>
    </li>)}</ul>
  </div>
}
