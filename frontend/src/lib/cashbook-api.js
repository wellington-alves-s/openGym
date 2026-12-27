// The cash book routes (api/cashbook-routes.js), through api.js like every other call.
import { api } from './api.js'

const BASE = '/api/trainer/cashbook'
const item = (kind, id) => `${BASE}/${kind}/${encodeURIComponent(id)}`
const put = (path, body) => api(path, { method: 'PUT', body: JSON.stringify(body) })
const del = path => api(path, { method: 'DELETE' })

export const getCashbook = () => api(BASE)   // → { categories, entries }
// Each write answers { cashbook }. The same id sent again updates, never duplicates.
export const putEntry = (id, body) => put(item('entries', id), body)   // { type, amount, date, category, description }
export const deleteEntry = id => del(item('entries', id))
export const putCategory = (id, body) => put(item('categories', id), body)   // { type, name }
export const deleteCategory = id => del(item('categories', id))
