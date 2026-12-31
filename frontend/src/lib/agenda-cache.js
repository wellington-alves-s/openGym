// The student's appointments, kept on the device so they open without a network. One copy per
// account, apart from the synced document and the backups, never sent back. Never trusted: a value
// off shape is ignored, and so is an item off shape.

const PREFIX = 'gym_agenda_v1:'
// Counts clears, so a request still out, in this tab or another, learns that its answer is old. One
// number for every account: it outlives a clear and must not say who was here.
const GONE = 'gym_agenda_gone'
const EVENT = 'gym-agenda'

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const isText = v => typeof v === 'string'
const okItem = x => isObj(x) && isText(x.date) && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && isText(x.time) && /^\d{2}:\d{2}$/.test(x.time)
  && Number.isFinite(x.minutes) && (x.kind === 'session' || x.kind === 'assessment') && typeof x.cancelled === 'boolean'

let last = { uid: null, raw: null, value: null }

/** { trainer: { name }, items } of this account, else null. The same object until the stored value changes. */
export function readAgendaCache(uid) {
  if (!uid) return null
  try {
    const raw = localStorage.getItem(PREFIX + uid)
    if (last.uid !== uid || last.raw !== raw) {
      let v = null
      try { v = JSON.parse(raw) } catch { /* not JSON */ }
      const good = isObj(v) && isObj(v.trainer) && isText(v.trainer.name) && Array.isArray(v.items)
      last = { uid, raw, value: good ? { trainer: { name: v.trainer.name }, items: v.items.filter(okItem) } : null }
    }
    return last.value
  } catch { return null }
}

const changed = () => window.dispatchEvent(new Event(EVENT))

export function writeAgendaCache(uid, value) {
  if (!uid) return
  try { localStorage.setItem(PREFIX + uid, JSON.stringify(value)) } catch { return /* full or blocked: the next refresh asks again */ }
  changed()
}

/** Differs after every clear, and whenever the stored copy does. */
export function agendaStamp(uid) {
  try { return localStorage.getItem(GONE) + '|' + localStorage.getItem(PREFIX + uid) } catch { return '' }
}

export function clearAgendaCache(uid) {
  if (!uid) return
  try { localStorage.removeItem(PREFIX + uid) } catch { /* blocked */ }
  // After the removal, which frees the room a full storage would need for this.
  try { localStorage.setItem(GONE, String((Number(localStorage.getItem(GONE)) || 0) + 1)) } catch { /* blocked: nothing is written either */ }
  changed()
}

/** Told of every write and clear, this tab's and another's, and of a return to the app: the day may
    have turned and the next appointment passed. */
export function subscribeAgenda(fn) {
  const onStorage = e => { if (e.key === null || e.key.startsWith(PREFIX)) fn() }
  window.addEventListener(EVENT, fn)
  window.addEventListener('storage', onStorage)
  document.addEventListener('visibilitychange', fn)
  return () => {
    window.removeEventListener(EVENT, fn)
    window.removeEventListener('storage', onStorage)
    document.removeEventListener('visibilitychange', fn)
  }
}
