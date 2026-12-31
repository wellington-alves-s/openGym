// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bindUI } from '../../components/ui.jsx'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { fmtDate } from '../../lib/format.js'
import TrainerAgenda from './TrainerAgenda.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
bindUI(useUI)

const api = vi.hoisted(() => ({ getAgenda: vi.fn(), putAppointment: vi.fn(), putDay: vi.fn(), deleteAppointment: vi.fn(), listStudents: vi.fn(), confirmSheet: vi.fn() }))
vi.mock('../../lib/agenda-api.js', () => ({ getAgenda: api.getAgenda, putAppointment: api.putAppointment, putDay: api.putDay, deleteAppointment: api.deleteAppointment }))
vi.mock('../../lib/trainer-api.js', async load => ({ ...(await load()), listStudents: api.listStudents }))
vi.mock('../../sheets.jsx', () => ({ confirmSheet: api.confirmSheet }))

// 2027-03-10 is a Wednesday: yesterday and tomorrow are both in its week.
const MON = '2027-03-08', TUE = '2027-03-09', WED = '2027-03-10', THU = '2027-03-11', SUN = '2027-03-14'
const item = (name, date, over) => ({ id: 'id-' + name, on: date, date, time: '07:00', minutes: 60, kind: 'session', studentId: 's-' + name, name, st: null, repeats: false, clash: false, ...over })
const series = (name, date, over) => item(name, date, { repeats: true, days: [1, 3], ...over })
const STUDENTS = [
  { id: 's-Ana', name: 'Ana', status: 'active', inactive: false },
  { id: 's-Bia', name: 'Bia', status: 'invited', inactive: false },
  { id: 's-Off', name: 'Off', status: 'active', inactive: true },
  { id: 's-Left', name: 'Left', status: 'unlinked', inactive: false },
  { id: 's-Gone', name: 'Gone', status: 'active', gone: true },
]

let host, root
const Sheets = () => useUI(s => s.sheets).map(s => <div key={s.id} data-sheet="">{s.render(() => useUI.getState().closeSheet(s.id))}</div>)
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const mount = async () => {
  await act(async () => root.render(<MemoryRouter><TrainerAgenda /><Sheets /></MemoryRouter>))
  await settle()
}
const sheet = () => [...host.querySelectorAll('[data-sheet]')].at(-1)
const buttons = (within = host) => [...within.querySelectorAll('button')]
const button = (text, within) => buttons(within).find(b => b.textContent === text)
const labelled = label => host.querySelector(`[aria-label="${label}"]`)
const click = async el => { await act(async () => { el.click() }); await settle() }
const rows = () => [...host.querySelectorAll('[data-appt]')]
const row = name => rows().find(r => r.textContent.includes(name))
const actions = () => buttons(sheet()).map(b => b.textContent)
const type = async (el, value) => {
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}
const field = label => sheet().querySelector(`[aria-label="${label}"]`)
const submit = () => click(sheet().querySelector('button[type="submit"]'))
// What the confirmation asked last says, a line for each part.
const asked = () => renderToStaticMarkup(api.confirmSheet.mock.calls.at(-1)[0].message).split(/<[^>]+>/).filter(Boolean)
const day = iso => fmtDate(iso, true)
const week = (items, due = []) => api.getAgenda.mockResolvedValue({ items, due })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(WED + 'T12:00:00'))
  for (const fn of Object.values(api)) fn.mockReset()
  api.listStudents.mockResolvedValue(STUDENTS)
  api.putAppointment.mockResolvedValue({ ok: true, clash: false })
  api.putDay.mockResolvedValue({ ok: true, clash: false })
  api.deleteAppointment.mockResolvedValue({ ok: true })
  week([])
  useUI.setState({ sheets: [], toastMsg: '' })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useUI.setState({ sheets: [] }); vi.useRealTimers() })

