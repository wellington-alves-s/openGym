import { t } from '../lib/i18n.js'
import { MUSCLE_NAME } from '../lib/muscles.js'

/** One bar per muscle, `rows` as trainedFatigue gives them. */
export function FatigueBars({ rows }) {
  return <div>{rows.map(({ muscle, pct }) => <div key={muscle} className="mrow" data-muscle={muscle}>
    <span className="nm">{t(MUSCLE_NAME[muscle])}</span>
    <span className="bar"><i style={{ width: pct + '%' }} /></span>
    <span className="v"><bdi dir="ltr">{pct}%</bdi></span>
  </div>)}</div>
}
