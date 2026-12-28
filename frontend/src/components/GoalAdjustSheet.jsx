// The student's own goal for the menu on screen, filled with the one in effect. `onSave(values)` gets whole
// numbers, an emptied field left out; `{}` goes back to the prescribed.
import { useState } from 'react'
import { GOAL_KEYS, sameGoal } from '../lib/goals.js'
import { t } from '../lib/i18n.js'
import { useCloseOnAccountChange, useKeyboardLift } from './DietItemSheet.jsx'
import GoalFields from './GoalFields.jsx'
import { Button } from './ui.jsx'

// sums of foods come with decimals
const rounded = goal => Object.fromEntries(GOAL_KEYS.filter(k => goal[k] !== undefined).map(k => [k, Math.round(goal[k])]))

export default function GoalAdjustSheet({ goal, prescribed, canReset, onSave, close }) {
  const [opened] = useState(() => rounded(goal))
  const [value, setValue] = useState(opened)
  const lift = useKeyboardLift()
  useCloseOnAccountChange(close)
  const save = values => { close(); onSave(values) }
  // untouched, it writes nothing over what may have come from another device meanwhile
  const saveTyped = e => {
    // as the diet sheets: not while a field shows an error
    if (e.currentTarget.closest('.sheet').querySelector('[aria-invalid="true"]')) return
    if (sameGoal(rounded(value), opened)) close()
    else save(rounded(value))
  }
  return <div {...lift}>
    <h3>{t('Adjust goal')}</h3>
    <GoalFields value={value} suggest={prescribed} onChange={setValue} />
    <div style={{ height: 14 }} />
    {/* preventDefault: the tap must not blur that field, which would hide its error first */}
    <Button variant="primary" onMouseDown={e => e.preventDefault()} onClick={saveTyped}>{t('Save')}</Button>
    {canReset && <Button variant="ghost" onClick={() => save({})}>{t('Back to prescribed')}</Button>}
  </div>
}
