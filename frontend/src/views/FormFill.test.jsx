// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { myForm, saveFormDraft, sendForm, withdrawForm, deleteForm } from '../lib/forms-api.js'
import { confirmSheet } from '../sheets.jsx'
import FormFill from './FormFill.jsx'

vi.mock('../lib/forms-api.js', () => ({ myForms: vi.fn(), myForm: vi.fn(), saveFormDraft: vi.fn(), sendForm: vi.fn(), withdrawForm: vi.fn(), deleteForm: vi.fn() }))
vi.mock('../sheets.jsx', () => ({ confirmSheet: vi.fn() }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const questions = [
  { id: 'goal', type: 'text', label: 'Your goal?', required: true },
  { id: 'heart', type: 'yesno', label: 'Heart problem?', required: true },
  { id: 'sleep', type: 'number', label: 'Hours of sleep?', required: false },
  { id: 'stress', type: 'single', label: 'Stress?', required: false, options: ['Low', 'High'] },
  { id: 'sports', type: 'multi', label: 'Sports?', required: false, options: ['Run', 'Swim'] },
  { id: 'born', type: 'date', label: 'Since when?', required: false },
]
const record = (over = {}) => ({ id: 'f', name: 'Anamnesis', status: 'pending', askedAt: 1, sentAt: null, withdrawnAt: null, questions, answers: {}, ...over })
const got = (over, trainerName = 'Rui') => ({ form: record(over), trainerName })
const offline = () => new TypeError('Failed to fetch')
const refused = (code, status = 400) => Object.assign(new Error(code), { status, data: { code } })
const later = () => { let done, fail; const promise = new Promise((a, b) => { done = a; fail = b }); return { promise, done, fail } }

// The unsent answers live in the module for as long as the app does: each test has its own questionnaire.
let n = 0, fid, host, root, at
const toast = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  fid = 'f' + (++n)
  myForm.mockResolvedValue(got())
  saveFormDraft.mockResolvedValue({ ok: true })
  sendForm.mockResolvedValue({ form: { id: 'f', name: 'Anamnesis', status: 'sent', askedAt: 1, sentAt: 2, withdrawnAt: null } })
  useUI.setState({ toast })
  useStore.setState({ user: { id: 's1', role: 'student', trainer: { name: 'Rui' } } })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useStore.setState({ user: null }); vi.useRealTimers() })

