import { describe, expect, it } from 'vitest'
import { foodItem, textItem } from './diet.js'
import { GENERAL, GOAL_KEYS, adjustmentOf, goalBase, gramsOfPercent, percentOfGrams, prescribedGoal, sameGoal } from './goals.js'

const item = foodItem({ id: 't1', name: 'Rice', per100: { kcal: 200, p: 10, c: 20, f: 5, fib: 2 } }, { amount: 100 })
const menuOf = (items, goal) => ({ id: 'm1', name: 'A', meals: [{ id: 'r1', name: 'Lunch', time: null, note: '', items }], ...(goal && { goal }) })

describe('prescribedGoal', () => {
  it('takes a written field as is and the rest from the foods of the menu', () => {
    expect(prescribedGoal({ meals: [], goal: { kcal: 2000 } })).toStrictEqual({ kcal: 2000 })
    expect(prescribedGoal(menuOf([item], { kcal: 1800 }))).toStrictEqual({ kcal: 1800, p: 10, c: 20, f: 5, fib: 2 })
    expect(prescribedGoal(menuOf([item], { kcal: 0, water: 2500 }))).toStrictEqual({ kcal: 0, p: 10, c: 20, f: 5, fib: 2, water: 2500 })
  })

  it('gives no goal for a field nothing informs, rather than 0', () => {
    expect(prescribedGoal(menuOf([textItem('Coffee')]))).toStrictEqual({})
    expect(prescribedGoal(menuOf([textItem('Bar', { kcal: 100 })]))).toStrictEqual({ kcal: 100 })
    expect(prescribedGoal(menuOf([item])).water).toBeUndefined()
    expect(prescribedGoal(null)).toStrictEqual({})
  })
})

describe('sameGoal', () => {
  it('compares the five fields rounded, and absent is not 0', () => {
    expect(GOAL_KEYS).toEqual(['kcal', 'p', 'c', 'f', 'water'])
    expect(GENERAL).toBe('*')
    expect(sameGoal({ kcal: 2000.4 }, { kcal: 2000 })).toBe(true)
    expect(sameGoal({}, {})).toBe(true)
    expect(sameGoal({ kcal: 2000, fib: 3 }, { kcal: 2000 })).toBe(true)
    expect(sameGoal({ kcal: 2000 }, {})).toBe(false)
    expect(sameGoal({ kcal: 0 }, {})).toBe(false)
    expect(sameGoal({}, { water: 0 })).toBe(false)
  })
})

describe('adjustmentOf', () => {
  const menu = (id, name = 'Training', kcal = 2000) => ({ id, name, meals: [], goal: { kcal } })
  const adj = (at, kcal, base = 2000, name = 'Training') => ({ at, name, goal: { kcal }, base: { kcal: base } })
  const a = menu('a'), b = menu('b')

  it('finds the adjustment by the id of the menu, or under * with no menu', () => {
    expect(adjustmentOf({ a: adj(5, 1800) }, a, [a], 1)).toEqual({ id: 'a', goal: { kcal: 1800 }, dropped: false, known: true })
    expect(adjustmentOf({ '*': { at: 5, name: '', goal: { p: 90 }, base: {} } }, null, undefined)).toEqual({ id: '*', goal: { p: 90 }, dropped: false, known: true })
    expect(adjustmentOf({ '*': adj(5, 1800) }, a, [a])).toEqual({ id: 'a', goal: null, dropped: false, known: false })
  })

  it('goes by the name, newest first, only once the id left the plan', () => {
    const goals = { old: adj(5, 1700), older: adj(3, 1600), x: adj(9, 1500, 2000, 'Rest') }
    expect(adjustmentOf(goals, menu('a', ' Training '), [a], 1)).toMatchObject({ id: 'old', goal: { kcal: 1700 }, known: true })
    // two menus named Training: the adjustment of one is not the other's
    expect(adjustmentOf({ a: adj(5, 1800) }, b, [a, b], 1)).toEqual({ id: 'b', goal: null, dropped: false, known: false })
    // with no plan at hand nobody can say which ids left it
    expect(adjustmentOf(goals, a, undefined)).toMatchObject({ goal: null, known: false })
  })

  it('a removal hides older adjustments of the name, not one made since', () => {
    const goals = at => ({ a: { at: 10, gone: true }, old: adj(at, 1700) })
    expect(adjustmentOf(goals(9), a, [a], 1)).toEqual({ id: 'a', goal: null, dropped: false, known: true })
    expect(adjustmentOf(goals(10), a, [a], 1)).toMatchObject({ id: 'old', goal: { kcal: 1700 } })
  })

  it('falls with a new prescription, and says so only when it came after', () => {
    expect(adjustmentOf({ a: adj(5, 1800, 2200) }, a, [a], 9)).toEqual({ id: 'a', goal: null, dropped: true, known: true })
    // made on a publication this device does not have yet: nothing is known about this one
    expect(adjustmentOf({ a: adj(12, 1800, 2200) }, a, [a], 9)).toEqual({ id: 'a', goal: null, dropped: false, known: false })
    expect(adjustmentOf({ a: adj(5, 1800, 2200) }, a, [a])).toMatchObject({ dropped: false })
    expect(adjustmentOf({ a: adj(5, 1800, 2000.4) }, a, [a], 9).goal).toEqual({ kcal: 1800 })
  })

  it('knows nothing when the goals were not read, or name no such menu', () => {
    expect(adjustmentOf(undefined, a, [a], 9)).toEqual({ id: 'a', goal: null, dropped: false, known: false })
    expect(adjustmentOf({}, menu('constructor'), [a], 9).known).toBe(false)
  })

  it('compares with the base as it is stored, held to the limits', () => {
    const big = menuOf(Array.from({ length: 30 }, () => ({ ...item, amount: 5000 })))
    expect(goalBase(big)).toEqual({ kcal: 20000, p: 2000, c: 2000, f: 2000 })
    expect(adjustmentOf({ m1: { at: 5, name: 'A', goal: { kcal: 1800 }, base: goalBase(big) } }, big, [big], 1).goal).toEqual({ kcal: 1800 })
  })
})

describe('percent of the calories', () => {
  it('counts 4 kcal a gram of protein and carbohydrate and 9 of fat', () => {
    expect(gramsOfPercent(2000, 30, 'p')).toBe(150)
    expect(gramsOfPercent(2000, 30, 'c')).toBe(150)
    expect(gramsOfPercent(2000, 30, 'f')).toBe(67)
    expect(percentOfGrams(2000, 150, 'p')).toBe(30)
    expect(percentOfGrams(2000, 67, 'f')).toBe(30)
  })
})
