// @vitest-environment happy-dom
// A physical assessment being filled in by the trainer, with the real draft session, form and sheets.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  listStudentAssessments: vi.fn(), createAssessment: vi.fn(), saveAssessment: vi.fn(), concludeAssessment: vi.fn(), deleteStudentAssessment: vi.fn(),
}))
const people = vi.hoisted(() => ({ listStudents: vi.fn() }))
vi.mock('../../lib/assessments-api.js', () => api)
vi.mock('../../lib/trainer-api.js', async load => ({ ...(await load()), ...people }))
const paper = vi.hoisted(() => ({ printDocument: vi.fn() }))
vi.mock('../../lib/print-doc.js', async load => ({ ...(await load()), ...paper }))

const { default: StudentAssessment } = await import('./StudentAssessment.jsx')
const { default: Modals } = await import('../../components/Modals.jsx')
const { assessmentDrafts, corrections, lastWeights } = await import('../../lib/assessment-draft.js')
const { DEF, useStore } = await import('../../store/useStore.js')
const { useUI } = await import('../../store/useUI.js')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const KEY = 'b/a1'
const recOf = over => ({ id: 'a1', date: '2026-12-20', profile: { sex: 'f', birthDate: '1990-05-03', heightCm: 165 }, values: {}, note: '', concludedAt: null, _rev: 1, ...over })
const listed = (...assessments) => ({ shared: true, assessments })
const refused = (status, data = {}) => Object.assign(new Error('refused'), { status, data })
// The API's own 404; one without this body is a proxy's.
const missing = () => refused(404, { error: 'not found' })
const conflict = assessment => refused(409, { code: 'conflict', assessment })
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }

let host, root, toast, go
const tick = () => act(async () => { for (let i = 0; i < 25; i++) await Promise.resolve() })
const wait = async ms => { act(() => { vi.advanceTimersByTime(ms) }); await tick() }
const Nav = () => { go = useNavigate(); return null }
const Body = () => <p>the body {useLocation().search}</p>
async function open(entries = ['/students/b/assessments/a1']) {
  act(() => root.render(<MemoryRouter initialEntries={entries}><Nav /><Routes>
    <Route path="/students/:sid/assessments/:aid" element={<StudentAssessment />} />
    <Route path="/students" element={<p>the list</p>} />
    <Route path="/students/:sid" element={<p>the summary</p>} />
    <Route path="/students/:sid/body" element={<Body />} />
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
  for (const f of [...Object.values(api), people.listStudents, paper.printDocument]) f.mockReset()
  lastWeights.clear()
  corrections.clear()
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
    lastWeights.set('b', 80)
    await open()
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

describe('a value out of range', () => {
  const summaryOf = label => field(label).closest('details').querySelector('summary').textContent

  it('is said on the title of its section, open or closed', async () => {
    await open()
    expect(host.textContent).not.toContain('Value out of range')
    type(field('Waist'), '900')
    type(field('Weight'), '8')
    expect(summaryOf('Waist')).toContain('Value out of range')
    expect(summaryOf('Weight')).toContain('Value out of range')
    expect(summaryOf('Chest skinfold')).not.toContain('Value out of range')
    type(field('Waist'), '90')
    expect(summaryOf('Waist')).not.toContain('Value out of range')
  })

  it('is said as lost on leaving the page', async () => {
    await open()
    type(field('Waist'), '900')
    await act(async () => go('/students/b')); await tick()
    expect(toast).toHaveBeenCalledWith('What is out of range or incomplete was not saved.')
  })

  it.each(['none', 'the assessment deleted'])('says nothing of it on leaving with %s', async what => {
    await open()
    type(field('Waist'), what === 'none' ? '90' : '900')
    if (what === 'none') { await act(async () => go('/students/b')); await tick() } else { await press('Delete'); await press('Delete') }
    expect(host.textContent).toContain('the summary')
    expect(toast).not.toHaveBeenCalled()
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

describe('a draft gone while it was being filled in', () => {
  const GONE = 'This assessment is no longer available.'
  const vanish = () => {
    api.saveAssessment.mockRejectedValue(missing())
    api.concludeAssessment.mockRejectedValue(missing())
    api.listStudentAssessments.mockResolvedValue({ shared: false, assessments: [] })
  }
  const hide = async () => { act(() => { window.dispatchEvent(new Event('pagehide')) }); await wait(2000) }
  const settledGone = async sent => {
    expect(toast).toHaveBeenLastCalledWith(GONE)
    expect(assessmentDrafts.has(KEY)).toBe(false)
    await hide()
    expect(saves()).toHaveLength(sent)
  }

  it('its own save finds out: says so, leaves, and sends nothing more', async () => {
    await open()
    vanish()
    type(field('Waist'), '80')
    await wait(800)
    expect(host.textContent).toContain('the summary')
    expect(toast.mock.calls).toEqual([[GONE]])
    await settledGone(1)
  })

  it('found out after a save that failed offline', async () => {
    api.saveAssessment.mockRejectedValueOnce(new Error('offline'))
    await open()
    type(field('Waist'), '80')
    await wait(800)
    vanish()
    await press('Try again')
    expect(host.textContent).toContain('the summary')
    await settledGone(2)
  })

  it.each([['with something typed', true], ['with everything saved', false]])('Conclude %s does not say to try again', async (_, typed) => {
    await open()
    type(field('Waist'), '80')
    if (!typed) await wait(800)
    vanish()
    await press('Conclude')
    expect(host.textContent).toContain('the summary')
    expect(toast.mock.calls).toEqual([[GONE]])
    await settledGone(1)
  })

  it('a new date finds out too', async () => {
    await open()
    vanish()
    type(field('Date'), '2026-12-10')
    await leave(field('Date'))
    expect(host.textContent).toContain('the summary')
    expect(toast.mock.calls).toEqual([[GONE]])
    await settledGone(1)
  })

  it.each(['Waist', 'Date'])('found out by the save on leaving the page, with %s typed', async what => {
    await open()
    vanish()
    type(field(what), what === 'Date' ? '2026-12-10' : '80')
    await act(async () => go('/students/b')); await tick()
    await settledGone(1)
  })

  it('the link ended: dropped without sending it', async () => {
    await open()
    api.saveAssessment.mockRejectedValue(new Error('offline'))
    type(field('Waist'), '80')
    await act(async () => go('/students/b')); await tick()
    const sent = saves().length
    people.listStudents.mockResolvedValue([])
    await act(async () => go('/students/b/assessments/a1')); await tick()
    expect(host.textContent).toContain('the list')
    await settledGone(sent)
  })

  it('a 404 with the list out of reach keeps the draft on screen', async () => {
    await open()
    vanish()
    api.listStudentAssessments.mockRejectedValue(new Error('offline'))
    type(field('Waist'), '80')
    await wait(800)
    expect(field('Waist').value).toBe('80')
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not save. Try again.')
  })
})

describe('a 404 that is not the API\'s, as from a proxy while the app restarts', () => {
  const proxied = () => { for (const f of Object.values(api)) f.mockRejectedValue(refused(404)) }
  const back = () => {
    api.saveAssessment.mockImplementation(async (sid, aid, content, rev) => ({ assessment: recOf({ ...content, _rev: rev + 1 }) }))
    api.listStudentAssessments.mockResolvedValue(listed(recOf()))
  }

  it('keeps the draft on screen, and sends it later', async () => {
    await open()
    proxied()
    type(field('Waist'), '80')
    await wait(800)
    await press('Conclude')
    expect(toast.mock.calls).toEqual([['Could not save. Try again.']])
    expect(field('Waist').value).toBe('80')
    back()
    await press('Try again')
    expect(saves().at(-1)[2].values).toEqual({ waist: 80 })
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('keeps the draft after the page was left', async () => {
    await open()
    proxied()
    type(field('Waist'), '80')
    await act(async () => go('/students/b')); await tick()
    expect(assessmentDrafts.has(KEY)).toBe(true)
    expect(toast).toHaveBeenLastCalledWith('Could not save. Try again.')
    back()
    await act(async () => go('/students/b/assessments/a1')); await tick()
    expect(field('Waist').value).toBe('80')
  })

  it('keeps the correction, on saving and on coming back', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ values: { waist: 80 }, concludedAt: 9 })))
    await open()
    await press('Correct')
    type(field('Waist'), '90')
    proxied()
    await press('Save')
    expect(toast.mock.calls).toEqual([['Could not save. Try again.']])
    expect(field('Waist').value).toBe('90')
    await act(async () => go('/students/b')); await tick()
    await act(async () => go('/students/b/assessments/a1')); await tick()
    expect(host.textContent).toContain('Could not load the assessment.')
    expect(corrections.get(KEY).content.values.waist).toBe(90)
  })

  it('does not pass for a delete', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ values: { waist: 80 }, concludedAt: 9 })))
    await open()
    proxied()
    await press('Delete'); await press('Delete')
    expect(toast).toHaveBeenLastCalledWith('Could not delete. Try again.')
    expect(host.textContent).toContain('Assessed on')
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
    expect(toast).toHaveBeenCalledWith('Could not delete. Try again.')
    expect(field('Waist')).toBeTruthy()
  })
})

