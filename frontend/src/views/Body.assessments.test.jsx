// @vitest-environment happy-dom
// The trainer's assessments in the Body screen: shown and marked, field by field, and never written.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ charts: [], refresh: vi.fn() }))
vi.mock('../lib/api.js', async load => ({ ...(await load()), api: vi.fn(() => Promise.reject(new Error('offline'))), beacon: vi.fn() }))
vi.mock('../lib/assessment-sync.js', () => ({ refreshAssessments: mocks.refresh }))
vi.mock('../components/LineChart.jsx', () => ({ default: props => { mocks.charts.push(props); return null } }))

import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { bindUI } from '../components/ui.jsx'
import { writeAssessmentCache } from '../lib/assessment-cache.js'
import { isoOf } from '../lib/format.js'
import { setLang, t } from '../lib/i18n.js'
import { ADVANCED_MEASUREMENT_KEYS, normalizeMeasurementsState } from '../lib/measurements.js'
import { setNav } from '../lib/nav.js'
import { studentView } from '../lib/student-view.js'
import { weighInsSheet } from '../sheets.jsx'
import Body from './Body.jsx'

bindUI(useUI)
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const MARK = 'Trainer assessment'
const ago = n => isoOf(new Date(Date.now() - n * 86400000))
const D1 = ago(9), D2 = ago(5), D3 = ago(1)
const FOLDS = { skChest: 20, skMidaxillary: 15, skTriceps: 10, skSubscapular: 15, skAbdominal: 20, skSuprailiac: 10, skThigh: 10 }
const MAN = { sex: 'm', birthDate: '1990-01-01', heightCm: 175 }
const rec = (id, date, values, extra) => ({ id, date, profile: {}, values, note: '', concludedAt: 1, ...extra })

const mounted = []
let where, navTo
function Where() { where = useLocation(); return null }
function render(el, url = '/body') {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push([root, host])
  act(() => root.render(<MemoryRouter initialEntries={[url]}>{el}<Where /></MemoryRouter>))
  return host
}
const topSheet = () => { const s = useUI.getState().sheets.at(-1); return render(s.render(() => useUI.getState().closeSheet(s.id))) }
const click = el => act(() => { el.click() })
const button = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === text || b.getAttribute('aria-label') === text)
const rows = host => [...host.querySelectorAll('[data-week] .list > *')]
const trash = el => el.querySelector('[aria-label="Delete weigh-in"]')
const card = (host, title) => [...host.querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent === title)
const S = () => useStore.getState().S
const chart = h => mocks.charts.filter(c => c.h === h).at(-1)

function seed(state, records) {
  localStorage.clear()
  useStore.setState({ S: normalizeMeasurementsState({ ...structuredClone(DEF), unit: 'kg', ...state }), user: { id: 'u1', role: 'student' }, config: null })
  writeAssessmentCache('u1', records)
}
const viewOf = (data, assessments, over = {}) => ({
  ...studentView('s1', { data, shares: { measures: true, photos: true, extras: true, assessments: true }, linkedAt: 1, versions: [] }),
  paths: { body: '/students/s1/body', photos: '/students/s1/photos' }, assessments, ...over,
})

beforeEach(() => {
  mocks.charts = []
  mocks.refresh.mockClear()
  navTo = vi.fn()
  setNav(navTo)
  useUI.setState({ sheets: [], toastMsg: '' })
})
afterEach(() => act(() => { mounted.splice(0).forEach(([root, host]) => { root.unmount(); host.remove() }) }))

