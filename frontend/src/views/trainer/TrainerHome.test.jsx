// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../../lib/program.js'
import { fmtDate, todayISO } from '../../lib/format.js'
import { fmtBRL } from '../../lib/money.js'
import { dateOf } from '../../components/VersionsSheet.jsx'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import TrainerHome from './TrainerHome.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const api = vi.hoisted(() => ({ listStudents: vi.fn(), getEngagement: vi.fn() }))
const getBilling = vi.hoisted(() => vi.fn())
const getAgenda = vi.hoisted(() => vi.fn())
vi.mock('../../lib/agenda-api.js', async load => ({ ...(await load()), getAgenda }))
vi.mock('../../lib/billing-api.js', async load => ({ ...(await load()), getBilling }))
vi.mock('../../lib/trainer-api.js', async load => ({ ...(await load()), ...api }))

const ago = n => addDays(todayISO(), -n)
const at = iso => new Date(iso + 'T12:00:00').getTime()
const people = {}
const person = (id, trained, { linked = 100, messages = [], entry = {}, ...over } = {}) => {
  people[id] = {
    student: { id, name: id, status: 'active', phone: null, created: at(ago(linked)), linkedAt: at(ago(linked)), inactive: false, ...over },
    sent: { id, linkedAt: at(ago(linked)), trained: trained.map(n => ({ d: ago(n), start: null, end: null })), messages,
      versions: [{ at: at(ago(90)), start: null, phases: [{ weeks: 0, days: [0, 1, 2, 3, 4, 5, 6] }] }], ...entry },
  }
}
const message = (text, when) => ({ workoutId: 'w' + when, d: ago(when), start: null, name: 'Push', text, at: at(ago(when)) })
const days = n => Array.from({ length: n }, (_, i) => i + 1)
const answer = () => {
  api.listStudents.mockResolvedValue(Object.values(people).map(p => p.student))
  api.getEngagement.mockResolvedValue({ students: Object.values(people).filter(p => p.sent && p.student.status === 'active').map(p => p.sent) })
}

let host, root
const Where = () => { const l = useLocation(); return <output>{l.pathname + l.search}</output> }
const mount = async () => {
  await act(async () => root.render(<MemoryRouter initialEntries={['/home']}>
    <Routes><Route path="/home" element={<TrainerHome />} /><Route path="*" element={null} /></Routes><Where />
  </MemoryRouter>))
  await act(() => new Promise(r => setTimeout(r, 0)))
}
const where = () => host.querySelector('output').textContent
const tiles = () => [...host.querySelectorAll('.tile')].map(x => [x.querySelector('.l').textContent, x.querySelector('.v').textContent])
const card = title => [...host.querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent === title)
const rows = title => [...card(title).querySelectorAll('[role="button"]')]
const button = text => [...host.querySelectorAll('button')].find(b => b.textContent === text)

beforeEach(() => {
  for (const id of Object.keys(people)) delete people[id]
  api.listStudents.mockReset(); api.getEngagement.mockReset()
  getBilling.mockReset().mockRejectedValue(new Error('offline'))   // Home is the same without it
  getAgenda.mockReset().mockResolvedValue({ items: [], due: [] })
  useUI.setState({ sheets: [] })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useUI.setState({ sheets: [] }) })

describe("the trainer's home", () => {
  beforeEach(() => {
    person('Risky', [16])
    person('Gone', [60])
    person('Longer', [], { linked: 80 })
    person('Slack', [1, 9], {})
    person('Steady', days(28), { messages: [message('Knee is fine', 3)] })
    person('Back', [2, 40], { messages: [message('I am back', 1)] })
    person('Away', [50], { inactive: true, messages: [message('Hidden', 1)] })
    person('Broken', [50], { entry: { unreadable: true, trained: [] } })
    person('Invited', [], { status: 'invited', linkedAt: null })
    person('Left', [50], { status: 'unlinked' })
    answer()
  })

  it('counts the active students of each level, and a tap opens the list on it', async () => {
    await mount()
    expect(tiles()).toEqual([['Dropped off', '2'], ['At risk', '2'], ['Back again', '1'], ['Wavering', '0'], ['Engaged', '1']])
    act(() => host.querySelectorAll('.tile')[1].click())
    expect(where()).toBe('/students?level=risk')
  })

  it('lists who needs attention, the longest stopped first, and opens the student', async () => {
    await mount()
    expect(rows('Needs attention').map(r => r.querySelector('strong').textContent)).toEqual(['Longer', 'Gone', 'Risky', 'Slack'])
    expect(rows('Needs attention')[0].textContent).toContain('Never trained')
    expect(rows('Needs attention')[2].textContent).toContain('16 days since the last workout')
    act(() => rows('Needs attention')[1].click())
    expect(where()).toBe('/students/Gone')
  })

  it("lists the week's messages, newest first, and opens the student", async () => {
    await mount()
    expect(rows('Messages this week').map(r => r.querySelector('strong').textContent)).toEqual(['Back', 'Steady'])
    expect(host.textContent).toContain('Knee is fine')
    expect(host.textContent).not.toContain('Hidden')
    act(() => rows('Messages this week')[1].click())
    expect(where()).toBe('/students/Steady')
  })

  it('a message on a workout with no date has the local day of its start', async () => {
    const start = new Date(ago(2) + 'T23:30:00').getTime()
    person('Late', [2], { messages: [{ ...message('Trained late', 0), d: null, start }] }); answer()
    await mount()
    expect(rows('Messages this week').find(r => r.textContent.includes('Trained late')).textContent).toContain(fmtDate(ago(2), true))
  })

  it('keeps nothing of the students in the store or on the device', async () => {
    const before = useStore.getState().S
    await mount()
    expect(useStore.getState().S).toBe(before)
    expect(JSON.stringify({ ...localStorage })).not.toContain('Knee is fine')
  })
})

