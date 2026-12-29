// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { exportMyForms, myForms } from '../lib/forms-api.js'
import { saveFile } from '../components/FileViewSheet.jsx'
import { useUI } from '../store/useUI.js'
import { isoOf } from '../lib/format.js'
import Forms from './Forms.jsx'

vi.mock('../lib/forms-api.js', () => ({ myForms: vi.fn(), exportMyForms: vi.fn() }))
vi.mock('../components/FileViewSheet.jsx', () => ({ saveFile: vi.fn(async () => {}) }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const form = (id, over = {}) => ({ id, name: 'Name ' + id, status: 'pending', askedAt: 1, sentAt: null, withdrawnAt: null, linked: true, ...over })

let host, root, at
beforeEach(() => {
  myForms.mockReset()
  exportMyForms.mockReset()
  saveFile.mockClear()
  useUI.setState({ toast: vi.fn() })
  useStore.setState({ user: { id: 's1', role: 'student' } })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useStore.setState({ user: null }) })

const Where = () => { const l = useLocation(); at = [l.pathname, l.state?.from]; return null }
const open = (entries = ['/forms']) => act(async () => root.render(<MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
  <Where />
  <Routes><Route path="/forms" element={<Forms />} /><Route path="*" element={null} /></Routes>
</MemoryRouter>))
const click = el => act(async () => el.click())
const exportButton = () => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === 'Export (CSV)')
const record = { ...form('a'), questions: [{ id: 'q1', type: 'text', label: 'Why?' }], answers: { q1: 'Força' } }

describe('the /forms screen', () => {
  it('lists every record with where it stands, and opens one', async () => {
    myForms.mockResolvedValue([form('a'), form('b', { status: 'sent', sentAt: Date.UTC(2026, 0, 5, 12) }), form('c', { status: 'cancelled' }), form('d', { linked: false })])
    await open()
    const rows = [...host.querySelectorAll('.lrow')].map(r => r.textContent)
    expect(rows[0]).toContain('Waiting for your answers')
    expect(rows[1]).toContain('Sent ')
    expect(rows[2]).toContain('Cancelled by your trainer')
    expect(rows[3]).toContain('Can no longer be sent')
    await click(host.querySelector('.lrow'))
    expect(at).toEqual(['/forms/a', '/forms'])
  })

  it('says there are none, and offers to try again when the list cannot be read', async () => {
    myForms.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue([])
    await open()
    expect(host.textContent).toContain('Could not load')
    await click([...host.querySelectorAll('button')].find(b => b.textContent.trim() === 'Try again'))
    expect(host.textContent).toContain('No questionnaires yet')
  })

  it('goes back to Settings, or to where it came from', async () => {
    myForms.mockResolvedValue([])
    await open()
    expect(host.querySelector('[data-back]').getAttribute('data-back')).toBe('/settings')
    await click(host.querySelector('[data-back]'))
    expect(at[0]).toBe('/settings')
    act(() => root.unmount()); root = createRoot(host)
    await open(['/settings/my-trainer', { pathname: '/forms', state: { from: '/settings/my-trainer' } }])
    await click(host.querySelector('[data-back]'))
    expect(at[0]).toBe('/settings/my-trainer')
  })

  it('offers the export only with records', async () => {
    myForms.mockResolvedValue([])
    await open()
    expect(exportButton()).toBeUndefined()
  })

  it('saves every record as a CSV file with a BOM', async () => {
    myForms.mockResolvedValue([form('a')])
    exportMyForms.mockResolvedValue([record])
    await open()
    await click(exportButton())
    const [blob, name] = saveFile.mock.calls[0]
    expect(name).toMatch(/^opengym-assessments-\d{4}-\d{2}-\d{2}\.csv$/)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const lines = new TextDecoder().decode(bytes).trim().split('\r\n')
    expect(lines).toEqual(['Questionnaire,Asked on,Sent on,Question,Answer', `Name a,${isoOf(new Date(1))},,Why?,Força`])
  })

  it('says so when it cannot export, and saves nothing', async () => {
    myForms.mockResolvedValue([form('a')])
    exportMyForms.mockRejectedValue(new TypeError('Failed to fetch'))
    await open()
    await click(exportButton())
    expect(saveFile).not.toHaveBeenCalled()
    expect(useUI.getState().toast).toHaveBeenCalledWith('Could not export your answers. Check your connection and try again.')
  })

  it('saves nothing when the account changed while the answers were read', async () => {
    myForms.mockResolvedValue([form('a')])
    let answer
    exportMyForms.mockReturnValue(new Promise(r => { answer = r }))
    await open()
    await click(exportButton())
    myForms.mockReturnValue(new Promise(() => {}))
    await act(async () => useStore.setState({ user: { id: 's2', role: 'student' } }))
    await act(async () => answer([record]))
    expect(saveFile).not.toHaveBeenCalled()
  })
})
