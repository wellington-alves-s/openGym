// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyToMonth } from '../../../api/diary.js'
import { openDiaryDb } from './diary-db.js'
import { createDiarySession, diaryPending, diarySession, flushDiary, forgetDiary, wipeDiary } from './diary-session.js'
import { emptyFoods, emptyMonth } from './diary-queue.js'

const TODAY = '2026-12-27'
const entry = (name, note = '') => ({ name, time: null, skipped: false, asPlanned: false, items: [], note })
const meal = (slot, at = 10, date = TODAY) => ({ kind: 'meal', date, slot, at, entry: entry(slot) })
const lunch = meal('lunch'), dinner = meal('dinner')
const fail = status => Object.assign(new Error('x'), status === undefined ? {} : { status })

// A server that takes everything and remembers nothing unless a test says so.
const server = () => ({
  myDiary: vi.fn(async () => ({ months: [], foods: emptyFoods() })),
  myDiaryMonth: vi.fn(async () => emptyMonth()),
  putDiary: vi.fn(async changes => ({ results: changes.map(c => ({ ok: true, at: c.at })) })),
})
const offline = () => {
  const api = server()
  for (const fn of Object.values(api)) fn.mockRejectedValue(new TypeError('network'))
  return api
}
const session = (db, over = {}) => createDiarySession({ uid: 'u1', db, api: over.api || offline(), today: () => TODAY, isCurrent: () => true, ...over })
const mem = () => openDiaryDb({ idb: null })
const meals = (s, month = '2026-12', date = TODAY) => Object.keys(s.getState().months[month]?.days[date]?.meals ?? {}).sort()
const gate = () => { let open; const wait = new Promise(r => { open = r }); return { wait, open } }

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

