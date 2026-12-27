// What goes into a meal, or as a substitution: a food of the TACO table or of the user's own, or
// a free text. It stays open, to add one after another. `onAdd(item)` answers false when the plan
// cannot take it. `useBank` is whose own foods (the trainer's by default); the `first` foods are
// listed before them and the table.
import { useCallback, useEffect, useRef, useState } from 'react'
import { confirmSheet } from '../sheets.jsx'
import { FOOD_SOURCE, foodItem, textItem } from '../lib/diet.js'
import { searchFoods, withoutFood } from '../lib/foods.js'
import { dateLocale, t } from '../lib/i18n.js'
import { useSheetKeyboard } from '../lib/use-sheet-keyboard.js'
import { useUI } from '../store/useUI.js'
import { Alert, ItemForm, LoadFailed, foodsErrorText, useFoodBank } from './DietItemSheet.jsx'
import FoodFormSheet from './FoodFormSheet.jsx'
import { Button, SearchField } from './ui.jsx'
import Icon from './Icon.jsx'

// The table is large: it comes in its own chunk, only once a search opens.
function useTaco() {
  const [taco, setTaco] = useState(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(() => {
    setFailed(false)
    import('../lib/taco-data.js').then(m => setTaco(m.TACO)).catch(() => setFailed(true))
  }, [])
  useEffect(load, [load])
  return { taco, failed, load }
}

export default function FoodPickerSheet({ onAdd, close, useBank = useFoodBank, first = [], deleteMessage }) {
  const bank = useBank(close)
  const { taco, failed, load } = useTaco()
  const [q, setQ] = useState('')
  const [chosen, setChosen] = useState(null)   // the item being set up before it is added
  const [error, setError] = useState(null)
  const search = useRef(null)
  const onSearchFocus = useSheetKeyboard(search)
  const choose = item => { setError(null); setChosen(item) }

  if (chosen) {
    const add = ev => {
      // A field showing an error holds something else than what would be added.
      if (ev.currentTarget.closest('.sheet').querySelector('[aria-invalid="true"]')) return
      if (chosen.food === undefined && !chosen.text) return setError(t('Write what it is.'))
      if (onAdd(chosen) === false) return
      useUI.getState().toast(t('Added'))
      setChosen(null)
    }
    return <>
      <Button size="sm" icon="chevronLeft" onClick={() => choose(null)}>{t('Back')}</Button>
      <div style={{ height: 8 }} />
      <ItemForm item={chosen} onChange={setChosen} bank={bank} />
      {error && !chosen.text && <Alert>{error}</Alert>}
      <div style={{ height: 14 }} />
      {/* preventDefault: the tap must not blur that field, which would hide its error first */}
      <Button variant="primary" onMouseDown={e => e.preventDefault()} onClick={add}>{t('Add')}</Button>
    </>
  }

  const openForm = food => useUI.getState().openSheet(done => <FoodFormSheet food={food} onSaved={bank.adopt} save={bank.save} close={done} />)
  const remove = food => confirmSheet({
    title: t('Delete {0}?', food.name), message: deleteMessage || t('It leaves your food bank. Plans that already have it keep their copy.'),
    confirmText: t('Delete'), danger: true,
    onConfirm: () => bank.change(doc => withoutFood(doc, food.id)).catch(e => useUI.getState().toast(foodsErrorText(e))),
  })
  const own = bank.doc?.foods || bank.known || []   // the diary's bank may be unread yet
  // Each id once, in the order first, own, table. An own food stands in for its copy in `first`, so
  // that it keeps its buttons.
  const all = new Map()
  for (const food of [...first.map(f => own.find(o => o.id === f.id) || f), ...own, ...(taco || [])]) if (!all.has(food.id)) all.set(food.id, food)
  const found = searchFoods(q, [...all.values()], [])
  return <>
    <div className="picker-search">
      <SearchField ref={search} value={q} onFocus={onSearchFocus} onChange={e => setQ(e.target.value)} onClear={() => setQ('')}
        aria-label={t('Search foods')} placeholder={t('Search foods')} />
    </div>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
      <Button size="sm" variant="tinted" icon="plus" onClick={() => openForm()}>{t('New food')}</Button>
      <Button size="sm" icon="note" onClick={() => choose(textItem(''))}>{t('Free text')}</Button>
    </div>
    {bank.failed && <LoadFailed text={t('Could not load your foods.')} retry={bank.load} />}
    {failed && <LoadFailed text={t('Could not load the food table.')} retry={load} />}
    {!taco && !failed && <div className="small dim" role="status">{t('Loading…')}</div>}
    <div className="list">
      {found.map(food => <div className="item" key={food.id}>
        <button type="button" className="grow item-open" data-food={food.id} onClick={() => choose(foodItem(food, { amount: 100 }))}>
          <span className="tt" style={{ overflowWrap: 'anywhere' }}>{food.name}</span>
          <span className="ss">{Math.round(food.per100.kcal).toLocaleString(dateLocale())} kcal · 100 {food.unit || 'g'}</span>
        </button>
        {own.includes(food) && <>
          <button type="button" className="iconbtn" aria-label={t('Edit {0}', food.name)} onClick={() => openForm(food)}><Icon name="pencil" /></button>
          <button type="button" className="iconbtn" aria-label={t('Delete {0}', food.name)} onClick={() => remove(food)}><Icon name="trash" /></button>
        </>}
      </div>)}
    </div>
    {!found.length && taco && <div className="empty">{t('Nothing found')}</div>}
    <div className="small dim" style={{ marginTop: 12 }}>{t('Food composition table: {0}', FOOD_SOURCE)}</div>
  </>
}
