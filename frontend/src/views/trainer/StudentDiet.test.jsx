// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/* The Meal plan card of a student, and the screen it opens, with the real sheets and draft session. */
const api = vi.hoisted(() => ({
  getDiet: vi.fn(), saveDietDraft: vi.fn(), publishDiet: vi.fn(), restoreDiet: vi.fn(), getDietVersion: vi.fn(),
  listDietModels: vi.fn(), getDietModel: vi.fn(), createDietModel: vi.fn(), saveDietModel: vi.fn(),
  listStudents: vi.fn(), getFoods: vi.fn(), changeFoods: vi.fn(),
}))
const money = vi.hoisted(() => ({ getBilling: vi.fn() }))
const paper = vi.hoisted(() => ({ print: vi.fn() }))
vi.mock('../../lib/trainer-api.js', () => api)
vi.mock('../../lib/billing-api.js', async load => ({ ...(await load()), ...money }))
vi.mock('../../lib/print-doc.js', async load => ({ ...(await load()), printDocument: (...a) => paper.print(...a) }))

const { default: StudentDiet } = await import('./StudentDiet.jsx')
const { default: DietCard } = await import('../../components/DietCard.jsx')
const { default: Modals } = await import('../../components/Modals.jsx')
const { studentDietDrafts } = await import('../../lib/diet-draft.js')
const { useUI } = await import('../../store/useUI.js')
const { useStore } = await import('../../store/useStore.js')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const T = Date.UTC(2026, 9, 5, 12)
const bia = { id: 'b', name: 'Bia', status: 'active' }
const bread = { food: 'taco:1', name: 'Bread', unit: 'g', per100: { kcal: 100, p: 10, c: 20, f: 5, fib: 1 }, amount: 100 }
const planOf = (items = [bread], extra = {}) => ({ until: null, note: '', menus: [{ id: 'm1', name: 'Training', meals: [{ id: 'a', name: 'Breakfast', time: null, note: '', items }] }], ...extra })
const dietOf = ({ rev = 4, plan = planOf(), updated = T + 1000, current = 2 } = {}) => ({
  _rev: rev, draft: { plan, updated }, current,
  versions: current ? [{ v: 1, at: T - 1000, note: 'first' }, { v: 2, at: T, note: '' }] : [],
})
const billing = (paused = false) => ({ settings: {}, today: '2026-10-06', students: [{ id: 'b', block: { on: true, paused } }] })

let host, root, toast
const settle = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 0)) })
async function render(el, at = '/students/b/diet') {
  act(() => root.render(<MemoryRouter initialEntries={[at]}><Routes>
    <Route path="/students/:sid/diet" element={el} />
    <Route path="/students" element={<p>the list</p>} />
    <Route path="/students/:sid" element={<p>the summary</p>} />
  </Routes><Modals /></MemoryRouter>))
  await settle()
}
const screen = () => render(<StudentDiet />)
const sheet = () => [...host.querySelectorAll('.sheet, .center')].pop()
const find = (label, within = host) => [...within.querySelectorAll('button, [role="button"], input, textarea')]
  .find(el => el.getAttribute('aria-label') === label || el.textContent.trim() === label)
const click = async (label, within) => {
  const el = find(label, within)
  if (!el) throw new Error('no control "' + label + '" in: ' + (within || host).textContent)
  act(() => { el.click() }); await settle()
}
const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const until = () => host.querySelector('input[type="date"]')

