// @vitest-environment happy-dom
// A physical assessment being filled in by the trainer, with the real draft session, form and sheets.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  listStudentAssessments: vi.fn(), createAssessment: vi.fn(), saveAssessment: vi.fn(), concludeAssessment: vi.fn(), deleteStudentAssessment: vi.fn(),
}))
const people = vi.hoisted(() => ({ listStudents: vi.fn() }))
vi.mock('../../lib/assessments-api.js', () => api)
vi.mock('../../lib/trainer-api.js', async load => ({ ...(await load()), ...people }))

const { default: StudentAssessment } = await import('./StudentAssessment.jsx')
const { default: Modals } = await import('../../components/Modals.jsx')
const { assessmentDrafts } = await import('../../lib/assessment-draft.js')
const { DEF, useStore } = await import('../../store/useStore.js')
const { useUI } = await import('../../store/useUI.js')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const KEY = 'b/a1'
const recOf = over => ({ id: 'a1', date: '2026-12-20', profile: { sex: 'f', birthDate: '1990-05-03', heightCm: 165 }, values: {}, note: '', concludedAt: null, _rev: 1, ...over })
const listed = (...assessments) => ({ shared: true, assessments })
const refused = (status, data = {}) => Object.assign(new Error('refused'), { status, data })
const conflict = assessment => refused(409, { code: 'conflict', assessment })
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }

let host, root, toast, go
const tick = () => act(async () => { for (let i = 0; i < 25; i++) await Promise.resolve() })
const wait = async ms => { act(() => { vi.advanceTimersByTime(ms) }); await tick() }
const Nav = () => { go = useNavigate(); return null }
async function open(state) {
  act(() => root.render(<MemoryRouter initialEntries={[{ pathname: '/students/b/assessments/a1', state }]}><Nav /><Routes>
    <Route path="/students/:sid/assessments/:aid" element={<StudentAssessment />} />
    <Route path="/students" element={<p>the list</p>} />
    <Route path="/students/:sid" element={<p>the summary</p>} />
  </Routes><Modals /></MemoryRouter>))
  await tick()
}
const field = label => [...host.querySelectorAll('label')].find(l => l.querySelector('span').textContent === label)?.querySelector('input')
const button = (name, el = host) => [...el.querySelectorAll('button')].filter(b => b.textContent.trim() === name).at(-1)
const press = async name => { act(() => button(name).click()); await tick() }
const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const leave = async el => { act(() => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })) }); await tick() }
const errorOf = el => el.getAttribute('aria-invalid') === 'true' ? document.getElementById(el.getAttribute('aria-describedby')).textContent : null
const saves = () => api.saveAssessment.mock.calls

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date('2026-12-29T12:00:00'))
  for (const f of [...Object.values(api), people.listStudents]) f.mockReset()
  api.listStudentAssessments.mockResolvedValue(listed(recOf()))
  api.saveAssessment.mockImplementation(async (sid, aid, content, rev) => ({ assessment: recOf({ ...content, _rev: rev + 1 }) }))
  api.concludeAssessment.mockImplementation(async (sid, aid, content, rev) => ({ assessment: recOf({ ...content, _rev: rev + 1, concludedAt: 9 }) }))
  api.deleteStudentAssessment.mockResolvedValue({ ok: true })
  people.listStudents.mockResolvedValue([{ id: 'b', name: 'Bia', status: 'active' }])
  toast = vi.fn()
  useUI.setState({ sheets: [], toast })
  useStore.setState({ user: { id: 't1' }, S: structuredClone(DEF) })
  host = document.createElement('div'); document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(async () => {
  act(() => { useUI.setState({ sheets: [] }) })
  act(() => root.unmount()); await tick()
  assessmentDrafts.drop(KEY)
  host.remove()
  vi.useRealTimers()
})

