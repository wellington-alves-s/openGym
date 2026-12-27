// The student's published diet plan, kept on the device so it opens without a network. Health data:
// one copy per account, apart from the synced document. Never trusted: anything off shape reads as
// no plan at all.

const PREFIX = 'gym_diet_v1:'
const EVENT = 'gym-diet'

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const okItem = it => isObj(it) && (it.food === undefined
  ? typeof it.text === 'string'
  : typeof it.name === 'string' && isObj(it.per100) && Number.isFinite(it.amount) && (it.measure === undefined || (typeof it.measure?.name === 'string' && Number.isFinite(it.measure.count))))
const okMeal = m => isObj(m) && Array.isArray(m.items) && m.items.every(it => okItem(it) && Array.isArray(it.subs) && it.subs.every(okItem))
const okMenu = m => isObj(m) && typeof m.id === 'string' && typeof m.name === 'string' && Array.isArray(m.meals) && m.meals.every(okMeal)
const okRecord = r => Number.isFinite(r?.v) && Array.isArray(r.plan?.menus) && r.plan.menus.length > 0 && r.plan.menus.every(okMenu)

// The server leaves `subs` out of an item that has none (lib/diet.js); the copy kept here always has it.
const withSubs = plan => ({
  ...plan,
  menus: plan.menus.map(menu => ({ ...menu, meals: menu.meals.map(meal => ({ ...meal, items: meal.items.map(it => ({ ...it, subs: it.subs ?? [] })) })) })),
})

let last = { uid: null, raw: null, rec: null }

/** { v, at, note, plan } for this account, or null. The same object until the stored value changes. */
export function readDietCache(uid) {
  if (!uid) return null
  try {
    const raw = localStorage.getItem(PREFIX + uid)
    if (last.uid !== uid || last.raw !== raw) {
      let rec = null
      try { rec = JSON.parse(raw) } catch { /* not JSON */ }
      last = { uid, raw, rec: okRecord(rec) ? rec : null }
    }
    return last.rec
  } catch { return null }
}

const changed = () => window.dispatchEvent(new Event(EVENT))

/** Keeps the answer of GET /api/student/diet. One that would not read back is not written. */
export function writeDietCache(uid, { v, at, note, plan }) {
  if (!uid) return
  try {
    const rec = { v, at, note, plan: withSubs(plan) }
    if (!okRecord(rec)) return
    localStorage.setItem(PREFIX + uid, JSON.stringify(rec))
  } catch { return /* off shape, full or blocked: the next sync downloads again */ }
  changed()
}

export function clearDietCache(uid) {
  if (!uid) return
  try { localStorage.removeItem(PREFIX + uid) } catch { return }
  changed()
}

/** Told of every write and clear, this tab's and another's. */
export function subscribeDiet(fn) {
  const onStorage = e => { if (e.key === null || e.key.startsWith(PREFIX)) fn() }
  window.addEventListener(EVENT, fn)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(EVENT, fn)
    window.removeEventListener('storage', onStorage)
  }
}