describe('the device queue', () => {
  it('two tabs offline keep both pending meals', async () => {
    const db = mem(), a = session(db), b = session(db)
    await a.load(); await b.load()
    await a.write([lunch]); await b.write([dinner])
    expect(Object.keys(await db.get('u1|queue')).sort()).toEqual(['m|2026-12-27|dinner', 'm|2026-12-27|lunch'])
  })

  it('the last edit wins over what another tab queued with a later stamp, on the server too', async () => {
    const typed = (at, note) => ({ ...lunch, at, entry: entry('lunch', note) })
    const db = mem(), a = session(db), api = offline(), b = session(db, { api })
    await a.load(); await b.load()
    await a.write([typed(50, 'first')])   // ahead of this clock, and not read by b
    await b.write([typed(20, 'second')])
    const [kept] = Object.values(await db.get('u1|queue'))
    expect(kept).toMatchObject({ at: 51, entry: { note: 'second' } })
    expect(b.getState().months['2026-12'].days[TODAY].meals.lunch.note).toBe('second')
    // the first text may have reached the server already
    const now = Date.now(), before = applyToMonth(emptyMonth(), typed(50, 'first'), now).month
    expect(applyToMonth(before, kept, now)).toMatchObject({ stale: false, month: { days: { [TODAY]: { meals: { lunch: { note: 'second' } } } } } })
  })

  it('an edit whose write is retried late does not overtake the next edit of the same tab', async () => {
    const real = mem(), held = gate()
    let first = true
    const db = { ...real, update: async (k, fn) => {
      if (first && k === 'u1|queue' && s.pending()) { first = false; await held.wait }
      return real.update(k, fn)
    } }
    const s = session(db)
    await s.load()
    const one = s.write([{ ...lunch, entry: entry('lunch', 'old') }])
    await vi.waitFor(() => expect(first).toBe(false))
    await s.write([{ ...lunch, entry: entry('lunch', 'new') }])
    held.open()
    await one
    expect((await db.get('u1|queue'))['m|2026-12-27|lunch']).toMatchObject({ at: 11, entry: { note: 'new' } })
  })

  it('without IndexedDB says it does not keep, and still works', async () => {
    const s = session(mem())
    await s.load()
    expect(s.getState()).toMatchObject({ ready: true, persistent: false, offline: true })
    await s.write([lunch])
    expect(meals(s)).toEqual(['lunch'])
    expect(s.pending()).toBe(1)
  })

  it('a full store keeps the change in memory, sends it, and never throws', async () => {
    const db = { ...mem(), ready: Promise.resolve(true), update: vi.fn(async () => { throw new Error('full') }) }
    const api = offline()
    const s = session(db, { api })
    await s.load()
    await s.write([lunch])
    expect(s.getState().persistent).toBe(false)
    expect(s.pending()).toBe(1)
    api.putDiary.mockImplementation(server().putDiary)
    api.putDiary.mockClear()
    await s.flush()
    expect(api.putDiary.mock.calls.flatMap(c => c[0])).toEqual([lunch])
    expect(s.pending()).toBe(0)
    expect(meals(s)).toEqual(['lunch'])
  })

  it('a disk already full at start still shows, counts and sends what waited, once', async () => {
    const real = mem()
    await real.set('u1|queue', { 'm|2026-12-27|lunch': lunch })
    const api = server()
    // reads, but refuses every write
    const s = session({ ...real, ready: Promise.resolve(true), update: async () => { throw new Error('full') } }, { api })
    await s.load()
    expect(meals(s)).toEqual(['lunch'])
    expect(s.pending()).toBe(1)
    await s.flush()
    await s.flush()
    expect(api.putDiary.mock.calls).toEqual([[[lunch]]])
    expect(s.pending()).toBe(0)
    expect(meals(s)).toEqual(['lunch'])
  })

  it('a store that fails only on the settle sends once per flush', async () => {
    const real = mem()
    let full = false
    const api = server()
    api.putDiary.mockImplementation(async changes => { full = true; return { results: changes.map(c => ({ ok: true, at: c.at })) } })
    const s = session({ ...real, update: (k, fn) => (full ? Promise.reject(new Error('full')) : real.update(k, fn)) }, { api })
    await s.write([lunch])
    await s.flush()
    expect(api.putDiary).toHaveBeenCalledTimes(1)
    expect(s.pending()).toBe(0)
    expect(meals(s)).toEqual(['lunch'])
  })

  it.each([undefined, 404, 500, 401])('a send that fails with %s leaves the queue whole', async status => {
    const db = mem(), api = server()
    api.putDiary.mockRejectedValue(fail(status))
    const s = session(db, { api })
    await s.write([lunch, dinner])
    await s.flush()
    expect(s.pending()).toBe(2)
    expect(Object.values(await db.get('u1|queue')).some(c => c.refused)).toBe(false)
    expect(s.getState().offline).toBe(status === undefined || status === 500)
  })

  it('an answer it cannot read leaves the queue whole', async () => {
    const api = server()
    api.putDiary.mockResolvedValue({})
    const s = session(mem(), { api })
    await s.write([lunch])
    await s.flush()
    expect(s.pending()).toBe(1)
  })

  it.each([undefined, 404, 502, 401])('says what is stuck after a send that fails with %s, until one goes through', async status => {
    const api = server()
    api.putDiary.mockRejectedValue(fail(status))
    const s = session(mem(), { api })
    expect(s.getState().stuck ?? false).toBe(false)
    await s.write([lunch])
    await s.flush()
    expect(s.getState().stuck).toBe(true)
    api.putDiary.mockImplementation(server().putDiary)
    await s.flush()
    expect(s.getState().stuck).toBe(false)
  })

  it('an unreadable answer is stuck, a refused change is not', async () => {
    const api = server()
    api.putDiary.mockResolvedValue({})
    const s = session(mem(), { api })
    await s.write([lunch])
    await s.flush()
    expect(s.getState().stuck).toBe(true)
    api.putDiary.mockResolvedValue({ results: [{ ok: false, code: 'month-full' }] })
    await s.flush()
    expect(s.getState().stuck).toBe(false)
    api.putDiary.mockClear()
    await s.flush()
    expect(api.putDiary).not.toHaveBeenCalled()   // refused: a sync never sends it again
  })

  it('what a server too old to know was refused goes again once per flush, until it is updated', async () => {
    const api = server(), water = { kind: 'water', date: TODAY, at: 10, ml: 500 }
    api.putDiary.mockImplementation(async changes => ({ results: changes.map(() => ({ ok: false, code: 'bad-change' })) }))
    const s = session(mem(), { api })
    await s.write([water])
    await s.flush()
    api.putDiary.mockClear()
    await s.flush()
    expect(api.putDiary).toHaveBeenCalledTimes(1)
    expect(s.getState().queue[`w|${TODAY}`].refused).toBe('bad-change')
    expect(s.getState().stuck).toBe(false)
    api.putDiary.mockImplementation(server().putDiary)
    await s.flush()
    expect(s.pending()).toBe(0)
    expect(s.getState().months['2026-12'].days[TODAY].water).toEqual({ at: 10, ml: 500 })
  })

  it('a 400 on one change leaves it stuck though the rest was accepted after it', async () => {
    const api = server()
    api.putDiary.mockImplementation(async changes => {
      if (changes.some(c => c.slot === 'dinner')) throw fail(400)
      return { results: changes.map(c => ({ ok: true, at: c.at })) }
    })
    const s = session(mem(), { api })
    await s.write([dinner, lunch])   // dinner goes first
    await s.flush()
    expect(Object.keys(s.getState().queue)).toEqual(['m|2026-12-27|dinner'])
    expect(s.getState().stuck).toBe(true)
  })

  it('an edit made while a good send is out is not stuck', async () => {
    const api = server(), first = gate(), seen = []
    api.putDiary.mockImplementationOnce(async changes => { await first.wait; return { results: changes.map(c => ({ ok: true, at: c.at })) } })
    const s = session(mem(), { api })
    s.subscribe(() => seen.push(s.getState().stuck))
    await s.write([lunch])
    await vi.waitFor(() => expect(api.putDiary).toHaveBeenCalled())
    await s.write([{ ...lunch, entry: entry('lunch', 'more') }])
    first.open()
    await s.flush()
    expect(s.pending()).toBe(0)
    expect(seen).not.toContain(true)
  })

  it.each([413, 400])('a whole send refused with %s is split, and nothing is discarded', async status => {
    const api = server()
    api.putDiary.mockImplementation(async changes => {
      if (changes.length > 1 || changes[0].slot === 'dinner') throw fail(status)
      return { results: [{ ok: true, at: changes[0].at }] }
    })
    const s = session(mem(), { api })
    await s.write([dinner, lunch])
    await s.flush()
    expect(Object.keys(s.getState().queue)).toEqual(['m|2026-12-27|dinner'])
    // too big on its own: marked, so it stops being sent; a 400 just waits
    expect(Object.values(s.getState().queue)[0].refused).toBe(status === 413 ? 'too-big' : undefined)
    expect(meals(s)).toEqual(['dinner', 'lunch'])
  })

  it('keeps a refused change marked on the screen', async () => {
    const api = server()
    api.putDiary.mockResolvedValue({ results: [{ ok: false, code: 'month-full' }] })
    const s = session(mem(), { api })
    await s.write([lunch])
    await s.flush()
    expect(s.getState().queue['m|2026-12-27|lunch'].refused).toBe('month-full')
    expect(meals(s)).toEqual(['lunch'])
  })

  it('a change written while a send is out goes in that same flush', async () => {
    const api = server(), first = gate()
    const sent = []
    api.putDiary.mockImplementation(async changes => {
      sent.push(changes.map(c => c.slot))
      if (sent.length === 1) await first.wait
      return { results: changes.map(c => ({ ok: true, at: c.at })) }
    })
    const s = session(mem(), { api })
    await s.write([lunch])
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    await s.write([dinner])
    const done = s.flush()
    first.open()
    await done
    expect(sent).toEqual([['lunch'], ['dinner']])
    expect(s.pending()).toBe(0)
  })

  it('what another tab sent does not come back, and stays on this screen', async () => {
    const db = mem(), a = session(db), b = session(db, { api: server() })
    await a.write([lunch])
    await b.load(); await b.flush()
    await a.load()
    expect(a.pending()).toBe(0)
    expect(await db.get('u1|queue')).toEqual({})
    expect(meals(a)).toEqual(['lunch'])
  })

  it('writes the phone file on every change of the queue, and reads it back once', async () => {
    let saved = { 'm|2026-12-27|lunch': lunch }
    const file = { read: vi.fn(async () => saved), write: vi.fn(async q => { saved = q }), remove: vi.fn(async () => { saved = null }) }
    const db = mem()
    await db.set('u1|queue', { 'm|2026-12-27|lunch': meal('lunch', 1), 'm|2026-12-27|dinner': dinner })
    const api = offline()
    const s = session(db, { api, file })
    await s.load()
    expect(s.getState().queue['m|2026-12-27|lunch'].at).toBe(10)
    expect(Object.keys(saved)).toHaveLength(2)
    api.putDiary.mockImplementation(server().putDiary)
    await s.flush()
    expect(saved).toEqual({})
    await s.load()
    expect(file.read).toHaveBeenCalledTimes(1)
    await s.forget({ queue: true })
    expect(file.remove).toHaveBeenCalled()
    expect(saved).toBeNull()
  })
})

