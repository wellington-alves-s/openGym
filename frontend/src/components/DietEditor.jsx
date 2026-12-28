// The trainer's editor of a diet plan, for a student or for a model. Controlled: every change goes
// out through onChange as a new plan the server accepts, so nothing on screen waits to be refused.
// The sheets keep what they were opened with, so each edit is applied to the plan as it is then.
import { useRef, useState } from 'react'
import { DIET_LIMITS, describeAmount, duplicateMenu, hasGoal, mealTotals, menuTotals } from '../lib/diet.js'
import { dayLine } from '../lib/diet-print.js'
import { uid } from '../lib/format.js'
import { prescribedGoal } from '../lib/goals.js'
import { dateLocale, t } from '../lib/i18n.js'
import { confirmSheet } from '../sheets.jsx'
import { useUI } from '../store/useUI.js'
import DietItemSheet, { DraftInput } from './DietItemSheet.jsx'
import FoodPickerSheet from './FoodPickerSheet.jsx'
import GoalFields from './GoalFields.jsx'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'

const L = DIET_LIMITS
const wrap = { minWidth: 0, overflowWrap: 'anywhere' }
// A field inside a card, which has the field's own background colour.
const inCard = { background: 'var(--surface-2)' }
const noteBox = { minHeight: 0 }   // index.css gives a textarea 92px, too much for one a meal
const overCount = plan => plan.menus.length > L.menus || plan.menus.some(m => m.meals.length > L.meals
  || m.meals.some(x => x.items.length > L.items || x.items.some(i => (i.subs?.length || 0) > L.subs)))
// Measured as api/diet.js does: UTF-8 bytes of the JSON.
const bytes = plan => new TextEncoder().encode(JSON.stringify(plan)).length
const moved = (list, i, by) => { const out = [...list]; const [x] = out.splice(i, 1); out.splice(i + by, 0, x); return out }
const title = text => { const s = text.trim(); return s && s.length <= L.name ? s : undefined }
const nameError = () => t('Write a name of up to 40 characters.')
const itemName = item => (item.food === undefined ? item.text : item.name)

// The top of the two screens around the editor. `back` is the bare path an edge swipe previews.
export function DietHeader({ back, onBack, title }) {
  return <div className="row" style={{ margin: '8px 0 16px', gap: 8 }}>
    <button type="button" className="iconbtn" data-back={back} onClick={onBack} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
    <div style={{ flex: 1, minWidth: 0 }}>
      <h2 style={{ margin: 0, overflowWrap: 'anywhere' }}>{title}</h2>
      <div className="small dim">{t('Meal plan')}</div>
    </div>
  </div>
}

// What they say while the draft is not simply saved. `draft` is a use() of lib/diet-draft.js.
export function DraftState({ draft, changedText, loadFailed }) {
  const say = (text, label, onClick) => <div className="card" role="alert">
    <div className="small muted" style={{ marginBottom: 10 }}>{text}</div>
    <Button size="sm" icon="reset" onClick={onClick}>{label}</Button>
  </div>
  if (draft.status === 'loading') return <div className="dim small" role="status">{t('Loading…')}</div>
  if (draft.status === 'failed') return say(loadFailed, t('Try again'), draft.retry)
  if (draft.status === 'conflict') return say(changedText, t('Reload'), draft.reload)
  if (draft.status === 'unsaved') return say(t('Could not save. Try again.'), t('Try again'), draft.retry)
  return null
}

function Arrows({ name, i, count, onMove, onRemove }) {
  return <>
    <button type="button" className="iconbtn" aria-label={t('Move {0} up', name)} disabled={i === 0} onClick={() => onMove(-1)}><Icon name="chevronUp" /></button>
    <button type="button" className="iconbtn" aria-label={t('Move {0} down', name)} disabled={i === count - 1} onClick={() => onMove(1)}><Icon name="chevronDown" /></button>
    {onRemove && <button type="button" className="iconbtn" aria-label={t('Delete {0}', name)} onClick={onRemove}><Icon name="trash" /></button>}
  </>
}

function Line({ item, sub, onOpen, children }) {
  const name = itemName(item)
  const amount = describeAmount(item)
  return <div className={'row' + (sub ? ' small dim' : '')} style={{ gap: 6, marginTop: sub ? 6 : 12, paddingInlineStart: sub ? 14 : 0 }}>
    <button type="button" aria-label={t('Edit {0}', name)} onClick={onOpen} style={{ ...wrap, flex: 1, textAlign: 'start' }}>
      <span style={{ display: 'block' }}>{sub ? t('or {0}', name) : name}</span>
      {amount && <span className="small dim" style={{ display: 'block' }}>{amount}</span>}
    </button>
    {children}
  </div>
}

