// One account's food diary on this device: the cached months and foods, the queue of what was not
// sent, and the sending. It stays apart from useStore and localStorage, so that keeping the diary
// can never stop a workout from being saved.
//
// Months and foods only ever grow (a removal is a `gone` mark), so any two copies merge safely. The
// queue does not: an item that left it was sent, so the database's copy is the truth and only what
// the database did not accept is added to it (`unsaved`).

import { useSyncExternalStore } from 'react'
import * as trainerApi from './trainer-api.js'
import { openDiaryDb } from './diary-db.js'
import { batches, changeKey, emptyFoods, emptyMonth, enqueue, mergeFoods, mergeMonth, newest, overlayFoods, overlayMonth, settle } from './diary-queue.js'
import { todayISO } from './format.js'
import { MOBILE, deleteJsonFile, readJsonFile, writeJsonFile } from './mobile.js'

// 'YYYY-MM' n months before the month of `date`; the day after `date`.
const monthBack = (date, n) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1 - n, 1)).toISOString().slice(0, 7)
const nextDay = date => new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10) + 1)).toISOString().slice(0, 10)

// No answer at all, or the server failing; not a refusal.
const isDown = e => e?.status === undefined || e.status >= 500

// Another tab writes gym_owner first on every sign-in and sign-out.
const owns = uid => () => { try { return localStorage.getItem('gym_owner') === uid } catch { return false } }

// The phone may evict the WebView's storage, so the queue is in a file too.
const phoneFile = uid => {
  const name = `opengym-diary-${uid}.json`
  return { read: () => readJsonFile(name), write: queue => writeJsonFile(name, queue), remove: () => deleteJsonFile(name) }
}

let shared = null
const sharedDb = () => (shared ??= openDiaryDb())

