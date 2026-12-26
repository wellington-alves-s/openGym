// The trainer's students: who was invited, who is linked, who left. A new invite link is shown by a
// sheet (components/NewStudentSheet.jsx) and is not kept here.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useUI } from '../../store/useUI.js'
import { t, tn } from '../../lib/i18n.js'
import { fmtDate, isoOf, todayISO } from '../../lib/format.js'
import { isOverdue } from '../../lib/billing.js'
import { LEVELS } from '../../lib/engagement.js'
import { openedStudentFrom } from '../../lib/nav.js'
import { roster } from '../../lib/roster.js'
import { getEngagement, listStudents, newInvite, removeStudent, unlinkStudent } from '../../lib/trainer-api.js'
import { confirmSheet } from '../../sheets.jsx'
import { Button } from '../../components/ui.jsx'
import LevelChip, { Tag, levelLabel } from '../../components/LevelChip.jsx'
import NewStudentSheet, { InviteLinkSheet } from '../../components/NewStudentSheet.jsx'
import { joinLinkUrl } from '../../lib/student-link.js'
import { tappable } from '../../lib/use-sheet-keyboard.js'
import { useBilling } from './use-billing.js'

export const STATUS = {
  invited: () => t('Invite pending'),
  active: () => t('Active'),
  unlinked: () => t('Unlinked'),
}
/** Unlinked, or the account was deleted: only the trainer's own records of them are left. */
export const hasLeft = s => s.status === 'unlinked' || !!s.gone
const when = s => fmtDate(isoOf(new Date(s.linkedAt || s.created)), false, true)
export const say = e => useUI.getState().toast(e?.data?.code === 'has-invoices' ? t('This student has invoices. Cancel them or make the student inactive.')
  : e?.data?.error || e?.message || t('Could not save. Try again.'))
export const askUnlink = (s, onConfirm) => confirmSheet({
  title: t('Unlink {0}?', s.name), message: t('You will no longer see their workouts. They keep their own account and data.'),
  confirmText: t('Unlink'), danger: true, onConfirm,
})

export const lastWorkoutText = sinceLast => (sinceLast === null ? t('Never trained') : sinceLast === 0 ? t('Trained today')
  : tn('{0} day since the last workout', '{0} days since the last workout', sinceLast))
/** What a student's entry of useBilling() calls for. Nothing without one, or with a file that cannot be read. */
export const BillingTags = ({ entry, today }) => <>
  {entry?.invoices?.some(x => isOverdue(x, today)) && <Tag color="var(--red)">{t('Overdue')}</Tag>}
  {entry?.invoices?.some(x => x.status === 'review') && <Tag color="var(--orange)">{t('To confirm')}</Tag>}
</>
export const newStudentSheet = onCreated => useUI.getState().openSheet(() => <NewStudentSheet onCreated={onCreated} />)

/** The students and their levels, for this screen and the trainer's Home.
    `list`: null while loading, 'failed' when it could not be read, else every record.
    `linked`: the active records with their level (lib/roster.js), all without one unless `levelsKnown`. */
export function useStudents() {
  const [{ list, engagement }, setLoaded] = useState({ list: null, engagement: null })
  const latest = useRef(0)
  const load = useCallback(async () => {
    const mine = ++latest.current
    const [students, levels] = await Promise.allSettled([listStudents(), getEngagement()])
    if (mine !== latest.current) return
    // A reload that failed leaves what is shown.
    setLoaded(prev => ({
      list: students.value || (Array.isArray(prev.list) ? prev.list : 'failed'),
      engagement: levels.value?.students || prev.engagement,
    }))
  }, [])
  useEffect(() => { load() }, [load])
  const today = todayISO()
  const linked = useMemo(() => (Array.isArray(list) ? roster(list, engagement, today) : []), [list, engagement, today])
  return { list, linked, levelsKnown: !!engagement, load }
}

export const LoadFailed = ({ load, levels }) => <div className="card" role="alert">
  <div className="small muted" style={{ marginBottom: 10 }}>{levels ? t('Could not load your students’ levels.')
    : t('Could not load your students. Check your connection and try again.')}</div>
  <Button size="sm" icon="reset" onClick={load}>{t('Try again')}</Button>
</div>

