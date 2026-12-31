// The draft of a physical assessment, saved by itself (createDietDrafts). Its key is '<sid>/<aid>' and its `plan`
// is the record's content as typed, out of range values included; only validContent of it is sent. A concluded
// record never opens as a draft: the student reads it, and the server would take the save.
import { useStore } from '../store/useStore.js'
import { contentOfRecord, outOfRange, validContent, withoutPhysical } from './assessments.js'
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

// Whether a record of the server holds what was sent. Only the parts both have are compared: the student's consent
// may have come or gone since, and with it the tests and the posture in what the server answers.
export const sameContent = (record, content) => {
  const theirs = validContent(record)
  return Object.keys(content).every(k => !(k in theirs) || JSON.stringify(theirs[k]) === JSON.stringify(content[k]))
}

// The student has not accepted the text that covers tests and posture: refused with either in it, even empty.
export const isUnconsented = e => e?.data?.code === 'consent-tests'
export const unconsentedText = () => t('The student has not accepted the new text, so tests and posture were not saved.')
// After such a refusal: takes both out of the draft and says so. → false when it is another error, or the draft is gone
export const dropPhysical = (e, key) => {
  if (!isUnconsented(e) || !assessmentDrafts.has(key)) return false
  assessmentDrafts.change(key, withoutPhysical)
  useUI.getState().toast(unconsentedText())
  return true
}

export const assessmentDrafts = createDietDrafts({
  load: async key => {
    const [sid, aid] = key.split('/')
    const { shared, assessments } = await listStudentAssessments(sid)
    const rec = shared && assessments.find(a => a.id === aid)
    if (!rec || !isDraft(rec)) throw new Error('not a draft')
    return { plan: contentOfRecord(rec), rev: rec._rev }
  },
  save: async (key, plan, rev) => {
    const content = validContent(plan)
    const send = what => saveAssessment(...key.split('/'), what, rev)
    try {
      const { assessment } = await send(content).catch(e => {
        if (!dropPhysical(e, key)) throw e
        return send(withoutPhysical(content))
      })
      return { rev: assessment._rev }
    } catch (e) {
      // With no page open nobody else would drop the edits, and every hidden tab would send them again.
      if (isGone(e)) {
        if (goneChecks.has(key)) goneChecks.get(key)()
        else if (assessmentDrafts.has(key)) { assessmentDrafts.drop(key); useUI.getState().toast(goneText()) }
      }
      throw e
    }
  },
  sent: validContent,
  same: (theirs, out) => sameContent(theirs, JSON.parse(out)),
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
  if (rec && isDraft(rec) === !done && sameContent(rec, content)) return rec
  throw e?.status === 400 || e?.status === 404 ? e : Object.assign(e, { sent: content })
})
