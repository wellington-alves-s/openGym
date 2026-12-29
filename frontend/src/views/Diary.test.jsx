// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyToFoods, applyToMonth, checkChange } from '../../../api/diary.js'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { foodItem, textItem } from '../lib/diet.js'
import { clearDietCache, writeDietCache } from '../lib/diet-cache.js'
import { diarySession } from '../lib/diary-session.js'
import { myDiary, myDiaryMonth, putDiary } from '../lib/trainer-api.js'
import Modals from '../components/Modals.jsx'
import DiaryCard from '../components/DiaryCard.jsx'
import DiarySync from '../components/DiarySync.jsx'
import { DeleteAccountRow } from '../components/DeleteAccount.jsx'
import Diet from './Diet.jsx'
import Home from './Home.jsx'

const nav = vi.fn()
let location = { state: null, search: '' }
vi.mock('react-router-dom', () => ({ useNavigate: () => nav, useLocation: () => location }))
vi.mock('../lib/billing-api.js', () => ({ myInvoices: vi.fn(async () => ({ invoices: [] })) }))
vi.mock('../lib/forms-api.js', () => ({ myForms: vi.fn(async () => []), exportMyForms: vi.fn() }))
vi.mock('../sheets.jsx', () => ({
  starterPlanSheet: vi.fn(), bwSheet: vi.fn(), goalSheet: vi.fn(), dayOverrideSheet: vi.fn(),
  calendarSheet: vi.fn(), startFlow: vi.fn(), bwDeltaColor: () => '', weighInsSheet: vi.fn(), confirmSheet: vi.fn(),
}))
vi.mock('../lib/trainer-api.js', () => ({ getFoods: vi.fn(), changeFoods: vi.fn(), myDiary: vi.fn(), myDiaryMonth: vi.fn(), putDiary: vi.fn() }))
vi.mock('../lib/taco-data.js', () => ({ TACO: [{ id: 'taco:1', name: 'Arroz', per100: { kcal: 124, p: 2.6, c: 25.8, f: 1, fib: 2.7 } }] }))
// no IndexedDB, as in a private window
vi.mock('../lib/diary-db.js', async importOriginal => {
  const real = await importOriginal()
  return { openDiaryDb: () => real.openDiaryDb({ idb: null }) }
})
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const food = (name, kcal) => ({ id: name, name, per100: { kcal, p: 10, c: 20, f: 5, fib: 2 } })
const bread = foodItem(food('Bread', 200), { amount: 100 })
const tapioca = foodItem(food('Tapioca', 300), { amount: 50 })
const plan = () => ({
  until: '2999-01-01', note: '',
  menus: [
    { id: 'a', name: 'Training day', meals: [
      { id: 'm1', name: 'Breakfast', time: '07:00', note: 'No sugar', items: [{ ...bread, subs: [tapioca] }, textItem('Black coffee')] },
      { id: 'm2', name: 'Lunch', time: null, note: '', items: [foodItem(food('Rice', 250), { amount: 200 })] },
    ] },
    { id: 'b', name: 'Rest day', meals: [{ id: 'm3', name: 'Dinner', time: null, note: '', items: [foodItem(food('Soup', 50), { amount: 300 })] }] },
  ],
})
const AT = new Date(2026, 11, 20, 12).getTime()
const TODAY = '2026-12-27'

let host, root, uid, n = 0
const settle = () => act(async () => { for (let i = 0; i < 3; i++) await new Promise(r => setTimeout(r, 0)) })
const render = async el => { await act(async () => root.render(<>{el}<Modals /></>)); await settle() }
const keep = () => writeDietCache(uid, { v: 1, at: AT, note: '', plan: plan() })
const signIn = (over = {}) => useStore.setState({ S: structuredClone(DEF), user: { id: uid, name: 'Ana', role: 'student', trainer: { name: 'Rui' }, ...over } })
const open = async () => { keep(); await render(<Diet />) }

const meal = slot => host.querySelector(`[data-slot="${slot}"]`)
const sheet = () => [...host.querySelectorAll('.sheet')].pop()
const find = (scope, label) => [...scope.querySelectorAll('button')]
  .filter(b => b.textContent.trim() === label || b.getAttribute('aria-label') === label).pop()
