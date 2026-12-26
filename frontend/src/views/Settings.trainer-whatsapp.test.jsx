// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* An approved trainer's Settings root has the WhatsApp number their students are given; nobody else's does. */
const mocks = vi.hoisted(() => {
  const state = { user: null, toast: vi.fn(), getTrainerProfile: vi.fn(), saveTrainerProfile: vi.fn() }
  state.snapshot = () => ({
    S: { unit: 'kg', restSec: 90, lang: 'en', workouts: [], routines: [], exWeights: {}, reminder: { on: false, time: '17:30' } },
    user: state.user, coachLocal: null, sync: null, config: null,
    update: vi.fn(), replaceState: vi.fn(), setUser: vi.fn(), pullState: vi.fn(), pushState: vi.fn(), setUnit: vi.fn(),
    resetEverything: vi.fn(), resetDemo: vi.fn(), importBackup: vi.fn(), importConflict: vi.fn(),
  })
  return state
})
vi.mock('../store/useStore.js', () => {
  const useStore = selector => selector ? selector(mocks.snapshot()) : mocks.snapshot()
  useStore.getState = mocks.snapshot
  return { useStore, DEF: { reminder: { time: '17:30' } }, hasData: () => false }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ toast: mocks.toast, openSheet: vi.fn() })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})), webauthnOK: () => false, passkeyLogin: vi.fn(), passkeyRegister: vi.fn(), IS_ANDROID: false }))
vi.mock('../lib/push.js', () => ({ pushSupported: () => false, enablePush: vi.fn(), disablePush: vi.fn(), sendTestPush: vi.fn(), syncPushSubscription: vi.fn(() => Promise.resolve(false)) }))
vi.mock('../lib/wakelock.js', () => ({ wakeLockSupported: () => true }))
vi.mock('../lib/mobile.js', () => ({ MOBILE: false, isAndroid: () => Promise.resolve(false), shareExport: vi.fn(), shareExportBlob: vi.fn(), syncReminder: vi.fn() }))
vi.mock('./MobileOnboarding.jsx', () => ({ ConnectSheet: () => null }))
vi.mock('../lib/trainer-api.js', () => ({
  getTrainerProfile: (...a) => mocks.getTrainerProfile(...a), saveTrainerProfile: (...a) => mocks.saveTrainerProfile(...a),
  myTrainer: vi.fn(), setConsent: vi.fn(), leaveTrainer: vi.fn(),
}))
vi.mock('../sheets.jsx', () => ({
  starterPlanSheet: vi.fn(), confirmSheet: vi.fn(), importFromApp: vi.fn(), importFromHevy: vi.fn(),
  equipmentProfileSheet: vi.fn(), plateInventorySheet: vi.fn(), menuSheet: vi.fn(),
}))

import Settings from './Settings.jsx'

globalThis.__APP_VERSION__ ??= 'test'

let host, root
beforeEach(() => {
  mocks.user = { id: 't1', name: 'Rui', role: 'trainer', trainerStatus: 'approved' }
  mocks.toast.mockReset()
  mocks.getTrainerProfile.mockReset().mockResolvedValue({ whatsapp: '+55 11 98888-7777' })
  mocks.saveTrainerProfile.mockReset().mockImplementation(async p => p)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const open = async () => { act(() => root.render(<Settings />)); await settle() }
const field = () => host.querySelector('input[type="tel"][aria-label="WhatsApp for students"]')
const button = text => [...host.querySelectorAll('button')].find(b => b.textContent === text)
const type = value => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field(), value)
  field().dispatchEvent(new Event('input', { bubbles: true }))
})
const save = async () => { act(() => { field().form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }); await settle() }

describe('WhatsApp for students', () => {
  it('shows the saved number with the country code hint, and saves a new one', async () => {
    await open()
    expect(field().value).toBe('+55 11 98888-7777')
    expect(host.textContent).toContain('WhatsApp for students')
    expect(host.textContent).toContain('Include the country code, e.g. +55.')
    type(' +351 912 345 678 ')
    await save()
    expect(mocks.saveTrainerProfile.mock.calls).toEqual([[{ whatsapp: '+351 912 345 678' }]])
    expect(mocks.toast).toHaveBeenCalledWith('Saved')
  })

  it('a number that opens no WhatsApp is saved, and says so', async () => {
    await open()
    type('91234-5678')
    await save()
    expect(mocks.saveTrainerProfile).toHaveBeenCalledWith({ whatsapp: '91234-5678' })
    expect(mocks.toast.mock.calls).toEqual([['This number cannot open WhatsApp. Include the country code.']])
  })

  it('an emptied field is saved as empty, which takes the number away', async () => {
    await open()
    type('')
    await save()
    expect(mocks.saveTrainerProfile).toHaveBeenCalledWith({ whatsapp: '' })
    expect(mocks.toast.mock.calls).toEqual([['Saved']])
  })

  it('a refused save says so and keeps what was typed', async () => {
    mocks.saveTrainerProfile.mockRejectedValue(new Error('down'))
    await open()
    type('123')
    await save()
    expect(mocks.toast.mock.calls).toEqual([['down']])
    expect(field().value).toBe('123')
  })

  // An empty field that could be saved would wipe the number the server still has.
  it('has no field until the number is loaded; a failed load can be tried again', async () => {
    mocks.getTrainerProfile.mockRejectedValueOnce(new Error('down'))
    await open()
    expect(field()).toBeNull()
    act(() => button('Try again').click())
    await settle()
    expect(field().value).toBe('+55 11 98888-7777')
  })

  it('is empty for a trainer who gave none', async () => {
    mocks.getTrainerProfile.mockResolvedValue({ whatsapp: null })
    await open()
    expect(field().value).toBe('')
  })

  it.each([
    ['a pending trainer', { id: 't1', name: 'Rui', role: 'trainer', trainerStatus: 'pending' }],
    ['a student', { id: 's1', name: 'Ana', role: 'student', trainer: { name: 'Rui' } }],
    ['an account with no role', { id: 'u1', name: 'Dana' }],
    ['a guest', null],
  ])('is not there for %s, and nothing is asked of the server', async (_, user) => {
    mocks.user = user
    await open()
    expect(host.textContent).not.toContain('WhatsApp')
    expect(mocks.getTrainerProfile).not.toHaveBeenCalled()
  })
})
