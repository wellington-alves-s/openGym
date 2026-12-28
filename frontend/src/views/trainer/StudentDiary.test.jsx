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
    expect(host.textContent).toContain('This month needs a connection.')
    expect(host.textContent).not.toContain('Recorded')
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

const asked = () => api.getStudentDiary.mock.calls.map(c => c[1]).sort()
const listed = () => [...host.querySelectorAll('[data-day]')].map(el => el.getAttribute('data-day'))
const today = date => vi.setSystemTime(new Date(date + 'T12:00:00'))
/** One month each, as the server answers: only its own days. */
const byMonth = answers => api.getStudentDiary.mockImplementation((id, month) => Promise.resolve(answers[month] ?? empty()))

describe('the reports on a student diary', () => {
  it('opens on the month, and a week or a day lists only its own days', async () => {
    byMonth({ '2026-10': october() })
    await render()
    expect(find('Month').getAttribute('aria-pressed')).toBe('true')
    expect(host.textContent).toContain('October 2026')
    expect(host.textContent).toContain('Average of 2 recorded days')
    expect(host.textContent).toContain('Recorded 2 of 8 days')
    await click('Week')   // 5 to 11 October, nothing in it
    expect(listed()).toEqual([])
    expect(host.textContent).not.toContain('Recorded 2 of 8 days')
    await click('Previous week')   // 28 September to 4 October
    expect(listed()).toEqual(['2026-10-02', '2026-10-01'])
    await click('Day')   // Thursday 1 October
    expect(listed()).toEqual(['2026-10-01'])
  })

  it('never reads the month to come, nor one before the link', async () => {
    today('2026-10-31')   // the week is 26 October to 1 November
    await render()
    await click('Week')
    expect(asked()).toEqual(['2026-10'])
    expect(host.textContent).toContain('Nothing recorded in this period')

    act(() => root.unmount()); root = createRoot(host)
    api.getStudentDiary.mockClear()
    api.getStudentDiary.mockResolvedValue(empty('2026-10-01'))
    today('2026-10-02')   // the week is 28 September to 4 October
    await render()
    await click('Week')
    expect(asked()).toEqual(['2026-10'])
    expect(host.textContent).toContain('Nothing recorded in this period')
  })

  it('a week in two months reads each once, and switching around never reads one again', async () => {
    today('2026-10-02')
    let late
    api.getStudentDiary.mockImplementation((id, month) => month === '2026-09' ? new Promise(r => { late = r }) : Promise.resolve(october()))
    await render()
    await click('Week')
    expect(host.textContent).toContain('Loading')
    expect(host.textContent).not.toContain('kcal')
    await click('Month'); await click('Week')
    await act(async () => late(empty())); await settle()
    expect(listed()).toEqual(['2026-10-02', '2026-10-01'])
    await click('Day'); await click('Week'); await click('Month')
    expect(asked()).toEqual(['2026-09', '2026-10'])
  })

  it('one of the two months failing shows no number, and Try again reads only that one', async () => {
    today('2026-10-02')
    let down = true
    api.getStudentDiary.mockImplementation((id, month) => month === '2026-09' && down ? Promise.reject(new Error('down')) : Promise.resolve(month === '2026-10' ? october() : empty()))
    await render()
    await click('Week')
    expect(host.textContent).toContain('This month needs a connection.')
    expect(host.textContent).not.toContain('kcal')
    expect(listed()).toEqual([])
    expect(asked()).toEqual(['2026-09', '2026-10'])
    down = false
    await click('Try again')
    expect(asked()).toEqual(['2026-09', '2026-09', '2026-10'])
    expect(listed()).toEqual(['2026-10-02', '2026-10-01'])
  })

  it('with the first month unread, the link day is unknown, so no earlier one is read', async () => {
    today('2026-10-02')
    api.getStudentDiary.mockRejectedValue(new Error('down'))
    await render()
    await click('Week')
    expect(asked()).toEqual(['2026-10'])
    expect(host.textContent).toContain('This month needs a connection.')
    expect(find('Previous week').disabled).toBe(true)
  })

  it('draws no day before the link as not recorded', async () => {
    const { days, ...rest } = october()
    const { '2026-10-01': before, ...after } = days
    api.getStudentDiary.mockResolvedValue({ ...rest, days: after, from: '2026-10-02' })
    await render()
    expect(host.textContent).not.toContain('1 Oct: Not recorded')
    expect(host.textContent).toContain('3 Oct: Not recorded')
  })

  const goalMenu = { ...MENU, goal: { kcal: 2000, p: 140, water: 2500 } }
  const adjusted = (goal, meals = { breakfast: entry('Breakfast', [food('Bread', 200)]) }) => ({ plan: { ...plan, goal }, meals })
  const goals = days => ({ shared: true, tracking: true, from: '2026-09-10', plans: { '2:1:m1': goalMenu }, days })

  it('compares with the prescribed goal and says beside it what the student uses', async () => {
    api.getStudentDiary.mockResolvedValue(goals({ '2026-10-05': adjusted({ kcal: 1800 }), '2026-10-06': adjusted({ p: 150 }) }))
    await render()
    expect(host.textContent).toContain('200 of 2,000 kcal · 10%')
    // the report averages the student's goal over both days: (1800 + 2000) / 2 and (140 + 150) / 2
    expect(host.textContent).toContain('Student uses: 1,900 kcal')
    expect(host.textContent).toContain('Student uses: 145 g')
    // a day says it before being opened, with the fields the student changed only
    expect(day('2026-10-05').textContent).toContain('200 of 2,000 kcal')
    expect(day('2026-10-05').textContent).toContain('Student uses: 1,800 kcal')
    expect(day('2026-10-06').textContent).toContain('Student uses: Protein 150 g')
    expect(day('2026-10-06').textContent).not.toContain('uses: 1,800')
    await open('2026-10-05')
    expect(day('2026-10-05').textContent).toContain('Protein 20/140 g')
  })

  it('says the water goal the student uses even with no water logged', async () => {
    api.getStudentDiary.mockResolvedValue(goals({ '2026-10-05': adjusted({ water: 3000 }) }))
    await render()
    expect(host.textContent).toContain('Water per day')
    expect(host.textContent).toContain('Student uses: 3 L')
    expect(host.textContent).not.toContain('0 of 2.5 L')
  })

  const UNSHARED = 'The student does not share water or goal changes.'
  it('says when water and goal changes are not shared, with no water to show', async () => {
    api.getStudentDiary.mockResolvedValue({ ...goals({ '2026-10-05': adjusted(undefined) }), tracking: false })
    await render()
    expect(host.textContent).toContain(UNSHARED)
    expect(host.textContent).toContain('200 of 2,000 kcal')
    expect(host.textContent).not.toContain('Water')
    expect(host.textContent).not.toContain('Student uses')
  })

  it('says nothing of the sharing when they are shared', async () => {
    api.getStudentDiary.mockResolvedValue(goals({ '2026-10-05': { ...adjusted(undefined), water: { at: 1, ml: 1500 } } }))
    await render()
    expect(host.textContent).not.toContain(UNSHARED)
    expect(host.textContent).toContain('1.5 of 2.5 L')
  })

  it('a menu of text with no values has plain kcal, never a goal of 0', async () => {
    const text = { id: 't', name: 'Loose', meals: [meal('Breakfast', [{ text: 'fruit' }]), meal('Lunch', [{ text: 'soup' }])] }
    api.getStudentDiary.mockResolvedValue({ ...goals({ '2026-10-05': adjusted(undefined) }), plans: { '2:1:m1': text } })
    await render()
    expect(host.textContent).toContain('Calories200 kcal')
    expect(day('2026-10-05').textContent).toContain('Mon 5 Oct200 kcal')
    await open('2026-10-05')
    expect(day('2026-10-05').textContent).toContain('Loose200 kcalProtein 20 g')
    expect(day('2026-10-05').textContent).toContain('Not recorded')   // the lunch
    expect(host.textContent).not.toMatch(/NaN|of 0|Plan: 0|\/0 g/)
  })
})
