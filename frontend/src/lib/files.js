// The files a trainer and a student exchange: the pure side. Requests are in files-api.js.
import { t } from './i18n-core.js'
import { decodeImage, encodeImage } from './media-ingest.js'
import { sniffKind, imageDims } from './media-sniff.js'
import { MB, MAX_PHOTO_MP, DEFAULT_LIMITS, fmtMB } from './media-limits.js'

export const CATEGORIES = ['diet', 'exam', 'planner', 'other']
const LABELS = { diet: () => t('Meal plan'), exam: () => t('Exams'), planner: () => t('Planners'), other: () => t('Other files') }
export const categoryLabel = c => (LABELS[c] || LABELS.other)()

export const groupFiles = files => CATEGORIES
  .map(category => ({ category, files: files.filter(f => f.category === category).sort((a, b) => b.at - a.at) }))
  .filter(g => g.files.length)

const MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
export const mimeOf = type => MIME[type] || 'application/octet-stream'

// The name a file is shared under. 60 code points keep it inside a phone's 255 bytes.
export const fileNameOf = ({ name, type }) => {
  const clean = name.replace(/[\p{Cc}\\/:*?"<>|#%]+/gu, ' ').replace(/^[. ]+/, '')
  return `${[...clean].slice(0, 60).join('').replace(/[. ]+$/, '') || 'file'}.${type}`
}

// What the name field starts as: never something the server refuses (api/files.js goodName).
export const nameFromPick = filename => {
  const clean = filename.replace(/[\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069/\\]/gu, '').replace(/\.[a-z0-9]{1,5}$/i, '')
  return [...clean.trim()].slice(0, 120).join('').trim()
}

export const sizeText = bytes => (bytes < MB ? t('{0} KB', Math.max(1, Math.round(bytes / 1024))) : t('{0} MB', fmtMB(bytes / MB)))

const MAX_BYTES = 10 * MB   // api/files.js LIMITS.fileBytes
const fail = code => { throw Object.assign(new Error(code), { code }) }
const bytesOf = async blob => {
  try { return new Uint8Array(await blob.arrayBuffer()) } catch { return fail('unreadable') }
}

/** A picked file → { blob, mime } to send. A PDF goes as it is; a photo is drawn again as in
 *  media-ingest.js, so what the phone wrote into it (location included) stays behind. */
export async function preparePick(file, deps = { decodeImage, encodeImage }) {
  const head = await bytesOf(file.slice(0, 256 * 1024))
  if (String.fromCharCode(...head.subarray(0, 5)) === '%PDF-') {
    if (file.size > MAX_BYTES) fail('media-too-large')
    return { blob: file, mime: MIME.pdf }
  }
  const sniffed = sniffKind(head)
  if (sniffed?.kind !== 'image') fail('media-type')
  const tooBig = d => d && d.width * d.height > MAX_PHOTO_MP * 1e6
  if (file.size > DEFAULT_LIMITS.rawPhotoMB * MB) fail('photo-too-big')
  if (!sniffed.input) {
    let d = imageDims(head)
    // A JPEG's frame header can sit behind more than that of camera metadata.
    if (!d && sniffed.mime === MIME.jpg && file.size > head.length) d = imageDims(await bytesOf(file))
    if (tooBig(d)) fail('photo-too-big')
  }
  const pic = await deps.decodeImage(file, sniffed.mime)
  try {
    if (tooBig(pic)) fail('photo-too-big')
    for (const [edge, quality] of [[2400, 0.85], [2400, 0.7], [1600, 0.7]]) {
      const { blob, mime } = await deps.encodeImage(pic, edge, quality)
      if (blob.size <= MAX_BYTES) return { blob, mime }
    }
    return fail('media-too-large')
  } finally { pic.close() }
}

const tooMany = () => t('Too many uploads. Try again later.')
const ERRORS = {
  'media-type': () => t('Only PDF, JPG, PNG and WebP files.'),
  'media-too-large': () => t('That file is over 10 MB.'),
  'photo-too-big': () => t('That photo is too large to open.'),
  unreadable: () => t('Could not read that file.'),
  'files-quota': () => t('No space left: 200 MB per student.'),
  'too-many-files': () => t('Up to 300 files per student.'),
  locked: tooMany,
  busy: tooMany,
  'storage-full': () => t('The server is out of space.'),
  'proxy-too-large': () => t('The server refuses a file this large.'),
  'not-linked': () => t('You are not linked to a trainer.'),
}
// apiUpload() and preparePick() put the code on the error, api() in the answer it carries.
export const fileError = e => (ERRORS[e?.code || e?.data?.code] || (() => t('Could not save. Try again.')))()