describe('the money', () => {
  it('lists the payments to confirm even when the levels could not be read', async () => {
    person('Gone', [60])
    answer()
    api.getEngagement.mockRejectedValue(new Error('offline'))
    getBilling.mockResolvedValue({ settings: { advanceDays: 5 }, today: '2026-12-26', students: [bill('Gone', inv('review', '2026-12-10'))] })
    await mount()
    expect(tiles()).toEqual([])
    expect(button('Try again')).toBeTruthy()
    expect(names('To confirm')).toEqual(['Gone'])
  })

  const inv = (status, due, amount = 100) => ({ id: status + due, status, due, amount })
  const bill = (id, ...invoices) => ({ id, name: id, invoices, subscription: null })
  const names = title => rows(title).map(r => r.querySelector('strong').textContent)

  it('lists the payments to confirm, and an overdue student once under "Needs attention"', async () => {
    person('Gone', [60])
    person('Steady', days(28))
    person('Invited', [], { status: 'invited', linkedAt: null })
    person('Left', [50], { status: 'unlinked' })
    answer()
    getBilling.mockResolvedValue({ settings: { advanceDays: 5 }, today: '2026-12-26', students: [
      bill('Gone', inv('open', '2026-12-01'), inv('open', '2026-11-01')), bill('Steady', inv('open', '2026-12-20')),
      bill('Invited', inv('open', '2026-12-28')), bill('Left', inv('review', '2026-12-10', 12345)),
      { id: 'Broken', name: 'Broken', status: 'active', unreadable: true }] })
    await mount()
    expect(names('Needs attention')).toEqual(['Gone', 'Steady'])
    expect([...rows('Needs attention')[0].querySelectorAll('.tag')].map(x => x.textContent)).toEqual(['Dropped off', 'Overdue'])
    expect(rows('Needs attention')[1].textContent).toContain('Overdue')
    expect(names('To confirm')).toEqual(['Left'])
    expect(rows('To confirm')[0].textContent).toContain(fmtBRL(12345))
    act(() => rows('To confirm')[0].click())
    expect(where()).toBe('/students/Left')
  })
})

it('lists the questionnaires answered, newest first, inactive students included, and opens the answers', async () => {
  const form = (id, name, n) => ({ id, name, sentAt: at(ago(n)) })
  person('Steady', days(28), { entry: { forms: [form('f1', 'Older', 3)] } })
  person('Away', [50], { inactive: true, entry: { forms: [form('f2', 'Newer', 1)] } })
  answer()
  await mount()
  expect(rows('Answered questionnaires').map(r => r.querySelector('strong').textContent)).toEqual(['Away', 'Steady'])
  expect(rows('Answered questionnaires')[0].textContent).toContain('Newer')
  expect(rows('Answered questionnaires')[0].textContent).toContain(dateOf(at(ago(1))))
  act(() => rows('Answered questionnaires')[0].click())
  expect(where()).toBe('/home')
  expect(useUI.getState().sheets[0].render(() => {}).props).toMatchObject({ sid: 'Away', fid: 'f2', studentName: 'Away' })
})

it('leaves out the cards that have nothing', async () => {
  person('Steady', days(28)); answer()
  await mount()
  expect(card('Needs attention')).toBeUndefined()
  expect(card('Messages this week')).toBeUndefined()
  expect(card('To confirm')).toBeUndefined()
  expect(card('Answered questionnaires')).toBeUndefined()
})

it('invites the trainer to add the first student', async () => {
  answer()
  await mount()
  expect(host.textContent).toContain('No students yet. Add your first student to send them an invite link.')
  expect(tiles()).toEqual([])
  act(() => button('New student').click())
  expect(useUI.getState().sheets).toHaveLength(1)
})

it.each(['listStudents', 'getEngagement'])('says when %s failed, with no counts, and tries again', async call => {
  person('Gone', [60]); answer()
  api[call].mockRejectedValueOnce(new Error('boom'))
  await mount()
  expect(host.querySelector('[role="alert"]')).not.toBeNull()
  expect(tiles()).toEqual([])
  await act(async () => button('Try again').click())
  expect(host.querySelector('[role="alert"]')).toBeNull()
  expect(tiles()[0]).toEqual(['Dropped off', '1'])
})

describe('the card of today', () => {
  it('is there with no students', async () => {
    answer()
    await mount()
    expect(card('Today').textContent).toContain('Nothing today')
    act(() => button('Open agenda').click())
    expect(where()).toBe('/agenda')
  })

  it('is there while the students are on the way, and when they could not be read, asking once', async () => {
    let fail
    api.listStudents.mockReturnValue(new Promise((_, r) => { fail = r }))
    api.getEngagement.mockResolvedValue({ students: [] })
    await mount()
    expect(card('Today')).toBeTruthy()
    await act(async () => fail(new Error('offline')))
    expect(card('Today')).toBeTruthy()
    expect(button('Try again')).toBeTruthy()
    expect(getAgenda).toHaveBeenCalledTimes(1)
  })

  it('a failed agenda leaves the rest of Home', async () => {
    person('Gone', [60]); answer()
    getAgenda.mockRejectedValue(new Error('offline'))
    await mount()
    expect(card('Today').querySelector('[role="alert"]')).toBeTruthy()
    expect(tiles()[0]).toEqual(['Dropped off', '1'])
  })
})
