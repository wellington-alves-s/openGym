import { useEffect } from 'react'
import { useStore } from '../store/useStore.js'
import { refreshAgenda } from '../lib/agenda-sync.js'

// No interface: keeps the student's copy of their appointments current when the app opens, comes
// back to the foreground or the network returns, and when the link to a trainer changes.
export default function AgendaSync() {
  const uid = useStore(s => s.user?.id)
  const linked = useStore(s => !!s.user?.trainer)
  useEffect(() => {
    const run = () => { refreshAgenda(uid) }
    const onVisible = () => { if (document.visibilityState === 'visible') run() }
    run()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', run)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', run)
    }
  }, [uid, linked])
  return null
}
