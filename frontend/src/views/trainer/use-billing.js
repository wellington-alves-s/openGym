// GET /api/trainer/billing for a trainer's money screens. Kept in memory only: nothing financial is stored.
import { useCallback, useEffect, useRef, useState } from 'react'
import { getBilling } from '../../lib/billing-api.js'

/** `data` is null while loading, 'failed' when it could not be read, else the getBilling() answer.
    `apply(student)` swaps one entry after a write. */
export function useBilling() {
  const [data, setData] = useState(null)
  const latest = useRef(0)
  const load = useCallback(async () => {
    const mine = ++latest.current
    try {
      const answer = await getBilling()
      if (!answer?.students || !answer.settings) throw new Error('bad answer')
      if (mine === latest.current) setData(answer)
    } catch {
      // A reload that failed leaves what is shown.
      if (mine === latest.current) setData(prev => (prev?.students ? prev : 'failed'))
    }
  }, [])
  const apply = useCallback(student => {
    latest.current++   // a read sent before the write must not undo it
    setData(prev => (prev?.students ? { ...prev, students: prev.students.map(s => (s.id === student.id ? student : s)) } : prev))
  }, [])
  useEffect(() => { load() }, [load])
  return { data, load, apply }
}
