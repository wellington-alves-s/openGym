// @vitest-environment happy-dom
// The exercise sheet: one window with Statistics, Instructions and History, opened by both
// exerciseDetailSheet and exerciseHistorySheet.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRoot } from 'react-dom/client'
import { DEF, useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { deleteCustomEx, exerciseHistorySheet, exerciseDetailSheet } from './sheets.jsx'
import { EXIDX, exOr, registerCustom } from './lib/exercises.js'
import { fmtDateRange } from './lib/format.js'
import { setNav } from './lib/nav.js'
import { withDbLoad } from './lib/dumbbells.js'

const mounted = []

function renderTop() {
  const sheet = useUI.getState().sheets.at(-1)
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  act(() => root.render(sheet.render(() => useUI.getState().closeSheet(sheet.id))))
  return host
}

const EX = '0025', BIKE = '2138', DUMBBELL = '0289', GONE = 'nope-1'
const DAY = 86400000
const T0 = Date.UTC(2026, 2, 2, 9)
const iso = i => new Date(T0 + i * DAY).toISOString().slice(0, 10)
const set = (w, r) => ({ w, r, done: true })
const entry = (sets, id = EX) => ({ id, target: { mode: 'reps' }, sets })
const session = (i, entries) => ({ id: 'w' + i, d: iso(i), start: T0 + i * DAY, end: T0 + i * DAY + 3600000, name: 'Push', vol: 0, entries })
const log = (workouts, extra = {}) => useStore.setState(s => ({ S: { ...s.S, workouts, ...extra } }))

const tabButtons = host => [...host.querySelectorAll('.ex-tabs button')]
const pressed = host => tabButtons(host).filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent)
const click = el => act(() => el.click())
const go = (host, name) => click(tabButtons(host).find(b => b.textContent === name))
const panel = host => host.querySelector('.ex-panel:not([hidden])')
const rows = host => [...panel(host).querySelectorAll('.list .item')]
const button = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === text)

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  useUI.setState({ sheets: [], toastMsg: '' })
  useStore.setState({ S: { ...structuredClone(DEF), unit: 'kg' }, user: null })
  document.body.innerHTML = ''
})
afterEach(() => { act(() => { mounted.splice(0).forEach(root => root.unmount()) }) })

describe('the exercise sheet', () => {
  it('opens details on Instructions without history and on Statistics with it', () => {
    exerciseDetailSheet(EXIDX[EX])
    const without = renderTop()
    expect(tabButtons(without).map(b => b.textContent)).toEqual(['Statistics', 'Instructions', 'History'])
    expect(pressed(without)).toEqual(['Instructions'])
    log([session(0, [entry([set(60, 5)])])])
    exerciseDetailSheet(EXIDX[EX])
    expect(pressed(renderTop())).toEqual(['Statistics'])
    exerciseDetailSheet(EXIDX[EX], 'howto')
    expect(pressed(renderTop())).toEqual(['Instructions'])
  })

  it('opens the history opener on History, or on the tab asked for', () => {
    exerciseHistorySheet(EX)
    expect(pressed(renderTop())).toEqual(['History'])
    exerciseHistorySheet(EX, 'stats')
    expect(pressed(renderTop())).toEqual(['Statistics'])
  })

  it('keeps the same media element when the tab changes', () => {
    exerciseHistorySheet(EX)
    const host = renderTop()
    const media = host.querySelector('.exmedia')
    expect(media).toBeTruthy()
    for (const name of ['Instructions', 'Statistics', 'History']) {
      go(host, name)
      expect(host.querySelector('.exmedia')).toBe(media)
    }
  })

  it('names primary and secondary muscles under the title', () => {
    exerciseHistorySheet(EX)
    expect(renderTop().querySelector('.ex-muscles').textContent).toBe('Chest · Shoulders, Triceps')
    exerciseHistorySheet(BIKE)
    expect(renderTop().querySelector('.ex-muscles').textContent).toMatch(/^Cardiovascular system · /)
  })

  it('keeps Add to my plan on all three tabs', () => {
    exerciseDetailSheet(EXIDX[EX])
    const host = renderTop()
    for (const name of ['Statistics', 'Instructions', 'History']) {
      go(host, name)
      expect(button(host, 'Add to my plan').closest('[hidden]')).toBeNull()
    }
    const open = useUI.getState().sheets.length
    click(button(host, 'Add to my plan'))
    expect(useUI.getState().sheets).toHaveLength(open + 1)
  })

  it('keeps the picked chart while the sheet is open', () => {
    log([session(0, [entry([set(60, 5)])]), session(2, [entry([set(70, 5)])])])
    exerciseHistorySheet(EX, 'stats')
    const host = renderTop()
    click(button(host, 'Load'))
    go(host, 'History')
    expect(panel(host).querySelector('.chart')).toBeNull()
    go(host, 'Statistics')
    expect(panel(host).querySelector('.chip.on').textContent).toBe('Load')
  })

  it('shows a removed exercise by its logged name with no instructions', () => {
    log([session(0, [{ ...entry([set(40, 8)], GONE), muscleSnapshot: { n: 'Old Machine' } }])])
    exerciseDetailSheet(exOr(GONE))
    const host = renderTop()
    expect(host.querySelector('h3').textContent).toBe('Old Machine')
    expect(host.querySelector('.ex-muscles')).toBeNull()
    expect(panel(host).textContent).toContain('40 kg')
    go(host, 'Instructions')
    expect(panel(host).textContent).toContain('No instructions for this exercise.')
    expect(button(host, 'Edit')).toBeUndefined()
    go(host, 'History')
    expect(rows(host)).toHaveLength(1)
    expect(rows(host)[0].textContent).toContain('40×8')
  })

  it('offers no Add to my plan for a removed exercise, and keeps its favourite star', () => {
    exerciseDetailSheet(exOr(GONE))
    const host = renderTop()
    expect(button(host, 'Add to my plan')).toBeUndefined()
    expect(host.querySelector('.ex-plan')).toBeNull()
    expect(host.querySelector('.fav-btn')).toBeTruthy()
  })

  it('calls an exercise nothing names unknown, not by its id', () => {
    exerciseHistorySheet(GONE)
    expect(renderTop().querySelector('h3').textContent).toBe('Unknown exercise')
  })
})

