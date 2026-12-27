// GET /api/trainer/cashbook for "My cash". Kept in memory only, like the billing beside it.
import { useCallback, useEffect, useRef, useState } from 'react'
import { getCashbook } from '../../lib/cashbook-api.js'

/** `book` is null while loading, 'failed' when it could not be read, else { categories, entries }.
    `load()` resolves to what it read, or null; `saved(cashbook)` takes a write's answer. */
export function useCashbook() {
  const [book, setBook] = useState(null)
  const latest = useRef(0)
  const load = useCallback(async () => {
    const mine = ++latest.current
    try {
      const answer = await getCashbook()
      if (!answer?.categories || !answer.entries) throw new Error('bad answer')
      if (mine === latest.current) setBook(answer)
      return answer
    } catch {
      // A reload that failed leaves what is shown.
      if (mine === latest.current) setBook(prev => (prev?.entries ? prev : 'failed'))
      return null
    }
  }, [])
  const saved = useCallback(cashbook => {
    latest.current++   // a read sent before the write must not undo it
    setBook(cashbook)
  }, [])
  useEffect(() => { load() }, [load])
  return { book, load, saved }
}
