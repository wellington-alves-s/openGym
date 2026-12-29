// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { myForms } from '../lib/forms-api.js'
import Forms from './Forms.jsx'

vi.mock('../lib/forms-api.js', () => ({ myForms: vi.fn() }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const form = (id, over = {}) => ({ id, name: 'Name ' + id, status: 'pending', askedAt: 1, sentAt: null, withdrawnAt: null, linked: true, ...over })

let host, root, at
beforeEach(() => {
  myForms.mockReset()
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
})
