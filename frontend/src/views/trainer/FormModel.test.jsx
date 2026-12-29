// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/* A trainer's questionnaire template: saved with a button, and what is not saved is kept in memory and never lost unsaid. */
const mocks = vi.hoisted(() => ({ getFormModel: vi.fn(), createFormModel: vi.fn(), saveFormModel: vi.fn(), confirmSheet: vi.fn() }))
vi.mock('../../lib/forms-api.js', () => mocks)
vi.mock('../../sheets.jsx', () => ({ confirmSheet: (...a) => mocks.confirmSheet(...a) }))

const { default: FormModel } = await import('./FormModel.jsx')
const { formDrafts, formSaves } = await import('../../lib/form-drafts.js')
const { default: Modals } = await import('../../components/Modals.jsx')
const { bindUI } = await import('../../components/ui.jsx')
const { useStore } = await import('../../store/useStore.js')
const { useUI } = await import('../../store/useUI.js')

bindUI(useUI)
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let host, root, at, go
function Probe() {
  const loc = useLocation()
  go = useNavigate()
  at = loc.pathname + loc.search
  return null
}
const settle = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 0)) })
async function mount(url = '/form-models/new?start=anamnesis') {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root.render(<MemoryRouter initialEntries={[url]}>
    <Probe />
    <Routes>
      <Route path="/form-models/:mid" element={<FormModel />} />
      <Route path="/models" element={<p>the models</p>} />
    </Routes>
    <Modals />
  </MemoryRouter>))
  await settle()
}
const unmount = () => { act(() => root.unmount()); host.remove(); root = null }
const fields = label => [...host.querySelectorAll(`[aria-label="${label}"]`)]
const texts = () => fields('Question text')
const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const button = label => [...document.querySelectorAll('button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label)
const press = async label => { await act(async () => button(label).click()); await settle() }
const alert = () => host.querySelector('[role="alert"]')?.textContent
const unloadBlocked = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented }
const conflict = model => Object.assign(new Error('the model changed elsewhere'), { status: 409, data: { code: 'conflict', model } })
const stored = (body, rev = 1, id = 'f1') => ({ model: { ...body, id, _rev: rev, updated: 1 } })
const pain = { id: 'a', type: 'yesno', label: 'Any pain?', required: true }
const saved = (rev = 3, name = 'Intake', questions = [pain]) => ({ model: { id: 'f1', name, questions, _rev: rev, updated: 1 } })

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset()
  useStore.setState({ user: { id: 't1' } })
  // The screen of the new id reads what was just created, as the server would answer it.
  let made
  mocks.createFormModel.mockImplementation(async body => (made = stored(body)))
  mocks.getFormModel.mockImplementation(async () => made)
})
afterEach(() => { if (root) unmount(); formDrafts.clear(); formSaves.clear(); useUI.getState().closeAll() })

