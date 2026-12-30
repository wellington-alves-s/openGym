// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { deleteMyAssessment, myAssessments } from '../lib/assessments-api.js'
import { readAssessmentCache, writeAssessmentCache } from '../lib/assessment-cache.js'
import { printDocument } from '../lib/print-doc.js'
import { confirmSheet } from '../sheets.jsx'
import Assessment from './Assessment.jsx'

vi.mock('../lib/assessments-api.js', () => ({ myAssessments: vi.fn(), deleteMyAssessment: vi.fn() }))
vi.mock('../sheets.jsx', () => ({ confirmSheet: vi.fn() }))
vi.mock('../lib/print-doc.js', async importOriginal => ({ ...await importOriginal(), printDocument: vi.fn() }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const record = (id, over = {}) => ({ id, date: '2026-05-04', profile: { heightCm: 180 }, values: { weightKg: 80 }, note: 'Keep going', concludedAt: 1, updatedAt: 1, ...over })

let host, root, at
beforeEach(() => {
  localStorage.clear()
  myAssessments.mockReset()
  myAssessments.mockRejectedValue(new TypeError('Failed to fetch'))
  deleteMyAssessment.mockReset()
  deleteMyAssessment.mockResolvedValue({ ok: true })
  confirmSheet.mockReset()
  printDocument.mockReset()
  useUI.setState({ toast: vi.fn() })
  // A student with no trainer: the records stay theirs.
  useStore.setState({ user: { id: 's1', name: 'Ana', role: 'student' }, S: { ...useStore.getState().S, unit: 'kg' } })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useStore.setState({ user: null }) })

const Where = () => { at = useLocation().pathname; return null }
const open = (entries = ['/forms', { pathname: '/assessments/a', state: { from: '/forms' } }]) => act(async () => root.render(
  <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
    <Where />
    <Routes><Route path="/assessments/:aid" element={<Assessment />} /><Route path="*" element={null} /></Routes>
  </MemoryRouter>))
const button = text => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === text)
const click = el => act(async () => el.click())
const confirm = () => act(async () => confirmSheet.mock.calls.at(-1)[0].onConfirm())

describe('the student reads an assessment', () => {
  it('shows the device copy without a network and prints it', async () => {
    writeAssessmentCache('s1', [record('a')])
    await open()
    expect(host.textContent).toContain('Keep going')
    await click(button('Create PDF'))
    expect(printDocument.mock.calls[0][0]).toContain('Keep going')
    expect(printDocument.mock.calls[0][0]).toContain('Ana')
  })

  it('follows where it was opened from, else goes to the list', async () => {
    writeAssessmentCache('s1', [record('a')])
    await open(['/body', { pathname: '/assessments/a', state: { from: '/body' } }])
    expect(host.querySelector('[data-back]').getAttribute('data-back')).toBe('/body')
    await click(host.querySelector('[data-back]'))
    expect(at).toBe('/body')
    act(() => root.unmount()); root = createRoot(host)
    await open(['/assessments/a'])
    await click(host.querySelector('[data-back]'))
    expect(at).toBe('/forms')
  })

  it('waits for the server before giving up on a record the device does not have', async () => {
    let answer
    myAssessments.mockReturnValue(new Promise(r => { answer = r }))
    await open(['/assessments/a'])
    expect(at).toBe('/assessments/a')
    await act(async () => answer([record('a')]))
    expect(host.textContent).toContain('Keep going')
  })

  it('goes to the list when there is no such record', async () => {
    myAssessments.mockResolvedValue([record('b')])
    await open(['/assessments/a'])
    expect(at).toBe('/forms')
  })

  it('deletes after a confirmation, drops the copy and goes back to where it came from', async () => {
    writeAssessmentCache('s1', [record('a'), record('b')])
    await open(['/body', { pathname: '/assessments/a', state: { from: '/body' } }])
    await click(button('Delete'))
    expect(deleteMyAssessment).not.toHaveBeenCalled()
    await confirm()
    expect(deleteMyAssessment).toHaveBeenCalledWith('a')
    expect(readAssessmentCache('s1').map(r => r.id)).toEqual(['b'])
    expect(at).toBe('/body')
  })

  it('opened by its address, a delete ends on the list', async () => {
    writeAssessmentCache('s1', [record('a')])
    await open(['/assessments/a'])
    await click(button('Delete'))
    await confirm()
    expect(at).toBe('/forms')
  })

  it('keeps everything when the server cannot be reached', async () => {
    deleteMyAssessment.mockRejectedValue(new TypeError('Failed to fetch'))
    writeAssessmentCache('s1', [record('a')])
    await open()
    await click(button('Delete'))
    await confirm()
    expect(useUI.getState().toast).toHaveBeenCalledWith('Could not delete. Try again.')
    expect(readAssessmentCache('s1')).toHaveLength(1)
    expect(at).toBe('/assessments/a')
    expect(host.textContent).toContain('Keep going')
  })

  it('a second confirmation sends nothing', async () => {
    writeAssessmentCache('s1', [record('a')])
    await open()
    await click(button('Delete'))
    await confirm()
    await confirm()
    expect(deleteMyAssessment).toHaveBeenCalledTimes(1)
  })

  it('Delete is off while the request is out, and on again when it fails', async () => {
    let fail
    deleteMyAssessment.mockReturnValue(new Promise((_, r) => { fail = r }))
    writeAssessmentCache('s1', [record('a')])
    await open()
    await click(button('Delete'))
    act(() => { confirmSheet.mock.calls.at(-1)[0].onConfirm() })
    expect(button('Delete').disabled).toBe(true)
    await act(async () => fail(new TypeError('Failed to fetch')))
    expect(button('Delete').disabled).toBe(false)
  })

  it('names the trainer in the question only when there is one', async () => {
    writeAssessmentCache('s1', [record('a')])
    await open()
    await click(button('Delete'))
    expect(confirmSheet.mock.calls.at(-1)[0].message).toBe('The assessment is deleted for good.')
    await act(async () => useStore.setState({ user: { id: 's1', name: 'Ana', role: 'student', trainer: { id: 't1', name: 'Tina' } } }))
    await click(button('Delete'))
    expect(confirmSheet.mock.calls.at(-1)[0].message).toBe('The assessment is deleted for good, also from what your trainer sees.')
  })

  it('leaving while it deletes still drops the copy, and moves nowhere else', async () => {
    let done
    deleteMyAssessment.mockReturnValue(new Promise(r => { done = r }))
    writeAssessmentCache('s1', [record('a')])
    await open(['/home', '/forms', { pathname: '/assessments/a', state: { from: '/forms' } }])
    await click(button('Delete'))
    act(() => { confirmSheet.mock.calls.at(-1)[0].onConfirm() })
    await click(host.querySelector('[data-back]'))
    await act(async () => done({ ok: true }))
    expect(readAssessmentCache('s1')).toEqual([])
    expect(at).toBe('/forms')
  })
})