const tap = async (label, scope = host) => {
  const el = typeof label === 'string' ? find(scope, label) : label
  if (!el) throw new Error('no button "' + label + '" in: ' + scope.textContent)
  await act(async () => el.click())
  await settle()
}
const type = (label, value) => act(async () => {
  const el = [...host.querySelectorAll('input, textarea')].filter(e => e.getAttribute('aria-label') === label).pop()
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const state = () => diarySession(uid).getState()
const queued = () => Object.values(state().queue)
const entry = (slot, date = TODAY) => state().queue[`m|${date}|${slot}`]?.entry
const monthDoc = (date, meals) => ({ days: { [date]: { meals } }, plans: {} })
const logged = (name, items) => ({ at: 5, name, time: null, skipped: false, asPlanned: true, items, note: '' })

beforeEach(() => {
  uid = 'diarist' + ++n   // a session is kept per account
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 27, 12))
  location = { state: null, search: '' }
  window.scrollTo = vi.fn()
  localStorage.setItem('gym_owner', uid)   // or the session asks the server nothing
  myDiary.mockImplementation(async () => ({ months: [] }))
  myDiaryMonth.mockImplementation(async () => ({ days: {}, plans: {} }))
  putDiary.mockRejectedValue(Object.assign(new Error('down'), { status: 503 }))   // so the queue can be read
  useUI.setState({ sheets: [], toast: vi.fn() })
  signIn()
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(async () => {
  for (const c of queued()) expect(checkChange(c, Date.now())).toBeNull()   // the server takes everything
  act(() => { useUI.setState({ sheets: [] }) })
  act(() => root.unmount()); host.remove(); localStorage.clear()
  vi.useRealTimers()
})

describe('logging the plan', () => {
  it('one tap logs the meal as planned, with the day’s menu and no substitutions', async () => {
    await open()
    expect(host.textContent).toContain('Today')
    await tap('Ate as planned', meal('breakfast'))
    expect(queued().map(c => c.kind).sort()).toEqual(['day', 'meal'])
    expect(entry('breakfast')).toMatchObject({ name: 'Breakfast', time: '07:00', skipped: false, asPlanned: true, note: '' })
    expect(entry('breakfast').items).toEqual([bread, textItem('Black coffee')])
    expect(meal('breakfast').textContent).toContain('as planned')
    expect(meal('breakfast').textContent).toContain('Bread')
    expect(host.textContent).toContain('200 of 700 kcal')
    expect(host.textContent).toContain('Does not include items without values.')
  })

  it('skips a meal and unmarks it again', async () => {
    await open()
    await tap('Skip meal', meal('lunch'))
    expect(entry('lunch')).toMatchObject({ skipped: true, asPlanned: false, items: [] })
    expect(meal('lunch').textContent).toContain('Skipped')
    await tap('Unmark', meal('lunch'))
    expect(entry('lunch')).toEqual({ gone: true })
    expect(find(meal('lunch'), 'Ate as planned')).toBeTruthy()
  })

  it('offers the menus, and switching writes the day', async () => {
    await open()
    await tap('Rest day')
    expect(state().queue[`d|${TODAY}`].ref).toBe(`1:${AT}:b`)
    expect(meal('dinner')).toBeTruthy()
    expect(meal('lunch')).toBeNull()
  })

  it('writes to the date on screen after midnight, not to the new today', async () => {
    vi.setSystemTime(new Date(2026, 11, 27, 23, 59))
    await open()
    vi.setSystemTime(new Date(2026, 11, 28, 0, 1))
    await tap('Ate as planned', meal('breakfast'))
    expect(entry('breakfast', '2026-12-27')).toBeTruthy()
    expect(queued().every(c => c.date === '2026-12-27')).toBe(true)
  })

  it('resumed the next morning, stays on the date and no longer calls it today', async () => {
    keep()
    await render(<><DiarySync /><Diet /></>)   // as in the app
    expect(host.textContent).toContain('Today · ')
    const label = host.querySelector('.iconbtn + strong').textContent.replace('Today · ', '')
    vi.setSystemTime(new Date(2026, 11, 28, 8))
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await settle()
    expect(host.querySelector('.iconbtn + strong').textContent).toBe(label)
    await tap('Next day')
    expect(host.textContent).toContain('Today · ')
  })

  it('walks days up to tomorrow', async () => {
    await open()
    await tap('Next day')
    expect(find(host, 'Next day').disabled).toBe(true)
    await tap('Ate as planned', meal('breakfast'))
    expect(entry('breakfast', '2026-12-28')).toBeTruthy()
  })

  it('without a plan shows the five default meals, with no one-tap button and no target', async () => {
    await render(<Diet />)
    const names = [...host.querySelectorAll('[data-slot] strong')].map(el => el.textContent)
    expect(names).toEqual(['Breakfast', 'Morning snack', 'Lunch', 'Afternoon snack', 'Dinner'])
    expect(find(host, 'Ate as planned')).toBeUndefined()
    expect(host.textContent).toContain('0 kcal')
    expect(host.textContent).not.toContain(' of ')
  })
})

describe('a day that became past while the screen was open', () => {
  const pasta = foodItem(food('Pasta', 400), { amount: 100 })
  const v1 = `1:${AT}:a`
  // breakfast under the first plan, then a new one published the same day, then midnight with no redraw
  const overnight = async () => {
    vi.setSystemTime(new Date(2026, 11, 27, 23, 50))
    await open()
    await tap('Ate as planned', meal('breakfast'))
    const next = plan()
    next.menus[0].meals[1].items = [pasta]
    await act(async () => writeDietCache(uid, { v: 2, at: AT + 1, note: '', plan: next }))
    await settle()
    expect(meal('lunch').textContent).toContain('Plan: 400 kcal')
    vi.setSystemTime(new Date(2026, 11, 28, 0, 1))
  }

  it('a menu chip writes nothing over the day’s own copy, and the screen catches up', async () => {
    await overnight()
    const before = state().queue[`d|${TODAY}`]
    await tap('Rest day')
    expect(state().queue[`d|${TODAY}`]).toEqual(before)
    expect(before.ref).toBe(v1)
    expect(find(host, 'Training day').disabled).toBe(true)
    expect(find(host, 'Rest day')).toBeUndefined()
  })

  it('"Ate as planned" redraws instead of recording the newer plan, then records the day’s own', async () => {
    await overnight()
    await tap('Ate as planned', meal('lunch'))
    expect(entry('lunch')).toBeUndefined()
    expect(meal('lunch').textContent).toContain('Plan: 500 kcal')
    await tap('Ate as planned', meal('lunch'))
    expect(entry('lunch').items.map(i => i.name)).toEqual(['Rice'])
    expect(state().queue[`d|${TODAY}`].ref).toBe(v1)
  })
})

describe('the meal editor', () => {
  const needs = 'Add at least one item first'

  it('does not let a note be saved, and lost, with no item', async () => {
    await render(<Diet />)   // no plan: Lunch opens empty
    await tap('Edit', meal('lunch'))
    expect(sheet().textContent).not.toContain(needs)
    expect(find(sheet(), 'Save').disabled).toBe(false)
    await type('Only you see this note', 'skipped the gym')
    expect(sheet().textContent).toContain(needs)
    expect(find(sheet(), 'Save').disabled).toBe(true)
  })

  it('does not let a new extra meal be saved with no item', async () => {
    await open()
    await tap('Another meal')
    await type('Meal name', 'Supper')
    await tap('Add', sheet())
    expect(sheet().textContent).toContain(needs)
    expect(find(sheet(), 'Save').disabled).toBe(true)
  })

  it('swapping an item for its substitution keeps the meal as planned', async () => {
    await open()
    await tap('Edit', meal('breakfast'))
    await tap('Tapioca', sheet().querySelector('.chips'))
    await tap('Save', sheet())
    expect(entry('breakfast')).toMatchObject({ asPlanned: true })
    expect(entry('breakfast').items).toEqual([tapioca, textItem('Black coffee')])
    // reopened, the way back to the planned item is still there
    await tap('Edit', meal('breakfast'))
    expect(find(sheet().querySelector('.chips'), 'Tapioca').getAttribute('aria-pressed')).toBe('true')
    expect(find(sheet().querySelector('.chips'), 'Bread')).toBeTruthy()
  })

  it('changing a quantity or removing an item makes it a changed meal', async () => {
    await open()
    await tap('Edit', meal('breakfast'))
    await tap(sheet().querySelector('.item-open'))
    await type('Amount (g)', '150')
    await tap('Done', sheet())
    await tap('Save', sheet())
    expect(entry('breakfast')).toMatchObject({ asPlanned: false })
    expect(entry('breakfast').items[0].amount).toBe(150)
    expect(meal('breakfast').textContent).toContain('with changes')
  })

  it('saving with no item unmarks, and writes nothing for a meal never logged', async () => {
    await open()
    await tap('Edit', meal('breakfast'))
    await tap('Remove Black coffee', sheet())
    await tap('Remove Bread', sheet())
    await tap('Save', sheet())
    expect(queued()).toEqual([])   // nothing was logged, so there is nothing to unmark
    await tap('Ate as planned', meal('breakfast'))
    await tap('Edit', meal('breakfast'))
    await tap('Remove Black coffee', sheet())
    await tap('Remove Bread', sheet())
    await tap('Save', sheet())
    expect(entry('breakfast')).toEqual({ gone: true })
  })

  it('keeps the note, and a change of the note alone keeps the status', async () => {
    await open()
    await tap('Ate as planned', meal('lunch'))
    await tap('Edit', meal('lunch'))
    await type('Only you see this note', 'hungry')
    await tap('Save', sheet())
    expect(entry('lunch')).toMatchObject({ asPlanned: true, note: 'hungry' })
    expect(meal('lunch').textContent).toContain('hungry')
  })

  it('a note on a skipped meal keeps it skipped, and adding a food makes it a logged one', async () => {
    await open()
    await tap('Skip meal', meal('lunch'))
    await tap('Edit', meal('lunch'))
    expect(sheet().querySelectorAll('.item-open')).toHaveLength(0)   // not the plan's foods
    await type('Only you see this note', ' travelling ')
    expect(find(sheet(), 'Save').disabled).toBe(false)
    await tap('Save', sheet())
    expect(entry('lunch')).toMatchObject({ skipped: true, asPlanned: false, items: [], note: 'travelling' })
    expect(meal('lunch').textContent).toContain('travelling')
    await tap('Edit', meal('lunch'))
    await tap('Add item', sheet())
    await tap(sheet().querySelector('[data-food="taco:1"]'))
    await tap('Add', sheet())
    await act(async () => useUI.getState().closeSheet(useUI.getState().sheets.at(-1).id))
    await tap('Save', sheet())
    expect(entry('lunch')).toMatchObject({ skipped: false, asPlanned: false, note: 'travelling' })
  })

  it('a note typed on a logged meal is not dropped with its last item', async () => {
    await open()
    await tap('Ate as planned', meal('lunch'))
    await tap('Edit', meal('lunch'))
    await tap('Remove Rice', sheet())
    expect(find(sheet(), 'Save').disabled).toBe(false)   // nothing typed: saving unmarks
    await type('Only you see this note', 'hungry')
    expect(find(sheet(), 'Save').disabled).toBe(true)
    expect(sheet().textContent).toContain(needs)
  })

  it('adds a food, offering the plan’s foods first and no free text of it', async () => {
    await open()
    await tap('Edit', meal('lunch'))
    await tap('Add item', sheet())
    const listed = [...sheet().querySelectorAll('[data-food]')].map(el => el.dataset.food)
    expect(listed).toEqual(['Bread', 'Tapioca', 'Rice', 'Soup', 'taco:1'])
    await tap(sheet().querySelector('[data-food="taco:1"]'))
    await tap('Add', sheet())
    await act(async () => useUI.getState().closeSheet(useUI.getState().sheets.at(-1).id))
    await tap('Save', sheet())
    expect(entry('lunch').items.map(i => i.name)).toEqual(['Rice', 'Arroz'])
    expect(entry('lunch').asPlanned).toBe(false)
  })

  it('copies the same meal of another day, never as planned', async () => {
    myDiary.mockImplementation(async () => ({ months: ['2026-12'] }))
    myDiaryMonth.mockImplementation(async () => monthDoc('2026-12-26', { lunch: logged('Lunch', [foodItem(food('Rice', 250), { amount: 200 })]) }))
    await open()
    await tap('Edit', meal('lunch'))
    await tap('Copy from another day', sheet())   // yesterday is offered
    await tap('Save', sheet())
    expect(entry('lunch')).toMatchObject({ asPlanned: false })
    expect(entry('lunch').items.map(i => i.name)).toEqual(['Rice'])
  })

  it('copies without waiting for a month already read, and offers it to a meal named like an extra one', async () => {
    const menu = { id: 'a', name: 'Day', meals: [{ id: 'm1', name: 'X-Burger', time: null, note: '', items: [bread] }] }
    writeDietCache(uid, { v: 1, at: AT, note: '', plan: { until: null, note: '', menus: [menu] } })
    myDiaryMonth.mockImplementation(async () => monthDoc('2026-12-26', { 'x-burger': logged('X-Burger', [tapioca]) }))
    await render(<Diet />)
    await tap('Edit', meal('x-burger'))
    myDiaryMonth.mockImplementation(() => new Promise(() => {}))
    await tap('Copy from another day', sheet())
    await tap('Save', sheet())
    expect(entry('x-burger').items.map(i => i.name)).toEqual(['Tapioca'])
  })

  it('holds Save while the month to copy from is being read', async () => {
    await open()
    await tap('Edit', meal('lunch'))
    myDiaryMonth.mockImplementation(() => new Promise(() => {}))
    await type('Day to copy from', '2026-09-10')
    await tap('Copy from another day', sheet())
    expect(find(sheet(), 'Save').disabled).toBe(true)
    expect(find(sheet(), 'Copy from another day').disabled).toBe(true)
  })

  it('adds an extra meal by name', async () => {
    await open()
    await tap('Another meal')
    await type('Meal name', '  Supper ')
    await tap('Add', sheet())
    await tap('Add item', sheet())
    await tap(sheet().querySelector('[data-food="taco:1"]'))
    await tap('Add', sheet())
    await act(async () => useUI.getState().closeSheet(useUI.getState().sheets.at(-1).id))
    await tap('Save', sheet())
    const change = queued().find(c => c.kind === 'meal')
    expect(change.slot).toMatch(/^x-[0-9a-f]{16}$/)
    expect(change.entry).toMatchObject({ name: 'Supper', time: null, asPlanned: false })
  })
})

describe('copying an extra meal', () => {
  it('finds the one of the same name, whatever its slot, and not a removed one', async () => {
    const slot = c => 'x-' + c.repeat(16)
    myDiary.mockImplementation(async () => ({ months: ['2026-12'] }))
    myDiaryMonth.mockImplementation(async () => monthDoc('2026-12-26', { [slot('a')]: { at: 9, gone: true }, [slot('b')]: logged('Céia', [tapioca]), [slot('c')]: logged('Snack', [bread]) }))
    await open()
    await tap('Another meal')
    await type('Meal name', 'ceia')
    await tap('Add', sheet())
    await tap('Copy from another day', sheet())
    await tap('Save', sheet())
    const change = queued().find(c => c.kind === 'meal')
    expect(change.entry).toMatchObject({ name: 'ceia', asPlanned: false })
    expect(change.entry.items.map(i => i.name)).toEqual(['Tapioca'])
  })
})

describe('what the screen says about the diary itself', () => {
  it('warns that this device cannot keep it', async () => {
    await open()
    expect(host.textContent).toContain('This device cannot keep the diary. What is not sent is lost when the app closes.')
  })

  it('says how many entries are not on the server, and Try again sends them', async () => {
    const one = '1 food diary entry has not reached your server yet.'
    await open()
    expect(host.textContent).not.toContain('reached your server')
    await tap('Ate as planned', meal('breakfast'))   // the day's menu and the meal: one entry
    expect(queued()).toHaveLength(2)
    expect(host.textContent).toContain(one)
    await tap('Skip meal', meal('lunch'))
    expect(host.textContent).toContain('2 food diary entries have not reached your server yet.')
    putDiary.mockImplementation(async changes => ({ results: changes.map(c => ({ ok: true, at: c.at })) }))
    await tap('Try again')
    expect(queued()).toEqual([])
    expect(host.textContent).not.toContain('reached your server')
  })

  it('marks a meal the server refused, a removal too', async () => {
    putDiary.mockImplementation(async changes => ({ results: changes.map(c => (c.kind === 'meal' ? { ok: false, code: 'too-many-meals' } : { ok: true, at: c.at })) }))
    await open()
    await tap('Ate as planned', meal('breakfast'))
    expect(meal('breakfast').textContent).toContain('Not saved')
    expect(meal('lunch').textContent).not.toContain('Not saved')
    await tap('Unmark', meal('breakfast'))
    expect(meal('breakfast').textContent).toContain('Not saved')
  })

  it('names a food, or its measures, the server refused', async () => {
    myDiary.mockImplementation(async () => ({ months: ['2026-12'] }))
    myDiaryMonth.mockImplementation(async () => monthDoc('2026-12-26', { lunch: logged('Lunch', [bread]) }))
    putDiary.mockImplementation(async changes => ({ results: changes.map(() => ({ ok: false, code: 'too-many-diary-foods' })) }))
    await open()
    await act(() => diarySession(uid).load())
    const measures = [{ name: 'slice', grams: 25 }]
    await act(() => diarySession(uid).write([
      { kind: 'food', id: 'own:a', at: 1, food: { id: 'own:a', name: 'Granola', unit: 'g', per100: food('x', 400).per100 } },
      { kind: 'measures', food: 'own:a', at: 1, list: measures },
      { kind: 'measures', food: 'Bread', at: 1, list: measures },   // known from what was eaten
      { kind: 'food', id: 'own:gone', at: 1, food: null },          // known from nothing
    ]))
    await settle()
    const said = [...host.querySelectorAll('[role="status"]')].map(el => el.textContent).filter(s => s.includes('Not saved'))
    expect(said).toEqual(['Granola: Not saved', 'Bread: Not saved', 'Food: Not saved'])
  })

  it('offers no action while the month is being read, then does, even when the read fails', async () => {
    let fail
    myDiaryMonth.mockImplementation(() => new Promise((_, reject) => { fail = reject }))
    await open()
    expect(host.textContent).toContain('Loading…')
    expect(find(host, 'Ate as planned')).toBeUndefined()
    expect(find(host, 'Another meal')).toBeUndefined()
    await act(async () => fail(new TypeError('network')))
    myDiaryMonth.mockRejectedValue(new TypeError('network'))
    await settle()
    expect(find(meal('breakfast'), 'Ate as planned')).toBeTruthy()
  })

  it('does not wait again for a month already read', async () => {
    await open()
    await act(async () => root.render(<Modals />))   // left the diary
    myDiaryMonth.mockImplementation(() => new Promise(() => {}))
    await render(<Diet />)
    expect(find(meal('breakfast'), 'Ate as planned')).toBeTruthy()
  })

  it('needs a connection for a month before the previous one', async () => {
    vi.setSystemTime(new Date(2026, 11, 1, 12))
    myDiaryMonth.mockRejectedValue(new TypeError('network'))
    await open()
    for (let i = 0; i < 32; i++) await act(async () => find(host, 'Previous day').click())
    await settle()
    expect(host.textContent).toContain('This month needs a connection.')
    expect(find(host, 'Ate as planned')).toBeUndefined()
  })
})

describe('the tabs', () => {
  it('?tab=plan is the plan as before', async () => {
    location = { state: null, search: '?tab=plan' }
    await open()
    expect(host.textContent).toContain('Create PDF')
    expect(host.textContent).toContain('No sugar')
    expect(find(host, 'Ate as planned')).toBeUndefined()
  })

  it('switching tabs keeps where the screen was opened from', async () => {
    location = { state: { from: '/settings/my-trainer' }, search: '' }
    await open()
    await tap('Plan')
    expect(nav).toHaveBeenCalledWith('/diet?tab=plan', { replace: true, state: location.state })
  })
})

describe('DiaryCard on Home', () => {
  it('is the one diet card, shows the day and opens the diary', async () => {
    keep()
    await render(<Home />)
    const cards = [...host.querySelectorAll('.card')].filter(c => /Food diary|Meal plan/.test(c.textContent))
    expect(cards).toHaveLength(1)
    expect(cards[0].textContent).toContain('0 of 2 meals logged')
    expect(cards[0].textContent).toContain('0 of 700 kcal')
    await act(async () => cards[0].click())
    expect(nav).toHaveBeenCalledWith('/diet', { state: { from: '/home' } })
    await act(async () => clearDietCache(uid))
    expect(host.textContent).toContain('0 of 5 meals logged')
    expect(host.textContent).not.toContain('700')
  })

  it('counts what was logged', async () => {
    keep()
    await render(<><Diet /><DiaryCard /></>)
    await tap('Ate as planned', meal('breakfast'))
    expect(host.textContent).toContain('1 of 2 meals logged')
  })

  it('is not there for a plain account, a broken plan copy aside', async () => {
    signIn({ role: undefined, trainer: undefined })
    keep()
    await render(<DiaryCard />)
    expect(host.textContent).toBe('')
    signIn()
    localStorage.setItem('gym_diet_v1:' + uid, '{"v":1,"plan":{"menus":"x"}}')
    await render(<DiaryCard />)
    expect(host.textContent).toContain('0 of 5 meals logged')
  })

  it('stays for an unlinked student only with a diary', async () => {
    signIn({ trainer: undefined })
    await render(<DiaryCard />)
    expect(host.textContent).toBe('')
    myDiary.mockImplementation(async () => ({ months: ['2026-10'] }))
    await act(() => diarySession(uid).load())
    expect(host.textContent).toContain('Food diary')
  })
})

describe('the day panel', () => {
  const full = { kcal: 2000, p: 140, c: 180, f: 55, water: 2500 }
  const goalPlan = goal => { const p = plan(); p.menus[0].goal = goal; return p }
  const bank = goals => ({ months: [], foods: { foods: {}, measures: {}, ...(goals && { goals }) } })
  const show = async (goal = full) => { writeDietCache(uid, { v: 1, at: AT, note: '', plan: goalPlan(goal) }); await render(<Diet />) }
  const adjust = async (kcal) => {
    await tap('Adjust goal')
    await type('Calorie goal (kcal)', kcal)
    await tap('Save', sheet())
  }
  const day = (date = TODAY) => state().queue[`d|${date}`]
  const bar = name => host.querySelector(`[role="progressbar"][aria-label="${name}"]`)
  const water = () => host.querySelector('[data-water]')
  beforeEach(() => { myDiary.mockImplementation(async () => bank()) })

  it('says what is left of the goal, then what is over', async () => {
    await show()
    expect(host.textContent).toContain('2,000 kcal left')
    expect(host.textContent).toContain('0 of 2,000 kcal')
    expect(host.textContent).toContain('0 of 140 g')
    expect(water().textContent).toContain('0 of 2.5 L')
    await act(async () => writeDietCache(uid, { v: 2, at: AT + 1, note: '', plan: goalPlan({ kcal: 100 }) }))
    await tap('Ate as planned', meal('breakfast'))
    expect(host.textContent).toContain('100 kcal over')
    expect(host.textContent).not.toContain('kcal left')
  })

  it('without a goal shows only what was eaten', async () => {
    await render(<Diet />)
    expect(host.textContent).toContain('0 kcal')
    expect(host.textContent).not.toContain('kcal left')
    expect(host.querySelector('[role="progressbar"]')).toBeNull()
  })

  it('a goal of 0 makes a bar with no NaN', async () => {
    await show({ c: 0 })
    expect(bar('Carbohydrate').getAttribute('aria-valuenow')).toBe('0')
    await tap('Ate as planned', meal('breakfast'))
    expect(bar('Carbohydrate').getAttribute('aria-valuenow')).toBe('100')
    expect(host.innerHTML).not.toContain('NaN')
  })

  it('+200 twice is one water entry of 400, with the day’s menu once; the total can be typed', async () => {
    await show()
    await tap('+200')
    await tap('+200')
    expect(queued().filter(c => c.kind === 'water')).toMatchObject([{ date: TODAY, ml: 400 }])
    expect(queued().filter(c => c.kind === 'day')).toMatchObject([{ ref: `1:${AT}:a` }])
    expect(water().textContent).toContain('0.4 of 2.5 L')
    await tap('+500')
    expect(state().queue[`w|${TODAY}`].ml).toBe(900)
    await tap('Edit water')
    await type('Water (ml)', '1500')
    await tap('Save', sheet())
    expect(state().queue[`w|${TODAY}`].ml).toBe(1500)
  })

  it('an adjusted goal shows as such, follows the days with a record, and goes back to the prescribed', async () => {
    await show()
    await tap('Ate as planned', meal('breakfast'))
    await tap('Next day')
    await tap('Ate as planned', meal('breakfast'))
    await tap('Previous day')
    await adjust('1800.4')
    expect(state().queue['g|a']).toMatchObject({ kind: 'goal', id: 'a', name: 'Training day', base: { kcal: 2000 } })
    expect(state().queue['g|a'].goal).toEqual({ kcal: 1800 })
    expect(host.textContent).toContain('adjusted by you (prescribed 2,000)')
    expect(host.textContent).toContain('1,600 kcal left')
    expect(day().goal).toEqual({ kcal: 1800 })
    expect(day('2026-12-28').goal).toEqual({ kcal: 1800 })
    await tap('Adjust goal')
    await tap('Back to prescribed', sheet())
    expect(state().queue['g|a'].goal).toBeNull()
    expect(day().goal).toBeUndefined()
    expect(day('2026-12-28').goal).toBeUndefined()
    expect(host.textContent).not.toContain('adjusted by you')
  })

  it('says which field was adjusted, on Home too', async () => {
    await show()
    await tap('Adjust goal')
    await type('Protein goal (g)', '150')
    await type('Water goal (ml)', '3000')
    await tap('Save', sheet())
    const marked = () => [...host.querySelectorAll('.small')].filter(el => /adjusted by you/.test(el.textContent) && !el.querySelector('.small')).map(el => el.textContent)
    expect(host.textContent).toContain('0 of 2,000 kcalAdjust goalProtein · adjusted by you0 of 150 g')
    expect(water().textContent).toContain('Water · adjusted by you · 0 of 3 L')
    expect(marked()).toHaveLength(2)
    await render(<Home />)
    expect(marked()).toHaveLength(2)
  })

  it('an adjustment of another menu comes with it', async () => {
    const goal = { kcal: 900 }
    myDiary.mockImplementation(async () => bank({ b: { at: AT + 5, name: 'Rest day', goal, base: { kcal: 150, p: 30, c: 60, f: 15 } } }))
    await show()
    await act(() => diarySession(uid).load())
    await tap('Rest day')
    expect(day().goal).toEqual(goal)
    expect(host.textContent).toContain('900 kcal left')
  })

  it('tells that a new prescription took the adjustment, and OK removes it', async () => {
    const gone = 'The trainer changed the goal and your adjustment is gone'
    myDiary.mockImplementation(async () => bank({ a: { at: 5, name: 'Training day', goal: { kcal: 1800 }, base: { kcal: 1500 } } }))
    await show()
    await act(() => diarySession(uid).load())
    expect(host.textContent).toContain(gone)
    expect(host.textContent).toContain('2,000 kcal left')
    await tap('OK')
    expect(state().queue['g|a'].goal).toBeNull()
    expect(host.textContent).not.toContain(gone)
  })

  // the plan of AT dropped the old adjustment, and another device adjusted again ten minutes ago
  it('OK on an old notice never takes the place of a newer adjustment, nor of its copy in the day', async () => {
    const old = goalPlan({ kcal: 1500 }).menus[0], oldRef = `0:${AT - 1000}:a`
    const meals = { breakfast: logged('Breakfast', [bread]) }
    const foods = { foods: {}, measures: {}, goals: { a: { at: AT - 900, name: 'Training day', goal: { kcal: 1800 }, base: { kcal: 1500 } } } }
    myDiary.mockImplementation(async () => ({ months: ['2026-12'], foods }))
    myDiaryMonth.mockImplementation(async () => ({ days: { [TODAY]: { plan: { at: AT - 800, ref: oldRef, goal: { kcal: 1800 } }, meals } }, plans: { [oldRef]: old } }))
    await show()
    await act(() => diarySession(uid).load())
    await tap('OK')

    const now = Date.now(), at = now - 600000, ref = `1:${AT}:a`, goal = { kcal: 1700 }
    const newer = { ...foods, goals: { a: { at, name: 'Training day', goal, base: full } } }
    const month = { days: { [TODAY]: { plan: { at, ref, goal }, meals } }, plans: { [ref]: goalPlan(full).menus[0] } }
    expect(state().queue['g|a'].goal).toBeNull()
    expect(day().ref).toBe(ref)
    expect(applyToFoods(newer, state().queue['g|a'], now)).toMatchObject({ stale: true, doc: newer })
    expect(applyToMonth(month, day(), now)).toMatchObject({ stale: true, month })
  })

  it('OK on the notice gives a day logged with no plan a stamp the server takes', async () => {
    myDiary.mockImplementation(async () => ({ ...bank({ a: { at: 5, name: 'Training day', goal: { kcal: 1800 }, base: { kcal: 1500 } } }), months: ['2026-12'] }))
    myDiaryMonth.mockImplementation(async () => monthDoc(TODAY, { breakfast: logged('Breakfast', [bread]) }))
    await show()
    await act(() => diarySession(uid).load())
    await tap('OK')
    expect(day().at).toBe(1)
    expect(checkChange(day(), Date.now())).toBeNull()
  })

  it('an untouched goal sheet writes nothing over an adjustment that came meanwhile', async () => {
    await show({ ...full, kcal: 2000.4 })
    await tap('Adjust goal')
    const newer = { kind: 'goal', id: 'a', at: Date.now(), name: 'Training day', goal: { kcal: 1700 }, base: { ...full, kcal: 2000.4 } }
    await act(() => diarySession(uid).write([newer]))
    await tap('Save', sheet())
    expect(sheet()).toBeUndefined()
    expect(queued()).toEqual([newer])
  })

  it('does not save over numbers that changed while the sheet was open', async () => {
    await show()
    await tap('Adjust goal')
    await type('Calorie goal (kcal)', '1800')
    await act(async () => writeDietCache(uid, { v: 2, at: AT + 1, note: '', plan: goalPlan({ kcal: 2500 }) }))
    await tap('Save', sheet())
    expect(queued()).toEqual([])
    expect(useUI.getState().toast).toHaveBeenCalledWith('The trainer changed the goal and your adjustment is gone')
  })

  it('without a plan keeps a goal of one’s own, on the day with a record too', async () => {
    await render(<Diet />)
    await tap('Skip meal', meal('lunch'))
    await adjust('1800')
    expect(state().queue['g|*']).toMatchObject({ goal: { kcal: 1800 }, base: {}, name: '' })
    expect(day()).toMatchObject({ ref: null, goal: { kcal: 1800 } })
    expect(host.textContent).toContain('1,800 kcal left')
  })

  it('does not save a goal of one’s own once a plan arrived with the sheet open', async () => {
    await render(<Diet />)
    await tap('Adjust goal')
    await type('Calorie goal (kcal)', '1800')
    await act(async () => keep())
    await tap('Save', sheet())
    expect(queued()).toEqual([])
    expect(useUI.getState().toast).toHaveBeenCalledWith('The trainer changed the goal and your adjustment is gone')
  })

  it('offers no adjustment over a day written with a newer plan than the one here', async () => {
    const ref = `2:${AT + 1}:a`
    myDiary.mockImplementation(async () => ({ ...bank(), months: ['2026-12'] }))
    myDiaryMonth.mockImplementation(async () => ({ days: { [TODAY]: { plan: { at: 5, ref }, meals: {} } }, plans: { [ref]: goalPlan(full).menus[0] } }))
    await show()
    expect(host.textContent).toContain('2,000 kcal left')
    expect(find(host, 'Adjust goal')).toBeUndefined()
  })

  it('an untouched water sheet writes nothing over water that came meanwhile', async () => {
    await show()
    await tap('Edit water')
    await act(() => diarySession(uid).write([{ kind: 'water', date: TODAY, at: Date.now(), ml: 700 }]))
    await act(async () => useUI.setState(s => ({ sheets: [...s.sheets] })))
    await act(async () => root.render(<><Diet /><Modals /></>))
    await tap('Save', sheet())
    expect(state().queue[`w|${TODAY}`].ml).toBe(700)
  })

  // Save must not take the focus, which would hide the field's error before the tap lands.
  const keepsFocus = () => !find(sheet(), 'Save').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))

  it('keeps the goal sheet open, saving nothing, while a field is invalid', async () => {
    await show()
    await tap('Adjust goal')
    await type('Calorie goal (kcal)', '25000')
    expect(keepsFocus()).toBe(true)
    await tap('Save', sheet())
    expect(queued()).toEqual([])
    expect(sheet().textContent).toContain('Enter a number, or leave it empty.')
    await type('Calorie goal (kcal)', '1800')
    await tap('Save', sheet())
    expect(state().queue['g|a'].goal).toEqual({ kcal: 1800 })
    expect(sheet()).toBeUndefined()
  })

  it('reads a point between groups of three as thousands in the goal and the water, over the limit too', async () => {
    await show()
    await adjust('1.800')
    expect(state().queue['g|a'].goal).toEqual({ kcal: 1800 })
    await tap('Adjust goal')
    await type('Calorie goal (kcal)', '25.000')
    await tap('Save', sheet())
    expect(sheet().querySelector('[aria-invalid="true"]')).toBeTruthy()
    await type('Calorie goal (kcal)', '2.100')
    expect(sheet().textContent).toContain('= 2100 kcal')
    await act(async () => useUI.setState({ sheets: [] }))
    await tap('Edit water')
    await type('Water (ml)', '1.500')
    expect(sheet().textContent).toContain('= 1500 ml')
    await tap('Save', sheet())
    expect(state().queue[`w|${TODAY}`].ml).toBe(1500)
  })

  it('keeps the water sheet open, writing nothing, while the total is invalid', async () => {
    await show()
    await tap('+200')
    await tap('Edit water')
    await type('Water (ml)', '25000')
    expect(keepsFocus()).toBe(true)
    await tap('Save', sheet())
    expect(state().queue[`w|${TODAY}`].ml).toBe(200)
    expect(sheet().textContent).toContain('Enter a number, or leave it empty.')
    await type('Water (ml)', '700')
    await tap('Save', sheet())
    expect(state().queue[`w|${TODAY}`].ml).toBe(700)
    expect(sheet()).toBeUndefined()
  })

  it('does not open the adjustment while the goals cannot be read', async () => {
    myDiary.mockRejectedValue(new TypeError('network'))
    await show()
    await tap('Adjust goal')
    expect(sheet()).toBeUndefined()
    expect(useUI.getState().toast).toHaveBeenCalledWith('Could not load your goal. Check your connection and try again.')
  })

  it('offers the adjustment for today and tomorrow only', async () => {
    await show()
    await tap('Next day')
    expect(find(host, 'Adjust goal')).toBeTruthy()
    await tap('Previous day')
    await tap('Previous day')
    expect(find(host, 'Adjust goal')).toBeUndefined()
    expect(find(host, '+200')).toBeTruthy()
  })

  it('names a refused goal and refused water as such, never as a food', async () => {
    putDiary.mockImplementation(async changes => ({ results: changes.map(c => (c.kind === 'goal' || c.kind === 'water' ? { ok: false, code: 'bad' } : { ok: true, at: c.at })) }))
    await show()
    await adjust('1800')
    await tap('+200')
    expect(host.textContent).toContain('Goal: Not saved')
    expect(host.textContent).not.toContain('Food: Not saved')
    expect(water().textContent).toContain('Not saved')
  })

  it('shows on Home what is left, three bars and the water, with no button', async () => {
    writeDietCache(uid, { v: 1, at: AT, note: '', plan: goalPlan(full) })
    await render(<Home />)
    const card = [...host.querySelectorAll('.card')].find(c => c.textContent.includes('Food diary'))
    expect(card.textContent).toContain('2,000 kcal left')
    expect(card.querySelectorAll('[role="progressbar"]')).toHaveLength(3)
    expect(card.textContent).toContain('0 of 2.5 L')
    expect(card.querySelectorAll('button')).toHaveLength(0)
  })
})

