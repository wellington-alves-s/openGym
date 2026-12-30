// The student a trainer has open, in memory only and one at a time. App draws every tab as a new
// page, so it lives here: App says where the trainer is (syncStudentSession), pages only subscribe.
import { useSyncExternalStore } from 'react'
import { matchPath } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { openStudentView, studentView } from './student-view.js'
import { getStudentData, listStudents } from './trainer-api.js'
import { listStudentAssessments } from './assessments-api.js'

const READ_PAGES = [undefined, 'activity', 'history', 'body', 'photos', 'files']
const LOADING = Object.freeze({ status: 'loading', student: null, view: null })

let snap = null        // { sid, status, student, view }, a new object on each change
let closeView = null   // of the view open now
let request = null     // the load whose answers still count

const watchers = new Set()
const watch = fn => { watchers.add(fn); return () => watchers.delete(fn) }
const set = next => { snap = next; watchers.forEach(fn => fn()) }
const put = patch => set({ ...snap, ...patch })

function shut() {
  if (!closeView) return
  useUI.getState().closeAll()   // they are drawn at the app's root and hold the view
  closeView()
  closeView = null
}
const end = (status, student = snap.student) => { shut(); put({ status, student, view: null }) }

// The physical assessments that Body joins in, where it may. Without them the page still opens.
async function assessmentsOf(sid, shares) {
  if (!shares.measures || !shares.assessments) return { assessments: [], assessmentsFailed: false }
  try { return { assessments: (await listStudentAssessments(sid)).assessments, assessmentsFailed: false } }
  catch { return { assessments: [], assessmentsFailed: true } }
}

async function load(sid) {
  const mine = request = {}
  const late = () => request !== mine
  let student
  try {
    student = (await listStudents()).find(s => s.id === sid)
    if (late()) return
    if (!student) { end('gone'); return }
    // The invoices and the private notes are all there is; a deleted account (`gone`) took the notes too.
    if (student.status === 'unlinked' || student.gone) { end('unlinked', student); return }
    if (student.status === 'invited') { put({ status: 'invited', student }); return }
    put({ student })
    const answer = await getStudentData(sid)
    if (late()) return
    const joined = await assessmentsOf(sid, answer.shares)
    if (late()) return
    const base = '/students/' + sid
    const view = { ...studentView(sid, answer), ...joined, paths: { body: base + '/body', photos: base + '/photos' } }
    closeView = openStudentView(view)   // before anything draws it; the view it replaces needs no close
    put({ status: 'ready', view })
  } catch (e) {
    if (late()) return
    if (student && e?.status === 404) end('gone')
    else if (snap.status !== 'ready') end('failed')   // a reload that failed leaves the page as it was
  }
}

export function dropStudentSession() {
  request = null
  shut()
  if (snap) set(null)
}

/** A page that reads a student loads that student once; any other path, the plan's included, drops it. */
export function syncStudentSession(pathname) {
  const m = matchPath('/students/:sid/:tab?', pathname || '')
  const sid = m && READ_PAGES.includes(m.params.tab?.toLowerCase()) ? m.params.sid : null
  if (sid && snap?.sid === sid) return
  dropStudentSession()
  if (!sid) return
  set({ ...LOADING, sid })
  load(sid)
}

export function reloadStudentSession() {
  if (!snap) return
  if (snap.status === 'failed') put({ status: 'loading' })
  load(snap.sid)
}

/** The record a PUT returned, for the header and the options. */
export const setStudentRecord = student => { if (snap?.sid === student.id) put({ student }) }

/** → { status: 'loading' | 'ready' | 'invited' | 'unlinked' | 'failed' | 'gone', student, view } */
export const useStudentSession = sid => useSyncExternalStore(watch, () => (snap?.sid === sid ? snap : LOADING))

/** The view open now, or null. For App: what a view changes outside React is not reactive. */
export const useOpenStudentView = () => useSyncExternalStore(watch, () => snap?.view || null)

// Every way of signing out ends in a change of user. A refused session keeps the user and asks to
// sign in again: the student's data goes, the page stays with "Try again".
useStore.subscribe((next, prev) => {
  if (next.user?.id !== prev.user?.id) dropStudentSession()
  else if (snap && next.sync?.auth && !prev.sync?.auth) { request = null; end('failed') }
})
