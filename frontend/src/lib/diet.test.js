import { describe, expect, it } from 'vitest'
import {
  FOOD_SOURCE, DIET_LIMITS, emptyPlan, foodItem, textItem, itemTotals, mealTotals, menuTotals,
  planHasItems, planHasContent, duplicateMenu, describeAmount, GOAL_LIMITS, hasGoal, planPublishable,
} from './diet.js'
import { FOODS_LIMITS, withFood, withMeasures } from './foods.js'
import * as server from '../../../api/diet.js'

const bread = () => ({ id: 'taco:53', name: 'Pão, trigo, francês', cat: 'Cereais', per100: { kcal: 300, p: 8, c: 58.6, f: 3.1, fib: 2.3 } })
const milk = () => ({ id: 'own:a', name: 'Leite integral', unit: 'ml', per100: { kcal: 60, p: 3, c: 5, f: 3, fib: 0 } })
const unit = count => ({ name: 'unidade', grams: 50, count })
const meal = (...items) => ({ id: 'm1', name: 'Café da manhã', time: '07:00', note: '', items })
const planOf = (...items) => { const p = emptyPlan('Dia de treino'); p.menus[0].meals = [meal(...items)]; return p }

describe('emptyPlan, foodItem, textItem', () => {
  it('starts with one named menu and no meals', () => {
    const plan = emptyPlan('Descanso')
    expect(plan).toEqual({ until: null, note: '', menus: [{ id: expect.stringMatching(/^[\w-]{1,64}$/), name: 'Descanso', meals: [] }] })
    expect(emptyPlan('x').menus[0].id).not.toBe(plan.menus[0].id)
  })

  it('takes the amount as typed, or count times the measure', () => {
    expect(foodItem(bread(), { amount: 80 })).toEqual({ food: 'taco:53', name: 'Pão, trigo, francês', unit: 'g', per100: bread().per100, amount: 80 })
    expect(foodItem(milk(), { amount: 200 }).unit).toBe('ml')
    expect(foodItem(bread(), { measure: unit(2) })).toMatchObject({ amount: 100, measure: { name: 'unidade', grams: 50, count: 2 } })
  })

  it('meia unidade de 50 g vale 25 g', () => {
    const item = foodItem(bread(), { measure: unit(0.5) })
    expect(item.amount).toBe(25)
    expect(itemTotals(item).kcal).toBe(75)
  })

  it('mudar o alimento ou a medida depois de foodItem não muda o item', () => {
    const food = bread(), measure = unit(1)
    const item = foodItem(food, { measure })
    food.name = 'outro'; food.per100.kcal = 1; measure.grams = 999; measure.name = 'outra'
    expect(item).toMatchObject({ name: 'Pão, trigo, francês', amount: 50, measure: { name: 'unidade', grams: 50, count: 1 } })
    expect(item.per100.kcal).toBe(300)
  })

  it('keeps only the numbers a text item was given, zero included', () => {
    expect(textItem('café')).toEqual({ text: 'café' })
    expect(textItem('café', { kcal: 0, p: NaN, c: undefined, f: null, fib: 3 })).toEqual({ text: 'café', kcal: 0 })
  })
})

describe('totals', () => {
  it('a text item with no value adds nothing and has no totals of its own', () => {
    expect(itemTotals(textItem('café'))).toBe(null)
    expect(itemTotals(textItem('doce', { kcal: 90 }))).toEqual({ kcal: 90, p: 0, c: 0, f: 0, fib: 0 })
  })

  it('substituição não entra no total', () => {
    const item = { ...foodItem(bread(), { amount: 100 }), subs: [foodItem(milk(), { amount: 500 }), textItem('x', { kcal: 999 })] }
    expect(mealTotals(meal(item))).toEqual({ ...itemTotals(item), partial: false })
  })

  it('item principal de texto sem kcal marca partial', () => {
    expect(mealTotals(meal(textItem('café'))).partial).toBe(true)
    const some = mealTotals(meal(textItem('bolo', { p: 4, c: 30, f: 5 })))
    expect(some).toEqual({ kcal: 0, p: 4, c: 30, f: 5, fib: 0, partial: true })
  })

  it('texto com kcal entra e não marca se tiver kcal, p, c e f', () => {
    expect(mealTotals(meal(textItem('whey', { kcal: 120, p: 24, c: 3, f: 0 })))).toEqual({ kcal: 120, p: 24, c: 3, f: 0, fib: 0, partial: false })
    expect(mealTotals(meal(textItem('doce', { kcal: 90 })))).toMatchObject({ kcal: 90, partial: true })
  })

  it('totais somam sem arredondar', () => {
    const items = [1, 2, 3].map(() => foodItem({ ...bread(), per100: { kcal: 33.4, p: 0, c: 0, f: 0, fib: 0 } }, { amount: 100 }))
    expect(mealTotals(meal(...items)).kcal).toBeCloseTo(100.2, 10)
  })

  it('a menu adds every meal and carries partial up', () => {
    const menu = { id: 'a', name: 'A', meals: [meal(foodItem(bread(), { amount: 100 })), meal(foodItem(milk(), { amount: 100 }), textItem('café'))] }
    const totals = menuTotals(menu)
    expect(totals.kcal).toBe(360)
    expect(totals.fib).toBeCloseTo(2.3)
    expect(totals.partial).toBe(true)
    expect(menuTotals({ id: 'b', name: 'B', meals: [] })).toEqual({ kcal: 0, p: 0, c: 0, f: 0, fib: 0, partial: false })
  })
})

