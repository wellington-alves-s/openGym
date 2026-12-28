// One item of a diet plan: a food's amount, with its household measures, or a free text with its
// values. The sheet edits an item of the plan live; FoodPickerSheet uses the same form to add one.
// Also what the other diet components share: the checked field and the trainer's food bank. The
// student's diary passes its own bank instead (useDiaryBank.jsx).
import { useCallback, useEffect, useRef, useState } from 'react'
import { DIET_LIMITS, describeAmount, foodItem, itemTotals, textItem } from '../lib/diet.js'
import { FOODS_LIMITS, parseDecimal, withMeasures } from '../lib/foods.js'
import { dateLocale, t } from '../lib/i18n.js'
import { changeFoods, getFoods } from '../lib/trainer-api.js'
import { useSheetKeyboard } from '../lib/use-sheet-keyboard.js'
import { useStore } from '../store/useStore.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'

export const Alert = ({ children }) => <div className="small" role="alert" style={{ marginTop: 6, color: 'var(--red)' }}>{children}</div>
export const unitLabel = (text, unit) => `${text} (${unit})`

// Spread on what holds a sheet's fields: the sheet stands on the keyboard (lib/use-sheet-keyboard.js).
export function useKeyboardLift() {
  const ref = useRef(null)
  const onFocus = useSheetKeyboard(ref, true, { reveal: true })
  return { ref, onFocus, className: 'kb-lift' }
}

/* A field whose invalid values never leave it: each valid one goes to onValid as it is typed. A text
   that turns invalid shows `error` and at once gives back the value the field had when the edit began
   (a half typed "1/2" must not stay as 1), since the sheet or screen can close with no blur. The text
   stays; on blur the field shows the value again. `parse` answers undefined for what is invalid, and
   onValid false when it could not take the value. */
export function DraftInput({ value, parse, onValid, error, label, note, ...rest }) {
  const [draft, setDraft] = useState(null)
  const held = useRef(null)   // { from: the value when this edit began, sent: the one it holds now }
  const bad = draft !== null && parse(draft) === undefined
  const change = text => {
    const now = parse(String(value))
    // A new edit, or the value changed under the field (a restore): never give back an older one.
    if (draft === null || now !== held.current.sent) held.current = { from: now, sent: now }
    setDraft(text)
    const h = held.current
    const typed = parse(text)
    const next = typed === undefined ? h.from : typed
    if (next === undefined || (typed === undefined && next === h.sent)) return
    if (onValid(next) !== false) h.sent = next
  }
  return <>
    <input className="input" aria-label={label} placeholder={label} aria-invalid={bad || undefined} autoComplete="off" {...rest}
      value={draft ?? value}
      onChange={e => change(e.target.value)}
      onBlur={() => setDraft(null)} />
    {bad ? <Alert>{error}</Alert> : draft !== null && note?.(draft)}
  </>
}

// What a typed number was understood as ("1.500" is 1.5), shown when the two read differently.
export function Understood({ text, unit = '', read = parseDecimal }) {
  const n = read(text)
  return Number.isFinite(n) && String(n) !== text.trim() ? <div className="small dim" style={{ marginTop: 4 }}>{`= ${n} ${unit}`.trim()}</div> : null
}

// `read` turns the text into a number (parseGrouped where thousands are typed); `parse` gets it to check with.
export function NumberInput({ value, label, parse, unit, read = parseDecimal, ...rest }) {
  const shown = value === undefined ? '' : String(Number(value.toPrecision(12)))   // 3 × 4.2 g is 12.6
  // the field's own text has a decimal point, never thousands
  const readText = text => (text === shown ? parseDecimal(text) : read(text))
  return <label style={{ display: 'block', marginTop: 10 }}>
    <span className="small dim">{label}</span>
    <DraftInput {...rest} label={label} parse={text => parse(text, readText)} value={shown}
      inputMode="decimal" onFocus={e => e.target.select()} note={text => <Understood text={text} unit={unit} read={readText} />} />
  </label>
}

/* ---------- the food bank ---------- */
const account = () => useStore.getState().user?.id

// `fn` runs right before each write, so a change still out when the account changes writes nothing.
export function changeMyFoods(fn) {
  const me = account()
  return changeFoods(doc => { if (account() !== me) throw new Error('account changed'); return fn(doc) })
}

