// Foods of the diet plan: the search over the TACO table and the trainer's own foods, the label
// conversion, and the changes to the own foods document
// ({ _rev, foods: [{ id, name, unit, per100 }], measures: { [foodId]: [{ name, grams }] } }).

export const FOODS_LIMITS = { foods: 1000, measures: 10, name: 80, measureName: 40 }

// normalizeStr of lib/exercises.js, copied so this file does not pull in the exercise catalogue
const normalize = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** A quantity as typed, with a comma or a point; NaN when it is not one. */
export function parseDecimal(str) {
  const s = String(str ?? '').trim()
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return NaN
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) ? n : NaN
}

/** As parseDecimal, but a point or comma before groups of three is thousands ("2.000" is 2000): for what is
 *  counted in thousands and never to three decimals, such as kcal and ml. */
export function parseGrouped(str) {
  const s = String(str ?? '').trim()
  return parseDecimal(/^\d{1,3}([.,]\d{3})+$/.test(s) ? s.replace(/[.,]/g, '') : s)
}

/** Label values for one portion, converted to 100 g or ml; null when they cannot be. */
export function per100FromLabel({ portion, kcal, p, c, f, fib }) {
  const size = parseDecimal(portion)
  if (!(size > 0)) return null
  const out = {}
  for (const [key, raw] of Object.entries({ kcal, p, c, f, fib: String(fib ?? '').trim() || '0' })) {
    const v = Math.round(parseDecimal(raw) / size * 10000) / 100
    if (!(v >= 0 && v <= 10000)) return null
    out[key] = v
  }
  return out
}

/** Every word of the query in the name, in any order; own foods first. */
export function searchFoods(query, own, taco, limit = 50) {
  const words = normalize(query).split(/[\s,]+/).filter(Boolean)
  const matches = food => {
    const name = normalize(food.name)
    return words.every(w => name.includes(w))
  }
  return [...own.filter(matches), ...taco.filter(matches)].slice(0, limit)
}

export const withFood = (doc, food) => ({
  ...doc,
  foods: doc.foods.some(f => f.id === food.id)
    ? doc.foods.map(f => f.id === food.id ? food : f)
    : [...doc.foods, food],
})

export function withoutFood(doc, id) {
  const { [id]: _, ...measures } = doc.measures
  return { ...doc, foods: doc.foods.filter(f => f.id !== id), measures }
}

export const withMeasures = (doc, foodId, measures) => ({
  ...doc,
  measures: { ...doc.measures, [foodId]: measures },
})
