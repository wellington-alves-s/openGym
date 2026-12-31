import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { BODYPARTS, allExercises, equipmentOf, searchExercises, isCustomEx, isCardio } from '../lib/exercises.js'
import { activeProfile, exAvailable } from '../lib/equipment.js'
import { bestWeightFor } from '../lib/history.js'
import { currentDbLoad } from '../lib/dumbbells.js'
import { fmtNum, exCount } from '../lib/format.js'
import { MUSCLES, MUSCLE_NAME, CARDIO, musclesOf, inMuscleOrder } from '../lib/muscles.js'
import { t, exerciseNameFor, exerciseNameClass } from '../lib/i18n.js'
import BodyMapLabeled from './BodyMapLabeled.jsx'
import FilterSheet from './FilterSheet.jsx'
import { afterScrollRestore } from './Modals.jsx'
import { useUI } from '../store/useUI.js'
import { Thumb } from './Media.jsx'
import Icon from './Icon.jsx'
import ExerciseViewToggle from './ExerciseViewToggle.jsx'
import { Button, Segmented } from './ui.jsx'
import { tappable, useSheetKeyboard } from '../lib/use-sheet-keyboard.js'
import { useAutoMore } from '../lib/use-auto-more.js'
import { favIds, isFav, sortFavouritesFirst } from '../lib/favourites.js'

const FAV = '☆'
const nameOf = m => m === CARDIO ? t('Cardio') : t(MUSCLE_NAME[m])
// How much `e` trains a picked muscle: 1 as its main target, less as a helper, nothing otherwise.
const weightOn = (e, m) => m === CARDIO ? (isCardio(e) ? 1 : 0) : musclesOf(e)[m]

