// Refreshes the device's copy of the student's assessments (lib/assessment-cache.js).
import { useStore } from '../store/useStore.js'
import { myAssessments } from './assessments-api.js'
import { assessmentStamp, writeAssessmentCache } from './assessment-cache.js'

// No error takes the copy away: not a 404 (leaving a trainer keeps the assessments), not a lost
// network. An answer asked for before a removal or a clear is old, and is dropped.
export async function syncAssessments({ fetch, stamp, write }) {
  try {
    const before = stamp()
    const list = await fetch()
    if (stamp() === before) write(list)
  } catch { /* the copy stays */ }
}

/** Asks for this account's assessments. Never rejects. */
export async function refreshAssessments(uid) {
  if (!uid) return
  // Health data: an answer that lands after a sign-out or a switch of account, in this tab or
  // another of this browser (gym_owner), is never written.
  const current = () => useStore.getState().user?.id === uid && (localStorage.getItem('gym_owner') ?? uid) === uid
  await syncAssessments({
    fetch: myAssessments,
    stamp: () => assessmentStamp(uid),
    write: list => { if (current()) writeAssessmentCache(uid, list) },
  })
}