// What is on screen in these sheets belongs to one account: another one closes them.
export function useCloseOnAccountChange(close) {
  const id = useStore(s => s.user?.id)
  const opened = useRef(id)
  useEffect(() => { if (id !== opened.current) close() }, [id, close])
}

export const foodsErrorText = e => {
  const code = e?.data?.code
  return code === 'too-many-foods' ? t('You can keep up to 1000 foods of your own.')
    : code === 'too-many-diary-foods' ? t('You can keep up to 200 foods of your own.')
    : code === 'too-many-measures' ? t('Too many foods have measures. Delete some to add more.')
    : code === 'too-big' ? t('Your food bank is full. Delete foods or measures you no longer use.')
    : code === 'conflict' ? t('The foods changed somewhere else. Try again.')
    : t('Could not save. Try again.')
}

// The trainer's own foods and measures, read each time a sheet opens.
export function useFoodBank(close) {
  const [doc, setDoc] = useState(null)
  const [failed, setFailed] = useState(false)
  const adopt = useCallback(next => { setDoc(next); setFailed(false) }, [])
  const load = useCallback(() => { setFailed(false); getFoods().then(adopt, () => setFailed(true)) }, [adopt])
  useEffect(load, [load])
  useCloseOnAccountChange(close)
  const change = async fn => adopt(await changeMyFoods(fn))
  return { doc, adopt, failed, load, change, save: changeMyFoods }
}

export const LoadFailed = ({ text, retry }) => <div className="card small" role="status" style={{ marginTop: 8 }}>
  <div style={{ marginBottom: 8 }}>{text}</div>
  <Button size="sm" onClick={retry}>{t('Try again')}</Button>
</div>

/* ---------- the form ---------- */
// The item's own copy, never the bank's: editing an amount must not change what was published.
const rebuilt = (item, amount) => foodItem({ id: item.food, name: item.name, unit: item.unit, per100: item.per100 }, amount)
const sameMeasure = (a, b) => !!a && !!b && a.name === b.name && a.grams === b.grams

function Measures({ item, bank }) {
  const [name, setName] = useState('')
  const [grams, setGrams] = useState('')
  const [error, setError] = useState(null)
  const busy = useRef(false)
  const list = bank.doc?.measures[item.food] || []
  // From the document being written, so what another device added stays.
  const write = async fn => {
    if (busy.current) return false
    busy.current = true; setError(null)
    try { await bank.change(doc => withMeasures(doc, item.food, fn(doc.measures[item.food] || []))); return true }
    catch (e) { setError(foodsErrorText(e)); return false }
    finally { busy.current = false }
  }
  const add = async () => {
    const measure = { name: name.trim(), grams: parseDecimal(grams) }
    if (!measure.name || !(measure.grams > 0 && measure.grams <= DIET_LIMITS.amount)) return setError(t('Give the measure a name and a weight above 0.'))
    if (list.length >= FOODS_LIMITS.measures) return setError(t('A food can have up to 10 measures.'))
    if (await write(cur => [...cur, measure])) { setName(''); setGrams('') }
  }
  return <>
    <h4 className="sec">{t('Household measures')}</h4>
    {bank.failed && <LoadFailed text={t('Could not load your foods.')} retry={bank.load} />}
    {list.map((m, i) => <div className="row between" key={i} style={{ marginBottom: 6 }}>
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{`${m.name} (${m.grams} ${item.unit})`}</span>
      <button type="button" className="iconbtn" aria-label={t('Delete {0}', m.name)} onClick={() => write(cur => cur.filter(x => !sameMeasure(x, m)))}><Icon name="trash" /></button>
    </div>)}
    <input className="input" aria-label={t('Measure name')} placeholder={t('Measure name')} maxLength={FOODS_LIMITS.measureName} value={name} onChange={e => setName(e.target.value)} />
    <input className="input" style={{ marginTop: 8 }} inputMode="decimal" aria-label={unitLabel(t('Weight of one'), item.unit)} placeholder={unitLabel(t('Weight of one'), item.unit)}
      value={grams} onChange={e => setGrams(e.target.value)} />
    <Understood text={grams} unit={item.unit} />
    {error && <Alert>{error}</Alert>}
    <div style={{ marginTop: 8 }}><Button size="sm" variant="tinted" icon="plus" onClick={add}>{t('Add measure')}</Button></div>
  </>
}

