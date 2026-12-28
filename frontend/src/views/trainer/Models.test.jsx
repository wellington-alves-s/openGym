// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Models from './Models.jsx'
import ModelWorkspace, { dropSession } from './ModelWorkspace.jsx'
import { useWorkspaceStore } from '../../lib/workspace.js'
import { DEF, useStore } from '../../store/useStore.js'
import { draftKey, formDrafts } from '../../lib/form-drafts.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* The trainer's models: the list, a new one opened in the editor, renamed, deleted once confirmed. */
const mocks = vi.hoisted(() => ({ listModels: vi.fn(), getModel: vi.fn(), createModel: vi.fn(), saveModel: vi.fn(), deleteModel: vi.fn(), confirmSheet: vi.fn(),
  listDietModels: vi.fn(), getDietModel: vi.fn(), createDietModel: vi.fn(), saveDietModel: vi.fn(), deleteDietModel: vi.fn() }))
vi.mock('../../lib/trainer-api.js', () => ({
  listModels: (...a) => mocks.listModels(...a), getModel: (...a) => mocks.getModel(...a), createModel: (...a) => mocks.createModel(...a),
  saveModel: (...a) => mocks.saveModel(...a), deleteModel: (...a) => mocks.deleteModel(...a),
  listDietModels: (...a) => mocks.listDietModels(...a), getDietModel: (...a) => mocks.getDietModel(...a), createDietModel: (...a) => mocks.createDietModel(...a),
  saveDietModel: (...a) => mocks.saveDietModel(...a), deleteDietModel: (...a) => mocks.deleteDietModel(...a),
}))
const forms = vi.hoisted(() => ({ listFormModels: vi.fn(), deleteFormModel: vi.fn() }))
vi.mock('../../lib/forms-api.js', () => forms)
vi.mock('../../sheets.jsx', () => ({ confirmSheet: (...a) => mocks.confirmSheet(...a) }))

const two = [
  { id: 'm1', name: 'Strength base', updated: Date.UTC(2026, 9, 5, 12), routines: 2, exercises: 7 },
  { id: 'm2', name: 'Deload', updated: Date.UTC(2026, 9, 6, 12), routines: 1, exercises: 1 },
]
const conflict = () => Object.assign(new Error('the model changed elsewhere'), { status: 409, data: { code: 'conflict' } })

