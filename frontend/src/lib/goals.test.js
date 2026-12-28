import { describe, expect, it } from 'vitest'
import { foodItem, textItem } from './diet.js'
import { GENERAL, GOAL_KEYS, gramsOfPercent, percentOfGrams, prescribedGoal, sameGoal } from './goals.js'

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

describe('percent of the calories', () => {
  it('counts 4 kcal a gram of protein and carbohydrate and 9 of fat', () => {
    expect(gramsOfPercent(2000, 30, 'p')).toBe(150)
    expect(gramsOfPercent(2000, 30, 'c')).toBe(150)
    expect(gramsOfPercent(2000, 30, 'f')).toBe(67)
    expect(percentOfGrams(2000, 150, 'p')).toBe(30)
    expect(percentOfGrams(2000, 67, 'f')).toBe(30)
  })
})
