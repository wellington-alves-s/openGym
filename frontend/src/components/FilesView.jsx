// The files a trainer and a student exchange, for either side (`role` is who is looking). Read
// from the server each time and held only here: nothing goes into the store or onto the device.
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { confirmSheet } from '../sheets.jsx'
import { listFiles, fetchFile, removeFile } from '../lib/files-api.js'
import { groupFiles, categoryLabel, fileNameOf, sizeText, fileError } from '../lib/files.js'
import { fmtDate, isoOf } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'
import FileAddSheet from './FileAddSheet.jsx'
import FileViewSheet, { saveFile } from './FileViewSheet.jsx'

const bare = { listStyle: 'none', margin: 0, padding: 0 }
const line = i => ({ padding: '12px 14px', borderTop: i ? '1px solid var(--separator, rgba(128,128,128,.2))' : 'none' })
const toast = message => useUI.getState().toast(message)

export default function FilesView({ sid, role, canAdd }) {
  const [files, setFiles] = useState(null)   // null while loading, 'failed', else the list
  const latest = useRef(0)
  const opening = useRef(false)
  const shown = useRef(null)   // the student on screen: nothing late of another's may show
  // Before the load effect: read() asks it whose list this is.
  useEffect(() => { shown.current = sid; return () => { shown.current = null } }, [sid])
  // `quiet`: nobody asked for this read, so its failure leaves a list already shown where it is.
  const read = useCallback(quiet => {
    if (shown.current !== sid) return   // a send or delete for the student before has ended
    const mine = ++latest.current   // an answer for the student before is dropped
    const show = v => {
      if (mine === latest.current) setFiles(old => quiet && v === 'failed' && Array.isArray(old) ? old : v)
    }
    listFiles(sid).then(r => show(Array.isArray(r?.files) ? r.files : 'failed'), () => show('failed'))
  }, [sid])
  const load = useCallback(() => { setFiles(null); read() }, [read])
  useEffect(() => { load() }, [load])
  // A "New file" notification tapped with this screen open changes no route: coming back reads again.
  useEffect(() => {
    const again = () => { if (document.visibilityState !== 'hidden') read(true) }
    window.addEventListener('focus', again)
    document.addEventListener('visibilitychange', again)
    return () => { window.removeEventListener('focus', again); document.removeEventListener('visibilitychange', again) }
  }, [read])

  const open = async f => {
    if (opening.current) return
    opening.current = true
    try {
      const blob = await fetchFile(sid, f)
      if (shown.current !== sid) return
      if (f.type === 'pdf') await saveFile(blob, fileNameOf(f))
      else useUI.getState().openSheet(close => <FileViewSheet name={fileNameOf(f)} blob={blob} close={close} />)
    } catch {
      toast(t('Could not load'))   // fetched or saved, to the person it is one download
    } finally { opening.current = false }
  }
  const remove = f => confirmSheet({
    title: t('Delete this file?'), message: t('It is deleted for good, for both sides.'), confirmText: t('Delete'), danger: true,
    onConfirm: async () => {
      try { await removeFile(sid, f.id) } catch (e) { toast(fileError(e)) }
      read()
    },
  })
  const add = () => useUI.getState().openSheet(close => <FileAddSheet sid={sid} role={role} onSent={() => read()} close={close} />)
  const sender = f => f.by === role ? t('Sent by you') : role === 'student' ? t('From your trainer') : t('From your student')

  if (files === null) return <div className="dim small" role="status">{t('Loading…')}</div>
  if (files === 'failed') return <div className="card" role="alert">
    <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load')}</div>
    <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
  </div>
  return <>
    {canAdd && <div style={{ marginBottom: 12 }}><Button variant="primary" icon="plus" onClick={add}>{t('Add file')}</Button></div>}
    {!files.length && <div className="card muted">{t('No files yet')}</div>}
    {groupFiles(files).map(group => <Fragment key={group.category}>
      <h4 className="sec">{categoryLabel(group.category)}</h4>
      <ul className="card" style={bare} aria-label={categoryLabel(group.category)}>{group.files.map((f, i) => <li key={f.id} className="row" style={line(i)}>
        <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} {...tappable(() => open(f))}>
          <div style={{ overflowWrap: 'anywhere' }}>{fileNameOf(f)}</div>
          <div className="small dim">{[sender(f), fmtDate(isoOf(new Date(f.at)), false, true), sizeText(f.size)].join(' · ')}</div>
        </div>
        {(role === 'student' || f.by === 'trainer') && <button type="button" className="iconbtn" style={{ color: 'var(--red)' }}
          aria-label={t('Delete') + ': ' + fileNameOf(f)} onClick={() => remove(f)}><Icon name="trash" /></button>}
      </li>)}</ul>
    </Fragment>)}
  </>
}
