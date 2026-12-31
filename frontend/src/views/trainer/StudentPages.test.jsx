// @vitest-environment happy-dom
// The trainer's page of a student, in the whole app: its session belongs to App's own location, and
// App draws each tab as a new page.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  listStudents: vi.fn(), getStudentData: vi.fn(), getNotes: vi.fn(), saveNotes: vi.fn(), updateStudent: vi.fn(), unlinkStudent: vi.fn(),
  getRx: vi.fn(), publishRx: vi.fn(), getEngagement: vi.fn(), getDiet: vi.fn(), getFoods: vi.fn(),
}))
const money = vi.hoisted(() => ({ getBilling: vi.fn(), invoiceAction: vi.fn() }))
const agenda = vi.hoisted(() => ({ getAgenda: vi.fn(), putAppointment: vi.fn() }))
vi.mock('../../lib/agenda-api.js', async load => ({ ...(await load()), ...agenda }))
vi.mock('../../lib/billing-api.js', async load => ({ ...(await load()), ...money }))
vi.mock('../../lib/trainer-api.js', async load => ({ ...(await load()), ...mocks }))
vi.mock('../../lib/api.js', async load => ({ ...(await load()), api: vi.fn(async () => ({})), apiBlob: vi.fn(async () => { throw new Error('offline') }), beacon: vi.fn() }))
vi.mock('../../lib/files-api.js', () => ({ listFiles: vi.fn(async () => ({ files: [] })), sendFile: vi.fn(), fetchFile: vi.fn(), removeFile: vi.fn() }))
vi.mock('../../lib/sound.js', async load => ({ ...(await load()), beep: vi.fn(), chime: vi.fn(), vibrate: vi.fn(), alertBuzz: vi.fn(), unlock: vi.fn() }))
// Two screens that show, as they draw, what a student's page changes outside React.
vi.mock('../Settings.jsx', async () => ({ SettingsRoute: (await import('./StudentPages.probe.test-util.jsx')).default }))
vi.mock('./PrescriptionWorkspace.jsx', async load => ({ ...(await load()), default: (await import('./StudentPages.probe.test-util.jsx')).default }))

import App from '../../App.jsx'
import { MemoryRouter } from 'react-router-dom'
import StudentSummary from './StudentSummary.jsx'
import { DEF, useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { EXDB, EXIDX } from '../../lib/exercises.js'
import { BACK_PREVIEW_EVENT } from '../../lib/edge-swipe-back.js'
import { dropStudentSession } from '../../lib/student-session.js'
import { studentViewOpen } from '../../lib/student-view-open.js'

const SENTINEL = 'TRAINER-SENTINEL'
const LIFT = EXDB.find(e => e.eq === 'barbell' && e.bp !== 'cardio').id
const at = (d, h = 9) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).getTime()
const session = (id, d, name, extra = {}) => ({
  id, d, start: at(d), end: at(d, 10), name, prs: [], routineId: 'r1', routineIds: ['r1'],
  entries: [{ id: LIFT, target: { mode: 'reps' }, sets: [{ w: 50, r: 10, done: true }] }, { id: 'c1', target: { mode: 'reps' }, sets: [{ w: 20, r: 5, done: true }] }], ...extra,
})
const message = (n, text) => ({ toTrainer: { text, at: n } })
const student = who => ({
  unit: 'kg', wdec: 2, weekStart: 0, targetW: 70, bodyweight: [{ d: '2026-09-10', w: 72.25 }],
  routines: [{ id: 'r1', name: who + ' legs', ex: [] }],
  customEx: [{ id: 'c1', n: 'move of ' + who, custom: true, bp: 'chest' }],
  workouts: [
    session('w1', '2026-09-01', who + ' first', message(9, 'written last')),
    ...[2, 3, 4, 5, 6].map(n => session('w' + n, '2026-09-0' + n, who + ' day ' + n, message(n, 'note ' + n))),
    session('w9', '2026-09-14', who + ' push'),
  ],
})
const answer = (who = 'Bia') => ({ data: student(who), shares: { measures: true, photos: true, extras: true }, linkedAt: at('2026-06-01'),
  versions: [{ v: 1, at: at('2026-06-01'), start: null, phases: [{ weeks: 0, days: [0, 1, 3, 5] }] }] })
