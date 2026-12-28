// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEF, useStore } from '../store/useStore.js'
import { foodItem, textItem } from '../lib/diet.js'
import { writeDietCache } from '../lib/diet-cache.js'
import { diarySession } from '../lib/diary-session.js'
import { myDiaryMonth, putDiary } from '../lib/trainer-api.js'
import Diet from '../views/Diet.jsx'
import Reports from './Reports.jsx'

const nav = vi.fn()
let location
vi.mock('react-router-dom', () => ({ useNavigate: () => nav, useLocation: () => location }))
vi.mock('../sheets.jsx', () => ({ confirmSheet: vi.fn() }))
vi.mock('../lib/trainer-api.js', () => ({ getFoods: vi.fn(), changeFoods: vi.fn(), myDiary: vi.fn(), myDiaryMonth: vi.fn(), putDiary: vi.fn() }))
// no IndexedDB, as in a private window
vi.mock('../lib/diary-db.js', async importOriginal => {
  const real = await importOriginal()
  return { openDiaryDb: () => real.openDiaryDb({ idb: null }) }
})
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const food = (name, kcal) => ({ id: name, name, per100: { kcal, p: 10, c: 20, f: 5, fib: 2 } })
const rice = foodItem(food('Rice', 250), { amount: 200 })   // 500 kcal, p 20, c 40, f 10
const bread = foodItem(food('Bread', 200), { amount: 100 }) // 200 kcal, p 10, c 20, f 5
const menu = {
  id: 'a', name: 'Training day', goal: { kcal: 1000, p: 40 },
  meals: [{ id: 'm1', name: 'Breakfast', time: null, note: '', items: [bread] }, { id: 'm2', name: 'Lunch', time: null, note: '', items: [rice] }],
}
const AT = new Date(2026, 10, 1, 12).getTime()
const REF = `1:${AT}:a`
const PARTIAL = 'Does not include items without values.'

const ate = (name, ...items) => ({ at: 5, name, time: null, skipped: false, asPlanned: true, items, note: '' })
const day = meals => ({ plan: { at: 5, ref: REF }, meals })
const lunch = day({ lunch: ate('Lunch', rice) })
/** The server: the days it has, by date; a month in `down` fails. */
const serve = (days, down = []) => myDiaryMonth.mockImplementation(async m => {
  if (down.includes(m)) throw Object.assign(new Error('down'), { status: 500 })
  const mine = Object.fromEntries(Object.entries(days).filter(([d]) => d.startsWith(m)))
  return { days: mine, plans: { [REF]: menu } }
})

let host, root, uid, n = 0
const settle = () => act(async () => { for (let i = 0; i < 3; i++) await new Promise(r => setTimeout(r, 0)) })
const render = async el => { await act(async () => root.render(el)); await settle() }
const at = (y, m, d) => vi.setSystemTime(new Date(y, m - 1, d, 12))
const open = () => { location = { state: null, search: '?tab=reports' }; return render(<Diet />) }
const find = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label || b.getAttribute('aria-label') === label)
const tap = async label => {
  const el = find(label)
  if (!el) throw new Error('no button "' + label + '" in: ' + host.textContent)
  await act(async () => el.click())
  await settle()
}
const text = () => host.textContent
const asked = () => myDiaryMonth.mock.calls.map(c => c[0]).sort()

beforeEach(() => {
  uid = 'reader' + ++n   // a session is kept per account
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  at(2026, 12, 16)       // a Wednesday: the week is 14 to 20
  location = { state: null, search: '' }
  localStorage.setItem('gym_owner', uid)
  serve({})
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  useStore.setState({ S: structuredClone(DEF), user: { id: uid, name: 'Ana', role: 'student', trainer: { name: 'Rui' } } })
  writeDietCache(uid, { v: 1, at: AT, note: '', plan: { until: null, note: '', menus: [menu] } })
})
afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear(); vi.useRealTimers() })

