// The student's own goal for the menu on screen, filled with the one in effect. `onSave(values)` gets whole
// numbers, an emptied field left out; `{}` goes back to the prescribed.
import { useState } from 'react'
import { GOAL_KEYS } from '../lib/goals.js'
import { t } from '../lib/i18n.js'
import { useCloseOnAccountChange, useKeyboardLift } from './DietItemSheet.jsx'
import GoalFields from './GoalFields.jsx'
import { Button } from './ui.jsx'

// sums of foods come with decimals
const rounded = goal => Object.fromEntries(GOAL_KEYS.filter(k => goal[k] !== undefined).map(k => [k, Math.round(goal[k])]))

export default function GoalAdjustSheet({ goal, prescribed, canReset, onSave, close }) {
  const [value, setValue] = useState(() => rounded(goal))
  const lift = useKeyboardLift()
  useCloseOnAccountChange(close)
  const save = values => { close(); onSave(values) }
  return <div {...lift}>
    <h3>{t('Adjust goal')}</h3>
    <GoalFields value={value} suggest={prescribed} onChange={setValue} />
    <div style={{ height: 14 }} />
    {/* as the diet sheets: not while a field shows an error, and the tap must not blur it first */}
    <Button variant="primary" onMouseDown={e => e.preventDefault()}
      onClick={e => { if (!e.currentTarget.closest('.sheet').querySelector('[aria-invalid="true"]')) save(rounded(value)) }}>{t('Save')}</Button>
    {canReset && <Button variant="ghost" onClick={() => save({})}>{t('Back to prescribed')}</Button>}
  </div>
}