describe('a new questionnaire', () => {
  it('from the anamnesis shows its 17 questions, and Save sends them and moves to the id', async () => {
    await mount()
    expect(texts()).toHaveLength(17)
    expect(mocks.createFormModel).not.toHaveBeenCalled()
    await press('Save')
    const [body] = mocks.createFormModel.mock.calls[0]
    expect(body.name).toBe('Anamnesis')
    expect(body.questions).toHaveLength(17)
    expect(body.questions[10]).toEqual({ id: 'q11', type: 'single', label: 'Pregnancy or childbirth in the last 12 months?', required: false,
      options: ['No', 'Pregnant now', 'Gave birth', 'Does not apply'] })
    expect(body.questions[0]).not.toHaveProperty('options')
    expect(at).toBe('/form-models/f1')
    expect(mocks.getFormModel).toHaveBeenCalledWith('f1')
    expect(texts()).toHaveLength(17)
    expect(unloadBlocked()).toBe(false)
  })

  it('a blank one starts empty, and says what is missing without calling the API', async () => {
    await mount('/form-models/new?start=blank')
    expect(texts()).toHaveLength(0)
    await press('Save')
    expect(alert()).toBe('Enter a name')
    type(fields('Questionnaire name')[0], 'Sleep')
    await press('Save')
    expect(alert()).toBe('Add at least one question.')
    await press('Add question')
    await press('Save')
    expect(alert()).toBe('Question 1: Write the question text.')
    expect(mocks.createFormModel).not.toHaveBeenCalled()
  })

  it('an empty question text is an error and nothing is sent', async () => {
    await mount()
    type(texts()[2], '   ')
    await press('Save')
    expect(alert()).toBe('Question 3: Write the question text.')
    expect(mocks.createFormModel).not.toHaveBeenCalled()
  })

  it('takes options one per line, dropping the blank ones only when saving, and stops at the limits', async () => {
    await mount()
    expect(fields('Questionnaire name')[0].maxLength).toBe(80)
    expect(texts()[0].maxLength).toBe(200)
    const options = fields('Options, one per line')[0]
    type(options, ' No \n\nYes\n')
    expect(options.value).toBe(' No \n\nYes\n')
    await press('Save')
    expect(mocks.createFormModel.mock.calls[0][0].questions[10].options).toEqual(['No', 'Yes'])
    type(fields('Options, one per line')[0], 'x'.repeat(90) + '\nb')
    expect(fields('Options, one per line')[0].value).toBe('x'.repeat(80) + '\nb')
    type(fields('Options, one per line')[0], 'only')
    await press('Save')
    expect(alert()).toBe('Question 11: A choice question needs 2 to 12 different options.')
    expect(mocks.saveFormModel).not.toHaveBeenCalled()
  })

  it('moves and removes questions, asking before one with text goes', async () => {
    await mount('/form-models/new?start=blank')
    await press('Add question'); await press('Add question'); await press('Add question')
    type(texts()[0], 'one'); type(texts()[1], 'two')
    await press('Move Question 1 down')
    expect(texts().map(e => e.value)).toEqual(['two', 'one', ''])
    await press('Move Question 2 up')
    expect(texts().map(e => e.value)).toEqual(['one', 'two', ''])
    await press('Delete Question 3')
    expect(mocks.confirmSheet).not.toHaveBeenCalled()
    await press('Delete Question 1')
    expect(texts()).toHaveLength(2)
    await act(async () => mocks.confirmSheet.mock.calls[0][0].onConfirm()); await settle()
    expect(texts().map(e => e.value)).toEqual(['two'])
    await press('Add question')
    type(texts()[1], 'three')
    type(fields('Questionnaire name')[0], 'N')
    await press('Save')
    expect(new Set(mocks.createFormModel.mock.calls[0][0].questions.map(q => q.id)).size).toBe(2)
  })

  it('changes the answer type and the required mark', async () => {
    await mount('/form-models/new?start=blank')
    type(fields('Questionnaire name')[0], 'N')
    await press('Add question')
    type(texts()[0], 'Which?')
    expect(fields('Options, one per line')).toHaveLength(0)
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent.startsWith('Answer type')).click()); await settle()
    await act(async () => [...document.querySelectorAll('#modal-root button')].find(b => b.textContent === 'Multiple choice').click()); await settle()
    type(fields('Options, one per line')[0], 'a\nb')
    await act(async () => fields('Required: Question 1')[0].click())
    await press('Save')
    expect(mocks.createFormModel.mock.calls[0][0].questions[0]).toEqual({ id: expect.any(String), type: 'multi', label: 'Which?', required: true, options: ['a', 'b'] })
  })

  it('keeps what was typed across leaving and coming back, and warns a closing page', async () => {
    await mount()
    expect(unloadBlocked()).toBe(false)
    type(fields('Questionnaire name')[0], 'Mine')
    type(texts()[0], 'Why?')
    unmount()
    expect(unloadBlocked()).toBe(true)
    await mount()
    expect(fields('Questionnaire name')[0].value).toBe('Mine')
    expect(texts()[0].value).toBe('Why?')
    unmount()
    // an abandoned one does not open in place of the other start
    await mount('/form-models/new?start=blank')
    expect(texts()).toHaveLength(0)
    unmount()
    useStore.setState({ user: { id: 't2' } })
    expect(unloadBlocked()).toBe(false)
    await mount()
    expect(fields('Questionnaire name')[0].value).toBe('Anamnesis')
  })

  it('after the first Save the same start is a clean one again, and a double tap makes one model', async () => {
    await mount()
    type(fields('Questionnaire name')[0], 'Mine')
    await act(async () => { button('Save').click(); button('Save').click() })
    await settle()
    expect(mocks.createFormModel).toHaveBeenCalledTimes(1)
    unmount()
    await mount()
    expect(fields('Questionnaire name')[0].value).toBe('Anamnesis')
  })

  it('what is typed while it saves is kept, under the new id and revision', async () => {
    let release
    mocks.createFormModel.mockImplementation(body => new Promise(r => { release = () => r(stored(body)) }))
    mocks.saveFormModel.mockImplementation(async (id, body) => stored(body, body._rev + 1))
    await mount()
    await press('Save')
    type(fields('Questionnaire name')[0], 'Later')
    await act(async () => release()); await settle()
    expect(at).toBe('/form-models/f1')
    expect(fields('Questionnaire name')[0].value).toBe('Later')
    expect(unloadBlocked()).toBe(true)
    await press('Save')
    expect(mocks.saveFormModel).toHaveBeenCalledWith('f1', expect.objectContaining({ name: 'Later', _rev: 1 }))
    expect(unloadBlocked()).toBe(false)
  })

  it('does not pull back someone who left while it saved', async () => {
    let release
    mocks.createFormModel.mockImplementation(body => new Promise(r => { release = () => r(stored(body)) }))
    await mount()
    await press('Save')
    await act(async () => go('/models'))
    await act(async () => release()); await settle()
    expect(at).toBe('/models')
  })

  it('a save that fails after leaving is still said, and what was typed is kept', async () => {
    let fail
    mocks.createFormModel.mockImplementation(() => new Promise((_, rej) => { fail = () => rej(Object.assign(new Error('offline'), { status: 0 })) }))
    useUI.setState({ toastMsg: '' })
    await mount()
    type(fields('Questionnaire name')[0], 'Mine')
    await press('Save')
    await act(async () => go('/models'))
    await act(async () => fail()); await settle()
    expect(useUI.getState().toastMsg).toBe('Could not save. Try again.')
    expect([...formDrafts.values()][0].name).toBe('Mine')
  })

  it('a type picked on a sheet that outlived its editor writes no draft', async () => {
    await mount()
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent.startsWith('Answer type')).click()); await settle()
    await act(async () => go('/models'))
    const option = [...document.querySelectorAll('#modal-root button')].find(b => b.textContent === 'Number')
    if (option) { await act(async () => option.click()); await settle() }
    expect(formDrafts.size).toBe(0)
  })

  it('coming back to the same start while it saves waits for it, then opens what was made', async () => {
    let release
    mocks.createFormModel.mockImplementation(body => new Promise(r => { release = () => r(stored(body)) }))
    mocks.getFormModel.mockResolvedValue(saved(1, 'Anamnesis'))
    await mount()
    await press('Save')
    await act(async () => go('/models'))
    await act(async () => go('/form-models/new?start=anamnesis')); await settle()
    expect(button('Save').disabled).toBe(true)
    await press('Save')
    expect(mocks.createFormModel).toHaveBeenCalledTimes(1)
    await act(async () => release()); await settle()
    expect(at).toBe('/form-models/f1')
    expect(button('Save').disabled).toBe(false)
  })

  it('what is typed while it saves stays with the account that saved', async () => {
    let release
    mocks.getFormModel.mockResolvedValue(saved(1))   // the screen of the new id reads it
    mocks.createFormModel.mockImplementation(body => new Promise(r => { release = () => r(stored(body)) }))
    await mount()
    await press('Save')
    type(fields('Questionnaire name')[0], 'Later')
    useStore.setState({ user: { id: 't2' } })
    await act(async () => release()); await settle()
    expect([...formDrafts.keys()]).toEqual(['t1:f1'])
  })

  it('a refused save says why in the app\'s words and keeps the text', async () => {
    mocks.createFormModel.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 400, data: { error: 'too many models', code: 'too-many-models' } }))
      .mockRejectedValue(Object.assign(new Error('Failed to fetch'), { status: 0 }))
    await mount()
    type(fields('Questionnaire name')[0], 'Mine')
    await press('Save')
    expect(alert()).toBe('You can keep up to 30 questionnaires. Delete one to make room.')
    await press('Save')
    expect(alert()).toBe('Could not save. Try again.')
    expect(fields('Questionnaire name')[0].value).toBe('Mine')
    expect(unloadBlocked()).toBe(true)
  })
})