describe('whether what waits would outlive the app', () => {
  const stored = db => ({ ...db, ready: Promise.resolve(true) })
  const refusing = db => ({ ...stored(db), update: async () => { throw new Error('full') } })
  const written = async (db, over) => {
    const s = session(db, over)
    await s.write([lunch])
    await s.flush()
    return s.kept()
  }

  it('the database keeps it', async () => {
    expect(await written(stored(mem()))).toBe(true)
  })

  it('without IndexedDB, or with a database that refuses writes, it does not', async () => {
    expect(await written(mem())).toBe(false)
    expect(await written(refusing(mem()))).toBe(false)
  })

  it('what a full database already held is still on disk', async () => {
    const real = mem()
    await real.set('u1|queue', { 'm|2026-12-27|lunch': lunch })
    const s = session(refusing(real))
    await s.flush()
    expect(await s.kept()).toBe(true)
  })

  // writeJsonFile swallows a failed write, so the file is read back
  it('on a phone the queue file counts, only when the write reached it', async () => {
    let saved = null
    const file = { read: async () => saved, write: async q => { saved = JSON.parse(JSON.stringify(q)) }, remove: async () => {} }
    expect(await written(mem(), { file })).toBe(true)
    expect(await written(mem(), { file: { ...file, read: async () => null, write: async () => {} } })).toBe(false)
  })
})

