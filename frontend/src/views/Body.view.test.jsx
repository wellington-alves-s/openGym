// @vitest-environment happy-dom
// Body, its gallery and its sheets reading a student's data (a `view`) on the trainer's device:
// only the student's data shows, what is not shared says so, nothing can be written, and nothing is.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'

const net = vi.hoisted(() => ({ apiBlob: vi.fn() }))
vi.mock('../lib/api.js', async load => ({ ...(await load()), apiBlob: (...a) => net.apiBlob(...a) }))

import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { bindUI } from '../components/ui.jsx'
import { ADVANCED_MEASUREMENT_KEYS } from '../lib/measurements.js'
import { fmtDate } from '../lib/format.js'
import { createMediaStore, memoryBackend, _setMediaStore } from '../lib/media-store.js'
import { openStudentView, studentView } from '../lib/student-view.js'
import { bwSheet } from '../sheets.jsx'
import Body from './Body.jsx'
import ProgressPhotos from './ProgressPhotos.jsx'

bindUI(useUI)

const SENTINEL = 'TRAINER-SENTINEL'
const NOT_SHARED = 'The student does not share this.'
const hex = n => n.toString(16).padStart(2, '0').repeat(32)
const photo = n => ({ kind: 'image', hash: hex(n), mime: 'image/webp', size: 2000, width: 160, height: 120, at: 1 })
const DAYS = ['2026-09-01', '2026-09-04', '2026-09-07', '2026-09-10', '2026-09-13', '2026-09-16', '2026-09-19']
const weighIns = (from, step) => DAYS.map((d, i) => ({ d, w: from + i * step }))
const folds = Object.fromEntries(ADVANCED_MEASUREMENT_KEYS.map(k => [k, k.startsWith('sk') ? 12 : 6]))

const student = () => ({
  unit: 'lb', weekStart: 0, targetW: 150, rateGoal: { dir: 'lose', by: 'w', lo: 1, hi: 3 },
  bodyweight: weighIns(172, -1),
  sex: 'f', birthDate: '1996-03-02', heightCm: 170,
  measurementEnabled: ['waist'], customMeasurements: [{ id: 'm1', name: 'Student ratio', enabled: true, unit: '%' }],
  measurements: [
    { d: '2026-09-04', waist: 80, other: [] },
    { d: '2026-09-16', waist: 78, ...folds, other: [{ id: 'm1', name: 'Student ratio', value: 41, unit: '%' }] },
  ],
  workouts: [{ id: 'w1', d: '2026-09-16', start: 5, name: 'Push', entries: [], media: [photo(1)] }],
  dayPhotos: { [hex(2)]: { d: '2026-09-04', m: photo(2) } },
})
// Same days and ids as the student's, so whatever still asks the store finds something to show. The
// goal is on the other side of the weight, which turns every colour that reads it.
const trainer = () => ({
  ...structuredClone(DEF), unit: 'kg', weekStart: 1, targetW: 999,
  bodyweight: weighIns(91, 1), sex: 'm', birthDate: '1970-01-01', heightCm: 199,
  measurementEnabled: ['neck'], customMeasurements: [{ id: 'm1', name: SENTINEL, enabled: true, unit: 'cm' }],
  measurements: [{ d: '2026-09-16', neck: 44, waist: 111, other: [{ id: 'm1', name: SENTINEL, value: 9, unit: 'cm' }] }],
  workouts: [{ id: 'w1', d: '2026-09-16', start: 5, name: SENTINEL, entries: [], media: [photo(8)] }],
  dayPhotos: { [hex(9)]: { d: '2026-09-18', m: photo(9) } },
})
// What the server leaves out without each consent (api/student-projection.js).
const PROFILE = ['sex', 'birthDate', 'heightCm']
function answer(shares) {
  const data = student()
  const drop = keys => keys.forEach(k => { delete data[k] })
  if (!shares.measures) drop(['measurements', 'customMeasurements', 'measurementEnabled'])
  if (!shares.measures || !shares.extras) drop(PROFILE)
  if (!shares.photos) drop(['dayPhotos'])
  if (!shares.photos || !shares.extras) data.workouts.forEach(w => { delete w.media })
  return data
}

