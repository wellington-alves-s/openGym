// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyPlan, foodItem, textItem } from './diet.js'
import { clearDietCache, readDietCache, subscribeDiet, writeDietCache } from './diet-cache.js'

const rice = { id: 't1', name: 'Arroz', per100: { kcal: 100, p: 2, c: 20, f: 1, fib: 1 } }
const plan = () => {
  const p = emptyPlan('Training day')
  // as the editor leaves them: no `subs` at all
  p.menus[0].meals.push({ id: 'm1', name: 'Lunch', time: '12:00', note: '', items: [foodItem(rice, { amount: 100 }), textItem('Water')] })
  return p
}
const rec = (over = {}) => ({ v: 2, at: 1000, note: '', plan: plan(), ...over })
const put = x => localStorage.setItem('gym_diet_v1:u1', typeof x === 'string' ? x : JSON.stringify(x))

afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

describe('diet cache', () => {
  it('keeps a plan built without substitutions, one copy per account', () => {
    writeDietCache('u1', rec())
    const got = readDietCache('u1')
    expect(got.v).toBe(2)
    expect(got.plan.menus[0].meals[0].items.map(i => i.subs)).toEqual([[], []])
    expect(readDietCache('u2')).toBeNull()
    clearDietCache('u1')
    expect(localStorage.getItem('gym_diet_v1:u1')).toBeNull()
    expect(readDietCache('u1')).toBeNull()
  })

  it('keeps everything a published plan may hold', () => {
    const full = plan()
    full.until = '2027-01-31'
    full.note = 'Water'
    const meal = full.menus[0].meals[0]
    meal.time = null
    meal.items = [
      { ...foodItem({ ...rice, unit: 'ml' }, { measure: { name: 'cup', grams: 200, count: 0.5 } }), subs: [textItem('Juice', { kcal: 90 })] },
      textItem('Coffee', { kcal: 2, p: 0, c: 0, f: 0 }),
    ]
    writeDietCache('u1', rec({ plan: full }))
    expect(readDietCache('u1').plan).toEqual({ ...full, menus: [{ ...full.menus[0], meals: [{ ...meal, items: [meal.items[0], { ...meal.items[1], subs: [] }] }] }] })
  })

  it('returns the same object until the stored value changes', () => {
    writeDietCache('u1', rec())
    const first = readDietCache('u1')
    expect(readDietCache('u1')).toBe(first)
    writeDietCache('u1', rec({ v: 3 }))
    expect(readDietCache('u1')).not.toBe(first)
    expect(readDietCache('u1').v).toBe(3)
  })

  it('reads anything off shape as no plan', () => {
    // the stored form, with its `subs`: each case below then has one thing wrong
    writeDietCache('u1', rec())
    const stored = localStorage.getItem('gym_diet_v1:u1')
    expect(readDietCache('u1')).not.toBeNull()
    const good = () => JSON.parse(stored)
    const broken = [
      '{nope', 'null', '[]',
      { ...good(), v: '2' }, { ...good(), v: null }, { ...good(), plan: undefined },
    ]
    const edited = edit => { const r = good(); edit(r.plan); return r }
    broken.push(
      edited(p => { p.menus = 'x' }),
      edited(p => { p.menus = [] }),
      edited(p => { p.menus = [null] }),
      edited(p => { delete p.menus[0].meals }),
      edited(p => { delete p.menus[0].name }),
      edited(p => { delete p.menus[0].meals[0].items }),
      edited(p => { p.note = {} }),
      edited(p => { delete p.note }),
      edited(p => { p.until = 5 }),
      edited(p => { p.menus[0].meals[0].name = { x: 1 } }),
      edited(p => { p.menus[0].meals[0].time = 7 }),
      edited(p => { p.menus[0].meals[0].note = {} }),
    )
    const item = edit => { const r = good(); edit(r.plan.menus[0].meals[0].items); return r }
    broken.push(
      item(items => items.push(null)),
      item(items => { delete items[0].per100 }),
      item(items => { delete items[0].amount }),
      item(items => { items[0].measure = { grams: 5 } }),
      item(items => { items[0].subs = 'x' }),
      item(items => { items[0].subs = [{ food: 't2', name: 'Feijão', amount: 1 }] }),
      item(items => { items[1].text = 5 }),
      item(items => { items[1].kcal = '10' }),
      item(items => { delete items[0].unit }),
      item(items => { items[0].per100 = {} }),
      item(items => { delete items[0].per100.fib }),
      item(items => { items[0].per100.kcal = '100' }),
      item(items => { items[0].subs = [{ ...items[0], subs: undefined, per100: {} }] }),
    )
    for (const x of broken) {
      put(x)
      expect(readDietCache('u1'), JSON.stringify(x)).toBeNull()
    }
  })

  it('keeps the goal of a menu, and writes none that is not numbers', () => {
    const withGoal = goal => { const p = plan(); p.menus[0].goal = goal; return rec({ plan: p }) }
    writeDietCache('u1', withGoal({ kcal: 2000, water: 0 }))
    expect(readDietCache('u1').plan.menus[0].goal).toEqual({ kcal: 2000, water: 0 })
    for (const bad of [{ kcal: 'x' }, null, 5]) writeDietCache('u1', { ...withGoal(bad), v: 3 })
    expect(readDietCache('u1').v).toBe(2)
  })

  it('never writes what it could not read back, so a good copy stays', () => {
    writeDietCache('u1', rec())
    writeDietCache('u1', { v: 3, plan: { menus: 'from a later app' } })
    expect(readDietCache('u1').v).toBe(2)
  })

  it('never throws when storage is blocked, and does nothing without an account', () => {
    writeDietCache(undefined, rec())
    clearDietCache(undefined)
    expect(localStorage.length).toBe(0)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked') })
    expect(() => { writeDietCache('u1', rec()); clearDietCache('u1') }).not.toThrow()
    expect(readDietCache('u1')).toBeNull()
  })

  it('tells subscribers of a write, a clear and another tab', () => {
    const fn = vi.fn()
    const off = subscribeDiet(fn)
    writeDietCache('u1', rec())
    clearDietCache('u1')
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'gym_diet_v1:u1' }))
    expect(fn).toHaveBeenCalledTimes(3)
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'gym_state_v1' }))
    off()
    writeDietCache('u1', rec())
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'gym_diet_v1:u1' }))
    expect(fn).toHaveBeenCalledTimes(3)
  })
})
