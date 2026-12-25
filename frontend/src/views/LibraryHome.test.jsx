// @vitest-environment happy-dom
// The Exercises tab opens on the muscle explorer; "List" swaps to the flat Library and its
// "By muscle" button swaps back.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LibraryHome from './LibraryHome.jsx'
import BodyMapLabeled from '../components/BodyMapLabeled.jsx'
import MuscleExplorer from '../components/MuscleExplorer.jsx'
import Modals from '../components/Modals.jsx'
import { useUI } from '../store/useUI.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => {
  const state = { S: null }
  state.snapshot = () => ({ S: state.S, user: null, update: () => {} })
  return state
})
vi.mock('../store/useStore.js', () => {
  const useStore = selector => selector ? selector(mocks.snapshot()) : mocks.snapshot()
  useStore.getState = mocks.snapshot
  return { useStore }
})
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }))
vi.mock('../sheets.jsx', () => ({ exerciseDetailSheet: vi.fn(), addToRoutineSheet: vi.fn(), customExSheet: vi.fn() }))

const mounted = []
const btn = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent === text)

beforeEach(() => {
  mocks.S = { unit: 'kg', lang: 'en', routines: [], workouts: [], customEx: [], exWeights: {}, equipProfiles: [], activeEquipId: null, equipFilterOn: false, exerciseView: 'cards' }
  document.body.innerHTML = ''
})
afterEach(() => { act(() => { mounted.splice(0).forEach(root => root.unmount()) }) })

const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const nameBtn = (host, label) => [...host.querySelectorAll('.bm-name')].find(b => b.textContent === label)
const titles = host => [...host.querySelectorAll('.list .item .tt')].map(e => e.textContent)
async function mount(node = <LibraryHome />) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  act(() => root.render(node))
  await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('.bm-name')).not.toBeNull() })
  return host
}
function topSheet() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  const top = useUI.getState().sheets.at(-1)
  act(() => root.render(top.render(() => useUI.getState().closeSheet(top.id))))
  return host
}