const ALL = { measures: true, photos: true, extras: true }
let closeView
const open = (shares = ALL, data = answer(shares)) => {
  const view = { ...studentView('s1', { data, shares, linkedAt: 5, versions: [] }), paths: { body: '/students/s1/body', photos: '/students/s1/photos' } }
  closeView = openStudentView(view)
  return view
}

const mounted = []
let where
function Where() { where = useLocation(); return null }
function render(el, url = '/students/s1/body') {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const draw = x => act(() => root.render(<MemoryRouter initialEntries={[url]}>{x}<Where /></MemoryRouter>))
  mounted.push({ root, host })
  draw(el)
  return Object.assign(host, { draw })
}
const unmountAll = () => act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) })
function topSheet() {
  const sheet = useUI.getState().sheets.at(-1)
  return render(sheet.render(() => useUI.getState().closeSheet(sheet.id)))
}
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) }) }
const click = el => act(() => { el.click() })
const button = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === text || b.getAttribute('aria-label') === text)
const labels = host => [...host.querySelectorAll('button')].map(b => b.getAttribute('aria-label') || b.textContent.trim())
const card = (host, title) => [...host.querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent === title)
const times = (host, text) => host.textContent.split(text).length - 1

const TABS = ['Weight', 'Measurements', 'Advanced']
const RANGES = ['1M', '3M', '1Y', 'All']
const PHOTOS = ['See all', fmtDate('2026-09-16', true), fmtDate('2026-09-04', true)]

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-20T12:00:00'))
  net.apiBlob.mockReset().mockRejectedValue(new Error('offline'))
  _setMediaStore(createMediaStore({ ...memoryBackend(), persistent: true, name: 'test' }, { objectURL: { createObjectURL: () => 'blob:t/1', revokeObjectURL() {} } }))
  useUI.setState({ sheets: [] })
  useStore.setState({ S: trainer(), user: { id: 't', name: SENTINEL, trainer: { since: 1 } }, config: { media: { workouts: true, days: true } } })
})
afterEach(() => {
  unmountAll()
  closeView?.()
  closeView = null
  _setMediaStore(null)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('Body with a view', () => {
  it('shows the student, never the trainer, on every tab and sheet, and writes nothing', async () => {
    const view = open()
    const ref = useStore.getState().S
    const before = structuredClone(ref)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    const page = render(<Body view={view} />)
    await settle()
    expect(page.querySelector('.hdr')).toBeNull()
    expect(page.querySelector('input')).toBeNull()
    expect(labels(page)).toEqual([...PHOTOS, ...TABS, ...RANGES, 'All weigh-ins'])
    expect(page.textContent).toContain('166 lb')
    expect(page.textContent).toContain('16 lb to go')
    expect(page.textContent).toContain('Goal 150 lb')
    expect(page.querySelector('.bw-head .small').style.color).toBe('var(--acc)')   // down, toward 150
    expect(page.querySelector('.bw-rate').tagName).toBe('DIV')
    expect(page.querySelector('.bw-rate').textContent).toContain('On pace')
    const diagnosis = card(page, 'Diagnosis').textContent
    for (const text of ['66.9 in', 'Female', fmtDate('1996-03-02', true, true), '26.1', 'Overweight']) expect(diagnosis).toContain(text)
    expect(diagnosis).not.toContain('Male')

    click(button(page, 'All weigh-ins'))
    const list = topSheet()
    expect(list.textContent).toContain('7 weigh-ins')
    expect(list.textContent).toContain('166 lb')
    expect(list.textContent).toContain('Week of ' + fmtDate('2026-09-13'))   // the student's weeks start on Sunday
    expect(list.querySelector('[data-week="2026-09-13"] .row .row .row').style.color).toBe('var(--acc)')
    expect(labels(list)).toEqual([])

    click(button(page, 'Measurements'))
    expect(labels(page)).toEqual([...PHOTOS, ...TABS, expect.anything(), ...RANGES])
    expect(page.querySelector('.big').textContent).toBe('30.7 in')
    expect(page.querySelectorAll('.measure-history')).toHaveLength(2)
    expect(page.textContent).toContain('Student ratio 41 %')
    click(page.querySelector('.measure-select button'))
    const pick = topSheet()
    expect(pick.textContent).toContain('Student ratio')
    expect(pick.textContent).not.toContain(SENTINEL)

    click(button(page, 'Advanced'))
    expect(labels(page)).toEqual([...PHOTOS, ...TABS])
    for (const text of ['Body fat', 'Body composition', 'Ideal weight', ' lb']) expect(page.textContent).toContain(text)
    expect(page.textContent).not.toMatch(/Your latest|Log your|Enter your/)

    click(page.querySelector('.wmedia-item'))
    const viewer = topSheet()
    await settle()
    expect(viewer.textContent).toContain(fmtDate('2026-09-16', true, true))
    expect(labels(viewer)).toEqual(['Close'])

    expect(net.apiBlob).toHaveBeenCalled()
    expect(net.apiBlob.mock.calls.every(([p]) => p.includes('/students/s1/'))).toBe(true)
    expect(document.body.innerHTML).not.toContain(SENTINEL)
    expect(document.body.textContent).not.toMatch(/\d kg/)
    unmountAll()
    expect(useStore.getState().S).toBe(ref)
    expect(useStore.getState().S).toEqual(before)
    expect(setItem).not.toHaveBeenCalled()
  })

  it('goes to the student’s gallery and back, where photos open and compare but nothing is added', async () => {
    const view = open()
    const body = render(<Body view={view} />)
    click(button(body, 'See all'))
    expect(where.pathname).toBe('/students/s1/photos')
    unmountAll()

    const page = render(<ProgressPhotos view={view} />, '/students/s1/photos')
    await settle()
    expect(page.querySelector('.sub').textContent).toBe('2 photos')
    expect(page.querySelector('input')).toBeNull()
    expect(labels(page)).toEqual(['Body', 'Compare', ...PHOTOS.slice(1)])
    click(page.querySelector('.wmedia-item'))
    expect(labels(topSheet())).toEqual(['Close'])

    click(button(page, 'Compare'))
    page.querySelectorAll('.wmedia-item').forEach(click)
    click(page.querySelector('.pp-cta button'))
    const compare = topSheet()
    await settle()
    expect(compare.textContent).toContain('12 days apart')
    expect(labels(compare)).toEqual(['Close'])
    expect(net.apiBlob.mock.calls.every(([p]) => p.includes('/students/s1/'))).toBe(true)

    expect(page.querySelector('[data-back]').getAttribute('data-back')).toBe('/students/s1/body')
    click(button(page, 'Body'))
    expect(where.pathname).toBe('/students/s1/body')
  })

  it('says what is not shared, and keeps the weight', () => {
    const view = open({ measures: false, photos: false, extras: true })
    const page = render(<Body view={view} />)
    expect(page.textContent).toContain('166 lb')
    expect(card(page, 'Progress photos').textContent).toContain(NOT_SHARED)
    expect(card(page, 'Diagnosis').textContent).toBe('Diagnosis' + NOT_SHARED)
    expect(labels(page)).toEqual([...TABS, ...RANGES, 'All weigh-ins'])
    for (const tab of ['Measurements', 'Advanced']) {
      click(button(page, tab))
      expect(times(page, NOT_SHARED)).toBe(3)
      expect(labels(page)).toEqual(TABS)
    }
    const gallery = render(<ProgressPhotos view={view} />)
    expect(gallery.textContent).toBe('Progress photos' + NOT_SHARED)
    expect(labels(gallery)).toEqual(['Body'])
  })

  it('keeps apart what waits for the new consent text: profile, workout photos', () => {
    const view = open({ measures: true, photos: true, extras: false })
    const page = render(<Body view={view} />)
    expect(card(page, 'Diagnosis').textContent).toBe('DiagnosisHeight · Sex · Birth date' + NOT_SHARED)
    expect(labels(page)).toEqual(['See all', PHOTOS[2], ...TABS, ...RANGES, 'All weigh-ins'])
    click(button(page, 'Measurements'))
    expect(page.querySelectorAll('.measure-history')).toHaveLength(2)
    expect(times(page, NOT_SHARED)).toBe(1)
    click(button(page, 'Advanced'))
    expect(times(page, NOT_SHARED)).toBe(2)

    // Only workout photos, which stay with the student: that is not "none".
    const data = answer(view.shares)
    delete data.dayPhotos
    const none = open(view.shares, data)
    expect(card(render(<Body view={none} />), 'Progress photos').textContent).toContain(NOT_SHARED)
    expect(render(<ProgressPhotos view={none} />).textContent).toContain(NOT_SHARED)
  })

  it('survives a consent taken back or given while the page is open', () => {
    const none = { measures: false, photos: false, extras: false }
    for (const tab of ['measurements', 'advanced']) {
      const page = render(<Body view={open()} />, '/students/s1/body?tab=' + tab)
      expect(page.textContent).not.toContain(NOT_SHARED)
      page.draw(<Body view={open(none)} />)
      expect(times(page, NOT_SHARED)).toBe(3)
      page.draw(<Body view={open()} />)
      expect(page.textContent).not.toContain(NOT_SHARED)
    }
    const gallery = render(<ProgressPhotos view={open()} />)
    click(button(gallery, 'Compare'))
    gallery.querySelectorAll('.wmedia-item').forEach(click)
    gallery.draw(<ProgressPhotos view={open(none)} />)
    expect(gallery.querySelector('.wmedia-item')).toBeNull()
    expect(labels(gallery)).toEqual(['Body'])
    expect(gallery.textContent).not.toContain('Pick two')
  })

  it('reads a document of an odd shape', () => {
    const data = { ...student(), sex: 'x', birthDate: 'soon', heightCm: 'tall',
      customMeasurements: [{ id: 'm1', name: null }, { name: 'no id' }],
      measurements: [{ waist: 70 }, { d: '2026-09-16', waist: '78', other: null }, { d: '2026-09-16', hips: 90 }, { d: '2026-09-04', waist: 80 }] }
    const page = render(<Body view={open(ALL, data)} />, '/students/s1/body?tab=measurements')
    expect(page.querySelectorAll('.measure-history')).toHaveLength(2)
    expect(page.querySelector('.big').textContent).toBe('30.7 in')
    expect(card(page, 'Diagnosis').textContent).toBe('DiagnosisHeight–Sex–Birth date–BMI–')
    click(button(page, 'Advanced'))
    expect(page.textContent).toContain('No data yet')
  })

  it('invites nobody to record when everything is shared and nothing is there', () => {
    const view = open(ALL, { unit: 'lb' })
    const page = render(<Body view={view} />)
    for (const tab of TABS) {
      click(button(page, tab))
      expect(page.textContent).toMatch(/No data yet|No measurements yet/)
      expect(page.textContent).not.toMatch(/Log your|Enter your|Add one|Choose|does not share/)
      expect(labels(page).filter(l => ![...TABS, ...RANGES].includes(l))).toEqual([])
    }
    expect(card(page, 'Diagnosis').textContent).toBe('DiagnosisHeight–Sex–Birth date–BMI–')
    expect(render(<ProgressPhotos view={view} />).textContent).toContain('No data yet')
  })
})

describe('without a view', () => {
  it('the weigh-in list opens on the own data from Body and from the weight sheet, a tap passing no view', () => {
    const page = render(<Body />, '/body')
    click(button(page, 'All weigh-ins'))
    expect(topSheet().textContent).toContain('97 kg')
    bwSheet()
    click(button(topSheet(), 'All weigh-ins'))
    const list = topSheet()
    expect(list.querySelector('h3').textContent).toBe('Weigh-ins')
    expect(labels(list)).toContain('Delete weigh-in')
  })
})