describe('filling in', () => {
  it('saves 800 ms after typing, each save with the revision the one before returned', async () => {
    await open()
    expect(host.querySelector('h2').textContent).toBe('Bia')
    type(field('Waist'), '80')
    await wait(799)
    expect(saves()).toEqual([])
    await wait(1)
    expect(saves()).toEqual([['b', 'a1', { date: '2026-12-20', profile: { sex: 'f', birthDate: '1990-05-03', heightCm: 165 }, values: { waist: 80 }, note: '' }, 1]])
    type(field('Hips'), '95,5')
    await wait(800)
    expect(saves()[1][2].values).toEqual({ waist: 80, hips: 95.5 })
    expect(saves()[1][3]).toBe(2)
  })

  it('an out of range weight is marked and left out, the rest saves, and Conclude does not pass', async () => {
    await open()
    type(field('Waist'), '80')
    type(field('Weight'), '8')
    expect(errorOf(field('Weight'))).toBe('Between 20 and 400 kg. Not saved.')
    await wait(800)
    expect(saves().map(c => c[2].values)).toEqual([{ waist: 80 }])
    await press('Conclude')
    expect(api.concludeAssessment).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith('Correct the marked fields first.')
    expect(document.activeElement).toBe(field('Weight'))
    type(field('Weight'), '80')
    expect(errorOf(field('Weight'))).toBeNull()
    await wait(800)
    expect(saves()[1][2].values).toEqual({ weightKg: 80, waist: 80 })
  })

  it('opens the section of the marked field when Conclude finds one', async () => {
    await open()
    type(field('Waist'), '900')
    const section = field('Waist').closest('details')
    section.open = false
    await press('Conclude')
    expect(section.open).toBe(true)
    expect(document.activeElement).toBe(field('Waist'))
  })

  it('shows and reads the trainer\'s unit, the range too', async () => {
    useStore.setState({ S: { ...structuredClone(DEF), unit: 'lb' } })
    await open({ lastKg: 80 })
    expect(host.textContent).toContain('Last known: 176.37 lb')
    type(field('Weight'), '44.09')
    expect(errorOf(field('Weight'))).toBe('Between 44.1 and 881.84 lb. Not saved.')
    type(field('Weight'), '176.4')
    expect(field('Weight').value).toBe('176.4')
    expect(host.textContent).not.toContain('Last known')
    await wait(800)
    expect(saves()[0][2].values).toEqual({ weightKg: 80.014 })
  })

  it('without the weight handed over, the hint is the one of the last concluded assessment', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf(), recOf({ id: 'a0', date: '2026-10-01', concludedAt: 5, values: { weightKg: 71.5 } })))
    await open()
    expect(host.textContent).toContain('Last known: 71.5 kg')
    expect(field('Weight').value).toBe('')
  })

  it('a year typed halfway does not go up as the birth date', async () => {
    await open()
    type(field('Birth date'), '0019-05-03')
    expect(errorOf(field('Birth date'))).toBe('Choose a valid date')
    type(field('Waist'), '80')
    await wait(800)
    expect(saves().map(c => c[2].profile)).toEqual([{ sex: 'f', heightCm: 165 }])
  })

  it('shows the results as they come, the maximum heart rate as an estimate', async () => {
    await open()
    expect(host.textContent).toContain('Estimated maximum heart rate184 bpm')
    type(field('Maximum heart rate'), '190')
    expect(host.textContent).not.toContain('Estimated maximum heart rate')
    expect(host.textContent).toContain('Heart rate limit171 bpm')
  })
})

describe('the connection', () => {
  it('without one keeps the text and says it is not saved; trying again sends it', async () => {
    api.saveAssessment.mockRejectedValueOnce(new Error('offline'))
    await open()
    type(field('Waist'), '80')
    await wait(800)
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not save. Try again.')
    expect(field('Waist').value).toBe('80')
    await press('Try again')
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(saves().at(-1)[2].values).toEqual({ waist: 80 })
  })

  it('edits that did not go up are on screen on coming back, still with no connection', async () => {
    api.saveAssessment.mockRejectedValue(new Error('offline'))
    await open()
    type(field('Waist'), '80')
    await act(async () => go('/students/b')); await tick()
    api.listStudentAssessments.mockRejectedValue(new Error('offline'))
    await act(async () => go('/students/b/assessments/a1')); await tick()
    expect(field('Waist').value).toBe('80')
  })

  it('a change made elsewhere stops saving until Reload, which reads it', async () => {
    const theirs = recOf({ values: { waist: 70 }, _rev: 5 })
    api.saveAssessment.mockRejectedValue(conflict(theirs))
    await open()
    type(field('Waist'), '80')
    await wait(800)
    expect(host.querySelector('[role="alert"]').textContent).toContain('The assessment changed somewhere else')
    type(field('Hips'), '95')
    await wait(5000)
    expect(saves()).toHaveLength(1)
    api.listStudentAssessments.mockResolvedValue(listed(theirs))
    await press('Reload')
    expect(field('Waist').value).toBe('70')
    expect(field('Hips').value).toBe('')
  })

  it('a Reload that cannot read keeps what was typed', async () => {
    api.saveAssessment.mockRejectedValue(conflict(recOf({ values: { waist: 70 }, _rev: 5 })))
    await open()
    type(field('Waist'), '80')
    await wait(800)
    api.listStudentAssessments.mockRejectedValue(new Error('offline'))
    await press('Reload')
    expect(field('Waist').value).toBe('80')
  })

  it('concluded elsewhere: a conflict, and Reload shows the concluded one', async () => {
    const done = recOf({ values: { waist: 80 }, _rev: 5, concludedAt: 9 })
    api.saveAssessment.mockRejectedValueOnce(new Error('lost')).mockRejectedValue(conflict(done))
    await open()
    type(field('Waist'), '80')
    await wait(800)
    await press('Try again')
    expect(host.textContent).toContain('The assessment changed somewhere else')
    api.listStudentAssessments.mockResolvedValue(listed(done))
    await press('Reload')
    expect(host.textContent).toContain('Assessed on')
    expect(field('Waist')).toBeUndefined()
  })

  it('a save whose answer was lost is not a conflict, with a marked field on screen', async () => {
    await open()
    type(field('Weight'), '8')
    type(field('Waist'), '80')
    api.saveAssessment.mockRejectedValueOnce(new Error('lost')).mockRejectedValueOnce(conflict(recOf({ values: { waist: 80 }, _rev: 2 })))
    await wait(800)
    type(field('Hips'), '95')
    await wait(800)
    expect(host.textContent).not.toContain('changed somewhere else')
    expect(saves().at(-1).slice(2)).toEqual([expect.objectContaining({ values: { waist: 80, hips: 95 } }), 2])
    expect(field('Weight').value).toBe('8')
  })
})

