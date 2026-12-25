// The trainer's private notes on a student, in memory while being written. Kept outside the
// component: the last save goes out as the page closes, and text that could not be saved has to be
// there on the next visit.
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from './i18n.js'
import { getNotes, saveNotes } from './trainer-api.js'

// sid → { visit, status: 'loading' | 'failed' | 'ready' | 'unsaved', text, saved, sent, rev, busy }
const notes = new Map()
const watchers = new Set()
const emit = () => watchers.forEach(fn => fn())
const put = (sid, patch) => { notes.set(sid, { ...notes.get(sid), ...patch }); emit() }

export const watchNotes = fn => { watchers.add(fn); return () => watchers.delete(fn) }
export const notesOf = sid => notes.get(sid)
export const typeNotes = (sid, text) => put(sid, { text })

/** Reads them, unless what is here has not reached the server yet. */
export async function openNotes(sid) {
  const kept = notes.get(sid)
  if (kept && (kept.busy || kept.text !== kept.saved)) return
  const visit = {}
  notes.set(sid, { visit, status: 'loading', text: '', saved: '' }); emit()
  const mine = patch => { if (notes.get(sid)?.visit === visit) put(sid, patch) }
  try {
    const { text, _rev } = await getNotes(sid)
    mine({ status: 'ready', text, saved: text, rev: _rev })
  } catch { mine({ status: 'failed' }) }
}

/** Saves what changed, one request at a time. */
export async function flushNotes(sid) {
  const n = notes.get(sid)
  if (!n || n.busy || n.text === n.saved) return
  const gone = () => notes.get(sid)?.visit !== n.visit
  put(sid, { busy: true, status: 'ready', sent: n.text })
  try {
    const { _rev } = await saveNotes(sid, n.text, n.rev)
    if (gone()) return
    put(sid, { busy: false, saved: n.text, rev: _rev })
  } catch (e) {
    if (gone()) return
    const theirs = e?.status === 409 && e.data?.notes
    if (!theirs) {
      put(sid, { busy: false, status: 'unsaved' })
      useUI.getState().toast(t('Could not save. Try again.'))
      return
    }
    // Our own text back: an earlier save landed and only its answer was lost.
    const ours = theirs.text === n.text || theirs.text === n.sent
    put(sid, { busy: false, saved: theirs.text, rev: theirs._rev, ...(ours ? {} : { text: theirs.text }) })
    if (!ours) { useUI.getState().toast(t('These notes changed on another device. The newer text is shown.')); return }
  }
  return flushNotes(sid)   // what was typed meanwhile
}

// Another account's notes are nobody else's to see, or to send.
useStore.subscribe((next, prev) => { if (next.user?.id !== prev.user?.id) { notes.clear(); emit() } })
