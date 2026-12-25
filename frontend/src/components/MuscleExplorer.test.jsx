// @vitest-environment happy-dom
// Issue #71 (the same rule Library and the exercise picker already keep): choosing a body part
// after picking an equipment type must not reset the equipment filter back to "any equipment"
// when the new body part still has exercises under it. MuscleExplorer used to clear it on every
// body-part tap regardless — the only one of the three exercise browsers that did.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// The first render indexes all 5,600+ catalogue exercises for search and the muscle map, which
// takes over a second here on its own and longer on a busy runner.
vi.setConfig({ testTimeout: 15000 })
import { createRoot } from 'react-dom/client'
import MuscleExplorer from './MuscleExplorer.jsx'
import { useUI } from '../store/useUI.js'
import { EXIDX, registerCustom } from '../lib/exercises.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => {
  const state = { S: null }
  state.snapshot = () => ({ S: state.S, user: null, update: mut => { const next = structuredClone(state.S); mut(next); state.S = next } })
  return state
})
vi.mock('../store/useStore.js', () => {
  const useStore = selector => selector ? selector(mocks.snapshot()) : mocks.snapshot()
  useStore.getState = mocks.snapshot
  return { useStore }
})

const mounted = []
async function render(props = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  act(() => root.render(<MuscleExplorer {...props} />))
  await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('.bm-name')).not.toBeNull() })   // the outlines load on first render
  return host
}
const chipByText = (host, text) =>
  [...host.querySelectorAll('.chips .chip')].find(b => b.textContent.trim() === text)
const chipStarting = (host, label) =>
  [...host.querySelectorAll('.chips .chip')].find(b => b.textContent.startsWith(label))
const muscle = (host, label) => [...host.querySelectorAll('.bm-name')].find(b => b.textContent === label)
const btn = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === text)
// The Equipment sheet, opened and with one row tapped and applied.
function pickEquipment(host, name) {
  act(() => { btn(host, 'Equipment').click() })
  const sheet = document.createElement('div')
  document.body.appendChild(sheet)
  const root = createRoot(sheet)
  mounted.push(root)
  const top = useUI.getState().sheets.at(-1)
  act(() => root.render(top.render(() => useUI.getState().closeSheet(top.id))))
  expect(btn(sheet, name), name + ' should be offered').toBeTruthy()
  act(() => { btn(sheet, name).click() })
  act(() => { btn(sheet, 'Apply').click() })
}
function type(el, value) {
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
const isOn = el => el.className.split(/\s+/).includes('on')

beforeEach(() => {
  mocks.S = {
    unit: 'kg', lang: 'en', body: 'male', routines: [], workouts: [], customEx: [], exWeights: {},
    equipProfiles: [], activeEquipId: null, equipFilterOn: false, favEx: [],
  }
  useUI.setState({ sheets: [] })
  document.body.innerHTML = ''
})
afterEach(() => { act(() => { mounted.splice(0).forEach(root => root.unmount()) }) })

describe('MuscleExplorer equipment row', () => {
  it('stays clear of the search that sticks to the top of the picker', async () => {
    mocks.S = { ...mocks.S, equipProfiles: [{ id: 'g', name: 'Home', equipment: ['dumbbell'] }], activeEquipId: 'g', equipFilterOn: true }
    const top = host => parseFloat(btn(host, 'Show all equipment').parentElement.style.marginTop)
    expect(top(await render({ onPick: () => {} }))).toBeGreaterThanOrEqual(0)
    expect(top(await render())).toBe(-4)
  })
})

describe('MuscleExplorer body-part chips keep the equipment filter', () => {
  // Biceps has dumbbell exercises under both "lower arms" and "upper arms" in the catalog, the
  // same shape as issue #71's original repro (lower arms/upper arms + dumbbell).
  it('keeps the dumbbell filter when switching from lower arms to upper arms', async () => {
    const host = await render()
    act(() => { muscle(host, 'Biceps').click() })

    act(() => { chipByText(host, 'lower arms').click() })
    pickEquipment(host, 'dumbbell')
    expect(btn(host, 'Equipment (1)')).toBeTruthy()

    act(() => { chipByText(host, 'upper arms').click() })
    expect(isOn(chipByText(host, 'upper arms'))).toBe(true)
    expect(btn(host, 'Equipment (1)'), 'the filter should still be on under upper arms').toBeTruthy()
    const rows = [...host.querySelectorAll('.list .item .ss')]
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every(e => e.textContent.endsWith('dumbbell'))).toBe(true)
  })

  // "All" body parts is the one chip that does clear the equipment filter — it spans every
  // body part, so there is no "still valid here" question to answer.
  it('"All" body parts still clears the equipment filter', async () => {
    const host = await render()
    act(() => { muscle(host, 'Biceps').click() })
    act(() => { chipByText(host, 'lower arms').click() })
    pickEquipment(host, 'dumbbell')
    expect(btn(host, 'Equipment (1)')).toBeTruthy()

    act(() => { chipByText(host, 'All').click() })
    expect(btn(host, 'Equipment (1)')).toBeUndefined()
    expect(btn(host, 'Equipment')).toBeTruthy()
  })
})

describe('MuscleExplorer search: the × and live count the Library has (#338)', () => {
  it('shows a count while narrowed and a × that empties only the text', async () => {
    const host = await render()
    act(() => { muscle(host, 'Biceps').click() })
    const input = host.querySelector('.search input')
    const count = () => host.querySelector('.search .search-count')
    const clear = () => host.querySelector('.search .clear')
    const rows = () => host.querySelectorAll('.list .item').length
    expect(count()).toBeNull()
    expect(clear()).toBeNull()
    act(() => type(input, 'curl'))
    expect(clear().getAttribute('aria-label')).toBe('Clear')
    expect(Number(count().textContent)).toBeGreaterThan(0)
    expect(rows()).toBe(Math.min(40, Number(count().textContent)))
    act(() => clear().click())
    expect(input.value).toBe('')
    expect(clear()).toBeNull()
    expect(count()).toBeNull()
    act(() => { chipByText(host, 'upper arms').click() })
    expect(count()).toBeTruthy()
    expect(clear()).toBeNull()
  })
})