describe('the weight', () => {
  const both = () => seed({ bodyweight: [{ d: D1, w: 82, t: 1 }, { d: D3, w: 70, t: 2 }] }, [rec('a1', D3, { weightKg: 80 })])

  it('the current weight, the change, the chart and the BMI read the trainer\'s, marked', () => {
    both()
    act(() => useStore.setState({ S: { ...S(), heightCm: 175 } }))
    const host = render(<Body />)
    expect(mocks.refresh).toHaveBeenCalledWith('u1')
    expect(host.querySelector('.bw-head').textContent).toContain('80 kg')
    expect(host.querySelector('.bw-head').textContent).toContain('-2 kg')
    expect(host.textContent).toContain('26.1')
    expect(chart(160).points.map(p => [p.d, p.y, p.note])).toEqual([[D1, 82, undefined], [D3, 80, MARK]])
    click(button(host, MARK))
    expect([where.pathname, where.state]).toEqual(['/assessments/a1', { from: '/body' }])
  })

  it('All weigh-ins: a marked row has no trash and opens the assessment; the student\'s keep theirs', () => {
    both()
    click(button(render(<Body />), 'All weigh-ins'))
    const [first, second] = rows(topSheet())
    expect(first.textContent).toContain('80 kg')
    expect(first.textContent).toContain(MARK)
    expect(trash(first)).toBeNull()
    expect(second.textContent).not.toContain(MARK)
    expect(trash(second)).not.toBeNull()
    click(first)
    expect(navTo).toHaveBeenCalledWith('/assessments/a1', { state: { from: '/body' } })
    expect(useUI.getState().sheets).toEqual([])
  })

  it('the same sheet from elsewhere shows only the student\'s', () => {
    both()
    weighInsSheet()
    const list = topSheet()
    expect(list.textContent).toContain('70 kg')
    expect(list.textContent).not.toContain(MARK)
    expect(rows(list).every(trash)).toBe(true)
  })

  it('a sheet with only a waist leaves the weigh-in of that day unmarked, and deletable', () => {
    seed({ bodyweight: [{ d: D1, w: 82, t: 1 }, { d: D3, w: 70, t: 2 }] }, [rec('a1', D3, { waist: 80 }), rec('a2', D1, { weightKg: 90 })])
    const host = render(<Body />)
    expect(host.querySelector('.bw-head').textContent).not.toContain(MARK)
    click(button(host, 'All weigh-ins'))
    const row = rows(topSheet())[0]
    expect(row.textContent).not.toContain(MARK)
    click(trash(row))
    click(button(topSheet(), 'Delete'))
    expect(S().bodyweight).toMatchObject([{ d: D1, w: 82 }])   // the one the trainer's covers is untouched
  })

  it('the weekly rate sheet says the same trend as the card', () => {
    seed({ bodyweight: [] }, [18, 15, 12, 9, 6, 3, 0].map((n, i) => rec('a' + i, ago(n), { weightKg: 80 - i })))
    const host = render(<Body />)
    const trend = host.querySelector('.bw-rate-t').textContent
    expect(trend).toContain('Trend')
    click(host.querySelector('.bw-rate'))
    expect(topSheet().textContent).toContain(trend)
  })

  it('saving a goal says the distance from the weight on the card', () => {
    both()
    click(button(render(<Body />), 'Goal'))
    const sheet = topSheet()
    const input = sheet.querySelector('.bw-read input')
    expect(input.value).toBe('70')   // it is saved as it stands: the student's own, never the trainer's
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '75')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    click(button(sheet, 'Save goal'))
    expect(useUI.getState().toastMsg).toBe('Goal set: 75 kg (5 to go)')
    expect(S().targetW).toBe(75)
    expect(S().bodyweight.map(b => b.w)).toEqual([82, 70])
  })

  it('a goal saved without editing is the student\'s own weight, or 70 with none, not the trainer\'s', () => {
    both()
    click(button(render(<Body />), 'Goal'))
    click(button(topSheet(), 'Save goal'))
    expect(S().targetW).toBe(70)
    expect(useUI.getState().toastMsg).toBe('Goal set: 70 kg (10 to go)')

    seed({}, [rec('a1', D3, { weightKg: 80 })])
    click(button(render(<Body />), 'Goal'))
    click(button(topSheet(), 'Save goal'))
    expect(S().targetW).toBe(70)
  })

  it('the photo of a day shows the weight of that day', () => {
    const m = { kind: 'image', hash: '1'.repeat(64), mime: 'image/jpeg', size: 10, width: 4, height: 3, at: 1 }
    seed({ workouts: [{ id: 'w', d: D3, start: 1, entries: [], media: [m] }] }, [rec('a1', D3, { weightKg: 80 })])
    expect(render(<Body />).querySelector('.body-photos').textContent).toContain('80 kg')
  })
})

