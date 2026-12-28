// The diary's own IndexedDB ('opengym-diary', one key-value store): apart from localStorage, whose
// little room belongs to the workouts. Without IndexedDB (a private window, a blocked open) it is a
// Map, and `ready` answers false so the screen can say nothing is kept.

const DB = 'opengym-diary'
const STORE = 'kv'

const done = tx => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve()
  tx.onerror = e => reject(tx.error || e.target.error)   // tx.error is only set once it aborts
  tx.onabort = () => reject(tx.error || new Error('aborted'))
})

export function openDiaryDb({ idb = globalThis.indexedDB } = {}) {
  const mem = new Map()
  let db = null
  const connect = async () => {
    const conn = await new Promise((resolve, reject) => {
      const r = idb.open(DB, 1)
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE) }
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
      r.onblocked = () => reject(new Error('blocked'))
    })
    conn.onversionchange = () => conn.close()
    db = conn
  }
  const ready = (async () => {
    if (!idb) return false
    try { await connect(); return true } catch { return false }
  })()

  // `work` makes its requests at once and returns a reader of the result. A browser may drop the
  // connection of an app in the background: it is opened again, once for all who find it dead, and
  // `work` runs a second time, so it must be pure. `db` never goes back to null, which is the Map.
  let reopening = null
  const run = async (mode, work, retry = true) => {
    const used = db
    try {
      const tx = used.transaction(STORE, mode)
      const result = work(tx.objectStore(STORE))
      await done(tx)
      return result()
    } catch (e) {
      if (!retry || !['InvalidStateError', 'UnknownError'].includes(e?.name)) throw e
      if (db === used) await (reopening ??= connect().finally(() => { reopening = null }))
      return run(mode, work, false)
    }
  }

  return {
    ready,
    async get(key) {
      await ready
      if (!db) return mem.get(key)
      return run('readonly', store => { const r = store.get(key); return () => r.result })
    },
    async set(key, value) {
      await ready
      if (!db) return void mem.set(key, value)
      await run('readwrite', store => { store.put(value, key); return () => {} })
    },
    // Read and write in one transaction, so two tabs never write over each other.
    async update(key, fn) {
      await ready
      if (!db) {
        const next = fn(mem.get(key))
        mem.set(key, next)
        return next
      }
      return run('readwrite', store => {
        let next
        const r = store.get(key)
        r.onsuccess = () => { next = fn(r.result); store.put(next, key) }
        return () => next
      })
    },
    async remove(prefix) {
      await ready
      if (!db) {
        for (const key of [...mem.keys()]) if (key.startsWith(prefix)) mem.delete(key)
        return
      }
      await run('readwrite', store => { store.delete(IDBKeyRange.bound(prefix, prefix + '\uffff')); return () => {} })
    },
  }
}
