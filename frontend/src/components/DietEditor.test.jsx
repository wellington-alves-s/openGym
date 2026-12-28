// @vitest-environment happy-dom
import React, { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkPlan } from '../../../api/diet.js'

/* The trainer's diet editor, with the real sheets: a sheet keeps the props it was opened with, so
   every edit through one has to land on the plan as it is now. */
const h = vi.hoisted(() => ({ doc: null, tacoFails: false, foodsFail: false, change: null }))
vi.mock('../lib/trainer-api.js', () => ({
  getFoods: vi.fn(async () => { if (h.foodsFail) throw new Error('offline'); return h.doc }),
  changeFoods: vi.fn(async fn => h.change(fn)),
}))
vi.mock('../lib/taco-data.js', () => ({
  get TACO() {
    if (h.tacoFails) throw new Error('chunk')
    return [
      { id: 'taco:1', name: 'Arroz, integral, cozido', per100: { kcal: 124, p: 2.6, c: 25.8, f: 1, fib: 2.7 } },
      { id: 'taco:2', name: 'Feijão, carioca, cozido', per100: { kcal: 76, p: 4.8, c: 13.6, f: 0.5, fib: 8.5 } },
    ]
  },
}))

const { default: DietEditor } = await import('./DietEditor.jsx')
const { default: Modals } = await import('./Modals.jsx')
const { useUI } = await import('../store/useUI.js')
const { useStore } = await import('../store/useStore.js')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const per100 = { kcal: 100, p: 10, c: 20, f: 5, fib: 1 }
const food = (name, extra = {}) => ({ food: 'taco:9', name, unit: 'g', per100, amount: 100, ...extra })
const meal = (id, name, items = []) => ({ id, name, time: null, note: '', items })
const menu = (id, name, meals = []) => ({ id, name, meals })
const planOf = (...menus) => ({ until: null, note: '', menus: menus.length ? menus : [menu('m1', 'Training', [meal('a', 'Breakfast', [food('Bread')])])] })

let root, host, plan, swap, seen, toast
function Harness({ initial }) {
  const [p, setP] = useState(initial)
  plan = p
  swap = next => act(() => setP(next))   // a restore: the plan changes without the editor
  return <><DietEditor plan={p} onChange={next => { seen.push(next); setP(next) }} /><Modals /></>
}
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
async function mount(initial = planOf()) {
  act(() => root.render(<Harness initial={initial} />))
  await settle()
}

const sheet = () => [...host.querySelectorAll('.sheet, .center')].pop()
const all = (label, within = host) => [...within.querySelectorAll('button, input, textarea')]
  .filter(el => el.getAttribute('aria-label') === label || (el.tagName === 'BUTTON' && el.textContent === label))
