// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/* A diet model in the diet editor: saved by itself with the model's revision, with no validity date. */
const api = vi.hoisted(() => ({ getDietModel: vi.fn(), saveDietModel: vi.fn(), getFoods: vi.fn(), changeFoods: vi.fn() }))
vi.mock('../../lib/trainer-api.js', () => api)

const { default: DietModel } = await import('./DietModel.jsx')
const { dietModelDrafts } = await import('../../lib/diet-draft.js')
const { useStore } = await import('../../store/useStore.js')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const plan = note => ({ until: null, note, menus: [{ id: 'm1', name: 'Menu 1', meals: [] }] })
const model = (rev, note = 'base') => ({ model: { id: 'x', name: 'Cutting', _rev: rev, updated: 1, plan: plan(note) } })

let host, root
const settle = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 0)) })
async function mount() {
  act(() => root.render(<MemoryRouter initialEntries={['/diet-models/x']}><Routes>
    <Route path="/diet-models/:mid" element={<DietModel />} />
    <Route path="/models" element={<p>the models</p>} />
  </Routes></MemoryRouter>))
  await settle()
}
const note = () => host.querySelector('textarea[aria-label="Plan note"]')
const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label)
const press = async label => { act(() => button(label).click()); await settle() }

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset()
  api.getDietModel.mockResolvedValue(model(3))
  api.saveDietModel.mockImplementation(async (id, body) => model(body._rev + 1))
  useStore.setState({ user: { id: 't1' } })
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); dietModelDrafts.drop('x') })

describe('DietModel', () => {
  it('shows the model\'s name and plan, without a validity date, and saves edits with its revision', async () => {
    await mount()
    expect(host.querySelector('h2').textContent).toBe('Cutting')
    expect(note().value).toBe('base')
    expect(host.querySelector('input[type="date"]')).toBeNull()
    type(note(), 'more')
    await act(async () => { await dietModelDrafts.whenSaved('x') })
    expect(api.saveDietModel).toHaveBeenCalledWith('x', { plan: plan('more'), _rev: 3 })
  })

  it('goes back to the diet list', async () => {
    await mount()
    expect(host.querySelector('[data-back]').getAttribute('data-back')).toBe('/models')
    await press('Back')
    expect(host.textContent).toContain('the models')
  })

  it('a 409 says the model changed, and Reload reads it again', async () => {
    api.saveDietModel.mockRejectedValue(Object.assign(new Error('x'), { status: 409 }))
    await mount()
    type(note(), 'mine')
    await act(async () => { await dietModelDrafts.whenSaved('x').catch(() => {}) })
    expect(host.querySelector('[role="alert"]').textContent).toContain('The model changed somewhere else')
    api.getDietModel.mockResolvedValue(model(8, 'theirs'))
    await press('Reload')
    expect(note().value).toBe('theirs')
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('a save that fails says so, and Try again sends it', async () => {
    api.saveDietModel.mockRejectedValueOnce(new Error('offline'))
    await mount()
    type(note(), 'mine')
    await act(async () => { await dietModelDrafts.whenSaved('x').catch(() => {}) })
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not save. Try again.')
    await press('Try again')
    expect(api.saveDietModel).toHaveBeenCalledTimes(2)
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('a model that does not load says so', async () => {
    api.getDietModel.mockRejectedValue(new Error('offline'))
    await mount()
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not load the model.')
    expect(note()).toBeNull()
  })
})