describe('the measurements', () => {
  const url = '/body?tab=measurements'

  it('marks the rows and the points of the trainer, field by field, with no edit or delete', () => {
    seed({ measurementEnabled: ['hips'], measurements: [{ d: D1, waist: 90 }, { d: D2, hips: 99 }] },
      [rec('a1', D3, { waist: 85 }), rec('a2', D2, { weightKg: 80 })])
    const host = render(<Body />, url)
    const [top, mid, low] = host.querySelectorAll('.measure-history')
    expect(top.textContent).toContain(MARK)
    expect(top.textContent).toContain('Waist 85 cm')   // the field is off
    expect(top.querySelector('button')).toBeNull()
    for (const row of [mid, low]) {
      expect(row.textContent).not.toContain(MARK)
      expect(button(row, 'Edit')).toBeTruthy()
      expect(button(row, 'Delete')).toBeTruthy()
    }
    expect(chart(170).points.map(p => [p.y, p.note])).toEqual([[90, undefined], [85, MARK]])
    click(top)
    expect([where.pathname, where.state]).toEqual(['/assessments/a1', { from: '/body' }])
  })

  it('a marked row counts and shows only what the sheet has, not the student\'s of that day', () => {
    seed({ measurementEnabled: ['chest', 'waist', 'hips'], measurements: [{ d: D3, chest: 100, waist: 90, hips: 99, upperArmLeft: 35 }] },
      [rec('a1', D3, { thighLeft: 55, weightKg: 80 })])
    const text = render(<Body />, url).querySelector('.measure-history').textContent
    expect(text).toContain('1 measurement · ' + MARK)
    expect(text).toContain('Left thigh 55 cm')
    expect(text).not.toMatch(/Chest|Waist|Hips|arm/)
  })

  it('the Assessment card shows what only a sheet has, and is not there without it', () => {
    seed({}, [rec('a1', D1, { bioMuscle: 40, bioFat: 20 }), rec('a2', D3, { bioMuscle: 41, hrRest: 58 })])
    const host = render(<Body />, url)
    const box = card(host, 'Assessment')
    expect(box.textContent).toContain('Muscle mass')
    expect(chart(150).points.map(p => [p.y, p.note])).toEqual([[40, MARK], [41, MARK]])
    click(box.querySelector('.measure-select button'))
    const pick = topSheet()
    expect(pick.textContent).toContain('Resting heart rate')
    expect(pick.textContent).not.toMatch(/bioimpedance|Waist/)

    seed({}, [rec('a1', D1, { bioFat: 20, waist: 80, weightKg: 80 })])
    expect(card(render(<Body />, url), 'Assessment')).toBeUndefined()
  })
})