describe('what was sent and downloaded', () => {
  it('stays when the month cannot be read back', async () => {
    const api = server()
    api.myDiaryMonth.mockRejectedValue(fail(500))
    const db = mem(), s = session(db, { api })
    await s.write([lunch])
    await s.flush()
    expect(s.pending()).toBe(0)
    expect(meals(s)).toEqual(['lunch'])
    expect(Object.keys((await db.get('u1|month|2026-12')).days[TODAY].meals)).toEqual(['lunch'])
    expect(s.getState().index).toEqual(['2026-12'])
  })

  it('keeps the at the server stored, and leaves a stale change out', async () => {
    const api = server()
    api.putDiary.mockImplementation(async () => ({ results: [{ ok: true, at: 7 }, { ok: true, at: 99, stale: true }] }))
    const s = session(mem(), { api })
    await s.write([lunch, dinner])
    await s.flush()
    expect(s.getState().months['2026-12'].days[TODAY].meals.lunch.at).toBe(7)
    expect(meals(s)).toEqual(['lunch'])
    expect(s.pending()).toBe(0)
  })

  it('an old download that lands after the send takes nothing away', async () => {
    const api = server(), old = gate()
    api.myDiaryMonth.mockImplementationOnce(async () => { await old.wait; return emptyMonth() })
    const s = session(mem(), { api })
    const loading = s.loadMonth('2026-12')
    await s.write([lunch])
    await s.flush()
    old.open()
    await loading
    expect(meals(s)).toEqual(['lunch'])
  })

  it('load brings the server’s months and foods', async () => {
    const api = server()
    const doc = { days: { [TODAY]: { meals: { lunch: { at: 1, ...entry('lunch') } } } }, plans: {} }
    api.myDiary.mockResolvedValue({ months: ['2025-03', '2026-12'], foods: { foods: { a: { at: 1, gone: true } }, measures: {} } })
    api.myDiaryMonth.mockResolvedValue(doc)
    const db = mem(), s = session(db, { api })
    await s.load()
    expect(api.myDiaryMonth.mock.calls).toEqual([['2026-12']])
    expect(meals(s)).toEqual(['lunch'])
    expect(s.getState().index).toEqual(['2025-03', '2026-12'])
    expect(s.getState().foods.foods.a.gone).toBe(true)
    expect(s.getState().offline).toBe(false)
    expect(s.getState()).toBe(s.getState())
    // and it is there on the next start without a network
    const again = session(db)
    await again.load()
    expect(meals(again)).toEqual(['lunch'])
    expect(again.getState().foods.foods.a.gone).toBe(true)
  })

  it('an older month is read on demand, and only kept in memory', async () => {
    const api = offline()
    const db = mem(), s = session(db, { api })
    await s.write([meal('lunch', 10, '2026-09-01')])
    expect(await s.loadMonth('2026-09')).toBe(false)
    expect(s.getState().months['2026-09']).toBeUndefined()
    api.myDiaryMonth.mockResolvedValue(emptyMonth())
    expect(await s.loadMonth('2026-09')).toBe(true)
    expect(meals(s, '2026-09', '2026-09-01')).toEqual(['lunch'])
    expect(await db.get('u1|month|2026-09')).toBeUndefined()
  })

  it('a month that is no longer editable leaves the device', async () => {
    const db = mem()
    await db.set('u1|month|2026-10', emptyMonth())
    await db.set('u1|month|2026-11', emptyMonth())
    await session(db).load()
    expect(await db.get('u1|month|2026-10')).toBeUndefined()
    expect(await db.get('u1|month|2026-11')).toEqual(emptyMonth())
  })

  it('offline on 1 January, what is logged today shows', async () => {
    const s = session(mem(), { today: () => '2027-01-01' })
    await s.load()
    expect(s.getState().months['2026-12']).toEqual(emptyMonth())
    await s.write([meal('lunch', 1, '2027-01-01')])
    expect(meals(s, '2027-01', '2027-01-01')).toEqual(['lunch'])
    expect(s.getState().index).toEqual(['2027-01'])
  })
})