export default function Students() {
  const nav = useNavigate()
  const { list, linked, levelsKnown, load } = useStudents()
  const { data: billing } = useBilling()
  const bills = new Map(billing?.students?.map(s => [s.id, s]))
  // The filters are in the address, so Home opens the list on a level and back returns to it.
  const [params, setParams] = useSearchParams()
  const level = levelsKnown && LEVELS.includes(params.get('level')) ? params.get('level') : null
  const show = params.get('show')
  const toggle = (key, value) => setParams(prev => {
    const next = new URLSearchParams(prev)
    if (prev.get(key) === value) next.delete(key); else next.set(key, value)
    return next
  }, { replace: true })
  const chip = (key, value, on, label) => <button key={value} className={'chip nocap' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggle(key, value)}>{label}</button>
  const search = params.toString()
  const open = s => { openedStudentFrom(s.id, '/students' + (search && '?' + search)); nav('/students/' + s.id) }
  const byId = new Map(linked.map(s => [s.id, s]))
  const shown = Array.isArray(list) ? list.map(s => byId.get(s.id) || s).filter(s =>
    (show === 'inactive' ? s.inactive : !s.inactive && (show !== 'active' || s.status === 'active')) && (!level || s.level === level)) : []

  // Each action ends with a fresh list, whatever the answer was: the server knows best.
  const run = async fn => {
    try { await fn() } catch (e) { say(e) }
    load()
  }
  // One call per student at a time: a second tap would stack a second sheet and supersede the code.
  const [making, setMaking] = useState(null)
  const inFlight = useRef(null)
  const newLink = async s => {
    if (inFlight.current === s.id) return
    inFlight.current = s.id; setMaking(s.id)
    try {
      await run(async () => {
        const link = joinLinkUrl(await newInvite(s.id))
        useUI.getState().openSheet(() => <InviteLinkSheet link={link} />)
      })
    } finally { inFlight.current = null; setMaking(null) }
  }
  const remove = s => confirmSheet({
    title: t('Remove invite?'), message: t('{0} will not be able to use the link any more.', s.name),
    confirmText: t('Remove invite'), danger: true, onConfirm: () => run(() => removeStudent(s.id)),
  })
  const unlink = s => askUnlink(s, () => run(() => unlinkStudent(s.id)))

  return <div className="narrow">
    <div className="row between" style={{ margin: '8px 0 16px' }}>
      <h2 style={{ margin: 0 }}>{t('Students')}</h2>
      <Button variant="primary" size="sm" icon="plus" onClick={() => newStudentSheet(load)}>{t('New student')}</Button>
    </div>
    {list === null ? null
      : list === 'failed' ? <LoadFailed load={load} />
      : !list.length ? <div className="card muted">{t('No students yet. Add your first student to send them an invite link.')}</div>
      : <>
      <div className="chips" style={{ marginBottom: 8 }}>
        {chip('show', 'active', show === 'active', t('Active'))}
        {chip('show', 'inactive', show === 'inactive', t('Inactive'))}
      </div>
      {levelsKnown ? <div className="chips" style={{ marginBottom: 12 }}>{LEVELS.map(l => chip('level', l, level === l, levelLabel(l)))}</div>
        : !!linked.length && <LoadFailed load={load} levels />}
      {!shown.length ? <div className="card muted">{t('No match')}</div> : <ul className="card" style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label={t('Students')}>
        {shown.map((s, i) => <li key={s.id} style={{ padding: '12px 14px', borderTop: i ? '1px solid var(--separator, rgba(128,128,128,.2))' : 'none' }}>
          {/* The name opens the student's page, only the invoices and the notes for one who left. The buttons
              below keep their own taps. */}
          <div {...tappable(() => open(s))}>
            <div className="row between">
              <strong style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{s.name}</strong>
              <div className="row" style={{ gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {s.level ? <LevelChip level={s.level} /> : <span className="small dim">{s.inactive && s.status === 'active' ? '' : STATUS[s.status]?.()}</span>}
                <BillingTags entry={bills.get(s.id)} today={billing?.today} />
              </div>
            </div>
            <div className="small dim">{s.level ? lastWorkoutText(s.sinceLast) : when(s)}</div>
          </div>
          {(s.status === 'invited' || s.status === 'active') && <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
            {s.status === 'invited' && <>
              <Button size="sm" aria-label={t('New link for {0}', s.name)} aria-disabled={making === s.id} onClick={() => newLink(s)}>{t('New link')}</Button>
              <Button size="sm" aria-label={t('Remove invite for {0}', s.name)} onClick={() => remove(s)}>{t('Remove invite')}</Button>
            </>}
            {s.status === 'active' && <Button size="sm" aria-label={t('Unlink {0}', s.name)} onClick={() => unlink(s)}>{t('Unlink')}</Button>}
          </div>}
        </li>)}
      </ul>}
      </>}
  </div>
}
