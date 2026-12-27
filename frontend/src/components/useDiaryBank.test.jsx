// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DIARY_LIMITS, checkChange } from '../../../api/diary.js'

/* The food sheets of the trainer's plan editor, serving the student: their own foods are changes of
   the diary, and the trainer's food bank is never asked. */
vi.mock('../lib/trainer-api.js', () => ({
  getFoods: vi.fn(), changeFoods: vi.fn(),
  myDiary: vi.fn(async () => ({ months: [] })), myDiaryMonth: vi.fn(), putDiary: vi.fn(async () => ({ results: [] })),
}))
vi.mock('../lib/taco-data.js', () => ({
  TACO: [
    { id: 'taco:1', name: 'Arroz', per100: { kcal: 124, p: 2.6, c: 25.8, f: 1, fib: 2.7 } },
    { id: 'taco:2', name: 'Feijão', per100: { kcal: 76, p: 4.8, c: 13.6, f: 0.5, fib: 8.5 } },
  ],
}))

const { changeFoods, getFoods, myDiary } = await import('../lib/trainer-api.js')
const { default: useDiaryBank, DIARY_FOODS } = await import('./useDiaryBank.jsx')
const { default: FoodPickerSheet } = await import('./FoodPickerSheet.jsx')
const { default: DietItemSheet } = await import('./DietItemSheet.jsx')
const { default: Modals } = await import('./Modals.jsx')
const { diarySession } = await import('../lib/diary-session.js')
const { useUI } = await import('../store/useUI.js')
const { useStore } = await import('../store/useStore.js')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const per100 = { kcal: 100, p: 10, c: 20, f: 5, fib: 1 }
const food = (id, name) => ({ id, name, unit: 'g', per100 })
const change = (id, name) => ({ kind: 'food', id, at: 1, food: food(id, name) })
const answer = (measures = {}) => ({ months: [], foods: { foods: {}, measures } })
const spoon = { name: 'spoon', grams: 25 }, cup = { name: 'cup', grams: 80 }
const offline = () => myDiary.mockRejectedValue(new TypeError('network'))

let root, host, uid, n = 0
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const open = async render => { act(() => { useUI.getState().openSheet(render) }); await settle(); await settle() }
const picker = props => open(close => <FoodPickerSheet close={close} onAdd={() => true} useBank={useDiaryBank(uid)} {...props} />)

const all = label => [...host.querySelectorAll('button, input')]
  .filter(el => el.getAttribute('aria-label') === label || (el.tagName === 'BUTTON' && el.textContent === label))