describe('accounts', () => {
  it('asks nothing while the browser belongs to another account', async () => {
    const api = server()
    localStorage.setItem('gym_owner', 'u2')
    const s = createDiarySession({ uid: 'u1', db: mem(), api, today: () => TODAY })
    await s.load()
    await s.write([lunch])
    await s.flush()
    expect(api.myDiary).not.toHaveBeenCalled()
    expect(api.myDiaryMonth).not.toHaveBeenCalled()
    expect(api.putDiary).not.toHaveBeenCalled()
    expect(s.pending()).toBe(1)
    localStorage.setItem('gym_owner', 'u1')
    await s.flush()
    expect(api.putDiary).toHaveBeenCalled()
  })

  it('an answer that lands after the account changed writes nothing', async () => {
    let mine = true
    const api = server(), out = gate()
    api.putDiary.mockImplementation(async changes => { await out.wait; return { results: changes.map(c => ({ ok: true, at: c.at })) } })
    const db = mem(), s = session(db, { api, isCurrent: () => mine })
    await s.write([lunch])
    await vi.waitFor(() => expect(api.putDiary).toHaveBeenCalled())
    mine = false
    out.open()
    await s.flush()
    expect(s.pending()).toBe(1)
    expect(await db.get('u1|month|2026-12')).toBeUndefined()
  })

  it('forgetting mid-download leaves nothing behind but the queue', async () => {
    const api = server(), out = gate()
    api.myDiary.mockImplementation(async () => { await out.wait; return { months: ['2026-12'], foods: emptyFoods() } })
    api.putDiary.mockRejectedValue(fail())
    const db = mem(), s = session(db, { api })
    await s.write([lunch])
    await db.set('u1|month|2026-12', emptyMonth())
    await db.set('u1|foods', emptyFoods())
    const loading = s.load()
    await vi.waitFor(() => expect(api.myDiary).toHaveBeenCalled())
    await s.forget({ queue: false })
    out.open()
    await loading
    expect(await db.get('u1|month|2026-12')).toBeUndefined()
    expect(await db.get('u1|foods')).toBeUndefined()
    expect(await db.get('u1|index')).toBeUndefined()
    expect(Object.keys(await db.get('u1|queue'))).toHaveLength(1)
  })

  it('wipe leaves no key of that account, and none of another is touched', async () => {
    const db = mem(), s = session(db)
    await db.set('u10|queue', { kept: true })
    await db.set('u1|month|2026-12', emptyMonth())
    await db.set('u1|foods', emptyFoods())
    await db.set('u1|index', ['2026-12'])
    await s.write([lunch])
    await s.forget({ queue: true })
    for (const k of ['month|2026-12', 'foods', 'index', 'queue']) expect(await db.get('u1|' + k)).toBeUndefined()
    expect(await db.get('u10|queue')).toEqual({ kept: true })
    expect(s.pending()).toBe(0)
  })

  it('the app’s session is one per account until forgotten or wiped', async () => {
    const s = diarySession('u9')
    expect(diarySession('u9')).toBe(s)
    await s.write([lunch])
    await flushDiary('u9')
    expect(diaryPending('u9')).toBe(1)
    await forgetDiary('u9')
    expect(diarySession('u9')).not.toBe(s)
    await flushDiary('u9')
    expect(diaryPending('u9')).toBe(1)
    await wipeDiary('u9')
    await flushDiary('u9')
    expect(diaryPending('u9')).toBe(0)
  })

  it('forgetting keeps what the database refused to take', async () => {
    // opens, then aborts every transaction: a full disk
    const full = { open() {
      const r = { result: { transaction() { const t = { objectStore: () => ({ get: () => ({}), put: () => ({}), delete: () => ({}) }) }; setTimeout(() => t.onabort?.(), 0); return t } } }
      setTimeout(() => r.onsuccess(), 0)
      return r
    } }
    vi.stubGlobal('indexedDB', full)
    vi.resetModules()
    const fresh = await import('./diary-session.js')
    await fresh.diarySession('u1').write([lunch])
    await fresh.forgetDiary('u1')
    expect(fresh.diaryPending('u1')).toBe(1)
    await fresh.wipeDiary('u1')
    expect(fresh.diaryPending('u1')).toBe(0)
  })
})

