// @vitest-environment happy-dom
// Issue #632: a weigh-in's `t` is its change stamp, not its day, so an imported history carries the
// import moment on every entry. The body-weight chart places a weigh-in by its own date `d`
// (the Weight 30d tile on Activities does too, see Stats.weight-window.test.jsx).
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ charts: [] }))
vi.mock('../lib/api.js', async importOriginal => ({ ...(await importOriginal()), api: vi.fn(() => Promise.reject(new Error('offline'))), beacon: vi.fn() }))
vi.mock('../components/LineChart.jsx', () => ({ default: props => { mocks.charts.push(props); return null } }))

import { DEF, useStore } from '../store/useStore.js'
import Body from './Body.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const noonOf = d => new Date(d + 'T12:00:00').getTime()
const ago = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)
const stamp = Date.now()   // what stampChange leaves on every entry of a fresh import

// The import shape of issue #632: dates spread over 2021-2022, every `t` the import moment.
const imported = [
  { d: '2021-01-05', w: 90, t: stamp },
  { d: '2021-06-05', w: 89, t: stamp },
  { d: '2021-11-05', w: 88, t: stamp },
  { d: '2022-05-05', w: 87, t: stamp },
  { d: '2022-12-01', w: 76.3, t: stamp },
]
let root, host
afterEach(() => { act(() => root.unmount()); host.remove(); mocks.charts = [] })

function mount(bodyweight) {
  useStore.setState({ S: { ...structuredClone(DEF), unit: 'kg', targetW: null, bodyweight }, user: null, config: null })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root.render(<MemoryRouter initialEntries={['/body']}><Body /></MemoryRouter>))
}
const bwChart = () => mocks.charts.filter(c => c.h === 160).at(-1)   // the weight chart
const press = label => act(() => [...host.querySelectorAll('.seg button')].find(b => b.textContent === label).click())

describe('Body: the weight chart reads the weigh-in\'s own date', () => {
  it('places imported weigh-ins on their own days, not on the import moment', () => {
    mount(imported)
    // nothing is dated inside the 3M default, so the chart is empty until All is picked
    expect(bwChart().points).toEqual([])
    press('All')
    expect(bwChart().points.map(p => p.t)).toEqual(imported.map(b => noonOf(b.d)))
    expect(bwChart().points.map(p => p.y)).toEqual(imported.map(b => b.w))
    expect(bwChart().points.map(p => p.d)).toEqual(imported.map(b => b.d))
  })

  it('draws only the weigh-ins dated inside the range, however they were stamped', () => {
    mount([...imported, { d: ago(5), w: 76.7, t: stamp }, { d: ago(0), w: 76.5, t: stamp }])
    press('1M')
    expect(bwChart().points.map(p => p.d)).toEqual([ago(5), ago(0)])
  })

  it('a weigh-in corrected today stays outside the range, whatever its stamp says', () => {
    // stampChange re-stamps `t` on every later edit too, so correcting a typo in a five-year-old
    // entry leaves it carrying today's stamp.
    const corrected = { d: '2021-01-05', w: 90, t: Date.now() }
    mount([corrected, { d: ago(3), w: 76.7, t: stamp }, { d: ago(0), w: 76.5, t: stamp }])
    press('1M')
    expect(bwChart().points.map(p => p.d)).toEqual([ago(3), ago(0)])
  })

  it('the ranges cut by date: a 2021-2022 import has no month and no year, and All still shows it all', () => {
    mount(imported)
    press('1M')
    expect(bwChart().points).toEqual([])
    press('1Y')
    expect(bwChart().points).toEqual([])
    press('All')
    expect(bwChart().points).toHaveLength(5)
  })
})
