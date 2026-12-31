import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from './api.js'
import {
  concludeAssessment, createAssessment, deleteMyAssessment, deleteStudentAssessment, listStudentAssessments, myAssessments, saveAssessment,
} from './assessments-api.js'

vi.mock('./api.js', () => ({ api: vi.fn() }))

const content = { date: '2026-12-29', profile: { sex: 'm' }, values: { waist: 80 }, note: 'n', id: 'x', concludedAt: 1 }
const sent = { date: '2026-12-29', profile: { sex: 'm' }, values: { waist: 80 }, note: 'n' }
const last = () => {
  const [path, opts = {}] = api.mock.calls.at(-1)
  return { path, method: opts.method || 'GET', body: opts.body && JSON.parse(opts.body) }
}

beforeEach(() => api.mockReset().mockResolvedValue({ ok: true }))

describe('the trainer side', () => {
  it('lists, saying whether the student shares', async () => {
    api.mockResolvedValue({ shared: false })
    expect(await listStudentAssessments('a/b')).toEqual({ shared: false, assessments: [] })
    expect(last().path).toBe('/api/trainer/students/a%2Fb/assessments')
    api.mockResolvedValue({ shared: true, assessments: [1] })
    expect(await listStudentAssessments('s')).toEqual({ shared: true, assessments: [1] })
  })

  it('writes the content alone, with the revision after a first save', async () => {
    await createAssessment('s', content)
    expect(last()).toEqual({ path: '/api/trainer/students/s/assessments', method: 'POST', body: sent })
    await saveAssessment('s', 'a?', content, 3)
    expect(last()).toEqual({ path: '/api/trainer/students/s/assessments/a%3F', method: 'PUT', body: { ...sent, _rev: 3 } })
    await concludeAssessment('s', 'a', content, 4)
    expect(last()).toEqual({ path: '/api/trainer/students/s/assessments/a/conclude', method: 'POST', body: { ...sent, _rev: 4 } })
    await deleteStudentAssessment('s', 'a')
    expect(last()).toEqual({ path: '/api/trainer/students/s/assessments/a', method: 'DELETE', body: undefined })
  })

  it('writes the newer parts the content has, empty ones too, and no key it does not have', async () => {
    const parts = { tests: { situps: { reps: 30 } }, posture: {}, nextDate: null, fatGoal: 20 }
    await saveAssessment('s', 'a', { ...content, ...parts }, 3)
    expect(last().body).toEqual({ ...sent, ...parts, _rev: 3 })
    await concludeAssessment('s', 'a', { ...content, ...parts }, 3)
    expect(last().body).toEqual({ ...sent, ...parts, _rev: 3 })
    await saveAssessment('s', 'a', { ...content, nextDate: null, fatGoal: null }, 3)
    expect(last().body).toEqual({ ...sent, nextDate: null, fatGoal: null, _rev: 3 })
  })
})

describe('the student side', () => {
  it('lists and deletes their own', async () => {
    api.mockResolvedValue({ assessments: [] })
    expect(await myAssessments()).toEqual([])
    expect(last().path).toBe('/api/student/assessments')
    await deleteMyAssessment('a b')
    expect(last()).toEqual({ path: '/api/student/assessments/a%20b', method: 'DELETE', body: undefined })
  })

  // An empty list empties the offline copy, so an answer we cannot read must not look like one.
  it('rejects an answer without a list', async () => {
    api.mockResolvedValue({})
    await expect(myAssessments()).rejects.toThrow()
  })
})