const Where = () => { at = useLocation().pathname; return null }
const open = (entries = ['/forms/' + fid]) => act(async () => root.render(<MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
  <Where />
  <Routes><Route path="/forms/:fid" element={<FormFill />} /><Route path="*" element={null} /></Routes>
</MemoryRouter>))
const leave = () => act(async () => { root.unmount(); root = createRoot(host) })
const wait = (ms = 1000) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const run = fn => act(async () => { await fn() })
const text = () => host.textContent
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label)
const click = label => act(async () => button(label).click())
const field = label => host.querySelector(`[aria-label="${label}"]`)
const type = (label, value) => act(async () => {
  const el = field(label)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const confirm = () => confirmSheet.mock.calls.at(-1)[0].onConfirm()
const fill = async () => { await type('Your goal?', 'Strength'); await click('No') }

describe('saving as they type', () => {
  it('saves once, a second after the last change, and only then says so', async () => {
    await open()
    await type('Your goal?', 'Str')
    await wait(900)
    await type('Your goal?', 'Strength')
    await wait(900)
    expect(saveFormDraft).not.toHaveBeenCalled()
    expect(text()).not.toContain('Saved')
    await wait(100)
    expect(saveFormDraft.mock.calls).toEqual([[fid, { goal: 'Strength' }]])
    expect(text()).toContain('Saved')
    await type('Your goal?', 'Strength!')
    expect(text()).not.toContain('Saved')
  })

  it('sends every type of answer in the shape the server takes', async () => {
    await open()
    await type('Your goal?', 'Strength')
    await click('Yes')
    await type('Details (optional)', 'murmur')
    await type('Hours of sleep?', '7,5')
    await click('High')
    await click('Swim')
    await click('Run')
    await type('Since when?', '2026-01-31')
    await wait()
    expect(saveFormDraft).toHaveBeenLastCalledWith(fid, { goal: 'Strength', heart: { yes: true, detail: 'murmur' }, sleep: 7.5, stress: 'High', sports: ['Run', 'Swim'], born: '2026-01-31' })
    await click('High')
    await click('No')
    await wait()
    const answers = saveFormDraft.mock.calls.at(-1)[1]
    expect(answers).not.toHaveProperty('stress')
    expect(answers.heart).toEqual({ yes: false })
    expect(field('Details (optional)')).toBeNull()
  })

  it('limits what the text fields hold', async () => {
    await open()
    await click('Yes')
    expect(field('Your goal?').maxLength).toBe(2000)
    expect(field('Details (optional)').maxLength).toBe(500)
  })

  it('says a failed save is not saved, keeps the text, and the next change saves', async () => {
    saveFormDraft.mockRejectedValueOnce(offline())
    await open()
    await type('Your goal?', 'Strength')
    await wait()
    expect(text()).toContain('Not saved yet. Check your connection.')
    expect(text()).not.toContain('Saved')
    expect(field('Your goal?').value).toBe('Strength')
    await type('Your goal?', 'Strength and size')
    await wait()
    expect(saveFormDraft).toHaveBeenLastCalledWith(fid, { goal: 'Strength and size' })
    expect(text()).not.toContain('Not saved yet')
    expect(text()).toContain('Saved')
  })

  it('a refusal is not put down to the connection, and leaving does not send it again', async () => {
    saveFormDraft.mockRejectedValue(refused('bad-answers'))
    await open()
    await type('Your goal?', 'x')
    await wait()
    expect(text()).toContain('Could not save. Try again.')
    expect(text()).not.toContain('Not saved yet')
    await leave()
    expect(saveFormDraft).toHaveBeenCalledTimes(1)
  })

  it('never has two saves in the air, and the last change is the one saved', async () => {
    const first = later()
    saveFormDraft.mockReturnValueOnce(first.promise)
    await open()
    await type('Your goal?', 'a')
    await wait()
    await type('Your goal?', 'ab')
    await wait()
    await type('Your goal?', 'abc')
    await wait()
    expect(saveFormDraft).toHaveBeenCalledTimes(1)
    await run(() => first.done({ ok: true }))
    expect(saveFormDraft.mock.calls.map(c => c[1].goal)).toEqual(['a', 'abc'])
    expect(text()).toContain('Saved')
  })

  it('saves on leaving', async () => {
    await open()
    await type('Your goal?', 'Strength')
    await leave()
    expect(saveFormDraft.mock.calls).toEqual([[fid, { goal: 'Strength' }]])
  })

  it('a save that failed, left and opened again, keeps the newer text and tries again', async () => {
    myForm.mockResolvedValue(got({ answers: { goal: 'old' } }))
    saveFormDraft.mockRejectedValue(offline())
    await open()
    await type('Your goal?', 'new')
    await wait()
    await leave()
    saveFormDraft.mockResolvedValue({ ok: true })
    await open()
    expect(field('Your goal?').value).toBe('new')
    expect(saveFormDraft).toHaveBeenLastCalledWith(fid, { goal: 'new' })
    expect(text()).toContain('Saved')
  })

  it('left with a save in the air and opened again, sends no second one and shows the newer text', async () => {
    myForm.mockResolvedValue(got({ answers: { goal: 'old' } }))
    const first = later(), read = later()
    saveFormDraft.mockReturnValueOnce(first.promise)
    await open()
    await type('Your goal?', 'new')
    await wait()
    await leave()
    myForm.mockReturnValue(read.promise)
    await open()
    await run(() => first.done({ ok: true }))
    await run(() => read.done(got({ answers: { goal: 'old' } })))   // answered before the save landed
    expect(field('Your goal?').value).toBe('new')
    expect(saveFormDraft).toHaveBeenCalledTimes(1)
  })

  it('a save that fails after the screen is gone is still said', async () => {
    saveFormDraft.mockRejectedValue(offline())
    await open()
    await type('Your goal?', 'x')
    await leave()
    expect(toast).toHaveBeenCalledWith('Not saved yet. Check your connection.')
  })

  it("never sends one account's answers as another", async () => {
    await open()
    await type('Your goal?', 'mine')
    await act(async () => useStore.setState({ user: { id: 's2', role: 'student', trainer: { name: 'Rui' } } }))
    await wait()
    expect(saveFormDraft).not.toHaveBeenCalled()
    expect(field('Your goal?').value).toBe('')
  })

  it.each([
    ['a cancelled request', refused('cancelled'), 'Your trainer cancelled this request'],
    ['a request that is gone', refused('', 404), 'This questionnaire is no longer available.'],
    ['a cancel answered with a 404', refused('cancelled', 404), 'Your trainer cancelled this request'],
    ['a trainer no longer linked', refused('not-linked'), 'Can no longer be sent'],
    ['one sent elsewhere', refused('already-sent'), 'Already sent from another device'],
  ])('stops saving after %s, and keeps the text', async (_, error, message) => {
    saveFormDraft.mockRejectedValue(error)
    await open()
    await type('Your goal?', 'Strength')
    await wait()
    expect(text()).toContain(message)
    expect(field('Your goal?').value).toBe('Strength')
    expect(button('Send')).toBeUndefined()
    await type('Your goal?', 'Strength 2')
    await wait()
    await leave()
    expect(saveFormDraft).toHaveBeenCalledTimes(1)
  })

  it('a number that is not one is marked, left out and never "Saved", there or on coming back', async () => {
    await open()
    await type('Hours of sleep?', 'abc')
    await wait()
    expect(saveFormDraft.mock.calls).toEqual([[fid, {}]])
    expect(field('Hours of sleep?').getAttribute('aria-invalid')).toBe('true')
    expect(text()).toContain('Type a number')
    expect(text()).not.toContain('Saved')
    await leave()
    await open()
    expect(field('Hours of sleep?').value).toBe('abc')
    expect(text()).not.toContain('Saved')
  })
})

// The retry goes over every draft left in the module, so only this test's questionnaire is counted.
const puts = () => saveFormDraft.mock.calls.filter(c => c[0] === fid)
const online = () => act(async () => { window.dispatchEvent(new Event('online')) })

describe('a save that failed is tried again by itself', () => {
  const visibility = state => act(async () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  afterEach(() => { delete document.visibilityState })
  const failOnce = async (error = offline()) => {
    saveFormDraft.mockRejectedValueOnce(error)
    await open()
    await type('Your goal?', 'Strength')
    await wait()
  }

  it.each([['the connection is back', online], ['the page is visible again', () => visibility('visible')]])('when %s', async (_, back) => {
    await failOnce()
    await back()
    expect(puts()).toEqual([[fid, { goal: 'Strength' }], [fid, { goal: 'Strength' }]])
    expect(text()).toContain('Saved')
    await back()
    expect(puts()).toHaveLength(2)
  })

  it('also after the screen was left, but not while the page is hidden', async () => {
    await failOnce()
    saveFormDraft.mockRejectedValueOnce(offline())
    await leave()
    await visibility('hidden')
    expect(puts()).toHaveLength(2)
    await online()
    expect(puts()).toHaveLength(3)
  })

  it('not for a draft that was saved, but for a number that is not one', async () => {
    await open()
    await type('Hours of sleep?', 'abc')
    await wait()
    await online()
    await visibility('visible')
    expect(puts()).toHaveLength(1)
  })

  it('with one save in the air at most', async () => {
    await failOnce()
    saveFormDraft.mockReturnValueOnce(later().promise)
    await online()
    await online()
    await visibility('visible')
    expect(puts()).toHaveLength(2)
  })

  it.each([['a refusal of what was typed', refused('bad-answers')], ['a stop', refused('cancelled')]])('not after %s', async (_, error) => {
    await failOnce(error)
    await online()
    expect(puts()).toHaveLength(1)
  })

  it('not while a send is under way, nor once it went', async () => {
    await failOnce()
    const post = later()
    sendForm.mockReturnValue(post.promise)
    await click('No')
    await click('Send')
    await run(() => { confirm() })
    await online()
    await run(() => post.done({ form: { status: 'sent', sentAt: 2 } }))
    await online()
    expect(puts()).toHaveLength(1)
  })

  it("not under another account's session", async () => {
    await failOnce()
    await act(async () => useStore.setState({ user: { id: 's2', role: 'student', trainer: { name: 'Rui' } } }))
    await online()
    expect(puts()).toHaveLength(1)
  })
})

describe('text that can no longer be saved', () => {
  const LOST = 'Your last changes were not saved.'
  const failAndLeave = async () => {
    saveFormDraft.mockRejectedValue(offline())
    await open()
    await type('Your goal?', 'Strength')
    await wait()
    await leave()
  }

  it.each([
    ['cancelled', () => myForm.mockResolvedValue(got({ status: 'cancelled' }))],
    ['sent from elsewhere', () => myForm.mockResolvedValue(got({ status: 'sent', sentAt: 2, answers: { goal: 'other' } }))],
    ['without a trainer', () => myForm.mockResolvedValue(got({}, null))],
    ['gone', () => myForm.mockRejectedValue(refused('', 404))],
  ])('is said on coming back to one %s', async (_, change) => {
    await failAndLeave()
    change()
    await open()
    expect(text()).toContain(LOST)
    await leave()
    await open()
    expect(text()).not.toContain(LOST)   // said once: the draft is gone
  })

  it.each([
    ['cancelled', refused('cancelled'), 'Your trainer cancelled this request', () => myForm.mockResolvedValue(got({ status: 'cancelled' }))],
    ['gone', refused('', 404), 'This questionnaire is no longer available.', () => myForm.mockRejectedValue(refused('', 404))],
  ])('is said on coming back after a retry was refused with nobody on the screen: %s', async (_, error, message, change) => {
    await failAndLeave()
    saveFormDraft.mockRejectedValue(error)
    await online()
    expect(toast).toHaveBeenCalledWith(message)
    const before = puts().length
    await online()
    change()
    await open()
    expect(text()).toContain(LOST)
    expect(puts()).toHaveLength(before)
  })

  it('refused with nobody on the screen and writable again, keeps the text, says so and waits for an edit', async () => {
    await failAndLeave()
    saveFormDraft.mockRejectedValue(refused('not-linked'))
    await online()
    const before = puts().length
    saveFormDraft.mockResolvedValue({ ok: true })
    await open()
    expect(field('Your goal?').value).toBe('Strength')
    expect(text()).toContain('Could not save. Try again.')
    expect(puts()).toHaveLength(before)
    await type('Your goal?', 'Strength again')
    await wait()
    expect(puts()).toHaveLength(before + 1)
    expect(text()).toContain('Saved')
  })

  it('is said when the save on leaving is refused while the screen loads again', async () => {
    const put = later(), read = later()
    saveFormDraft.mockReturnValueOnce(put.promise)
    await open()
    await type('Your goal?', 'Strength')
    await leave()
    myForm.mockReturnValue(read.promise)
    await open()
    await run(() => put.fail(refused('', 404)))
    await run(() => read.fail(refused('', 404)))
    expect(text()).toContain(LOST)
  })

  it('left while it loads, a 404 leaves the save on the way to say so', async () => {
    const read = later()
    await failAndLeave()
    const put = later()
    saveFormDraft.mockReturnValue(put.promise)
    myForm.mockReturnValue(read.promise)
    await open()
    await leave()
    await run(() => read.fail(refused('', 404)))
    toast.mockClear()
    await run(() => put.fail(refused('', 404)))
    expect(toast).toHaveBeenCalledWith('This questionnaire is no longer available.')
  })

  it('is not said again after a withdraw and a new send', async () => {
    withdrawForm.mockResolvedValue({ form: { id: 'f', name: 'Anamnesis', status: 'pending', askedAt: 1, sentAt: null, withdrawnAt: 3 } })
    await failAndLeave()
    myForm.mockResolvedValue(got({ status: 'sent', sentAt: 2, answers: { goal: 'other', heart: { yes: false } } }))
    await open()
    expect(text()).toContain(LOST)
    await click('Withdraw')
    await run(confirm)
    await click('Send')
    await run(confirm)
    expect(sendForm).toHaveBeenCalledTimes(1)
    expect(text()).not.toContain(LOST)
  })

  it('is not said when what was sent holds the same answers, nor with nothing unsaved', async () => {
    await failAndLeave()
    myForm.mockResolvedValue(got({ status: 'sent', sentAt: 2, answers: { goal: 'Strength' } }))
    await open()
    expect(text()).not.toContain(LOST)
    await leave()
    myForm.mockResolvedValue(got({ status: 'cancelled' }))
    await open()
    expect(text()).not.toContain(LOST)
  })
})

describe('sending', () => {
  it('with a required one missing or a number that is not one, marks it and calls nothing', async () => {
    const scrolled = vi.fn()
    HTMLElement.prototype.scrollIntoView = scrolled
    await open()
    await click('Send')
    expect(field('Your goal?').getAttribute('aria-invalid')).toBe('true')
    expect(scrolled.mock.contexts[0].dataset.q).toBe('goal')
    await fill()
    await type('Hours of sleep?', 'abc')
    await click('Send')
    expect(scrolled.mock.contexts.at(-1).dataset.q).toBe('sleep')
    expect(confirmSheet).not.toHaveBeenCalled()
    expect(sendForm).not.toHaveBeenCalled()
  })

  it('asks naming the trainer, sends once on a double confirm, and saves nothing after', async () => {
    await open()
    await fill()
    await click('Send')
    expect(confirmSheet.mock.calls[0][0].message).toBe('Rui will see these answers. They are information about your health. You can withdraw them later.')
    expect(sendForm).not.toHaveBeenCalled()
    await run(() => { confirm(); confirm() })
    await run(confirm)
    await wait(5000)
    await leave()
    expect(sendForm.mock.calls).toEqual([[fid, { goal: 'Strength', heart: { yes: false } }]])
    expect(saveFormDraft).not.toHaveBeenCalled()
  })

  it('then reads back what was sent, and it can be withdrawn and changed', async () => {
    withdrawForm.mockResolvedValue({ form: { id: 'f', name: 'Anamnesis', status: 'pending', askedAt: 1, sentAt: null, withdrawnAt: 3 } })
    await open()
    await fill()
    await click('Send')
    await run(confirm)
    expect(text()).toContain('Sent ')
    expect(text()).toContain('Strength')
    expect(field('Your goal?')).toBeNull()
    await click('Withdraw')
    expect(withdrawForm).not.toHaveBeenCalled()
    await run(confirm)
    expect(field('Your goal?').value).toBe('Strength')
    await click('Send')
    await run(confirm)
    expect(sendForm).toHaveBeenCalledTimes(2)
  })

  it('a withdraw whose answer is lost still lets them send again', async () => {
    withdrawForm.mockRejectedValue(offline())
    await open()
    await fill()
    await click('Send')
    await run(confirm)
    myForm.mockResolvedValue(got({ answers: { goal: 'Strength', heart: { yes: false } } }))
    await click('Withdraw')
    await run(confirm)
    await click('Send')
    await run(confirm)
    expect(sendForm).toHaveBeenCalledTimes(2)
  })

  it('an account switched while a send waits leaves the draft able to save again', async () => {
    const put = later()
    saveFormDraft.mockReturnValueOnce(put.promise)
    await open()
    await fill()
    await wait()
    await type('Your goal?', 'Strength, more')
    await click('Send')
    await run(() => { confirm() })
    const me = useStore.getState().user
    await act(async () => useStore.setState({ user: { id: 's2', role: 'student', trainer: { name: 'Rui' } } }))
    await run(() => put.done({ ok: true }))
    expect(sendForm).not.toHaveBeenCalled()
    await act(async () => useStore.setState({ user: me }))
    expect(saveFormDraft).toHaveBeenLastCalledWith(fid, { goal: 'Strength, more', heart: { yes: false } })
  })

  it('waits for the save under way, and does not call its own answer another device', async () => {
    const put = later()
    saveFormDraft.mockReturnValue(put.promise)
    await open()
    await fill()
    await wait()
    await click('Send')
    await run(() => { confirm() })
    expect(sendForm).not.toHaveBeenCalled()
    await run(() => put.fail(refused('already-sent')))
    expect(sendForm).toHaveBeenCalledTimes(1)
    expect(text()).not.toContain('another device')
  })

  it('a send that fails keeps the answers and saves them', async () => {
    sendForm.mockRejectedValue(offline())
    await open()
    await fill()
    await click('Send')
    await run(confirm)
    expect(toast).toHaveBeenCalledWith('Could not send. Try again.')
    expect(field('Your goal?').value).toBe('Strength')
    expect(saveFormDraft).toHaveBeenLastCalledWith(fid, { goal: 'Strength', heart: { yes: false } })
    sendForm.mockResolvedValue({ form: { status: 'sent', sentAt: 2 } })
    await click('Send')
    await run(confirm)
    expect(text()).toContain('Sent ')
  })

  it('an answer lost on the way is read again, and shown as sent', async () => {
    sendForm.mockRejectedValue(offline())
    await open()
    await fill()
    myForm.mockResolvedValue(got({ status: 'sent', sentAt: 2, answers: { goal: 'Strength' } }))
    await click('Send')
    await run(confirm)
    expect(text()).toContain('Sent ')
    expect(toast).not.toHaveBeenCalledWith('Could not send. Try again.')
  })

  it('a confirmation left open after the screen is gone sends nothing', async () => {
    await open()
    await fill()
    await click('Send')
    await leave()
    await run(confirm)
    expect(sendForm).not.toHaveBeenCalled()
  })
})

describe('left and opened again while something is on its way', () => {
  const reopen = async () => { await leave(); await open() }
  const sentNow = () => got({ status: 'sent', sentAt: 2, answers: { goal: 'Strength' } })

  it.each([['held draft', 0], ['nothing left to save', 1000]])('a send, with a %s: no fields until it lands, then "Sent", sent once', async (_, before) => {
    const post = later()
    sendForm.mockReturnValue(post.promise)
    await open()
    await fill()
    await wait(before)
    await click('Send')
    await run(() => { confirm() })
    await reopen()
    expect(text()).toContain('Loading')
    expect(field('Your goal?')).toBeNull()
    expect(button('Send')).toBeUndefined()
    expect(myForm).toHaveBeenCalledTimes(1)
    myForm.mockResolvedValue(sentNow())
    await run(() => post.done({ form: { status: 'sent', sentAt: 2 } }))
    expect(text()).toContain('Sent ')
    expect(field('Your goal?')).toBeNull()
    await wait(5000)
    expect(sendForm).toHaveBeenCalledTimes(1)
    expect(saveFormDraft).toHaveBeenCalledTimes(before ? 1 : 0)
  })

  it.each([['held draft', 0], ['nothing left to save', 1000]])('a send that then fails, with a %s: the form is back with the text', async (_, before) => {
    const post = later()
    sendForm.mockReturnValue(post.promise)
    await open()
    await fill()
    await wait(before)
    await click('Send')
    await run(() => { confirm() })
    await reopen()
    myForm.mockResolvedValue(got({ answers: before ? { goal: 'Strength', heart: { yes: false } } : {} }))
    await run(() => post.fail(refused('bad-answers')))
    expect(field('Your goal?').value).toBe('Strength')
    expect(button('Send')).toBeTruthy()
    expect(toast).toHaveBeenCalledWith('Could not send. Try again.')
    expect(saveFormDraft).toHaveBeenLastCalledWith(fid, { goal: 'Strength', heart: { yes: false } })
  })

  it('a withdraw: waits, then the form', async () => {
    const post = later()
    withdrawForm.mockReturnValue(post.promise)
    myForm.mockResolvedValue(sentNow())
    await open()
    await click('Withdraw')
    await run(() => { confirm() })
    await reopen()
    expect(text()).toContain('Loading')
    myForm.mockResolvedValue(got({ answers: { goal: 'Strength' } }))
    await run(() => post.done({ form: { status: 'pending', sentAt: null } }))
    expect(field('Your goal?').value).toBe('Strength')
  })

  it('a delete: waits, then says it is gone', async () => {
    const del = later()
    deleteForm.mockReturnValue(del.promise)
    await open()
    await click('Delete')
    await run(() => { confirm() })
    await reopen()
    expect(text()).toContain('Loading')
    myForm.mockRejectedValue(refused('', 404))
    await run(() => del.done({ ok: true }))
    expect(text()).toContain('This questionnaire is no longer available.')
    expect(at).toBe('/forms/' + fid)
  })

  it("one account's send does not hold up another's screen", async () => {
    sendForm.mockReturnValue(later().promise)
    await open()
    await fill()
    await click('Send')
    await run(() => { confirm() })
    await act(async () => useStore.setState({ user: { id: 's2', role: 'student', trainer: { name: 'Rui' } } }))
    expect(field('Your goal?').value).toBe('')
    expect(button('Send')).toBeTruthy()
  })
})

describe('reading, deleting', () => {
  it('with no trainer to send to, is read only: no Send, no Withdraw', async () => {
    for (const status of ['pending', 'sent']) {
      myForm.mockResolvedValue(got({ status, sentAt: status === 'sent' ? 2 : null, answers: { goal: 'Strength' } }, null))
      await open()
      expect(text()).toContain('Strength')
      expect(field('Your goal?')).toBeNull()
      expect(button('Send')).toBeUndefined()
      expect(button('Withdraw')).toBeUndefined()
      expect(button('Delete')).toBeTruthy()
      await leave()
    }
    expect(text()).not.toContain('Saved')
  })

  it('a cancelled one says so', async () => {
    myForm.mockResolvedValue(got({ status: 'cancelled' }))
    await open()
    expect(text()).toContain('Cancelled by your trainer')
  })

  it('deletes after the question, saves nothing, and goes back where it came from', async () => {
    deleteForm.mockResolvedValue({ ok: true })
    await open(['/home', { pathname: '/forms/' + fid, state: { from: '/home' } }])
    expect(host.querySelector('[data-back]').getAttribute('data-back')).toBe('/home')
    await type('Your goal?', 'x')
    await click('Delete')
    expect(deleteForm).not.toHaveBeenCalled()
    await run(() => { confirm(); confirm() })
    await wait()
    expect(deleteForm.mock.calls).toEqual([[fid]])
    expect(saveFormDraft).not.toHaveBeenCalled()
    expect(at).toBe('/home')
  })

  it('a questionnaire that is gone says so; one that cannot be read offers to try again', async () => {
    myForm.mockRejectedValueOnce(offline()).mockRejectedValue(refused('', 404))
    await open()
    expect(text()).toContain('Could not load')
    await click('Try again')
    expect(text()).toContain('This questionnaire is no longer available.')
    expect(host.querySelector('[data-back]').getAttribute('data-back')).toBe('/forms')
  })
})