export default function DietEditor({ plan, onChange }) {
  const latest = useRef(plan)
  latest.current = plan
  const out = useRef(onChange)
  out.current = onChange
  const [picked, setPicked] = useState(null)
  const menu = plan.menus.find(m => m.id === picked) || plan.menus[0]

  // Every change passes here: the counts, then the size. → false when the plan cannot take it.
  const apply = fn => {
    const next = fn(latest.current)
    if (next === latest.current) return true
    const refusal = overCount(next) ? t('No room for more here.')
      : bytes(next) > L.bytes && bytes(next) > bytes(latest.current) ? t('This plan is too big. Shorten notes or delete items.') : null
    if (refusal) { useUI.getState().toast(refusal); return false }
    latest.current = next
    out.current(next)
    return true
  }
  const setMenu = (id, fn) => apply(p => ({ ...p, menus: p.menus.map(m => (m.id === id ? fn(m) : m)) }))
  const setMeal = (id, fn) => apply(p => ({ ...p, menus: p.menus.map(m => ({ ...m, meals: m.meals.map(x => (x.id === id ? fn(x) : x)) })) }))
  const setItems = (id, fn) => setMeal(id, m => ({ ...m, items: fn(m.items) }))

  // a menu with no goal field has no `goal` key
  const setGoal = goal => setMenu(menu.id, ({ goal: _, ...m }) => (Object.keys(goal).length ? { ...m, goal } : m))

  // The plan can be swapped under an open sheet (a restore): what was to change may be gone, and
  // the sheet must hear that nothing happened.
  const findMeal = id => latest.current.menus.flatMap(m => m.meals).find(x => x.id === id)
  const gone = () => { useUI.getState().toast(t('The meal plan changed somewhere else')); return false }
  const addTo = (mealId, item) => (findMeal(mealId) ? setItems(mealId, items => [...items, item]) : gone())

  // Items have no id. A handle that survives the item's own edits, finding it by identity: it
  // replaces the item with fn(item).
  const track = (mealId, item) => {
    let cur = item
    return fn => {
      if (!findMeal(mealId)?.items.includes(cur)) return gone()
      const next = fn(cur)
      const ok = setItems(mealId, items => items.map(i => (i === cur ? next : i)))
      if (ok) cur = next
      return ok
    }
  }

  const sheet = render => useUI.getState().openSheet(render)
  const addItem = mealId => sheet(close => <FoodPickerSheet close={close} onAdd={item => addTo(mealId, item)} />)
  const addSub = (mealId, item) => {
    const main = track(mealId, item)
    sheet(close => <FoodPickerSheet close={close} onAdd={sub => main(i => ({ ...i, subs: [...(i.subs || []), sub] }))} />)
  }
  const editItem = (mealId, item) => {
    const main = track(mealId, item)
    // The form builds the item anew, without substitutions: they are carried over.
    sheet(close => <DietItemSheet item={item} close={close} onChange={next => main(i => (i.subs ? { ...next, subs: i.subs } : next))} />)
  }
  const editSub = (mealId, item, sub) => {
    const main = track(mealId, item)
    let cur = sub
    sheet(close => <DietItemSheet item={sub} close={close} onChange={next => {
      const ok = main(i => ({ ...i, subs: i.subs.map(s => (s === cur ? next : s)) }))
      if (ok) cur = next
      return ok
    }} />)
  }

  // Asked first when there is something to lose.
  const ask = (name, hasContent, remove) => (hasContent
    ? confirmSheet({ title: t('Delete {0}?', name), message: t('What it holds is deleted too.'), confirmText: t('Delete'), danger: true, onConfirm: remove })
    : remove())
  const addMenu = () => {
    const id = uid()
    if (apply(p => ({ ...p, menus: [...p.menus, { id, name: t('Menu {0}', p.menus.length + 1), meals: [] }] }))) setPicked(id)
  }
  const duplicate = () => {
    const name = t('{0} (copy)', menu.name).slice(0, L.name).trim()
    if (apply(p => duplicateMenu(p, menu.id, name))) setPicked(latest.current.menus.at(-1).id)
  }
  // Checked again on confirm: the plan may have been swapped since the question, and one menu stays.
  const removeMenu = () => ask(menu.name, menu.meals.length > 0 || hasGoal(menu), () => apply(p => (p.menus.length > 1 ? { ...p, menus: p.menus.filter(m => m.id !== menu.id) } : p)))
  const addMeal = () => setMenu(menu.id, m => ({ ...m, meals: [...m.meals, { id: uid(), name: t('Meal {0}', m.meals.length + 1), time: null, note: '', items: [] }] }))

  const at = plan.menus.indexOf(menu)
  const full = plan.menus.length >= L.menus
  const day = menuTotals(menu)

  return <div>
    <textarea className="input" rows={2} style={noteBox} aria-label={t('Plan note')} placeholder={t('Plan note')} maxLength={L.planNote} value={plan.note}
      onChange={e => { const note = e.target.value; apply(p => ({ ...p, note })) }} />
    <div className="chips" style={{ margin: '10px 0 8px' }}>
      {plan.menus.map(m => <button type="button" key={m.id} className={'chip nocap' + (m === menu ? ' on' : '')} aria-pressed={m === menu} onClick={() => setPicked(m.id)}>{m.name}</button>)}
      {!full && <button type="button" className="chip nocap" onClick={addMenu}>{t('Add menu')}</button>}
    </div>
    <div className="card">
      <DraftInput key={menu.id} style={inCard} label={t('Menu name')} maxLength={L.name} value={menu.name} parse={title} error={nameError()} onValid={name => setMenu(menu.id, m => ({ ...m, name }))} />
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
        {!full && <button type="button" className="iconbtn" aria-label={t('Duplicate {0}', menu.name)} onClick={duplicate}><Icon name="copy" /></button>}
        <Arrows name={menu.name} i={at} count={plan.menus.length} onMove={by => apply(p => ({ ...p, menus: moved(p.menus, at, by) }))}
          onRemove={plan.menus.length > 1 ? removeMenu : null} />
      </div>
    </div>
    <div className="card">
      <strong>{t('Goal')}</strong>
      <GoalFields key={menu.id} style={inCard} value={menu.goal} suggest={prescribedGoal({ ...menu, goal: undefined })} onChange={setGoal} />
    </div>
    {/* stays in view while the meals scroll */}
    <div className="card" data-day-total="" style={{ position: 'sticky', top: 'var(--sat, 0px)', zIndex: 3 }}>
      <strong className="small">{dayLine(day)}</strong>
      {day.partial && <div className="small dim">{t('Does not include items without values.')}</div>}
    </div>
    {menu.meals.map((meal, i) => {
      const tot = mealTotals(meal)
      const whole = n => Math.round(n).toLocaleString(dateLocale())
      return <div className="card" key={meal.id}>
        <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <DraftInput style={inCard} label={t('Meal name')} maxLength={L.name} value={meal.name} parse={title} error={nameError()} onValid={name => setMeal(meal.id, m => ({ ...m, name }))} />
          </div>
          <input className="input" type="time" aria-label={t('Meal time')} style={{ ...inCard, width: 112, flex: 'none' }} value={meal.time || ''}
            onChange={e => { const time = e.target.value.slice(0, 5) || null; setMeal(meal.id, m => ({ ...m, time })) }} />
        </div>
        <div className="row between" style={{ gap: 8, marginTop: 8 }}>
          <span className="small dim" style={wrap}>{[`${whole(tot.kcal)} kcal`, t('Protein {0} g', whole(tot.p)), t('Carbohydrate {0} g', whole(tot.c)), t('Fat {0} g', whole(tot.f))].join(' · ')}</span>
          <div className="row" style={{ gap: 8, flex: 'none' }}>
            <Arrows name={meal.name} i={i} count={menu.meals.length} onMove={by => setMenu(menu.id, m => ({ ...m, meals: moved(m.meals, i, by) }))}
              onRemove={() => ask(meal.name, meal.items.length > 0 || !!meal.note.trim() || !!meal.time, () => setMenu(menu.id, m => ({ ...m, meals: m.meals.filter(x => x.id !== meal.id) })))} />
          </div>
        </div>
        {tot.partial && <div className="small dim">{t('Does not include items without values.')}</div>}
        {meal.items.map((item, j) => <div key={j}>
          <Line item={item} onOpen={() => editItem(meal.id, item)}>
            <Arrows name={itemName(item)} i={j} count={meal.items.length} onMove={by => setItems(meal.id, list => moved(list, j, by))}
              onRemove={() => setItems(meal.id, list => list.filter((_, n) => n !== j))} />
          </Line>
          {(item.subs || []).map((sub, k) => <Line key={k} item={sub} sub onOpen={() => editSub(meal.id, item, sub)}>
            <button type="button" className="iconbtn" aria-label={t('Delete {0}', itemName(sub))}
              onClick={() => track(meal.id, item)(x => ({ ...x, subs: x.subs.filter((_, n) => n !== k) }))}><Icon name="trash" /></button>
          </Line>)}
          {(item.subs?.length || 0) < L.subs && <Button size="sm" aria-label={t('Add substitution')} onClick={() => addSub(meal.id, item)}>{t('Add substitution')}</Button>}
        </div>)}
        {meal.items.length < L.items && <div style={{ marginTop: 12 }}><Button size="sm" variant="tinted" icon="plus" onClick={() => addItem(meal.id)}>{t('Add item')}</Button></div>}
        <textarea className="input" rows={2} style={{ ...inCard, ...noteBox, marginTop: 10 }} aria-label={t('Meal note')} placeholder={t('Meal note')} maxLength={L.mealNote} value={meal.note}
          onChange={e => { const note = e.target.value; setMeal(meal.id, m => ({ ...m, note })) }} />
      </div>
    })}
    {menu.meals.length < L.meals && <Button variant="tinted" icon="plus" onClick={addMeal}>{t('Add meal')}</Button>}
  </div>
}