describe('LibraryHome search and cardio', () => {
  it('searches the whole catalogue in place of the map, keeping the field', async () => {
    const host = await mount()
    const input = host.querySelector('.search input')
    input.focus()
    expect(input.getAttribute('aria-label')).toBe('Search exercises')
    type(input, 'bench press')
    expect(host.querySelector('.bm-lab')).toBeNull()
    expect(host.querySelectorAll('.list .item').length).toBeGreaterThan(0)
    expect(host.querySelector('.search input')).toBe(input)
    expect(document.activeElement).toBe(input)
    for (const text of ['Also trains', 'Primary target', 'Exercises for', 'Clear selection']) expect(host.textContent).not.toContain(text)
    type(input, '')
    expect(host.querySelector('.bm-lab')).not.toBeNull()
    expect(host.querySelector('.list')).toBeNull()
    expect(host.querySelector('.search input')).toBe(input)
  })

  it('keeps no filter from an earlier list for the next search', async () => {
    const host = await mount()
    const input = host.querySelector('.search input')
    act(() => nameBtn(host, 'Biceps').click())
    act(() => [...host.querySelectorAll('.chips .chip')].find(c => c.textContent === 'lower arms').click())
    type(input, 'curl')
    act(() => btn(host, 'Clear selection').click())
    expect(input.value).toBe('')
    expect(host.querySelector('.bm-lab')).not.toBeNull()
    expect(host.querySelector('.search-count')).toBeNull()
    type(input, 'bench press')
    expect(host.querySelectorAll('.list .item').length).toBeGreaterThan(0)
    expect(btn(host, 'All').classList.contains('on')).toBe(true)
  })

  it('lists cardio and adds it to the picked muscles', async () => {
    useUI.setState({ sheets: [] })
    const host = await mount()
    act(() => nameBtn(host, 'Cardio').click())
    expect(nameBtn(host, 'Cardio').getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('h4').textContent).toBe('Exercises for Cardio')
    expect(host.querySelectorAll('.list .item').length).toBeGreaterThan(0)
    expect([...host.querySelectorAll('.list .item .ss')].every(e => e.textContent.startsWith('Primary target'))).toBe(true)
    act(() => nameBtn(host, 'Biceps').click())
    expect(host.querySelector('h4').textContent).toBe('Exercises for Cardio, Biceps')
    act(() => btn(host, 'Muscle groups (2)').click())
    const sheet = topSheet()
    expect(btn(sheet, 'Cardio').getAttribute('aria-pressed')).toBe('true')
    act(() => btn(sheet, 'Apply').click())
    expect(host.querySelector('h4').textContent).toBe('Exercises for Biceps, Cardio')
    act(() => btn(host, 'Rotate').click())
    expect(nameBtn(host, 'Cardio').getAttribute('aria-pressed')).toBe('true')
  })

  it('follows the list or cards setting', async () => {
    mocks.S.exerciseView = 'list'
    const host = await mount()
    act(() => nameBtn(host, 'Chest').click())
    expect(host.querySelector('.list')).not.toBeNull()
    expect(host.querySelector('.ex-grid')).toBeNull()
  })

  it('finds own cardio exercises too', async () => {
    mocks.S.customEx = [{ id: 'c1', n: 'Zorbing Laps', bp: 'cardio', tg: 'cardiovascular system', eq: 'body weight', custom: true }]
    const host = await mount()
    act(() => nameBtn(host, 'Cardio').click())
    type(host.querySelector('.search input'), 'zorbing')
    expect(titles(host).some(n => /zorbing laps/i.test(n))).toBe(true)
  })

  it('opens on the side the muscle is drawn on, and scrolls to the list only after a tap', async () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    const host = await mount(<MuscleExplorer labeled initial="gluteal" onDetail={() => {}} />)
    expect(nameBtn(host, 'Glutes')).toBeDefined()
    expect(scroll).not.toHaveBeenCalled()
    act(() => btn(host, 'Rotate').click())
    expect(nameBtn(host, 'Chest')).toBeDefined()
    act(() => nameBtn(host, 'Chest').click())
    expect(scroll).toHaveBeenCalledTimes(1)
    scroll.mockRestore()
  })

  it('brings the list up after the Muscle groups sheet has put the page back', async () => {
    useUI.setState({ sheets: [] })
    const order = []
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => order.push('list'))
    const page = vi.spyOn(window, 'scrollTo').mockImplementation(() => order.push('page'))
    const host = await mount(<><LibraryHome /><Modals /></>)
    act(() => nameBtn(host, 'Chest').click())
    order.length = 0
    act(() => btn(host, 'Muscle groups (1)').click())
    const sheet = host.querySelector('.sheet')
    act(() => btn(sheet, 'Chest').click())
    act(() => btn(sheet, 'Biceps').click())   // still one muscle, another one
    act(() => btn(sheet, 'Apply').click())
    expect(host.querySelector('h4').textContent).toBe('Exercises for Biceps')
    await vi.waitFor(() => expect(order).toContain('list'))
    expect(order.filter(x => x === 'list')).toHaveLength(1)
    expect(order).toContain('page')
    expect(order.at(-1)).toBe('list')
    scroll.mockRestore(); page.mockRestore()
  })

  it('stretches the map to a phone window, and not with stretch off', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    vi.stubGlobal('innerHeight', 5000)
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 390, bottom: 0, width: 390, height: 0 })
    const height = host => Number(host.querySelector('.bm-lab svg').getAttribute('viewBox').split(' ')[3])
    const natural = height(await mount(<BodyMapLabeled stretch={false} onMuscle={() => {}} />))
    expect(height(await mount(<BodyMapLabeled onMuscle={() => {}} />))).toBeCloseTo(natural * 1.5)
    rect.mockRestore(); vi.unstubAllGlobals()
  })
})

