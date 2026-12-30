// The draft of a physical assessment, saved by itself (createDietDrafts). Its key is '<sid>/<aid>' and its `plan`
// is the record's content as typed, out of range values included; only validContent of it is sent. A concluded
// record never opens as a draft: the student reads it, and the server would take the save.
import { useStore } from '../store/useStore.js'
import { outOfRange, validContent } from './assessments.js'
import { listStudentAssessments, saveAssessment } from './assessments-api.js'
import { createDietDrafts } from './diet-draft.js'
import { useUI } from '../store/useUI.js'
import { t } from './i18n.js'

export const assessmentKey = (sid, aid) => `${sid}/${aid}`
export const isDraft = record => record.concludedAt == null
export const changedText = () => t('The assessment changed somewhere else')

// Each student's last known weight in kg, from the student's page to the assessment's. In memory only, never in
// the router's state: the browser may write history to disk.
export const lastWeights = new Map()
// A correction of a concluded assessment not yet saved, by assessmentKey: { from: the record it started from,
// content, lost: what was sent and may be stored all the same, conflict: true once the server refused it for a newer
// record, until Reload }. In memory too, so that leaving the page does not drop it. Only Save on its page sends it.
export const corrections = new Map()
export const correctionChanged = ({ from, content }) =>
  outOfRange(content).length > 0 || JSON.stringify(validContent(content)) !== JSON.stringify(validContent(from))
if (typeof window !== 'undefined') window.addEventListener('beforeunload', e => {
  if (![...corrections.values()].some(correctionChanged)) return
  e.preventDefault()
  e.returnValue = ''
})
useStore.subscribe((next, prev) => {
  if (next.user?.id === prev.user?.id) return
  lastWeights.clear()
  corrections.clear()
})

// The API's own 404. One without its body is a proxy's, as while the app restarts, and says nothing of the record.
export const isGone = e => e?.status === 404 && !!e.data?.error
export const goneText = () => t('This assessment is no longer available.')
// What an open page does when a save finds its record gone, by assessmentKey: it reads the record again.
export const goneChecks = new Map()

export const assessmentDrafts = createDietDrafts({
  load: async key => {
    const [sid, aid] = key.split('/')
    const { shared, assessments } = await listStudentAssessments(sid)
    const rec = shared && assessments.find(a => a.id === aid)
    if (!rec || !isDraft(rec)) throw new Error('not a draft')
    const { date, profile, values, note } = rec
    return { plan: { date, profile, values, note }, rev: rec._rev }
  },
  save: async (key, plan, rev) => {
    try { return { rev: (await saveAssessment(...key.split('/'), validContent(plan), rev)).assessment._rev } }
    catch (e) {
      // With no page open nobody else would drop the edits, and every hidden tab would send them again.
      if (isGone(e)) {
        if (goneChecks.has(key)) goneChecks.get(key)()
        else if (assessmentDrafts.has(key)) { assessmentDrafts.drop(key); useUI.getState().toast(goneText()) }
      }
      throw e
    }
  },
  sent: validContent,
  held: e => {
    const rec = e.data?.assessment
    return rec && isDraft(rec) ? { plan: validContent(rec), rev: rec._rev } : null
  },
  changedText,
})

/* A save or the conclusion made inside run(). A 409 that holds what was just sent, `done` or not as asked, is
   an earlier try whose answer was lost: that record is the answer. Any other error but a definite refusal
   carries `sent`, which run() keeps: the server may have stored it all the same. → the record */
export const settled = (request, content, done) => request.then(r => r.assessment, e => {
  const rec = e?.status === 409 && e.data?.assessment
  if (rec && isDraft(rec) === !done && JSON.stringify(validContent(rec)) === JSON.stringify(content)) return rec
  throw e?.status === 400 || e?.status === 404 ? e : Object.assign(e, { sent: content })
})
