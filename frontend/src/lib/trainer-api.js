// The trainer-mode routes (api/trainer-routes.js), through api.js like every other call.
import { api, createPasskey } from './api.js'

const send = (method, path, body) => api(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
// An id or code from outside is one path segment, whatever it holds.
const seg = s => encodeURIComponent(s)

// A trainer's students.
export const listStudents = async () => (await api('/api/trainer/students')).students || []
export const createStudent = ({ name, phone, email }) => send('POST', '/api/trainer/students', { name, phone, email })   // → { student, code }
export const newInvite = async id => (await send('POST', `/api/trainer/students/${seg(id)}/invite`)).code
export const removeStudent = id => send('DELETE', `/api/trainer/students/${seg(id)}`)
export const unlinkStudent = id => send('POST', `/api/trainer/students/${seg(id)}/unlink`)
export const updateStudent = (id, patch) => send('PUT', `/api/trainer/students/${seg(id)}`, patch)   // { phone?, inactive? } → { student }

// Following a student: what they share, read only, and who is training.
export const getStudentData = id => api(`/api/trainer/students/${seg(id)}/data`)   // → { data, shares, linkedAt, versions }
export const studentMediaPath = (id, hash) => `/api/trainer/students/${seg(id)}/media/${seg(hash)}`
export const getEngagement = () => api('/api/trainer/engagement')   // → { students }

// The trainer's private notes on a student. A stale _rev rejects with 409 and `data.notes`.
export const getNotes = id => api(`/api/trainer/students/${seg(id)}/notes`)   // → { text, _rev }
export const saveNotes = (id, text, rev) => send('PUT', `/api/trainer/students/${seg(id)}/notes`, { text, _rev: rev })   // → { text, _rev }

// The WhatsApp number the trainer's students are given.
export const getTrainerProfile = () => api('/api/trainer/me')   // → { whatsapp }
export const saveTrainerProfile = patch => send('PUT', '/api/trainer/me', patch)   // → { whatsapp }

// A student's prescribed plan: a draft program and its published versions. Each change carries the
// _rev it last saw; a stale one rejects with status 409 and the current plan on `data.rx`.
export const getRx = id => api(`/api/trainer/students/${seg(id)}/rx`)   // → { rx }, the draft as rx.draft.program
export const saveRxDraft = (id, program, rev) => send('PUT', `/api/trainer/students/${seg(id)}/rx/draft`, { program, _rev: rev })   // → { rx }
export const publishRx = (id, note, rev) => send('POST', `/api/trainer/students/${seg(id)}/rx/publish`, { note, _rev: rev })   // → { rx, v }
export const restoreRx = (id, v, rev) => send('POST', `/api/trainer/students/${seg(id)}/rx/restore`, { v, _rev: rev })   // → { rx }

// A trainer's models: one plan bundle under a name. A stale _rev rejects with 409 and `data.model`.
export const listModels = async () => (await api('/api/trainer/models')).models || []
export const getModel = id => api(`/api/trainer/models/${seg(id)}`)   // → { model }
export const createModel = ({ name, bundle }) => send('POST', '/api/trainer/models', { name, bundle })   // → { model }
export const saveModel = (id, { name, bundle, _rev }) => send('PUT', `/api/trainer/models/${seg(id)}`, { name, bundle, _rev })   // → { model }
export const deleteModel = id => send('DELETE', `/api/trainer/models/${seg(id)}`)

// A student's diet plan, like the prescribed one; a stale _rev rejects with 409 and `data.diet`.
export const getDiet = id => api(`/api/trainer/students/${seg(id)}/diet`)   // → { diet }, the draft as diet.draft.plan (null at first)
export const saveDietDraft = (id, plan, rev) => send('PUT', `/api/trainer/students/${seg(id)}/diet/draft`, { plan, _rev: rev })   // → { diet }
export const publishDiet = (id, note, rev) => send('POST', `/api/trainer/students/${seg(id)}/diet/publish`, { note, _rev: rev })   // → { diet, v }
export const restoreDiet = (id, v, rev) => send('POST', `/api/trainer/students/${seg(id)}/diet/restore`, { v, _rev: rev })   // → { diet }
export const getDietVersion = (id, v) => api(`/api/trainer/students/${seg(id)}/diet/versions/${seg(v)}`)   // → { version }

// Diet models. A stale _rev rejects with 409 and `data.model`.
export const listDietModels = async () => (await api('/api/trainer/diet-models')).models || []
export const getDietModel = id => api(`/api/trainer/diet-models/${seg(id)}`)   // → { model }
export const createDietModel = ({ name, plan }) => send('POST', '/api/trainer/diet-models', { name, plan })   // → { model }
export const saveDietModel = (id, { name, plan, _rev }) => send('PUT', `/api/trainer/diet-models/${seg(id)}`, { name, plan, _rev })   // → { model }
export const deleteDietModel = id => send('DELETE', `/api/trainer/diet-models/${seg(id)}`)

// The trainer's own foods and household measures: one document with its own _rev.
export const getFoods = async () => (await api('/api/trainer/foods')).doc
export const saveFoods = async doc => (await send('PUT', '/api/trainer/foods', { doc })).doc
// One change to it: `fn` must be pure, since a 409 applies it again to what the other device wrote.
export async function changeFoods(fn) {
  const doc = await getFoods()
  try { return await saveFoods(fn(doc)) }
  catch (e) {
    if (e?.status !== 409) throw e
    return saveFoods(fn(e.data?.doc || await getFoods()))
  }
}

// Joining with an invite code (public).
export const joinInfo = code => api(`/api/join/${seg(code)}`)   // → { trainerName, studentName, shares }
export const joinWithPassword = async (code, { name, password, consent }) =>
  (await send('POST', `/api/join/${seg(code)}/password`, { name, password, consent })).user
export async function joinWithPasskey(code, { name, consent }) {
  const { cid, options } = await send('POST', `/api/join/${seg(code)}/options`, { name })
  const credential = await createPasskey(options)
  return (await send('POST', `/api/join/${seg(code)}/verify`, { cid, credential, consent })).user
}

// A student's side.
export const myTrainer = () => api('/api/student/trainer')   // → { trainer, since, consent }
export const setConsent = consent => send('PUT', '/api/student/consent', consent)
export const leaveTrainer = () => send('POST', '/api/student/unlink')
export const studentRxRev = () => api('/api/student/rx/rev')   // → { v: number | null }
export const studentRx = () => api('/api/student/rx')   // → { v, at, note, bundle }
export const studentDietRev = () => api('/api/student/diet/rev')   // → { v: number | null }
export const studentDiet = () => api('/api/student/diet')   // → { v, at, note, plan } | { v: null }

// The food diary (api/diary.js has the shapes). The student's routes work linked to a trainer or not.
export const myDiary = () => api('/api/student/diary')   // → { months, foods }
export const myDiaryMonth = month => api(`/api/student/diary/${seg(month)}`)   // → { days, plans }
export const putDiary = changes => send('PUT', '/api/student/diary', { changes })   // → { results }, one per change
export const getStudentDiary = (id, month) => api(`/api/trainer/students/${seg(id)}/diary/${seg(month)}`)   // → { shared, tracking, from, days, plans }

// The owner's side.
export const listTrainers = async () => (await api('/api/admin/trainers')).trainers || []
export const approveTrainer = id => send('POST', '/api/admin/trainer/approve', { id })
export const rejectTrainer = id => send('POST', '/api/admin/trainer/reject', { id })
export const setTrainerMode = (id, on) => send('POST', '/api/admin/user/trainer', { id, on })
