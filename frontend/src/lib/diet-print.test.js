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

  it('keeps the line breaks of the notes and the meal names as typed', () => {
    const plan = structuredClone(rec.plan)
    plan.note = 'a\nb'
    plan.menus[0].meals[0].note = 'c\nd'
    const out = dietPrintHTML({ ...rec, plan })
    expect(out).toContain('<p class="diet-note">a\nb</p>')
    expect(out).toContain(': c\nd</div>')
    expect(out).toContain('.diet-note { white-space: pre-wrap')
    expect(out).toContain('text-transform: none')
  })

  it('shows the goal of a menu, and no sum for a menu that only has a goal', () => {
    const plan = { until: null, note: '', menus: [{ id: 'a', name: 'Cut', goal: { kcal: 1850, f: 0, water: 2000 }, meals: [{ id: 'm', name: 'Lunch', time: null, note: '', items: [] }] }] }
    const out = dietPrintHTML({ ...rec, plan })
    expect(out).toContain('Goal: 1,850 kcal · Fat 0 g · Water 2,000 ml')
    expect(out).not.toContain('Protein 0 g')
    expect(out).not.toMatch(/>0 kcal/)
    const both = structuredClone(rec.plan)
    both.menus[0].goal = { p: 150 }
    const full = dietPrintHTML({ ...rec, plan: both })
    expect(full).toContain('Goal: Protein 150 g')
    expect(full).toContain('Plan: 100 kcal · Protein 10 g')
    expect(full).not.toContain('Plan: 500 kcal')   // the menu with no goal
  })

  it('escapes whatever people typed', () => {
    expect(html).toContain('&lt;b&gt;Bread&lt;/b&gt;')
    expect(html).toContain('&lt;i&gt;unit')
    expect(html).toContain('Drink water &lt;now&gt;')
    expect(html).not.toMatch(/<b>Bread|<i>unit|<now>/)
  })
})
