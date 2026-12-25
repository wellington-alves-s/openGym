// @vitest-environment happy-dom
// The finish summary and History detail show what was measured: completion, the exercises done,
// repetitions, calories, the time split, muscle fatigue and an editable session note.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRoot } from 'react-dom/client'
import { DEF, useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { finishWorkoutNow, workoutDetailSheet } from './sheets.jsx'

const clone = v => JSON.parse(JSON.stringify(v))
const S = () => useStore.getState().S
const BENCH = '0025'
const SQUAT = '0043'
let mounted = []
let host

async function renderTopSheet() {
  const sheet = useUI.getState().sheets.at(-1)
  host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  act(() => root.render(sheet.render(() => useUI.getState().closeSheet(sheet.id))))
  // The photo section asks the media store whether it can keep files; let that answer land.
  await act(async () => {})
}
const unmount = () => { mounted.splice(0).forEach(r => act(() => r.unmount())) }

const set = (done = true, more = {}) => ({ w: 60, r: 5, done, ...more })
const entry = (id, sets) => ({ id, target: { mode: 'reps', sets: sets.length, reps: 5, weight: 60 }, sets })

async function finish(entries, over = {}) {
  const st = clone(DEF)
  st.active = { id: 'fin', d: '2026-12-25', start: Date.now() - 20 * 60000, routineIds: [], name: 'Push', bw: 80, cur: 0, entries, ...over }
  useStore.setState({ S: st, user: null })
  act(() => finishWorkoutNow())
  await renderTopSheet()
}

async function detail(entries, over = {}) {
  const w = {
    id: 'w1', d: '2026-12-20', start: new Date(2026, 11, 20, 17).getTime(), end: new Date(2026, 11, 20, 18).getTime(),
    name: 'Push', vol: 0, prs: [], routineIds: [], entries, ...over,
  }
  const st = clone(DEF)
  st.workouts = [w]
  useStore.setState({ S: st, user: null })
  workoutDetailSheet(w)
  await renderTopSheet()
}

const figure = name => host.querySelector(`[data-figure="${name}"] .v`)?.textContent
const headings = () => [...host.querySelectorAll('h4')].map(h => h.textContent)
const textarea = () => host.querySelector('textarea')
const type = value => act(() => {
  Object.getOwnPropertyDescriptor(textarea().constructor.prototype, 'value').set.call(textarea(), value)
  textarea().dispatchEvent(new Event('input', { bubbles: true }))
})
const blur = () => act(() => { textarea().dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  useUI.setState({ sheets: [], timer: null, work: null })
})
afterEach(() => {
  unmount()
  document.body.innerHTML = ''
})

describe('finish summary figures', () => {
  it('reports completion from the session, not from the saved record', async () => {
    await finish([entry(BENCH, [set(), set()]), entry(SQUAT, [set(false), set(false)])])
    expect(S().workouts.at(-1).entries).toHaveLength(1)
    expect(figure('pct')).toBe('50%')
    expect(figure('exercises')).toBe('1 of 2')
    expect(figure('reps')).toBe('10')
    expect(figure('calories')).toBe('≈ 98 kcal')
    expect(headings()).toContain('Exercises done')
    expect([...host.querySelectorAll('[data-done-row] [data-count]')].map(e => e.textContent)).toEqual(['2/2'])
    expect(headings()).toContain('Muscle fatigue')
    expect(host.querySelector('.mrow[data-muscle]')).toBeTruthy()
  })

  it('leaves out the list and the fatigue when nothing was done', async () => {
    await finish([entry(BENCH, [set(false)])])
    expect(figure('pct')).toBe('0%')
    expect(figure('exercises')).toBe('0 of 1')
    expect(headings()).not.toContain('Exercises done')
    expect(headings()).not.toContain('Muscle fatigue')
    expect(headings()).not.toContain('Time split')
  })

  it('asks for a body weight instead of a calorie number', async () => {
    await finish([entry(BENCH, [set()])], { bw: null })
    expect(host.querySelector('[data-figure="calories"]').textContent).toContain('Log your body weight to see calories.')
  })

  it('saves the note typed on the summary', async () => {
    await finish([entry(BENCH, [set()])])
    type('  Felt strong  ')
    unmount()
    expect(S().workouts.at(-1).note).toBe('Felt strong')
  })

  it('starts from the note written during the workout, and one cleared after a blur stays cleared', async () => {
    await finish([entry(BENCH, [set()])], { note: 'Slept badly' })
    expect(textarea().value).toBe('Slept badly')
    type('Better than expected')
    blur()
    expect(S().workouts.at(-1).note).toBe('Better than expected')
    type('')
    unmount()
    expect(S().workouts.at(-1).note).toBeUndefined()
  })

  it('shows the split only when something was measured', async () => {
    await finish([entry(BENCH, [set(true, { tRest: 90, tWork: 40 })])])
    expect(headings()).toContain('Time split')
    expect([...host.querySelectorAll('[data-part]')].map(e => e.dataset.part)).toEqual(['exec', 'rest', 'other'])
    expect(host.querySelector('.tsplit').textContent).toContain('Rest1:30')
    expect(host.querySelector('.tsplit').textContent).toContain('Execution40s')
    unmount()
    await finish([entry(BENCH, [set()])])
    expect(headings()).not.toContain('Time split')
  })
})

describe('History detail figures', () => {
  it('shows the split and calories', async () => {
    await detail([entry(BENCH, [set(true, { tPrep: 10, tRest: 60 })])], { bw: 80 })
    expect(headings()).toContain('Time split')
    expect(figure('calories')).toBe('≈ 294 kcal')
  })

  it('shows neither without a measured set or a body weight', async () => {
    await detail([entry(BENCH, [set()])])
    expect(headings()).not.toContain('Time split')
    expect(host.querySelector('[data-figure="calories"]')).toBeNull()
  })

  it('shows no calories for an imported workout with no clock', async () => {
    await detail([entry(BENCH, [set()])], { bw: 80, start: undefined, end: undefined })
    expect(host.querySelector('[data-figure="calories"]')).toBeNull()
  })
})
