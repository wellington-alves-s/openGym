// The questionnaire routes (api/form-routes.js), through api.js like every other call.
import { api } from './api.js'

const send = (method, path, body) => api(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
// An id from outside is one path segment, whatever it holds.
const seg = s => encodeURIComponent(s)

// A trainer's templates. A stale _rev rejects with 409 and `data.model`.
export const listFormModels = async () => (await api('/api/trainer/form-models')).models || []
export const getFormModel = id => api(`/api/trainer/form-models/${seg(id)}`)   // → { model }
export const createFormModel = ({ name, questions }) => send('POST', '/api/trainer/form-models', { name, questions })   // → { model }
export const saveFormModel = (id, { name, questions, _rev }) => send('PUT', `/api/trainer/form-models/${seg(id)}`, { name, questions, _rev })   // → { model }
export const deleteFormModel = id => send('DELETE', `/api/trainer/form-models/${seg(id)}`)

// What the trainer asked of one student.
export const listStudentForms = async sid => (await api(`/api/trainer/students/${seg(sid)}/forms`)).forms || []
export const askForm = (sid, modelId) => send('POST', `/api/trainer/students/${seg(sid)}/forms`, { model: modelId })   // → { form }
export const getStudentForm = (sid, fid) => api(`/api/trainer/students/${seg(sid)}/forms/${seg(fid)}`)   // → { form }, sent ones only
export const cancelForm = (sid, fid) => send('DELETE', `/api/trainer/students/${seg(sid)}/forms/${seg(fid)}`)

// The student's own.
export const myForms = async () => (await api('/api/student/forms')).forms || []
export const myForm = fid => api(`/api/student/forms/${seg(fid)}`)   // → { form, trainerName }
export const exportMyForms = async () => (await api('/api/student/forms/export')).forms || []
export const saveFormDraft = (fid, answers) => send('PUT', `/api/student/forms/${seg(fid)}`, { answers })
// Call only once the student has confirmed who will see the answers: the server records it as their consent.
export const sendForm = (fid, answers) => send('POST', `/api/student/forms/${seg(fid)}/send`, { answers, consent: true })   // → { form }
export const withdrawForm = fid => send('POST', `/api/student/forms/${seg(fid)}/withdraw`)   // → { form }
export const deleteForm = fid => send('DELETE', `/api/student/forms/${seg(fid)}`)