// #553: Stats' untrained muscles open the explorer on that muscle.
describe('MuscleExplorer opened on a muscle', () => {
  it('starts with it chosen and its exercises listed', async () => {
    const host = await render({ initial: 'biceps', onDetail: vi.fn() })
    expect(muscle(host, 'Biceps').getAttribute('aria-pressed')).toBe('true')
    expect(host.textContent).toContain('Exercises for Biceps')
  })

  it('shows the labelled map turned to the side the muscle is on, without scrolling to the list', async () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    const host = await render({ initial: 'gluteal', onDetail: vi.fn() })
    expect(muscle(host, 'Glutes').getAttribute('aria-pressed')).toBe('true')
    expect(muscle(host, 'Chest')).toBeUndefined()   // the front
    expect(scroll).not.toHaveBeenCalled()
    scroll.mockRestore()
  })
})

describe('MuscleExplorer in the picker', () => {
  const OWN = { id: 'cx1', n: 'zorblax pull', bp: 'back', tg: 'lats', eq: 'custom', custom: true, desc: '' }
  afterEach(() => registerCustom([]))

  it('searches the whole catalogue, own exercises only when they are allowed there', async () => {
    mocks.S.customEx = [OWN]
    registerCustom([OWN])
    const found = async props => {
      const host = await render({ onPick: vi.fn(), ...props })
      act(() => type(host.querySelector('.search input'), 'zorblax'))
      return host.querySelectorAll('.list .item').length
    }
    expect(await found({})).toBe(1)
    expect(await found({ catalogueOnly: true })).toBe(0)
  })

  it('asks for a muscle until there are results, and has no Plan button on a row', async () => {
    const host = await render({ onPick: vi.fn() })
    expect(host.textContent).toContain('Choose a muscle to see exercises that train it.')
    act(() => type(host.querySelector('.search input'), 'curl'))
    expect(host.textContent).not.toContain('Choose a muscle')
    expect(host.querySelectorAll('.list .item').length).toBeGreaterThan(0)
    expect(btn(host, 'Plan')).toBeUndefined()
  })

  // Only a sheet's search stands on the keyboard (index.css reads .picker-search).
  it('keeps its search field at the top of the sheet, above the keyboard', async () => {
    expect((await render({ onPick: vi.fn() })).querySelector('.picker-search .search input')).toBeTruthy()
    expect((await render({ onDetail: vi.fn() })).querySelector('.picker-search')).toBeNull()
  })

  it('keeps the map its natural height there, and stretches it to a phone window elsewhere', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    vi.stubGlobal('innerHeight', 5000)
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 390, bottom: 0, width: 390, height: 0 })
    const height = host => Number(host.querySelector('.bm-lab svg').getAttribute('viewBox').split(' ')[3])
    const inSheet = height(await render({ onPick: vi.fn() }))
    expect(height(await render({ onDetail: vi.fn() }))).toBeCloseTo(inSheet * 1.5)
    rect.mockRestore()
    vi.unstubAllGlobals()
  })
})

describe('MuscleExplorer best weight', () => {
  it('reads a dumbbell in what its weight means now, as the exercise sheet does', async () => {
    Object.assign(mocks.S, { unit: 'kg', workouts: [{ id: 'w1', d: '2026-01-05', start: 1, entries: [{ id: '3695', target: { mode: 'reps', dbLoad: 'total' }, sets: [{ w: 40, r: 8, done: true }] }] }],
      dbLoad: { 3695: { mode: 'each', _ts: 1 } }, favEx: ['3695'] })
    const host = await render({ onDetail: vi.fn() })
    act(() => type(host.querySelector('.search input'), EXIDX['3695'].n))
    expect(host.querySelector('.item .tag.acc').textContent).toBe('20')
  })
})

// #669: the Add exercise picker's "By muscle" lost the Favourites chip its list view has.
describe('MuscleExplorer Favourites chip', () => {
  it('lists the favourites that train the chosen muscle', async () => {
    const { EXDB } = await import('../lib/exercises.js')
    const { musclesOf } = await import('../lib/muscles.js')
    const curl = EXDB.find(e => musclesOf(e).biceps === 1)
    const press = EXDB.find(e => !musclesOf(e).biceps && e.bp === 'chest')
    mocks.S.favEx = [curl.id, press.id]
    const onPick = vi.fn()
    const host = await render({ onPick })
    act(() => { muscle(host, 'Biceps').click() })
    const fav = chipStarting(host, 'Favourites')
    expect(fav, 'a Favourites chip next to All').toBeTruthy()
    expect(fav.textContent).toContain('(1)')
    act(() => { fav.click() })
    expect(isOn(chipStarting(host, 'Favourites'))).toBe(true)
    const rows = [...host.querySelectorAll('.list .item')]
    expect(rows).toHaveLength(1)
    act(() => { rows[0].click() })
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: curl.id }))
    act(() => { chipByText(host, 'All').click() })
    expect(host.querySelectorAll('.list .item').length).toBeGreaterThan(1)
  })

  it('is not there without favourites', async () => {
    const host = await render({ onPick: vi.fn() })
    act(() => { muscle(host, 'Biceps').click() })
    expect(chipStarting(host, 'Favourites')).toBeUndefined()
  })
})
