// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEF, useStore } from '../store/useStore.js'
import { foodItem, textItem } from '../lib/diet.js'
import { clearDietCache, writeDietCache } from '../lib/diet-cache.js'
import { printDocument } from '../lib/print-doc.js'
import DietView from '../components/DietView.jsx'
import Diet from './Diet.jsx'

const nav = vi.fn()
let location = { state: null }
// the plan is a tab beside the diary (Diary.test.jsx)
const PLAN = '?tab=plan'
vi.mock('react-router-dom', () => ({ useNavigate: () => nav, useLocation: () => location }))
vi.mock('../lib/print-doc.js', async importOriginal => ({ ...await importOriginal(), printDocument: vi.fn() }))
vi.mock('../sheets.jsx', () => ({ confirmSheet: vi.fn() }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const food = (name, kcal) => ({ id: name, name, per100: { kcal, p: 10, c: 20, f: 5, fib: 2 } })
const plan = (over = {}) => ({
  until: '2999-01-01', note: 'Drink water',
  menus: [
    { id: 'a', name: 'Training day', meals: [{ id: 'm1', name: 'Breakfast', time: '07:00', note: 'No sugar', items: [
      { ...foodItem(food('Bread', 2150.4), { measure: { name: 'unit', grams: 50, count: 2 } }), subs: [foodItem(food('Tapioca', 300), { amount: 45 })] },
      textItem('Black coffee'),
    ] }] },
    { id: 'b', name: 'Rest day', meals: [{ id: 'm2', name: 'Lunch', time: null, note: '', items: [foodItem(food('Rice', 250), { amount: 200 })] }] },
  ],
  ...over,
})
const AT = new Date(2026, 11, 20, 12).getTime()
const STUDENT = { id: 's1', name: 'Ana', role: 'student', trainer: { name: 'Rui' } }
const PARTIAL = 'Does not include items without values.'

let host, root
beforeEach(() => {
  nav.mockClear(); printDocument.mockClear(); location = { state: null, search: PLAN }
  window.scrollTo = vi.fn()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  useStore.setState({ S: structuredClone(DEF), user: STUDENT })
})
afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear() })

const render = el => act(async () => root.render(el))
const keep = (p = plan(), uid = 's1') => writeDietCache(uid, { v: 1, at: AT, note: '', plan: p })
const button = text => [...host.querySelectorAll('button')].find(b => b.textContent.includes(text))
const tap = el => act(async () => el.click())

describe('DietView', () => {
  it('shows the day and meal totals, the substitutions and the free text', async () => {
    await render(<DietView plan={plan()} publishedAt={AT} />)
    const text = host.textContent
    for (const x of ['Published', 'Valid until', 'Drink water', 'Breakfast', '07:00', 'Bread', '2 × unit (100 g)', 'or Tapioca', '45 g', 'Black coffee', 'No sugar', '2,150 kcal', 'Protein 10 g', 'Carbohydrate 20 g', 'Fat 5 g', 'Fibre 2 g']) {
      expect(text, x).toContain(x)
    }
    // once for the day, once for the meal that has the item without values
    expect(text.split(PARTIAL)).toHaveLength(3)
  })

  it('names the sum of the items beside a goal', async () => {
    const p = plan()
    p.menus[0].goal = { kcal: 1850 }
    await render(<DietView plan={p} />)
    expect(host.textContent).toContain('Goal: 1,850 kcalPlan: ')
  })

  it('gives a free text the whole row, there being no amount beside it', async () => {
    await render(<DietView plan={plan()} />)
    const line = [...host.querySelectorAll('.row')].find(r => r.textContent === 'Black coffee')
    expect(line.children).toHaveLength(1)
  })

  it('switches menus by chip and keeps the choice', async () => {
    await render(<DietView plan={plan()} />)
    expect(host.textContent).not.toContain('Published')
    expect(host.textContent).not.toContain('Lunch')
    await tap(button('Rest day'))
    expect(host.textContent).toContain('Lunch')
    expect(host.textContent).toContain('500 kcal')
    expect(host.textContent).not.toContain('Breakfast')
    expect(host.textContent).not.toContain(PARTIAL)
    act(() => root.unmount()); root = createRoot(host)
    await render(<DietView plan={plan()} />)
    expect(host.textContent).toContain('Lunch')
    await tap(button('Training day'))
  })

  it('says a past plan expired and still shows it', async () => {
    await render(<DietView plan={plan({ until: '2020-01-01' })} />)
    expect(host.textContent).toContain('This plan expired on')
    expect(host.textContent).not.toContain('Valid until')
    expect(host.textContent).toContain('Breakfast')
  })
})

describe('Diet screen', () => {
  it('shows nothing of a plan to a student without one, or with another account\'s', async () => {
    keep(plan(), 'someone-else')
    await render(<Diet />)
    expect(host.textContent).toContain('Nothing published yet')
    expect(host.textContent).not.toContain('Breakfast')
    expect(button('Create PDF')).toBeUndefined()
  })

  it('shows the plan, prints it, and empties the moment the cache is cleared', async () => {
    keep()
    await render(<Diet />)
    expect(host.textContent).toContain('Breakfast')
    await tap(button('Create PDF'))
    expect(printDocument).toHaveBeenCalledTimes(1)
    expect(printDocument.mock.calls[0][0]).toContain('Ana')
    expect(printDocument.mock.calls[0][0]).toContain('Rest day')
    await act(async () => clearDietCache('s1'))
    expect(host.textContent).not.toContain('Breakfast')
  })

  it('goes back where it was opened from', async () => {
    location = { state: { from: '/settings/my-trainer' }, search: PLAN }
    await render(<Diet />)
    await tap(host.querySelector('[data-back="/settings/my-trainer"]'))
    expect(nav).toHaveBeenCalledWith(-1)
  })
})
