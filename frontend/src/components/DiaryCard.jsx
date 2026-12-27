// A student's way to their food diary from Home, with today's numbers. There for a linked student,
// and after the link ends for one who has a diary.
import { useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useDiary } from '../lib/diary-session.js'
import { readDietCache, subscribeDiet } from '../lib/diet-cache.js'
import { todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { isStudent } from '../lib/roles.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { viewOf } from './DiaryDay.jsx'
import { whole } from './DiaryMealSheet.jsx'
import Icon from './Icon.jsx'

function Today({ uid, linked }) {
  const nav = useNavigate()
  const state = useDiary(uid)
  const planRec = useSyncExternalStore(subscribeDiet, () => readDietCache(uid))
  if (!linked && !state.index.length) return null
  const { view } = viewOf(state, todayISO(), planRec)
  const logged = view.rows.filter(r => r.entry).length
  return <div className="card tappable" style={{ cursor: 'pointer' }} {...tappable(() => nav('/diet', { state: { from: '/home' } }))}>
    <div className="row between">
      <div className="row" style={{ gap: 9, minWidth: 0 }}>
        <span className="lrow-i" style={{ background: 'var(--green)' }}><Icon name="clipboard" /></span>
        <div style={{ minWidth: 0 }}>
          <div className="ttl">{t('Food diary')}</div>
          <div className="small dim">
            {t('{0} of {1} meals logged', logged, view.rows.length)} · {view.target ? t('{0} of {1} kcal', whole(view.eaten.kcal), whole(view.target.kcal)) : `${whole(view.eaten.kcal)} kcal`}
          </div>
        </div>
      </div>
      <Icon name="chevronRight" className="chev" />
    </div>
  </div>
}

// Outside the session's hook: no diary is opened for an account that is no student's.
export default function DiaryCard() {
  const user = useStore(s => s.user)
  return isStudent(user) ? <Today key={user.id} uid={user.id} linked={!!user.trainer} /> : null
}
