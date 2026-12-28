// The day's total of water, typed. An empty field is none.
import { useState } from 'react'
import { GOAL_LIMITS } from '../lib/diet.js'
import { parseGrouped } from '../lib/foods.js'
import { t } from '../lib/i18n.js'
import { NumberInput, unitLabel, useCloseOnAccountChange, useKeyboardLift } from './DietItemSheet.jsx'
import { Button } from './ui.jsx'

const parse = (text, read) => {
  const n = text.trim() ? read(text) : 0
  return n >= 0 && n <= GOAL_LIMITS.water ? n : undefined
}

export default function WaterSheet({ ml, onSave, close }) {
  const [value, setValue] = useState(ml)
  const lift = useKeyboardLift()
  useCloseOnAccountChange(close)
  // untouched, it writes nothing over what may have come from another device meanwhile
  const save = e => {
    // as the diet sheets: a field showing an error holds something else than what would be saved
    if (e.currentTarget.closest('.sheet').querySelector('[aria-invalid="true"]')) return
    close()
    if (value !== ml) onSave(value)
  }
  return <div {...lift}>
    <h3>{t('Water')}</h3>
    <NumberInput label={unitLabel(t('Water'), 'ml')} unit="ml" read={parseGrouped} value={value} parse={parse}
      error={t('Enter a number, or leave it empty.')} onValid={setValue} />
    <div style={{ height: 14 }} />
    {/* preventDefault: the tap must not blur that field, which would hide its error first */}
    <Button variant="primary" onMouseDown={e => e.preventDefault()} onClick={save}>{t('Save')}</Button>
  </div>
}
