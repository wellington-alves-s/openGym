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

  it('returns the same object until the stored value changes', () => {
    writeDietCache('u1', rec())
    const first = readDietCache('u1')
    expect(readDietCache('u1')).toBe(first)
    writeDietCache('u1', rec({ v: 3 }))
    expect(readDietCache('u1')).not.toBe(first)
    expect(readDietCache('u1').v).toBe(3)
  })

  it('reads anything off shape as no plan', () => {
    const good = () => JSON.parse(JSON.stringify(rec()))
    const broken = [
      '{nope', 'null', '[]',
      { ...good(), v: '2' }, { ...good(), v: null }, { ...good(), plan: undefined },
      { ...good(), plan: { menus: 'x' } }, { ...good(), plan: { menus: [] } }, { ...good(), plan: { menus: [null] } },
      { ...good(), plan: { menus: [{ id: 'a', name: 'A' }] } },
      { ...good(), plan: { menus: [{ id: 'a', meals: [] }] } },
      { ...good(), plan: { menus: [{ id: 'a', name: 'A', meals: [{ id: 'm', name: 'M' }] }] } },
    ]
    const item = edit => { const r = good(); edit(r.plan.menus[0].meals[0].items); return r }
    broken.push(
      item(items => items.push(null)),
      item(items => { delete items[0].per100 }),
      item(items => { delete items[0].amount }),
      item(items => { items[0].measure = { grams: 5 } }),
      item(items => { items[0].subs = 'x' }),
      item(items => { items[0].subs = [{ food: 't2', name: 'Feijão', amount: 1 }] }),
      item(items => { items[1].text = 5 }),
    )
    for (const x of broken) {
      put(x)
      expect(readDietCache('u1'), JSON.stringify(x)).toBeNull()
    }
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
