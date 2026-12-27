// An own food (the trainer's, or the student's with their own `save`), typed as its label says it
// (values for one portion) and kept per 100 g or ml. A submit form: nothing is written until every
// value is right.
import { useRef, useState } from 'react'
import { FOODS_LIMITS, parseDecimal, per100FromLabel, withFood } from '../lib/foods.js'
import { uid } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { Alert, Understood, changeMyFoods, foodsErrorText, unitLabel, useCloseOnAccountChange, useKeyboardLift } from './DietItemSheet.jsx'
import { Button } from './ui.jsx'

const text = v => (v === undefined ? '' : String(v))

export default function FoodFormSheet({ food, onSaved, close, save = changeMyFoods }) {
  // Made once, outside the change: applied again after a 409 or a retry, it updates the same food.
  const [id] = useState(() => food?.id || 'own:' + uid())
  const [name, setName] = useState(food?.name || '')
  const [unit, setUnit] = useState(food?.unit || 'g')
  const [label, setLabel] = useState(() => ({ portion: food ? '100' : '', ...Object.fromEntries(['kcal', 'p', 'c', 'f', 'fib'].map(k => [k, text(food?.per100[k])])) }))
  const [error, setError] = useState(null)
  const busy = useRef(false)
  useCloseOnAccountChange(close)
  const lift = useKeyboardLift()
  const per100 = per100FromLabel(label)

  const submit = async ev => {
    ev.preventDefault()
    if (busy.current) return
    if (!name.trim()) return setError(t('Enter a name'))
    if (!per100) return setError(t('Check the values.'))
    busy.current = true; setError(null)
    try {
      onSaved(await save(doc => withFood(doc, { id, name: name.trim(), unit, per100 })))
      close()
    } catch (e) { setError(foodsErrorText(e)) }
    finally { busy.current = false }
  }

  const field = (key, title) => <label style={{ display: 'block', marginTop: 10 }}>
    <span className="small dim">{title}</span>
    <input className="input" inputMode="decimal" autoComplete="off" aria-label={title} value={label[key]}
      aria-invalid={(label[key].trim() && !Number.isFinite(parseDecimal(label[key]))) || undefined}
      onChange={e => setLabel({ ...label, [key]: e.target.value })} />
    <Understood text={label[key]} />
  </label>

  return <form {...lift} onSubmit={submit} noValidate>
    <h3>{food ? t('Edit food') : t('New food')}</h3>
    <input className="input" autoComplete="off" aria-label={t('Food name')} placeholder={t('Food name')} maxLength={FOODS_LIMITS.name} value={name} onChange={e => setName(e.target.value)} />
    <div className="chips" style={{ marginTop: 10 }}>
      {['g', 'ml'].map(u => <button type="button" key={u} className={'chip nocap' + (u === unit ? ' on' : '')} aria-pressed={u === unit} onClick={() => setUnit(u)}>{u}</button>)}
    </div>
    <div className="small dim">{t('Copy the values from the label.')}</div>
    {field('portion', unitLabel(t('Portion size'), unit))}
    {field('kcal', t('Calories'))}
    {field('p', unitLabel(t('Protein'), 'g'))}
    {field('c', unitLabel(t('Carbohydrate'), 'g'))}
    {field('f', unitLabel(t('Fat'), 'g'))}
    {field('fib', unitLabel(t('Fibre, optional'), 'g'))}
    {per100 && <div className="small" style={{ marginTop: 10 }}>{t('Per 100 {0}', unit)}: {[
      `${per100.kcal} kcal`, t('Protein {0} g', per100.p), t('Carbohydrate {0} g', per100.c), t('Fat {0} g', per100.f), t('Fibre {0} g', per100.fib),
    ].join(' · ')}</div>}
    {error && <Alert>{error}</Alert>}
    <div style={{ height: 14 }} />
    <Button variant="primary" type="submit">{t('Save')}</Button>
  </form>
}