describe('an own exercise deleted while its sheet is open', () => {
  const MINE = { id: 'cx1', n: 'My press', bp: 'chest', eq: 'barbell', tg: 'pectorals' }
  afterEach(() => registerCustom([]))

  it('keeps its logged name and stops offering what needs the exercise', () => {
    registerCustom([MINE])
    log([session(0, [entry([set(40, 8)], MINE.id)])], { customEx: [MINE] })
    exerciseHistorySheet(MINE.id)
    const host = renderTop()
    go(host, 'Instructions')
    expect(button(host, 'Add to my plan')).toBeTruthy()
    deleteCustomEx(MINE)
    click(button(renderTop(), 'Delete'))
    expect(useStore.getState().S.customEx).toEqual([])
    expect(host.querySelector('h3').textContent).toBe('My press')
    for (const name of ['Add to my plan', 'Edit', 'Delete', 'Log a past workout']) expect(button(host, name), name).toBeUndefined()
  })
})

describe('Add to my plan with a new routine', () => {
  const addNew = () => {
    exerciseDetailSheet(EXIDX[EX])
    click(button(renderTop(), 'Add to my plan'))
    click([...renderTop().querySelectorAll('.item')].at(-1))
    click(button(renderTop(), 'Add to routine'))
  }
  let went
  beforeEach(() => { went = []; setNav(to => went.push(to)) })
  afterEach(() => { location.hash = ''; setNav(() => {}) })

  it('opens the routine from the library, and never leaves the workout screen', () => {
    addNew()
    const S = () => useStore.getState().S
    expect(went).toEqual(['/plan/r/' + S().routines[0].id])
    location.hash = '#/workout'
    addNew()
    expect(S().routines).toHaveLength(2)
    expect(went).toHaveLength(1)
  })
})

describe('the Instructions tab', () => {
  it('draws the target muscles and says which is which', () => {
    exerciseDetailSheet(EXIDX[EX])
    const text = panel(renderTop()).textContent
    expect(text).toContain('Target muscles')
    expect(text).toContain('Primary: Chest')
    expect(text).toContain('Secondary: Shoulders, Triceps')
  })

  it('has no diagram without a muscle the body draws', () => {
    exerciseDetailSheet(exOr(GONE))
    const host = renderTop()
    expect(host.querySelector('.bodymap')).toBeNull()
    expect(host.textContent).not.toContain('Target muscles')
  })
})