/* Just enough IndexedDB for diary-db: one store, requests that answer on a later tick, a
   transaction that completes after its last one, and readwrite transactions run one at a time. */
function fakeIdb() {
  const rows = new Map()
  const later = fn => setTimeout(fn, 0)
  let queue = Promise.resolve()
  const db = {
    objectStoreNames: { contains: () => true },
    close() {},
    transaction() {
      const t = {}
      const ops = []
      const request = run => { const r = {}; ops.push(() => { r.result = run(); r.onsuccess?.() }); return r }
      queue = queue.then(() => new Promise(done => later(() => {
        for (let i = 0; i < ops.length; i++) ops[i]()
        t.oncomplete?.()
        done()
      })))
      t.objectStore = () => ({
        get: k => request(() => structuredClone(rows.get(k))),
        put: (v, k) => request(() => { rows.set(k, structuredClone(v)) }),
        delete: range => request(() => { for (const k of [...rows.keys()]) if (k >= range.lower && k <= range.upper) rows.delete(k) }),
      })
      return t
    },
  }
  // each open is a connection of its own; `drop(name)` kills those open now, as iOS does to an app in the background
  const idb = { rows, opened: 0, live: [], open() {
    const conn = { ...db }
    const r = { result: conn }
    idb.opened++
    idb.live.push(conn)
    later(() => r.onsuccess?.())
    return r
  }, drop(name) {
    for (const conn of idb.live.splice(0)) conn.transaction = () => {
      if (name === 'InvalidStateError') throw new DOMException('gone', name)
      const t = { objectStore: () => ({ get: () => ({}), put: () => ({}), delete: () => ({}) }) }
      later(() => t.onerror?.({ target: { error: new DOMException('gone', name) } }))
      return t
    }
  } }
  return idb
}

