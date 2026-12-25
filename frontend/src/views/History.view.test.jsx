// @vitest-environment happy-dom
// History, its calendar and the workout sheets reading a student's data (a `view`) on the trainer's
// device: only the student's data shows, nothing can be written, and nothing is.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

const net = vi.hoisted(() => ({ apiBlob: vi.fn() }))
vi.mock('../lib/api.js', async load => ({ ...(await load()), apiBlob: (...a) => net.apiBlob(...a) }))

import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { bindUI } from '../components/ui.jsx'
import { EXDB, imgSrc } from '../lib/exercises.js'
import { createMediaStore, memoryBackend, _setMediaStore } from '../lib/media-store.js'
import { openStudentView, studentView } from '../lib/student-view.js'
import { workoutDetailSheet } from '../sheets.jsx'
import History from './History.jsx'

bindUI(useUI)

const SENTINEL = 'TRAINER-SENTINEL'
const LIFT = EXDB.find(e => e.eq === 'barbell' && e.bp !== 'cardio').id
const DRAWN_TWICE = EXDB.find(e => imgSrc(e, 'female') !== imgSrc(e, 'male'))
const hex = n => n.toString(16).padStart(2, '0').repeat(32)
const photo = n => ({ kind: 'image', hash: hex(n), mime: 'image/webp', size: 2000, width: 160, height: 120, at: 1727000000000 })
const at = (d, h) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).getTime()
const session = (id, d, name, extra = {}) => ({
  id, d, start: at(d, 9), end: at(d, 10), name, prs: [], routineId: 'r1', routineIds: ['r1'],
  entries: [{ id: LIFT, target: { mode: 'reps' }, sets: [{ w: 50, r: 10, done: true }] }], ...extra,
})

const student = () => ({
  unit: 'lb', weekStart: 0, volumeWarmups: true, body: 'female',
  bodyweight: [{ d: '2026-09-01', w: 150, t: 1 }],
  routines: [{ id: 'r1', name: 'Student legs', emoji: 'x', ex: [] }, { id: 'r2', name: 'Student core', ex: [] }],
  customEx: [{ id: 'c1', n: 'student move', custom: true, bp: 'chest' }],
  workouts: [
    session('w1', '2026-09-15', 'Student push', {
      routineIds: ['r1', 'r2'],
      entries: [
        { id: LIFT, rid: 'r1', note: 'SECRET-NOTE', target: { mode: 'reps' }, sets: [{ w: 45, r: 10, done: true, phase: 'warmup' }, { w: 100, r: 10, done: true }] },
        { id: 'c1', rid: 'r2', target: { mode: 'reps' }, sets: [{ w: 20, r: 5, done: true }] },
      ],
      media: [photo(1), photo(2)], toTrainer: { text: 'Knee felt odd\nsecond line', at: 5 },
    }),
    session('w2', '2026-09-16', 'Student morning'),
    session('w3', '2026-09-16', 'Student evening', { start: at('2026-09-16', 18), end: at('2026-09-16', 19) }),
  ],
})
// Same ids and days as the student's, so whatever still asks the store finds something to show.
const trainer = () => ({
  ...structuredClone(DEF), unit: 'kg', weekStart: 1, body: 'male',
  routines: [{ id: 'r1', name: SENTINEL, ex: [] }, { id: 'r2', name: SENTINEL, ex: [] }],
  customEx: [{ id: 'c1', n: SENTINEL, custom: true, bp: 'back' }],
  dayNotes: { '2026-09-10': { tag: 'sick', text: SENTINEL, _ts: 5 } },
  workouts: ['w1', 'w2', 'w3', 'w4'].map((id, i) => session(id, i === 3 ? '2026-09-20' : i ? '2026-09-16' : '2026-09-15', SENTINEL, {
    note: SENTINEL, media: [photo(9)], toTrainer: { text: SENTINEL, at: 5 },
  })),
})

