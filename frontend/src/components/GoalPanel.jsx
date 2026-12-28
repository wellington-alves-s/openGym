// What is left of the day's goal, the macros against theirs and the water. `view` is dayView's (lib/diary.js).
// `compact` is the Home card's: only what is left, the macro bars and the water, with nothing to tap.
import { menuTotals } from '../lib/diet.js'
import { dateLocale, t } from '../lib/i18n.js'
import { whole } from './DiaryMealSheet.jsx'
import { Button } from './ui.jsx'

const MACROS = [['p', () => t('Protein')], ['c', () => t('Carbohydrate')], ['f', () => t('Fat')]]
export const litres = ml => (ml / 1000).toLocaleString(dateLocale(), { maximumFractionDigits: 2 })

// A goal of 0 is one too: anything eaten fills it.
function Bar({ label, eaten, goal }) {
  const pct = Math.round(100 * (goal > 0 ? Math.min(1, eaten / goal) : eaten > 0 ? 1 : 0))
  return <div className="prog-bar" style={{ marginTop: 4 }} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: pct + '%' }} /></div>
}

export default function GoalPanel({ view, compact, waterRefused, onAdjust, onWater, onEditWater }) {
  const { eaten, goal, prescribed, adjusted, menu, water } = view
  const hasKcal = goal.kcal !== undefined
  const left = hasKcal ? Math.round(goal.kcal) - Math.round(eaten.kcal) : 0
  const mine = key => adjusted?.[key] !== undefined
  const note = key => mine(key) && <span className="dim"> · {t('adjusted by you')}</span>

  return <div className={compact ? undefined : 'card'} style={compact ? { marginTop: 8 } : undefined}>
    <div className="row between" style={{ alignItems: 'flex-start', gap: 8 }}>
      <div style={{ minWidth: 0 }}>
        <strong>{!hasKcal ? `${whole(eaten.kcal)} kcal` : left < 0 ? t('{0} kcal over', whole(-left)) : t('{0} kcal left', whole(left))}</strong>
        {hasKcal && <div className="small dim">{[
          t('{0} of {1} kcal', whole(eaten.kcal), whole(goal.kcal)),
          mine('kcal') && (prescribed.kcal !== undefined ? t('adjusted by you (prescribed {0})', whole(prescribed.kcal)) : t('adjusted by you')),
        ].filter(Boolean).join(' · ')}</div>}
      </div>
      {onAdjust && <Button size="sm" variant="tinted" style={{ flex: 'none' }} onClick={onAdjust}>{t('Adjust goal')}</Button>}
    </div>
    {MACROS.map(([key, label]) => (compact && goal[key] === undefined ? null : <div key={key} style={{ marginTop: 8 }}>
      <div className="row between small">
        <span>{label()}{note(key)}</span>
        <span className="dim">{goal[key] === undefined ? whole(eaten[key]) : t('{0} of {1}', whole(eaten[key]), whole(goal[key]))} g</span>
      </div>
      {goal[key] !== undefined && <Bar label={label()} eaten={eaten[key]} goal={goal[key]} />}
    </div>))}
    {!compact && <div className="small dim" style={{ marginTop: 8 }}>{t('Fibre {0} g', whole(eaten.fib))}</div>}
    <div data-water style={{ marginTop: 8 }}>
      <div className="row between small" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span>{t('Water')}{note('water')} <span className="dim">{mine('water') && '· '}{goal.water === undefined ? litres(water) : t('{0} of {1}', litres(water), litres(goal.water))} L</span></span>
        {!compact && <span className="row" style={{ gap: 6 }}>
          {[200, 500].map(ml => <Button key={ml} size="sm" onClick={() => onWater(ml)}>{`+${ml}`}</Button>)}
          <Button size="sm" icon="pencil" aria-label={t('Edit water')} onClick={onEditWater} />
        </span>}
      </div>
      {waterRefused && <div className="small" role="alert" style={{ marginTop: 4, color: 'var(--red)' }}>{t('Not saved')}</div>}
    </div>
    {!compact && (eaten.partial || (menu && menuTotals(menu).partial)) && <div className="small dim" style={{ marginTop: 8 }}>{t('Does not include items without values.')}</div>}
  </div>
}