const bia = { id: 'b', name: 'Bia', status: 'active', phone: '11 98765-4321', inactive: false, created: at('2026-06-01'), linkedAt: at('2026-06-01') }
const caio = { ...bia, id: 'c', name: 'Caio', phone: null }
const dora = { ...bia, id: 'd', name: 'Dora', status: 'unlinked' }
const ana = { id: 'a', name: 'Ana', status: 'invited', phone: null, inactive: false, created: at('2026-09-01'), linkedAt: null }
const owed = (id, status, due, amount = 10000) => ({ id, code: 'code-' + id, status, amount, due, description: '', planId: null })
const billed = ({ id, name, status, phone }, invoices = [], over) => ({ id, name, status, phone, inactive: false, subscription: null, block: { on: false, paused: false }, invoices, ...over })
const billing = (...students) => ({ settings: { pix: null, tz: 'UTC', advanceDays: 5, blockDays: 7, plans: [] }, today: '2026-09-16', students })
const rx = { _rev: 4, current: 1, versions: [{ v: 1, at: at('2026-06-01'), note: '' }],
  draft: { updated: 1, program: { start: null, phases: [{ id: 'p1', name: '', weeks: 0, bundle: { opengym_plan: 1, unit: 'kg', week: {}, customEx: [], routines: [{ id: 'r', name: 'Push', ex: [{ id: LIFT }] }] } }] } } }

let host, root, original
const settle = async (n = 4) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) }) }
const until = async ok => { for (let i = 0; i < 200 && !ok(); i++) await act(async () => { await new Promise(r => setTimeout(r, 25)) }); expect(ok()).toBeTruthy() }
const page = () => host.querySelector('#app > .page:not(.under)')
const text = () => page().textContent
const path = () => window.location.hash.slice(1)
const go = async to => { await act(async () => { window.location.hash = '#' + to; window.dispatchEvent(new PopStateEvent('popstate')) }); await settle() }
const button = (name, el = page()) => [...el.querySelectorAll('button, [role="button"]')].find(b => b.textContent.trim() === name || b.getAttribute('aria-label') === name)
const press = async (name, el) => { await act(async () => button(name, el).click()); await settle() }
const deactivate = async () => { await press('Deactivate'); await press('Deactivate', host.querySelector('#modal-root')) }
const card = title => [...page().querySelectorAll('.card')].find(c => c.querySelector('h2, strong')?.textContent === title)
const notes = () => page().querySelector('textarea')
const type = (el, value) => act(() => {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement
  Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const blur = async el => { await act(async () => el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))); await settle() }