describe('the test charts', () => {
  const url = '/body?tab=measurements'
  const LONG = 'Grip'.repeat(15)
  const all = [
    rec('a1', D1, {}, { tests: { wells: { cm: 22, zero: 23 }, situps: { reps: 1 }, pushups: { reps: 1, knees: false } }, posture: { head: { devs: { forward: true } } } }),
    rec('a2', D3, {}, { tests: {
      wells: { cm: 24.996, zero: 26 }, pushups: { reps: 12, knees: true },
      oneRm: [{ exId: 'trainer-only', name: 'Sled', kg: 100, reps: 1, formula: 'epley', est: 100.125 }],
      custom: [{ name: LONG, unit: 's', value: 1.125 }],
    } }),
  ]
  const big = box => box.querySelector('.row.between b').textContent
  const open = box => { click(box.querySelector('.measure-select button')); return topSheet() }
  const pick = (box, label) => click(button(open(box), label))

  it('only tests bring the card: one entry per test, the reach on the 26 cm zero', () => {
    seed({}, all)
    const host = render(<Body />, url)
    const box = card(host, 'Assessment')
    expect(box.querySelector('.measure-select').textContent).toContain('Sit and reach (zero at 26 cm)')
    expect(big(box)).toBe('24.996 cm')
    expect(chart(150).points.map(p => [p.d, p.y, p.note])).toEqual([[D1, 25, MARK], [D3, 24.996, MARK]])
    expect([...open(box).querySelectorAll('.lrow-t')].map(e => e.textContent))
      .toEqual(['Sit and reach (zero at 26 cm)', 'Sit-ups in 1 minute', 'Push-ups', 'Push-ups on the knees', 'Estimated 1RM: Sled', LONG + ' (s)'])
    useUI.setState({ sheets: [] })
    for (const name of ['Sit-ups in 1 minute', 'Push-ups']) {
      pick(box, name)
      expect(big(box)).toBe('1 rep')
    }
    pick(box, 'Push-ups on the knees')
    expect(big(box)).toBe('12 reps')
    expect(chart(150).points.map(p => p.y)).toEqual([12])
    pick(box, 'Estimated 1RM: Sled')
    expect(big(box)).toBe('100.125 kg')
    pick(box, LONG + ' (s)')
    expect(big(box)).toBe('1.125 s')
    // A name with no spaces wraps, in the row and in the list, instead of widening them.
    expect(box.querySelector('.lrow-v span').style.overflowWrap).toBe('anywhere')
    expect(open(box).querySelector('.lrow-t span').style.overflowWrap).toBe('anywhere')
  })

  it('comes after the values; in lb only the 1RM changes unit, the reach and the jumps stay in cm', () => {
    seed({ unit: 'lb' }, [rec('a1', D3, { bioMuscle: 40 }, { tests: { ...all[1].tests, hjump: { cm: 180.5 }, vjump: { cm: 40 } } })])
    const box = card(render(<Body />, url), 'Assessment')
    expect(box.querySelector('.measure-select').textContent).toContain('Muscle mass')
    for (const [name, text, unit] of [
      ['Estimated 1RM: Sled', '220.74 lb', 'lb'], ['Sit and reach (zero at 26 cm)', '24.996 cm', 'cm'],
      ['Horizontal jump', '180.5 cm', 'cm'], ['Vertical jump', '40 cm', 'cm'],
    ]) {
      pick(box, name)
      expect([big(box), chart(150).unit]).toEqual([text, unit])
    }
  })

  it('takes the words of a language that finishes loading after the card', async () => {
    seed({}, all)
    const host = render(<Body />, url)
    const label = () => card(host, t('Assessment')).querySelector('.lrow-v').textContent
    try {
      await act(() => setLang('pt'))
      // As App.jsx does: the shell renders the page again, with the same state.
      act(() => mounted.at(-1)[0].render(<MemoryRouter initialEntries={[url]}><Body /><Where /></MemoryRouter>))
      expect(label()).toBe(t('Sit and reach (zero at 26 cm)'))
      expect(label()).not.toBe('Sit and reach (zero at 26 cm)')
    } finally { await act(() => setLang('en')) }
  })

  it('a draft does not count', () => {
    seed({}, [{ ...all[1], concludedAt: null }])
    expect(card(render(<Body />, url), 'Assessment')).toBeUndefined()
  })

  it('the trainer sees them only while measurements are shared', () => {
    localStorage.clear()
    useStore.setState({ S: structuredClone(DEF), user: { id: 't1', role: 'trainer' }, config: null })
    const at = '/students/s1/body?tab=measurements'
    expect(card(render(<Body view={viewOf({ unit: 'kg' }, all)} />, at), 'Assessment')).toBeTruthy()
    const shares = { measures: false, photos: true, extras: true, assessments: true }
    expect(card(render(<Body view={viewOf({ unit: 'kg' }, all, { shares })} />, at), 'Assessment')).toBeUndefined()
  })
})

describe('the Advanced tab', () => {
  const url = '/body?tab=advanced'

  it('bioimpedance alone brings the body fat card, with a line of its own', () => {
    seed({}, [rec('a1', D1, { bioFat: 21 }), rec('a2', D3, { bioFat: 20 })])
    const fat = card(render(<Body />, url), 'Body fat')
    expect(fat.textContent).toContain('Bioimpedance')
    expect(fat.textContent).toContain('20%')
    expect(fat.textContent).not.toMatch(/Jackson|skinfolds/)
    const { points, series } = chart(150)
    expect(series.map(s => [s.color, s.points.map(p => p.y)])).toEqual([['var(--teal)', [21, 20]]])
    expect(points.map(p => p.d)).toEqual([D1, D3])
    expect(points[1].note).toBe('Bioimpedance: 20% · ' + MARK)
  })

  it('hovers every date once, in order, and says whose each value is', () => {
    seed({ ...MAN, measurements: [{ d: D2, ...FOLDS }] },
      [rec('a1', D1, { bioFat: 21 }), rec('a2', D2, { bioFat: 20 }), rec('a3', D3, FOLDS, { profile: MAN })])
    render(<Body />, url)
    const { points } = chart(150)
    expect(points.map(p => p.d)).toEqual([D1, D2, D3])
    expect(points[1].note).toMatch(new RegExp(`^7: .+ · 3: .+ · Bioimpedance \\(${MARK}\\): 20%$`))
    expect(points[2].note).toMatch(new RegExp(`^7: .+ · 3: .+% · ${MARK}$`))
  })

  it.each([['no height', undefined], ['another height', 190]])('the ideal weight goes by the height of the profile, with a sheet of %s', (_, heightCm) => {
    seed(MAN, [rec('a1', D3, { skChest: 10 }, { profile: { ...MAN, heightCm } })])
    expect(card(render(<Body />, url), 'Ideal weight').textContent).toContain('56.7 kg – 76.3 kg')
  })

  it('the ideal weight takes the height of the sheet when the profile has none', () => {
    seed({}, [rec('a1', D3, FOLDS, { profile: MAN })])
    expect(card(render(<Body />, url), 'Ideal weight').textContent).toContain('56.7 kg – 76.3 kg')
  })

  it('a result from a sheet asks the student for nothing but the age range', () => {
    const on = { measurementEnabled: ADVANCED_MEASUREMENT_KEYS }
    seed(on, [rec('a1', D3, { skChest: 10 })])
    let host = render(<Body />, url)
    expect(host.textContent).toContain('No data yet')
    expect(host.textContent).not.toMatch(/Log your skinfolds|Enter your sex in/)
    seed(on, [rec('a1', D3, FOLDS, { profile: { ...MAN, birthDate: '1940-01-01' } })])
    host = render(<Body />, url)
    expect(host.textContent).toContain('Skinfold formulas need an age from 18 to 61')
    expect(host.textContent).not.toMatch(/Log your skinfolds|Log your weight to|diameters/)
  })
})

