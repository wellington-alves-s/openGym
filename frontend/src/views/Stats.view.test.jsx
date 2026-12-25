// @vitest-environment happy-dom
// Activities and the exercise sheet reading a student's data (a `view`) on the trainer's device:
// only the student's data shows, nothing can be written, and nothing leaves the page.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'

const net = vi.hoisted(() => ({ apiBlob: vi.fn() }))
vi.mock('../lib/api.js', async load => ({ ...(await load()), apiBlob: (...a) => net.apiBlob(...a) }))

import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { bindUI } from '../components/ui.jsx'
import { EXDB, exOr, gifSrc, matchExercise, registerCustom } from '../lib/exercises.js'
import { registerExerciseAliases } from '../lib/exercise-aliases.js'
import { fmtNum } from '../lib/format.js'
import { estimate1RM } from '../lib/onerm.js'
import { createMediaStore, memoryBackend, _setMediaStore } from '../lib/media-store.js'
import { openStudentView, studentView } from '../lib/student-view.js'
import { exerciseDetailSheet, exerciseHistorySheet } from '../sheets.jsx'
import Stats from './Stats.jsx'

bindUI(useUI)

const SENTINEL = 'TRAINER-SENTINEL'
const LIFT = '0289'   // a dumbbell press: it has every editor of the sheet but the stack
const DRAWN_TWICE = EXDB.find(e => e.gif && gifSrc(e, 'female') !== gifSrc(e, 'male'))
const at = (d, h) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).getTime()
const session = (id, d, name, entries, extra = {}) => ({ id, d, start: at(d, 9), end: at(d, 10), name, prs: [], routineId: 'r1', routineIds: ['r1'], entries, ...extra })
const lift = (id, w, r, extra = {}) => ({ id, target: { mode: 'reps' }, sets: [{ w, r, done: true }], ...extra })

const student = () => ({
  unit: 'lb', weekStart: 0, body: 'female', targetW: 140, oneRmFormula: 'brzycki', effort: 'none',
  bodyweight: [{ d: '2026-09-01', w: 160, t: at('2026-09-01', 8) }, { d: '2026-09-15', w: 150, t: at('2026-09-15', 8) }],
  routines: [{ id: 'r1', name: 'Student legs', ex: [{ id: LIFT, sets: 3 }] }], week: { 1: 'r1' },
  customEx: [{ id: 'c1', n: 'student move', custom: true, bp: 'chest', eq: 'barbell', aliases: ['zorble'] }],
  workouts: [
    session('w1', '2026-09-14', 'Student push', [lift(LIFT, 100, 8), lift('c1', 20, 5)]),
    session('w2', '2026-09-16', 'Student push', [lift(LIFT, 110, 8), lift('c1', 25, 5)]),
  ],
})
// Same ids and days, other numbers, so whatever still asks the store finds something to show.
const trainer = () => ({
  ...structuredClone(DEF), unit: 'kg', weekStart: 1, body: 'male', targetW: 300, oneRmFormula: 'epley',
  favEx: [LIFT], exAliases: { [LIFT]: [SENTINEL] },
  bodyweight: [{ d: '2026-09-15', w: 999, t: 1 }],
  routines: [{ id: 'r1', name: SENTINEL, ex: [] }],
  customEx: [{ id: 'c1', n: SENTINEL, custom: true, bp: 'back' }],
  workouts: ['2026-09-14', '2026-09-16', '2026-09-17'].map((d, i) => session('w' + (i + 1), d, SENTINEL, [lift(LIFT, 777, 7), lift('c1', 777, 7), lift('0043', 777, 7)])),
})

const mounted = []
let closeView, path
const Where = () => { path = useLocation().pathname; return null }
function render(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(<MemoryRouter initialEntries={['/page']}><Where />{el}</MemoryRouter>))
  return host
}
const unmountAll = () => act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) })
function topSheet() {
  const sheet = useUI.getState().sheets.at(-1)
  return render(sheet.render(() => useUI.getState().closeSheet(sheet.id)))
}
const open = (data = student()) => {
  const view = studentView('s1', { data, shares: {}, linkedAt: 5, versions: [] })
  closeView = openStudentView(view)
  return view
}
const click = el => act(() => { el.click() })
const labels = host => [...host.querySelectorAll('button')].map(b => (b.textContent.trim() || b.getAttribute('aria-label')))
const button = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === text)
const card = (host, title) => [...host.querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent.startsWith(title))
const pressed = host => host.querySelector('.ex-tabs [aria-pressed="true"]').textContent
const pick = (host, muscle) => act(() => {
  [...host.querySelectorAll('.tappable [role="button"]')].find(m => m.getAttribute('aria-label').toLowerCase() === muscle)
    .dispatchEvent(new MouseEvent('click', { bubbles: true }))
})
const TABS = ['Statistics', 'Instructions', 'History']
const WRITES = ['Add to my plan', 'Edit', 'Delete', 'Add another name', 'Log a past workout', 'Add to favourites', 'Remove from favourites']
const SECTIONS = ['Plate loading', 'Weight stack', 'Weight means', 'Also called', 'Suggest a fix']