const start = async (to, user = { id: 't1', name: SENTINEL, role: 'trainer', trainerStatus: 'approved' }) => {
  useStore.setState({ user })
  window.location.hash = '#' + to
  await act(async () => root.render(<App />))
  await settle()
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-09-16T12:00:00'))   // a Wednesday
  original = useStore.getState()
  useStore.setState({ ready: true, boot: vi.fn(), S: { ...structuredClone(DEF), wdec: 1, workouts: [session('w1', '2026-09-15', SENTINEL)], customEx: [{ id: 'c1', n: SENTINEL, custom: true }] } })
  useUI.setState({ sheets: [], toastMsg: '' })
  window.scrollTo = vi.fn()
  for (const f of [...Object.values(mocks), ...Object.values(money)]) f.mockReset()
  money.getBilling.mockResolvedValue(billing(...[ana, bia, caio, dora].map(s => billed(s))))
  agenda.getAgenda.mockReset().mockResolvedValue({ items: [], due: [] })
  agenda.putAppointment.mockReset().mockResolvedValue({ ok: true, clash: false })
  mocks.listStudents.mockResolvedValue([ana, bia, caio])
  mocks.getStudentData.mockImplementation(async id => answer(id === 'c' ? 'Caio' : 'Bia'))
  mocks.getNotes.mockResolvedValue({ text: 'bad knee', _rev: 2 })
  mocks.saveNotes.mockImplementation(async (sid, t, rev) => ({ text: t, _rev: rev + 1 }))
  mocks.updateStudent.mockImplementation(async (id, patch) => ({ student: { ...bia, id, ...patch } }))
  mocks.unlinkStudent.mockResolvedValue({ ok: true })
  mocks.getRx.mockResolvedValue({ rx })
  mocks.publishRx.mockResolvedValue({ rx, v: 2 })
  mocks.getEngagement.mockResolvedValue({ students: [] })
  mocks.getDiet.mockResolvedValue({ diet: { _rev: 0, draft: { plan: null, updated: 0 }, versions: [], current: null } })
  mocks.getFoods.mockResolvedValue({ _rev: 1, foods: [], measures: {} })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(async () => {
  act(() => { root.unmount(); dropStudentSession(); useStore.setState({ user: null }) })
  await settle(1)
  host.remove()
  useStore.setState(original)
  useUI.setState({ sheets: [] })
  localStorage.clear()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('the summary', () => {
  it('has the header, the week, the figures, the messages, the notes, the plan, the money and the options, in that order', async () => {
    await start('/students/b')
    await until(() => card('Training') && card('Assessments') && notes())
    expect(page().querySelector('h2').textContent).toBe('Bia')
    expect(text()).toContain('At risk')
    expect(page().querySelector('[data-back]').getAttribute('data-back')).toBe('/students')
    expect([...page().querySelectorAll('[data-week] [role="img"]')].map(e => e.getAttribute('aria-label'))).toEqual([
      'Sunday: Missed', 'Monday: Trained', 'Tuesday: Rest', 'Wednesday: Planned', 'Thursday: Rest', 'Friday: Planned', 'Saturday: Rest'])
    expect(text()).toContain('2 days since the last workout')
    expect(text()).toContain('1.8 per week on average')
    expect([...card('Recent messages').querySelectorAll('.tt')].map(e => e.textContent)).toEqual(['written last', 'note 6', 'note 5', 'note 4', 'note 3'])
    expect(notes().value).toBe('bad knee')
    const order = ['Week', 'Recent messages', 'Private notes', 'Training', 'Assessments', 'Finance', 'Options'].map(s => text().indexOf(s))
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(order.every(i => i >= 0)).toBe(true)
    expect(text()).not.toContain(SENTINEL)
    expect(text()).not.toContain('Read only')
  })

  it('a message opens its workout, read only', async () => {
    await start('/students/b')
    await until(() => card('Recent messages'))
    await act(async () => card('Recent messages').querySelector('[role="button"]').click())
    const sheet = host.querySelector('#modal-root')
    expect(sheet.textContent).toContain('Bia first')
    expect(sheet.textContent).toContain('move of Bia')
    expect(sheet.querySelector('textarea')).toBeNull()
  })

  it('publishing reads the student again, for the level and the week', async () => {
    await start('/students/b')
    await until(() => card('Training'))
    await press('Publish')
    await press('Publish', host.querySelector('#modal-root'))
    expect(mocks.publishRx).toHaveBeenCalledTimes(1)
    expect(mocks.getStudentData).toHaveBeenCalledTimes(2)
  })
})

describe('the meal plan', () => {
  it('has a card after the training one, only for an active student', async () => {
    await start('/students/b')
    await until(() => card('Meal plan'))
    expect(text().indexOf('Meal plan')).toBeGreaterThan(text().indexOf('Training'))
    expect(text().indexOf('Meal plan')).toBeLessThan(text().indexOf('Finance'))
    for (const [id, name] of [['a', 'Ana'], ['d', 'Dora']]) {
      mocks.listStudents.mockResolvedValue([ana, bia, caio, dora])
      await go('/students/' + id)
      await until(() => page().querySelector('h2')?.textContent === name && text().includes('Finance'))
      expect(card('Meal plan')).toBeUndefined()
    }
  })

  it('has the card on a summary with no training data too', async () => {
    await act(async () => root.render(<MemoryRouter><StudentSummary student={bia} /></MemoryRouter>))
    await settle()
    expect(host.textContent).toContain('Edit meal plan')
    expect(mocks.getStudentData).not.toHaveBeenCalled()
  })

  it('opens its own screen for an approved trainer, without reading the training data', async () => {
    await start('/students/b/diet')
    await until(() => page().querySelector('[data-day-total]'))
    expect(path()).toBe('/students/b/diet')
    expect(page().querySelector('h2').textContent).toBe('Bia')
    expect(mocks.getStudentData).not.toHaveBeenCalled()
  })
})

describe('the files', () => {
  const addFile = () => button('Add file')

  it('the summary of an active student has a "Files" button to their files, and back', async () => {
    await start('/students/b')
    await until(() => button('Files'))
    await press('Files')
    await until(addFile)
    expect(path()).toBe('/students/b/files')
    expect(page().querySelector('h2').textContent).toBe('Bia')
    await act(async () => page().querySelector('[data-back="/students/b"]').click()); await settle()
    expect(path()).toBe('/students/b')
    expect(mocks.getStudentData).toHaveBeenCalledTimes(1)
  })

  it('opened from a notification, at their own address', async () => {
    await start('/students/b/files')
    await until(addFile)
    expect(page().querySelector('h2').textContent).toBe('Bia')
  })
})

describe('booking', () => {
  it.each([['/students/b', 'b'], ['/students/a', 'a']])('%s books a time with that student', async (to, id) => {
    const toast = vi.spyOn(useUI.getState(), 'toast')
    await start(to)
    await until(() => card('Appointments'))
    await press('Book appointment')
    const sheet = host.querySelector('#modal-root')
    type(sheet.querySelector('[aria-label="Start time"]'), '10:00')
    await act(async () => sheet.querySelector('button[type="submit"]').click())
    await settle()
    expect(agenda.putAppointment.mock.calls[0][1]).toMatchObject({ kind: 'session', studentId: id, date: '2026-09-16', time: '10:00' })
    expect(useUI.getState().toastMsg).toBe('Saved')
    expect(toast.mock.calls).toEqual([['Saved']])
    toast.mockRestore()
  })

  it('says it is saved only when it is', async () => {
    agenda.putAppointment.mockRejectedValue(new Error('offline'))
    await start('/students/b')
    await until(() => card('Appointments'))
    useUI.setState({ toastMsg: '' })
    await press('Book appointment')
    await act(async () => host.querySelector('#modal-root button[type="submit"]').click())
    await settle()
    expect(agenda.putAppointment).toHaveBeenCalled()
    expect(useUI.getState().toastMsg).toBe('')
  })

  it('has no button for an inactive student', async () => {
    mocks.listStudents.mockResolvedValue([{ ...bia, inactive: true }])
    await start('/students/b')
    await until(() => card('Options'))
    expect(card('Appointments')).toBeUndefined()
    expect(button('Book appointment')).toBeUndefined()
  })
})

describe('the money', () => {
  const overdue = () => card('Overdue')

  it('an overdue invoice is at the top with its amount, until its payment is recorded', async () => {
    money.getBilling.mockResolvedValue(billing(billed(bia, [owed('i1', 'open', '2026-09-01', 12345), owed('i2', 'open', '2026-09-30')], { block: { on: true, paused: true } })))
    money.invoiceAction.mockResolvedValue({ student: billed(bia, [{ ...owed('i1', 'paid', '2026-09-01', 12345), paid: '2026-09-16', method: 'cash' }, owed('i2', 'open', '2026-09-30')], { block: { on: true, paused: false } }) })
    await start('/students/b')
    await until(() => card('Training') && overdue())
    expect(overdue().textContent).toContain('123.45')
    expect(page().querySelector('.card')).toBe(overdue())
    await press('Publish')
    expect(host.querySelector('#modal-root').textContent).toContain('New training and meal plans are paused for this student.')
    act(() => useUI.getState().closeAll())
    await press('Mark as paid', page().querySelector('[data-invoice="i1"]'))
    await press('Cash', host.querySelector('#modal-root'))
    expect(overdue()).toBeUndefined()
    act(() => useUI.getState().closeAll())
    await press('Publish')
    expect(host.querySelector('#modal-root').textContent).not.toContain('are paused')
    expect(money.getBilling).toHaveBeenCalledTimes(1)
  })

  it('reactivating reads it again: the server may have issued an invoice', async () => {
    await start('/students/b')
    await until(() => button('Deactivate'))
    await deactivate()
    expect(money.getBilling).toHaveBeenCalledTimes(2)
  })
})

describe('the tabs', () => {
  it('show the student, read only, from one read, and replace the history entry', async () => {
    await start('/students/b')
    await until(() => button('Activities'))
    const push = vi.spyOn(window.history, 'pushState')
    const before = useStore.getState().S
    for (const [name, to, shows] of [['Activities', 'activity', 'move of bia'], ['History', 'history', 'bia push'], ['Body', 'body', '72.25 kg']]) {
      await press(name)
      await until(() => text().toLowerCase().includes(shows))
      expect(path()).toBe('/students/b/' + to)
      expect(page().querySelector('h2').textContent).toBe('Bia')
      expect(text()).toContain('Read only')
      expect(text()).toContain('At risk')
      expect(text()).not.toContain(SENTINEL)
      for (const write of ['Check-in', 'Log a past workout', 'Performance report']) expect(button(write)).toBeUndefined()
    }
    await press('Summary')
    expect(path()).toBe('/students/b')
    expect(push).not.toHaveBeenCalled()
    expect(mocks.getStudentData).toHaveBeenCalledTimes(1)
    expect(mocks.listStudents).toHaveBeenCalledTimes(1)
    expect(useStore.getState().S).toBe(before)
  })

  it('the gallery has the name, and one way back: to Body', async () => {
    await start('/students/b/photos')
    await until(() => text().includes('Progress photos'))
    expect(page().querySelector('h2').textContent).toBe('Bia')
    expect([...page().querySelectorAll('[data-back]')].map(b => b.getAttribute('data-back'))).toEqual(['/students/b/body'])
    expect(page().querySelectorAll('h1, .hdr')).toHaveLength(0)
    await press('Body')
    expect(path()).toBe('/students/b/body')
  })

  it('the gallery has a way back to the list while it has nothing to show', async () => {
    const back = () => [...page().querySelectorAll('[data-back]')].map(b => b.getAttribute('data-back'))
    let fail
    mocks.getStudentData.mockImplementationOnce(() => new Promise((_, no) => { fail = no }))
    await start('/students/b/photos')
    expect(back()).toEqual(['/students'])
    await act(async () => fail(new Error('offline'))); await settle()
    expect(page().querySelector('[role="alert"]')).not.toBeNull()
    expect(back()).toEqual(['/students'])
    await go('/students/a/photos')
    await until(notes)
    expect(back()).toEqual(['/students'])
  })

  it('the header is as wide as the screen under it', async () => {
    await start('/students/b')
    await until(() => card('Training'))
    const narrow = () => !!page().querySelector('h2').closest('.narrow')
    expect(narrow()).toBe(true)
    await press('Body')
    expect(narrow()).toBe(false)
    await press('History')
    expect(narrow()).toBe(true)
  })
})

describe('the back arrow', () => {
  const arrow = () => page().querySelector('[data-back]')
  const row = name => [...page().querySelectorAll('[role="button"]')].find(r => r.textContent.includes(name))
  const open = async name => { await until(() => row(name)); await act(async () => row(name).click()); await until(() => card('Training')) }
  const engaged = { students: [{ id: 'b', linkedAt: at('2026-06-01'), trained: [{ d: '2026-08-30', start: null, end: null }], versions: [], messages: [] }] }

  it('goes back to Home, after other tabs and the gallery too', async () => {
    mocks.getEngagement.mockResolvedValue(engaged)
    await start('/home')
    await open('Bia')
    expect(arrow().getAttribute('data-back')).toBe('/home')
    await press('Body')
    await go('/students/b/photos')
    await press('Body')
    expect([arrow().getAttribute('data-back'), arrow().getAttribute('aria-label')]).toEqual(['/home', 'Home'])
    await act(async () => arrow().click()); await settle()
    expect(path()).toBe('/home')
  })

  it('goes back to the list as it was filtered; the page under a swipe is the list', async () => {
    mocks.getEngagement.mockResolvedValue(engaged)
    await start('/students?show=active')
    await open('Bia')
    // A bare path: App draws the page under the swipe from it.
    expect(arrow().getAttribute('data-back')).toBe('/students')
    await act(async () => { window.dispatchEvent(new CustomEvent(BACK_PREVIEW_EVENT, { detail: { path: '/students' } })) }); await settle()
    expect(host.querySelector('.page.under').textContent).toContain('New student')
    expect(path()).toBe('/students/b')
    await act(async () => arrow().click()); await settle()
    expect(path()).toBe('/students?show=active')
  })

  it('goes to the list from a direct address, whoever was opened before', async () => {
    mocks.getEngagement.mockResolvedValue(engaged)
    await start('/home')
    await open('Bia')
    await go('/students/c')
    expect(arrow().getAttribute('data-back')).toBe('/students')
  })
})

describe('an unlinked student', () => {
  beforeEach(() => mocks.listStudents.mockResolvedValue([ana, bia, dora]))

  it.each(['/students/d', '/students/d/body', '/students/d/photos'])('%s has the name, the status, the money and the notes, and asks for nothing else', async to => {
    await start(to)
    await until(notes)
    expect(page().querySelector('h2').textContent).toBe('Dora')
    expect(text()).toContain('Unlinked')
    expect(notes().value).toBe('bad knee')
    expect([...page().querySelectorAll('.card h2')].map(e => e.textContent)).toEqual(['Finance', 'Private notes'])
    expect(button('Files')).toBeUndefined()
    expect([...page().querySelectorAll('button')].map(b => b.getAttribute('aria-label') || b.textContent)).toEqual(['Students', 'New invoice'])
    expect(text()).not.toContain('not joined')
    expect(mocks.getStudentData).not.toHaveBeenCalled()
    expect(mocks.getRx).not.toHaveBeenCalled()
    type(notes(), 'came back?'); await blur(notes())
    expect(mocks.saveNotes.mock.calls).toEqual([['d', 'came back?', 2]])
  })

  it('whose account is gone keeps the money, with no notes: a payment is confirmed, an invoice cancelled', async () => {
    const left = { ...dora, gone: true }
    mocks.listStudents.mockResolvedValue([left])
    money.getBilling.mockResolvedValue(billing(billed(left, [owed('i1', 'review', '2026-09-01'), owed('i2', 'open', '2026-09-30')])))
    money.invoiceAction.mockResolvedValueOnce({ student: billed(left, [{ ...owed('i1', 'paid', '2026-09-01'), paid: '2026-09-16', method: 'pix' }, owed('i2', 'open', '2026-09-30')]) })
      .mockResolvedValueOnce({ student: billed(left, [{ ...owed('i1', 'paid', '2026-09-01'), paid: '2026-09-16', method: 'pix' }, owed('i2', 'cancelled', '2026-09-30')]) })
    await start('/students/d')
    await until(() => button('Confirm payment'))
    expect(path()).toBe('/students/d')
    expect(page().querySelector('h2').textContent).toBe('Dora')
    expect(notes()).toBeNull()
    expect(mocks.getNotes).not.toHaveBeenCalled()
    await press('Confirm payment')
    expect(button('Confirm payment')).toBeUndefined()
    await press('Cancel invoice')
    await press('Cancel invoice', host.querySelector('#modal-root'))
    expect(money.invoiceAction.mock.calls).toEqual([['d', 'i1', 'confirm'], ['d', 'i2', 'cancel']])
    expect(button('Cancel invoice')).toBeUndefined()
  })

  it('an id with no record goes back to the list', async () => {
    mocks.listStudents.mockResolvedValue([bia])
    await start('/students/d')
    await until(() => path() === '/students')
  })
})

describe('leaving', () => {
  it.each(['/students/b/plan', '/settings'])('%s draws with nothing of the student left, open sheets included', async to => {
    await start('/settings')   // its chunk is in: the page after this draws at once, before App drops the student
    await until(() => host.querySelector('[data-probe]'))
    await go('/students/b/body')
    await until(() => text().includes('72.25 kg'))
    act(() => { useUI.getState().openSheet(() => <p>a sheet</p>) })
    await go(to)
    expect(host.querySelector('[data-probe]').textContent).toBe('decimals 1, guests 0')
    expect(useUI.getState().sheets).toEqual([])
  })

  it('a slow answer for one student never shows on the next', async () => {
    let late
    mocks.getStudentData.mockImplementationOnce(() => new Promise(r => { late = r }))
    await start('/students/b')
    await go('/students/c')
    await until(() => text().includes('2 days since'))
    await act(async () => late(answer('Bia'))); await settle()
    expect(page().querySelector('h2').textContent).toBe('Caio')
    expect(Object.values(EXIDX).some(e => e.n === 'move of Bia')).toBe(false)
  })

  it('a 404 goes back to the list', async () => {
    mocks.getStudentData.mockRejectedValue(Object.assign(new Error('x'), { status: 404, data: {} }))
    await start('/students/b/body')
    await until(() => path() === '/students')
    expect(text()).toContain('New student')
  })

  it('signing out takes it away', async () => {
    await start('/students/b/body')
    await until(() => studentViewOpen())
    await act(async () => useStore.setState({ user: null })); await settle()
    expect(studentViewOpen()).toBe(false)
    expect(host.textContent).not.toContain('Bia')
  })

  it('the page under a back swipe opens nothing', async () => {
    await start('/students/b/plan')
    await act(async () => { window.dispatchEvent(new CustomEvent(BACK_PREVIEW_EVENT, { detail: { path: '/students/b' } })) }); await settle()
    expect(host.querySelector('.page.under')).not.toBeNull()
    expect(mocks.listStudents).not.toHaveBeenCalled()
  })

  it.each([
    ['a signed-out visitor', null],
    ['a student', { id: 's', name: 'Lee', role: 'student' }],
    ['a pending trainer', { id: 'p', name: 'Lee', role: 'trainer', trainerStatus: 'pending' }],
  ])('%s starts no session', async (_, user) => {
    await start('/students/b/body', user)
    expect(mocks.listStudents).not.toHaveBeenCalled()
    expect(mocks.getStudentData).not.toHaveBeenCalled()
  })
})

describe('a failure', () => {
  it('keeps the name, and tries again', async () => {
    mocks.getStudentData.mockRejectedValueOnce(new Error('offline'))
    await start('/students/b/history')
    await until(() => page().querySelector('[role="alert"]'))
    expect(page().querySelector('h2').textContent).toBe('Bia')
    await press('Try again')
    await until(() => text().includes('Bia push'))
  })
})

describe('the private notes', () => {
  const ready = async () => { await start('/students/b'); await until(notes) }

  it('are saved on blur', async () => {
    await ready()
    type(notes(), 'better knee')
    expect(mocks.saveNotes).not.toHaveBeenCalled()
    await blur(notes())
    expect(mocks.saveNotes.mock.calls).toEqual([['b', 'better knee', 2]])
  })

  it('are saved when the page goes without a blur', async () => {
    await ready()
    type(notes(), 'typed, then back')
    await go('/students')
    expect(mocks.saveNotes.mock.calls).toEqual([['b', 'typed, then back', 2]])
  })

  it('take the newer text on a conflict, and say so', async () => {
    mocks.saveNotes.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 409, data: { notes: { text: 'from the tablet', _rev: 8 } } }))
    await ready()
    type(notes(), 'mine'); await blur(notes())
    expect(notes().value).toBe('from the tablet')
    expect(useUI.getState().toastMsg).toBe('These notes changed on another device. The newer text is shown.')
  })

  it('keep what could not be saved, on the next visit too', async () => {
    mocks.saveNotes.mockRejectedValueOnce(new Error('offline'))
    await ready()
    type(notes(), 'offline text')
    await go('/students'); await go('/students/b')
    await until(notes)
    expect(notes().value).toBe('offline text')
    expect(card('Private notes').querySelector('[role="alert"]')).not.toBeNull()
    await press('Try again', card('Private notes'))
    expect(mocks.saveNotes).toHaveBeenLastCalledWith('b', 'offline text', 2)
    expect(card('Private notes').querySelector('[role="alert"]')).toBeNull()
  })
})

