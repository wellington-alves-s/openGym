// @vitest-environment happy-dom
// Activities: the Exercise progress card is a short list of the exercises trained last, plus a
// search over every trained one. Both open the exercise sheet on Statistics.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bindUI } from '../components/ui.jsx'
import { fmtDateRange } from '../lib/format.js'
import { useUI } from '../store/useUI.js'
import { recentExercises } from '../lib/exercise-progress.js'
import Stats from './Stats.jsx'

const mocks = vi.hoisted(() => ({ S: null, open: vi.fn() }))
vi.mock('../components/ActivityOverview.jsx', () => ({ default: () => null }))
vi.mock('../store/useStore.js', () => ({ useStore: selector => selector({ S: mocks.S }) }))
vi.mock('react-router-dom', () => ({ useLocation: () => ({ pathname: '/stats' }), useNavigate: () => () => {} }))
vi.mock('../sheets.jsx', () => ({ exerciseHistorySheet: mocks.open, bwDeltaColor: () => 'inherit' }))
vi.mock('../lib/exercise-progress.js', async original => {
  const real = await original()
  return { ...real, recentExercises: vi.fn(real.recentExercises) }
})
vi.mock('../components/BodyMap.jsx', () => ({ default: () => null, BodyMapLegend: () => null }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true
bindUI(useUI)
const DAY = 86400000
const NOW = Date.now()
const iso = ago => new Date(NOW - ago * DAY).toISOString().slice(0, 10)
const workout = (ago, id, sets, extra = {}) => ({
  id: 'w' + ago, d: iso(ago), start: NOW - ago * DAY, end: NOW - ago * DAY + 3600000, name: 'Day',
  entries: [{ id, target: { mode: 'reps' }, sets: sets.map(s => ({ done: true, ...s })), ...extra }],
})
// Seven exercises; neither the stored order nor the values follow the dates.
const seven = () => [
  workout(4, '0043', [{ w: 100, r: 5 }]),
  workout(400, '0026', [{ w: 200, r: 5 }]),
  workout(2, '2138', [{ min: 20, speed: 10 }], { target: { mode: 'cardio' } }),
  workout(6, '0025', [{ w: 80, r: 5 }]),
  workout(3, 'gone-1', [{ w: 50, r: 8 }], { muscleSnapshot: { n: 'Old Machine' } }),
  workout(20, '0027', [{ w: 60, r: 8 }]),
  workout(5, '0662', [{ w: 0, r: 15 }]),
]

const roots = []
function render(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push(root)
  act(() => root.render(el))
  return host
}
beforeEach(() => { useUI.setState({ sheets: [] }); mocks.open.mockClear() })
afterEach(() => { act(() => { roots.splice(0).forEach(r => r.unmount()) }); document.body.innerHTML = '' })

function card(workouts) {
  mocks.S = { body: 'male', effort: 'none', unit: 'kg', bodyweight: [], routines: [], exWeights: {}, workouts }
  return [...render(<Stats />).querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent === 'Exercise progress')
}
const rows = c => [...c.querySelectorAll('.lrow')]
const part = (row, cls) => row.querySelector(cls)?.textContent
const searchSheet = c => {
  act(() => rows(c).at(-1).click())
  return render(useUI.getState().sheets.at(-1).render(() => useUI.setState({ sheets: [] })))
}

describe('Activities: recent exercises', () => {
  it('lists the five most recent exercises with value and date and no chart', () => {
    const c = card(seven())
    const list = rows(c)
    expect(list).toHaveLength(6)
    expect(list.slice(0, 5).map(r => [part(r, '.lrow-v'), part(r, '.lrow-s')])).toEqual([
      ['10 km/h', 2], ['50 kg', 3], ['100 kg', 4], ['15 reps', 5], ['80 kg', 6],
    ].map(([value, ago]) => [value, fmtDateRange(iso(ago), iso(ago), true)]))
    // A catalogue name in title case, a removed exercise's as it was typed.
    expect(part(list[2], '.lrow-t')).toBe('Barbell Full Squat')
    expect(part(list[1], '.lrow-t')).toBe('Old Machine')
    expect(part(list[5], '.lrow-t')).toBe('Search exercises')
    expect(list[5].querySelector('.lrow-v')).toBeNull()
    expect(c.querySelector('.chart')).toBeNull()
    expect(c.querySelector('.seg')).toBeNull()
  })

  it('gives the year of an exercise last trained in another year', () => {
    const c = card([workout(400, '0025', [{ w: 80, r: 5 }])])
    expect(part(rows(c)[0], '.lrow-s')).toContain(iso(400).slice(0, 4))
  })

  it('leaves the value out when no session has one', () => {
    const c = card([workout(1, '2138', [{ min: 20, speed: 0 }], { target: { mode: 'cardio' } })])
    expect(rows(c)[0].querySelector('.lrow-v')).toBeNull()
  })

  it('opens the sheet on Statistics from a row and from the search', () => {
    const c = card(seven())
    act(() => rows(c)[1].click())
    expect(mocks.open.mock.calls).toEqual([['gone-1', 'stats']])
    const options = [...searchSheet(c).querySelectorAll('.sect-b button')]
    // Every trained exercise, the highest current value first.
    expect(options.map(o => o.textContent.split(' · ')[1])).toEqual(['200 kg', '100 kg', '80 kg', '60 kg', '50 kg', '15 reps', '10 km/h'])
    act(() => options[0].click())
    expect(mocks.open.mock.calls[1]).toEqual(['0026', 'stats'])
    expect(useUI.getState().sheets).toHaveLength(0)
  })

  it('finds a removed exercise by the name it is listed under, wherever it was logged', () => {
    const c = card([
      workout(9, 'gone-1', [{ w: 40, r: 8 }]),
      workout(3, 'gone-1', [{ w: 50, r: 8 }], { n: 'Old Machine' }),
      workout(2, '0025', [{ w: 80, r: 5 }]),
    ])
    const sheet = searchSheet(c)
    const input = sheet.querySelector('input')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'old mach')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect([...sheet.querySelectorAll('.sect-b button')].map(o => o.textContent)).toEqual(['Old Machine · 50 kg'])
  })

  it('reads the history again only when something the list shows has changed', () => {
    card(seven())
    const root = roots.at(-1)
    const again = change => { mocks.S = { ...mocks.S, ...change }; act(() => root.render(<Stats />)) }
    recentExercises.mockClear()
    again({ restSec: 90 })
    expect(recentExercises).not.toHaveBeenCalled()
    again({ unit: 'lb' })
    expect(recentExercises).toHaveBeenCalledTimes(1)
  })

  it('says there is no data yet without workouts', () => {
    const c = card([])
    expect(c.textContent).toBe('Exercise progressNo data yet')
  })
})
