// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/* A student's food diary as the trainer reads it, shaped as the server projects it: no note. */
const api = vi.hoisted(() => ({ listStudents: vi.fn(), getStudentDiary: vi.fn(), getDiet: vi.fn() }))
vi.mock('../../lib/trainer-api.js', () => api)

const { default: StudentDiary } = await import('./StudentDiary.jsx')
const { default: DietCard } = await import('../../components/DietCard.jsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const bia = { id: 's1', name: 'Bia', status: 'active' }
const ana = { id: 's2', name: 'Ana', status: 'active' }
const food = (name, amount) => ({ food: 'taco:' + name, name, unit: 'g', per100: { kcal: 100, p: 10, c: 20, f: 5, fib: 1 }, amount })
const meal = (name, items) => ({ id: name, name, time: null, items })
const MENU = { id: 'm1', name: 'Training', meals: [meal('Breakfast', [food('Bread', 100)]), meal('Lunch', [food('Rice', 200)]), meal('Dinner', [food('Beans', 100)])] }
const entry = (name, items, extra = {}) => ({ at: 1, name, time: null, skipped: false, asPlanned: false, items, ...extra })
const plan = { at: 1, ref: '2:1:m1' }
const october = () => ({
  shared: true, from: '2026-09-10', plans: { '2:1:m1': MENU },
  days: {
    '2026-10-01': { plan, meals: {
      breakfast: entry('Breakfast', [food('Bread', 100)], { asPlanned: true }),
      lunch: entry('Lunch', [], { skipped: true }),
      snack: entry('Snack', [{ text: 'an apple', name: ['junk'], unit: 7, amount: 'x' }]),
    } },
    '2026-10-02': { plan, meals: {
      breakfast: entry('Breakfast', [food('Oats', 50)]),
      lunch: entry('Lunch', [food('Rice', 200)], { asPlanned: true }),
      dinner: entry('Dinner', [food('Beans', 100)], { asPlanned: true }),
    } },
    '2026-10-03': { plan, meals: {} },   // every meal removed: not a recorded day
  },
})
const empty = (from = '2026-09-10') => ({ shared: true, from, days: {}, plans: {} })

let host, root, go
function Nav() { go = useNavigate(); return null }
const settle = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 0)) })
async function render(el = <StudentDiary />, at = '/students/s1/diary') {
  act(() => root.render(<MemoryRouter initialEntries={[at]}><Nav /><Routes>
    <Route path="/students/:sid/diary" element={el} />
    <Route path="/students" element={<p>the list</p>} />
    <Route path="/students/:sid" element={<p>the summary</p>} />
  </Routes></MemoryRouter>))
  await settle()
}
const find = label => [...host.querySelectorAll('button, [role="button"]')]
  .find(el => el.getAttribute('aria-label') === label || el.textContent.trim() === label)
const click = async label => {
  const el = find(label)
  if (!el) throw new Error('no control "' + label + '" in: ' + host.textContent)
  act(() => { el.click() }); await settle()
}
const day = date => host.querySelector(`[data-day="${date}"]`)
const open = async date => { act(() => { day(date).querySelector('[role="button"]').click() }); await settle() }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-08T12:00:00'))
  for (const f of Object.values(api)) f.mockReset()
  api.listStudents.mockResolvedValue([bia, ana])
  api.getStudentDiary.mockResolvedValue(october())
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers() })