describe('the options', () => {
  it('WhatsApp follows the phone at once: gone when it is emptied, back when it is typed', async () => {
    const openWindow = vi.spyOn(window, 'open').mockReturnValue(null)
    await start('/students/b')
    await until(() => button('WhatsApp'))
    await press('WhatsApp')
    expect(openWindow.mock.calls[0][0]).toBe('https://wa.me/5511987654321')
    const phone = () => page().querySelector('input[type="tel"]')
    type(phone(), ''); await press('Save')
    expect(mocks.updateStudent).toHaveBeenCalledWith('b', { phone: '' })
    expect(button('WhatsApp')).toBeUndefined()
    type(phone(), '+351 912 345 678'); await press('Save')
    expect(button('WhatsApp')).toBeTruthy()
    expect(mocks.listStudents).toHaveBeenCalledTimes(1)
  })

  it('no phone, no WhatsApp button', async () => {
    await start('/students/c')
    await until(() => card('Training'))
    expect(button('WhatsApp')).toBeUndefined()
  })

  it('deactivates, and offers to reactivate', async () => {
    await start('/students/b')
    await until(() => button('Deactivate'))
    await press('Deactivate')
    const sheet = host.querySelector('#modal-root')
    expect(sheet.textContent).toContain('Deactivate Bia?')
    expect(sheet.textContent).toContain('Appointments after today leave the agenda.')
    await press('Cancel', sheet)
    expect(mocks.updateStudent).not.toHaveBeenCalled()
    await deactivate()
    expect(mocks.updateStudent).toHaveBeenCalledWith('b', { inactive: true })
    await press('Reactivate')
    expect(mocks.updateStudent).toHaveBeenLastCalledWith('b', { inactive: false })
  })

  it('unlinks after asking, and goes back to the list', async () => {
    await start('/students/b')
    await until(() => button('Unlink'))
    await press('Unlink')
    expect(mocks.unlinkStudent).not.toHaveBeenCalled()
    await press('Unlink', host.querySelector('#modal-root'))
    expect(mocks.unlinkStudent).toHaveBeenCalledWith('b')
    expect(path()).toBe('/students')
  })
})

