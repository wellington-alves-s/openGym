// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

const made = vi.hoisted(() => ({}))
const api = vi.hoisted(() => ({ listStudentAssessments: vi.fn(), saveAssessment: vi.fn() }))
vi.mock('./assessments-api.js', () => api)
vi.mock('./diet-draft.js', () => ({ createDietDrafts: opts => Object.assign(made, opts) }))
const { corrections, lastWeights, settled } = await import('./assessment-draft.js')
const { useStore } = await import('../store/useStore.js')

const rec = over => ({ id: 'a1', date: '2026-12-20', profile: { heightCm: 165 }, values: { waist: 80 }, note: 'x', concludedAt: null, _rev: 4, ...over })
const content = { date: '2026-12-20', profile: { heightCm: 165 }, values: { waist: 80 }, note: 'x' }

describe('the session of a physical assessment', () => {
  afterEach(() => { for (const f of Object.values(api)) f.mockReset() })

  it('holds what the server has of a draft, and nothing of a concluded one', () => {
    expect(made.held({ data: { assessment: rec() } })).toEqual({ plan: content, rev: 4 })
    expect(made.held({ data: { assessment: rec({ concludedAt: 9 }) } })).toBeNull()
    expect(made.held({ data: {} })).toBeNull()
  })

  it('opens a draft only', async () => {
    api.listStudentAssessments.mockResolvedValue({ shared: true, assessments: [rec()] })
    expect(await made.load('b/a1')).toEqual({ plan: content, rev: 4 })
    await expect(made.load('b/a2')).rejects.toThrow()
    api.listStudentAssessments.mockResolvedValue({ shared: true, assessments: [rec({ concludedAt: 9 })] })
    await expect(made.load('b/a1')).rejects.toThrow()
    api.listStudentAssessments.mockResolvedValue({ shared: false, assessments: [] })
    await expect(made.load('b/a1')).rejects.toThrow()
  })

  it('marks what may be stored all the same, not what was refused', async () => {
    const refused = status => Promise.reject(Object.assign(new Error('x'), { status }))
    for (const status of [400, 404]) await expect(settled(refused(status), content, false)).rejects.not.toHaveProperty('sent')
    for (const status of [undefined, 500]) await expect(settled(refused(status), content, false)).rejects.toHaveProperty('sent', content)
  })

  it('forgets the weights and the corrections of the students when the account changes', () => {
    useStore.setState({ user: { id: 't1' } })
    lastWeights.set('b', 80)
    corrections.set('b/a1', { from: content, content, lost: [] })
    useStore.setState({ user: { id: 't1', name: 'Renamed' } })
    expect(lastWeights.get('b')).toBe(80)
    useStore.setState({ user: { id: 't2' } })
    expect(lastWeights.size).toBe(0)
    expect(corrections.size).toBe(0)
  })

  const physical = { tests: { situps: { reps: 30 } }, posture: { head: { devs: { forward: true } } } }
  const next = { nextDate: '2027-03-01', fatGoal: 20 }

  it('opens with the newer parts the record has, and only those', async () => {
    api.listStudentAssessments.mockResolvedValue({ shared: true, assessments: [rec({ ...physical, ...next })] })
    expect((await made.load('b/a1')).plan).toEqual({ ...content, ...physical, ...next })
    api.listStudentAssessments.mockResolvedValue({ shared: true, assessments: [rec(next)] })
    expect(Object.keys((await made.load('b/a1')).plan)).toEqual([...Object.keys(content), 'nextDate', 'fatGoal'])
  })

  it('knows its own save in a 409 by the parts both have: consent may have come or gone since', async () => {
    const own = (theirs, sent) => made.same(made.held({ data: { assessment: rec(theirs) } }).plan, JSON.stringify(made.sent({ ...content, ...sent })))
    expect(own({ ...physical, ...next }, { ...physical, ...next })).toBe(true)
    expect(own({ ...physical, ...next }, next)).toBe(true)
    expect(own(next, { ...physical, ...next })).toBe(true)
    expect(own({ ...physical, tests: {}, ...next }, { ...physical, ...next })).toBe(false)
    expect(own({ ...next, values: { waist: 81 } }, next)).toBe(false)
    // The date went past the next assessment: null went out, and null is kept.
    expect(own({ ...physical, date: '2027-04-01', nextDate: null, fatGoal: 20 }, { ...physical, ...next, date: '2027-04-01' })).toBe(true)
    const theirs = rec({ ...physical, ...next })
    await expect(settled(Promise.reject(Object.assign(new Error('x'), { status: 409, data: { assessment: theirs } })), { ...content, ...next }, false)).resolves.toBe(theirs)
  })

  it('refused for want of consent, sends again without tests and posture unless the session is gone', async () => {
    const refusal = () => Object.assign(new Error('x'), { status: 400, data: { code: 'consent-tests' } })
    Object.assign(made, { has: vi.fn(() => true), change: vi.fn() })
    api.saveAssessment.mockRejectedValueOnce(refusal()).mockResolvedValue({ assessment: rec({ _rev: 5 }) })
    expect(await made.save('b/a1', { ...content, ...physical, ...next }, 4)).toEqual({ rev: 5 })
    expect(api.saveAssessment.mock.calls[1]).toEqual(['b', 'a1', { ...content, ...next }, 4])
    expect(made.change.mock.calls[0][1]({ ...content, ...physical })).toEqual(content)
    made.has.mockReturnValue(false)
    api.saveAssessment.mockClear().mockRejectedValueOnce(refusal())
    await expect(made.save('b/a1', { ...content, ...physical }, 4)).rejects.toThrow()
    expect(api.saveAssessment).toHaveBeenCalledTimes(1)
  })

  it('sends the valid content only', async () => {
    api.saveAssessment.mockResolvedValue({ assessment: rec({ _rev: 5 }) })
    expect(await made.save('b/a1', { ...content, values: { waist: 80, weightKg: 8 } }, 4)).toEqual({ rev: 5 })
    expect(api.saveAssessment).toHaveBeenCalledWith('b', 'a1', content, 4)
  })
})