beforeEach(() => {
  for (const f of [...Object.values(api), money.getBilling, paper.print]) f.mockReset()
  api.getDiet.mockResolvedValue({ diet: dietOf() })
  api.saveDietDraft.mockImplementation(async (id, plan, rev) => ({ diet: dietOf({ rev: rev + 1, plan }) }))
  api.listStudents.mockResolvedValue([bia])
  api.getFoods.mockResolvedValue({ _rev: 1, foods: [], measures: {} })
  money.getBilling.mockResolvedValue(billing())
  toast = vi.fn()
  useUI.setState({ sheets: [], toast })
  useStore.setState({ user: { id: 't1' } })
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(async () => {
  act(() => { useUI.setState({ sheets: [] }) }); await settle()
  act(() => root.unmount()); host.remove()
  studentDietDrafts.drop('b')
})

describe('the Meal plan card', () => {
  const card = (student = bia, paused) => render(<DietCard student={student} paused={paused} />)

  it('shows the published version, that the draft has changes, and opens the editor', async () => {
    await card()
    expect(host.textContent).toContain('Meal plan')
    expect(host.textContent).toMatch(/Version 2, published .*2026/)
    expect(host.textContent).toContain('Draft has changes')
    expect(host.textContent).not.toContain('are paused')
    expect([...host.querySelectorAll('button')].map(b => b.textContent)).toEqual(['Edit meal plan', 'Food diary'])
    await click('Edit meal plan')   // the same route, so the card is drawn again
    expect(api.publishDiet).not.toHaveBeenCalled()
  })

  it('says when nothing is published, and when billing holds new versions', async () => {
    api.getDiet.mockResolvedValue({ diet: dietOf({ current: null, updated: 0, plan: null }) })
    await card(bia, true)
    expect(host.textContent).toContain('Nothing published yet')
    expect(host.textContent).not.toContain('Draft has changes')
    expect(host.textContent).toContain('New training and meal plans are paused for this student.')
  })

  it.each(['invited', 'unlinked'])('is absent for a student who is %s, and reads nothing', async status => {
    await card({ ...bia, status })
    expect(host.textContent).toBe('')
    expect(api.getDiet).not.toHaveBeenCalled()
  })

  it('a plan that does not load says so, and Try again reads it again', async () => {
    api.getDiet.mockRejectedValueOnce(new Error('offline'))
    await card()
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not load the meal plan.')
    expect(find('Food diary')).toBeTruthy()   // it does not need the plan
    await click('Try again')
    expect(host.textContent).toContain('Edit meal plan')
  })
})

describe('the screen', () => {
  it('has the student, the plan and the actions, and goes back to the summary', async () => {
    await screen()
    expect(host.querySelector('h2').textContent).toBe('Bia')
    expect(find('Meal name').value).toBe('Breakfast')
    for (const name of ['Publish', 'Versions', 'Preview', 'Create PDF', 'Start from a model', 'Save as model']) expect(find(name), name).toBeTruthy()
    expect(host.querySelector('[data-back]').getAttribute('data-back')).toBe('/students/b')
    await click('Back')
    expect(host.textContent).toContain('the summary')
  })

  it('a student who is not active goes back to their page, one not on the list to the students', async () => {
    api.listStudents.mockResolvedValue([{ ...bia, status: 'invited' }])
    await screen()
    expect(host.textContent).toContain('the summary')
    act(() => root.unmount()); root = createRoot(host)
    api.listStudents.mockResolvedValue([])
    await screen()
    expect(host.textContent).toContain('the list')
  })

  it('the validity date is saved with the draft, cleared to null, and never a year of five digits', async () => {
    await screen()
    expect(until().closest('label').textContent).toContain('Valid until')
    type(until(), '2027-01-31')
    expect(until().value).toBe('2027-01-31')
    type(until(), '20271-01-31')
    type(until(), '')
    type(until(), '2027-02-28')
    await act(async () => { await studentDietDrafts.whenSaved('b') })
    expect(api.saveDietDraft.mock.calls.map(c => c[1].until)).toEqual(['2027-02-28'])
    await screen()
    type(until(), '')
    await act(async () => { await studentDietDrafts.whenSaved('b') })
    expect(api.saveDietDraft.mock.calls.at(-1)[1].until).toBeNull()
  })

  it('publishing sends the pending edit first, then publishes with the revision it returned', async () => {
    api.publishDiet.mockImplementation(async (id, note, rev) => ({ diet: dietOf({ rev: rev + 1 }), v: 3 }))
    await screen()
    type(find('Plan note'), 'water')
    await click('Publish')
    type(find('Note (optional)', sheet()), ' week two ')
    expect(sheet().textContent).toContain('Your student gets this meal plan the next time they open the app.')
    await click('Publish', sheet())
    expect(api.saveDietDraft).toHaveBeenCalledWith('b', expect.objectContaining({ note: 'water' }), 4)
    expect(api.publishDiet).toHaveBeenCalledWith('b', 'week two', 5)
    expect(toast).toHaveBeenCalledWith('Version 3 published')
    expect(api.getDiet).toHaveBeenCalledTimes(3)   // the session, the versions, the versions again
  })

  it('a draft with no item says so without calling the server, and so does the server refusing', async () => {
    api.getDiet.mockResolvedValue({ diet: dietOf({ plan: planOf([]) }) })
    await screen()
    await click('Publish')
    await click('Publish', sheet())
    expect(sheet().querySelector('[role="alert"]').textContent).toBe('Add at least one item or goal first')
    expect(api.publishDiet).not.toHaveBeenCalled()
  })

  const goalOnly = () => ({ until: null, note: '', menus: [{ id: 'm1', name: 'Training', goal: { kcal: 1850 }, meals: [{ id: 'a', name: 'Breakfast', time: null, note: '', items: [] }] }] })

  it('a plan with only a goal is published', async () => {
    api.getDiet.mockResolvedValue({ diet: dietOf({ plan: goalOnly() }) })
    api.publishDiet.mockImplementation(async (id, note, rev) => ({ diet: dietOf({ rev: rev + 1 }), v: 3 }))
    await screen()
    await click('Publish')
    await click('Publish', sheet())
    expect(api.publishDiet).toHaveBeenCalled()
  })

  it('the preview of a menu with only a goal shows it, and no sum', async () => {
    api.getDiet.mockResolvedValue({ diet: dietOf({ plan: goalOnly() }) })
    await screen()
    await click('Preview')
    expect(sheet().textContent).toContain('Goal: 1,850 kcal')
    expect(sheet().textContent).not.toContain('Protein 0 g')
    expect(sheet().textContent).not.toContain('Breakfast0 kcal')
  })

  it('a paused student is told at publishing', async () => {
    money.getBilling.mockResolvedValue(billing(true))
    await screen()
    await click('Publish')
    expect(sheet().querySelector('[role="note"]').textContent).toBe('New training and meal plans are paused for this student.')
  })

  it('a 409 on publish says the meal plan changed, and the screen offers Reload', async () => {
    api.publishDiet.mockRejectedValue(Object.assign(new Error('x'), { status: 409 }))
    await screen()
    await click('Publish')
    await click('Publish', sheet())
    expect(sheet().querySelector('[role="alert"]').textContent).toBe('The meal plan changed somewhere else')
    act(() => useUI.getState().closeAll()); await settle()
    expect(host.textContent).toContain('The meal plan changed somewhere else')
    api.getDiet.mockResolvedValue({ diet: dietOf({ rev: 9, plan: planOf([bread], { note: 'theirs' }) }) })
    await click('Reload')
    expect(find('Plan note').value).toBe('theirs')
  })

  it('Reload after a save met a 409 reads the versions again, so the PDF is the latest published', async () => {
    api.saveDietDraft.mockRejectedValue(Object.assign(new Error('x'), { status: 409 }))
    api.getDietVersion.mockResolvedValue({ version: { v: 3, at: T, note: '', plan: planOf() } })
    await screen()
    type(find('Plan note'), 'mine')
    await act(async () => { await studentDietDrafts.whenSaved('b').catch(() => {}) })
    api.getDiet.mockResolvedValue({ diet: dietOf({ rev: 9, current: 3 }) })   // published elsewhere
    await click('Reload')
    await click('Create PDF')
    expect(api.getDietVersion).toHaveBeenCalledWith('b', 3)
  })

  it('restoring asks first, replaces the draft on screen and saves on with the new revision', async () => {
    api.restoreDiet.mockResolvedValue({ diet: dietOf({ rev: 7, plan: planOf([bread], { note: 'old' }) }) })
    await screen()
    await click('Versions')
    await click('Restore version 1 to draft', sheet())
    expect(api.restoreDiet).not.toHaveBeenCalled()
    await click('Restore to draft', sheet())
    expect(api.restoreDiet).toHaveBeenCalledWith('b', 1, 4)
    expect(find('Plan note').value).toBe('old')
    expect(toast).toHaveBeenCalledWith('Version 1 is in the draft')
    type(find('Plan note'), 'older')
    await act(async () => { await studentDietDrafts.whenSaved('b') })
    expect(api.saveDietDraft.mock.calls.at(-1)[2]).toBe(7)
  })

  it('the preview shows the draft as the student sees it', async () => {
    await screen()
    type(find('Plan note'), 'only in the draft')
    await click('Preview')
    expect(sheet().textContent).toContain('only in the draft')
    expect(sheet().textContent).toContain('Bread')
    expect(sheet().querySelector('input, textarea')).toBeNull()
  })

  it('the PDF right after publishing is the new version, even if reading the versions again fails', async () => {
    api.publishDiet.mockImplementation(async (id, note, rev) => ({ diet: dietOf({ rev: rev + 1, current: 3 }), v: 3 }))
    api.getDietVersion.mockResolvedValue({ version: { v: 3, at: T, note: '', plan: planOf() } })
    await screen()
    api.getDiet.mockRejectedValue(new Error('offline'))
    await click('Publish')
    await click('Publish', sheet())
    await click('Create PDF')
    expect(api.getDietVersion).toHaveBeenCalledWith('b', 3)
  })

  it('a slow read from before the publish does not bring the old version back', async () => {
    let late
    api.publishDiet.mockImplementation(async (id, note, rev) => ({ diet: dietOf({ rev: rev + 1, current: 3 }), v: 3 }))
    api.getDietVersion.mockResolvedValue({ version: { v: 3, at: T, note: '', plan: planOf() } })
    await screen()
    api.getDiet.mockImplementation(() => new Promise(resolve => { late = resolve }))
    await click('Publish')
    await click('Publish', sheet())
    await act(async () => late({ diet: dietOf({ rev: 4, current: 2 }) })); await settle()
    await click('Create PDF')
    expect(api.getDietVersion).toHaveBeenCalledWith('b', 3)
  })

  it('the PDF is the published version, with the student\'s name', async () => {
    api.getDietVersion.mockResolvedValue({ version: { v: 2, at: T, note: '', plan: planOf([bread], { note: 'as published' }) } })
    await screen()
    type(find('Plan note'), 'only in the draft')
    await click('Create PDF')
    expect(api.getDietVersion).toHaveBeenCalledWith('b', 2)
    const [html, name] = paper.print.mock.calls[0]
    expect(html).toContain('as published')
    expect(html).not.toContain('only in the draft')
    expect(html).toContain('Bia')
    expect(name).toBe('Meal plan')
  })

  it('with nothing published there is no PDF', async () => {
    api.getDiet.mockResolvedValue({ diet: dietOf({ current: null }) })
    await screen()
    expect(find('Create PDF')).toBeUndefined()
  })

  it('versions that do not load say so, and the editor still works', async () => {
    api.getDiet.mockResolvedValueOnce({ diet: dietOf() }).mockRejectedValueOnce(new Error('offline'))
    await screen()
    expect(find('Meal name')).toBeTruthy()
    expect(find('Publish')).toBeUndefined()
    await click('Try again')
    expect(find('Publish')).toBeTruthy()
  })

  describe('start from a model', () => {
    const model = planOf([{ ...bread, name: 'Rice' }], { note: 'model note' })
    beforeEach(() => {
      api.listDietModels.mockResolvedValue([{ id: 'x', name: 'Cutting', updated: T, menus: 1, meals: 2 }])
      api.getDietModel.mockResolvedValue({ model: { id: 'x', name: 'Cutting', _rev: 1, plan: model } })
    })
    const pick = async () => {
      await click('Start from a model')
      expect(sheet().textContent).toContain('1 menu · 2 meals')
      await act(async () => sheet().querySelector('li [role="button"]').click()); await settle()
    }

    it('asks when the draft has items, and keeps the student\'s validity date', async () => {
      api.getDiet.mockResolvedValue({ diet: dietOf({ plan: planOf([bread], { until: '2027-03-01' }) }) })
      await screen()
      await pick()
      expect(sheet().textContent).toContain('Replace the draft with Cutting?')
      expect(find('Plan note').value).toBe('')
      await click('Replace', sheet())
      expect(find('Plan note').value).toBe('model note')
      expect(until().value).toBe('2027-03-01')
      await act(async () => { await studentDietDrafts.whenSaved('b') })
      expect(api.saveDietDraft.mock.calls.at(-1)[1]).toMatchObject({ until: '2027-03-01', note: 'model note' })
    })

    it.each([
      ['a plan note', { ...planOf([]), note: 'water', menus: [{ id: 'm1', name: 'Training', meals: [] }] }],
      ['two menus', { ...planOf([]), menus: [{ id: 'm1', name: 'Training', meals: [] }, { id: 'm2', name: 'Rest', meals: [] }] }],
      ['a meal with no item', planOf([])],
    ])('asks when the draft has %s', async (what, plan) => {
      api.getDiet.mockResolvedValue({ diet: dietOf({ plan }) })
      await screen()
      await pick()
      expect(sheet().textContent).toContain('Replace the draft with Cutting?')
    })

    it('does not ask over an untouched draft', async () => {
      api.getDiet.mockResolvedValue({ diet: dietOf({ plan: { until: null, note: '', menus: [{ id: 'm1', name: 'Menu 1', meals: [] }] } }) })
      await screen()
      await pick()
      expect(find('Plan note').value).toBe('model note')
      expect(until().value).toBe('')
    })
  })

  it('saves the draft as a model', async () => {
    api.createDietModel.mockResolvedValue({ model: { id: 'n' } })
    await screen()
    await click('Save as model')
    expect(sheet().textContent).toContain('The plan note and meal notes are copied into the model too.')
    type(sheet().querySelector('input[name="name"]'), 'Bulking')
    await act(async () => sheet().querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); await settle()
    expect(api.createDietModel).toHaveBeenCalledWith({ name: 'Bulking', plan: planOf() })
    expect(toast).toHaveBeenCalledWith('Saved as a model')
  })
})
