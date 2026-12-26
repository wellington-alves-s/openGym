// The Training card on a student's page: the published version, whether the draft has changes since,
// and Edit plan, Publish and Versions. A student who has not joined yet has none of it.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUI } from '../../store/useUI.js'
import { t, tn } from '../../lib/i18n.js'
import { getRx } from '../../lib/trainer-api.js'
import { reloadStudentSession } from '../../lib/student-session.js'
import { Button } from '../../components/ui.jsx'
import PublishSheet from '../../components/PublishSheet.jsx'
import VersionsSheet, { dateOf } from '../../components/VersionsSheet.jsx'
import { whenSaved } from './PrescriptionWorkspace.jsx'

// rxView carries no version bundles: a draft saved after the current version was published differs.
const draftChanged = rx => rx.draft.updated > (rx.versions.find(x => x.v === rx.current)?.at || 0)

export default function StudentDetail({ student, paused }) {
  const sid = student.id
  const joined = student.status === 'active'
  const nav = useNavigate()
  // null while loading, 'failed', else the server's plan.
  const [rx, setRx] = useState(null)
  // The revision last read, for a sheet that stays open across a reload (a 409, then a retry).
  const rev = useRef(0)
  const load = useCallback(async () => {
    if (!joined) return
    try {
      // The workspace may still be saving the last change: read the plan once it is in.
      await whenSaved(sid).catch(() => {})   // edits that cannot go up stay in the workspace
      const next = (await getRx(sid)).rx
      rev.current = next._rev
      setRx(next)
    } catch { setRx(prev => (prev && typeof prev === 'object' ? prev : 'failed')) }
  }, [sid, joined])
  useEffect(() => { load() }, [load])

  if (!joined) return <div className="card muted">{t('This student has not joined yet')}</div>
  if (rx === null) return null
  if (rx === 'failed') return <div className="card" role="alert">
    <div className="small muted" style={{ marginBottom: 10 }}>{t('Could not load the plan. Check your connection and try again.')}</div>
    <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
  </div>

  const current = rx.versions.find(x => x.v === rx.current)
  // Saves what the workspace still holds first; a save made after this page read the plan is newer.
  const latestRev = async () => Math.max(rev.current, (await whenSaved(sid)) ?? -1)
  // A new version changes what was planned, so the week and the level are read again too.
  const published = () => { reloadStudentSession(); return load() }
  const publish = () => useUI.getState().openSheet(close => <PublishSheet sid={sid} close={close} onDone={published} latestRev={latestRev} paused={paused}
    empty={!rx.draft.program.phases.some(ph => ph.bundle.routines.some(r => r.ex.length))}
    noStart={rx.draft.program.phases.length > 1 && !rx.draft.program.start} />)
  const versions = () => useUI.getState().openSheet(close => <VersionsSheet sid={sid} close={close} onDone={load} latestRev={latestRev}
    versions={rx.versions} />)

  return <div className="card">
    <strong>{t('Training')}</strong>
    <div className="small muted" style={{ marginTop: 4 }}>{current ? t('Version {0}, published {1}', current.v, dateOf(current.at)) : t('Not published yet')}</div>
    <div className="small muted">{tn('{0} month', '{0} months', rx.draft.program.phases.length)}</div>
    {draftChanged(rx) && <div className="small" style={{ marginTop: 4 }}>{t('Draft has changes')}</div>}
    <div className="row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
      <Button size="sm" variant="primary" onClick={() => nav('/students/' + sid + '/plan')}>{t('Edit plan')}</Button>
      <Button size="sm" onClick={publish}>{t('Publish')}</Button>
      <Button size="sm" onClick={versions}>{t('Versions')}</Button>
    </div>
  </div>
}