describe('an invited student', () => {
  it('is made inactive and active again, and stays invited', async () => {
    mocks.updateStudent.mockImplementation(async (id, patch) => ({ student: { ...ana, ...patch } }))
    await start('/students/a')
    await until(() => button('Deactivate'))
    await deactivate()
    expect(mocks.updateStudent).toHaveBeenCalledWith('a', { inactive: true })
    expect(text()).toContain('Invite pending')
    expect(button('Unlink')).toBeUndefined()
    expect(button('Files')).toBeUndefined()
    await press('Reactivate')
    expect(mocks.updateStudent).toHaveBeenLastCalledWith('a', { inactive: false })
    expect(button('Deactivate')).toBeTruthy()
  })

  it.each(['/students/a', '/students/a/body'])('%s has the explanation, the phone and the notes, and asks for no data', async to => {
    await start(to)
    await until(notes)
    expect(page().querySelector('h2').textContent).toBe('Ana')
    expect(text()).toContain('Invite pending')
    expect(text()).toContain('This student has not joined yet')
    expect(page().querySelector('input[type="tel"]')).not.toBeNull()
    for (const no of ['Unlink', 'History', 'Edit plan', 'Check-in']) expect(button(no)).toBeUndefined()
    expect(mocks.getStudentData).not.toHaveBeenCalled()
    expect(mocks.getRx).not.toHaveBeenCalled()
  })
})
