// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MyTrainer from './MyTrainer.jsx'
import { writeCache } from '../lib/prescription-cache.js'
import { readDietCache, writeDietCache } from '../lib/diet-cache.js'
import { readAssessmentCache, writeAssessmentCache } from '../lib/assessment-cache.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/* A student's page for their trainer: who it is, what else they share (four switches that save at
   once), and leaving. Workouts are always shared, so they are not a switch. */
const mocks = vi.hoisted(() => ({
  myTrainer: vi.fn(), setConsent: vi.fn(), leaveTrainer: vi.fn(), api: vi.fn(),
  toast: vi.fn(), confirmSheet: vi.fn(), nav: vi.fn(), setUser: vi.fn(),
}))
vi.mock('../lib/trainer-api.js', () => ({
  myTrainer: (...a) => mocks.myTrainer(...a), setConsent: (...a) => mocks.setConsent(...a), leaveTrainer: (...a) => mocks.leaveTrainer(...a),
}))
vi.mock('../lib/api.js', () => ({ api: (...a) => mocks.api(...a) }))
const store = vi.hoisted(() => ({ S: undefined, user: undefined }))
vi.mock('../store/useStore.js', () => {
  const snap = () => ({ setUser: mocks.setUser, S: store.S, user: store.user })
  const useStore = selector => selector ? selector(snap()) : snap()
  useStore.getState = snap
  return { useStore }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ toast: (...a) => mocks.toast(...a) })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('../sheets.jsx', () => ({ confirmSheet: (...a) => mocks.confirmSheet(...a) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.nav }))

const SINCE = new Date(2026, 9, 5, 12).getTime()
const answer = (consent = {}) => ({ trainer: { name: 'Rui' }, since: SINCE, consent: { measures: true, photos: false, diet: false, at: null, ...consent } })
const fail = (status, data) => Object.assign(new Error(data?.error || 'HTTP ' + status), { status, data })

const mounted = []
function mount(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(el))
  return host
}
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const sw = (host, label) => host.querySelector(`[role="switch"][aria-label="${label}"]`)
const tap = el => act(() => el.click())
const button = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(text))
const open = async () => { const host = mount(<MyTrainer />); await settle(); return host }

beforeEach(() => {
  store.S = undefined; store.user = undefined
  for (const k of Object.keys(mocks)) mocks[k].mockReset()
  mocks.myTrainer.mockResolvedValue(answer())
  mocks.setConsent.mockImplementation(async c => ({ consent: c }))
  mocks.leaveTrainer.mockResolvedValue({ ok: true })
  mocks.api.mockResolvedValue({ user: { id: 'u1', name: 'Ana', role: 'student' } })
})
afterEach(() => { localStorage.clear(); act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) }) })

