import { useMemo, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exOr, isCustomEx } from '../lib/exercises.js'
import { exerciseHistory, HISTORY_SESSIONS } from '../lib/exercise-history.js'
import { loggedName } from '../lib/exercise-progress.js'
import { modeOf, setLabel } from '../lib/history.js'
import { muscleTargets, MUSCLES, MUSCLE_NAME } from '../lib/muscles.js'
import { isBellEx, canHaveStack, dbLoadFor, withDbLoad } from '../lib/dumbbells.js'
import { isFav, toggleFav } from '../lib/favourites.js'
import { speedUnitOf } from '../lib/speed.js'
import { fmtDateRange, fmtNum, fmtVol } from '../lib/format.js'
import { t, tn, useLang, getLang, instrFor, instrTranslated, descFor, exerciseNameFor, exerciseNameClass } from '../lib/i18n.js'
import { useViewS } from '../lib/student-view.js'
import { addToRoutineSheet, customExSheet, deleteCustomEx, logPastWorkoutSheet, BarWeightEditor, StackEditor, DbLoadPicker } from '../sheets.jsx'
import BodyMap from './BodyMap.jsx'
import ExerciseAliasesEditor from './ExerciseAliases.jsx'
import ExerciseStats from './ExerciseStats.jsx'
import Icon from './Icon.jsx'
import Media from './Media.jsx'
import { Button, Segmented } from './ui.jsx'

// The packs hold the cardio name in lowercase (lib/muscles.js), so the first letter is raised here.
const muscleNames = slugs => slugs.map(m => {
  const name = t(MUSCLE_NAME[m] || m)
  return name.charAt(0).toLocaleUpperCase() + name.slice(1)
}).join(', ')

function Instructions({ ex, targets, overConfig, view, close }) {
  useLang() // the description and steps arrive in their own chunk the first time a sheet asks
  const st = useViewS(view)
  const update = useStore(s => s.update)
  const { primary, secondary } = targets
  const steps = instrFor(ex)
  const levels = Object.fromEntries([...primary.map(m => [m, 4]), ...secondary.map(m => [m, 2])])
  return <>
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', margin: '10px 0' }}>
      {ex.bp && <span className="tag acc">{t(ex.bp)}</span>}
      {ex.eq && <span className="tag"><Icon name="kettlebell" />{t(ex.eq)}</span>}
    </div>
    {ex.missing && <div className="empty small">{t('No instructions for this exercise.')}</div>}
    {descFor(ex) && <div className="exnote">{descFor(ex)}</div>}
    {steps.length > 0 && <><h4 className="sec">{t('How to')}{getLang() !== 'en' && !instrTranslated(ex) && <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}> · {t('instructions in English')}</span>}</h4><ol className="steps-list">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol></>}
    {/* The catalogue is community-edited (catalogue/README.md): a wrong muscle, a clumsy step or a
        missing translation is one tap from an issue that already names the exercise. */}
    {!view && !isCustomEx(ex) && !ex.missing && <a className="small dim exfix-link" target="_blank" rel="noopener"
      href={'https://github.com/DuarteSantos8/openGym/issues/new?template=exercise.yml&exercise=' + encodeURIComponent(ex.id + ', ' + ex.n)}>
      <Icon name="pencil" /> {t('Suggest a fix for this exercise')}</a>}
    {MUSCLES.some(m => levels[m]) && <>
      <h4 className="sec">{t('Target muscles')}</h4>
      <BodyMap body={st.body} levels={levels} />
      <div className="small" style={{ marginTop: 8 }}>
        <div><span className="dim">{t('Primary')}:</span> {muscleNames(primary)}</div>
        {secondary.length > 0 && <div><span className="dim">{t('Secondary')}:</span> {muscleNames(secondary)}</div>}
      </div>
    </>}
    {!view && <><ExerciseAliasesEditor key={ex.id} ex={ex} />
    {modeOf({ id: ex.id }) === 'reps' && <>
      <h4 className="sec">{t('Plate loading')}</h4>
      <BarWeightEditor ex={ex} extra={t('You still log the total weight. This only feeds the plate line under each set.')} />
      {canHaveStack(ex) && <><h4 className="sec">{t('Weight stack')}</h4><StackEditor ex={ex} /></>}
    </>}
    {/* The exercise's own default meaning of its weight (S.dbLoad), stamped like the loading
        above. A routine can still pick its own on the exercise's settings. */}
    {isBellEx(ex) && <>
      <h4 className="sec">{t('Weight means')}</h4>
      <DbLoadPicker ex={ex} value={dbLoadFor(st, ex.id)}
        onChange={v => update(s => { s.dbLoad = withDbLoad(s.dbLoad, ex.id, v) })} />
    </>}
    {/* The settings underneath have their own button for this, which closes them first: deleting from
        here would leave them open on a slot that is gone. */}
    {isCustomEx(ex) && !overConfig && <div className="row" style={{ gap: 8, marginTop: 8 }}>
      <Button icon="pencil" style={{ flex: 1 }} onClick={() => { close(); customExSheet(ex) }}>{t('Edit')}</Button>
      <Button variant="danger" icon="trash" style={{ flex: 1 }} onClick={() => deleteCustomEx(ex, close)}>{t('Delete')}</Button>
    </div>}</>}
  </>
}

