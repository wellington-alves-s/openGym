import { useEffect } from 'react'
import { useStore } from '../store/useStore.js'
import { refreshAssessments } from '../lib/assessment-sync.js'

// No interface: keeps the student's copy of their assessments current when the app opens, comes
// back to the foreground or the network returns.
export default function AssessmentSync() {
  const uid = useStore(s => s.user?.id)
  useEffect(() => {
    const run = () => { refreshAssessments(uid) }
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