// Every tab of an open exercise sheet, checked for what a reader may not have.
function readTabs(host) {
  return Object.fromEntries(TABS.map(name => {
    click(button(host, name))
    for (const w of WRITES) expect(labels(host)).not.toContain(w)
    for (const s of SECTIONS) expect(host.textContent).not.toContain(s)
    expect(host.querySelector('a')).toBeNull()
    return [name, host.querySelector('.ex-panel:not([hidden])').textContent]
  }))
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-20T12:00:00'))
  net.apiBlob.mockReset().mockRejectedValue(new Error('offline'))
  _setMediaStore(createMediaStore(memoryBackend(), { objectURL: { createObjectURL: () => 'blob:t/1', revokeObjectURL() {} } }))
  useUI.setState({ sheets: [] })
  const S = trainer()
  useStore.setState({ S, user: { id: 't', name: SENTINEL, trainer: { since: 1 } }, config: {} })
  registerCustom(S.customEx)
  registerExerciseAliases(S.exAliases)
})
afterEach(() => {
  unmountAll()
  closeView?.()
  closeView = null
  registerCustom([])
  registerExerciseAliases({})
  _setMediaStore(null)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('Activities with a view', () => {
  it('shows the student, never the trainer, through every sheet, and writes nothing', () => {
    const view = open()
    const ref = useStore.getState().S
    const before = structuredClone(ref)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    const page = render(<Stats view={view} />)
    expect(page.querySelector('.hdr')).toBeNull()
    expect(page.querySelector('[aria-label="Performance report"]')).toBeNull()
    expect(page.textContent).not.toContain('Structural balance')
    expect(page.textContent).not.toContain('Settings')
    expect(page.querySelector('.tiles').textContent).toContain('-10 lb')
    // Down is towards the student's goal, and away from the trainer's.
    expect(page.querySelectorAll('.tiles .v')[3].getAttribute('style')).toContain('var(--acc)')
    expect(page.querySelector('[data-lifetime-volume]').textContent).toContain('1,905 lb')

    for (const name of [exOr(LIFT).n, 'student move']) {
      const row = [...card(page, 'Exercise progress').querySelectorAll('.lrow')].find(r => r.textContent.toLowerCase().includes(name))
      click(row)
      const sheet = topSheet()
      expect(pressed(sheet)).toBe('Statistics')
      const text = readTabs(sheet)
      expect(text.History).toContain('2 sessions')
      expect(text.Statistics + text.History).not.toMatch(/777|kg/)
      if (name === 'student move') continue
      expect(text.Statistics).toContain(fmtNum(estimate1RM(110, 8, 'brzycki')) + ' lb')
      expect(text.Statistics).not.toContain('your log')
    }

    expect(document.body.innerHTML).not.toContain(SENTINEL)
    expect(path).toBe('/page')
    unmountAll()
    expect(useStore.getState().S).toBe(ref)
    expect(ref).toEqual(before)
    expect(setItem).not.toHaveBeenCalled()
  })

  it('names the muscles and regions without leaving the page for them', async () => {
    const page = render(<Stats view={open()} />)
    await act(async () => { await vi.dynamicImportSettled() })   // the body map's shapes
    const region = page.querySelector('[data-region]')
    const missed = page.querySelector('[data-muscle]')
    for (const el of [region, missed]) {
      expect(el.closest('button')).toBeNull()
      click(el)
    }
    expect(page.querySelector('[data-region] .chev')).toBeNull()
    // Every muscle picked in turn: an untrained one offers no way out either.
    for (const muscle of ['chest', 'calves']) {   // one trained, one never
      pick(page, muscle)
      expect(page.querySelector(`[data-muscle-volume="${muscle}"] b`)).toBeTruthy()
      expect(page.querySelector('[data-find-exercises]')).toBeNull()
    }
    click(page.querySelector('[aria-label="Previous week"]'))
    pick(page, 'calves')
    expect(page.querySelector('[data-muscle-volume="calves"]').textContent).toContain('not trained')
    expect(page.querySelector('[data-find-exercises]')).toBeNull()
    expect(path).toBe('/page')
    expect(useUI.getState().sheets).toHaveLength(0)
  })

  it('opens a strength row on the student’s own statistics', async () => {
    const page = render(<Stats view={open()} />)
    await act(async () => { await vi.dynamicImportSettled() })
    click(button(page, 'Strength'))
    pick(page, 'chest')
    const row = [...page.querySelectorAll('.mrow')].find(r => r.textContent.includes('student move'))
    expect(row.textContent).toContain('lb')
    click(row)
    const text = readTabs(topSheet())
    expect(text.History).toContain('2 sessions')
    expect(document.body.innerHTML).not.toContain(SENTINEL)
  })

  it('searches the student’s exercises without the trainer’s other names', () => {
    const page = render(<Stats view={open()} />)
    click([...card(page, 'Exercise progress').querySelectorAll('.lrow')].at(-1))
    const sheet = topSheet()
    const input = sheet.querySelector('input')
    const found = q => {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, q)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      return [...sheet.querySelectorAll('.sect-b button')].map(o => o.textContent.toLowerCase())
    }
    expect(found('')).toHaveLength(2)
    expect(found(SENTINEL)).toEqual([])
    expect(found('zorble')).toEqual([expect.stringContaining('student move')])
    click(sheet.querySelector('.sect-b button'))
    expect(topSheet().querySelector('.exdetail-name').textContent).toContain('student move')
    // Back in the trainer's own app their name works again.
    closeView()
    expect(matchExercise(exOr(LIFT), SENTINEL)).toBe(true)
  })

  it('keeps the picked period apart from the trainer’s, both ways', () => {
    const period = host => host.querySelector('.seg-range [aria-pressed="true"]').textContent
    const view = open()
    const page = render(<Stats view={view} />)
    click(button(page, '7d'))
    expect(period(page)).toBe('7d')
    unmountAll()
    const own = render(<Stats />)
    expect(period(own)).toBe('28d')
    click(button(own, '14d'))
    unmountAll()
    expect(period(render(<Stats view={view} />))).toBe('28d')
    unmountAll()
    click(button(render(<Stats />), '28d'))
  })

  it('shows odd records among the others', () => {
    const odd = [
      { id: 'bare', d: '2026-09-19' },
      { id: 'nosets', d: '2026-09-19', entries: [{ id: LIFT }, { id: 'gone', sets: null, target: null }] },
      { id: 'nameless', entries: null },
      session('w9', '2026-09-18', 'x', [lift('gone', 50, 5, { bp: 'chest' })]),
    ]
    const view = open({ ...student(), workouts: [...odd, ...student().workouts], routines: [{ id: 'r1', name: 'A', ex: null }], customEx: null, exWeights: null })
    const page = render(<Stats view={view} />)
    for (const name of ['Fatigue', 'Strength', 'Muscle balance']) click(button(page, name))
    click(button(page, '90d'))
    expect(card(page, 'Exercise progress').querySelectorAll('.lrow').length).toBeGreaterThan(1)
    exerciseHistorySheet('guest:gone', 'stats', { view })
    expect(topSheet().querySelector('h3').textContent).toBe('Unknown exercise')
    expect(document.body.textContent).not.toContain('guest:')
  })

  it('has room for a student with nothing yet', () => {
    const page = render(<Stats view={open({})} />)
    expect(page.textContent).toContain('No workouts in this period.')
    expect(page.innerHTML).not.toContain(SENTINEL)
  })
})

describe('the exercise sheet with a view', () => {
  it('picks its first tab by the student’s history', () => {
    const view = open()
    exerciseDetailSheet(exOr('0043'), undefined, { view })   // only the trainer has trained it
    const sheet = topSheet()
    expect(pressed(sheet)).toBe('Instructions')
    expect(readTabs(sheet).History).toContain('History is empty')
    exerciseDetailSheet(exOr(LIFT), undefined, { view })
    expect(pressed(topSheet())).toBe('Statistics')
  })

  it('draws the exercise on the student’s figure', () => {
    exerciseDetailSheet(DRAWN_TWICE, 'howto', { view: open() })
    const src = gifSrc(DRAWN_TWICE, 'female')
    expect([...topSheet().querySelectorAll('.exmedia img, .exmedia video')].map(e => e.getAttribute('src'))).toEqual([src])
  })
})

describe('without a view', () => {
  it('the sheet and the screen keep every control', () => {
    const page = render(<Stats />)
    expect(page.querySelector('.hdr')).toBeTruthy()
    expect(page.textContent).toContain('Structural balance')
    expect(page.querySelector('button[data-region]')).toBeTruthy()
    expect(page.querySelector('button[data-muscle]')).toBeTruthy()
    exerciseDetailSheet(exOr(LIFT), 'howto')
    const sheet = topSheet()
    for (const text of ['Plate loading', 'Weight means', 'Also called ' + SENTINEL, 'Suggest a fix', 'Add to my plan']) expect(sheet.textContent).toContain(text)
    expect(labels(sheet)).toContain('Remove from favourites')
    click(page.querySelector('[data-region]'))
    expect(path).toBe('/muscles')
  })
})
