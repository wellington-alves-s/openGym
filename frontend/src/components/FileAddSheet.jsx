// Sending a file to the other side: the file, its category and its name.
import { useEffect, useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { sendFile } from '../lib/files-api.js'
import { CATEGORIES, categoryLabel, nameFromPick, preparePick, fileError } from '../lib/files.js'
import { newId } from '../lib/cashbook.js'
import { t } from '../lib/i18n.js'
import { Button } from './ui.jsx'

export default function FileAddSheet({ sid, role, onSent, close }) {
  const [picked, setPicked] = useState(null)   // what preparePick made of the chosen file
  const [category, setCategory] = useState(null)
  const [name, setName] = useState('')
  const [err, setErr] = useState(null)
  const [pct, setPct] = useState(null)   // null unless sending
  const input = useRef(null)
  const latest = useRef(0)
  const inFlight = useRef(false)
  const open = useRef(false)   // the sheet can be closed while its upload goes on
  useEffect(() => { open.current = true; return () => { open.current = false } }, [])
  // The id of the last try: the same file, name and category go again under it.
  const attempt = useRef({})

  const choose = async ev => {
    const file = ev.target.files?.[0]
    ev.target.value = ''   // so the same file can be chosen again
    if (!file) return
    const mine = ++latest.current
    setPicked(null); setErr(null)
    try {
      const ready = await preparePick(file)
      if (mine !== latest.current) return
      setPicked(ready); setName(nameFromPick(file.name))
    } catch (e) { if (mine === latest.current) setErr(fileError(e)) }
  }
  const clean = name.trim()
  const submit = async ev => {
    ev.preventDefault()
    if (inFlight.current || !picked || !category || !clean) return
    const last = attempt.current
    if (last.picked !== picked || last.name !== clean || last.category !== category) attempt.current = { picked, name: clean, category, id: newId() }
    inFlight.current = true; setErr(null); setPct(0)
    try {
      await sendFile(sid, { id: attempt.current.id, name: clean, category }, picked, { onProgress: (done, total) => setPct(Math.round(done / total * 100)) })
      onSent(); close()
    } catch (e) {
      if (open.current) setErr(fileError(e))
      else useUI.getState().toast(fileError(e))
    } finally { inFlight.current = false; setPct(null) }
  }

  return <form onSubmit={submit} noValidate>
    <h3 style={{ marginBottom: 12 }}>{t('Add file')}</h3>
    {/* Wide on purpose: a narrower list can hide HEIC photos and the camera. preparePick refuses the rest. */}
    <input ref={input} type="file" accept="application/pdf,image/*" hidden onChange={choose} />
    <Button type="button" icon="folder" onClick={() => input.current.click()}>{t('Choose file')}</Button>
    <div className="small muted" style={{ margin: '12px 0 6px' }}>{t('Choose a category')}</div>
    <div className="row" role="group" aria-label={t('Choose a category')} style={{ flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
      {CATEGORIES.map(c => <button key={c} type="button" className={'chip nocap' + (category === c ? ' on' : '')}
        aria-pressed={category === c} onClick={() => setCategory(c)}>{categoryLabel(c)}</button>)}
    </div>
    {/* The server refuses slashes, and a date typed as 12/05 would fail every time. */}
    <input className="input" autoComplete="off" placeholder={t('File name')} aria-label={t('File name')} maxLength={120}
      value={name} onChange={e => setName(e.target.value.replace(/[/\\]/g, '-'))} />
    <div className="small muted" style={{ marginTop: 10 }}>{role === 'student' ? t('Your trainer will see this file.') : t('Your student will see this file.')}</div>
    {err && <div className="card small" role="alert" style={{ marginTop: 10, color: 'var(--red)' }}>{err}</div>}
    {pct !== null && <div className="prog-bar" role="progressbar" aria-label={t('Send')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: pct + '%' }} /></div>}
    <div style={{ height: 14 }} />
    <Button variant="primary" type="submit" disabled={!picked || !category || !clean} aria-disabled={pct !== null}>{t('Send')}</Button>
  </form>
}
