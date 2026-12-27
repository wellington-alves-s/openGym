// The requests behind the files a trainer and a student exchange (api/file-routes.js).
import { api, apiUpload, apiBlob } from './api.js'
import { mimeOf } from './files.js'

const path = (sid, id) => `/api/media/files/${encodeURIComponent(sid)}${id ? '/' + encodeURIComponent(id) : ''}`

export const listFiles = sid => api(path(sid))

export async function sendFile(sid, { id, name, category }, { blob, mime }, { onProgress } = {}) {
  await api(path(sid), { method: 'POST', body: JSON.stringify({ id, name, category }) })
  return apiUpload(path(sid, id), blob, mime, { onProgress })
}

export const fetchFile = async (sid, file) =>
  new Blob([await apiBlob(path(sid, file.id), { expectSize: file.size })], { type: mimeOf(file.type) })

export const removeFile = (sid, id) => api(path(sid, id), { method: 'DELETE' })