describe("the trainer's week", () => {
  it('shows seven days and the rows with time, name, kind, mark, overlap and repeat', async () => {
    week([series('Ana', WED, { st: 'done', clash: true }), item('Bia', THU, { st: 'cancelled' }),
      item('x', TUE, { kind: 'personal', studentId: undefined, name: '', title: 'Dentist' })])
    await mount()
    expect(api.getAgenda).toHaveBeenCalledWith(MON, SUN)
    expect(host.querySelectorAll('h4.sec')).toHaveLength(7)
    expect(rows().map(r => r.querySelector('strong').textContent)).toEqual(['Dentist', 'Ana', 'Bia'])
    expect(row('Ana').textContent).toContain('07:00–08:00')
    for (const text of ['In-person session', 'Attended', 'Overlaps']) expect(row('Ana').textContent).toContain(text)
    expect(row('Ana').querySelector('[aria-label="Repeats"]')).toBeTruthy()
    expect(row('Bia').querySelector('[aria-label="Repeats"]')).toBeNull()
    expect(row('Bia').querySelector('strong').style.textDecoration).toBe('line-through')
    expect(row('Ana').querySelector('strong').style.textDecoration).toBe('')
    expect(row('Dentist').textContent).toContain('Personal commitment')
  })

  it('marks today, and says when nothing is booked in the week', async () => {
    week([], [{ studentId: 's-Ana', date: THU, name: 'Ana' }])
    await mount()
    const today = host.querySelectorAll('[aria-current="date"]')
    expect([...today].map(h => h.textContent)).toEqual(['Today · ' + day(WED)])
    expect(host.textContent).toContain('No appointments booked.')
    week([item('Bia', '2027-03-17')])
    await click(labelled('Next week'))
    expect(host.querySelector('[aria-current="date"]')).toBeNull()
    expect(host.textContent).not.toContain('No appointments booked.')
  })

  it('shows an end at midnight as 00:00', async () => {
    week([item('Ana', WED, { time: '23:00' })])
    await mount()
    expect(row('Ana').textContent).toContain('23:00–00:00')
    await click(row('Ana'))
    expect(sheet().textContent).toContain('23:00–00:00')
  })

  it('reads again when the network returns, only after a failure', async () => {
    const online = async () => { await act(async () => { window.dispatchEvent(new Event('online')) }); await settle() }
    api.getAgenda.mockRejectedValueOnce(new Error('offline'))
    await mount()
    expect(host.querySelector('[role="alert"]')).toBeTruthy()
    week([item('Ana', WED)])
    await online()
    expect(row('Ana')).toBeTruthy()
    expect(api.getAgenda).toHaveBeenCalledTimes(2)
    await online()
    expect(api.getAgenda).toHaveBeenCalledTimes(2)
  })

  it('moves by a week, to a date and back to today', async () => {
    await mount()
    await click(labelled('Next week'))
    expect(api.getAgenda).toHaveBeenLastCalledWith('2027-03-15', '2027-03-21')
    await click(labelled('Previous week'))
    await click(labelled('Previous week'))
    expect(api.getAgenda).toHaveBeenLastCalledWith('2027-03-01', '2027-03-07')
    await type(labelled('Go to date'), '2027-05-05'); await settle()
    expect(api.getAgenda).toHaveBeenLastCalledWith('2027-05-03', '2027-05-09')
    // A year half typed asks for nothing and stays in the field.
    const asked = api.getAgenda.mock.calls.length
    await type(labelled('Go to date'), '0002-05-05'); await settle()
    expect(api.getAgenda).toHaveBeenCalledTimes(asked)
    expect(labelled('Go to date').value).toBe('0002-05-05')
    await type(labelled('Go to date'), '20270-05-05'); await settle()
    expect(api.getAgenda).toHaveBeenCalledTimes(asked)
    await click(button('Today'))
    expect(api.getAgenda).toHaveBeenLastCalledWith(MON, SUN)
    expect(labelled('Go to date').value).toBe(WED)
  })

  it('ignores the late answer of a week left behind', async () => {
    let late
    api.getAgenda.mockReturnValueOnce(new Promise(r => { late = r }))
    await mount()
    expect(host.textContent).toContain('Loading…')
    week([item('Bia', '2027-03-17')])
    await click(labelled('Next week'))
    await act(async () => late({ items: [item('Ana', WED)], due: [] }))
    expect(rows().map(r => r.querySelector('strong').textContent)).toEqual(['Bia'])
  })

  it('says a load failed, and tries again', async () => {
    api.getAgenda.mockRejectedValue(new Error('offline'))
    await mount()
    expect(host.querySelector('[role="alert"]')).toBeTruthy()
    expect(labelled('Book appointment').disabled).toBe(true)
    week([item('Ana', WED)])
    await click(button('Try again'))
    expect(row('Ana')).toBeTruthy()
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('keeps nothing in the store or on the device', async () => {
    const before = useStore.getState().S
    week([item('Ana', WED)])
    await mount()
    expect(useStore.getState().S).toBe(before)
    expect(JSON.stringify({ ...localStorage })).not.toContain('Ana')
  })
})

describe('the actions of an appointment', () => {
  it('offers "this and following" and the end of a series only from today on', async () => {
    week([series('Today', WED), series('Yesterday', TUE), series('Moved', THU, { on: TUE })])
    await mount()
    await click(row('Today'))
    expect(actions()).toEqual(['Attended', 'Missed', 'Change this day', 'Change this and following', 'Cancel this day', 'End from this day'])
    for (const name of ['Yesterday', 'Moved']) {
      useUI.setState({ sheets: [] }); await settle()
      await click(row(name))
      expect(actions()).toContain('Change this day')
      expect(actions()).not.toContain('Change this and following')
      expect(actions()).not.toContain('End from this day')
    }
  })

  it('offers no "this and following" on a day kept past the end of its series', async () => {
    week([series('Kept', WED, { until: TUE }), series('Last', WED, { until: WED })])
    await mount()
    await click(row('Kept'))
    expect(actions()).toContain('Change this day')
    expect(actions()).not.toContain('Change this and following')
    useUI.setState({ sheets: [] }); await settle()
    await click(row('Last'))
    expect(actions()).toContain('Change this and following')
  })

  it('says when the week could not be read again after a change, and only then', async () => {
    week([item('Ana', WED)])
    await mount()
    await click(row('Ana'))
    api.getAgenda.mockRejectedValue(new Error('offline'))
    api.putDay.mockRejectedValueOnce(new Error('offline'))
    await click(button('Attended', sheet()))   // the sheet says that nothing was saved
    expect(useUI.getState().toastMsg).toBe('')
    await click(button('Attended', sheet()))
    expect(useUI.getState().toastMsg).toBe('The agenda could not be refreshed. What you see may be out of date.')
    expect(row('Ana')).toBeTruthy()
  })

  it('has no attendance for a day ahead or for a personal commitment', async () => {
    week([item('Ana', THU), item('x', WED, { kind: 'personal', studentId: undefined, name: '', title: 'Dentist' })])
    await mount()
    await click(row('Ana'))
    expect(actions()).toEqual(['Edit', 'Cancel appointment', 'Delete'])
    useUI.setState({ sheets: [] }); await settle()
    await click(row('Dentist'))
    expect(actions()).toEqual(['Edit', 'Cancel appointment', 'Delete'])
  })

  it('marks by the day the series gives, not the moved one, then closes and reads again', async () => {
    week([series('Ana', TUE, { on: THU })])
    await mount()
    await click(row('Ana'))
    const asked = api.getAgenda.mock.calls.length
    await click(button('Attended', sheet()))
    expect(api.putDay).toHaveBeenCalledWith('id-Ana', THU, { st: 'done' })
    expect(sheet()).toBeUndefined()
    expect(api.getAgenda).toHaveBeenCalledTimes(asked + 1)
  })

  it('clears a mark and restores with an explicit null', async () => {
    week([series('Ana', WED, { st: 'missed' }), series('Bia', WED, { st: 'cancelled' })])
    api.putDay.mockResolvedValue({ ok: true, clash: true })
    await mount()
    await click(row('Ana'))
    await click(button('Clear mark', sheet()))
    expect(api.putDay.mock.calls.at(-1)[2]).toStrictEqual({ st: null })
    await click(row('Bia'))
    await click(button('Restore', sheet()))
    expect(api.putDay.mock.calls.at(-1)[2]).toStrictEqual({ st: null })
    expect(useUI.getState().toastMsg).toBe('Saved. It overlaps another appointment.')
  })

  it('keeps the sheet open with the reason when a write is refused', async () => {
    week([item('Ana', WED)])
    api.putDay.mockRejectedValue(Object.assign(new Error('inactive'), { data: { code: 'inactive' } }))
    await mount()
    await click(row('Ana'))
    const asked = api.getAgenda.mock.calls.length
    await click(button('Cancel appointment', sheet()))
    expect(api.getAgenda).toHaveBeenCalledTimes(asked + 1)
    expect(sheet().querySelector('[role="alert"]').textContent).toBe('This student is inactive. Reactivate them to book or move a time.')
  })

  it('asks before ending a series and before deleting', async () => {
    week([series('Ana', WED, { on: THU }), item('Bia', WED)])
    await mount()
    await click(row('Ana'))
    await click(button('End from this day', sheet()))
    expect(api.deleteAppointment).not.toHaveBeenCalled()
    expect(asked()).toEqual(['Ana · ' + day(WED), 'Applies from: ' + day(THU), 'This day was moved from ' + day(THU)])
    await act(async () => api.confirmSheet.mock.calls.at(-1)[0].onConfirm()); await settle()
    expect(api.deleteAppointment).toHaveBeenCalledWith('id-Ana', THU)
    await click(row('Bia'))
    await click(button('Delete', sheet()))
    expect(asked()).toEqual(['Bia · ' + day(WED)])
    await act(async () => api.confirmSheet.mock.calls.at(-1)[0].onConfirm()); await settle()
    expect(api.deleteAppointment.mock.calls.at(-1)).toEqual(['id-Bia', undefined])
  })
})

describe('the form', () => {
  it('says once that it saved, also when the date is in another week', async () => {
    const toast = vi.spyOn(useUI.getState(), 'toast')
    week([series('Ana', WED)])
    await mount()
    await click(row('Ana'))
    await click(button('Change this day', sheet()))
    await type(field('Date'), '2027-04-01')
    api.putDay.mockRejectedValueOnce(new Error('offline'))
    await submit()
    expect(toast).not.toHaveBeenCalled()
    await submit()
    expect(toast.mock.calls).toEqual([['Saved']])
    toast.mockRestore()
  })

  it('shows the first date a series will have', async () => {
    await mount()
    await click(labelled('Book appointment'))
    const first = () => sheet().textContent.match(/First appointment: .*?(?=Save)/)?.[0]
    expect(first()).toBeUndefined()
    await click(field('Tuesday'))
    expect(first()).toBe('First appointment: ' + day('2027-03-16'))
    await type(field('Date'), '2027-03-17')
    expect(first()).toBe('First appointment: ' + day('2027-03-23'))
    await type(field('Ends on (optional)'), '2027-03-22')
    expect(first()).toBeUndefined()
    await type(field('Date'), '')
    expect(first()).toBeUndefined()
  })

  it('says why there is no student to choose', async () => {
    api.listStudents.mockResolvedValue(STUDENTS.filter(s => s.inactive || s.gone))
    await mount()
    await click(labelled('Book appointment'))
    expect(sheet().textContent).toContain('No students to book. Add or reactivate a student first.')
    expect(button('Choose a student', sheet())).toBeUndefined()
    await click(button('Personal commitment', sheet()))
    expect(sheet().textContent).not.toContain('No students to book.')
  })

  it('drops a refusal once a field, a weekday or the kind changes', async () => {
    const refusal = () => sheet().querySelector('[role="alert"]')
    await mount()
    await click(labelled('Book appointment'))
    for (const change of [() => type(field('Start time'), '09:00'), () => click(field('Wednesday')), () => click(button('Assessment', sheet()))]) {
      api.putAppointment.mockRejectedValueOnce(Object.assign(new Error('bad time'), { data: { code: 'bad-time' } }))
      await submit()
      expect(refusal()).toBeTruthy()
      await change()
      expect(refusal()).toBeNull()
    }
  })

  it('has weekdays large enough to tap', async () => {
    await mount()
    await click(labelled('Book appointment'))
    expect([field('Monday').style.minHeight, field('Monday').style.minWidth]).toEqual(['40px', '40px'])
  })

  it('books for a bookable student, weekly, and warns of an overlap', async () => {
    api.putAppointment.mockResolvedValue({ ok: true, clash: true })
    await mount()
    await click(labelled('Book appointment'))
    expect(field('Date').value).toBe(WED)
    expect(field('Duration (min)').value).toBe('60')
    expect(sheet().querySelector('[aria-label="Ends on (optional)"]')).toBeNull()
    await click(button('Choose a student', sheet()))
    expect(buttons(sheet()).map(b => b.textContent)).toEqual(['Ana', 'Bia'])
    await click(button('Bia', sheet()))
    await type(field('Start time'), '18:30')
    await click(field('Wednesday'))
    await type(field('Ends on (optional)'), '2027-06-30')
    await submit()
    const [id, body] = api.putAppointment.mock.calls[0]
    expect(id).toMatch(/^[0-9a-f]{32}$/)
    expect(body).toStrictEqual({ kind: 'session', studentId: 's-Bia', date: WED, time: '18:30', minutes: 60, days: [3], until: '2027-06-30' })
    expect(sheet()).toBeUndefined()
    expect(useUI.getState().toastMsg).toBe('Saved. It overlaps another appointment.')
  })

  it('keeps the sheet and its id when the save fails', async () => {
    api.putAppointment.mockRejectedValueOnce(new Error('offline'))
    await mount()
    await click(labelled('Book appointment'))
    await click(button('Personal commitment', sheet()))
    await type(field('Title'), 'Dentist')
    await type(field('Start time'), '09:00')
    const asked = api.getAgenda.mock.calls.length
    await submit()
    expect(sheet().querySelector('[role="alert"]').textContent).toBe('Could not save. Try again.')
    // It may have been saved with only the answer lost: the week is read again behind the sheet.
    expect(api.getAgenda).toHaveBeenCalledTimes(asked + 1)
    await submit()
    const [first, second] = api.putAppointment.mock.calls
    expect(second).toEqual(first)
    expect(second[1]).toStrictEqual({ kind: 'personal', title: 'Dentist', date: WED, time: '09:00', minutes: 60 })
    expect(sheet()).toBeUndefined()
  })

  it('books the due assessment already filled in', async () => {
    week([], [{ studentId: 's-Ana', date: THU, name: 'Ana' }])
    await mount()
    expect(host.textContent).toContain('Next assessment: Ana')
    await click(button('Book a time'))
    expect(button('Assessment', sheet()).getAttribute('aria-pressed')).toBe('true')
    expect(field('Date').value).toBe(THU)
    await type(field('Start time'), '10:00')
    await submit()
    expect(api.putAppointment.mock.calls[0][1]).toStrictEqual({ kind: 'assessment', studentId: 's-Ana', date: THU, time: '10:00', minutes: 60 })
  })

  it('edits a one-off: kind and student stay', async () => {
    week([item('Ana', WED)])
    await mount()
    await click(row('Ana'))
    await click(button('Edit', sheet()))
    expect(sheet().textContent).toContain('Ana')
    expect(sheet().textContent).not.toContain('Personal commitment')
    expect(field('Wednesday')).toBeNull()
    await type(field('Start time'), '08:00')
    await submit()
    expect(api.putAppointment).toHaveBeenCalledWith('id-Ana', { edit: true, kind: 'session', studentId: 's-Ana', date: WED, time: '08:00', minutes: 60 })
  })

  it('changes this day without touching its mark', async () => {
    week([series('Ana', THU, { on: WED, st: 'cancelled' })])
    await mount()
    await click(row('Ana'))
    await click(button('Change this day', sheet()))
    expect(sheet().textContent).toContain('Ana')
    expect(field('Wednesday')).toBeNull()
    await type(field('Duration (min)'), '45')
    await submit()
    expect(api.putDay).toHaveBeenCalledWith('id-Ana', WED, { date: THU, time: '07:00', minutes: 45 })
  })

  it('changes this and following from the original day, with a new series id', async () => {
    week([series('Ana', THU, { on: WED, until: '2027-06-30' })])
    await mount()
    await click(row('Ana'))
    await click(button('Change this and following', sheet()))
    expect(sheet().textContent).toContain('Ana')
    expect(field('Title')).toBeNull()
    expect(sheet().textContent).toContain('Applies from: ' + day(WED))
    expect(sheet().textContent).toContain('This day was moved from ' + day(WED))
    expect(sheet().querySelector('[aria-label="Date"]')).toBeNull()
    expect(field('Monday').getAttribute('aria-pressed')).toBe('true')
    await click(field('Monday'))
    await submit()
    const [id, body] = api.putAppointment.mock.calls[0]
    expect(id).toBe('id-Ana')
    expect(body.newId).toMatch(/^[0-9a-f]{32}$/)
    expect(body).toStrictEqual({ from: WED, newId: body.newId, kind: 'session', studentId: 's-Ana', time: '07:00', minutes: 60, days: [3], until: '2027-06-30' })
  })

  it('renames a weekly personal commitment from a day on, not on one day', async () => {
    week([series('x', WED, { kind: 'personal', studentId: undefined, name: '', title: 'Dentist' })])
    await mount()
    await click(row('Dentist'))
    await click(button('Change this day', sheet()))
    expect(sheet().textContent).toContain('Dentist')
    expect(field('Title')).toBeNull()
    useUI.setState({ sheets: [] }); await settle()
    await click(row('Dentist'))
    await click(button('Change this and following', sheet()))
    expect(sheet().textContent).toContain('Applies from: ' + day(WED))
    expect(sheet().textContent).not.toContain('This day was moved from')
    await type(field('Title'), 'Physio')
    await submit()
    expect(api.putAppointment.mock.calls[0][1]).toMatchObject({ from: WED, kind: 'personal', title: 'Physio', days: [1, 3] })
  })
})