const get = (label, within) => {
  const el = all(label, within)[0]
  if (!el) throw new Error('no control "' + label + '" in: ' + (within || host).textContent)
  return el
}
const click = async (label, within) => { const el = typeof label === 'string' ? get(label, within) : label; act(() => { el.click() }); await settle() }
const type = (el, value) => act(() => {
  el.focus()
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const blur = el => act(() => { el.blur() })
const items = (m = 0, n = 0) => plan.menus[n].meals[m].items
const names = () => plan.menus.map(m => m.name)
const mealNames = () => plan.menus[0].meals.map(m => m.name)

beforeEach(() => {
  h.doc = { _rev: 1, foods: [], measures: {} }
  h.tacoFails = h.foodsFail = false
  h.change = async fn => { h.doc = fn(h.doc); return h.doc }
  seen = []
  toast = vi.fn()
  useUI.setState({ sheets: [], toast })
  useStore.setState({ user: { id: 'u1' } })
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(async () => {
  act(() => { useUI.setState({ sheets: [] }) }); await settle()
  act(() => root.unmount()); host.remove()
  // Whatever any test did, nothing invalid ever left the editor.
  for (const p of seen) expect(checkPlan(p)).toBeNull()
})

describe('menus and meals', () => {
  it('adds a named menu and meal, moves and removes them, and keeps the last menu', async () => {
    await mount()
    expect(all('Delete Training')).toHaveLength(0)
    await click('Add menu')
    expect(names()).toEqual(['Training', 'Menu 2'])
    await click('Add meal')
    await click('Add meal')
    expect(plan.menus[1].meals.map(m => m.name)).toEqual(['Meal 1', 'Meal 2'])
    await click('Move Meal 2 up')
    expect(plan.menus[1].meals.map(m => m.name)).toEqual(['Meal 2', 'Meal 1'])
    await click('Delete Meal 2')   // empty: no question
    expect(plan.menus[1].meals.map(m => m.name)).toEqual(['Meal 1'])
    await click('Move Menu 2 up')
    expect(names()).toEqual(['Menu 2', 'Training'])
    await click('Training')
    await click('Delete Training')
    expect(names()).toEqual(['Menu 2', 'Training'])   // it has items: asked first
    await click('Delete', sheet())
    expect(names()).toEqual(['Menu 2'])
    expect(all('Delete Menu 2')).toHaveLength(0)
  })

  it('duplicates a menu, keeping a 40 character name within 40', async () => {
    const long = 'x'.repeat(40)
    await mount(planOf(menu('m1', long, [meal('a', 'Breakfast', [food('Bread')])])))
    await click('Duplicate ' + long)
    expect(names()).toEqual([long, ('x'.repeat(40) + ' (copy)').slice(0, 40)])
    expect(plan.menus[1].meals[0].id).not.toBe('a')
    expect(plan.menus[1].meals[0].items).toHaveLength(1)
  })

  it('hides the add buttons at 7 menus and 12 meals', async () => {
    const meals = Array.from({ length: 12 }, (_, i) => meal('a' + i, 'M' + i))
    await mount(planOf(menu('m0', 'A', meals), ...Array.from({ length: 6 }, (_, i) => menu('m' + (i + 1), 'B' + i))))
    expect(all('Add menu')).toHaveLength(0)
    expect(all('Duplicate A')).toHaveLength(0)
    expect(all('Add meal')).toHaveLength(0)
  })

  it('never sends an empty name: the error shows and the name it had at focus comes back', async () => {
    await mount()
    const name = get('Meal name')
    type(name, 'B')
    expect(mealNames()).toEqual(['B'])
    type(name, '   ')
    expect(mealNames()).toEqual(['Breakfast'])   // at once, not on blur
    expect(name.value).toBe('   ')               // what is being typed stays
    expect(host.querySelector('[role="alert"]').textContent).toBe('Write a name of up to 40 characters.')
    blur(name)
    expect(name.value).toBe('Breakfast')
    expect(host.querySelector('[role="alert"]')).toBeNull()
    type(get('Menu name'), '')
    expect(names()).toEqual(['Training'])
  })

  it('keeps a half-typed name with its own meal across a move and a removal', async () => {
    await mount(planOf(menu('m1', 'A', [meal('a', 'One'), meal('b', 'Two'), meal('c', 'Three')])))
    const second = all('Meal name')[1]
    type(second, '')
    await click('Move Two up')
    expect(mealNames()).toEqual(['Two', 'One', 'Three'])
    expect(all('Meal name').map(i => i.value)).toEqual(['', 'One', 'Three'])   // still the one being typed
    blur(second)
    expect(all('Meal name').map(i => i.value)).toEqual(['Two', 'One', 'Three'])
    type(all('Meal name')[2], '')
    await click('Delete One')
    expect(all('Meal name').map(i => i.value)).toEqual(['Two', ''])
    expect(mealNames()).toEqual(['Two', 'Three'])
  })

  it('asks before deleting a meal or a menu that holds more than its name', async () => {
    const timed = { ...meal('b', 'Timed'), time: '08:00' }
    const noted = { ...meal('c', 'Noted'), note: 'no sugar' }
    await mount(planOf(menu('m1', 'A', [timed, noted]), menu('m2', 'B', [meal('d', 'Empty')])))
    for (const name of ['Timed', 'Noted']) {
      await click('Delete ' + name)
      expect(sheet().textContent).toContain('Delete ' + name + '?')
      expect(sheet().textContent).toContain('What it holds is deleted too.')
      act(() => { useUI.setState({ sheets: [] }) }); await settle()
    }
    expect(mealNames()).toEqual(['Timed', 'Noted'])
    await click('B')
    await click('Delete B')   // a meal with nothing in it is still content of the menu
    expect(names()).toEqual(['A', 'B'])
    await click('Delete', sheet())
    expect(names()).toEqual(['A'])
  })

  it('writes the plan note, the meal time and the meal note', async () => {
    await mount()
    type(get('Plan note'), 'Drink water')
    type(get('Meal time'), '07:30')
    type(get('Meal note'), 'No sugar')
    expect(plan.note).toBe('Drink water')
    expect(plan.menus[0].meals[0]).toMatchObject({ time: '07:30', note: 'No sugar' })
    type(get('Meal time'), '')
    expect(plan.menus[0].meals[0].time).toBeNull()
  })
})

describe('the goal of a menu', () => {
  const goal = (n = 0) => plan.menus[n].goal
  const empty = () => planOf(menu('m1', 'A'), menu('m2', 'B'))

  it('keeps what is typed, 0 included, and drops the key with the last field', async () => {
    await mount()
    type(get('Calorie goal (kcal)'), '2000')
    expect(goal().kcal).toBe(2000)
    type(get('Water goal (ml)'), '0')
    expect(goal()).toEqual({ kcal: 2000, water: 0 })
    type(get('Water goal (ml)'), '')
    type(get('Calorie goal (kcal)'), '20001')
    expect(goal()).toEqual({ kcal: 2000 })
    blur(get('Calorie goal (kcal)'))
    type(get('Calorie goal (kcal)'), '')
    expect('goal' in plan.menus[0]).toBe(false)
  })

  it('reads a point between groups of three as thousands, but not in %, and shows what it understood', async () => {
    await mount(empty())
    const kcal = get('Calorie goal (kcal)')
    type(kcal, '2.000')
    expect(goal()).toEqual({ kcal: 2000 })
    expect(host.textContent).toContain('= 2000 kcal')
    type(kcal, '25.000')
    expect(kcal.getAttribute('aria-invalid')).toBe('true')
    type(kcal, '2.000')
    blur(kcal)
    type(get('Protein goal (g)'), '1,500')
    expect(goal().p).toBe(1500)
    expect(host.textContent).toContain('= 1500 g')
    type(get('Water goal (ml)'), '2.500')
    expect(goal().water).toBe(2500)
    await click('%')
    type(get('Protein goal (%)'), '30.000')
    expect(goal().p).toBe(150)
    expect(host.textContent).toContain('= 30 %')
  })

  it('gives back a stored goal with three decimals as it was, not as thousands', async () => {
    await mount(planOf({ ...menu('m1', 'A'), goal: { p: 82.375 } }))
    type(get('Protein goal (g)'), 'x')
    expect(goal()).toEqual({ p: 82.375 })
  })

  it('suggests the rounded sums of the menu, and nothing for water', async () => {
    await mount(planOf(menu('m1', 'A', [meal('a', 'Lunch', [food('Bread', { amount: 125 })])])))
    expect(get('Protein goal (g)').placeholder).toBe('13')
    expect(get('Calorie goal (kcal)').placeholder).toBe('125')
    expect(get('Water goal (ml)').placeholder).toBe('')
  })

  it('comes before the sum that stays in view over the meals', async () => {
    await mount()
    const sum = host.querySelector('[data-day-total]')
    expect(get('Water goal (ml)').compareDocumentPosition(sum) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(sum.compareDocumentPosition(get('Meal name')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('takes a macro as % of the calories, kept in grams, and only when there are calories', async () => {
    await mount(empty())
    expect(get('%').disabled).toBe(true)
    type(get('Calorie goal (kcal)'), '2000')
    await click('%')
    type(get('Protein goal (%)'), '30')
    expect(goal().p).toBe(150)
    type(get('Fat goal (%)'), '30')
    expect(goal().f).toBe(67)
    type(get('Calorie goal (kcal)'), '')
    expect(get('Protein goal (g)').value).toBe('150')
    expect(get('%').disabled).toBe(true)
  })

  it('never carries a half typed value to another menu or into %', async () => {
    await mount(empty())
    type(get('Calorie goal (kcal)'), '2000')
    type(get('Protein goal (g)'), '100')
    await click('%')
    expect(get('Protein goal (%)').value).toBe('20')
    type(get('Calorie goal (kcal)'), '2000.0')   // still being typed at the switch
    await click('B')
    expect(get('Calorie goal (kcal)').value).toBe('')
    expect(goal(1)).toBeUndefined()
  })

  it('asks before deleting a menu that only holds a goal', async () => {
    await mount(planOf(menu('m1', 'A'), { ...menu('m2', 'B'), goal: { kcal: 1800 } }))
    await click('B')
    await click('Delete B')
    expect(names()).toEqual(['A', 'B'])
    await click('Delete', sheet())
    expect(names()).toEqual(['A'])
  })
})

describe('items', () => {
  it('adds two foods from one open picker, then free text, with live totals', async () => {
    await mount(planOf(menu('m1', 'A', [meal('a', 'Lunch')])))
    await click('Add item')
    await click(sheet().querySelector('[data-food="taco:1"]'))
    await click('Add', sheet())
    await click(sheet().querySelector('[data-food="taco:2"]'))
    type(get('Amount (g)', sheet()), '50')
    await click('Add', sheet())
    expect(items().map(i => [i.name, i.amount])).toEqual([['Arroz, integral, cozido', 100], ['Feijão, carioca, cozido', 50]])
    expect(sheet().textContent).toContain('Food composition table: TACO, 4ª edição, NEPA/UNICAMP')
    await click('Free text', sheet())
    await click('Add', sheet())
    expect(items()).toHaveLength(2)   // no text yet
    type(get('Text', sheet()), 'Salad')
    await click('Add', sheet())
    expect(items()[2]).toEqual({ text: 'Salad' })
    expect(host.textContent).toContain('162 kcal')
    expect(host.textContent).toContain('Does not include items without values.')
  })

  it('moves and removes items', async () => {
    await mount(planOf(menu('m1', 'A', [meal('a', 'Lunch', [food('One'), food('Two')])])))
    await click('Move Two up')
    expect(items().map(i => i.name)).toEqual(['Two', 'One'])
    await click('Move Two down')
    await click('Delete One')
    expect(items().map(i => i.name)).toEqual(['Two'])
  })

  it('has no add button on a full meal', async () => {
    await mount(planOf(menu('m1', 'A', [meal('a', 'Lunch', Array.from({ length: 30 }, (_, i) => food('F' + i)))])))
    expect(all('Add item')).toHaveLength(0)
  })

  it('refuses the 31st item from a picker left open', async () => {
    await mount(planOf(menu('m1', 'A', [meal('a', 'Lunch', Array.from({ length: 29 }, (_, i) => food('F' + i)))])))
    await click('Add item')
    for (let i = 0; i < 2; i++) { await click(sheet().querySelector('[data-food="taco:1"]')); await click('Add', sheet()) }
    expect(items()).toHaveLength(30)
    expect(toast).toHaveBeenLastCalledWith('No room for more here.')
  })

  it('refuses what would make the plan larger than the server takes, counted in bytes', async () => {
    // about 90 KB a menu: two fit in 256 KB, a third does not (half that if counted in characters)
    const meals = k => Array.from({ length: 12 }, (_, i) => meal(k + i, 'M' + i, Array.from({ length: 30 }, () => ({ text: 'é'.repeat(120) }))))
    await mount(planOf(menu('m1', 'A', meals('a')), menu('m2', 'B', meals('b'))))
    await click('Duplicate A')
    expect(toast).toHaveBeenLastCalledWith('This plan is too big. Shorten notes or delete items.')
    expect(names()).toEqual(['A', 'B'])
    expect(seen).toHaveLength(0)
  })
})

describe('what a sheet must not do', () => {
  it('keeps the last menu when a removal asked earlier is confirmed after the plan changed', async () => {
    const a = menu('m1', 'A', [meal('a', 'Lunch', [food('Bread')])])
    await mount(planOf(a, menu('m2', 'B')))
    await click('Delete A')
    swap(planOf(a))
    await click('Delete', sheet())
    expect(seen).toHaveLength(0)
    expect(names()).toEqual(['A'])
  })

  const press = async () => {
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    act(() => { get('Add', sheet()).dispatchEvent(down) })
    expect(down.defaultPrevented).toBe(true)   // the field keeps focus, so its error stays
    await click('Add', sheet())
  }

  it('adds nothing while a field of the picker shows an error', async () => {
    await mount()
    await click('Add item')
    await click(sheet().querySelector('[data-food="taco:1"]'))
    for (const bad of ['0', '6000', 'abc', '']) {
      type(get('Amount (g)', sheet()), bad)
      await press()
    }
    await click('Back', sheet())
    await click('Free text', sheet())
    type(get('Text', sheet()), 'Salad')
    type(get('Text', sheet()), '')
    await press()
    expect(seen).toHaveLength(0)
    expect(toast).not.toHaveBeenCalled()
  })

  it('says the plan changed instead of editing an item that is gone', async () => {
    await mount()
    await click('Edit Bread')
    swap(planOf())
    type(get('Amount (g)', sheet()), '50')
    expect(seen).toHaveLength(0)
    expect(toast).toHaveBeenLastCalledWith('The meal plan changed somewhere else')
    expect(sheet().textContent).toContain('100 g')
  })

  it('does not report as added what had no meal left to go into', async () => {
    await mount()
    await click('Add item')
    swap(planOf(menu('m1', 'Training')))
    await click(sheet().querySelector('[data-food="taco:1"]'))
    await click('Add', sheet())
    expect(seen).toHaveLength(0)
    expect(toast.mock.calls).toEqual([['The meal plan changed somewhere else']])
  })
})

describe('editing an item', () => {
  const withSubs = () => planOf(menu('m1', 'A', [meal('a', 'Lunch', [food('Bread', { subs: [food('Tapioca', { amount: 45 })] })])]))
  const open = async () => { await click('Edit Bread'); return get('Amount (g)', sheet()) }

  it('never sends an empty, zero, too large or unreadable amount', async () => {
    await mount()
    const amount = await open()
    for (const bad of ['', '0', 'abc', '5001']) {
      type(amount, bad)
      expect(sheet().querySelector('[role="alert"]')).toBeTruthy()
    }
    expect(seen).toHaveLength(0)
    blur(amount)
    expect(amount.value).toBe('100')
  })

  const egg = () => planOf(menu('m1', 'A', [meal('a', 'Lunch', [food('Egg', { amount: 150, measure: { name: 'egg', grams: 50, count: 3 } })])]))
  const press = async label => {
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    act(() => { get(label, sheet()).dispatchEvent(down) })
    expect(down.defaultPrevented).toBe(true)   // the field keeps focus, so its error stays
    await click(label, sheet())
  }

  it('half typed as "1/2" keeps the three units it had, and Done waits for the error to go', async () => {
    await mount(egg())
    await click('Edit Egg')
    const count = get('How many', sheet())
    type(count, '1')
    type(count, '1/')
    type(count, '1/2')
    expect(items()[0]).toMatchObject({ amount: 150, measure: { count: 3 } })
    expect(count.value).toBe('1/2')
    await press('Done')
    expect(useUI.getState().sheets).toHaveLength(1)
    blur(count)
    expect(count.value).toBe('3')
    await press('Done')
    expect(useUI.getState().sheets).toHaveLength(0)
  })

  it('typed up to 6000 keeps the 100 g it had, closed without a blur', async () => {
    await mount()
    const amount = await open()
    for (const text of ['6', '60', '600', '6000']) type(amount, text)
    act(() => { useUI.setState({ sheets: [] }) }); await settle()   // the backdrop or the back gesture
    expect(items()[0].amount).toBe(100)
  })

  it('names both limits of a count', async () => {
    await mount(planOf(menu('m1', 'A', [meal('a', 'Lunch', [food('Salt', { amount: 1, measure: { name: 'pinch', grams: 1, count: 1 } })])])))
    await click('Edit Salt')
    type(get('How many', sheet()), '1001')
    expect(sheet().querySelector('[role="alert"]').textContent).toBe('The count must be above 0, at most 1000 and at most 5000 g in all.')
    expect(items()[0].measure.count).toBe(1)
  })

  it('never gives back a value from before the plan was swapped under the field', async () => {
    await mount()
    const name = get('Meal name')
    type(name, 'Brunch')
    swap(planOf(menu('m1', 'Training', [meal('a', 'Supper', [food('Bread')])])))   // a restore, same ids
    type(name, 'Dinner')
    type(name, '')
    expect(mealNames()).toEqual(['Supper'])
  })

  it('reads a comma, shows what it understood, and applies one edit after another, subs kept', async () => {
    await mount(withSubs())
    const amount = await open()
    type(amount, '12,5')
    expect(items()[0].amount).toBe(12.5)
    expect(sheet().textContent).toContain('= 12.5 g')
    type(amount, '1.500')
    expect(items()[0].amount).toBe(1.5)
    expect(sheet().textContent).toContain('= 1.5 g')
    type(amount, '80')
    expect(items()[0].amount).toBe(80)
    expect(items()[0].subs.map(s => s.name)).toEqual(['Tapioca'])
  })

  it('edits a substitution twice without touching the main item, and removes it', async () => {
    await mount(withSubs())
    await click('Edit Tapioca')
    type(get('Amount (g)', sheet()), '30')
    type(get('Amount (g)', sheet()), '60')
    expect(items()[0].subs).toEqual([food('Tapioca', { amount: 60 })])
    expect(items()[0].amount).toBe(100)
    await click('Done', sheet())
    await click('Delete Tapioca')
    expect(items()[0].subs).toEqual([])
  })

  it('adds substitutions that never count in the total, up to 5, without subs of their own', async () => {
    await mount()
    const total = () => host.querySelector('[data-day-total]').textContent
    const before = total()
    await click('Add substitution')
    for (let i = 0; i < 5; i++) { await click(sheet().querySelector('[data-food="taco:1"]')); await click('Add', sheet()) }
    await click('Free text', sheet())
    type(get('Text', sheet()), 'Fruit')
    await click('Add', sheet())
    expect(toast).toHaveBeenLastCalledWith('No room for more here.')
    expect(items()[0].subs).toHaveLength(5)
    expect(items()[0].subs.every(s => !('subs' in s))).toBe(true)
    expect(total()).toBe(before)
    expect(all('Add substitution')).toHaveLength(0)
  })

  it('edits a free text and its optional values', async () => {
    await mount(planOf(menu('m1', 'A', [meal('a', 'Lunch', [{ text: 'Salad' }])])))
    await click('Edit Salad')
    const text = get('Text', sheet())
    type(text, '')
    type(get('Calories', sheet()), '50,5')
    type(get('Protein (g)', sheet()), '2')
    expect(items()[0]).toEqual({ text: 'Salad', kcal: 50.5, p: 2 })
    type(get('Calories', sheet()), 'x')
    expect(items()[0].kcal).toBe(50.5)
    type(get('Calories', sheet()), '')
    expect(items()[0]).toEqual({ text: 'Salad', p: 2 })
  })
})

describe('household measures', () => {
  const spoon = { name: 'spoon', grams: 25 }

  it('saves a measure on the document as it is then, and counts in it', async () => {
    await mount()
    await click('Edit Bread')
    // another device wrote in between: the change is applied to what it wrote
    h.doc = { _rev: 2, foods: [], measures: { 'taco:9': [{ name: 'cup', grams: 200 }] } }
    type(get('Measure name', sheet()), ' spoon ')
    type(get('Weight of one (g)', sheet()), '25')
    await click('Add measure', sheet())
    expect(h.doc.measures['taco:9']).toEqual([{ name: 'cup', grams: 200 }, spoon])
    await click('spoon (25 g)', sheet())
    expect(items()[0]).toMatchObject({ amount: 25, measure: { ...spoon, count: 1 } })
    type(get('How many', sheet()), '2,5')
    expect(items()[0]).toMatchObject({ amount: 62.5, measure: { ...spoon, count: 2.5 } })
    blur(get('How many', sheet()))
    type(get('How many', sheet()), '201')   // 201 spoons are more than 5000 g
    expect(items()[0].amount).toBe(62.5)
    await click('Delete spoon', sheet())
    expect(h.doc.measures['taco:9']).toEqual([{ name: 'cup', grams: 200 }])
    expect(items()[0].measure).toEqual({ ...spoon, count: 2.5 })   // the item is a copy
    await click('g', sheet())
    expect(items()[0]).toEqual(food('Bread', { amount: 62.5 }))
  })

  it('does not save a measure without a name or a weight, and says why the server refused one', async () => {
    await mount()
    await click('Edit Bread')
    type(get('Measure name', sheet()), 'cup')
    await click('Add measure', sheet())
    expect(sheet().querySelector('[role="alert"]').textContent).toBe('Give the measure a name and a weight above 0.')
    expect(h.doc.measures).toEqual({})
    type(get('Weight of one (g)', sheet()), '200')
    h.change = async () => { throw Object.assign(new Error('x'), { status: 400, data: { code: 'too-many-measures' } }) }
    await click('Add measure', sheet())
    expect(sheet().querySelector('[role="alert"]').textContent).toBe('Too many foods have measures. Delete some to add more.')
  })
})

describe('the food bank', () => {
  const own = { id: 'own:a', name: 'Whey', unit: 'g', per100: { kcal: 400, p: 80, c: 8, f: 6, fib: 0 } }
  const found = () => [...sheet().querySelectorAll('[data-food]')].map(b => b.dataset.food)
  const fill = (name, values) => { type(get('Food name', sheet()), name); for (const [label, v] of Object.entries(values)) type(get(label, sheet()), v) }

  it('searches own foods first, without accents', async () => {
    h.doc.foods = [own]
    await mount()
    await click('Add item')
    expect(found()).toEqual(['own:a', 'taco:1', 'taco:2'])
    type(get('Search foods', sheet()), 'cozido feijao')
    expect(found()).toEqual(['taco:2'])
    type(get('Search foods', sheet()), 'zzz')
    expect(sheet().textContent).toContain('Nothing found')
  })

  it('creates a food from its label, under the same id if the change is applied again', async () => {
    const ids = []
    h.change = async fn => { ids.push(fn(h.doc).foods.at(-1).id); h.doc = fn(h.doc); ids.push(h.doc.foods.at(-1).id); return h.doc }
    await mount()
    await click('Add item')
    await click('New food', sheet())
    await click('Save', sheet())
    expect(sheet().querySelector('[role="alert"]')).toBeTruthy()
    expect(ids).toEqual([])
    fill('Leite integral', { 'Portion size (g)': '200', Calories: '123', 'Protein (g)': '6,4', 'Carbohydrate (g)': '9,6', 'Fat (g)': '6,6' })
    await click('ml', sheet())
    expect(sheet().textContent).toContain('61.5 kcal')
    await click('Save', sheet())
    expect(new Set(ids).size).toBe(1)
    expect(ids[0]).toMatch(/^own:[\w-]+$/)
    expect(h.doc.foods).toEqual([{ id: ids[0], name: 'Leite integral', unit: 'ml', per100: { kcal: 61.5, p: 3.2, c: 4.8, f: 3.3, fib: 0 } }])
    expect(found()[0]).toBe(ids[0])
  })

  it('edits a food and deletes it after asking, leaving the plan alone', async () => {
    h.doc = { _rev: 1, foods: [own], measures: { 'own:a': [{ name: 'scoop', grams: 30 }] } }
    await mount()
    await click('Add item')
    await click(sheet().querySelector('[data-food="own:a"]'))
    await click('Add', sheet())
    await click('Edit Whey', sheet())
    fill('Whey 2', { Calories: '410' })
    await click('Save', sheet())
    expect(h.doc.foods).toEqual([{ ...own, name: 'Whey 2', per100: { ...own.per100, kcal: 410 } }])
    await click('Delete Whey 2', sheet())
    expect(h.doc.foods).toHaveLength(1)
    await click('Delete', sheet())
    expect(h.doc).toMatchObject({ foods: [], measures: {} })
    expect(found()).toEqual(['taco:1', 'taco:2'])
    expect(items()[1]).toMatchObject({ name: 'Whey', per100: own.per100 })
  })

  it('says in words why the server refused a food', async () => {
    h.change = async () => { throw Object.assign(new Error('x'), { status: 400, data: { code: 'too-big' } }) }
    await mount()
    await click('Add item')
    await click('New food', sheet())
    fill('A', { 'Portion size (g)': '100', Calories: '1', 'Protein (g)': '1', 'Carbohydrate (g)': '1', 'Fat (g)': '1' })
    await click('Save', sheet())
    expect(sheet().querySelector('[role="alert"]').textContent).toBe('Your food bank is full. Delete foods or measures you no longer use.')
  })

  it('works with own foods while the table fails to load, and retries', async () => {
    h.tacoFails = true
    h.doc.foods = [own]
    await mount()
    await click('Add item')
    expect(found()).toEqual(['own:a'])
    expect(sheet().textContent).toContain('Could not load the food table.')
    h.tacoFails = false
    await click('Try again', sheet())
    expect(found()).toEqual(['own:a', 'taco:1', 'taco:2'])
  })

  it('works with the table while the own foods fail to load, and retries', async () => {
    h.foodsFail = true
    h.doc.foods = [own]
    await mount()
    await click('Add item')
    expect(found()).toEqual(['taco:1', 'taco:2'])
    expect(sheet().textContent).toContain('Could not load your foods.')
    h.foodsFail = false
    await click('Try again', sheet())
    expect(found()).toEqual(['own:a', 'taco:1', 'taco:2'])
  })

  it('closes on another account, and a change still out writes nothing there', async () => {
    let apply
    h.change = fn => new Promise((resolve, reject) => { apply = () => { try { resolve(h.doc = fn(h.doc)) } catch (e) { reject(e) } } })
    await mount()
    await click('Add item')
    await click('New food', sheet())
    fill('A', { 'Portion size (g)': '100', Calories: '1', 'Protein (g)': '1', 'Carbohydrate (g)': '1', 'Fat (g)': '1' })
    await click('Save', sheet())
    act(() => { useStore.setState({ user: { id: 'u2' } }) }); await settle()
    expect(useUI.getState().sheets).toEqual([])
    act(() => apply()); await settle()
    expect(h.doc.foods).toEqual([])
  })
})
