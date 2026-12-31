// Refreshes the device's copy of the student's appointments (lib/agenda-cache.js).
import { useStore } from '../store/useStore.js'
import { myAgenda } from './agenda-api.js'
import { askAgenda, isAgenda, removeAgendaCopy, writeAgendaCache } from './agenda-cache.js'

// The server's own 404, which carries its `error`, is "no trainer any more" and takes the copy away; no
// other failure does, a proxy's 404 included. An answer that no longer `stands()` is dropped, and one of
// another shape is no answer. Resolves 'gone' on that 404, else whether the server answered.
export async function syncAgenda({ fetch, stands, write, clear }) {
  try {
    const value = await fetch()
    if (!isAgenda(value)) return false
    if (stands()) write(value)
  } catch (e) {
    if (e?.status !== 404 || !e.data?.error) return false
    if (stands()) clear()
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
  const asked = askAgenda()
  return syncAgenda({
    fetch: myAgenda,
    stands: () => current() && asked.stands(),
    write: value => { asked.done(); writeAgendaCache(uid, value) },
    clear: () => { asked.done(); removeAgendaCopy(uid) },
  })
}