describe('the export', () => {
  const saved = []
  beforeEach(() => {
    saved.length = 0
    vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { saved.push({ blob }); return 'blob:diary' })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { saved.at(-1).name = this.download })
    myDiary.mockImplementation(async () => ({ months: ['2026-12'] }))
    myDiaryMonth.mockImplementation(async () => monthDoc('2026-12-26', { lunch: logged('Lunch', [bread]) }))
  })
  afterEach(() => vi.restoreAllMocks())

  it('saves every month as a CSV file with a BOM', async () => {
    await open()
    await tap('Export diary (CSV)')
    expect(saved.map(f => f.name)).toEqual(['opengym-diary-2026-12-27.csv'])
    const bytes = new Uint8Array(await saved[0].blob.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const lines = new TextDecoder().decode(bytes).trim().split('\r\n')
    expect(lines).toEqual([
      'Date,Meal,Status,Food,Amount,Unit,kcal,Protein (g),Carbohydrate (g),Fat (g),Fibre (g),Note',
      '2026-12-26,Lunch,,Bread,100,g,200,10,20,5,2,',
    ])
  })

  it('says so when it cannot, and saves nothing', async () => {
    await open()
    myDiary.mockRejectedValue(new TypeError('network'))
    await tap('Export diary (CSV)')
    expect(saved).toEqual([])
    expect(useUI.getState().toast).toHaveBeenCalledWith('Could not export the diary. Check your connection and try again.')
  })

  it('is offered on the delete-account screen only with a diary, to an unlinked student too', async () => {
    myDiary.mockImplementation(async () => ({ months: [] }))
    signIn({ trainer: undefined })
    await render(<DeleteAccountRow studentUid={uid} />)
    await tap(host.querySelector('button'))
    expect(find(sheet(), 'Export diary (CSV)')).toBeUndefined()
    // it shows up when the diary is read while the sheet is open
    myDiary.mockImplementation(async () => ({ months: ['2026-12'] }))
    await act(() => diarySession(uid).load())
    await tap('Export diary (CSV)', sheet())
    expect(saved.map(f => f.name)).toEqual(['opengym-diary-2026-12-27.csv'])
  })

  it('the delete-account screen reads the diary itself when the start of the app could not', async () => {
    myDiary.mockRejectedValueOnce(new TypeError('network'))
    await act(() => diarySession(uid).load())
    await render(<DeleteAccountRow studentUid={uid} />)
    await tap(host.querySelector('button'))
    expect(find(sheet(), 'Export diary (CSV)')).toBeTruthy()
  })
})