describe('a saved questionnaire', () => {
  beforeEach(() => mocks.getFormModel.mockResolvedValue(saved()))

  it('is read by id and saved with its revision, then with the next', async () => {
    mocks.saveFormModel.mockImplementation(async (id, body) => stored(body, body._rev + 1))
    await mount('/form-models/f1')
    expect(mocks.getFormModel).toHaveBeenCalledWith('f1')
    type(fields('Questionnaire name')[0], 'One')
    await press('Save')
    type(fields('Questionnaire name')[0], 'Two')
    await press('Save')
    expect(mocks.saveFormModel.mock.calls.map(([id, b]) => [id, b.name, b._rev])).toEqual([['f1', 'One', 3], ['f1', 'Two', 4]])
  })

  it('one that does not load says so, and Try again reads it again', async () => {
    mocks.getFormModel.mockRejectedValueOnce(Object.assign(new Error('offline'), { status: 0 }))
    await mount('/form-models/f1')
    expect(alert()).toContain('Could not load the model.')
    await press('Try again')
    expect(texts()[0].value).toBe('Any pain?')
  })

  it('the back arrow asks only when something changed, and discards only once confirmed', async () => {
    await mount('/form-models/f1')
    expect(button('Back').getAttribute('data-back')).toBe('/models')
    await press('Back')
    expect(mocks.confirmSheet).not.toHaveBeenCalled()
    expect(at).toBe('/models?tab=forms')
    unmount()
    await mount('/form-models/f1')
    type(texts()[0], 'Changed')
    expect(button('Back').getAttribute('data-back')).toBe('')
    await press('Back')
    expect(mocks.confirmSheet.mock.calls[0][0]).toMatchObject({ title: 'Discard changes?', confirmText: 'Discard', danger: true })
    expect(at).toBe('/form-models/f1')
    await act(async () => mocks.confirmSheet.mock.calls[0][0].onConfirm()); await settle()
    expect(at).toBe('/models?tab=forms')
    expect(unloadBlocked()).toBe(false)
  })

  it.each([['nothing more typed', null], ['typed on after coming back', 'Later']])(
    'left and reopened while it saves, then %s, the next save goes with the new revision', async (_, later) => {
      let release
      mocks.saveFormModel.mockImplementationOnce((id, body) => new Promise(r => { release = () => r(stored(body, 4)) }))
        .mockImplementation(async (id, body) => stored(body, body._rev + 1))
      await mount('/form-models/f1')
      type(fields('Questionnaire name')[0], 'One')
      await press('Save')
      await act(async () => go('/models'))
      await act(async () => go('/form-models/f1')); await settle()
      expect(button('Save').disabled).toBe(true)
      if (later) type(fields('Questionnaire name')[0], later)
      await act(async () => release()); await settle()
      expect(fields('Questionnaire name')[0].value).toBe(later || 'One')
      expect(unloadBlocked()).toBe(!!later)
      await press('Save')
      expect(mocks.saveFormModel.mock.calls[1][1]).toMatchObject({ name: later || 'One', _rev: 4 })
      expect(alert()).toBeUndefined()
    })

  it('saved untouched, left and reopened while it saves, it waits and shows what was saved', async () => {
    let release
    mocks.saveFormModel.mockImplementation((id, body) => new Promise(r => { release = () => r(stored(body, 4)) }))
    await mount('/form-models/f1')
    await press('Save')
    await act(async () => go('/models'))
    await act(async () => go('/form-models/f1')); await settle()
    expect(host.textContent).toContain('Loading')
    await act(async () => release()); await settle()
    expect(texts()[0].value).toBe('Any pain?')
    expect(mocks.getFormModel).toHaveBeenCalledTimes(1)
  })

  it('reopened while a save that then fails is out, it is read and can be saved again', async () => {
    let fail
    mocks.saveFormModel.mockImplementation(() => new Promise((_, rej) => { fail = () => rej(Object.assign(new Error('offline'), { status: 0 })) }))
    await mount('/form-models/f1')
    await press('Save')
    await act(async () => go('/models'))
    await act(async () => go('/form-models/f1')); await settle()
    await act(async () => fail()); await settle()
    expect(texts()[0].value).toBe('Any pain?')
    expect(button('Save').disabled).toBe(false)
  })

  it('reopened while a save that meets a 409 is out, with nothing typed, it shows the saved model', async () => {
    let fail
    mocks.saveFormModel.mockImplementation(() => new Promise((_, rej) => { fail = () => rej(conflict(saved(4, 'Theirs').model)) }))
    await mount('/form-models/f1')
    await press('Save')
    await act(async () => go('/models'))
    await act(async () => go('/form-models/f1')); await settle()
    await act(async () => fail()); await settle()
    expect(host.textContent).not.toContain('Loading')
    expect(fields('Questionnaire name')[0].value).toBe('Theirs')
    expect(button('Save').disabled).toBe(false)
  })

  it('a 409 says the model changed and keeps the text until the saved one is loaded', async () => {
    mocks.saveFormModel.mockRejectedValue(conflict(saved(4, 'Theirs').model))
    await mount('/form-models/f1')
    type(fields('Questionnaire name')[0], 'Ours')
    await press('Save')
    expect(alert()).toContain('The model changed somewhere else')
    expect(fields('Questionnaire name')[0].value).toBe('Ours')
    await press('Reload')
    expect(mocks.confirmSheet.mock.calls[0][0]).toMatchObject({ title: 'Discard changes?', confirmText: 'Discard', danger: true })
    expect(fields('Questionnaire name')[0].value).toBe('Ours')
    await act(async () => mocks.confirmSheet.mock.calls[0][0].onConfirm()); await settle()
    expect(fields('Questionnaire name')[0].value).toBe('Theirs')
    expect(alert()).toBeUndefined()
    expect(unloadBlocked()).toBe(false)
  })
})
