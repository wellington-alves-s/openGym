// One meal of the diary being edited: what was eaten, the student's own note, and the same meal of
// another day to copy from. `onSave(fields)`: null removes the meal; `asPlanned: null` asks the
// caller to judge it against the menu of the moment.
import { useRef, useState } from 'react'
import { plannedItems, recentItems, slotOf } from '../lib/diary.js'
import { diarySession } from '../lib/diary-session.js'
import { DIET_LIMITS, describeAmount, itemTotals, mealTotals } from '../lib/diet.js'
import { isoOf, todayISO } from '../lib/format.js'
import { dateLocale, t } from '../lib/i18n.js'
import { useUI } from '../store/useUI.js'
import DietItemSheet, { useCloseOnAccountChange, useKeyboardLift } from './DietItemSheet.jsx'
import FoodPickerSheet from './FoodPickerSheet.jsx'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'
import useDiaryBank from './useDiaryBank.jsx'

const NOTE = 500   // DIET_LIMITS.mealNote
const same = item => other => (item.food ?? item.text) === (other.food ?? other.text)
const nameOf = item => (item.food === undefined ? item.text : item.name)
export const whole = n => Math.round(n).toLocaleString(dateLocale())
export const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d) }
// The days the diary takes: two years back to tomorrow (api/diary.js).
export const diaryRange = () => ({ min: addDays(todayISO(), -730), max: addDays(todayISO(), 1) })

// Each item with what the plan offers in its place. Found once, so removing a row moves nothing.
function rowsFrom(items, planned, nextKey) {
  const left = (planned?.items || []).map(p => plannedItems({ items: [p, ...(p.subs || [])] }))
  return items.map((item, i) => {
    const j = left[i]?.some(same(item)) ? i : left.findIndex(options => options?.some(same(item)))
    const options = j < 0 ? null : left[j]
    if (options) left[j] = null
    return { key: nextKey(), item, options: options?.length > 1 ? options : null }
  })
}

// The foods of the current plan, substitutions too; a free text is no food.
const planFoods = planRec => (planRec?.plan.menus || []).flatMap(m => m.meals.flatMap(meal => meal.items.flatMap(it => [it, ...(it.subs || [])])))
  .filter(it => it.food !== undefined)