describe('planHasItems, duplicateMenu, describeAmount', () => {
  it('has items only when some meal of some menu does', () => {
    expect(planHasItems(null)).toBe(false)
    expect(planHasItems(emptyPlan('A'))).toBe(false)
    expect(planHasItems(planOf())).toBe(false)
    expect(planHasItems(planOf(textItem('café')))).toBe(true)
  })

  it('has content with a plan note, a second menu or any meal; an untouched draft has none', () => {
    const fresh = emptyPlan('A')
    expect(planHasContent(null)).toBe(false)
    expect(planHasContent(fresh)).toBe(false)
    expect(planHasContent({ ...fresh, until: '2027-01-31', note: '  ' })).toBe(false)
    expect(planHasContent({ ...fresh, note: 'water' })).toBe(true)
    expect(planHasContent({ ...fresh, menus: [fresh.menus[0], { id: 'x', name: 'B', meals: [] }] })).toBe(true)
    expect(planHasContent(planOf())).toBe(true)
  })

  it('duplicar cardápio troca todos os ids e não altera o original', () => {
    const plan = planOf(foodItem(bread(), { measure: unit(1) }))
    plan.menus[0].meals.push({ ...meal(textItem('café')), id: 'm2' })
    const snap = JSON.stringify(plan)
    const next = duplicateMenu(plan, plan.menus[0].id, 'Descanso')
    expect(JSON.stringify(plan)).toBe(snap)
    expect(next.menus).toHaveLength(2)
    const [a, b] = next.menus
    expect(b.name).toBe('Descanso')
    const ids = [a.id, b.id, ...a.meals.map(m => m.id), ...b.meals.map(m => m.id)]
    expect(new Set(ids).size).toBe(ids.length)
    expect(b.meals.map(m => m.items)).toEqual(a.meals.map(m => m.items))
    b.meals[0].items[0].per100.kcal = 1
    expect(a.meals[0].items[0].per100.kcal).toBe(300)
    expect(server.checkPlan(next)).toBe(null)
    expect(duplicateMenu(plan, 'nope', 'x')).toBe(plan)
  })

  it('describes the amount', () => {
    const half = (33.5).toLocaleString(undefined, { maximumFractionDigits: 2 })
    expect(describeAmount(textItem('café'))).toBe('')
    expect(describeAmount(foodItem(bread(), { amount: 100 }))).toBe('100 g')
    expect(describeAmount(foodItem(milk(), { amount: 250 }))).toBe('250 ml')
    expect(describeAmount(foodItem(milk(), { amount: 33.5 }))).toBe(`${half} ml`)
    expect(describeAmount(foodItem(bread(), { measure: unit(1) }))).toBe('1 unidade (50 g)')
    expect(describeAmount(foodItem(bread(), { measure: unit(2) }))).toBe('2 × unidade (100 g)')
    // no thousands separator: "1,500 g" reads as 1.5 g in pt-BR
    expect(describeAmount(foodItem(bread(), { amount: 1500 }))).toBe('1500 g')
    expect(describeAmount(foodItem(bread(), { measure: unit(30) }))).toBe('30 × unidade (1500 g)')
  })
})

describe('parity with api/diet.js', () => {
  it('the common limits are the same', () => {
    const { versions, ...common } = server.DIET_LIMITS
    expect(versions).toBe(50)
    expect(common).toEqual(DIET_LIMITS)
    expect(server.FOODS_LIMITS).toEqual(FOODS_LIMITS)
    expect(FOOD_SOURCE).toBe('TACO, 4ª edição, NEPA/UNICAMP')
  })

  it('a plan built here passes the server check, as main item and as sub', () => {
    const items = [
      foodItem(bread(), { amount: 80 }), foodItem(milk(), { measure: unit(0.5) }),
      textItem('café'), textItem('whey', { kcal: 120, p: 24, c: 3, f: 0 }),
    ]
    expect(server.checkPlan(emptyPlan('A'))).toBe(null)
    expect(server.checkPlan(planOf(...items.map(item => ({ ...item, subs: items }))))).toBe(null)
  })

  it('a foods document built here passes the server check', () => {
    const doc = withMeasures(withFood({ _rev: 0, foods: [], measures: {} }, milk()), 'taco:53', [{ name: 'unidade', grams: 50 }])
    expect(server.checkFoods(doc)).toBe(null)
  })
})

describe('goal of a menu', () => {
  const only = goal => ({ until: null, note: '', menus: [{ id: 'm', name: 'A', meals: [], ...(goal && { goal }) }] })

  it('has the same limits as the server', () => {
    expect(GOAL_LIMITS).toEqual(server.GOAL_LIMITS)
  })

  it('is there with any key, 0 included', () => {
    expect([undefined, null, { meals: [] }, { goal: {} }].map(hasGoal)).toEqual([false, false, false, false])
    expect(hasGoal({ goal: { kcal: 0 } })).toBe(true)
  })

  it('alone is content, and enough to publish', () => {
    expect(planHasContent(only({ kcal: 1 }))).toBe(true)
    expect(planPublishable(only({ kcal: 1 }))).toBe(true)
    expect(planPublishable(planOf(textItem('café')))).toBe(true)
    expect([null, only(), only({}), planOf()].map(planPublishable)).toEqual([false, false, false, false])
    expect(planHasContent(only({}))).toBe(false)
  })
})