// One explorer for the Library and every catalogue picker. Supplying `onPick` turns
// a result into a selection, in a sheet; without it the explorer behaves like the normal Library.
// `only`: which exercises there are, as a stable function.
export default function MuscleExplorer({ onPick, onDetail, onPlan, pickIcon = 'plus', initial = null, catalogueOnly = false, only }) {
  const S = useStore(s => s.S)
  // The muscles picked on the map, any number of them; tapping one again takes it off.
  const [picked, setPicked] = useState(initial ? [initial] : [])
  const [q, setQ] = useState('')
  const [bp, setBp] = useState('')
  const [eq, setEq] = useState([])   // equipment types
  const [shown, setShown] = useState(40)
  const [sortBy, setSortBy] = useState('relevance')   // 'name' = A to Z by the name on screen
  const [showAll, setShowAll] = useState(false)   // ignore the active equipment profile for this session
  const moreRef = useAutoMore(() => setShown(s => s + 40))
  const searchRef = useRef(null)
  const onSearchFocus = useSheetKeyboard(searchRef, !!onPick)
  const resultsRef = useRef(null)
  // The map is tall, so the exercises of a tapped muscle start below the fold: bring them up.
  // Only after a tap: opened on a muscle, the map is what shows first. A closing sheet puts the page
  // back where it was, so the scroll waits for that.
  const tapped = useRef(false)
  useEffect(() => {
    if (!tapped.current) return
    tapped.current = false
    return afterScrollRestore(() => resultsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }))
  }, [picked])
  // With no muscle picked the text alone searches the whole catalogue, and the results take the map's place.
  const searching = !picked.length && !!q.trim()
  const results = picked.length > 0 || searching
  // The filters are only on screen with the results, so they go when those do.
  useEffect(() => { if (!results) { setBp(''); setEq([]) } }, [results])
  // Same rule as the Library and the picker: the active equipment profile narrows the catalogue
  // unless the user asks for everything.
  const profile = activeProfile(S)
  const catalog = useMemo(() => {
    const all = allExercises(S).filter(e => !(catalogueOnly && isCustomEx(e)) && (!only || only(e)))
    return (profile && !showAll) ? all.filter(e => exAvailable(S, e)) : all
  }, [catalogueOnly, only, S.customEx, S.equipFilterOn, S.activeEquipId, S.equipProfiles, showAll])
  const pick = muscle => {
    tapped.current = true
    setPicked(cur => cur.includes(muscle) ? cur.filter(m => m !== muscle) : [...cur, muscle])
    setEq([]); setShown(40)
  }
  // Several muscles: an exercise counts when it trains any of them.
  const targeted = picked.length ? catalog.filter(e => picked.some(m => weightOn(e, m))) : searching ? catalog : []
  // The picker's Favourites chip (#669), here for the chosen muscle: '☆' in place of a body part.
  const favOn = bp === FAV
  const favHere = targeted.filter(e => isFav(S, e.id)).length
  const base = searchExercises(targeted.filter(e => favOn ? isFav(S, e.id) : (!bp || e.bp === bp)), q)
  const eqOpts = equipmentOf(base)
  const eqOn = eq.filter(x => eqOpts.includes(x))
  // Favourites float to the top of whatever the filters left (issue #6), the rest keeps its order.
  const narrowedList = eqOn.length ? base.filter(e => eqOn.includes(e.eq)) : base
  const exercises = sortBy === 'name'
    ? [...narrowedList].sort((a, b) => exerciseNameFor(a).localeCompare(exerciseNameFor(b)))
    : sortFavouritesFirst(narrowedList, S)
  const choose = ex => onPick ? onPick(ex) : onDetail(ex)
  // The live count and the × of the Library's search (#338): the count while a search or a
  // filter narrows the muscle's list, the × while there is text.
  const narrowed = results && !!(q.trim() || bp || eqOn.length)
  const searchRow = <div className="search-row" style={onPick ? undefined : { marginBottom: 10 }}><div className={'search' + (narrowed ? ' has-count' : '') + (q ? ' has-clear' : '')}><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
    <input ref={searchRef} className="input" placeholder={t('Search exercises')} aria-label={t('Search exercises')} value={q} onFocus={onSearchFocus} onChange={e => { setQ(e.target.value); setShown(40) }} />
    {narrowed && <span className="search-count" role="status" aria-label={exCount(exercises.length)}>{fmtNum(exercises.length)}</span>}
    {q && <button className="clear" onClick={() => { setQ(''); setShown(40) }} aria-label={t('Clear')}><Icon name="xmark" /></button>}
  </div>{results && <ExerciseViewToggle />}</div>
  const sheet = (title, options, values, onApply) =>
    useUI.getState().openSheet(close => <FilterSheet title={title} options={options} values={values} onApply={onApply} close={close} />)

  return <>
    {/* In a sheet the field stays on top and stands on the keyboard (.picker-search, index.css). */}
    {onPick ? <div className="picker-search">{searchRow}</div> : searchRow}
    {profile && <div className="small dim row" style={{ margin: (onPick ? '0' : '-4px') + ' 2px 10px', gap: 6, alignItems: 'center' }}>
      <Icon name="kettlebell" style={{ fontSize: 13 }} />
      {showAll ? t('Showing all equipment') : t('Showing what you have in "{0}"', profile.name)}
      <button className="chip nocap" style={{ marginInlineStart: 'auto', padding: '3px 10px', fontSize: 12 }} onClick={() => { setShowAll(v => !v); setEq([]); setShown(40) }}>
        {showAll ? t('Filter by "{0}"', profile.name) : t('Show all equipment')}
      </button>
    </div>}
    {!searching && <div className="card bm-card">
      <BodyMapLabeled body={S.body} selected={picked} onMuscle={pick} initial={initial} stretch={!onPick} />
    </div>}

    {!results && onPick && <div className="empty"><div className="ico"><Icon name="figureStrength" /></div>{t('Choose a muscle to see exercises that train it.')}</div>}

    {results && <>
      {picked.length > 0 && <div className="row between bm-results" ref={resultsRef} style={{ margin: '2px 0 10px' }}>
        <h4 className="sec" style={{ margin: 0 }}>{t('Exercises for {0}', picked.map(nameOf).join(', '))}</h4>
        <Button size="sm" variant="ghost" onClick={() => { setPicked([]); setEq([]); setShown(40); setQ('') }}>{t('Clear selection')}</Button>
      </div>}
      <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <Button size="sm" variant="tinted" icon="figureStrength" onClick={() => sheet(t('Muscle groups'), [...MUSCLES, CARDIO].map(m => ({ value: m, label: nameOf(m) })), picked, v => { tapped.current = true; setPicked(inMuscleOrder(v)); setEq([]); setShown(40) })}>
          {t('Muscle groups')}{picked.length > 0 && ` (${picked.length})`}</Button>
        {(eqOpts.length > 1 || eqOn.length > 0) && <Button size="sm" variant="tinted" icon="kettlebell" onClick={() => sheet(t('Equipment'), eqOpts.map(x => ({ value: x, label: t(x) })), eqOn, v => { setEq(v); setShown(40) })}>
          {t('Equipment')}{eqOn.length > 0 && ` (${eqOn.length})`}</Button>}
      </div>
      <div style={{ marginBottom: 10 }}><Segmented value={sortBy} onChange={v => { setSortBy(v); setShown(40) }}
        options={[{ value: 'relevance', label: t('Relevance') }, { value: 'name', label: t('Alphabetical') }]} /></div>
      {/* Changing body part keeps the equipment filter (issue #71, same rule as Library): the
          eqOn fallback above drops it only for this view if the new body part has nothing under
          it, without forgetting the choice. "All" clears it, since it spans every body part. */}
      <div className="chips" style={{ marginBottom: 12 }}>
        {favIds(S).length > 0 && <button className={'chip' + (favOn ? ' on' : '')} onClick={() => { setBp(FAV); setEq([]); setShown(40) }}><Icon name="starFill" className="fav-star" />{t('Favourites')} ({favHere})</button>}
        <button className={'chip nocap' + (!bp ? ' on' : '')} onClick={() => { setBp(''); setEq([]); setShown(40) }}>{t('All')}</button>
        {BODYPARTS.map(b => <button key={b} className={'chip' + (bp === b ? ' on' : '')} onClick={() => { setBp(b); setShown(40) }}>{t(b)}</button>)}
      </div>
      <div className={'list' + (S.exerciseView === 'cards' ? ' ex-grid' : '')}>
        {exercises.slice(0, shown).map(e => {
          const best = bestWeightFor(S, e.id, currentDbLoad(S, e.id))
          const primary = picked.some(m => weightOn(e, m) === 1)
          return <div key={e.id} className="item" {...tappable(() => choose(e))}>
            <Thumb ex={e} />
            <div className="grow"><div className={`tt ${exerciseNameClass(e)}`}>{isFav(S, e.id) && <Icon name="starFill" className="fav-star" />}{exerciseNameFor(e)}</div><div className="ss">{picked.length > 0 && <>{t(primary ? 'Primary target' : 'Also trains')} · </>}<span className="capitalize">{t(MUSCLE_NAME[e.tg] || e.tg || e.bp)} · {t(e.eq)}</span></div></div>
            {onPick ? <Icon name={pickIcon} className="chev" /> : <>
              {best > 0 && <span className="tag acc">{fmtNum(best)}</span>}
              <Button size="sm" variant="tinted" icon="plus" onClick={ev => { ev.stopPropagation(); onPlan(e) }}>{t('Plan')}</Button>
            </>}
          </div>
        })}
        {exercises.length === 0 && <div className="empty"><div className="ico"><Icon name="magnifier" /></div>{t('No match')}</div>}
      </div>
      {exercises.length > shown && <><div style={{ height: 10 }} /><Button ref={moreRef} onClick={() => setShown(s => s + 40)}>{t('Show more')}</Button></>}
    </>}
  </>
}
