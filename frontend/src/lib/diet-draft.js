// The trainer's diet drafts, one per key (a student, or a diet model): the document is loaded once and saved by
// itself 800 ms after the last change, each save with the revision the one before returned. Sessions
// live here and not in a component, as in lib/draft-session.js: leaving the page keeps the edits that
// did not go up. Of a save's answer only the revision is kept, since the plan on screen may already
// be ahead of it. A 409 means it changed somewhere else: saving stops until reload(). Except when
// what the server holds is a save of this session whose answer was lost: then it goes on from there.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { emptyPlan } from './diet.js'
import { t } from './i18n.js'
import { getDiet, getDietModel, saveDietDraft, saveDietModel } from './trainer-api.js'

const DEBOUNCE_MS = 800
const notSent = () => new Error(t('Could not save. Try again.'))

// load(key) → { plan, rev }; save(key, plan, rev) → { rev }. held(e) → { plan, rev }, what the server
// holds, from a save's 409. sent(plan): what `save` really sends of it, when that is not all; held()
// answers in that form. same(theirs, out): whether that plan is `out`, a sent one as JSON. changedText: what a 409 says.
export function createDietDrafts({ load, save, held = () => null, sent = plan => plan, same = (theirs, out) => JSON.stringify(theirs) === out, changedText = () => t('The meal plan changed somewhere else') }) {
  const changedElsewhere = () => Object.assign(new Error(changedText()), { status: 409 })
  const sessions = new Map()   // key → session, only while the page is open or holds unsaved edits
  const loading = new Map()    // key → the load under way
  const pages = new Map()      // key → how many copies of the page are mounted
  let account = 0              // bumped on every change of signed-in user: older loads are void
  const watchers = new Set()
  const emit = () => watchers.forEach(fn => fn())
  const watch = fn => { watchers.add(fn); return () => watchers.delete(fn) }

  function createSession(key, doc) {
    const s = { key, plan: doc.plan, rev: doc.rev, status: 'ready', users: 0, timer: null, inFlight: null,
      dirty: false, failed: false, stopped: false, running: false, held: false, unanswered: [] }
    const setStatus = status => { s.status = status; emit() }
    s.conflict = () => {
      if (s.stopped) return   // said once; a disposed session says nothing
      s.stopped = true; clearTimeout(s.timer); s.timer = null; setStatus('conflict')
      useUI.getState().toast(changedText())
    }
    s.save = () => {
      clearTimeout(s.timer); s.timer = null
      if (s.stopped || s.held || s.inFlight || !s.dirty) return
      s.dirty = false; s.failed = false
      const out = JSON.stringify(sent(s.plan))
      s.inFlight = save(key, s.plan, s.rev)
        .then(({ rev }) => { s.rev = rev; s.unanswered = []; setStatus('ready') })
        .catch(e => {
          s.dirty = true
          if (e?.status !== 409) {
            s.unanswered.push(out)   // the server may have stored it all the same
            s.failed = true; setStatus('unsaved'); return
          }
          const theirs = held(e)
          if (!theirs || !s.unanswered.some(out => same(theirs.plan, out))) return s.conflict()
          // Ours: take its revision, and `finally` sends what is on screen. With the list empty
          // again, a second 409 is a conflict.
          s.rev = theirs.rev; s.unanswered = []
        })
        .finally(() => { s.inFlight = null; if (s.dirty && !s.failed && !s.timer) s.save() })
    }
    s.schedule = () => { clearTimeout(s.timer); s.timer = setTimeout(s.save, DEBOUNCE_MS) }
    s.change = fn => {
      if (sessions.get(key) !== s) return   // bound before a reload or an account switch
      const next = fn(s.plan)
      if (next === s.plan) return
      s.plan = next
      s.dirty = true   // after a conflict too: leaving has to warn
      if (!s.stopped) { s.failed = false; s.schedule() }
      emit()
    }
    // → true once every edit is on the server, those made while a save was out included.
    s.flush = async () => {
      do { s.save(); while (s.inFlight) await s.inFlight } while (s.dirty && !s.failed && !s.stopped && !s.held)
      return !s.dirty
    }
    return s
  }

  function dispose(s) {
    s.stopped = true; clearTimeout(s.timer)
    if (sessions.get(s.key) === s) { sessions.delete(s.key); emit() }
  }
  // Drops the session and what it did not send; an open page reads the document again.
  const drop = key => { const s = sessions.get(key); if (s) dispose(s) }

  function ensure(key) {
    if (sessions.has(key)) return Promise.resolve()
    if (!loading.has(key)) {
      const at = account
      const p = load(key).then(doc => {
        // Nobody is looking any more, or someone else signed in: the next visit reads it afresh.
        if (at !== account || !pages.get(key)) return
        sessions.set(key, createSession(key, doc)); emit()
      }).finally(() => { if (loading.get(key) === p) loading.delete(key) })
      loading.set(key, p)
    }
    return loading.get(key)
  }

  // Nobody is looking: send what is left, and forget the session once it is all in.
  function settle(s) {
    s.flush().then(ok => {
      if (sessions.get(s.key) !== s || s.users > 0 || s.running) return
      if (ok) dispose(s)
      else useUI.getState().toast(s.stopped ? changedText() : t('Could not save. Try again.'))
    })
  }
  function page(key) {
    pages.set(key, (pages.get(key) || 0) + 1)
    return () => { const n = pages.get(key) - 1; if (n) pages.set(key, n); else pages.delete(key) }
  }
  function acquire(s) {
    s.users++
    if (s.dirty && !s.timer && !s.inFlight && !s.stopped) s.schedule()   // edits a failed save left behind
    return () => { if (--s.users === 0 && !s.running) settle(s) }
  }

  /* Publish and restore, which change the revision too: sends what is waiting, holds further saves,
     calls fn(rev) → { rev, plan? }, adopts both and lets go. What was typed during a publish is saved
     afterwards. Rejects without calling fn while the edits cannot be sent. An fn that saves the plan
     itself puts what it sent on its error as `sent`: the server may have stored it all the same. */
  async function run(key, fn) {
    const s = sessions.get(key)
    if (!s || s.running) throw notSent()
    if (s.stopped) throw changedElsewhere()
    s.running = true
    try {
      const saved = await s.flush()
      if (sessions.get(key) !== s) throw notSent()
      if (s.stopped) throw changedElsewhere()
      if (!saved) throw notSent()
      s.held = true
      const res = await fn(s.rev).catch(e => {
        if (e?.status === 409) s.conflict()
        else if (e?.sent) s.unanswered.push(JSON.stringify(e.sent))
        throw e
      })
      s.rev = res.rev
      s.unanswered = []
      if (res.plan) { s.plan = res.plan; s.dirty = false; clearTimeout(s.timer); s.timer = null }
      s.status = 'ready'; emit()
      return res
    } finally {
      s.running = false; s.held = false
      if (sessions.get(key) === s) {
        if (!s.users) settle(s)
        else if (s.dirty && !s.failed && !s.stopped) s.schedule()
      }
    }
  }

  /* For a rename, or whoever reads the document next: resolves once what is waiting is on the
     server, and forgets a session nobody has open, so the next visit reads the new revision.
     Rejects while the edits cannot be sent. */
  async function whenSaved(key) {
    const s = sessions.get(key)
    if (!s) return
    if (s.stopped) throw changedElsewhere()
    if (!await s.flush()) throw notSent()
    if (!s.users && !s.running) dispose(s)
  }

  // The page around the editor. status: 'loading' | 'ready' | 'failed' (not loaded) | 'unsaved' | 'conflict'.
  // `change` is bound to the document on screen, so one kept from before a reload changes nothing.
  function use(key) {
    const session = useSyncExternalStore(watch, () => sessions.get(key) || null)
    const status = useSyncExternalStore(watch, () => session?.status || '')
    const plan = useSyncExternalStore(watch, () => session?.plan || null)
    const [failed, setFailed] = useState(false)
    useEffect(() => page(key), [key])
    const open = useCallback(() => { setFailed(false); ensure(key).catch(() => setFailed(true)) }, [key])
    useEffect(() => { if (!session) open() }, [session, open])
    useEffect(() => (session ? acquire(session) : undefined), [session])
    return {
      status: session ? status : failed ? 'failed' : 'loading',
      plan,
      change: fn => session?.change(fn),
      retry: () => (session ? session.save() : open()),
      reload: () => drop(key),
    }
  }

  // A tab closed or put away within 800 ms of an edit still saves it.
  if (typeof window !== 'undefined') {
    const saveAll = () => sessions.forEach(s => s.save())
    window.addEventListener('pagehide', saveAll)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveAll() })
  }

  // Whatever the previous account had open or unsaved goes with it.
  useStore.subscribe((next, prev) => {
    if (next.user?.id === prev.user?.id) return
    account++
    sessions.forEach(dispose)
    loading.clear()
  })

  // A change from outside the page, as what a save's refusal takes out of the plan.
  const change = (key, fn) => sessions.get(key)?.change(fn)

  return { use, run, change, drop, whenSaved, watch, has: key => sessions.has(key) }
}

// A student's draft. The server's starts as `plan: null`: the first menu is named in the trainer's
// language, and nothing is saved until something changes.
export const studentDietDrafts = createDietDrafts({
  load: async sid => {
    const { diet } = await getDiet(sid)
    return { plan: diet.draft.plan || emptyPlan(t('Menu {0}', 1)), rev: diet._rev }
  },
  save: async (sid, plan, rev) => ({ rev: (await saveDietDraft(sid, plan, rev)).diet._rev }),
  held: e => e.data?.diet && { plan: e.data.diet.draft.plan, rev: e.data.diet._rev },
})

// A diet model's plan, under the model's own revision.
export const dietModelDrafts = createDietDrafts({
  load: async mid => { const { model } = await getDietModel(mid); return { plan: model.plan, rev: model._rev } },
  save: async (mid, plan, rev) => ({ rev: (await saveDietModel(mid, { plan, _rev: rev })).model._rev }),
  held: e => e.data?.model && { plan: e.data.model.plan, rev: e.data.model._rev },   // no name goes up, so none is undone
  changedText: () => t('The model changed somewhere else'),
})
