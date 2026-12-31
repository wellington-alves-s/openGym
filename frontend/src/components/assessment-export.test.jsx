// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { myAssessments } from '../lib/assessments-api.js'
import { writeAssessmentCache } from '../lib/assessment-cache.js'
import { saveFile } from './FileViewSheet.jsx'
import { exportAssessments } from './assessment-export.js'

vi.mock('../lib/assessments-api.js', () => ({ myAssessments: vi.fn() }))
vi.mock('./FileViewSheet.jsx', () => ({ saveFile: vi.fn(async () => {}) }))

const record = { id: 'a', date: '2026-05-04', profile: {}, values: { weightKg: 80 }, note: 'Força', concludedAt: 1, updatedAt: 1 }
const offline = () => new TypeError('Failed to fetch')
const failed = 'Could not export your assessments. Check your connection and try again.'
const lines = async () => new TextDecoder().decode(await saveFile.mock.calls[0][0].arrayBuffer()).trim().split('\r\n')

beforeEach(() => {
  localStorage.clear()
  myAssessments.mockReset()
  saveFile.mockClear()
  useUI.setState({ toast: vi.fn() })
  useStore.setState({ user: { id: 's1', role: 'student' } })
})

describe('the assessments as a CSV file', () => {
  it('saves what the server has, with a BOM', async () => {
    myAssessments.mockResolvedValue([record])
    await exportAssessments()
    const [blob, name] = saveFile.mock.calls[0]
    expect(name).toMatch(/^opengym-physical-assessments-\d{4}-\d{2}-\d{2}\.csv$/)
    expect([...new Uint8Array(await blob.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const rows = await lines()
    expect(rows[0]).toBe('Date,Field,Value,Unit')
    expect(rows).toContain('2026-05-04,Weight,80,kg')
    expect(rows.at(-1)).toContain('Força')
  })

  it('uses the device copy when the server cannot be asked', async () => {
    writeAssessmentCache('s1', [record])
    myAssessments.mockRejectedValue(offline())
    await exportAssessments()
    expect(await lines()).toContain('2026-05-04,Weight,80,kg')
  })

  it('with no server and no copy it says so, and saves no empty file', async () => {
    myAssessments.mockRejectedValue(offline())
    await exportAssessments()
    expect(saveFile).not.toHaveBeenCalled()
    expect(useUI.getState().toast).toHaveBeenCalledWith(failed)
  })

  it.each([
    ['in this tab', () => useStore.setState({ user: { id: 's2', role: 'student' } })],
    ['in another tab', () => localStorage.setItem('gym_owner', 's2')],
  ])('saves nothing when the account changed %s while it was read', async (_, change) => {
    let answer
    myAssessments.mockReturnValue(new Promise(r => { answer = r }))
    const out = exportAssessments()
    change()
    answer([record])
    await out
    expect(saveFile).not.toHaveBeenCalled()
  })
})

describe('the tests, the posture and what comes next in the CSV', () => {
  it('has a row for each, a typed formula neutralised, and loads in kg', async () => {
    useStore.setState({ S: { ...useStore.getState().S, unit: 'lb' } })
    myAssessments.mockResolvedValue([{
      ...record, profile: { sex: 'f', birthDate: '1990-05-03' }, note: '',
      tests: { wells: { cm: 40, zero: 26 }, situps: { reps: 30, note: '=1+1' }, oneRm: [{ exId: 'trainer-only', name: 'Sled thing', kg: 100, reps: 2 }] },
      posture: { knees: { devs: { valgus: 'l' } } },
      nextDate: '2026-09-01', fatGoal: 18,
    }])
    await exportAssessments()
    const rows = await lines()
    for (const row of ['Sit and reach,40,cm', 'Sit and reach: classification,Very good,', "Sit-ups in 1 minute: analysis,'=1+1,",
      '1RM: Sled thing: load,100,kg', 'Knees,Valgus: Left,', 'Next assessment,2026-09-01,', 'Body fat goal,18,%']) {
      expect(rows).toContain('2026-05-04,' + row)
    }
  })

  it('has the same rows as before for a record without them', async () => {
    myAssessments.mockResolvedValue([record])
    await exportAssessments()
    expect(await lines()).toEqual(['Date,Field,Value,Unit', '2026-05-04,Weight,80,kg', '2026-05-04,Note,Força,'])
  })
})

describe('a record with only tests or only posture, in the CSV', () => {
  it.each([
    ['tests', { tests: { situps: { reps: 30 } } }, 'Sit-ups in 1 minute,30,reps'],
    ['posture', { posture: { knees: { devs: { valgus: 'l' } } } }, 'Knees,Valgus: Left,'],
  ])('has the %s and nothing else', async (_, part, row) => {
    myAssessments.mockResolvedValue([{ ...record, note: '', values: {}, ...part }])
    await exportAssessments()
    expect(await lines()).toEqual(['Date,Field,Value,Unit', '2026-05-04,' + row])
  })
})
