// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { myForms } from '../lib/forms-api.js'
import FormsNotice from './FormsNotice.jsx'

const nav = vi.fn()
vi.mock('react-router-dom', () => ({ useNavigate: () => nav }))
vi.mock('../lib/forms-api.js', () => ({ myForms: vi.fn() }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const STUDENT = { id: 's1', name: 'Ana', role: 'student', trainer: { name: 'Rui' } }
const form = (id, over = {}) => ({ id, name: 'Name ' + id, status: 'pending', linked: true, ...over })

let host, root
beforeEach(() => {
  nav.mockClear()
  myForms.mockReset()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useStore.setState({ user: null }) })

const mount = async (list, user = STUDENT) => {
  if (list) myForms.mockResolvedValue(list)
  useStore.setState({ user })
  await act(async () => root.render(<FormsNotice />))
}

describe('FormsNotice', () => {
  it('names a questionnaire that waits for an answer, and opens it', async () => {
    await mount([form('a', { status: 'sent' }), form('b', { linked: false }), form('c')])
    expect(host.textContent).toContain('Your trainer asked you to answer a questionnaire')
    expect(host.textContent).toContain('Name c')
    act(() => host.querySelector('[role="button"]').click())
    expect(nav).toHaveBeenCalledWith('/forms/c', { state: { from: '/home' } })
  })

  it.each([
    ['nothing pending', [form('a', { status: 'sent' }), form('b', { status: 'cancelled' })]],
    ['only one that can no longer be sent', [form('a', { linked: false })]],
  ])('shows nothing with %s', async (_, list) => {
    await mount(list)
    expect(host.innerHTML).toBe('')
  })

  it('asks nothing for an account without a trainer', async () => {
    await mount([form('a')], { id: 's1', role: 'student' })
    expect(myForms).not.toHaveBeenCalled()
    expect(host.innerHTML).toBe('')
  })

  it('shows nothing offline, and drops the one of the account before', async () => {
    await mount([form('a')])
    myForms.mockRejectedValue(new TypeError('Failed to fetch'))
    await act(async () => useStore.setState({ user: { ...STUDENT, id: 's2' } }))
    expect(host.innerHTML).toBe('')
  })
})
