// The student's concluded physical assessments, kept on the device so they open without a network.
// Health data: one copy per account, apart from the synced document and the backups, never sent
// back. Never trusted: a record off shape is ignored.

const PREFIX = 'gym_assessments_v1:'
// Counts removals and clears, so a request still out, in this tab or another, learns that its answer
// is old. One number for every account: it outlives a clear and must not say who was here.
const GONE = 'gym_assessments_gone'
const EVENT = 'gym-assessments'
const NONE = []

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const isText = v => typeof v === 'string'
const okRecord = r => isObj(r) && isText(r.id) && isText(r.note) && isText(r.date) && /^\d{4}-\d{2}-\d{2}$/.test(r.date)
  && Number.isFinite(r.concludedAt) && isObj(r.profile) && isObj(r.values) && Object.values(r.values).every(Number.isFinite)

let last = { uid: null, raw: null, list: NONE }

/** The valid records of this account. The same array until the stored value changes. */
export function readAssessmentCache(uid) {
  if (!uid) return NONE
  try {
    const raw = localStorage.getItem(PREFIX + uid)
    if (last.uid !== uid || last.raw !== raw) {
      let list = null
      try { list = JSON.parse(raw) } catch { /* not JSON */ }
      const good = Array.isArray(list) ? list.filter(okRecord) : NONE
      last = { uid, raw, list: good.length ? good : NONE }
    }
    return last.list
  } catch { return NONE }
}

const changed = () => window.dispatchEvent(new Event(EVENT))

export function writeAssessmentCache(uid, list) {
  if (!uid) return
  try { localStorage.setItem(PREFIX + uid, JSON.stringify(list)) } catch { return /* full or blocked: the next refresh asks again */ }
  changed()
}

/** Differs after every removal or clear, and whenever the stored copy does. */
export function assessmentStamp(uid) {
  try { return localStorage.getItem(GONE) + '|' + localStorage.getItem(PREFIX + uid) } catch { return '' }
}

// After the removal itself, which frees the room a full storage would need for this.
const count = () => {
  try { localStorage.setItem(GONE, String((Number(localStorage.getItem(GONE)) || 0) + 1)) } catch { /* blocked: nothing is written either */ }
}

export function removeFromAssessmentCache(uid, id) {
  if (!uid) return
  const list = readAssessmentCache(uid)
  if (list.some(r => r.id === id)) writeAssessmentCache(uid, list.filter(r => r.id !== id))
  count()
}

export function clearAssessmentCache(uid) {
  if (!uid) return
  try { localStorage.removeItem(PREFIX + uid) } catch { /* blocked */ }
  count()
  changed()
}

/** Told of every write and clear, this tab's and another's. */
export function subscribeAssessments(fn) {
  const onStorage = e => { if (e.key === null || e.key.startsWith(PREFIX)) fn() }
  window.addEventListener(EVENT, fn)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(EVENT, fn)
    window.removeEventListener('storage', onStorage)
  }
}
