import { useEffect } from 'react'
import { useStore } from '../store/useStore.js'
import { diarySession } from '../lib/diary-session.js'

// No interface: sends what the food diary still owes and reads it back when the app opens, comes
// back to the foreground or the network returns. The session checks the account itself.
export default function DiarySync() {
  const uid = useStore(s => s.user?.id)
  useEffect(() => {
    if (!uid) return
    const warn = e => console.warn('diary sync', e)
    const run = () => {
      const session = diarySession(uid)
      session.flush().catch(warn)
      session.load().catch(warn)
    }
    const onVisible = () => { if (document.visibilityState === 'visible') run() }
    run()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', run)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', run)
    }
  }, [uid])
  return null
}