describe('the Reports tab', () => {
  it('is the third tab and opens on the week, with no plan published too', async () => {
    await render(<Diet />)
    await tap('Reports')
    expect(nav).toHaveBeenCalledWith('/diet?tab=reports', { replace: true, state: null })
    localStorage.removeItem('gym_diet_cache_v1')
    await open()
    expect(host.querySelector('h1').textContent).toBe('Reports')
    expect(find('Week').getAttribute('aria-pressed')).toBe('true')
    expect(text()).not.toContain('Nothing published yet')
  })

  it('says how many days the week averages, and that today is left out', async () => {
    serve({ '2026-12-14': lunch, '2026-12-15': day({ breakfast: ate('Breakfast', bread), lunch: ate('Lunch', rice) }), '2026-12-16': lunch })
    await open()
    expect(text()).toContain('Average of 2 recorded days · today not included')
    expect(text()).toContain('600 of 1,000 kcal · 60%')   // (500 + 700) / 2
    expect(text()).toContain('25 of 40 g · 63%')          // protein
    expect(text()).toContain('Plan meals: 3 of 4 (75%)')
    expect(text()).toContain('Lunch83%')
    // a bar per day up to today, each with its title and the mark of its goal
    const svg = host.querySelector('svg[role="img"]')
    expect(svg.getAttribute('viewBox')).toMatch(/^0 0 340 /)
    expect(svg.querySelectorAll('title')).toHaveLength(3)
    expect(svg.querySelectorAll('[stroke="var(--yellow)"]')).toHaveLength(3)
    await tap('Previous week')
    expect(text()).toContain('Nothing recorded in this period')
    expect(text()).not.toContain('today not included')
  })

  it('shows no number while a month of the week was never read, and does not ask in a loop', async () => {
    at(2026, 12, 2)   // the week is 30 November to 6 December
    serve({ '2026-12-01': lunch }, ['2026-11'])
    await open()
    expect(text()).toContain('This month needs a connection.')
    expect(text()).not.toContain('kcal')
    expect(host.querySelector('svg[role="img"]')).toBeNull()
    expect(asked()).toEqual(['2026-11', '2026-12'])
    serve({ '2026-12-01': lunch })
    await tap('Try again')
    expect(text()).toContain('500 of 1,000 kcal')
  })

  it('does not ask for the month to come, and shows the numbers', async () => {
    at(2026, 12, 31)   // the week is 28 December to 3 January
    serve({ '2026-12-29': lunch })
    await open()
    expect(asked()).toEqual(['2026-12'])
    expect(text()).toContain('500 of 1,000 kcal')
  })

  it('a day counts today: kcal per meal, macros against the goal and what weighs most by each value', async () => {
    serve({ '2026-12-16': { ...day({ breakfast: ate('Breakfast', bread), lunch: ate('Lunch', rice) }), water: { at: 5, ml: 1500 } } })
    await open()
    await tap('Day')
    expect(text()).toContain('700 of 1,000 kcal · 70%')
    expect(text()).toContain('30 of 40 g · 75%')
    expect(text()).toContain('Lunch500 kcal · 71%')
    expect(text()).toContain('Breakfast200 kcal · 29%')
    expect(text()).toContain('1.5 L')
    expect(host.querySelector('svg[role="img"]')).toBeNull()
    expect(text()).toContain('What weighs most')
    expect(text()).toContain('Rice500 kcal')
    for (const [chip, value] of [['Protein', 'Rice20 g'], ['Carbohydrate', 'Rice40 g'], ['Fat', 'Rice10 g']]) {
      await tap(chip)
      expect(find(chip).getAttribute('aria-pressed')).toBe('true')
      expect(text()).toContain(value)
    }
  })

  it('stops the arrows at today and at the first day of the diary', async () => {
    await open()
    expect(find('Next week').disabled).toBe(true)
    await tap('Day')
    expect(find('Next day').disabled).toBe(true)
    await tap('Month')
    expect(find('Next month').disabled).toBe(true)
    expect(text()).toContain('December 2026')
    for (let i = 0; i < 30 && !find('Previous month').disabled; i++) await tap('Previous month')
    expect(text()).toContain('December 2024')
    await tap('Day')   // the day the diary begins, never one before it
    expect(find('Previous day').disabled).toBe(true)
    expect(text()).toContain('16 Dec 2024')
  })

  it('back on the current month by the arrows, Day opens on today', async () => {
    await open()
    await tap('Month')
    await tap('Previous month')
    await tap('Next month')
    expect(text()).toContain('December 2026')
    await tap('Day')
    expect(text()).toContain('Today · ')
  })

  it('says that an entry of the period was refused, and nothing of one outside it', async () => {
    putDiary.mockImplementation(async changes => ({ results: changes.map(() => ({ ok: false, code: 'month-full' })) }))
    await act(() => diarySession(uid).write([{ kind: 'water', date: '2026-12-15', at: 9, ml: 500 }]))
    await open()
    expect(text()).toContain('Food diary: Not saved')
    await tap('Previous week')
    expect(text()).not.toContain('Not saved')
  })

  it('a week with only today logged says today is not in it', async () => {
    serve({ '2026-12-16': lunch })
    await open()
    expect(text()).toContain('Nothing recorded in this period · today not included')
  })

  it('keeps Try again when the answer for a period left behind comes late', async () => {
    let release
    const slow = new Promise(r => { release = r })
    myDiaryMonth.mockImplementation(async m => {
      if (m === '2026-11') throw Object.assign(new Error('down'), { status: 500 })
      await slow
      return { days: {}, plans: {} }
    })
    await open()
    await tap('Month')
    await tap('Previous month')
    expect(find('Try again')).toBeTruthy()
    release()
    await settle()
    expect(find('Try again')).toBeTruthy()
  })

  it('says when items without values are left out', async () => {
    serve({ '2026-12-15': day({ lunch: ate('Lunch', textItem('Coffee')) }) })
    await open()
    expect(text()).toContain(PARTIAL)
  })
})

