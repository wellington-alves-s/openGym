// The agenda routes (api/agenda-routes.js), through api.js like every other call. A write carries the
// device's time zone: "today" and the day-before notice are on the trainer's clock.
import { api } from './api.js'
import { localTZ } from './format.js'

const BASE = '/api/trainer/agenda'
const item = id => `${BASE}/${encodeURIComponent(id)}`
const put = (path, body) => api(path, { method: 'PUT', body: JSON.stringify({ ...body, tz: localTZ() }) })

export const getAgenda = (from, to) => api(`${BASE}?from=${from}&to=${to}`)   // → { items, due }
export const putAppointment = (id, body) => put(item(id), body)   // → { ok, clash }
export const putDay = (id, on, body) => put(`${item(id)}/on/${on}`, body)   // → { ok, clash }
export const deleteAppointment = (id, from) => api(item(id) + (from ? `?from=${from}` : ''), { method: 'DELETE' })
export const myAgenda = () => api('/api/student/agenda')   // → { trainer, items }