describe('the date', () => {
  it('goes up once the field is left, never halfway nor in the future', async () => {
    await open()
    type(field('Date'), '0202-12-01')
    expect(errorOf(field('Date'))).toBe('Choose a valid date')
    await leave(field('Date'))
    type(field('Date'), '2027-01-05')
    await leave(field('Date'))
    await wait(2000)
    expect(saves()).toEqual([])
    await press('Conclude')
    expect(toast).toHaveBeenCalledWith('Correct the marked fields first.')
    type(field('Date'), '2026-12-10')
    await wait(2000)
    expect(saves()).toEqual([])
    await leave(field('Date'))
    expect(saves().map(c => [c[2].date, c[3]])).toEqual([['2026-12-10', 1]])
    expect(errorOf(field('Date'))).toBeNull()
    await wait(2000)
    expect(saves()).toHaveLength(1)
  })

  it('keeps a marked value on screen, and what is typed on the way still goes up', async () => {
    const out = deferred()
    await open()
    type(field('Weight'), '8')
    await wait(800)
    api.saveAssessment.mockImplementationOnce(() => out.promise)
    type(field('Date'), '2026-12-10')
    await leave(field('Date'))
    type(field('Waist'), '80')
    await act(async () => out.resolve({ assessment: recOf({ date: '2026-12-10', _rev: 3 }) })); await tick()
    expect(field('Weight').value).toBe('8')
    await wait(800)
    expect(saves().at(-1).slice(2)).toEqual([expect.objectContaining({ date: '2026-12-10', values: { waist: 80 } }), 3])
  })

  it('one already used says so and goes back', async () => {
    api.saveAssessment.mockRejectedValueOnce(refused(400, { code: 'date-taken' }))
    await open()
    type(field('Date'), '2026-12-10')
    await leave(field('Date'))
    expect(toast).toHaveBeenCalledWith('There is already an assessment on this date.')
    expect(field('Date').value).toBe('2026-12-20')
    type(field('Waist'), '80')
    await wait(800)
    expect(saves().at(-1)[2]).toMatchObject({ date: '2026-12-20', values: { waist: 80 } })
  })

  it('one that did not go up stays, marked, and can be sent again', async () => {
    api.saveAssessment.mockRejectedValueOnce(new Error('offline'))
    await open()
    type(field('Date'), '2026-12-10')
    await leave(field('Date'))
    expect(field('Date').value).toBe('2026-12-10')
    expect(errorOf(field('Date'))).toContain('Could not save.')
    await press('Try again')
    expect(saves().map(c => c[2].date)).toEqual(['2026-12-10', '2026-12-10'])
    expect(errorOf(field('Date'))).toBeNull()
  })

  it.each(['the date again', 'another field'])('stored with its answer lost: no conflict on sending %s', async what => {
    api.saveAssessment.mockRejectedValueOnce(new Error('lost')).mockRejectedValueOnce(conflict(recOf({ date: '2026-12-10', _rev: 2 })))
    await open()
    type(field('Date'), '2026-12-10')
    await leave(field('Date'))
    if (what === 'another field') { type(field('Waist'), '80'); await wait(800) } else await press('Try again')
    expect(host.textContent).not.toContain('changed somewhere else')
    type(field('Hips'), '95')
    await wait(800)
    expect(saves().at(-1)[2].values).toMatchObject({ hips: 95 })
    expect(saves().at(-1)[3]).toBeGreaterThan(1)
  })

  it('leaving the page with a date typed still sends it', async () => {
    await open()
    type(field('Date'), '2026-12-10')
    await act(async () => go('/students/b')); await tick()
    expect(saves().map(c => c[2].date)).toEqual(['2026-12-10'])
    expect(assessmentDrafts.has(KEY)).toBe(false)
  })

  it('Conclude waits for a date still in the field, and stops if it is refused', async () => {
    await open()
    type(field('Waist'), '80')
    act(() => field('Date').focus())
    type(field('Date'), '2026-12-10')
    api.saveAssessment.mockImplementationOnce(async (s, a, content) => ({ assessment: recOf({ ...content, _rev: 2 }) })).mockRejectedValueOnce(refused(400, { code: 'date-taken' }))
    await press('Conclude')
    expect(api.concludeAssessment).not.toHaveBeenCalled()
    expect(host.querySelector('fieldset').disabled).toBe(false)
    act(() => field('Date').focus())
    type(field('Date'), '2026-12-11')
    await press('Conclude')
    expect(api.concludeAssessment.mock.calls.map(c => c[2].date)).toEqual(['2026-12-11'])
  })
})