describe('the diary database', () => {
  beforeEach(() => vi.stubGlobal('IDBKeyRange', { bound: (lower, upper) => ({ lower, upper }) }))

  it('reads and writes in one transaction, and removes by prefix', async () => {
    const idb = fakeIdb()
    const db = openDiaryDb({ idb })
    expect(await db.ready).toBe(true)
    await Promise.all([db.update('u1|queue', q => ({ ...q, a: 1 })), db.update('u1|queue', q => ({ ...q, b: 2 }))])
    expect(await db.get('u1|queue')).toEqual({ a: 1, b: 2 })
    await db.set('u10|queue', 3)
    await db.remove('u1|')
    expect([...idb.rows.keys()]).toEqual(['u10|queue'])
  })

  it.each(['InvalidStateError', 'UnknownError'])('a connection that died with %s is opened again, once, and the writes are on disk', async name => {
    const idb = fakeIdb()
    const db = openDiaryDb({ idb })
    await db.set('u1|queue', { a: 1 })
    idb.drop(name)
    await Promise.all([db.update('u1|queue', q => ({ ...q, b: 2 })), db.update('u1|queue', q => ({ ...q, c: 3 }))])
    expect(idb.rows.get('u1|queue')).toEqual({ a: 1, b: 2, c: 3 })
    expect(idb.opened).toBe(2)
  })

  it('a database that does not open again refuses the write, never keeping it in memory as if saved', async () => {
    const idb = fakeIdb(), real = idb.open
    const db = openDiaryDb({ idb })
    await db.set('k', 1)
    idb.drop('InvalidStateError')
    idb.open = () => { throw new Error('no') }
    await expect(db.set('k', 2)).rejects.toThrow()
    idb.open = real
    await db.set('k', 3)
    expect(idb.rows.get('k')).toBe(3)
  })

  it('any other failure is not retried', async () => {
    const idb = fakeIdb()
    const db = openDiaryDb({ idb })
    await db.ready
    idb.drop('QuotaExceededError')
    await expect(db.set('k', 1)).rejects.toThrow('gone')
    expect(idb.opened).toBe(1)
  })

  it('falls back to memory when the database cannot open', async () => {
    const db = openDiaryDb({ idb: { open: () => { throw new Error('private window') } } })
    expect(await db.ready).toBe(false)
    await db.set('k', 1)
    expect(await db.update('k', v => v + 1)).toBe(2)
  })
})

describe('whether a month was read', () => {
  it('not while the first answer is out, then yes, and it stays yes', async () => {
    const api = server(), answer = gate()
    api.myDiaryMonth.mockImplementation(async () => { await answer.wait; return emptyMonth() })
    const s = session(mem(), { api })
    const reading = s.loadMonth('2026-12')
    await s.restore()
    expect(s.getState().settled).toEqual([])
    answer.open()
    await reading
    expect(s.getState().settled).toEqual(['2026-12'])
  })

  it('a failed read is over too, and signing out forgets it', async () => {
    const s = session(mem())
    expect(await s.loadMonth('2026-09')).toBe(false)
    expect(s.getState().settled).toEqual(['2026-09'])
    await s.forget()
    expect(s.getState().settled).toEqual([])
  })
})

describe('whether the food bank was read', () => {
  const made = { kind: 'food', id: 'own:a', at: 10, food: { id: 'own:a', name: 'A', unit: 'g', per100: { kcal: 1, p: 1, c: 1, f: 1, fib: 0 } } }

  it('what this device sent is not the server\u2019s bank', async () => {
    const db = mem(), api = offline()
    api.putDiary.mockImplementation(server().putDiary)
    const s = session(db, { api })
    await s.load()
    expect(s.getState()).toMatchObject({ foodsRead: false, foodsFailed: true })
    await s.write([made])
    await s.flush()
    expect(s.pending()).toBe(0)
    const again = session(db)
    await again.load()
    expect(again.getState().foods.foods['own:a']).toBeTruthy()
    expect(again.getState().foodsRead).toBe(false)
  })

  it('a copy the server gave counts, on the next start too', async () => {
    const db = mem()
    const s = session(db, { api: server() })
    expect(await s.readFoods()).toBe(true)
    expect(s.getState()).toMatchObject({ foodsRead: true, foodsFailed: false })
    const again = session(db)
    await again.load()
    expect(again.getState().foodsRead).toBe(true)
  })
})