describe('MyTrainer', () => {
  it('names the applied plan version only once a prescription is applied', async () => {
    let host = await open()
    expect(host.textContent).not.toContain('Training plan')
    store.S = { routines: [{ id: 'rx-a', rx: { v: 2 } }, { id: 'rx-b', rx: { v: 4 } }, { id: 'own' }] }
    host = await open()
    expect(host.textContent).toContain('Training plan: version 4')
  })

  it('adds the current month of the program to the plan line', async () => {
    const week = {}
    const phases = [{ id: 'p1', name: '', weeks: 4, bundle: { week, routines: [] } }, { id: 'p2', name: '', weeks: 4, bundle: { week, routines: [] } }]
    store.S = { routines: [{ id: 'rx-a', rx: { v: 2, p: 'p2' } }] }
    store.user = { id: 'u1' }
    let host = await open()
    expect(host.textContent).not.toContain('Month')   // no cache for this account yet
    const d = new Date(); d.setDate(d.getDate() - 30)
    const start = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    writeCache('u1', { v: 2, program: { start, phases } })
    host = await open()
    expect(host.textContent).toContain('Training plan: version 2')
    expect(host.textContent).toContain('Month 2 of 2')
    store.user = { id: 'u2' }
    host = await open()
    expect(host.textContent).not.toContain('Month 2 of 2')
    d.setDate(d.getDate() - 400)
    writeCache('u1', { v: 2, program: { start: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), phases } })
    store.user = { id: 'u1' }
    host = await open()
    expect(host.textContent).toContain('Program finished')
    expect(host.textContent).not.toContain('Month 2 of 2')
  })

  it('shows the trainer, since when, and the switches as the server has them', async () => {
    const host = await open()
    expect(host.textContent).toContain('Rui')
    expect(host.textContent).toContain('2026')
    expect(sw(host, 'Body measurements').getAttribute('aria-checked')).toBe('true')
    expect(sw(host, 'Progress photos').getAttribute('aria-checked')).toBe('false')
    expect(sw(host, 'Diet').getAttribute('aria-checked')).toBe('false')
  })

  it('says what is always shared, what is not, and what each switch includes', async () => {
    const host = await open()
    expect(host.textContent).toContain('Rui always sees your workouts and routines, body weight and goal, exercises you created and the messages you write.')
    expect(host.textContent).toContain('Your notes are not shared.')
    expect(sw(host, 'Body measurements').parentElement.textContent).toContain('Includes sex, birth date and height.')
    expect(sw(host, 'Progress photos').parentElement.textContent).toContain('Includes photos and videos of workouts and exercises.')
    expect(sw(host, 'Diet').parentElement.textContent).toContain('What you log in the diary: meals, foods, amounts, water and your goal changes. Your notes do not go.')
  })

  describe('confirming what is shared', () => {
    const CHANGED = 'What you share has changed. Sex, birth date, height, the photos of workouts and exercises and, with Diet on, your food diary, with water and goal changes, only go once you confirm.'
    const DIARY = 'What you share has changed. With Diet on, your food diary, with water and goal changes, only goes once you confirm.'
    const TRACKING = 'What you share has changed. With Diet on, your water and your goal changes only go once you confirm.'
    const PHYSICAL = 'Physical assessment is new. Your trainer can only record one once you confirm and turn it on.'
    const TESTS = 'Physical assessment now includes physical tests and posture observations. Your trainer can only record them once you confirm.'

    const TESTS_OFF = 'Physical assessment now includes physical tests and posture observations. Your trainer can only record them once you confirm and turn it on.'

    it('with the switch on, the tests only wait for Confirm', async () => {
      mocks.myTrainer.mockResolvedValue(answer({ text: 5, assessments: true }))
      const host = await open()
      expect(host.textContent).toContain(TESTS)
      expect(host.textContent).not.toContain(TESTS_OFF)
    })

    it.each([[0, CHANGED], [1, CHANGED], [2, DIARY], [3, TRACKING], [4, null], [5, null]])('text %i shows its own card; Confirm resends the switches as they are, with text 6, and the card goes', async (text, shown) => {
      mocks.myTrainer.mockResolvedValue(answer({ text }))
      const host = await open()
      if (shown) expect(host.textContent).toContain(shown)
      expect(host.textContent).toContain(text < 5 ? PHYSICAL : TESTS_OFF)
      expect(host.textContent).not.toContain(text < 5 ? TESTS_OFF : PHYSICAL)
      for (const other of [CHANGED, DIARY, TRACKING]) if (other !== shown) expect(host.textContent).not.toContain(other)
      expect(mocks.setConsent).not.toHaveBeenCalled()   // opening the page is not a yes
      tap(button(host, 'Confirm'))
      await settle()
      expect(mocks.setConsent.mock.calls).toEqual([[{ measures: true, photos: false, diet: false, assessments: false, text: 6 }]])
      expect(host.textContent).not.toContain(PHYSICAL)
      expect(host.textContent).not.toContain(TESTS_OFF)
      expect(button(host, 'Confirm')).toBeUndefined()
    })

    it('a switch flipped before confirming sends no text, and the card stays', async () => {
      mocks.myTrainer.mockResolvedValue(answer({ text: 1 }))
      const host = await open()
      tap(sw(host, 'Progress photos'))
      await settle()
      expect(mocks.setConsent.mock.calls).toEqual([[{ measures: true, photos: true, diet: false, assessments: false }]])
      expect(host.textContent).toContain(CHANGED)
      tap(button(host, 'Confirm'))
      await settle()
      expect(mocks.setConsent).toHaveBeenLastCalledWith({ measures: true, photos: true, diet: false, assessments: false, text: 6 })
    })

    it('the card stays until the server has the yes, and after a refusal, which is said', async () => {
      mocks.myTrainer.mockResolvedValue(answer({ text: 1 }))
      let refuse
      mocks.setConsent.mockImplementation(() => new Promise((_, no) => { refuse = () => no(fail(500, { error: 'boom' })) }))
      const host = await open()
      tap(button(host, 'Confirm'))
      expect(host.textContent).toContain(CHANGED)
      tap(button(host, 'Confirm'))
      tap(sw(host, 'Diet'))
      expect(mocks.setConsent).toHaveBeenCalledTimes(1)
      await act(async () => { refuse() })
      expect(host.textContent).toContain(CHANGED)
      expect(mocks.toast).toHaveBeenCalledWith('boom')
    })

    it('is not asked of a student who already confirmed, or who has no trainer', async () => {
      mocks.myTrainer.mockResolvedValue(answer({ text: 6 }))
      let host = await open()
      expect(button(host, 'Confirm')).toBeUndefined()
      mocks.myTrainer.mockResolvedValue({ ...answer({ text: 0 }), trainer: null })
      host = await open()
      expect(button(host, 'Confirm')).toBeUndefined()
    })
  })

  it('opens WhatsApp with the number the trainer gives, and has no button without a usable one', async () => {
    const opened = vi.spyOn(window, 'open').mockImplementation(() => null)
    try {
      mocks.myTrainer.mockResolvedValue({ ...answer(), trainer: { name: 'Rui', whatsapp: '+55 (11) 98888-7777' } })
      let host = await open()
      tap(button(host, 'WhatsApp'))
      expect(opened).toHaveBeenCalledWith('https://wa.me/5511988887777', '_blank', 'noopener,noreferrer')
      for (const whatsapp of [undefined, 'ask me']) {
        mocks.myTrainer.mockResolvedValue({ ...answer(), trainer: { name: 'Rui', whatsapp } })
        host = await open()
        expect(button(host, 'WhatsApp')).toBeUndefined()
      }
    } finally { opened.mockRestore() }
  })

  it('opens the invoices, saying where it came from', async () => {
    const host = await open()
    tap(button(host, 'Invoices'))
    expect(mocks.nav).toHaveBeenCalledWith('/invoices', { state: { from: '/settings/my-trainer' } })
  })

  it('opens the files, saying where it came from', async () => {
    const host = await open()
    tap(button(host, 'Files'))
    expect(mocks.nav).toHaveBeenCalledWith('/files', { state: { from: '/settings/my-trainer' } })
  })

  it('shows workouts as always on, not as a switch', async () => {
    const host = await open()
    expect(host.textContent).toContain('Workouts')
    expect(host.textContent).toContain('Always on')
    expect(host.querySelectorAll('[role="switch"]').length).toBe(4)
  })

  it('the physical assessment switch starts off, flips and saves all four', async () => {
    mocks.myTrainer.mockResolvedValue(answer({ text: 6 }))
    const host = await open()
    expect(button(host, 'Confirm')).toBeUndefined()
    expect(sw(host, 'Physical assessment').getAttribute('aria-checked')).toBe('false')
    expect(sw(host, 'Physical assessment').parentElement.textContent).toContain('Your trainer records physical assessments of you: weight, height, sex, birth date, skinfolds, measurements, bioimpedance, heart and fitness data, physical tests (flexibility, endurance, jump, strength) and posture observations. They can make and share a PDF of them. You can read, export and delete.')
    tap(sw(host, 'Physical assessment'))
    await settle()
    expect(mocks.setConsent).toHaveBeenLastCalledWith({ measures: true, photos: false, diet: false, assessments: true })
    expect(sw(host, 'Physical assessment').getAttribute('aria-checked')).toBe('true')
    tap(sw(host, 'Diet'))
    await settle()
    expect(mocks.setConsent).toHaveBeenLastCalledWith({ measures: true, photos: false, diet: true, assessments: true })
  })

  it('saves all four values when one switch is flipped, and shows the change at once', async () => {
    let release
    mocks.setConsent.mockImplementation(c => new Promise(r => { release = () => r({ consent: c }) }))
    const host = await open()
    tap(sw(host, 'Progress photos'))
    expect(mocks.setConsent).toHaveBeenCalledWith({ measures: true, photos: true, diet: false, assessments: false })
    expect(sw(host, 'Progress photos').getAttribute('aria-checked')).toBe('true')
    await act(async () => { release() })
    expect(sw(host, 'Progress photos').getAttribute('aria-checked')).toBe('true')
  })

  it('puts the switch back and says why when the server refuses', async () => {
    mocks.setConsent.mockRejectedValue(fail(400, { error: 'measures, photos and diet must each be true or false' }))
    const host = await open()
    tap(sw(host, 'Diet'))
    await settle()
    expect(sw(host, 'Diet').getAttribute('aria-checked')).toBe('false')
    expect(mocks.toast).toHaveBeenCalledWith('measures, photos and diet must each be true or false')
  })

  it('ignores a second tap while a save is in flight', async () => {
    let release
    mocks.setConsent.mockImplementation(c => new Promise(r => { release = () => r({ consent: c }) }))
    const host = await open()
    tap(sw(host, 'Diet'))
    // Busy, the switches say so but stay focusable: the tap itself is what is ignored.
    expect(sw(host, 'Diet').disabled).toBe(false)
    expect(sw(host, 'Body measurements').getAttribute('aria-disabled')).toBe('true')
    tap(sw(host, 'Body measurements'))
    expect(mocks.setConsent).toHaveBeenCalledTimes(1)
    await act(async () => { release() })
    expect(sw(host, 'Body measurements').getAttribute('aria-disabled')).toBe('false')
    tap(sw(host, 'Body measurements'))
    expect(mocks.setConsent).toHaveBeenCalledTimes(2)
    expect(mocks.setConsent).toHaveBeenLastCalledWith({ measures: false, photos: false, diet: true, assessments: false })
  })

  it('leaves only after the student confirms, then goes back to Settings with a fresh user', async () => {
    const host = await open()
    tap(button(host, 'Leave trainer'))
    expect(mocks.confirmSheet).toHaveBeenCalledTimes(1)
    expect(mocks.leaveTrainer).not.toHaveBeenCalled()
    const opts = mocks.confirmSheet.mock.calls[0][0]
    expect(opts.danger).toBe(true)
    await act(async () => { await opts.onConfirm() })
    expect(mocks.leaveTrainer).toHaveBeenCalledTimes(1)
    expect(mocks.api).toHaveBeenCalledWith('/api/me')
    expect(mocks.setUser).toHaveBeenCalledWith({ id: 'u1', name: 'Ana', role: 'student' })
    expect(mocks.nav).toHaveBeenCalledWith('/settings', { replace: true })
  })

  it('opens the agenda, and forgets it the moment the student leaves', async () => {
    store.user = { id: 'u1' }
    localStorage.setItem('gym_agenda_v1:u1', '{}')
    mocks.api.mockRejectedValue(new Error('offline'))
    const host = await open()
    tap(button(host, 'Appointments'))
    expect(mocks.nav).toHaveBeenCalledWith('/agenda', { state: { from: '/settings/my-trainer' } })
    tap(button(host, 'Leave trainer'))
    await act(() => mocks.confirmSheet.mock.calls[0][0].onConfirm())
    expect(localStorage.getItem('gym_agenda_v1:u1')).toBeNull()
  })

  it('stays put and says why when leaving fails', async () => {
    mocks.leaveTrainer.mockRejectedValue(fail(500, { error: 'boom' }))
    const host = await open()
    tap(button(host, 'Leave trainer'))
    await act(async () => { await mocks.confirmSheet.mock.calls[0][0].onConfirm() })
    expect(mocks.toast).toHaveBeenCalledWith('boom')
    expect(mocks.nav).not.toHaveBeenCalled()
    expect(mocks.setUser).not.toHaveBeenCalled()
  })

  it('says a student without a trainer is not linked, and shows nothing else', async () => {
    mocks.myTrainer.mockResolvedValue({ trainer: null, since: null, consent: { measures: false, photos: false, diet: false, at: null } })
    const host = await open()
    expect(host.textContent).toContain('You are not linked to a trainer.')
    expect(host.querySelectorAll('[role="switch"]').length).toBe(0)
    expect(button(host, 'Leave trainer')).toBeUndefined()
  })

  it('offers to try again when the load fails', async () => {
    mocks.myTrainer.mockRejectedValueOnce(fail(500, { error: 'down' }))
    const host = await open()
    expect(host.querySelector('[role="alert"]')).toBeTruthy()
    expect(host.querySelectorAll('[role="switch"]').length).toBe(0)
    tap(button(host, 'Try again'))
    await settle()
    expect(mocks.myTrainer).toHaveBeenCalledTimes(2)
    expect(host.textContent).toContain('Rui')
  })

  describe('the meal plan', () => {
    const keep = uid => writeDietCache(uid, { v: 1, at: 1, note: '', plan: { until: null, note: '', menus: [{ id: 'a', name: 'Day', meals: [] }] } })

    it('has a button only once there is a plan, which opens it', async () => {
      store.user = { id: 'u1' }
      let host = await open()
      expect(button(host, 'Meal plan')).toBeUndefined()
      keep('u1')
      host = await open()
      tap(button(host, 'Meal plan'))
      expect(mocks.nav).toHaveBeenCalledWith('/diet?tab=plan', { state: { from: '/settings/my-trainer' } })
    })

    it('forgets it the moment the student leaves, even when /api/me then fails', async () => {
      store.user = { id: 'u1' }
      keep('u1')
      mocks.api.mockRejectedValue(new Error('offline'))
      const host = await open()
      tap(button(host, 'Leave trainer'))
      await act(() => mocks.confirmSheet.mock.calls[0][0].onConfirm())
      expect(readDietCache('u1')).toBeNull()
    })
  })

  it('keeps the physical assessments when the student leaves: they stay theirs', async () => {
    store.user = { id: 'u1' }
    writeAssessmentCache('u1', [{ id: 'a1', date: '2026-01-10', profile: {}, values: {}, note: '', concludedAt: 5 }])
    const host = await open()
    tap(button(host, 'Leave trainer'))
    await act(() => mocks.confirmSheet.mock.calls[0][0].onConfirm())
    expect(mocks.leaveTrainer).toHaveBeenCalledTimes(1)
    expect(readAssessmentCache('u1')).toHaveLength(1)
  })
})
