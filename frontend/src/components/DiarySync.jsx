import { useEffect } from 'react'
import { useStore } from '../store/useStore.js'
import { diaryPending, diarySession, flushDiary } from '../lib/diary-session.js'

// No interface: sends what the food diary still owes and reads it back when the app opens, comes
// back to the foreground or the network returns. What still waits is also sent each time the workouts
// are found in sync ("Try again", "Sync now", a server that is back). The session checks the account itself.
const warn = e => console.warn('diary sync', e)

export default function DiarySync() {
  const uid = useStore(s => s.user?.id)
  const lastSynced = useStore(s => s.sync?.lastSynced)
  useEffect(() => {
    if (!uid) return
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
  useEffect(() => { if (uid && diaryPending(uid)) flushDiary(uid).catch(warn) }, [uid, lastSynced])
  return null
}