function Editor() { return <p>editor {useParams().mid}{useLocation().search}</p> }
let host, root
async function mount() {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root.render(<MemoryRouter initialEntries={['/models']}><Routes>
    <Route path="/models" element={<Models />} />
    <Route path="/models/:mid/plan" element={<Editor />} />
    <Route path="/diet-models/:mid" element={<Editor />} />
    <Route path="/form-models/:mid" element={<Editor />} />
  </Routes></MemoryRouter>))
  await settle()
}
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
function type(el, value) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const press = async (el, label) => { await act(async () => [...el.querySelectorAll('button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label).click()); await settle() }
const submit = async () => { await act(async () => host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); await settle() }
const row = name => [...host.querySelectorAll('li')].find(li => li.querySelector('.tt')?.textContent === name)
const nameField = () => host.querySelector('input[aria-label="Model name"]')

beforeEach(() => {
  for (const m of [...Object.values(mocks), ...Object.values(forms)]) m.mockReset()
  useStore.setState({ S: { ...structuredClone(DEF), unit: 'lb' } })
})
afterEach(() => { act(() => root.unmount()); host.remove() })

describe('Models', () => {
  it('lists the models with their routines, exercises and date, in a labelled list', async () => {
    mocks.listModels.mockResolvedValue(two)
    await mount()
    expect(host.querySelector('ul').getAttribute('aria-label')).toBe('Models')
    expect([...host.querySelectorAll('li .tt')].map(e => e.textContent)).toEqual(['Strength base', 'Deload'])
    expect(row('Strength base').textContent).toContain('2 routines · 7 exercises')
    expect(row('Deload').textContent).toContain('1 routine · 1 exercise')
  })

  it('a tap on a model opens it in the editor', async () => {
    mocks.listModels.mockResolvedValue(two)
    await mount()
    await act(async () => row('Deload').querySelector('[role="button"]').click())
    expect(host.textContent).toContain('editor m2')
  })

  it('makes a new empty model in the trainer\'s unit, once it has a name, and opens it', async () => {
    mocks.listModels.mockResolvedValue([])
    mocks.createModel.mockResolvedValue({ model: { id: 'm9', name: 'Hypertrophy', _rev: 1, updated: 1 } })
    await mount()
    await press(host, 'New model')
    expect(nameField().maxLength).toBe(40)
    type(nameField(), '   ')
    await submit()
    expect(host.querySelector('[role="alert"]').textContent).toBe('Enter a name')
    expect(mocks.createModel).not.toHaveBeenCalled()
    type(nameField(), ' Hypertrophy ')
    await submit()
    expect(mocks.createModel).toHaveBeenCalledWith({ name: 'Hypertrophy', bundle: { opengym_plan: 1, unit: 'lb', week: {}, routines: [], customEx: [] } })
    expect(host.textContent).toContain('editor m9')
  })

  it('renames with the rev it reads first, reads it once more after a 409, and refreshes the list', async () => {
    mocks.listModels.mockResolvedValueOnce(two).mockResolvedValue([{ ...two[0], name: 'Power' }, two[1]])
    mocks.getModel.mockResolvedValueOnce({ model: { id: 'm1', _rev: 3 } }).mockResolvedValueOnce({ model: { id: 'm1', _rev: 4 } })
    mocks.saveModel.mockRejectedValueOnce(conflict()).mockResolvedValueOnce({ model: { id: 'm1', _rev: 5 } })
    await mount()
    await press(row('Strength base'), 'Rename Strength base')
    expect(nameField().value).toBe('Strength base')
    type(nameField(), 'Power')
    await submit()
    expect(mocks.getModel).toHaveBeenCalledTimes(2)
    expect(mocks.saveModel.mock.calls).toEqual([['m1', { name: 'Power', _rev: 3 }], ['m1', { name: 'Power', _rev: 4 }]])
    expect(mocks.listModels).toHaveBeenCalledTimes(2)
    expect([...host.querySelectorAll('li .tt')].map(e => e.textContent)).toEqual(['Power', 'Deload'])
    expect(nameField()).toBeNull()
  })

  it('a rename that meets a second 409 says so and keeps the field', async () => {
    mocks.listModels.mockResolvedValue(two)
    mocks.getModel.mockResolvedValue({ model: { id: 'm1', _rev: 3 } })
    mocks.saveModel.mockRejectedValue(conflict())
    await mount()
    await press(row('Strength base'), 'Rename Strength base')
    type(nameField(), 'Power')
    await submit()
    expect(mocks.saveModel).toHaveBeenCalledTimes(2)
    expect(host.querySelector('[role="alert"]').textContent).toBe('The model changed somewhere else')
    expect(nameField().value).toBe('Power')
  })

  it('deletes a model only once confirmed, then refreshes the list', async () => {
    mocks.listModels.mockResolvedValueOnce(two).mockResolvedValue([two[1]])
    mocks.deleteModel.mockResolvedValue({ ok: true })
    await mount()
    await press(row('Strength base'), 'Delete Strength base')
    expect(mocks.confirmSheet).toHaveBeenCalledTimes(1)
    expect(mocks.confirmSheet.mock.calls[0][0]).toMatchObject({ title: 'Delete Strength base?', confirmText: 'Delete model', danger: true })
    expect(mocks.deleteModel).not.toHaveBeenCalled()
    await act(async () => mocks.confirmSheet.mock.calls[0][0].onConfirm()); await settle()
    expect(mocks.deleteModel).toHaveBeenCalledWith('m1')
    expect([...host.querySelectorAll('li .tt')].map(e => e.textContent)).toEqual(['Deload'])
    expect(document.activeElement).toBe(host.querySelector('h2'))
  })

  it('with no models says how to make one', async () => {
    mocks.listModels.mockResolvedValue([])
    await mount()
    expect(host.textContent).toContain('No models yet. Make one here, or save a month of a program as a model.')
  })

  /* A save that failed on the way out leaves the model's session open with its edits and rev. A
     rename sends those edits first, so the editor never meets a 409 the trainer caused. */
  describe('with edits a failed save left in the model', () => {
    const offline = () => Object.assign(new Error('offline'), { status: 0 })
    const model = rev => ({ model: { id: 'm1', name: 'Strength base', updated: 1, _rev: rev,
      bundle: { opengym_plan: 1, unit: 'lb', week: {}, customEx: [], routines: [{ id: 'r1', name: 'Push', emoji: 'dumbbell', ex: [] }] } } })
    let store
    function Probe() {
      store = useWorkspaceStore()
      const nav = useNavigate()
      return <button onClick={() => nav('/models')}>leave</button>
    }
    async function leaveWithEdits() {
      host = document.createElement('div')
      document.body.appendChild(host)
      root = createRoot(host)
      await act(async () => root.render(<MemoryRouter initialEntries={['/models/m1/plan']}><Routes>
        <Route path="/models" element={<Models />} />
        <Route path="/models/:mid/plan" element={<ModelWorkspace />}><Route index element={<Probe />} /></Route>
      </Routes></MemoryRouter>))
      await settle()
      act(() => store.getState().update(s => { s.routines[0].name = 'Held edit' }))
      await press(host, 'leave'); await settle()
    }
    afterEach(() => dropSession('m1'))

    it('sends them with the old rev before the rename, and the model opens again without a conflict', async () => {
      let rev = 3
      mocks.getModel.mockImplementation(async () => model(rev))
      mocks.listModels.mockResolvedValue(two)
      mocks.saveModel.mockRejectedValueOnce(offline()).mockImplementation(async () => model(++rev))
      await leaveWithEdits()
      expect(mocks.saveModel).toHaveBeenCalledTimes(1)
      await press(row('Strength base'), 'Rename Strength base')
      type(nameField(), 'Power')
      await submit()
      const calls = mocks.saveModel.mock.calls.slice(1)
      expect(calls.map(([id, body]) => [id, Object.keys(body).filter(k => body[k] !== undefined).sort(), body._rev]))
        .toEqual([['m1', ['_rev', 'bundle'], 3], ['m1', ['_rev', 'name'], 4]])
      expect(calls[0][1].bundle.routines[0].name).toBe('Held edit')
      expect(nameField()).toBeNull()
      await act(async () => row('Strength base').querySelector('[role="button"]').click()); await settle()
      expect(host.querySelector('[role="alert"]')).toBeNull()
      expect(mocks.getModel).toHaveBeenCalledTimes(3)   // open, the rename, open again
    })

    it('the list reads again once the last save of the editor is in, so its counts are not one save behind', async () => {
      let release
      mocks.getModel.mockResolvedValue(model(3))
      mocks.listModels.mockResolvedValueOnce(two).mockResolvedValue([{ ...two[0], routines: 3 }, two[1]])
      mocks.saveModel.mockReturnValue(new Promise(r => { release = r }))
      await leaveWithEdits()
      expect(row('Strength base').textContent).toContain('2 routines')
      await act(async () => release(model(4))); await settle()
      expect(mocks.listModels).toHaveBeenCalledTimes(2)
      expect(row('Strength base').textContent).toContain('3 routines')
    })

    it('refuses the rename while they still cannot be saved', async () => {
      mocks.getModel.mockResolvedValue(model(3))
      mocks.listModels.mockResolvedValue(two)
      mocks.saveModel.mockRejectedValue(offline())
      await leaveWithEdits()
      await press(row('Strength base'), 'Rename Strength base')
      type(nameField(), 'Power')
      await submit()
      expect(host.querySelector('[role="alert"]').textContent).toBe('Could not save. Try again.')
      expect(mocks.saveModel.mock.calls.some(([, body]) => body.name !== undefined)).toBe(false)
      expect(nameField().value).toBe('Power')
    })
  })

  it('a list that does not load says so, and Try again reads it again', async () => {
    mocks.listModels.mockRejectedValueOnce(Object.assign(new Error('offline'), { status: 0 })).mockResolvedValue(two)
    await mount()
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not load the models')
    await press(host, 'Try again')
    expect(mocks.listModels).toHaveBeenCalledTimes(2)
    expect(host.querySelectorAll('li')).toHaveLength(2)
  })
})

/* The other half of the page: the diet models, the same list over its own routes. */
describe('Diet models', () => {
  const diets = [{ id: 'd1', name: 'Cutting', updated: Date.UTC(2026, 9, 5, 12), menus: 2, meals: 5 }]
  const toDiet = async () => { await mount(); await press(host, 'Nutrition') }

  it('the toggle shows the diet models with their menus and meals, and back the training ones', async () => {
    mocks.listModels.mockResolvedValue(two)
    mocks.listDietModels.mockResolvedValue(diets)
    await toDiet()
    expect([...host.querySelectorAll('li .tt')].map(e => e.textContent)).toEqual(['Cutting'])
    expect(row('Cutting').textContent).toContain('2 menus · 5 meals')
    await press(host, 'Training')
    expect([...host.querySelectorAll('li .tt')].map(e => e.textContent)).toEqual(['Strength base', 'Deload'])
  })

  it('a tap opens a diet model, and a new one starts with one empty menu', async () => {
    mocks.listModels.mockResolvedValue([])
    mocks.listDietModels.mockResolvedValue(diets)
    mocks.createDietModel.mockResolvedValue({ model: { id: 'd9' } })
    await toDiet()
    await press(host, 'New model')
    type(nameField(), 'Bulking')
    await submit()
    expect(mocks.createDietModel).toHaveBeenCalledWith({ name: 'Bulking', plan: { until: null, note: '', menus: [{ id: expect.any(String), name: 'Menu 1', meals: [] }] } })
    expect(mocks.createModel).not.toHaveBeenCalled()
    expect(host.textContent).toContain('editor d9')
    act(() => root.unmount()); host.remove()
    await toDiet()
    await act(async () => row('Cutting').querySelector('[role="button"]').click())
    expect(host.textContent).toContain('editor d1')
  })

  it('renames with the rev it reads and deletes once confirmed, leaving the training models alone', async () => {
    mocks.listModels.mockResolvedValue(two)
    mocks.listDietModels.mockResolvedValue(diets)
    mocks.getDietModel.mockResolvedValue({ model: { id: 'd1', _rev: 6 } })
    mocks.saveDietModel.mockResolvedValue({ model: { id: 'd1', _rev: 7 } })
    mocks.deleteDietModel.mockResolvedValue({ ok: true })
    await toDiet()
    await press(row('Cutting'), 'Rename Cutting')
    type(nameField(), 'Lean')
    await submit()
    expect(mocks.saveDietModel).toHaveBeenCalledWith('d1', { name: 'Lean', _rev: 6 })
    await press(row('Cutting'), 'Delete Cutting')
    await act(async () => mocks.confirmSheet.mock.calls[0][0].onConfirm()); await settle()
    expect(mocks.deleteDietModel).toHaveBeenCalledWith('d1')
    expect(mocks.saveModel).not.toHaveBeenCalled()
    expect(mocks.deleteModel).not.toHaveBeenCalled()
  })

  it('with none says how to make one', async () => {
    mocks.listModels.mockResolvedValue([])
    mocks.listDietModels.mockResolvedValue([])
    await toDiet()
    expect(host.textContent).toContain('No models yet. Make one here, or save a meal plan as a model.')
  })
})

/* The third tab: the questionnaire templates. Renamed and made in their own editor (FormModel), not here. */
describe('Questionnaire models', () => {
  const list = [{ id: 'f1', name: 'Intake', updated: Date.UTC(2026, 9, 5, 12), questions: 17 }, { id: 'f2', name: 'Sleep', updated: Date.UTC(2026, 9, 6, 12), questions: 1 }]
  const toForms = async () => { await mount(); await press(host, 'Questionnaires') }
  beforeEach(() => { mocks.listModels.mockResolvedValue([]); forms.listFormModels.mockResolvedValue(list) })
  afterEach(() => formDrafts.clear())

  it('lists them with their question count and no rename, and a tap opens one', async () => {
    await toForms()
    expect(row('Intake').textContent).toContain('17 questions')
    expect(row('Sleep').textContent).toContain('1 question ·')
    expect(host.querySelector('[aria-label="Rename Intake"]')).toBeNull()
    await act(async () => row('Sleep').querySelector('[role="button"]').click())
    expect(host.textContent).toContain('editor f2')
  })

  it.each([['Blank', 'blank'], ['Anamnesis', 'anamnesis']])('New model offers %s, which opens the editor without saving', async (label, start) => {
    await toForms()
    await press(host, 'New model')
    expect(nameField()).toBeNull()
    await press(host, label)
    expect(host.textContent).toContain('editor new?start=' + start)
  })

  it('deletes once confirmed, and the unsaved draft of that model goes with it', async () => {
    useStore.setState({ user: { id: 't1' } })
    formDrafts.set(draftKey('f1'), { name: 'x', questions: [] })
    forms.deleteFormModel.mockResolvedValue({ ok: true })
    await toForms()
    await press(row('Intake'), 'Delete Intake')
    expect(forms.deleteFormModel).not.toHaveBeenCalled()
    await act(async () => mocks.confirmSheet.mock.calls[0][0].onConfirm()); await settle()
    expect(forms.deleteFormModel).toHaveBeenCalledWith('f1')
    expect(formDrafts.size).toBe(0)
  })

  it('with none says how to make one', async () => {
    forms.listFormModels.mockResolvedValue([])
    await toForms()
    expect(host.textContent).toContain('No questionnaires yet. Make one here, blank or from the anamnesis.')
  })
})