describe('LibraryHome', () => {
  it('names the muscles on the figure and Rotate turns it to the back', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    mounted.push(root)
    act(() => root.render(<LibraryHome />))
    await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('.bm-name')).not.toBeNull() })   // the outlines load on first render
    const names = () => [...host.querySelectorAll('.bm-name')].map(b => b.textContent)
    expect(names()).toContain('Chest')
    expect(names()).not.toContain('Glutes')
    act(() => btn(host, 'Rotate').click())
    expect(names()).toContain('Glutes')
    expect(names()).not.toContain('Chest')
    act(() => [...host.querySelectorAll('.bm-name')].find(b => b.textContent === 'Glutes').click())
    expect(host.textContent).toContain('Exercises for Glutes')
    expect(host.querySelector('.list').classList.contains('ex-grid')).toBe(true)
    expect(host.querySelector('.search-row button[aria-label="Cards"]')).not.toBeNull()
    act(() => btn(host, 'Alphabetical').click())
    const shown = [...host.querySelectorAll('.list .item .tt')].map(e => e.textContent)
    expect(shown.length).toBeGreaterThan(1)
    expect(shown).toEqual([...shown].sort((x, y) => x.localeCompare(y)))
  })

  it('takes several muscles and several equipment types, each from its sheet', async () => {
    useUI.setState({ sheets: [] })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    mounted.push(root)
    act(() => root.render(<LibraryHome />))
    await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('.bm-name')).not.toBeNull() })
    const nameBtn = label => [...host.querySelectorAll('.bm-name')].find(b => b.textContent === label)
    act(() => nameBtn('Chest').click())
    act(() => btn(host, 'Rotate').click())
    act(() => nameBtn('Glutes').click())
    expect(host.textContent).toContain('Exercises for Chest, Glutes')
    const itemsFor = () => host.querySelectorAll('.list .item').length
    // the muscle sheet: untick Chest, tick Triceps; the heading follows, in the map's order
    act(() => btn(host, 'Muscle groups (2)').click())
    const sheetHost = () => { const h = document.createElement('div'); document.body.appendChild(h); const r = createRoot(h); mounted.push(r); const top = useUI.getState().sheets.at(-1); act(() => r.render(top.render(() => useUI.getState().closeSheet(top.id)))); return h }
    let sh = sheetHost()
    act(() => btn(sh, 'Chest').click())
    act(() => btn(sh, 'Triceps').click())
    act(() => btn(sh, 'Apply').click())
    expect(host.textContent).toContain('Exercises for Triceps, Glutes')
    // equipment: two types narrow the list to exactly those two
    const before = itemsFor()
    act(() => btn(host, 'Equipment').click())
    sh = sheetHost()
    const opts = [...sh.querySelectorAll('.lrow')].map(b => b.textContent.trim())
    expect(opts.length).toBeGreaterThan(2)
    act(() => btn(sh, opts[0]).click())
    act(() => btn(sh, opts[1]).click())
    act(() => btn(sh, 'Apply').click())
    expect(btn(host, 'Equipment (2)')).toBeDefined()
    const kinds = new Set([...host.querySelectorAll('.list .item .ss')].map(e => e.textContent.split(' · ').pop().trim().toLowerCase()))
    expect([...kinds].every(k => [opts[0], opts[1]].map(o => o.toLowerCase()).includes(k))).toBe(true)
    expect(itemsFor()).toBeLessThanOrEqual(before)
  })

  it('starts on the muscle explorer and toggles to the list and back', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    mounted.push(root)
    act(() => root.render(<LibraryHome />))
    expect(host.querySelectorAll('.search input')).toHaveLength(1)
    expect(host.querySelector('.list')).toBeNull()            // no exercises until a muscle is chosen or something is typed
    expect(btn(host, 'By muscle')).toBeUndefined()
    act(() => btn(host, 'List').click())
    expect(host.querySelector('.list')).not.toBeNull()
    act(() => btn(host, 'By muscle').click())
    expect(btn(host, 'List')).toBeDefined()
  })
})