describe('the History tab', () => {
  it('is empty without sessions', () => {
    exerciseHistorySheet(EX)
    expect(panel(renderTop()).querySelector('.empty').textContent).toBe('History is empty')
  })

  it('offers a past workout after the list and in the empty state', () => {
    exerciseHistorySheet(EX)
    expect(button(panel(renderTop()), 'Log a past workout')).toBeTruthy()
    log([session(0, [entry([set(60, 5)])])])
    exerciseHistorySheet(EX)
    const host = renderTop()
    click(button(panel(host), 'Log a past workout'))
    expect(renderTop().querySelector('h3').textContent).toBe('Log a past workout')
  })

  it('offers no past workout during a workout or for a removed exercise', () => {
    log([session(0, [entry([set(40, 8)], GONE)])])
    exerciseHistorySheet(GONE)
    expect(button(renderTop(), 'Log a past workout')).toBeUndefined()
    log([session(0, [entry([set(60, 5)])])], { active: { id: 'a', entries: [] } })
    exerciseHistorySheet(EX)
    expect(button(renderTop(), 'Log a past workout')).toBeUndefined()
  })

  it('shows ten sessions and more on demand, down to the first', () => {
    log(Array.from({ length: 25 }, (_, i) => session(i, [entry([set(50 + i, 5)])])))
    exerciseHistorySheet(EX)
    const host = renderTop()
    expect(panel(host).textContent).toContain('25 sessions')
    expect(rows(host)).toHaveLength(10)
    click(button(host, 'Show more'))
    expect(rows(host)).toHaveLength(20)
    click(button(host, 'Show more'))
    expect(rows(host)).toHaveLength(25)
    expect(rows(host).at(-1).textContent).toContain('50×5')
    expect(button(host, 'Show more')).toBeUndefined()
  })

  it('reads two entries of the exercise in one workout as one session', () => {
    log([session(0, [entry([set(60, 5)]), entry([set(80, 5)])])])
    exerciseHistorySheet(EX)
    const host = renderTop()
    expect(rows(host)).toHaveLength(1)
    expect(rows(host)[0].querySelector('.ss').textContent).toBe('60×5  ·  80×5')
  })

  it('writes cardio speed in mph for a pound profile', () => {
    log([session(0, [{ id: BIKE, target: { id: BIKE, sets: 1, min: 20, speed: 8 }, sets: [{ min: 20, speed: 16.09, done: true }] }])], { unit: 'lb' })
    exerciseHistorySheet(BIKE)
    expect(rows(renderTop())[0].querySelector('.ss').textContent).toBe('20 min @ 10 mph')
  })

  it('shows the load of an imported session that has no sets, and no volume', () => {
    log([session(0, [{ id: EX, target: { mode: 'reps' }, topW: 70, sets: [] }])])
    exerciseHistorySheet(EX)
    const row = rows(renderTop())[0]
    expect(row.querySelector('.ss').textContent).toBe('70 kg')
    expect(row.textContent.match(/70 kg/g)).toHaveLength(1)
    expect(row.textContent).not.toContain('Volume')
  })

  it('gives the year of a session from another year', () => {
    log([{ ...session(0, [entry([set(60, 5)])]), d: '2019-03-04', start: Date.UTC(2019, 2, 4, 9) }])
    exerciseHistorySheet(EX)
    expect(rows(renderTop())[0].textContent).toContain(fmtDateRange('2019-03-04', '2019-03-04', true))
  })

  it('follows a change of what the weight means and of the 1RM formula while open', () => {
    const each = { ...entry([set(20, 5)], DUMBBELL), target: { mode: 'reps', dbLoad: 'each' } }
    log([session(0, [each])], { dbLoad: withDbLoad({}, DUMBBELL, 'each', 1) })
    exerciseHistorySheet(DUMBBELL)
    const host = renderTop()
    expect(rows(host)[0].querySelector('.ss').textContent).toBe('20 each × 5')
    act(() => useStore.setState(s => ({ S: { ...s.S, dbLoad: withDbLoad({}, DUMBBELL, 'total', 2) } })))
    expect(rows(host)[0].querySelector('.ss').textContent).toBe('40 total × 5')
    const before = rows(host)[0].textContent
    act(() => useStore.setState(s => ({ S: { ...s.S, oneRmFormula: 'brzycki' } })))
    expect(rows(host)[0].textContent).not.toBe(before)
  })
})
