// The day's total of water, typed. An empty field is none.
import { useState } from 'react'
import { GOAL_LIMITS } from '../lib/diet.js'
import { parseDecimal } from '../lib/foods.js'
import { t } from '../lib/i18n.js'
import { NumberInput, unitLabel, useCloseOnAccountChange, useKeyboardLift } from './DietItemSheet.jsx'
import { Button } from './ui.jsx'

const parse = text => {
  const n = text.trim() ? parseDecimal(text) : 0
  return n >= 0 && n <= GOAL_LIMITS.water ? n : undefined
}

export default function WaterSheet({ ml, onSave, close }) {
  const [value, setValue] = useState(ml)
  const lift = useKeyboardLift()
  useCloseOnAccountChange(close)
  // untouched, it writes nothing over what may have come from another device meanwhile
  const save = () => { close(); if (value !== ml) onSave(value) }
  return <div {...lift}>
    <h3>{t('Water')}</h3>
    <NumberInput label={unitLabel(t('Water'), 'ml')} unit="ml" value={value} parse={parse}
      error={t('Enter a number, or leave it empty.')} onValid={setValue} />
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={save}>{t('Save')}</Button>
  </div>
}
