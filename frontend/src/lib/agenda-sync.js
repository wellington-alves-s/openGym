// Refreshes the device's copy of the student's appointments (lib/agenda-cache.js).
import { useStore } from '../store/useStore.js'
import { myAgenda } from './agenda-api.js'
import { agendaStamp, clearAgendaCache, writeAgendaCache } from './agenda-cache.js'

// A 404 is "no trainer any more" and takes the copy away; no other error does. An answer asked for
// before a clear or a newer write is old, and is dropped. Resolves 'gone' on a 404, else whether
// the server answered.
export async function syncAgenda({ fetch, stamp, write, clear }) {
  const before = stamp()
  try {
    const value = await fetch()
    if (stamp() === before) write(value)
  } catch (e) {
    if (e?.status !== 404) return false
    if (stamp() === before) clear()
    return 'gone'
  }
  return true
}

/** Asks for this account's appointments. Never rejects. */
export async function refreshAgenda(uid) {
  if (!uid) return false
  // An answer that lands after a sign-out or a switch of account, in this tab or another of this
  // browser (gym_owner), is never acted on.
  const current = () => useStore.getState().user?.id === uid && (localStorage.getItem('gym_owner') ?? uid) === uid
  return syncAgenda({
    fetch: myAgenda,
    stamp: () => agendaStamp(uid),
    write: value => { if (current()) writeAgendaCache(uid, value) },
    clear: () => { if (current()) clearAgendaCache(uid) },
  })
}
