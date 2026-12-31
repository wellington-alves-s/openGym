// The physical assessment routes (api/assessment-routes.js), through api.js like every other call.
import { api } from './api.js'
import { contentOfRecord } from './assessments.js'

const send = (method, path, body) => api(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
// An id from outside is one path segment, whatever it holds.
const seg = s => encodeURIComponent(s)
const ofStudent = sid => `/api/trainer/students/${seg(sid)}/assessments`
const one = (sid, aid) => `${ofStudent(sid)}/${seg(aid)}`

// Below, contentOfRecord sends the content and nothing else: a whole record handed in does not travel, and a part
// the content does not have is left out, which keeps what the server has of it.

// What the trainer recorded about one student. `shared: false` when the student has not allowed it.
export async function listStudentAssessments(sid) {
  const r = await api(ofStudent(sid))
  return { shared: r.shared === true, assessments: r.assessments || [] }
}
// → { assessment, existed? }: a date already used answers with that record, unchanged.
export const createAssessment = (sid, content) => send('POST', ofStudent(sid), contentOfRecord(content))
// → { assessment }. A stale rev rejects with 409 and `data.assessment`.
export const saveAssessment = (sid, aid, content, rev) => send('PUT', one(sid, aid), { ...contentOfRecord(content), _rev: rev })
export const concludeAssessment = (sid, aid, content, rev) => send('POST', `${one(sid, aid)}/conclude`, { ...contentOfRecord(content), _rev: rev })
export const deleteStudentAssessment = (sid, aid) => send('DELETE', one(sid, aid))

// The student's own, concluded only.
export async function myAssessments() {
  const { assessments } = await api('/api/student/assessments')
  // An empty list empties the offline copy, so an answer we cannot read must not become one.
  if (!Array.isArray(assessments)) throw new Error('unreadable assessments answer')
  return assessments
}
export const deleteMyAssessment = aid => send('DELETE', `/api/student/assessments/${seg(aid)}`)
