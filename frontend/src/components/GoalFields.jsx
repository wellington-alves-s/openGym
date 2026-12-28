// The fields of a goal ({ kcal?, p?, c?, f?, water? }); an empty one is no goal for it. The macros are
// typed in grams or as % of the calories, and kept in grams. `suggest` shows as the placeholder.
import { useState } from 'react'
import { GOAL_LIMITS } from '../lib/diet.js'
import { parseDecimal, parseGrouped } from '../lib/foods.js'
import { gramsOfPercent, percentOfGrams } from '../lib/goals.js'
import { t } from '../lib/i18n.js'
import { NumberInput, unitLabel } from './DietItemSheet.jsx'

const MACROS = [['p', () => t('Protein goal')], ['c', () => t('Carbohydrate goal')], ['f', () => t('Fat goal')]]

export default function GoalFields({ value = {}, suggest = {}, onChange, style }) {
  const [pct, setPct] = useState(false)
  const kcal = value.kcal ?? suggest.kcal
  const percent = pct && kcal > 0

  // → what onChange answers: false keeps the field from counting the value as taken
  const set = (key, n) => {
    const next = { ...value }
    if (n === null) delete next[key]
    else next[key] = n
    return onChange(next)
  }
  const field = (key, label, unit, asPercent) => {
    const shown = n => (n === undefined ? undefined : asPercent ? percentOfGrams(kcal, n, key) : Math.round(n))
    const grams = n => (asPercent ? gramsOfPercent(kcal, n, key) : n)
    const parse = (text, read) => {
      if (!text.trim()) return null
      const n = read(text)
      return n >= 0 && grams(n) <= GOAL_LIMITS[key] ? n : undefined
    }
    // the unit is in the key, so a text typed in one is never read in the other
    return <NumberInput key={key + asPercent} label={label} unit={unit} read={asPercent ? parseDecimal : parseGrouped} style={style} parse={parse} placeholder={shown(suggest[key])}
      value={value[key] === undefined ? undefined : asPercent ? shown(value[key]) : value[key]}
      error={t('Enter a number, or leave it empty.')} onValid={n => set(key, n === null ? null : grams(n))} />
  }

  return <>
    {field('kcal', t('Calorie goal (kcal)'), 'kcal')}
    <div className="chips" style={{ marginTop: 10 }}>
      <button type="button" className={'chip nocap' + (percent ? '' : ' on')} aria-pressed={!percent} style={percent ? style : undefined} onClick={() => setPct(false)}>g</button>
      <button type="button" className={'chip nocap' + (percent ? ' on' : '')} aria-pressed={percent} disabled={!(kcal > 0)}
        style={percent ? undefined : { ...style, opacity: kcal > 0 ? undefined : 0.4 }} onClick={() => setPct(true)}>%</button>
    </div>
    {MACROS.map(([key, label]) => field(key, unitLabel(label(), percent ? '%' : 'g'), percent ? '%' : 'g', percent))}
    {field('water', t('Water goal (ml)'), 'ml')}
  </>
}
