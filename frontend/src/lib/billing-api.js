// The billing routes (api/billing-routes.js), through api.js like every other call.
import { api } from './api.js'

const seg = s => encodeURIComponent(s)
// Every trainer write says which time zone "today" is in. Last, so a stored `tz` sent back cannot win.
const write = (method, path, body) => api(path, { method, body: JSON.stringify({ ...body, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }) })
const student = sid => `/api/trainer/students/${seg(sid)}/billing`

export const getBilling = () => api('/api/trainer/billing')   // → { settings, today, students }
export const saveBillingSettings = s => write('PUT', '/api/trainer/billing/settings', s)   // { pix, advanceDays, blockDays } → { settings }
export const createPlan = p => write('POST', '/api/trainer/billing/plans', p)   // { name, amount, cycle } → { settings }
export const updatePlan = (id, p) => write('PUT', `/api/trainer/billing/plans/${seg(id)}`, p)   // → { settings }
export const deletePlan = id => write('DELETE', `/api/trainer/billing/plans/${seg(id)}`)   // → { settings }

// One student; each answers { student }. A move that no longer applies rejects with 409 and `data.invoice`.
export const setSubscription = (sid, body) => write('PUT', `${student(sid)}/subscription`, body)   // { planId, firstDue }, planId null ends it
export const setBlock = (sid, on) => write('PUT', `${student(sid)}/block`, { on })
export const createInvoice = (sid, body) => write('POST', `${student(sid)}/invoices`, body)   // { amount, due, description?, planId? }
export const editInvoice = (sid, inv, body) => write('PUT', `${student(sid)}/invoices/${seg(inv)}`, body)
// action: confirm | deny | pay | undo | cancel; only 'pay' takes a method (pix | cash | other)
export const invoiceAction = (sid, inv, action, method) => write('POST', `${student(sid)}/invoices/${seg(inv)}/${action}`, { method })

// The student's own, and the public payment link.
export const myInvoices = () => api('/api/student/invoices')   // → { invoices, today, advanceDays, paused }
export const payInfo = code => api(`/api/pay/${seg(code)}`)   // → { trainerName, description, amount, due, status, overdue, paid, txid, pix }
export const reportPaid = code => api(`/api/pay/${seg(code)}/reported`, { method: 'POST' })
