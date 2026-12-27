// An image from the files screen, and saving a file to this device.
import { useEffect, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { MOBILE, shareFile } from '../lib/mobile.js'
import { t } from '../lib/i18n.js'
import { Button } from './ui.jsx'

let sharing = false
export async function saveFile(blob, name) {
  if (!MOBILE) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href)
    return
  }
  // One at a time: a second shareFile removes the folder the first is writing into.
  if (sharing) return
  sharing = true
  try {
    await shareFile(blob, name)
  } catch (e) {
    if (!/cancel/i.test(e?.message)) throw e   // closing the share sheet rejects too
  } finally { sharing = false }
}

export default function FileViewSheet({ name, blob }) {
  const [url, setUrl] = useState(null)
  const [full, setFull] = useState(false)   // natural size, to read a photographed page
  useEffect(() => {
    const made = URL.createObjectURL(blob)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [blob])
  return <>
    <h3 style={{ marginBottom: 12, overflowWrap: 'anywhere' }}>{name}</h3>
    {/* The app has no pinch zoom. The box scrolls both ways, and dragging in it leaves the sheet alone. */}
    {url && <div data-nodrag="" style={{ overflow: 'auto', touchAction: 'pan-x pan-y', maxHeight: '70vh', marginBottom: 14 }}>
      <button type="button" aria-label={t('Zoom the photo in or out')} aria-pressed={full} onClick={() => setFull(v => !v)}
        style={{ display: 'block', padding: 0, width: full ? 'max-content' : '100%', minWidth: '100%' }}>
        <img src={url} alt={name} style={{ display: 'block', maxWidth: full ? 'none' : '100%', margin: '0 auto', borderRadius: 'var(--r-sm)' }} />
      </button>
    </div>}
    <Button variant="primary" icon="download" onClick={() => saveFile(blob, name).catch(() => useUI.getState().toast(t('Could not load')))}>{t('Download')}</Button>
  </>
}
