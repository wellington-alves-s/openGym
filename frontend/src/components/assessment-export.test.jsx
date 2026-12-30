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
