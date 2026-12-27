// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listFiles } from '../../lib/files-api.js'
import { reloadStudentSession, useStudentSession } from '../../lib/student-session.js'
import StudentFiles from './StudentFiles.jsx'

vi.mock('../../lib/files-api.js', () => ({ listFiles: vi.fn(), sendFile: vi.fn(), fetchFile: vi.fn(), removeFile: vi.fn() }))
vi.mock('../../lib/student-session.js', () => ({ useStudentSession: vi.fn(), reloadStudentSession: vi.fn() }))
vi.mock('../../sheets.jsx', () => ({ confirmSheet: vi.fn() }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const bia = { id: 's1', name: 'Bia', status: 'active' }
let host, root, at
beforeEach(() => {
  vi.resetAllMocks()
  listFiles.mockResolvedValue({ files: [], bytes: 0, count: 0 })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const Where = () => { at = useLocation().pathname; return null }
const show = async (session, path = '/students/s1/files') => {
  useStudentSession.mockReturnValue({ view: null, ...session })
  await act(async () => root.render(<MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/students/:sid/files" element={<StudentFiles />} /><Route path="*" element={null} /></Routes>
    <Where />
  </MemoryRouter>))
}
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label || b.getAttribute('aria-label') === label)

describe('the files of a student, on the trainer\'s side', () => {
  it('has the name, the way back to the summary and the list with "Add file"', async () => {
    await show({ status: 'ready', student: bia })
    expect(host.querySelector('h2').textContent).toBe('Bia')
    expect(listFiles).toHaveBeenCalledWith('s1')
    expect(host.textContent).toContain('No files yet')
    expect(button('Add file')).toBeTruthy()
    const back = host.querySelector('[data-back="/students/s1"]')
    await act(async () => back.click())
    expect(at).toBe('/students/s1')
  })

  it('needs only the record: the list does not wait for the training data', async () => {
    await show({ status: 'loading', student: bia })
    expect(button('Add file')).toBeTruthy()
  })

  it('goes to the list when the student is gone', async () => {
    await show({ status: 'gone', student: null })
    expect(at).toBe('/students')
    expect(listFiles).not.toHaveBeenCalled()
  })

  it.each(['invited', 'unlinked'])('goes to the summary of an %s student, without asking for files', async status => {
    await show({ status, student: { ...bia, status } })
    expect(at).toBe('/students/s1')
    expect(listFiles).not.toHaveBeenCalled()
  })

  it('a session that could not load offers to try again, and shows no list', async () => {
    await show({ status: 'failed', student: bia })
    expect(listFiles).not.toHaveBeenCalled()
    await act(async () => button('Try again').click())
    expect(reloadStudentSession).toHaveBeenCalled()
  })
})