function History({ exId, missing, overConfig, view }) {
  const st = useViewS(view)
  const lang = useLang()
  const [shown, setShown] = useState(HISTORY_SESSIONS)
  // Keyed on the fields it reads: the sheet re-renders on every set ticked in a workout.
  const h = useMemo(() => exerciseHistory(st, exId, { limit: shown }),
    [st.workouts, st.dbLoad, st.oneRmFormula, st.volumeWarmups, lang, exId, shown])
  const logPast = !view && !st.active && !missing && !overConfig &&
    <Button icon="plus" style={{ marginTop: 8 }} onClick={() => logPastWorkoutSheet({ exId })}>{t('Log a past workout')}</Button>
  if (!h.total) return <><div className="empty"><div className="ico"><Icon name="history" /></div>{t('History is empty')}</div>{logPast}</>
  const unit = { weight: st.unit, reps: t('reps'), sec: 's', min: t('min') }[h.metric]
  const tail = s => [
    s.volume > 0 && t('Volume') + ' ' + fmtVol(s.volume, st.unit),
    s.e1rm != null && t('Est. 1RM') + ' ' + fmtNum(s.e1rm) + ' ' + st.unit,
  ].filter(Boolean).join(' · ')
  return <>
    <div className="muted small" style={{ margin: '10px 0' }}>{tn('{0} session', '{0} sessions', h.total)}</div>
    <div className="list">
      {h.sessions.map(s => <div key={s.id} className="item" style={{ alignItems: 'flex-start' }}>
        <div className="grow">
          <div className="tt">{fmtDateRange(s.d, s.d, true)} {s.pr && <span className="pr"><Icon name="trophy" />PR</span>}</div>
          {/* An old import can hold only the top weight, with no sets to list. */}
          <div className="ss">{s.sets.length ? s.sets.map(x => setLabel(exId, x, s.target, speedUnitOf(st))).join('  ·  ') : fmtNum(s.load) + ' ' + st.unit}</div>
          {tail(s) && <div className="small dim" style={{ marginTop: 3 }}>{tail(s)}</div>}
        </div>
        {s.sets.length > 0 && s.value > 0 && <b className="accent nocap" style={{ whiteSpace: 'nowrap' }}>{fmtNum(s.value)} {unit}</b>}
      </div>)}
    </div>
    {h.total > shown && <Button style={{ marginTop: 8 }} onClick={() => setShown(shown + HISTORY_SESSIONS)}>{t('Show more')}</Button>}
    {logPast}
  </>
}

/** One exercise: its name, muscles and animation over the tabs 'stats', 'howto' and 'history'.
 *  `overConfig`: the exercise's settings wait underneath with unsaved changes (sheets.jsx ExConfig).
 *  `view` (lib/student-view.js): a student's exercise, shown read only. */
export default function ExerciseSheet({ ex: given, tab: first, overConfig, view, close }) {
  useLang()
  const st = useViewS(view)
  const ex = exOr(given.id)   // on every render: an own exercise can be deleted from a sheet above
  const update = useStore(s => s.update)
  const [tab, setTab] = useState(first)
  // A tab is built on its first visit and then only hidden, so a picked chart, the sessions
  // shown and a half-typed name survive a look at another tab.
  const [seen, setSeen] = useState([first])
  const open = v => { setTab(v); if (!seen.includes(v)) setSeen([...seen, v]) }
  const logged = loggedName(st, ex.id)
  const targets = muscleTargets(ex)
  const fav = isFav(st, ex.id)
  const flipFav = () => {
    let on = false
    update(s => { on = toggleFav(s, ex.id) })
    useUI.getState().toast(on ? t('Added to favourites') : t('Removed from favourites'))
  }
  const panels = {
    stats: () => <ExerciseStats key={ex.id} exId={ex.id} view={view} />,
    howto: () => <Instructions ex={ex} targets={targets} overConfig={overConfig} view={view} close={close} />,
    history: () => <History key={ex.id} exId={ex.id} missing={ex.missing} overConfig={overConfig} view={view} />,
  }
  return <>
    <div className="row between ex-head">
      <h3 className={'exdetail-name ' + exerciseNameClass(ex)}>{logged === ex.id ? exerciseNameFor(ex) : logged}</h3>
      {!view && <button className={'iconbtn fav-btn' + (fav ? ' on' : '')} aria-pressed={fav}
        aria-label={fav ? t('Remove from favourites') : t('Add to favourites')} onClick={flipFav}>
        <Icon name={fav ? 'starFill' : 'star'} />
      </button>}
    </div>
    {targets.primary.length > 0 && <div className="small ex-muscles">
      {muscleNames(targets.primary)}{targets.secondary.length > 0 && <span className="muted"> · {muscleNames(targets.secondary)}</span>}
    </div>}
    <Media ex={ex} view={view} />
    <Segmented className="ex-tabs" value={tab} onChange={open} options={[
      { value: 'stats', label: t('Statistics') }, { value: 'howto', label: t('Instructions') }, { value: 'history', label: t('History') },
    ]} />
    {seen.map(v => <div key={v} className="ex-panel" hidden={v !== tab}>{panels[v]()}</div>)}
    {!view && !ex.missing && <div className="fs-apply ex-plan"><Button variant="primary" icon="plus" onClick={() => addToRoutineSheet(ex, { overConfig })}>{t('Add to my plan')}</Button></div>}
  </>
}
