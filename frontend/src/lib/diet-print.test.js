import { describe, expect, it } from 'vitest'
import { FOOD_SOURCE, foodItem, textItem } from './diet.js'
import { dietPrintHTML } from './diet-print.js'
import { paperDate } from './print-doc.js'

const food = (name, kcal = 100) => ({ id: name, name, per100: { kcal, p: 10, c: 20, f: 5, fib: 2 } })
const rec = {
  v: 3, at: new Date(2026, 11, 20, 12).getTime(),
  plan: {
    until: '2027-01-31', note: 'Drink water <now>',
    menus: [
      { id: 'a', name: 'Training day', meals: [{ id: 'm1', name: 'Breakfast', time: '07:00', note: 'No sugar', items: [
        { ...foodItem(food('<b>Bread</b>'), { measure: { name: '<i>unit', grams: 50, count: 2 } }), subs: [foodItem(food('Tapioca'), { amount: 45 })] },
        textItem('Black coffee'),
      ] }] },
      { id: 'b', name: 'Rest day', meals: [{ id: 'm2', name: 'Lunch', time: null, note: '', items: [foodItem(food('Rice', 250), { amount: 200 })] }] },
    ],
  },
}

describe('dietPrintHTML', () => {
  const html = dietPrintHTML(rec, { owner: 'Ana <A>' })

  it('has every menu, meal, item and substitution, with dates, name and source', () => {
    for (const x of ['Meal plan', 'Training day', 'Rest day', 'Breakfast', '07:00', 'Lunch', 'Black coffee', 'or Tapioca', 'No sugar', FOOD_SOURCE, paperDate('2026-12-20'), paperDate('2027-01-31'), 'Ana &lt;A&gt;']) {
      expect(html, x).toContain(x)
    }
  })

  it('totals each menu without the substitutions, and says when a total is partial', () => {
    expect(html).toContain('100 kcal · Protein 10 g · Carbohydrate 20 g · Fat 5 g · Fibre 2 g')
    expect(html).toContain('500 kcal · Protein 20 g · Carbohydrate 40 g · Fat 10 g · Fibre 4 g')
    expect(html.split('Does not include items without values.').length).toBeGreaterThan(1)
  })

  it('escapes whatever people typed', () => {
    expect(html).toContain('&lt;b&gt;Bread&lt;/b&gt;')
    expect(html).toContain('&lt;i&gt;unit')
    expect(html).toContain('Drink water &lt;now&gt;')
    expect(html).not.toMatch(/<b>Bread|<i>unit|<now>/)
  })
})
