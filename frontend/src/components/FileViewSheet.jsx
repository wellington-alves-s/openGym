// An image from the files screen, and saving a file to this device.
import { useEffect, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { MOBILE, shareFile } from '../lib/mobile.js'
import { fileError } from '../lib/files.js'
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
  useEffect(() => {
    const made = URL.createObjectURL(blob)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [blob])
  return <>
    <h3 style={{ marginBottom: 12, overflowWrap: 'anywhere' }}>{name}</h3>
    {url && <img src={url} alt={name} style={{ display: 'block', maxWidth: '100%', margin: '0 auto 14px', borderRadius: 'var(--r-sm)' }} />}
    <Button variant="primary" icon="download" onClick={() => saveFile(blob, name).catch(e => useUI.getState().toast(fileError(e)))}>{t('Download')}</Button>
  </>
}