describe('Reports', () => {
  const blank = { days: 1, eaten: { kcal: 0, p: 0, c: 0, f: 0 }, goal: {}, bars: [], planned: 0, done: 0, meals: [], top: { kcal: [], p: [], c: [], f: [] }, water: null, partial: false }
  const show = over => render(<Reports kind="week" anchor="2026-12-16" onChange={() => {}} period={{ from: '2026-12-14', to: '2026-12-20' }}
    report={{ ...blank, ...over }} today="2026-12-16" min="2024-12-16" status="ready" />)

  it('with no water logged the water line has the goal, never 0 L', async () => {
    await show({ goal: { water: 2500 } })
    expect(text()).toContain('Water per dayGoal: 2.5 L')
    expect(text()).not.toMatch(/(^|\D)0 (of [\d.]+ )?L/)
    await show({})
    expect(text()).not.toContain('Water')
  })

  it('a month numbers every fifth day under its bars, a week each one', async () => {
    const bars = Array.from({ length: 31 }, (_, i) => ({ date: `2026-10-${String(i + 1).padStart(2, '0')}`, kcal: 100 }))
    const numbers = () => host.querySelector('svg[role="img"]').nextElementSibling.textContent
    await show({ bars })
    expect(numbers()).toBe('161116212631')
    await show({ bars: bars.slice(0, 7) })
    expect(numbers()).toBe('1234567')
  })

  it('draws no chart when no day has kcal nor a goal', async () => {
    await show({ bars: [{ date: '2026-12-15', kcal: 0 }, { date: '2026-12-16', kcal: null }] })
    expect(text()).not.toContain('Calories per day')
    await show({ bars: [{ date: '2026-12-15', kcal: 0, goal: 0 }] })
    expect(text()).toContain('Calories per day')
  })

  it('a goal of 0 is one, with no percentage of it', async () => {
    const report = {
      days: 1, eaten: { kcal: 100, p: 5, c: 0, f: 0 }, goal: { kcal: 0, p: 0, water: 0 }, bars: [{ date: '2026-12-15', kcal: 0, goal: 0 }],
      planned: 0, done: 0, meals: [], top: { kcal: [], p: [], c: [], f: [] }, water: { avg: 200, days: 1 }, partial: false,
    }
    await render(<Reports kind="week" anchor="2026-12-16" onChange={() => {}} period={{ from: '2026-12-14', to: '2026-12-20' }}
      report={report} today="2026-12-16" min="2024-12-16" status="ready" />)
    expect(text()).toContain('100 of 0 kcal')
    expect(text()).toContain('0.2 of 0 L')
    expect(text()).not.toMatch(/NaN|Infinity|%|Plan meals/)
    expect(host.innerHTML).not.toMatch(/NaN|Infinity/)
  })
})