describe('Conclude and Delete', () => {
  it('with no measure says so and calls nothing', async () => {
    await open()
    await press('Conclude')
    expect(toast).toHaveBeenCalledWith('Fill in at least one item')
    expect(api.concludeAssessment).not.toHaveBeenCalled()
  })

  it('locks the form while it is on its way: one request for two taps, and no save after it', async () => {
    const out = deferred()
    api.concludeAssessment.mockReturnValue(out.promise)
    await open()
    type(field('Waist'), '80')
    act(() => { button('Conclude').click(); button('Conclude').click() }); await tick()
    expect(host.querySelector('fieldset').disabled).toBe(true)
    expect(field('Waist').closest('fieldset')).toBe(host.querySelector('fieldset'))
    type(field('Waist'), '99')
    await wait(2000)
    expect(saves()).toHaveLength(1)
    expect(api.concludeAssessment.mock.calls).toEqual([['b', 'a1', expect.objectContaining({ values: { waist: 80 } }), 2]])
    const reads = api.listStudentAssessments.mock.calls.length
    await act(async () => out.resolve({ assessment: recOf({ values: { waist: 80 }, _rev: 3, concludedAt: 9 }) })); await tick()
    await wait(2000)
    expect(saves()).toHaveLength(1)
    expect(host.textContent).toContain('Assessed on')
    expect(assessmentDrafts.has(KEY)).toBe(false)
    expect(api.listStudentAssessments).toHaveBeenCalledTimes(reads)
  })

  it('one that fails unlocks the form with everything in it; an answer lost is found on the next tap', async () => {
    api.concludeAssessment.mockRejectedValueOnce(new Error('lost'))
      .mockRejectedValueOnce(conflict(recOf({ values: { waist: 80 }, _rev: 3, concludedAt: 9 })))
    await open()
    type(field('Waist'), '80')
    await press('Conclude')
    expect(host.querySelector('fieldset').disabled).toBe(false)
    expect(field('Waist').value).toBe('80')
    await press('Conclude')
    expect(host.textContent).toContain('Assessed on')
  })

  it('deleting asks, drops what was not sent and goes back to the student', async () => {
    await open()
    type(field('Waist'), '80')
    await press('Delete')
    expect(api.deleteStudentAssessment).not.toHaveBeenCalled()
    await press('Delete')   // the question's own
    expect(api.deleteStudentAssessment).toHaveBeenCalledWith('b', 'a1')
    await wait(2000)
    expect(saves()).toEqual([])
    expect(host.textContent).toContain('the summary')
  })

  it('a delete that fails says so and brings the draft back', async () => {
    api.deleteStudentAssessment.mockRejectedValue(new Error('offline'))
    await open()
    await press('Delete')
    await press('Delete')
    expect(toast).toHaveBeenCalledWith('Could not save. Try again.')
    expect(field('Waist')).toBeTruthy()
  })
})

describe('what cannot be opened', () => {
  it.each([['not there', listed()], ['not allowed', { shared: false, assessments: [] }]])('%s goes back to the student', async (what, answer) => {
    api.listStudentAssessments.mockResolvedValue(answer)
    await open()
    expect(host.textContent).toContain('the summary')
  })

  it('a concluded one is not opened as a draft', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ concludedAt: 9 })))
    await open()
    expect(host.textContent).toContain('Assessed on')
    expect(host.querySelector('input')).toBeNull()
    expect(assessmentDrafts.has(KEY)).toBe(false)
  })

  it('a list that does not load says so and tries again', async () => {
    api.listStudentAssessments.mockRejectedValueOnce(new Error('offline'))
    await open()
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not load the assessment.')
    await press('Try again')
    expect(field('Waist')).toBeTruthy()
  })
})
