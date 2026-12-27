// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* When Disconnect, Sign out or Sign out everywhere fails, the toast says what that action was and
   what still stands: "Sign out everywhere" was the only wording, whichever one had failed. */
const mocks = vi.hoisted(() => ({ toast: null, disconnectServer: null, signOut: null, signOutAll: null, sync: null }))
vi.mock('../store/useStore.js', () => {
  const snap = () => ({
    sync: mocks.sync, config: null, syncNow: async () => null,
    disconnectServer: (...a) => mocks.disconnectServer(...a),
    signOut: (...a) => mocks.signOut(...a),
    signOutAll: (...a) => mocks.signOutAll(...a)
  })
  const useStore = selector => (selector ? selector(snap()) : snap())
  useStore.getState = snap
  return { useStore }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ toast: m => mocks.toast(m), openSheet: vi.fn() })
  const useUI = selector => (selector ? selector(snap()) : snap())
  useUI.getState = snap
  return { useUI }
})
vi.mock('../lib/media-sync.js', () => ({ syncMedia: vi.fn() }))
vi.mock('../lib/mobile.js', () => ({ MOBILE: false }))
vi.mock('../lib/api.js', () => ({ passkeyLogin: vi.fn(), webauthnOK: () => true }))
vi.mock('../sheets.jsx', () => ({ askAddDeviceData: vi.fn() }))
vi.mock('../views/MobileOnboarding.jsx', () => ({ ConnectSheet: () => null }))

const { leaveServer, OwedSheet, keptMessage } = await import('./ServerSync.jsx')

const fail = () => vi.fn(async () => { throw new Error('boom') })
beforeEach(() => {
  mocks.toast = vi.fn()
  mocks.sync = null
  mocks.disconnectServer = fail()
  mocks.signOut = fail()
  mocks.signOutAll = fail()
})

describe('leaving the server, when it fails', () => {
  it.each([
    ['disconnect', 'disconnectServer', 'Couldn’t disconnect. You’re still connected.'],
    ['signout', 'signOut', 'Couldn’t sign out. You’re still signed in.'],
    ['everywhere', 'signOutAll', 'Couldn’t sign out everywhere. You’re still signed in.']
  ])('%s says its own words and leaves the screen where it is', async (kind, method, line) => {
    const done = vi.fn()
    await leaveServer(kind, { exportBackup: vi.fn(), exportBackupZip: vi.fn(), done })
    expect(mocks[method]).toHaveBeenCalledTimes(1)
    expect(mocks.toast).toHaveBeenCalledTimes(1)
    expect(mocks.toast).toHaveBeenCalledWith(line)
    expect(done).not.toHaveBeenCalled()
  })
})

describe('the sheet that offers going ahead anyway, when that fails', () => {
  it.each([
    ['disconnect', 'disconnectServer', 'Disconnect anyway', 'Couldn’t disconnect. You’re still connected.'],
    ['signout', 'signOut', 'Sign out anyway', 'Couldn’t sign out. You’re still signed in.']
  ])('%s says its own words', async (kind, method, label, line) => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<OwedSheet kind={kind} count={2} exportBackup={vi.fn()} exportBackupZip={vi.fn()} done={vi.fn()} close={vi.fn()} />))
    const btn = [...host.querySelectorAll('button')].find(b => b.textContent.includes(label))
    await act(async () => { btn.click() })
    expect(mocks[method]).toHaveBeenCalledWith({ force: true })
    expect(mocks.toast).toHaveBeenCalledWith(line)
    act(() => root.unmount()); host.remove()
  })
})

const sheet = props => {
  const host = document.createElement('div')
  const root = createRoot(host)
  act(() => root.render(<OwedSheet kind="signout" count={0} exportBackup={vi.fn()} exportBackupZip={vi.fn()} done={vi.fn()} close={vi.fn()} {...props} />))
  const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.includes(label))
  return { host, button, text: () => host.textContent, unmount: () => act(() => root.unmount()) }
}
const LOST = 'The food diary could not be saved on this device. Its entries that are not on your server will be lost if the app closes.'
const NOT_IN_BACKUP = 'The backup does not include the food diary.'

describe('the sheet when only the food diary waits', () => {
  it('says so in its own line, without the generic one and without any backup', () => {
    const s = sheet({ diary: 2 })
    expect(s.text()).toContain('2 food diary entries have not reached your server yet.')
    expect(s.text()).not.toContain('Some changes on this device have not reached your server.')
    expect(s.text()).not.toMatch(/backup/i)
    expect(s.text()).toContain('Going ahead anyway keeps what is not on your server yet on this device')
    expect(s.text()).not.toContain(LOST)
    s.unmount()
  })

  it('held in memory only: says it will be lost, promises nothing, still lets leave', () => {
    const s = sheet({ diary: 1, diaryAtRisk: true })
    expect(s.text()).toContain(LOST)
    expect(s.text()).not.toContain('Going ahead anyway keeps')
    expect(s.text()).not.toMatch(/backup/i)
    expect(s.button('Sign out anyway').disabled).toBe(false)
    s.unmount()
  })

  it('beside other changes: the backup is offered, and said not to hold the diary', () => {
    const s = sheet({ count: 2, diary: 1 })
    expect(s.button('Export backup (JSON)')).toBeTruthy()
    expect(s.text()).toContain(NOT_IN_BACKUP)
    expect(s.text()).not.toContain(LOST)
    s.unmount()
    const t = sheet({ count: 2, diary: 1, diaryAtRisk: true })
    expect(t.text()).toContain(LOST)
    t.unmount()
  })

  it('a try that syncs the rest never prints "All synced" under it', async () => {
    mocks.sync = { status: 'ok' }
    mocks.signOut = vi.fn(async () => ({ owed: true, count: 0, diary: 1, diaryAtRisk: true }))
    const s = sheet({ diary: 1 })
    await act(async () => { s.button('Try again').click() })
    expect(mocks.signOut).toHaveBeenCalledTimes(1)
    expect(s.text()).not.toContain('All synced')
    expect(s.text()).toContain(LOST)   // and what the try found out is shown
    s.unmount()
  })
})

describe('what is said once the device has left', () => {
  const KEPT = 'The changes your server has not seen are kept on this device, and added back when it connects as this account again.'
  it('promises to keep only what is kept', () => {
    expect(keptMessage({ owed: true, count: 2, stashed: true })).toBe(KEPT)
    expect(keptMessage({ owed: true, count: 0, diary: 1, stashed: true })).toBe(KEPT)
    expect(keptMessage({ owed: true, count: 0, diary: 1, diaryAtRisk: true, stashed: true })).toBe(LOST)
    expect(keptMessage({ owed: true, count: 2, diary: 1, diaryAtRisk: true, stashed: true }))
      .toBe(LOST + ' The other changes your server has not seen are kept on this device, and added back when it connects as this account again.')
  })
})
