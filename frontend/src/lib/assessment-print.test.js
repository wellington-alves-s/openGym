// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { assessmentPrintHTML } from './assessment-print.js'
import { esc, paperDate } from './print-doc.js'
import { WELLS_SOURCE } from './assessment-tests.js'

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

describe('the tests, the posture and what comes next on paper', () => {
  const full = {
    ...record,
    tests: {
      wells: { cm: 40, zero: 26, note: 'ok' },
      situps: { reps: 30, note: '<script>a()</script>\nsecond line' },
      oneRm: [{ exId: 'trainer-only', name: '<i>Sled</i>', kg: 100, reps: 2, note: 'n' }],
      custom: [{ name: '<u>Gap</u>', unit: '<s>', value: -5 }],
    },
    posture: { knees: { devs: { valgus: 'l' }, note: '<em>watch</em>' } },
    nextDate: '2027-03-01', fatGoal: 18,
  }
  const html = assessmentPrintHTML(full, { unit: 'lb' })

  it('has each test, its analysis, the level with its source, the posture with its side and what comes next', () => {
    for (const x of ['>Tests<', 'Sit and reach', '40 cm, zero at 26 cm', 'Excellent', esc('Source: ' + WELLS_SOURCE), 'Sit-ups in 1 minute', '30 reps',
      '220.46 lb × 2 reps', '>Posture<', 'Knees', 'Valgus: Left', '>Follow-up<', 'Next assessment', paperDate('2027-03-01'), 'Body fat goal', '18%']) {
      expect(html, x).toContain(x)
    }
    expect(html.indexOf('>Tests<')).toBeGreaterThan(html.indexOf('>Note<'))
  })

  it('escapes everything typed, and keeps the line breaks of an analysis', () => {
    for (const x of ['&lt;script&gt;a()&lt;/script&gt;\nsecond line', '&lt;i&gt;Sled&lt;/i&gt;', '&lt;u&gt;Gap&lt;/u&gt;', '-5 &lt;s&gt;', '&lt;em&gt;watch&lt;/em&gt;']) expect(html, x).toContain(x)
    for (const x of ['<script>a', '<i>Sled', '<u>Gap', '<em>watch']) expect(html, x).not.toContain(x)
  })

  it('keeps the heading with the first result and each result with its analysis, and lets the rest flow', () => {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const heading = [...doc.querySelectorAll('.sec-h')].find(h => h.textContent === 'Tests')
    const first = heading.closest('.keep')
    expect([...first.querySelectorAll('.as-k')].map(k => k.textContent)).toEqual(['Sit and reach'])
    expect(first.querySelector('.as-note').textContent).toBe('ok')
    const rest = first.nextElementSibling
    expect(rest.closest('.keep')).toBeNull()
    expect([...rest.querySelectorAll('.as-k')].map(k => k.textContent)).toContain('<u>Gap</u>')
    for (const note of rest.querySelectorAll('.as-note')) expect(note.closest('tbody.keep').querySelectorAll('.as-k')).toHaveLength(1)
  })

  it('adds no section to a record without them', () => {
    const out = assessmentPrintHTML(record)
    for (const x of ['>Tests<', '>Posture<', '>Follow-up<', 'Source:']) expect(out, x).not.toContain(x)
  })
})

describe('a record with only tests or only posture, on paper', () => {
  const only = part => assessmentPrintHTML({ id: 'a3', date: '2026-12-20', profile: {}, values: {}, note: '', ...part })
  const headings = html => [...html.matchAll(/<h2 class="sec-h">([^<]*)</g)].map(m => m[1])

  it('prints the tests alone, without the posture caveat', () => {
    const out = only({ tests: { situps: { reps: 30 } } })
    expect(headings(out)).toEqual(['Tests'])
    expect(out).toContain('30 reps')
    expect(out).not.toContain('diagnosis')
  })

  it('prints the posture alone, saying it is not a diagnosis', () => {
    const out = only({ posture: { knees: { devs: { valgus: 'l' } } } })
    expect(headings(out)).toEqual(['Posture'])
    expect(out).toContain('Observation, not a diagnosis.')
    expect(out).toContain('Valgus: Left')
  })
})