describe('what is written', () => {
  it('opening the whole Body with its sheets leaves the store as it was', () => {
    seed({ ...MAN, bodyweight: [{ d: D3, w: 70, t: 2 }], measurements: [{ d: D3, waist: 90 }] },
      [rec('a1', D3, { weightKg: 80, waist: 85, bioFat: 20, bioMuscle: 40, ...FOLDS }, { profile: MAN })])
    const ref = S(), before = structuredClone(ref)
    const host = render(<Body />)
    for (const tab of ['Weight', 'Measurements', 'Advanced']) click(button(host, tab))
    weighInsSheet(undefined, { merged: true })
    topSheet()
    expect(S()).toBe(ref)
    expect(S()).toEqual(before)
  })

  it('turning the fields on writes them and nothing of the trainer', () => {
    seed({ measurements: [{ d: D3, waist: 90 }] }, [rec('a1', D3, { weightKg: 80, waist: 85, bioFat: 20 })])
    click(button(render(<Body />, '/body?tab=advanced'), 'Turn on skinfolds and bones'))
    expect(S().measurementEnabled).toContain('skChest')
    expect(S().measurements).toMatchObject([{ d: D3, waist: 90 }])
    expect(S().bodyweight).toEqual([])
    expect(S()).not.toHaveProperty('sheets')
    expect(S()).not.toHaveProperty('own')
  })
})

describe('for the trainer', () => {
  const data = { unit: 'kg', bodyweight: [{ d: D1, w: 82, t: 1 }], measurements: [{ d: D1, waist: 90 }] }
  const list = [rec('a1', D3, { weightKg: 80, waist: 85 }), rec('a2', D2, { weightKg: 50 }, { concludedAt: null })]
  beforeEach(() => { localStorage.clear(); useStore.setState({ S: structuredClone(DEF), user: { id: 't1', role: 'trainer' }, config: null }) })

  it('shows the concluded ones, not a draft, and opens them', () => {
    const view = viewOf(data, list)
    const host = render(<Body view={view} />, '/students/s1/body')
    expect(mocks.refresh).not.toHaveBeenCalled()
    expect(host.querySelector('.bw-head').textContent).toContain('80 kg')
    click(button(host, 'All weigh-ins'))
    const sheet = topSheet()
    expect(sheet.textContent).not.toContain('50 kg')
    expect(sheet.querySelector('[aria-label="Delete weigh-in"]')).toBeNull()
    click(rows(sheet)[0])
    expect(navTo).toHaveBeenCalledWith('/students/s1/assessments/a1', { state: { from: '/students/s1/body' } })
    click(button(host, MARK))
    expect(where.pathname).toBe('/students/s1/assessments/a1')
  })

  it('only the student\'s without measurements shared, and says when they could not be read', () => {
    const shares = { measures: false, photos: true, extras: true, assessments: true }
    let host = render(<Body view={viewOf(data, list, { shares })} />)
    expect(host.querySelector('.bw-head').textContent).toContain('82 kg')
    expect(host.textContent).not.toContain(MARK)
    expect(host.querySelector('[role="status"]')).toBeNull()
    host = render(<Body view={viewOf(data, [], { assessmentsFailed: true })} />)
    expect(host.querySelector('[role="status"]').textContent).toBe('Could not load the physical assessments. Their values are missing here.')
    expect(host.querySelector('.bw-head').textContent).toContain('82 kg')
  })
})
