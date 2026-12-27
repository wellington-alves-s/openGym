import { useEffect } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { studentDiet, studentDietRev } from '../lib/trainer-api.js'
import { syncDiet } from '../lib/diet-sync.js'
import { clearDietCache, readDietCache, writeDietCache } from '../lib/diet-cache.js'

// No interface: keeps a student's diet plan current when the app opens, comes back to the
// foreground or the network returns. A switch of account, or of the link to a trainer, starts over
// and throws away whatever was still in flight.
export default function DietSync() {
  const uid = useStore(s => s.user?.id)
  const linked = useStore(s => !!s.user?.trainer)
  useEffect(() => {
    let alive = true, busy = false
    // Health data: an answer that lands after a sign-out or a switch of account, in this tab or
    // another of this browser (gym_owner), is never written.
    const current = () => alive && useStore.getState().user?.id === uid && (localStorage.getItem('gym_owner') ?? uid) === uid
    const cache = {
      read: () => readDietCache(uid),
      write: rec => { if (current()) writeDietCache(uid, rec) },
      clear: () => { if (current()) clearDietCache(uid) },
    }
    const run = async () => {
      if (busy) return
      busy = true
      try {
        await syncDiet({
          fetchRev: studentDietRev, fetchDiet: studentDiet, cache,
          notify: () => { if (current()) useUI.getState().toast(t('Your trainer updated your diet plan')) }
        })
      } catch (e) { console.warn('diet sync', e) } finally { busy = false }
    }
    const onVisible = () => { if (document.visibilityState === 'visible') run() }
    run()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', run)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', run)
    }
  }, [uid, linked])
  return null
}
