// @vitest-environment happy-dom

/* The food diary waits in its own queue, outside the synced state. Leaving an account tries to send
   it, says when it could not, and keeps it on this device for that account alone; the cached months
   go. Deleting the account keeps nothing. (The diary database is a Map here, standing in for IndexedDB.) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const watch = vi.hoisted(() => ({ fail: false, hang: false, disk: true, owners: [] }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(), setRemoteAuth: vi.fn() }))
vi.mock('./useUI.js', () => ({ useUI: { getState: () => ({ toast: vi.fn(), stopRest: vi.fn(), abandonWork: vi.fn() }) } }))
vi.mock('../sheets.jsx', () => ({ askAddDeviceData: async () => true }))
// The diary database as a browser has it: the Map, saying it keeps (`disk` false: a private window).
vi.mock('../lib/diary-db.js', async importOriginal => {
  const real = await importOriginal()
  return { openDiaryDb: () => ({ ...real.openDiaryDb({ idb: null }), get ready() { return Promise.resolve(watch.disk) } }) }
})
// The real diary session, watched: whose the device is when the diary is dropped, and a way to fail.
vi.mock('../lib/diary-session.js', async importOriginal => {
  const real = await importOriginal()
  const guarded = (name, fn) => uid => {
    if (name !== 'flush') watch.owners.push([name, uid, localStorage.getItem('gym_owner')])
    if (watch.hang) return new Promise(() => {})
    return watch.fail ? Promise.reject(new Error('diary')) : fn(uid)
  }
  return {
    ...real,
    flushDiary: guarded('flush', real.flushDiary),
    forgetDiary: guarded('forget', real.forgetDiary),
    wipeDiary: guarded('wipe', real.wipeDiary),
  }
})

import { api } from '../lib/api.js'
import { diaryPending, diarySession, flushDiary } from '../lib/diary-session.js'
import { emptyFoods } from '../lib/diary-queue.js'
import { todayISO } from '../lib/format.js'
import { DEF, useStore } from './useStore.js'

const clone = v => JSON.parse(JSON.stringify(v))
const day = todayISO()
const month = day.slice(0, 7)
const entry = name => ({ name, time: null, skipped: false, asPlanned: false, items: [], note: '' })
const lunch = { kind: 'meal', date: day, slot: 'lunch', at: 10, entry: entry('Lunch') }

// A server with one older meal in this month's diary. `up` false: nothing about the diary answers.
let up, sent
const server = () => async (path, o) => {
  if (path.startsWith('/api/student/diary')) {
    if (!up) throw new TypeError('network')
    if (o?.method === 'PUT') {
      const { changes } = JSON.parse(o.body)
      sent.push(...changes)
      return { results: changes.map(c => ({ ok: true, at: c.at })) }
    }
    if (path === '/api/student/diary') return { months: [month], foods: emptyFoods() }
    return { days: { [day]: { meals: { dinner: { at: 1, ...entry('Dinner') } } } }, plans: {} }
  }
  return o?.method === 'PUT' ? { ok: true, rev: 1 } : { ok: true }
}

let n = 0, uid
const meals = () => Object.keys(diarySession(uid).getState().months[month]?.days[day]?.meals ?? {}).sort()

// Signed in, with the month cached and one meal the server never got.
async function owing() {
  uid = 'd' + ++n
  useStore.getState().setUser({ id: uid, name: 'Ana' })
  await diarySession(uid).load()
  up = false
  await diarySession(uid).write([lunch])
  await flushDiary(uid)
  watch.owners.length = 0
}

// What the diary of this account still holds on this device, read with no server.
async function left() {
  localStorage.setItem('gym_owner', uid)
  up = false
  await flushDiary(uid)
  await diarySession(uid).load()
  return { pending: diaryPending(uid), meals: meals() }
}

beforeEach(() => {
  localStorage.clear()
  up = true; sent = []; watch.fail = false; watch.hang = false; watch.disk = true; watch.owners.length = 0
  api.mockReset()
  api.mockImplementation(server())
  useStore.setState({ S: { ...clone(DEF), _ts: 1 }, user: null, ready: true })
})
afterEach(() => { localStorage.clear(); useStore.setState({ S: clone(DEF), user: null, ready: false }) })

describe('leaving an account with diary entries unsent', () => {
  it('asks first and wipes nothing', async () => {
    await owing()
    expect(useStore.getState().unsyncedChanges()).toEqual({ owed: true, count: 0, diary: 1 })
    expect(await useStore.getState().signOut()).toEqual({ owed: true, count: 0, diary: 1 })
    expect(useStore.getState().user?.id).toBe(uid)
    expect(localStorage.getItem('gym_owner')).toBe(uid)
    expect(meals()).toEqual(['dinner', 'lunch'])
    expect(watch.owners).toEqual([])
  })

  it.each(['signOut', 'signOutAll'])('%s, forced: leaves, drops the months, keeps the queue, stashes no copy', async how => {
    await owing()
    expect(await useStore.getState()[how]()).toEqual({ owed: true, count: 0, diary: 1 })
    expect(await useStore.getState()[how]({ force: true })).toEqual({ owed: true, count: 0, diary: 1, stashed: true })
    expect(useStore.getState().user).toBeNull()
    expect(localStorage.getItem('gym_stash')).toBeNull()
    expect(watch.owners).toEqual([['forget', uid, null]])
    expect(await left()).toEqual({ pending: 1, meals: ['lunch'] })
  })

  it('forced with only the diary owed still keeps a running workout aside, and only that', async () => {
    await owing()
    useStore.setState(st => ({ S: { ...st.S, restSec: 77, active: { id: 'a1', entries: [] } } }))
    // the running workout is never on the server, and the rest of the copy is
    await useStore.getState().pushState()
    await useStore.getState().signOut({ force: true })
    const [stash] = Object.values(JSON.parse(localStorage.getItem('gym_stash')))
    expect(stash.state.active.id).toBe('a1')
    expect(stash.state.restSec).toBe(DEF.restSec)
  })

  it('with a server, sends the queue first and leaves clean', async () => {
    await owing()
    up = true
    expect(await useStore.getState().signOut()).toEqual({ owed: false })
    expect(sent).toEqual([lunch])
    expect((await left()).pending).toBe(0)
  })

  it('another account signing in forgets the previous one\'s months, and sends nothing of its', async () => {
    await owing()
    const old = uid
    up = true
    useStore.getState().setUser({ id: 'other' + old, name: 'Bia' })
    await vi.waitFor(() => expect(watch.owners).toEqual([['forget', old, 'other' + old]]))
    expect(sent).toEqual([])
    expect(await left()).toEqual({ pending: 1, meals: ['lunch'] })
  })

  it('deleting the account keeps nothing of the diary', async () => {
    await owing()
    await useStore.getState().deleteAccount('Ana')
    expect(watch.owners).toEqual([['wipe', uid, null]])
    expect(await left()).toEqual({ pending: 0, meals: [] })
  })

  it.each(['signOut', 'signOutAll'])('%s says so when the queue is only in memory, and still lets go', async how => {
    watch.disk = false
    await owing()
    expect(await useStore.getState()[how]()).toEqual({ owed: true, count: 0, diary: 1, diaryAtRisk: true })
    expect(await useStore.getState()[how]({ force: true })).toEqual({ owed: true, count: 0, diary: 1, diaryAtRisk: true, stashed: true })
    expect(useStore.getState().user).toBeNull()
  })

  it('a diary that fails does not hold the sign-out', async () => {
    await owing()
    watch.fail = true
    expect((await useStore.getState().signOut({ force: true })).stashed).toBe(true)
    expect(useStore.getState().user).toBeNull()
  })

  it('nor does a diary that never answers', async () => {
    await owing()
    watch.hang = true
    vi.useFakeTimers()
    try {
      let done
      useStore.getState().signOut({ force: true }).then(r => { done = r })
      await vi.advanceTimersByTimeAsync(60000)   // past both waits: the send, then dropping the cache
      expect(done?.stashed).toBe(true)
      expect(useStore.getState().user).toBeNull()
    } finally { vi.useRealTimers() }
  })
})
