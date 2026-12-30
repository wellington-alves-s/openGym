// What the Body screen shows: the person's data with the trainer's concluded assessments joined in
// (lib/assessment-merge.js). To be read only: whatever writes takes the store's own state.
import { useMemo, useSyncExternalStore } from 'react'
import { useStore } from '../store/useStore.js'
import { readAssessmentCache, subscribeAssessments } from './assessment-cache.js'
import { mergeAssessments } from './assessment-merge.js'
import { normalizeMeasurementsState } from './measurements.js'
import { isStudent } from './roles.js'
import { useViewS } from './student-view.js'

/** The signed-in student's id, whose assessments the device keeps; null for anyone else and on a student's page. */
export const useAssessmentsUid = view => useStore(s => (!view && isStudent(s.user) ? s.user.id : null))

/** With a `view` (lib/student-view.js), the student's, joined only where they share their measurements. */
export function useBodyS(view) {
  const S = useViewS(view)
  const uid = useAssessmentsUid(view)
  const mine = useSyncExternalStore(subscribeAssessments, () => readAssessmentCache(uid))
  const records = !view ? mine : view.shares.measures ? view.assessments : null
  // A student's document was never put into its usual shape on this device, so a copy is.
  return useMemo(() => mergeAssessments(view ? normalizeMeasurementsState({ ...S }) : S, records), [S, view, records])
}

/** Where the assessment `id` opens, and the options that bring its back arrow to Body. */
export const assessmentLink = (view, id) => view
  ? [`/students/${view.sid}/assessments/${id}`, { state: { from: view.paths.body } }]
  : [`/assessments/${id}`, { state: { from: '/body' } }]
