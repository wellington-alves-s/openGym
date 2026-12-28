import { describe, it, expect } from 'vitest'
import { TACO } from './taco-data.js'
import { FOODS_LIMITS, parseDecimal, parseGrouped, per100FromLabel, searchFoods, withFood, withoutFood, withMeasures } from './foods.js'

const byId = id => TACO.find(f => f.id === id)
const per100 = { kcal: 100, p: 1, c: 2, f: 3, fib: 0 }

describe('TACO table', () => {
  it('has the 593 analysed foods', () => {
    expect(TACO).toHaveLength(593)
    expect(new Set(TACO.map(f => f.id)).size).toBe(593)
    expect(TACO.every(f => f.name && f.cat)).toBe(true)
  })

  it('leaves out the four foods still under analysis', () => {
    expect(byId('taco:450')).toBeUndefined()
    expect(byId('taco:457')).toBeUndefined()
    expect(byId('taco:458')).toBeUndefined()
    expect(byId('taco:591')).toBeUndefined()
  })

  it('matches the spreadsheet on samples', () => {
    expect(byId('taco:1')).toMatchObject({ name: 'Arroz, integral, cozido', cat: 'Cereais e derivados', per100: { kcal: 123.53, p: 2.59, c: 25.81, f: 1, fib: 2.75 } })
    expect(byId('taco:260').per100).toMatchObject({ kcal: 884, p: 0, c: 0, f: 100 }) // NA is 0
    expect(byId('taco:517').per100.kcal).toBe(0)
    expect(byId('taco:472').per100).toMatchObject({ kcal: 215.66, p: 0, c: 0, f: 0 }) // the table's kcal
    expect(byId('taco:280').per100.fib).toBe(0) // fibre under analysis: the food stays
    expect(byId('taco:597').cat).toBe('Nozes e sementes')
  })

  it('has no negative value', () => {
    expect(TACO.every(f => Object.values(f.per100).every(v => v >= 0))).toBe(true)
  })
})

describe('searchFoods', () => {
  it('takes the words in any order, without accents', () => {
    const names = searchFoods('arroz cozido', [], TACO).map(f => f.name)
    expect(names).toContain('Arroz, tipo 1, cozido')
    expect(searchFoods('cozido, arroz', [], TACO).map(f => f.name)).toEqual(names)
    expect(searchFoods('acucar', [], TACO).length).toBeGreaterThan(0)
    expect(searchFoods('AÇÚCAR', [], TACO)).toEqual(searchFoods('acucar', [], TACO))
  })

  it('lists own foods first, up to the limit', () => {
    const own = [{ id: 'own:1', name: 'Arroz da casa', unit: 'g', per100 }]
    expect(searchFoods('arroz', own, TACO)[0].id).toBe('own:1')
    expect(searchFoods('', own, TACO)).toHaveLength(50)
    expect(searchFoods('arroz', own, TACO, 2)).toHaveLength(2)
  })
})

describe('parseGrouped', () => {
  it('reads groups of three as thousands, and anything else as parseDecimal does', () => {
    for (const [text, n] of [['2.000', 2000], ['1,500', 1500], [' 25.000 ', 25000], ['1.234.567', 1234567], ['2000', 2000], ['12,5', 12.5], ['1.50', 1.5], ['1.2345', 1.2345], ['1234.567', 1234.567]]) {
      expect(parseGrouped(text)).toBe(n)
    }
    for (const bad of ['', 'x', '1.500,', '1.2.3']) expect(parseGrouped(bad)).toBeNaN()
  })
})

describe('parseDecimal', () => {
  it('accepts a comma or a point', () => {
    expect(parseDecimal('12,5')).toBe(12.5)
    expect(parseDecimal(' 12.5 ')).toBe(12.5)
    expect(parseDecimal(',5')).toBe(0.5)
    expect(parseDecimal('30')).toBe(30)
  })

  it('is NaN for anything else', () => {
    for (const bad of ['', '  ', undefined, null, 'abc', '1,2,3', '1.234,5', '0x10', '1e3', 'Infinity', '12 g', ',', '9'.repeat(400)])
      expect(parseDecimal(bad)).toBeNaN()
  })
})