describe('tests and posture', () => {
  const NOTICE = 'The student has not accepted the new text, so tests and posture were not saved.'
  const next = { nextDate: null, fatGoal: null }
  const physical = { tests: { situps: { reps: 30 } }, posture: { head: { devs: {} } } }
  const done = over => recOf({ concludedAt: 9, updatedAt: 9, _rev: 3, ...over })
  // As the server: with no consent they are refused before anything else is looked at.
  const consentGone = () => {
    for (const [f, concludedAt] of [[api.saveAssessment, null], [api.concludeAssessment, 9]]) f.mockImplementation(async (sid, aid, content, rev) => {
      if ('tests' in content || 'posture' in content) throw refused(400, { code: 'consent-tests' })
      return { assessment: recOf({ ...content, _rev: rev + 1, concludedAt }) }
    })
  }
  const lost = f => f.mockRejectedValueOnce(new Error('lost'))
  const typeWaist = async () => { type(field('Waist'), '80'); await wait(800) }

  it('a draft read without them never sends them, even once the server has them', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf(next)))
    await open()
    api.saveAssessment.mockImplementation(async (s, a, content, rev) => ({ assessment: recOf({ ...content, ...physical, _rev: rev + 1 }) }))
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, ...physical })))
    await typeWaist()
    type(field('Hips'), '95'); await wait(800)
    expect(saves()).toHaveLength(2)
    for (const call of saves()) expect(Object.keys(call[2])).toEqual(['date', 'profile', 'values', 'note', 'nextDate', 'fatGoal'])
  })

  it('consent gone: the save goes again without them, the weight typed is kept and it is said', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, ...physical })))
    consentGone()
    await open()
    type(field('Weight'), '80'); await wait(800); await wait(800)
    expect(saves()[0][2]).toMatchObject(physical)
    expect(saves()[1].slice(2)).toEqual([{ date: '2026-12-20', profile: recOf().profile, values: { weightKg: 80 }, note: '', ...next }, 1])
    expect(toast.mock.calls).toEqual([[NOTICE]])
    expect(field('Weight').value).toBe('80')
    expect(host.querySelector('[role="alert"]')).toBeNull()
    type(field('Waist'), '70'); await wait(800)
    expect(saves().at(-1)[2]).not.toHaveProperty('tests')
  })

  it('consent gone: the date alone is still saved', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, ...physical })))
    consentGone()
    await open()
    type(field('Date'), '2026-12-10')
    await leave(field('Date')); await wait(800)
    expect(toast.mock.calls).toEqual([[NOTICE]])
    expect(errorOf(field('Date'))).toBeNull()
    expect(field('Date').value).toBe('2026-12-10')
    for (const call of saves().slice(1)) {
      expect(call[2].date).toBe('2026-12-10')
      expect(call[2]).not.toHaveProperty('tests')
      expect(call[2]).not.toHaveProperty('posture')
    }
    expect(saves().length).toBeGreaterThan(1)
  })

  it.each(['nothing', 'Waist', 'Date'])('consent gone: Conclude with %s to send concludes nothing on that tap', async what => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, ...physical, values: { hips: 95 } })))
    consentGone()
    await open()
    if (what === 'Waist') type(field('Waist'), '80')
    if (what === 'Date') { act(() => field('Date').focus()); type(field('Date'), '2026-12-10') }
    await press('Conclude')
    expect(toast).toHaveBeenLastCalledWith(NOTICE)
    for (const call of api.concludeAssessment.mock.calls) expect(call[2]).toHaveProperty('tests')
    expect(host.querySelector('fieldset').disabled).toBe(false)
    await wait(800)
    await press('Conclude')
    expect(api.concludeAssessment.mock.calls.at(-1)[2]).not.toHaveProperty('tests')
    if (what === 'Waist') expect(api.concludeAssessment.mock.calls.at(-1)[2].values).toEqual({ waist: 80, hips: 95 })
    expect(host.textContent).toContain('Assessed on')
  })

  it.each([['with them', physical, physical], ['given since', {}, physical], ['gone since', physical, {}]])('a save whose answer was lost is not a conflict, consent %s', async (_, before, after) => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, ...before })))
    await open()
    lost(api.saveAssessment)
    await typeWaist()
    if (after !== physical) consentGone()
    // The resend, and with consent gone the one without the two parts, finds what the lost one stored.
    const usual = api.saveAssessment.getMockImplementation()
    api.saveAssessment.mockImplementation(async (s, a, content, rev) => {
      if (after !== physical && 'tests' in content) return usual(s, a, content, rev)
      if (rev === 1) throw conflict(recOf({ ...next, ...after, values: { waist: 80 }, _rev: 2 }))
      return usual(s, a, content, rev)
    })
    await press('Try again'); await wait(800)
    expect(host.textContent).not.toContain('changed somewhere else')
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(saves().at(-1)[2].values).toEqual({ waist: 80 })
  })

  it('a date past the next assessment, its answer lost, is not a conflict', async () => {
    const kept = { ...physical, fatGoal: null }
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...kept, nextDate: '2026-12-22' })))
    await open()
    lost(api.saveAssessment).mockRejectedValueOnce(conflict(recOf({ ...kept, date: '2026-12-25', nextDate: null, _rev: 2 })))
    type(field('Date'), '2026-12-25')
    await leave(field('Date'))
    await press('Try again')
    expect(saves().map(c => c[2].nextDate)).toEqual([null, null])
    expect(host.textContent).not.toContain('changed somewhere else')
    expect(errorOf(field('Date'))).toBeNull()
  })

  it('moving the date past the next assessment marks it, and Conclude opens the section on it', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, tests: {}, posture: {}, values: { waist: 80 }, nextDate: '2026-12-22' })))
    await open()
    const section = field('Next assessment').closest('details')
    section.open = false
    act(() => field('Date').focus()); type(field('Date'), '2026-12-25')
    await press('Conclude')
    expect(api.concludeAssessment).not.toHaveBeenCalled()
    expect(errorOf(field('Next assessment'))).toBe('Before the date of this assessment. Not saved.')
    expect(section.open).toBe(true)
    expect(document.activeElement).toBe(field('Next assessment'))
  })

  it('a posture note with no state is marked, and Conclude opens the section on it', async () => {
    const posture = { feet: { note: 'left arch' } }
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, tests: {}, posture, values: { waist: 80 } })))
    await open()
    const note = host.querySelector('textarea[aria-label="Feet: note"]')
    note.closest('details').open = false
    await press('Conclude')
    expect(api.concludeAssessment).not.toHaveBeenCalled()
    expect(note.closest('details').open).toBe(true)
    expect(document.activeElement).toBe(note)
  })

  const LOCKED = 'Tests and posture need the student to accept the new text in My trainer.'
  const noteOf = name => host.querySelector(`textarea[aria-label="${name}: analysis"]`)

  it.each([
    ['a reach without the zero of the box', () => type(field('Sit and reach'), '30'), 'Sit and reach'],
    ['an analysis without a result', () => type(noteOf('Push-ups'), 'tired'), 'Push-ups'],
  ])('%s is marked, and Conclude opens the section on it', async (_, fill, label) => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, tests: {}, posture: {}, values: { waist: 80 } })))
    await open()
    fill()
    const section = field(label).closest('details')
    expect(section.querySelector('summary').textContent).toContain('Incomplete or out of range')
    section.open = false
    await press('Conclude')
    expect(api.concludeAssessment).not.toHaveBeenCalled()
    expect(section.open).toBe(true)
    expect(document.activeElement).toBe(field(label))
  })

  it('offers the own tests of the other assessments, in the draft and in a correction', async () => {
    const other = { id: 'a0', date: '2026-10-01', concludedAt: 5, ...next, tests: { custom: [{ name: 'Plank', unit: 's', value: 60 }] }, posture: {} }
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, ...physical }), recOf(other)))
    await open()
    await press('Plank (s)')
    type(field('Value'), '70'); await wait(800)
    expect(saves().at(-1)[2].tests.custom).toEqual([{ name: 'Plank', unit: 's', value: 70 }])
    await press('Conclude')
    await press('Correct')
    expect(button('Plank (s)')).toBeUndefined()
    await press('Remove')
    expect(button('Plank (s)')).toBeTruthy()
  })

  it('locked, it says what is missing; with an older server, nothing', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf(next)))
    await open()
    expect(host.textContent).toContain(LOCKED)
    expect(field('Sit and reach')).toBeUndefined()
    api.listStudentAssessments.mockResolvedValue(listed(recOf()))
    await act(async () => go('/students/b')); await tick()
    await act(async () => go('/students/b/assessments/a1')); await tick()
    expect(field('Waist')).toBeTruthy()
    expect(host.textContent).not.toContain(LOCKED)
  })

  it.each([
    ['without them, over the buttons', next, true],
    ['with them, empty, not', { ...next, tests: {}, posture: {} }, false],
    ['of an older server, not', {}, false],
  ])('a concluded one says that tests and posture are not shown: %s', async (_, parts, said) => {
    api.listStudentAssessments.mockResolvedValue(listed(done(parts)))
    await open()
    expect(button('Correct')).toBeTruthy()
    expect(host.textContent.includes(LOCKED)).toBe(said)
    if (said) expect(host.textContent.indexOf(LOCKED)).toBeLessThan(host.textContent.indexOf('Correct'))
  })

  it('consent gone while it is open: one message, where the tests were', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, ...physical })))
    consentGone()
    await open()
    await typeWaist()
    expect(host.textContent).toContain(NOTICE)
    expect(host.textContent).not.toContain(LOCKED)
  })

  it('one with tests alone is concluded and corrected', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, ...physical, posture: {} })))
    await open()
    await press('Conclude')
    expect(api.concludeAssessment.mock.calls[0][2].tests).toEqual(physical.tests)
    await press('Correct')
    type(field('Birth date'), '1991-05-03')
    await press('Save')
    expect(saves()[0][2]).toMatchObject({ profile: { birthDate: '1991-05-03' }, tests: physical.tests, posture: {} })
  })

  it('with the parts there and all empty, it is still said here', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, tests: {}, posture: {} })))
    await open()
    await press('Conclude')
    expect(toast).toHaveBeenCalledWith('Fill in at least one item')
    expect(api.concludeAssessment).not.toHaveBeenCalled()
  })

  it('locked, the server says whether there is something in it', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(recOf(next)))
    api.concludeAssessment.mockRejectedValueOnce(refused(400, { code: 'no-values' }))
    await open()
    await press('Conclude')
    expect(toast).toHaveBeenLastCalledWith('Fill in at least one item')
    await press('Conclude')
    await press('Correct')
    type(field('Birth date'), '1991-05-03')
    await press('Save')
    expect(saves()).toHaveLength(1)
    expect(saves()[0][2]).not.toHaveProperty('tests')
  })

  it('a next assessment the server refuses is an invalid date', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(done({ ...next, values: { waist: 80 } })))
    api.saveAssessment.mockRejectedValueOnce(refused(400, { code: 'bad-next-date' }))
    await open()
    await press('Correct')
    type(field('Waist'), '90')
    await press('Save')
    expect(toast).toHaveBeenLastCalledWith('Choose a valid date')
  })

  it('consent gone: the correction is not saved on that tap, keeps what was typed and loses the two parts', async () => {
    api.listStudentAssessments.mockResolvedValue(listed(done({ ...next, ...physical, values: { waist: 80 } })))
    consentGone()
    await open()
    await press('Correct')
    type(field('Waist'), '90')
    await press('Save')
    expect(toast.mock.calls).toEqual([[NOTICE]])
    expect(saves()).toHaveLength(1)
    expect(field('Waist').value).toBe('90')
    // Put back as it was, there is nothing left to send, and a new correction starts without them.
    type(field('Waist'), '80')
    await press('Save')
    expect(saves()).toHaveLength(1)
    expect(corrections.size).toBe(0)
    await press('Correct')
    type(field('Waist'), '91')
    await press('Save')
    expect(saves()).toHaveLength(2)
    expect(saves()[1][2]).toMatchObject({ values: { waist: 91 }, ...next })
    expect(saves()[1][2]).not.toHaveProperty('tests')
  })

  describe('a correction left and opened again while its save is out', () => {
    const at = async path => { await act(async () => go(path)); await tick() }
    // → the answer of the save sent before leaving
    const leaveWithSaveOut = async () => {
      const out = deferred()
      api.listStudentAssessments.mockResolvedValue(listed(done({ ...next, ...physical, values: { waist: 80 } })))
      api.saveAssessment.mockReturnValueOnce(out.promise)
      await open()
      await press('Correct')
      type(field('Waist'), '90')
      await press('Save')
      await at('/students/b')
      await at('/students/b/assessments/a1')
      return out
    }
    const answer = async (out, e) => { await act(async () => out.reject(e)); await tick() }
    const noConsent = () => refused(400, { code: 'consent-tests' })

    it('consent gone: the next Save takes the two parts out, and the one after goes through', async () => {
      const out = await leaveWithSaveOut()
      consentGone()
      await answer(out, noConsent())
      await press('Save')
      expect(field('Waist').value).toBe('90')
      await press('Save')
      expect(saves()).toHaveLength(3)
      expect(saves()[2][2]).toMatchObject({ values: { waist: 90 } })
      expect(saves()[2][2]).not.toHaveProperty('tests')
      expect(corrections.size).toBe(0)
    })

    it('consent gone: what was typed since is kept, on the page and for the next visit', async () => {
      const out = await leaveWithSaveOut()
      type(field('Hips'), '95')
      await answer(out, noConsent())
      expect(corrections.get(KEY).content).toMatchObject({ values: { waist: 90, hips: 95 } })
      expect(corrections.get(KEY).content).not.toHaveProperty('tests')
      await at('/students/b')
      await at('/students/b/assessments/a1')
      expect(field('Hips').value).toBe('95')
    })

    it('consent gone and given again: a Save that goes through closes the correction', async () => {
      const out = await leaveWithSaveOut()
      await answer(out, noConsent())
      api.saveAssessment.mockImplementation(async (s, a, content, rev) => ({ assessment: done({ ...content, _rev: rev + 1 }) }))
      await press('Save')
      expect(host.querySelector('input')).toBeNull()
      expect(corrections.size).toBe(0)
    })

    it('a conflict is shown by the next Save, with Reload', async () => {
      const out = await leaveWithSaveOut()
      const theirs = conflict(done({ ...next, ...physical, values: { waist: 70 }, _rev: 5 }))
      const second = deferred()
      api.saveAssessment.mockReturnValueOnce(second.promise)
      await press('Save')
      await answer(out, theirs)   // the old page's, with the new one's still out
      await answer(second, theirs)
      expect(button('Reload')).toBeTruthy()
      expect(field('Waist').value).toBe('90')
    })

    it('a conflict does not mark a correction begun since from a newer record', async () => {
      const out = await leaveWithSaveOut()
      api.listStudentAssessments.mockResolvedValue(listed(done({ ...next, ...physical, values: { waist: 70 }, _rev: 5 })))
      await press('Cancel')
      await at('/students/b')
      await at('/students/b/assessments/a1')
      await press('Correct')
      type(field('Waist'), '71')
      await answer(out, conflict(done({ values: { waist: 70 }, _rev: 5 })))
      expect(corrections.get(KEY)).not.toHaveProperty('conflict')
      expect(corrections.get(KEY).content.values.waist).toBe(71)
    })
  })

  it.each(['on the page', 'after leaving it'])('consent gone and the new date taken: both are said, %s', async where => {
    useUI.setState({ toast: useUI.getInitialState().toast, toastMsg: '' })
    api.listStudentAssessments.mockResolvedValue(listed(recOf({ ...next, ...physical })))
    api.saveAssessment.mockImplementation(async (s, a, content, rev) => {
      if ('tests' in content) throw refused(400, { code: 'consent-tests' })
      if (content.date !== '2026-12-20') throw refused(400, { code: 'date-taken' })
      return { assessment: recOf({ ...content, _rev: rev + 1 }) }
    })
    await open()
    type(field('Date'), '2026-12-10')
    if (where === 'on the page') await leave(field('Date'))
    else { await act(async () => go('/students/b')); await tick() }
    expect(useUI.getState().toastMsg).toBe(`${NOTICE} There is already an assessment on this date.`)
    if (where !== 'on the page') return
    await wait(10000)   // the toast is long gone
    expect(useUI.getState().toastMsg).toBe('')
    expect(host.textContent).toContain(NOTICE)
  })

  it.each([['given', {}, physical], ['gone', physical, {}]])('a correction whose answer was lost, consent %s since, is not a conflict', async (what, before, after) => {
    api.listStudentAssessments.mockResolvedValue(listed(done({ ...next, ...before, values: { waist: 80 } })))
    await open()
    await press('Correct')
    type(field('Waist'), '90')
    lost(api.saveAssessment)
    await press('Save')
    api.saveAssessment.mockImplementation(async (s, a, content, rev) => {
      if (what === 'gone' && 'tests' in content) throw refused(400, { code: 'consent-tests' })
      if (rev === 3) throw conflict(done({ ...next, ...after, values: { waist: 90 }, _rev: 4 }))
      return { assessment: done({ ...content, _rev: rev + 1 }) }
    })
    if (what === 'gone') await press('Save')
    type(field('Waist'), '95')
    await press('Save')
    expect(toast).not.toHaveBeenCalledWith('The assessment changed somewhere else')
    expect(saves().at(-1)[3]).toBe(4)
    expect(host.textContent).toContain('Waist95 cm')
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

describe('a concluded one', () => {
  const done = over => recOf({ values: { waist: 80 }, concludedAt: 9, updatedAt: 9, _rev: 3, ...over })
  const back = async () => { act(() => host.querySelector('.iconbtn').click()); await tick() }
  const reading = () => host.querySelector('input') === null && host.textContent.includes('Assessed on')
  const correct = async () => { await press('Correct') }
  beforeEach(() => {
    api.listStudentAssessments.mockResolvedValue(listed(done()))
    api.saveAssessment.mockImplementation(async (sid, aid, content, rev) => ({ assessment: done({ ...content, _rev: rev + 1, updatedAt: 20 }) }))
  })

  it('opens to be read, with Correct, the PDF and Delete', async () => {
    await open()
    expect(reading()).toBe(true)
    expect(host.textContent).toContain('Waist80 cm')
    for (const name of ['Correct', 'Create PDF', 'Delete']) expect(button(name)).toBeTruthy()
    expect(button('Save')).toBeUndefined()
  })

  it('typing in the correction calls nothing; Save sends it once, with the revision', async () => {
    await open()
    await correct()
    type(field('Waist'), '90')
    await wait(5000)
    expect(saves()).toEqual([])
    act(() => { button('Save').click(); button('Save').click() }); await tick()
    expect(saves()).toEqual([['b', 'a1', { date: '2026-12-20', profile: { sex: 'f', birthDate: '1990-05-03', heightCm: 165 }, values: { waist: 90 }, note: '' }, 3]])
    expect(reading()).toBe(true)
    expect(host.textContent).toContain('Waist90 cm')
    expect(host.textContent).toContain('Last changed')
  })

  it('Save with nothing changed sends nothing', async () => {
    await open()
    await correct()
    await press('Save')
    expect(saves()).toEqual([])
    expect(reading()).toBe(true)
  })

  it('Cancel goes back to what was saved, and the PDF is of that', async () => {
    await open()
    await correct()
    type(field('Waist'), '99')
    await press('Cancel')
    expect(reading()).toBe(true)
    expect(host.textContent).toContain('Waist80 cm')
    await press('Create PDF')
    const [html, name] = paper.printDocument.mock.calls[0]
    expect(html).toContain('80 cm')
    expect(html).not.toContain('99 cm')
    expect(html).toContain('<b>Bia</b>')
    expect(name).toBe('Physical assessment')
    await correct()
    expect(field('Waist').value).toBe('80')
    expect(saves()).toEqual([])
  })

  it('a date typed and not left is dropped by Cancel, without opening the correction again', async () => {
    await open()
    await correct()
    type(field('Date'), '2026-12-10')
    await press('Cancel')
    expect(reading()).toBe(true)
    expect(saves()).toEqual([])
  })

  it('Save takes a date still in the field', async () => {
    await open()
    await correct()
    act(() => field('Date').focus())
    type(field('Date'), '2026-12-10')
    await press('Save')
    expect(saves().map(c => c[2].date)).toEqual(['2026-12-10'])
  })

  it('a date still in the field that drops the birth date is marked before anything is sent', async () => {
    await open()
    await correct()
    act(() => field('Date').focus())
    type(field('Date'), '1985-01-01')
    await press('Save')
    expect(toast).toHaveBeenCalledWith('Correct the marked fields first.')
    expect(saves()).toEqual([])
  })

  it('a marked field or no measure does not save', async () => {
    await open()
    await correct()
    type(field('Waist'), '900')
    await press('Save')
    expect(toast).toHaveBeenLastCalledWith('Correct the marked fields first.')
    expect(document.activeElement).toBe(field('Waist'))
    type(field('Waist'), '')
    await press('Save')
    expect(toast).toHaveBeenLastCalledWith('Fill in at least one item')
    expect(saves()).toEqual([])
  })

  const theirs = () => done({ values: { waist: 70 }, _rev: 5 })
  const inConflict = async () => {
    api.saveAssessment.mockRejectedValue(conflict(theirs()))
    await open()
    await correct()
    type(field('Waist'), '90')
    await press('Save')
  }

  it('a conflict says so and keeps what was typed until Reload, which shows what the server has', async () => {
    await inConflict()
    expect(toast).toHaveBeenCalledWith('The assessment changed somewhere else')
    expect(host.querySelector('[role="alert"]').textContent).toContain('The assessment changed somewhere else')
    expect(field('Waist').value).toBe('90')
    type(field('Hips'), '95')
    expect(button('Save').disabled).toBe(true)
    api.listStudentAssessments.mockResolvedValue(listed(theirs()))
    await press('Reload')
    expect(saves()).toHaveLength(1)
    expect(corrections.size).toBe(0)
    expect(reading()).toBe(true)
    expect(host.textContent).toContain('Waist70 cm')
    await correct()
    expect(field('Waist').value).toBe('70')
    expect(host.querySelector('[role="alert"]')).toBeNull()
    api.saveAssessment.mockClear()
    type(field('Waist'), '71')
    await press('Save')
    expect(saves().map(c => c[3])).toEqual([5])
  })

  it('a Reload that cannot read keeps the correction', async () => {
    await inConflict()
    api.listStudentAssessments.mockRejectedValue(new Error('offline'))
    await press('Reload')
    expect(toast).toHaveBeenLastCalledWith('Could not load')
    expect(field('Waist').value).toBe('90')
    expect(corrections.size).toBe(1)
  })

  it('a Reload answered after Cancel does not drop the correction begun since', async () => {
    const out = deferred()
    await inConflict()
    api.listStudentAssessments.mockReturnValue(out.promise)
    await press('Reload')
    await press('Cancel')
    await correct()
    type(field('Waist'), '71')
    await act(async () => out.resolve(listed(theirs()))); await tick()
    expect(field('Waist').value).toBe('71')
    expect(corrections.get(KEY).content.values.waist).toBe(71)
  })

  it('a correction in conflict is still so on coming back to the page', async () => {
    await inConflict()
    await leaveAndReturn()
    expect(field('Waist').value).toBe('90')
    expect(host.querySelector('[role="alert"]').textContent).toContain('The assessment changed somewhere else')
    expect(button('Save').disabled).toBe(true)
  })

  it('Cancel after a conflict shows what the server has', async () => {
    await inConflict()
    api.listStudentAssessments.mockResolvedValue(listed(theirs()))
    await press('Cancel')
    expect(host.textContent).toContain('Waist70 cm')
  })

  it.each([['the same', '90', [3, 3]], ['changed since', '95', [3, 3, 4]]])('a save whose answer was lost, sent again %s, is not a conflict', async (what, again, revs) => {
    const kept = done({ values: { waist: 90 }, _rev: 4 })
    api.saveAssessment.mockRejectedValueOnce(new Error('lost')).mockRejectedValueOnce(conflict(kept))
    await open()
    await correct()
    type(field('Waist'), '90')
    await press('Save')
    expect(toast).toHaveBeenLastCalledWith('Could not save. Try again.')
    type(field('Waist'), again)
    await press('Save')
    expect(saves().map(c => c[3])).toEqual(revs)
    expect(reading()).toBe(true)
    expect(host.textContent).toContain(`Waist${again} cm`)
    // What was lost is settled: Save with nothing changed sends nothing again.
    await correct()
    await press('Save')
    expect(saves()).toHaveLength(revs.length)
  })

  it('one refused keeps what was typed', async () => {
    api.saveAssessment.mockRejectedValueOnce(refused(400, { code: 'date-taken' }))
    await open()
    await correct()
    type(field('Waist'), '90')
    await press('Save')
    expect(toast).toHaveBeenCalledWith('There is already an assessment on this date.')
    expect(field('Waist').value).toBe('90')
    expect(host.querySelector('fieldset').disabled).toBe(false)
  })

  it('one gone meanwhile goes back to the student', async () => {
    api.saveAssessment.mockRejectedValue(missing())
    await open()
    await correct()
    type(field('Waist'), '90')
    api.listStudentAssessments.mockResolvedValue(listed())
    await press('Save')
    expect(toast.mock.calls).toEqual([['This assessment is no longer available.']])
    expect(host.textContent).toContain('the summary')
    expect(corrections.size).toBe(0)
    expect(unloadAsks()).toBe(false)
  })

  it.each([['deleted', () => api.listStudentAssessments.mockResolvedValue(listed())],
    ['with the share off', () => api.listStudentAssessments.mockResolvedValue({ shared: false, assessments: [] })],
    ['with the link ended', () => people.listStudents.mockResolvedValue([])]])('come back to %s, the kept correction is dropped', async (what, change) => {
    await open()
    await correct()
    type(field('Waist'), '90')
    await goTo('/students/b')
    change()
    await goTo('/students/b/assessments/a1')
    expect(toast.mock.calls).toEqual([['This assessment is no longer available.']])
    expect(corrections.size).toBe(0)
    expect(unloadAsks()).toBe(false)
  })

  it('gone after a conflict, a date still in its field does not bring the correction back', async () => {
    await inConflict()
    act(() => field('Date').focus())
    type(field('Date'), '2026-12-10')
    api.listStudentAssessments.mockResolvedValue(listed())
    await press('Reload')
    expect(toast).toHaveBeenLastCalledWith('This assessment is no longer available.')
    expect(host.textContent).toContain('the summary')
    expect(corrections.size).toBe(0)
  })

  it('a 404 with the list out of reach keeps what was typed', async () => {
    api.saveAssessment.mockRejectedValue(missing())
    await open()
    await correct()
    type(field('Waist'), '90')
    api.listStudentAssessments.mockRejectedValue(new Error('offline'))
    await press('Save')
    expect(toast).toHaveBeenLastCalledWith('Could not save. Try again.')
    expect(field('Waist').value).toBe('90')
  })

  it('the back arrow asks before dropping a change', async () => {
    await open()
    await correct()
    type(field('Waist'), '90')
    expect(host.querySelector('.iconbtn').dataset.back).toBe('')   // no swipe preview of a page it may not go to
    await back()
    expect(host.textContent).toContain('Discard changes?')
    await press('Cancel', host)   // the question's own: the last Cancel on screen
    expect(field('Waist').value).toBe('90')
    await back()
    await press('Discard')
    expect(host.textContent).toContain('the summary')
    expect(saves()).toEqual([])
  })

  it('the back arrow with nothing changed just leaves', async () => {
    await open()
    await correct()
    expect(host.querySelector('.iconbtn').dataset.back).toBe('/students/b')
    await back()
    expect(host.textContent).toContain('the summary')
  })

  const goTo = async path => { await act(async () => go(path)); await tick() }
  const leaveAndReturn = async () => {
    await goTo('/students/b')   // the tab bar, or the system back
    await goTo('/students/b/assessments/a1')
  }
  const unloadAsks = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented }

  it('leaving by another way than the arrow keeps the correction, and sends nothing', async () => {
    await open()
    await correct()
    type(field('Waist'), '90')
    act(() => field('Date').focus())
    type(field('Date'), '2026-12-10')
    await leaveAndReturn()
    expect(field('Waist').value).toBe('90')
    expect(field('Date').value).toBe('2026-12-10')
    await wait(5000)
    expect(saves()).toEqual([])
  })

  it('a correction come back to keeps its revision: a record changed meanwhile is not overwritten', async () => {
    api.saveAssessment.mockRejectedValue(conflict(done({ values: { waist: 70 }, _rev: 5 })))
    await open()
    await correct()
    type(field('Waist'), '90')
    await goTo('/students/b')
    api.listStudentAssessments.mockResolvedValue(listed(done({ values: { waist: 70 }, _rev: 5 })))
    await goTo('/students/b/assessments/a1')
    await press('Save')
    expect(saves().map(c => c[3])).toEqual([3])
    expect(toast).toHaveBeenCalledWith('The assessment changed somewhere else')
    expect(field('Waist').value).toBe('90')
    await press('Reload')
    expect(host.textContent).toContain('Waist70 cm')
  })

  it.each(['Save', 'Cancel', 'Discard'])('%s ends the correction for good', async how => {
    await open()
    await correct()
    type(field('Waist'), '90')
    if (how === 'Discard') { await back(); await press('Discard'); await goTo('/students/b/assessments/a1') } else { await press(how); await leaveAndReturn() }
    expect(reading()).toBe(true)
    expect(corrections.size).toBe(0)
  })

  it('a save still out when the page is left and opened again does not take what is typed there', async () => {
    const out = deferred()
    api.saveAssessment.mockReturnValueOnce(out.promise).mockRejectedValueOnce(conflict(done({ values: { waist: 90 }, _rev: 4 })))
    await open()
    await correct()
    type(field('Waist'), '90')
    await press('Save')
    await leaveAndReturn()
    type(field('Waist'), '95')
    await act(async () => out.resolve({ assessment: done({ values: { waist: 90 }, _rev: 4 }) })); await tick()
    expect(corrections.size).toBe(1)
    await press('Save')
    expect(saves().map(c => c[3])).toEqual([3, 3, 4])
    expect(host.textContent).toContain('Waist95 cm')
  })

  it('a resend whose answer is lost too is still not a conflict', async () => {
    const kept = done({ values: { waist: 90 }, _rev: 4 })
    api.saveAssessment.mockRejectedValueOnce(new Error('lost'))
      .mockRejectedValueOnce(conflict(kept)).mockRejectedValueOnce(new Error('lost'))
      .mockRejectedValueOnce(conflict(kept))
    await open()
    await correct()
    type(field('Waist'), '90')
    await press('Save')
    type(field('Waist'), '95')
    await press('Save')
    await press('Save')
    expect(toast).not.toHaveBeenCalledWith('The assessment changed somewhere else')
    expect(saves().map(c => c[3])).toEqual([3, 3, 4, 3, 4])
    expect(host.textContent).toContain('Waist95 cm')
  })

  it('a conflict at the revision just sent is not sent again', async () => {
    api.saveAssessment.mockRejectedValueOnce(new Error('lost')).mockRejectedValueOnce(conflict(done({ values: { waist: 90 } })))
    await open()
    await correct()
    type(field('Waist'), '90')
    await press('Save')
    type(field('Waist'), '95')
    await press('Save')
    expect(saves()).toHaveLength(2)
    expect(toast).toHaveBeenLastCalledWith('The assessment changed somewhere else')
  })

  it('Cancel after a lost answer reads the record again', async () => {
    api.saveAssessment.mockRejectedValueOnce(new Error('lost'))
    await open()
    await correct()
    type(field('Waist'), '90')
    await press('Save')
    api.listStudentAssessments.mockResolvedValue(listed(done({ values: { waist: 90 }, _rev: 4 })))
    await press('Cancel')
    expect(host.textContent).toContain('Waist90 cm')
  })

  it('the back arrow does nothing while a save is out', async () => {
    api.saveAssessment.mockReturnValue(deferred().promise)
    await open()
    await correct()
    type(field('Waist'), '90')
    await press('Save')
    await back()
    expect(host.textContent).not.toContain('Discard changes?')
    expect(field('Waist').value).toBe('90')
  })

  it('closing the tab asks only while a correction has a change', async () => {
    await open()
    await correct()
    expect(unloadAsks()).toBe(false)
    type(field('Waist'), '90')
    expect(unloadAsks()).toBe(true)
    await press('Cancel')
    expect(unloadAsks()).toBe(false)
  })

  describe('opened from Body', () => {
    const fromBody = () => open(['/students/b', '/students/b/body?tab=advanced', { pathname: '/students/b/assessments/a1', state: { from: '/students/b/body' } }])
    const atBody = () => host.textContent.includes('the body ?tab=advanced')

    it('the arrow goes back there, on its tab', async () => {
      await fromBody()
      expect(host.querySelector('.iconbtn').dataset.back).toBe('/students/b/body')
      await back()
      expect(atBody()).toBe(true)
    })

    it('Discard does too, once the question has left the history; Cancel keeps the correction', async () => {
      await fromBody()
      await correct()
      type(field('Waist'), '90')
      expect(host.querySelector('.iconbtn').dataset.back).toBe('')
      await back()
      await press('Cancel', host)
      expect(field('Waist').value).toBe('90')
      await back()
      const rewind = vi.spyOn(history, 'go').mockImplementation(() => {})   // on its way
      await press('Discard')
      expect(rewind).toHaveBeenCalledWith(-1)
      expect(corrections.size).toBe(0)
      expect(atBody()).toBe(false)
      rewind.mockRestore()
      act(() => { window.dispatchEvent(new Event('popstate')) }); await tick()
      expect(atBody()).toBe(true)
    })

    it('leaving another way keeps the correction', async () => {
      await fromBody()
      await correct()
      type(field('Waist'), '90')
      await act(async () => go(-1)); await tick()
      expect(atBody()).toBe(true)
      expect(corrections.get(KEY).content.values.waist).toBe(90)
    })

    it.each([['a concluded one', () => done()], ['a draft', () => recOf()]])('deleting %s goes back there', async (_, record) => {
      api.listStudentAssessments.mockResolvedValue(listed(record()))
      await fromBody()
      await press('Delete'); await press('Delete')
      expect(api.deleteStudentAssessment).toHaveBeenCalled()
      expect(atBody()).toBe(true)
    })

    it('a delete answered after the page was left moves nothing', async () => {
      const out = deferred()
      api.deleteStudentAssessment.mockReturnValueOnce(out.promise)
      await fromBody()
      await press('Delete'); await press('Delete')
      await act(async () => go(-1)); await tick()
      await act(async () => out.resolve({ ok: true })); await tick()
      expect(atBody()).toBe(true)
    })
  })

  it('Delete asks, naming the student as losing it too, then goes back to them', async () => {
    await open()
    await press('Delete')
    expect(host.textContent).toContain('It is deleted for good, for the student too.')
    expect(api.deleteStudentAssessment).not.toHaveBeenCalled()
    await press('Delete')
    expect(api.deleteStudentAssessment).toHaveBeenCalledWith('b', 'a1')
    expect(host.textContent).toContain('the summary')
  })

  it('a delete that fails says so and stays on the reading', async () => {
    api.deleteStudentAssessment.mockRejectedValue(new Error('offline'))
    await open()
    await press('Delete')
    await press('Delete')
    expect(toast).toHaveBeenCalledWith('Could not delete. Try again.')
    expect(reading()).toBe(true)
    expect(assessmentDrafts.has(KEY)).toBe(false)
  })
})