const mounted = []
let closeView
function render(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const entry = { root, host }
  mounted.push(entry)
  act(() => root.render(el))
  return host
}
const unmountAll = () => act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) })
function topSheet() {
  const sheet = useUI.getState().sheets.at(-1)
  return render(sheet.render(() => useUI.getState().closeSheet(sheet.id)))
}
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) }) }
const open = (data = student()) => {
  const view = studentView('s1', { data, shares: { photos: true }, linkedAt: 5, versions: [] })
  closeView = openStudentView(view)
  return view
}
const click = el => act(() => { el.click() })
const row = (host, name) => [...host.querySelectorAll('.list .item')].find(e => e.textContent.includes(name))
const day = (host, n) => [...host.querySelectorAll('.cal-d')].find(e => e.textContent === String(n))
const labels = host => [...host.querySelectorAll('button')].map(b => (b.textContent.trim() || b.getAttribute('aria-label')))

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-20T12:00:00'))
  net.apiBlob.mockReset().mockRejectedValue(new Error('offline'))
  _setMediaStore(createMediaStore({ ...memoryBackend(), persistent: true, name: 'test' }, { objectURL: { createObjectURL: () => 'blob:t/1', revokeObjectURL() {} } }))
  useUI.setState({ sheets: [] })
  useStore.setState({ S: trainer(), user: { id: 't', name: SENTINEL, trainer: { since: 1 } }, config: { media: { workouts: true } } })
})
afterEach(() => {
  unmountAll()
  closeView?.()
  closeView = null
  _setMediaStore(null)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('History with a view', () => {
  it('shows the student, never the trainer, through every sheet, and writes nothing', async () => {
    const view = open()
    const before = structuredClone(useStore.getState().S)
    const ref = useStore.getState().S
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    const page = render(<History view={view} />)   // no router: nothing here may need one
    expect(labels(page).filter(l => !/^\d+$/.test(l))).toEqual(['Previous month', 'Next month'])
    expect(page.querySelector('.hdr')).toBeNull()
    expect(page.textContent).not.toContain('Tap a trained day')
    expect(page.querySelector('.cal-h').textContent).toBe('Su')
    expect(page.querySelectorAll('.list .item')).toHaveLength(3)
    expect(row(page, 'Student push').textContent).toContain('1,550 lb')   // warm-up counted, in pounds
    expect(row(page, 'Student push').querySelector('[aria-label="Message from the student"]')).toBeTruthy()
    expect(row(page, 'Student morning').querySelector('[aria-label="Message from the student"]')).toBeNull()

    click(row(page, 'Student push'))
    const detail = topSheet()
    await settle()
    expect(detail.querySelector('h3').textContent).toBe('Student push')
    for (const text of ['Student legs', 'Student core', 'student move', '100×10', 'kcal', 'Message from the student', 'Knee felt odd\nsecond line']) {
      expect(detail.textContent).toContain(text)
    }
    expect(detail.textContent).not.toContain('SECRET-NOTE')
    expect(detail.querySelector('textarea, input')).toBeNull()
    expect(labels(detail)).toEqual(['Photo or video 1 of 2', 'Photo or video 2 of 2'])

    click(detail.querySelector('.wmedia-item'))
    const viewer = topSheet()
    await settle()
    expect(viewer.querySelector('.mviewer-count').textContent).toBe('1 / 2')
    expect(labels(viewer)).toEqual(['Close', 'Previous', 'Next'])
    click(viewer.querySelector('[aria-label="Next"]'))
    expect(viewer.querySelector('.mviewer-count').textContent).toBe('2 / 2')

    click(day(page, 15))
    expect(topSheet().querySelector('h3').textContent).toBe('Student push')
    click(day(page, 16))
    const two = topSheet()
    expect(two.textContent).toContain('Student morning')
    expect(row(two, 'Student morning').textContent).toContain('500 lb')
    click(row(two, 'Student evening'))
    const evening = topSheet()
    expect(evening.querySelector('h3').textContent).toBe('Student evening')
    expect(evening.textContent).not.toContain('Message from the student')
    expect(evening.querySelector('.wmedia')).toBeNull()

    expect(document.body.innerHTML).not.toContain(SENTINEL)
    expect(net.apiBlob.mock.calls.every(([p]) => p.includes('/students/s1/'))).toBe(true)
    unmountAll()   // a field that writes as it leaves would write here
    expect(useStore.getState().S).toBe(ref)
    expect(useStore.getState().S).toEqual(before)
    expect(setItem).not.toHaveBeenCalled()
  })

  it('opens an exercise of a workout on the student’s own history', () => {
    const view = open()
    workoutDetailSheet(view.S.workouts[0], view)
    const detail = topSheet()
    for (const [i, own, sets] of [[0, '3 sessions', '100×10'], [1, '1 session', '20×5']]) {
      click(detail.querySelectorAll('.wd-ex')[i])
      const sheet = topSheet()
      expect(sheet.querySelector('.ex-tabs [aria-pressed="true"]').textContent).toBe('History')
      expect(sheet.textContent).toContain(own)
      expect(sheet.textContent).toContain(sets)
      expect(sheet.textContent).toContain('lb')
      expect(labels(sheet)).toEqual(['Statistics', 'Instructions', 'History'])
    }
    expect(document.body.innerHTML).not.toContain(SENTINEL)
  })

  it('does nothing on a day without a workout, the trainer’s days included', () => {
    const page = render(<History view={open()} />)
    for (const n of [10, 20]) {
      expect(day(page, n).tagName).toBe('DIV')
      expect(day(page, n).querySelector('i').className).toBe('')
      click(day(page, n))
    }
    expect(useUI.getState().sheets).toHaveLength(0)
  })

  it('leaves the student’s own day notes out', () => {
    const page = render(<History view={open({ ...student(), dayNotes: { '2026-09-11': { tag: 'sick', text: 'Flu', _ts: 5 } } })} />)
    expect(page.innerHTML).not.toContain('Flu')
    expect(page.textContent).not.toContain('Day note')
  })

  it('draws the exercises on the student’s figure', () => {
    const data = { ...student(), workouts: [session('w1', '2026-09-15', 'A', { entries: [{ id: DRAWN_TWICE.id, sets: [] }] })] }
    const view = open(data)
    workoutDetailSheet(view.S.workouts[0], view)
    expect(topSheet().querySelector('img.thumb').getAttribute('src')).toBe(imgSrc(DRAWN_TWICE, 'female'))
  })

  it('says an empty history is empty without welcoming the trainer', () => {
    const page = render(<History view={open({ ...student(), workouts: [] })} />)
    expect(page.textContent).toContain('No workouts logged.')
    expect(page.textContent).not.toContain('Your first one')
  })

  it('keeps the picked month apart from the trainer’s, both ways', () => {
    const view = open()
    const title = host => host.querySelector('.card h3').textContent
    const own = () => render(<MemoryRouter><History /></MemoryRouter>)
    const prev = host => click(host.querySelector('[aria-label="Previous month"]'))

    const page = render(<History view={view} />)
    prev(page)
    expect(title(page)).toBe('August 2026')
    unmountAll()

    const mine = own()
    expect(title(mine)).toBe('September 2026')
    prev(mine)
    prev(mine)
    expect(title(mine)).toBe('July 2026')
    unmountAll()

    expect(title(render(<History view={view} />))).toBe('September 2026')
    unmountAll()
    const back = own()
    expect(title(back)).toBe('July 2026')
    click(back.querySelector('[aria-label="Next month"]'))
    click(back.querySelector('[aria-label="Next month"]'))   // the current month is not a pick
  })

  it('shows odd records among the others', () => {
    const odd = [
      { id: 'bare', d: '2026-09-14', name: 'Bare' },
      { id: 'nosets', d: '2026-09-13', name: 'No sets', prs: 3, entries: [{ id: LIFT }, { id: 'gone', rid: 'r1', sets: null, target: null }], routineIds: ['r1', 'r2'] },
      { id: 'nameless' },
    ]
    const view = open({ ...student(), workouts: [...odd, ...student().workouts] })
    const page = render(<History view={view} />)
    expect(page.querySelectorAll('.list .item')).toHaveLength(5)
    for (const w of view.S.workouts.slice(0, 3)) {
      workoutDetailSheet(w, view)
      expect(topSheet().querySelector('h3').textContent).toBe(w.name || '')
    }
    expect(document.body.textContent).toContain('Unknown exercise')
    expect(document.body.textContent).not.toContain('guest:')
  })
})

describe('without a view', () => {
  it('a workout with a message has no mark in the lifter’s own list', () => {
    const page = render(<MemoryRouter><History /></MemoryRouter>)
    expect(page.querySelectorAll('.list .item').length).toBeGreaterThan(3)
    expect(page.querySelector('[aria-label="Message from the student"]')).toBeNull()
  })
})