describe('per100FromLabel', () => {
  const label = { portion: '30', kcal: '120', p: '3,6', c: '20', f: '2', fib: '' }

  it('converts a label portion to 100 g with 2 decimals', () => {
    expect(per100FromLabel(label)).toEqual({ kcal: 400, p: 12, c: 66.67, f: 6.67, fib: 0 })
    expect(per100FromLabel({ ...label, portion: '12,5', fib: '1,5' })).toEqual({ kcal: 960, p: 28.8, c: 160, f: 16, fib: 12 })
    expect(per100FromLabel({ portion: '100', kcal: '10000', p: '0', c: '0', f: '0' })).toEqual({ kcal: 10000, p: 0, c: 0, f: 0, fib: 0 })
  })

  it('is null when a field is missing, invalid or out of range', () => {
    expect(per100FromLabel({ portion: '0', kcal: '1', p: '0', c: '0', f: '0' })).toBeNull()
    for (const key of ['portion', 'kcal', 'p', 'c', 'f']) {
      expect(per100FromLabel({ ...label, [key]: '' })).toBeNull()
      expect(per100FromLabel({ ...label, [key]: 'x' })).toBeNull()
      expect(per100FromLabel({ ...label, [key]: '-1' })).toBeNull()
    }
    expect(per100FromLabel({ ...label, fib: 'x' })).toBeNull()
    expect(per100FromLabel({ ...label, fib: '-1' })).toBeNull()
    expect(per100FromLabel({ ...label, portion: '1', kcal: '101' })).toBeNull() // 10100 per 100
  })
})

describe('the own foods document', () => {
  const freeze = o => { Object.values(o).forEach(v => { if (v && typeof v === 'object') freeze(v) }); return Object.freeze(o) }
  const doc = freeze({
    _rev: 4,
    foods: [{ id: 'own:a', name: 'Pão', unit: 'g', per100 }, { id: 'own:b', name: 'Suco', unit: 'ml', per100 }],
    measures: { 'own:a': [{ name: 'fatia', grams: 25 }], 'taco:1': [{ name: 'colher', grams: 20 }] },
  })

  it('adds or replaces a food by id', () => {
    const changed = withFood(doc, { id: 'own:a', name: 'Pão integral', unit: 'g', per100 })
    expect(changed.foods.map(f => f.name)).toEqual(['Pão integral', 'Suco'])
    expect(changed).toMatchObject({ _rev: 4, measures: doc.measures })
    expect(withFood(doc, { id: 'own:c', name: 'Mel', unit: 'g', per100 }).foods.map(f => f.id)).toEqual(['own:a', 'own:b', 'own:c'])
    expect(doc.foods).toHaveLength(2)
  })

  it('takes the measures away with the food', () => {
    const changed = withoutFood(doc, 'own:a')
    expect(changed.foods.map(f => f.id)).toEqual(['own:b'])
    expect(changed.measures).toEqual({ 'taco:1': [{ name: 'colher', grams: 20 }] })
    expect(doc.measures['own:a']).toHaveLength(1)
  })

  it('replaces the measures of one food', () => {
    const cup = [{ name: 'xícara', grams: 200 }]
    expect(withMeasures(doc, 'own:b', cup).measures).toEqual({ ...doc.measures, 'own:b': cup })
    expect(withMeasures(doc, 'taco:1', cup).measures['taco:1']).toEqual(cup)
    expect(doc.measures['taco:1']).toEqual([{ name: 'colher', grams: 20 }])
  })

  it('states the limits', () => {
    expect(FOODS_LIMITS).toEqual({ foods: 1000, measures: 10, name: 80, measureName: 40 })
  })
})