function FoodAmount({ item, onChange, bank }) {
  const measure = item.measure
  const saved = bank.doc?.measures[item.food] || []
  // The item's own measure stays on offer after the bank drops or changes it.
  const choices = measure && !saved.some(m => sameMeasure(m, measure)) ? [...saved, measure] : saved
  // Above 0 and at most 5000 g or ml, and a count the server takes.
  const parse = text => {
    const n = parseDecimal(text)
    const total = measure ? n * measure.grams : n
    return n > 0 && total > 0 && total <= DIET_LIMITS.amount && (!measure || n <= 1000) ? n : undefined
  }
  const totals = itemTotals(item)
  return <>
    <div className="chips">
      <button type="button" className={'chip nocap' + (measure ? '' : ' on')} aria-pressed={!measure} onClick={() => onChange(rebuilt(item, { amount: item.amount }))}>{item.unit}</button>
      {choices.map((m, i) => <button type="button" key={i} className={'chip nocap' + (sameMeasure(m, measure) ? ' on' : '')} aria-pressed={sameMeasure(m, measure)}
        onClick={() => onChange(rebuilt(item, { measure: { name: m.name, grams: m.grams, count: 1 } }))}>{`${m.name} (${m.grams} ${item.unit})`}</button>)}
    </div>
    <NumberInput key={measure ? `${measure.name}:${measure.grams}` : ''} label={measure ? t('How many') : unitLabel(t('Amount'), item.unit)}
      unit={measure ? '' : item.unit} value={measure ? measure.count : item.amount} parse={parse}
      error={measure ? t('The count must be above 0, at most 1000 and at most 5000 {0} in all.', item.unit) : t('The amount must be above 0 and at most 5000 {0}.', item.unit)}
      onValid={n => onChange(rebuilt(item, measure ? { measure: { ...measure, count: n } } : { amount: n }))} />
    <div className="small dim" style={{ marginTop: 6 }}>{describeAmount(item)} · {Math.round(totals.kcal).toLocaleString(dateLocale())} kcal</div>
    <Measures item={item} bank={bank} />
  </>
}

const VALUES = [['kcal', () => t('Calories')], ['p', () => unitLabel(t('Protein'), 'g')], ['c', () => unitLabel(t('Carbohydrate'), 'g')], ['f', () => unitLabel(t('Fat'), 'g')]]

function TextValues({ item, onChange }) {
  // An empty value is no value; the server takes 0 to 100000.
  const parseValue = text => {
    if (!text.trim()) return null
    const n = parseDecimal(text)
    return n >= 0 && n <= 100000 ? n : undefined
  }
  return <>
    <DraftInput label={t('Text')} maxLength={DIET_LIMITS.text} value={item.text} parse={text => text.trim() || undefined}
      error={t('Write what it is.')} onValid={text => onChange(textItem(text, item))} />
    <div className="small dim" style={{ marginTop: 10 }}>{t('Values are optional.')}</div>
    {VALUES.map(([key, label]) => <NumberInput key={key} label={label()} value={item[key]} parse={parseValue} error={t('Enter a number, or leave it empty.')}
      onValid={n => onChange(textItem(item.text, { ...item, [key]: n }))} />)}
  </>
}

export function ItemForm({ item, onChange, bank }) {
  const lift = useKeyboardLift()
  return <div {...lift}>
    {item.food === undefined ? <TextValues item={item} onChange={onChange} />
      : <><h3 style={{ overflowWrap: 'anywhere' }}>{item.name}</h3><FoodAmount item={item} onChange={onChange} bank={bank} /></>}
  </div>
}

// `onChange(next)` answers false when the plan cannot take it; the sheet then keeps what it had.
export default function DietItemSheet({ item: opened, onChange, close, useBank = useFoodBank }) {
  const [item, setItem] = useState(opened)
  const bank = useBank(close)
  const change = next => { const ok = onChange(next) !== false; if (ok) setItem(next); return ok }
  return <>
    <ItemForm item={item} onChange={change} bank={bank} />
    <div style={{ height: 14 }} />
    {/* as the picker's Add: not while a field shows an error, and the tap must not blur it first */}
    <Button variant="primary" onMouseDown={e => e.preventDefault()}
      onClick={e => { if (!e.currentTarget.closest('.sheet').querySelector('[aria-invalid="true"]')) close() }}>{t('Done')}</Button>
  </>
}
