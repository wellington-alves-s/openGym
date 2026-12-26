// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App.jsx'
import { DEF, useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { api } from './lib/api.js'

vi.mock('./lib/sound.js', () => ({
  setPlayOnSilent: vi.fn(), setVibrate: vi.fn(), setAlarmBuzzer: vi.fn(),
  beep: vi.fn(), chime: vi.fn(), vibrate: vi.fn(), alertBuzz: vi.fn(), unlock: vi.fn(),
}))
vi.mock('./lib/api.js', async importOriginal => ({
  ...await importOriginal(), api: vi.fn(() => Promise.resolve({})), beacon: vi.fn(),
}))
vi.mock('./views/Login.jsx', () => ({ default: () => <div>LOGIN</div> }))
vi.mock('./views/Pay.jsx', () => ({
  default: ({ code, standalone }) => <div>PAY {code} {standalone ? 'alone' : <button data-back="/invoices">back</button>}</div>,
}))
globalThis.IS_REACT_ACT_ENVIRONMENT = true
let host, root, original

beforeEach(() => {
  original = useStore.getState()
  window.scrollTo = vi.fn()
  useUI.setState({ sheets: [], work: null, timer: null })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useStore.setState(original)
  localStorage.clear()
  window.history.replaceState({}, '', '/')
  window.location.hash = ''
})

const open = async (user, url, extra = {}) => {
  useStore.setState({ S: structuredClone(DEF), user, ready: true, boot: vi.fn(), ...extra })
  window.history.replaceState({}, '', url)
  await act(async () => root.render(<App />))
}

// The link a trainer sends to be paid: whoever holds it sees the page, and it stays in the address
// so that a reload shows it again.
it.each([
  ['nobody signed in', null],
  ['a signed-in user', { id: 'u1', name: 'Lee' }],
  ['a trainer', { id: 't1', name: 'Carla', role: 'trainer', trainerStatus: 'approved' }],
  ['a pending trainer', { id: 't2', name: 'Lee', role: 'trainer', trainerStatus: 'pending' }],
])('?pay= with %s opens the payment page alone, and stays in the address', async (_, user) => {
  await open(user, '/?pay=abc', { needsMobileOnboarding: true })
  expect(host.textContent).toContain('PAY abc alone')
  expect(host.textContent).not.toContain('LOGIN')
  expect(host.querySelector('#tabbar')).toBeNull()
  expect(window.location.search).toContain('pay=abc')
})

it('without ?pay= the app is as before', async () => {
  await open(null, '/')
  expect(host.textContent).toContain('LOGIN')
  expect(host.textContent).not.toContain('PAY')
})

it('a signed-in student reaches an invoice inside the app, with a way back', async () => {
  await open({ id: 's1', name: 'Lee', role: 'student' }, '/#/invoices/xyz')
  expect(host.textContent).toContain('PAY xyz')
  expect(host.textContent).not.toContain('alone')
  expect(host.querySelector('#app [data-back="/invoices"]')).toBeTruthy()
})

it('a student with a trainer reaches the list of invoices', async () => {
  api.mockImplementation(async path => path === '/api/student/invoices' ? { invoices: [] } : {})
  await open({ id: 's1', name: 'Lee', role: 'student', trainer: { name: 'Carla' } }, '/#/invoices')
  expect(window.location.hash).toBe('#/invoices')
  expect(host.textContent).toContain('You have no invoices.')
})

it.each([
  ['a student without a trainer', { id: 's1', name: 'Lee', role: 'student' }],
  ['an account with no role', { id: 'u1', name: 'Lee' }],
])('%s is sent home from /invoices, and nothing is asked', async (_, user) => {
  api.mockClear()
  await open(user, '/#/invoices')
  expect(window.location.hash).toBe('#/home')
  expect(api.mock.calls.map(c => c[0])).not.toContain('/api/student/invoices')
})