describe('the whole diary, for the export', () => {
  const doc = (date, slot) => ({ days: { [date]: { meals: { [slot]: { at: 1, ...entry(slot) } } } }, plans: {} })
  const served = () => {
    const api = server()
    api.myDiary.mockResolvedValue({ months: ['2026-10', '2026-12'], foods: emptyFoods() })
    api.myDiaryMonth.mockImplementation(async m => (m === '2026-09' ? emptyMonth() : doc(`${m}-05`, 'lunch')))
    return api
  }
  const slots = (months, m) => Object.values(months[m].days).flatMap(d => Object.keys(d.meals))

  it('brings every month the server has and what still waits', async () => {
    const api = served()
    api.putDiary.mockRejectedValue(fail(503))
    const s = session(mem(), { api })
    await s.write([meal('dinner', 10, '2026-09-01')])
    const months = await s.collect()
    expect(Object.keys(months).sort()).toEqual(['2026-09', '2026-10', '2026-12'])
    expect(slots(months, '2026-09')).toEqual(['dinner'])
    expect(slots(months, '2026-10')).toEqual(['lunch'])
  })

  it('takes what another tab queued', async () => {
    const db = mem(), api = served()
    api.putDiary.mockRejectedValue(fail(503))
    const a = session(db, { api }), b = session(db, { api })
    await a.restore()
    await b.write([dinner])
    expect(slots(await a.collect(), '2026-12').sort()).toEqual(['dinner', 'lunch'])
  })

  it('keeps an entry that is sent while the months are being read', async () => {
    const api = served(), read = gate()
    let taken = false
    api.putDiary.mockImplementation(async changes => {
      if (!taken) throw fail(503)
      return { results: changes.map(c => ({ ok: true, at: c.at })) }
    })
    const s = session(mem(), { api })
    await s.write([dinner])
    await s.flush()
    // the answer for December was made before the server had the dinner
    api.myDiaryMonth.mockImplementationOnce(async () => emptyMonth()).mockImplementationOnce(async () => { await read.wait; return emptyMonth() })
    const collecting = s.collect()
    await vi.waitFor(() => expect(api.myDiaryMonth).toHaveBeenCalledTimes(2))
    taken = true
    await s.flush()
    expect(s.pending()).toBe(0)
    read.open()
    expect(slots(await collecting, '2026-12')).toEqual(['dinner'])
  })

  it('rejects rather than give a part: a month fails, the list fails, or an answer is no diary', async () => {
    const api = served()
    api.myDiaryMonth.mockImplementation(async m => { if (m === '2026-12') throw fail(500); return emptyMonth() })
    await expect(session(mem(), { api }).collect()).rejects.toThrow()
    await expect(session(mem()).collect()).rejects.toThrow('network')
    api.myDiaryMonth.mockResolvedValue({})
    await expect(session(mem(), { api }).collect()).rejects.toThrow()
    api.myDiary.mockResolvedValue({})
    await expect(session(mem(), { api }).collect()).rejects.toThrow()
  })

  it('gives nothing once another account is signed in', async () => {
    let mine = true
    const api = served()
    api.myDiaryMonth.mockImplementation(async () => { mine = false; return emptyMonth() })
    await expect(session(mem(), { api, isCurrent: () => mine }).collect()).rejects.toThrow()
  })
})

describe('the months the server answered for', () => {
  it('a month read once stays read in a new session without a network', async () => {
    const db = mem(), api = server()
    const s = session(db, { api })
    await s.loadMonth('2026-12')
    expect(s.getState().monthsRead).toEqual(['2026-12'])
    await s.write([lunch])   // what is sent afterwards keeps the mark
    await s.flush()
    const again = session(db)
    await again.load()
    expect(again.getState().monthsRead).toEqual(['2026-12'])
    await again.forget()
    expect(again.getState().monthsRead).toEqual([])
  })

  it('an editable month the server does not list is read; a listed one with only what was sent is not', async () => {
    const api = server()
    api.myDiary.mockResolvedValue({ months: ['2026-12'], foods: emptyFoods() })
    api.myDiaryMonth.mockRejectedValue(fail(500))
    const db = mem(), s = session(db, { api })
    await s.load()
    await s.write([lunch])
    await s.flush()
    expect(s.pending()).toBe(0)
    expect(s.getState().monthsRead).toEqual(['2026-11'])
    const again = session(db)
    await again.load()
    expect(again.getState().monthsRead).toEqual(['2026-11'])
  })

  it('an answer that is no diary marks nothing', async () => {
    const api = server()
    api.myDiary.mockResolvedValue({})
    const s = session(mem(), { api })
    await s.load()
    expect(s.getState().monthsRead).toEqual([])
  })
})
