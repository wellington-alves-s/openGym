import { describe, expect, it } from 'vitest'
import { assessmentPrintHTML } from './assessment-print.js'
import { paperDate } from './print-doc.js'

const record = {
  id: 'a1', date: '2026-12-20', concludedAt: 1,
  profile: { sex: 'm', birthDate: '1990-01-01', heightCm: 175 },
  values: { weightKg: 80, skChest: 20, skMidaxillary: 15, skTriceps: 10, skSubscapular: 15, skAbdominal: 20, skSuprailiac: 10, skThigh: 10, waist: 90.043, bnWrist: 5.6, bnFemur: 9.5, bioFat: 18.5, vo2max: 42 },
  note: '<b>Sleep</b>\nmore',
}

describe('assessmentPrintHTML', () => {
  const html = assessmentPrintHTML(record, { owner: 'Ana <A>' })

  it('has the data, the values and the results', () => {
    for (const x of ['Physical assessment', 'Ana &lt;A&gt;', paperDate('2026-12-20'), 'Male', paperDate('1990-01-01'), '175 cm', '80 kg',
      'Chest skinfold', '20 mm', 'Waist', '90.04 cm', 'Body fat (bioimpedance)', '18.5%', '42 ml/kg/min',
      'Sum of skinfolds (7)', '100 mm', 'Jackson and Pollock 7 skinfolds', 'Jackson and Pollock 3 skinfolds', 'Simple composition, calculated from skinfolds', 'Advanced composition, calculated from skinfolds and bones', 'Fat mass', 'Muscle mass',
      'Ideal weight', '56.7 – 76.3 kg', 'BMI', '26.1', 'Estimated maximum heart rate', '184 bpm', '110 – 138 bpm', '166 bpm']) {
      expect(html, x).toContain(x)
    }
  })

  it('shows the reader unit, skinfolds and diameters unchanged', () => {
    const out = assessmentPrintHTML(record, { unit: 'lb' })
    for (const x of ['68.9 in', '176.37 lb', '35.45 in', '20 mm', '5.6 cm', '125 – 168.21 lb']) expect(out, x).toContain(x)
    expect(out).not.toMatch(/\d kg</)
  })

  it('escapes the note and keeps its line breaks', () => {
    expect(html).toContain('&lt;b&gt;Sleep&lt;/b&gt;\nmore')
    expect(html).not.toContain('<b>Sleep')
    expect(html).toContain('white-space: pre-wrap')
  })

  it('says the maximum heart rate was informed, not estimated', () => {
    const out = assessmentPrintHTML({ ...record, values: { hrMax: 190 } })
    expect(out).toContain('190 bpm')
    expect(out).not.toContain('Estimated maximum heart rate')
  })

  it('leaves out what has nothing to show', () => {
    const out = assessmentPrintHTML({ id: 'a2', date: '2026-12-20', profile: {}, values: { waist: 80 }, note: '' })
    expect(out).toContain('Waist')
    for (const x of ['Skinfolds', 'Results', 'composition', 'Note', '>Data<']) expect(out, x).not.toContain(x)
  })
})
