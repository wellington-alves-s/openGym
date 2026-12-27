// Pulls the trainer's published diet plan into the device's copy. The caller hands in the network
// and the cache, so this only decides what to do given the two versions.

/**
 * 'same' nothing to do | 'applied' a new version is kept | 'removed' the plan is gone |
 * 'offline' could not ask or could not read the answer, the copy untouched.
 */
export async function syncDiet({ fetchRev, fetchDiet, cache, notify }) {
  const drop = () => {
    const had = !!cache.read()
    cache.clear()
    return had ? 'removed' : 'same'
  }
  try {
    const { v } = await fetchRev()
    if (v === null) return drop()
    if (typeof v !== 'number') return 'offline'   // an answer we cannot read never takes the plan away
    if (cache.read()?.v === v) return 'same'
    const rec = await fetchDiet()
    if (rec?.v === null) return drop()
    if (typeof rec?.v !== 'number' || !rec.plan) return 'offline'
    cache.write(rec)
    // Not kept (storage full, a shape this app cannot read): announcing it would repeat on every open.
    if (cache.read()?.v !== rec.v) return 'offline'
    notify(rec.v)
    return 'applied'
  } catch (e) {
    // Only the server saying "not linked" takes the plan away; no answer at all never does.
    if (e?.status === 404) return drop()
    return 'offline'
  }
}