export default function DiaryMealSheet({ uid, date, row, planRec, onSave, close }) {
  const { planned, entry, slot } = row
  const useBank = useDiaryBank(uid)
  useCloseOnAccountChange(close)
  const lift = useKeyboardLift()
  const seq = useRef(0)
  const nextKey = () => ++seq.current
  // The sheets opened from here call back many times, so the list is read through a ref.
  // A skipped meal opens empty: with the plan's foods, saving a note would log it as eaten.
  const [rows, setRows] = useState(() => rowsFrom(entry ? entry.items : planned ? plannedItems(planned) : [], planned, nextKey))
  const list = useRef(rows)
  const touched = useRef(false)
  const copied = useRef(false)
  const change = next => { touched.current = true; list.current = next; setRows(next) }
  const replace = (key, item) => change(list.current.map(r => (r.key === key ? { ...r, item } : r)))
  const [note, setNote] = useState(entry?.note || '')
  const range = diaryRange()
  const [from, setFrom] = useState(() => addDays(date, -1))
  const [copying, setCopying] = useState(false)   // Save waits too, or it would miss the copy

  const sheet = render => useUI.getState().openSheet(render)
  const add = () => {
    const first = [...recentItems(diarySession(uid).getState().months), ...planFoods(planRec)]
      .map(i => ({ id: i.food, name: i.name, unit: i.unit, per100: i.per100 }))
    sheet(done => <FoodPickerSheet close={done} useBank={useBank} first={first}
      deleteMessage={t('It leaves your food bank. Meals already logged keep their copy.')}
      onAdd={item => {
        if (list.current.length >= DIET_LIMITS.items) { useUI.getState().toast(t('A meal can have up to 30 items.')); return false }
        change([...list.current, { key: nextKey(), item, options: null }])
      }} />)
  }
  const amount = r => sheet(done => <DietItemSheet item={r.item} useBank={useBank} close={done} onChange={next => replace(r.key, next)} />)

  const copy = async () => {
    if (!(from >= range.min && from <= range.max)) return
    const session = diarySession(uid)
    const monthKey = from.slice(0, 7)
    const have = session.getState()
    if (!have.settled.includes(monthKey) || !have.months[monthKey]) {
      setCopying(true)
      await session.loadMonth(monthKey).catch(() => false)
      setCopying(false)
    }
    const month = session.getState().months[monthKey]
    if (!month) return useUI.getState().toast(t('This month needs a connection.'))
    // meal names are keys: "constructor" is one
    const meals = Object.hasOwn(month.days, from) ? month.days[from].meals : {}
    const own = Object.hasOwn(meals, slot) ? meals[slot] : null
    // an extra meal has a slot of its own each day: there its name says which it is
    const found = own && !own.gone ? own : Object.values(meals).find(e => !e.gone && slotOf(e.name) === slotOf(row.name))
    if (!found || found.skipped || !found.items.length) return useUI.getState().toast(t('Nothing logged in this meal that day.'))
    copied.current = true
    change(rowsFrom(found.items, planned, nextKey))
  }

  const save = () => {
    const items = list.current.map(r => r.item)
    // A new note alone keeps the status; a copy of another day is never as planned.
    const asPlanned = copied.current ? false : !touched.current && entry && !entry.skipped ? entry.asPlanned : null
    if (items.length) onSave({ skipped: false, asPlanned, items, note: note.trim() })
    else if (entry?.skipped) onSave({ skipped: true, asPlanned: false, items, note: note.trim() })
    else if (entry) onSave(null)   // saving nothing unmarks
    close()
  }

  const total = mealTotals({ items: rows.map(r => r.item) })
  // With no item nothing is written: a new note or a new extra meal would be gone without a word.
  const newNote = !!note.trim() && note.trim() !== entry?.note
  const needsItem = !rows.length && !entry?.skipped && (newNote || (!entry && !!row.extra))
  return <div {...lift}>
    <h3 style={{ overflowWrap: 'anywhere' }}>{row.name}</h3>
    <div className="list">
      {rows.map(r => <div key={r.key}>
        <div className="item">
          <button type="button" className="grow item-open" onClick={() => amount(r)}>
            <span className="tt" style={{ overflowWrap: 'anywhere' }}>{nameOf(r.item)}</span>
            <span className="ss">{[describeAmount(r.item), itemTotals(r.item) && `${whole(itemTotals(r.item).kcal)} kcal`].filter(Boolean).join(' · ')}</span>
          </button>
          <button type="button" className="iconbtn" aria-label={t('Remove {0}', nameOf(r.item))} onClick={() => change(list.current.filter(x => x.key !== r.key))}><Icon name="trash" /></button>
        </div>
        {r.options && <div className="chips" style={{ marginTop: 6 }}>
          {r.options.map((option, i) => <button type="button" key={i} className={'chip nocap' + (same(option)(r.item) ? ' on' : '')} aria-pressed={same(option)(r.item)}
            onClick={() => replace(r.key, option)}>{nameOf(option)}</button>)}
        </div>}
      </div>)}
    </div>
    <div style={{ margin: '10px 0' }}><Button size="sm" variant="tinted" icon="plus" onClick={add}>{t('Add item')}</Button></div>
    <strong>{`${whole(total.kcal)} kcal`}</strong>
    {total.partial && <div className="small dim">{t('Does not include items without values.')}</div>}
    <textarea className="input" style={{ marginTop: 12 }} maxLength={NOTE} aria-label={t('Only you see this note')} placeholder={t('Only you see this note')}
      value={note} onChange={e => setNote(e.target.value)} />
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
      <input type="date" className="timef" aria-label={t('Day to copy from')} value={from} min={range.min} max={range.max} onChange={e => setFrom(e.target.value)} />
      <Button size="sm" icon="copy" disabled={copying} onClick={copy}>{t('Copy from another day')}</Button>
    </div>
    <div style={{ height: 14 }} />
    {needsItem && <div className="small dim" role="status" style={{ marginBottom: 8 }}>{t('Add at least one item first')}</div>}
    <Button variant="primary" disabled={copying || needsItem} onClick={save}>{t('Save')}</Button>
  </div>
}

/** The name of a meal outside the plan; `onName` gets it trimmed. */
export function MealNameSheet({ onName, close }) {
  const [name, setName] = useState('')
  const lift = useKeyboardLift()
  useCloseOnAccountChange(close)
  const add = e => { e.preventDefault(); if (name.trim()) { close(); onName(name.trim()) } }
  return <form {...lift} onSubmit={add}>
    <h3>{t('Another meal')}</h3>
    <input className="input" autoFocus maxLength={DIET_LIMITS.name} aria-label={t('Meal name')} placeholder={t('Meal name')} value={name} onChange={e => setName(e.target.value)} />
    <div style={{ height: 14 }} />
    <Button type="submit" variant="primary" disabled={!name.trim()}>{t('Add')}</Button>
  </form>
}