export function createDiarySession({ uid, db = sharedDb(), api = trainerApi, today = todayISO, isCurrent = owns(uid), file = MOBILE ? phoneFile(uid) : null, carried = {} }) {
  const key = name => `${uid}|${name}`
  // The months that can always be edited, and the only ones kept on the device.
  const editable = () => { const day = today(); return [...new Set([monthBack(day, 1), day.slice(0, 7), nextDay(day).slice(0, 7)])] }

  const months = new Map()        // server copies, by 'YYYY-MM'
  const index = new Set()         // months the server has
  let foods = emptyFoods()
  // Whether `foods` holds the server's bank; only the device copy read, it may miss everything.
  let foodsRead = false, foodsFailed = false
  const settled = new Set()       // months whose first read from the server is over, answered or not
  const read = new Set()          // months the server answered for, now or on an earlier start
  let stored = {}                 // the queue as the database last gave it
  let seen = false                // whether it ever gave it
  let unsaved = carried           // what the database has not accepted yet
  let ready = false, persistent = true, offline = false, durable = true
  let stuck = false               // the last send left something behind that was not refused
  let dead = false, wiped = false
  let restored = null, sending = null, again = false, filed = Promise.resolve()
  const listeners = new Set()

  const current = () => !dead && isCurrent()
  const queue = () => newest(stored, unsaved)

  let snapshot, day
  const view = () => {
    const q = queue()
    const keys = new Set([...months.keys(), ...editable()])
    day = today()
    return {
      ready, persistent, offline, stuck, queue: q, foodsRead, foodsFailed,
      settled: [...settled],
      monthsRead: [...read],
      index: [...new Set([...index, ...Object.values(q).filter(c => c.date).map(c => c.date.slice(0, 7))])].sort(),
      months: Object.fromEntries([...keys].map(m => [m, overlayMonth(months.get(m) ?? emptyMonth(), m, q)])),
      foods: overlayFoods(foods, q),
    }
  }
  const emit = () => { snapshot = view(); listeners.forEach(fn => fn()) }
  const setOffline = value => { if (offline !== value) { offline = value; emit() } }
  const failed = e => { if (current()) setOffline(isDown(e)); return false }
  const setFoodsFailed = value => { if (foodsFailed !== value) { foodsFailed = value; emit() } }

  // One write of the file at a time, each with the queue as it is by then.
  const saveFile = () => {
    if (file) filed = filed.then(() => (wiped ? null : file.write(queue()))).catch(() => {})
    return filed
  }

  // Applies `fn` to the queue in one transaction. When the database refuses, the result stays here.
  // `fresh`: what was edited here just now. It is stamped past what another tab queued unseen, unless
  // a newer edit of this tab took its place meanwhile. The update may run twice, so it only reads.
  async function commit(fn = q => q, fresh = []) {
    if (wiped) return
    const mine = unsaved
    try {
      const kept = await db.update(key('queue'), q => {
        const last = fresh.filter(c => unsaved[changeKey(c)] === c)
        return fn(newest(last.reduce((all, c) => enqueue(all, c), q ?? {}), mine))
      })
      if (wiped) return   // wiped while the write was out: nothing comes back to memory
      stored = kept
      seen = true
      // what arrived while this write was out still waits
      unsaved = Object.fromEntries(Object.entries(unsaved).filter(([k, c]) => mine[k] !== c))
      persistent = durable
    } catch {
      persistent = false
      // a full disk still reads: what already waited must not go unseen. Only until the first read, so
      // that an item sent since never comes back from the database's old copy.
      if (!seen) {
        try {
          const found = await db.get(key('queue'))
          if (!seen) { stored = found ?? {}; seen = true }
        } catch { /* read again on the next change */ }
      }
      if (wiped) return
      const all = fn(queue())
      const left = part => Object.fromEntries(Object.keys(part).filter(k => Object.hasOwn(all, k)).map(k => [k, all[k]]))
      stored = left(stored)
      unsaved = left(unsaved)
    }
    emit()
    await saveFile()
  }

  // The server's months and foods as this device (or another tab of it) kept them.
  async function readCache() {
    try {
      for (const m of editable()) {
        const doc = await db.get(key(`month|${m}`))
        if (!doc || dead) continue
        months.set(m, mergeMonth(months.get(m) ?? emptyMonth(), doc))
        if (doc.read) read.add(m)
      }
      const bank = await db.get(key('foods'))
      if (bank && !dead) { foods = mergeFoods(foods, bank); foodsRead ||= !!bank.read }
      const list = await db.get(key('index'))
      if (list && !dead) list.forEach(m => index.add(m))
    } catch { persistent = false }
  }

  const restore = () => (restored ??= (async () => {
    durable = persistent = await db.ready
    if (file) {
      try { unsaved = newest((await file.read()) || {}, unsaved) } catch { /* the database's copy stands */ }
    }
    await commit()
    await readCache()
    // months that can no longer be edited are not kept (the server accepts two years back)
    await Promise.all(Array.from({ length: 23 }, (_, i) => db.remove(key(`month|${monthBack(today(), i + 2)}`)).catch(() => {})))
    ready = true
    emit()
  })())

  // Every write below comes after an answer from the server: the account is checked again first.
  // `answered`: `doc` is the server's month. The copy is marked, as the foods' one is.
  async function keepMonth(m, doc, answered = false) {
    if (!current()) return
    const join = old => mergeMonth(mergeMonth(old ?? emptyMonth(), months.get(m) ?? emptyMonth()), doc)
    const mark = old => (answered || old?.read ? { ...join(old), read: true } : join(old))
    let next
    if (editable().includes(m)) {
      try { next = await db.update(key(`month|${m}`), mark) } catch { persistent = false }
    }
    if (!dead) {
      months.set(m, join(next))
      if (answered || next?.read) read.add(m)
    }
  }

  // `answered`: `doc` is the server's bank. The copy is marked, since what was only sent lands in it too.
  async function keepFoods(doc, answered = false) {
    if (!current()) return
    const join = old => mergeFoods(mergeFoods(old ?? emptyFoods(), foods), doc)
    const mark = old => (answered || old?.read ? { ...join(old), read: true } : join(old))
    let next
    try { next = await db.update(key('foods'), mark) } catch { persistent = false }
    if (!dead) { foods = join(next); foodsRead ||= answered || !!next?.read }
  }

  async function keepIndex(list) {
    if (!current()) return
    list.forEach(m => index.add(m))
    try { await db.update(key('index'), old => [...new Set([...(old ?? []), ...index])]) } catch { persistent = false }
  }

  async function fetchDiary() {
    if (!current()) return false
    setFoodsFailed(false)
    try {
      const res = await api.myDiary()
      if (!current()) return false
      setOffline(false)
      if (Array.isArray(res?.months)) {
        await keepIndex(res.months)
        // a month the server does not have is answered for too
        for (const m of editable()) if (!res.months.includes(m)) await keepMonth(m, emptyMonth(), true)
      }
      if (res?.foods?.foods) await keepFoods(res.foods, true)
      emit()
      return true
    } catch (e) {
      if (current()) setFoodsFailed(true)
      return failed(e)
    }
  }

  async function fetchMonth(m) {
    try {
      if (!current()) return false
      const doc = await api.myDiaryMonth(m)
      if (!current()) return false
      setOffline(false)
      if (!doc?.days) return false
      await keepMonth(m, doc, true)
      emit()
      return true
    } catch (e) { return failed(e) } finally {
      if (!settled.has(m)) { settled.add(m); emit() }
    }
  }

  // Accepted changes go into the kept copies before they leave the queue.
  async function keepSent(done) {
    for (const m of new Set(done.filter(c => c.date).map(c => c.date.slice(0, 7)))) {
      // an older month that was never read stays unread: a part of it would pass for the whole
      if (editable().includes(m) || months.has(m)) await keepMonth(m, overlayMonth(emptyMonth(), m, done))
      await keepIndex([m])
    }
    if (done.some(c => !c.date)) await keepFoods(overlayFoods(emptyFoods(), done))
  }

  async function send() {
    await commit()   // as it is now, with what other tabs queued
    const lots = batches(queue()), tried = lots.flat()
    await sendLots(lots)
    if (!current()) return
    const q = queue()
    // an edit made meanwhile has another `at`: the next round sends it
    const left = tried.some(c => { const now = q[changeKey(c)]; return now?.at === c.at && !now.refused })
    if (stuck !== left) { stuck = left; emit() }
  }

  async function sendLots(lots) {
    while (lots.length) {
      const lot = lots.shift()
      if (!current()) return
      let results
      try {
        results = (await api.putDiary(lot))?.results
      } catch (e) {
        if (!current()) return
        if (e?.status !== 413 && e?.status !== 400) return void failed(e)
        // the whole send was refused: smaller ones may pass, and nothing is discarded
        if (lot.length > 1) {
          const half = Math.ceil(lot.length / 2)
          lots.unshift(lot.slice(0, half), lot.slice(half))
          continue
        }
        if (e.status !== 413) continue
        results = [{ ok: false, code: 'too-big' }]
      }
      if (!current() || !Array.isArray(results)) return
      setOffline(false)
      await keepSent(lot.flatMap((c, i) => (results[i]?.ok && !results[i].stale ? [{ ...c, at: results[i].at ?? c.at }] : [])))
      if (!current()) return
      await commit(q => settle(q, lot, results))
      for (const m of new Set(lot.map(c => c.date?.slice(0, 7)))) await (m ? fetchMonth(m) : fetchDiary())
    }
  }

  // One send at a time; a call during it makes another round, and awaits that too.
  const flush = () => {
    again = true
    return (sending ??= (async () => {
      try {
        await restore()
        while (again) { again = false; await send() }
      } finally { sending = null }
    })())
  }

  // Every month of the diary, for the export: the server's plus what still waits. It rejects rather
  // than give a part, and it leaves what the screen holds as it was.
  async function collect() {
    await restore()
    await commit()   // with what other tabs queued
    const answer = async ask => {
      const res = await ask()
      if (!current()) throw new Error('the account changed')
      return res
    }
    const before = queue()   // what is sent while the months are read leaves the queue
    const waiting = () => newest(before, queue())
    const list = (await answer(() => api.myDiary()))?.months
    if (!Array.isArray(list)) throw new Error('no diary')
    const queued = Object.values(waiting()).flatMap(c => (c.date ? [c.date.slice(0, 7)] : []))
    const docs = []
    for (const m of new Set([...list, ...queued].sort())) {
      const doc = await answer(() => api.myDiaryMonth(m))
      if (!doc?.days) throw new Error('no diary month')
      docs.push([m, doc])
    }
    return Object.fromEntries(docs.map(([m, doc]) => [m, overlayMonth(doc, m, waiting())]))
  }

  return {
    collect,
    getState() {
      if (day !== today()) snapshot = view()   // a new day may bring a new month
      return snapshot
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    async load() {
      await restore()
      await commit()
      await readCache()
      emit()
      if (!(await fetchDiary())) return
      for (const m of editable()) if (index.has(m)) await fetchMonth(m)
    },
    // false: it could not be read now (an older month then stays absent).
    async loadMonth(m) {
      await restore()
      return fetchMonth(m)
    },
    // Resolves once the changes are on the device; the send goes on by itself.
    async write(changes) {
      await restore()
      const merged = changes.reduce((all, c) => enqueue(all, c), queue())
      const fresh = Object.fromEntries(changes.map(c => [changeKey(c), merged[changeKey(c)]]))
      unsaved = { ...unsaved, ...fresh }
      emit()
      await commit(undefined, Object.values(fresh))
      flush().catch(e => console.warn('diary send', e))
    },
    flush,
    restore,   // resolves once what the device keeps has been read
    // true once the server's bank was read, asking for it when it was not yet
    async readFoods() {
      await restore()
      if (!foodsRead) await fetchDiary()
      return foodsRead
    },
    pending: () => Object.keys(queue()).length,
    // Whether what waits would outlive the app: it is in the database, or on a phone in the queue
    // file (writeJsonFile swallows a failure, so the file is read back).
    async kept() {
      if (durable && !Object.keys(unsaved).length) return true
      if (!file) return false
      await filed
      const back = await file.read()
      return Object.entries(queue()).every(([k, c]) => back?.[k]?.at === c.at)
    },
    unsaved: () => unsaved,
    // Signing out drops the cached copies and keeps the queue; `queue: true` drops that and the file.
    async forget({ queue: all = false } = {}) {
      dead = true
      wiped = all
      await restored
      months.clear()
      index.clear()
      foods = emptyFoods()
      foodsRead = false
      settled.clear()
      read.clear()
      if (all) { stored = {}; unsaved = {} }
      emit()
      await Promise.all((all ? [''] : ['month|', 'foods', 'index']).map(name => db.remove(key(name)).catch(() => {})))
      if (all && file) { await filed; await file.remove().catch(() => {}) }
    },
  }
}

/* ---- the app's sessions, one per account ---- */

const sessions = new Map()

export function diarySession(uid) {
  let session = sessions.get(uid)
  if (!session) sessions.set(uid, (session = createDiarySession({ uid })))
  return session
}

export function useDiary(uid) {
  const session = diarySession(uid)
  return useSyncExternalStore(session.subscribe, session.getState)
}

export const collectDiary = uid => diarySession(uid).collect()
export const flushDiary = uid => diarySession(uid).flush()
export const diaryPending = uid => diarySession(uid).pending()
export const diaryKept = uid => diarySession(uid).kept()

const drop = (uid, queue) => {
  const session = diarySession(uid)
  sessions.delete(uid)
  // what the database refused lives only in memory: it goes on with the account's next session
  const carried = session.unsaved()
  if (!queue && Object.keys(carried).length) sessions.set(uid, createDiarySession({ uid, carried }))
  return session.forget({ queue })
}
export const forgetDiary = uid => drop(uid, false)
export const wipeDiary = uid => drop(uid, true)