const get = label => {
  const el = all(label).pop()
  if (!el) throw new Error('no control "' + label + '" in: ' + host.textContent)
  return el
}
const click = async label => { const el = get(label); act(() => { el.click() }); await settle(); await settle() }
const type = (label, value) => act(() => {
  const el = get(label)
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const newFood = async name => {
  await click('New food')
  type('Food name', name)
  for (const label of ['Portion size (g)', 'Calories', 'Protein (g)', 'Carbohydrate (g)', 'Fat (g)']) type(label, '100')
  await click('Save')
}
const queued = () => Object.values(diarySession(uid).getState().queue)
const shown = () => [...host.querySelectorAll('[data-food]')].map(el => el.dataset.food)

beforeEach(() => {
  uid = 'student' + ++n   // a session is kept per account
  vi.clearAllMocks()
  localStorage.setItem('gym_owner', uid)   // or the session asks the server nothing
  myDiary.mockImplementation(async () => answer())
  useUI.setState({ sheets: [], toast: vi.fn() })
  useStore.setState({ user: { id: uid } })
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
  act(() => root.render(<Modals />))
})
afterEach(async () => {
  act(() => { useUI.setState({ sheets: [] }) }); await settle()
  act(() => root.unmount()); host.remove()
  // nothing on the student's side asks the trainer's food bank, and the server takes every change
  expect(getFoods).not.toHaveBeenCalled()
  expect(changeFoods).not.toHaveBeenCalled()
  for (const c of queued()) expect(checkChange(c, Date.now())).toBeNull()
})

describe("the student's own foods", () => {
  it('a food made in the picker is a change of the diary', async () => {
    await picker()
    await newFood('Tapioca')
    expect(queued()).toEqual([{ kind: 'food', id: expect.stringMatching(/^own:/), at: expect.any(Number), food: expect.objectContaining({ name: 'Tapioca' }) }])
    expect(host.textContent).toContain('Tapioca')
    expect(all('Edit Tapioca')).toHaveLength(1)
  })

  it('shows the foods it is given first, each once, an own one with its buttons', async () => {
    await diarySession(uid).write([change('own:a', 'Cuscuz'), change('own:b', 'Aveia')])
    await picker({ first: [food('taco:2', 'Feijão'), food('own:a', 'Cuscuz antigo'), food('taco:2', 'Feijão'), food('plan:1', 'Iogurte')] })
    expect(shown()).toEqual(['taco:2', 'own:a', 'plan:1', 'own:b', 'taco:1'])
    expect(all('Edit Cuscuz')).toHaveLength(1)
    expect(host.textContent).not.toContain('Cuscuz antigo')
    expect(all('Edit Iogurte')).toHaveLength(0)
  })

  it('takes no 201st food, and still edits and deletes above the limit', async () => {
    await diarySession(uid).write(Array.from({ length: 200 }, (_, i) => change('own:' + i, 'Food ' + i)))
    await picker()
    await newFood('One more')
    expect(host.textContent).toContain('You can keep up to 200 foods of your own.')
    expect(queued()).toHaveLength(200)

    // two devices may join above it
    act(() => { useUI.setState({ sheets: [] }) })
    await act(() => diarySession(uid).write([change('own:200', 'Food 200')]))
    await picker()
    await click('Edit Food 0')
    type('Food name', 'Food zero')
    await click('Save')
    await click('Delete Food 1')
    await click('Delete')
    expect(queued().find(c => c.id === 'own:0').food.name).toBe('Food zero')
    expect(queued().find(c => c.id === 'own:1').food).toBeNull()
  })

  it('measures from the item sheet are kept in the diary, and leave with the food', async () => {
    await diarySession(uid).write([change('own:a', 'Cuscuz')])
    const item = { food: 'own:a', name: 'Cuscuz', unit: 'g', per100, amount: 100 }
    await open(close => <DietItemSheet item={item} close={close} onChange={() => true} useBank={useDiaryBank(uid)} />)
    type('Measure name', 'cup')
    type('Weight of one (g)', '80')
    await click('Add measure')
    expect(queued().find(c => c.kind === 'measures')).toMatchObject({ food: 'own:a', list: [{ name: 'cup', grams: 80 }] })

    act(() => { useUI.setState({ sheets: [] }) })
    await picker()
    await click('Delete Cuscuz')
    await click('Delete')
    expect(queued().map(c => [c.kind, c.food ?? null, c.list ?? null])).toEqual([['food', null, null], ['measures', 'own:a', []]])
  })

  const item = { food: 'taco:1', name: 'Arroz', unit: 'g', per100, amount: 100 }
  const itemSheet = () => open(close => <DietItemSheet item={item} close={close} onChange={() => true} useBank={useDiaryBank(uid)} />)
  const addCup = async () => { type('Measure name', 'cup'); type('Weight of one (g)', '80'); await click('Add measure') }

  it('no measure is written while the server has not answered, then what it has is kept', async () => {
    let arrive
    const out = new Promise(r => { arrive = r })
    myDiary.mockImplementation(async () => { await out; return answer({ 'taco:1': { at: 1, list: [spoon] } }) })
    await itemSheet()
    await addCup()
    expect(queued()).toEqual([])
    await act(async () => arrive())
    await settle(); await settle()
    expect(queued()).toEqual([expect.objectContaining({ kind: 'measures', food: 'taco:1', list: [spoon, cup] })])
  })

  it('a failed read says so, refuses the measure, and the retry brings the stored ones', async () => {
    offline()
    await itemSheet()
    expect(host.textContent).toContain('Could not load your foods.')
    await addCup()
    expect(queued()).toEqual([])
    expect(host.textContent).toContain('Could not save. Try again.')

    myDiary.mockImplementation(async () => answer({ 'taco:1': { at: 1, list: [spoon] } }))
    await click('Try again')
    expect(host.textContent).not.toContain('Could not load your foods.')
    expect(host.textContent).toContain('spoon (25 g)')
    await click('Add measure')
    expect(queued()).toEqual([expect.objectContaining({ list: [spoon, cup] })])
  })

  it('with the bank unread a food is still picked, and a new one made and shown', async () => {
    offline()
    const onAdd = vi.fn()
    await picker({ onAdd })
    act(() => { host.querySelector('[data-food="taco:1"]').click() })
    await click('Add')
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ food: 'taco:1', amount: 100 }))
    await newFood('Tapioca')
    expect(queued().map(c => c.food.name)).toEqual(['Tapioca'])
    expect(all('Edit Tapioca')).toHaveLength(1)
  })

  it('counts the limit as the server does', () => expect(DIARY_FOODS).toBe(DIARY_LIMITS.foods))
})
