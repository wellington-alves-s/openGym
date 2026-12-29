// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

const made = vi.hoisted(() => ({}))
const api = vi.hoisted(() => ({ listStudentAssessments: vi.fn(), saveAssessment: vi.fn() }))
vi.mock('./assessments-api.js', () => api)
vi.mock('./diet-draft.js', () => ({ createDietDrafts: opts => Object.assign(made, opts) }))
await import('./assessment-draft.js')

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

  it('sends the valid content only', async () => {
    api.saveAssessment.mockResolvedValue({ assessment: rec({ _rev: 5 }) })
    expect(await made.save('b/a1', { ...content, values: { waist: 80, weightKg: 8 } }, 4)).toEqual({ rev: 5 })
    expect(api.saveAssessment).toHaveBeenCalledWith('b', 'a1', content, 4)
  })
})
