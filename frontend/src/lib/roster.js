// A trainer's linked students with the level of each, for their Home and the list. Pure.
import { isoOf } from './format.js'
import { workoutDay } from './history.js'
import { calendarOf, engagementOf } from './engagement.js'

/** What lib/engagement.js needs of a student. The student's page and the list both use it, so they agree on the level. */
export const engagementInput = ({ student, linkedAt, trained, versions, today }) => ({
  today,
  linkedDay: isoOf(new Date(linkedAt || student.linkedAt || student.created)),
  trained: trained.map(workoutDay).filter(Boolean),
  versions: calendarOf(versions),
})

/** The active records, inactive students included. `engagement`: the students of getEngagement(), null
    when it failed. Whoever it could not read or did not send has a null level. */
export function roster(students, engagement, today) {
  const sent = new Map((engagement || []).map(e => [e.id, e]))
  return students.filter(s => s.status === 'active').map(student => {
    const e = sent.get(student.id)
    if (!e || e.unreadable) return { ...student, level: null, sinceLast: null, stopped: null, messages: [], forms: e?.forms || [] }
    const { level, sinceLast, stopped } = engagementOf(engagementInput({ ...e, student, today }))
    return { ...student, level, sinceLast, stopped, messages: e.messages, forms: e.forms || [] }
  })
}
