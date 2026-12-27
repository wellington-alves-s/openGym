// A student's way to their diet plan from Home. Read from the device's copy only (DietSync keeps it
// current), so without a plan it is not there at all.
import { useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { readDietCache, subscribeDiet } from '../lib/diet-cache.js'
import { isStudent } from '../lib/roles.js'
import { t } from '../lib/i18n.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import Icon from './Icon.jsx'

export default function DietNotice() {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const plan = useSyncExternalStore(subscribeDiet, () => readDietCache(user?.id))
  if (!isStudent(user) || !plan) return null
  return <div className="card tappable" style={{ cursor: 'pointer' }} {...tappable(() => nav('/diet', { state: { from: '/home' } }))}>
    <div className="row between">
      <div className="row" style={{ gap: 9, minWidth: 0 }}>
        <span className="lrow-i" style={{ background: 'var(--green)' }}><Icon name="clipboard" /></span>
        <div className="ttl">{t('Meal plan')}</div>
      </div>
      <Icon name="chevronRight" className="chev" />
    </div>
  </div>
}