describe('the food diary of a student', () => {
  it('sums the month and lists the recorded days, newest first, with kcal over the target', async () => {
    await render()
    expect(api.getStudentDiary).toHaveBeenCalledWith('s1', '2026-10')
    expect(host.querySelector('h2').textContent).toBe('Bia')
    for (const line of ['Recorded 2 of 8 days', 'Plan meals done: 4 of 6 (67%)', 'As planned: 3', 'With changes: 1', 'Skipped: 1', 'Not recorded: 1', 'Extra meals: 1']) {
      expect(host.textContent).toContain(line)
    }
    expect([...host.querySelectorAll('[data-day]')].map(el => el.getAttribute('data-day'))).toEqual(['2026-10-02', '2026-10-01'])
    expect(day('2026-10-02').textContent).toContain('350 of 400 kcal')
    expect(host.querySelector('[data-back]').getAttribute('data-back')).toBe('/students/s1')
    expect(find('Next month').disabled).toBe(true)
  })

  it('an open day has each meal of the menu, eaten, skipped or not recorded, and the extra ones', async () => {
    await render()
    expect(day('2026-10-01').textContent).not.toContain('an apple')
    await open('2026-10-01')
    const meals = [...day('2026-10-01').querySelectorAll('[data-slot]')].map(el => el.textContent)
    expect(meals).toHaveLength(4)
    expect(meals[0]).toContain('Bread')
    expect(meals[0]).toContain('as planned')
    expect(meals[0]).toContain('100 of 100 kcal')
    expect(meals[1]).toContain('Skipped')
    expect(meals[2]).toContain('Dinner')
    expect(meals[2]).toContain('Not recorded')
    expect(meals[2]).toContain('Plan: 100 kcal')
    expect(meals[3]).toContain('an apple')
    expect(meals[3]).toContain('extra')
    expect(meals[3]).not.toContain('junk')
    expect(api.getStudentDiary).toHaveBeenCalledTimes(1)
    await open('2026-10-01')
    expect(day('2026-10-01').textContent).not.toContain('an apple')
  })

  it('an open day names the menu and has its full totals against the target, in one card', async () => {
    await render()
    expect(day('2026-10-02').textContent).not.toContain('Training')
    await open('2026-10-02')
    const shown = day('2026-10-02').textContent
    expect(shown).toContain('Training')
    // oats 50 g, rice 200 g and beans 100 g against the menu's bread 100 g, rice 200 g and beans 100 g
    for (const part of ['350 of 400 kcal', 'Protein 35/40 g', 'Carbohydrate 70/80 g', 'Fat 18/20 g', 'Fibre 4/4 g']) expect(shown).toContain(part)
    expect(shown).not.toContain('Does not include items without values.')
    expect(day('2026-10-02').querySelector('.card')).toBeNull()
    // a free text with no values makes the day's totals partial
    await open('2026-10-01')
    expect(day('2026-10-01').textContent).toContain('Fibre 1/4 gDoes not include items without values.')
  })

  it('a day with no menu has plain kcal, nothing marked extra and no adherence', async () => {
    api.getStudentDiary.mockResolvedValue({ shared: true, from: '2026-09-10', plans: {}, days: { '2026-10-01': { meals: { lunch: entry('Lunch', [food('Rice', 200)]) } } } })
    await render()
    expect(host.textContent).toContain('Recorded 1 of 8 days')
    expect(host.textContent).not.toContain('Plan meals done')
    expect(host.textContent).not.toContain('Extra meals')
    expect(day('2026-10-01').textContent).toContain('200 kcal')
    await open('2026-10-01')
    expect(day('2026-10-01').textContent).toContain('Rice')
    expect(day('2026-10-01').textContent).not.toContain('extra')
  })

  it('says when the student does not share the diet', async () => {
    api.getStudentDiary.mockResolvedValue({ shared: false })
    await render()
    expect(host.textContent).toContain('The student does not share the diet.')
    expect(host.textContent).not.toContain('Recorded')
  })

  it('a diary that does not load says so, and Try again reads it again', async () => {
    api.getStudentDiary.mockRejectedValueOnce(new Error('offline'))
    await render()
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not load')
    await click('Try again')
    expect(host.textContent).toContain('Recorded 2 of 8 days')
  })

  it('goes back month by month to the one of the link, and a late month is not shown under another', async () => {
    let late
    await render()
    api.getStudentDiary.mockImplementation((id, month) => month === '2026-09' ? new Promise(r => { late = r }) : Promise.resolve(october()))
    await click('Previous month')
    expect(api.getStudentDiary).toHaveBeenLastCalledWith('s1', '2026-09')
    expect(host.textContent).not.toContain('Recorded')
    expect(find('Previous month').disabled).toBe(true)
    await click('Next month')
    await act(async () => late(empty())); await settle()
    expect(host.textContent).toContain('Recorded 2 of 8 days')
  })

  it('an answer for one student that lands after another was opened is ignored', async () => {
    let late
    api.getStudentDiary.mockImplementation(id => id === 's1' ? new Promise(r => { late = r }) : Promise.resolve(empty()))
    await render()
    act(() => go('/students/s2/diary')); await settle()
    expect(host.querySelector('h2').textContent).toBe('Ana')
    await act(async () => late(october())); await settle()
    expect(host.textContent).toContain('Recorded 0 of 8 days')
    expect(day('2026-10-01')).toBeNull()
  })

  it('a student who is not active goes back to their page, one not on the list to the students', async () => {
    api.listStudents.mockResolvedValue([{ ...bia, status: 'invited' }])
    await render()
    expect(host.textContent).toBe('the summary')
    act(() => root.unmount()); root = createRoot(host)
    api.listStudents.mockResolvedValue([])
    await render()
    expect(host.textContent).toBe('the list')
  })

  it('is one tap from the Meal plan card', async () => {
    api.getDiet.mockResolvedValue({ diet: { current: null, versions: [], draft: { plan: null, updated: 0 } } })
    const Where = () => <p>{useLocation().pathname}</p>
    act(() => root.render(<MemoryRouter initialEntries={['/students/s1']}><Routes>
      <Route path="/students/:sid" element={<DietCard student={bia} />} />
      <Route path="/students/:sid/diary" element={<Where />} />
    </Routes></MemoryRouter>))
    await settle()
    await click('Food diary')
    expect(host.textContent).toBe('/students/s1/diary')
  })
})
