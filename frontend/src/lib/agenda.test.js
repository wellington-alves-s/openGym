import { describe, expect, it } from 'vitest'
import { agendaError, byDay, endTime, firstDate, nextUp, timeSpan, weekDays } from './agenda.js'

describe('agenda', () => {
  it('gives the seven days of the week, from the first day of the profile', () => {
    expect(weekDays('2027-03-10', 1)).toEqual(['2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11', '2027-03-12', '2027-03-13', '2027-03-14'])
    expect(weekDays('2027-03-10', 0)[0]).toBe('2027-03-07')
  })

  it('adds the minutes to the start', () => {
    expect(endTime('07:00', 60)).toBe('08:00')
    expect(endTime('08:45', 30)).toBe('09:15')
    expect(endTime('23:00', 60)).toBe('24:00')
  })

  it('shows midnight as 00:00', () => {
    expect(timeSpan('07:00', 60)).toBe('07:00–08:00')
    expect(timeSpan('23:00', 60)).toBe('23:00–00:00')
  })

  it('finds the first day a series has, as the server does', () => {
    expect(firstDate('2026-12-31', [3], '')).toBe('2027-01-06')   // a Thursday, repeating on Wednesdays
    expect(firstDate('2026-12-31', [3, 4], '')).toBe('2026-12-31')
    expect(firstDate('2026-12-31', [3], '2027-01-06')).toBe('2027-01-06')
    expect(firstDate('2026-12-31', [3], '2027-01-05')).toBeNull()
    expect(firstDate('2026-12-31', [], '')).toBeNull()
    // Emptied, or half typed.
    for (const start of ['', '0002-05-05', '20270-05-05']) expect(firstDate(start, [3], ''), start).toBeNull()
  })

  it('groups by day, keeping the empty ones and sorting by time', () => {
    const items = [{ date: '2027-03-09', time: '10:00' }, { date: '2027-03-09', time: '07:00' }, { date: '2027-03-20', time: '07:00' }]
    expect(byDay(items, ['2027-03-08', '2027-03-09'])).toEqual([
      { date: '2027-03-08', items: [] },
      { date: '2027-03-09', items: [items[1], items[0]] },
    ])
    expect(items[0].time).toBe('10:00')
  })

  it('finds the next appointment that stands and has not ended', () => {
    const at = (date, time, over) => ({ date, time, minutes: 60, cancelled: false, ...over })
    const ended = at('2027-03-10', '08:00'), now = at('2027-03-10', '11:00'), later = at('2027-03-11', '08:00')
    const off = at('2027-03-10', '10:00', { cancelled: true })
    const when = { date: '2027-03-10', hhmm: '11:30' }
    expect(nextUp([later, now, off, ended], when)).toBe(now)
    expect(nextUp([ended, off, later], when)).toBe(later)
    expect(nextUp([ended, at('2027-03-10', '10:30')], when)).toBeNull()   // ends at 11:30 sharp
    expect(nextUp([], when)).toBeNull()
  })

  it('words a refusal, and never shows the server English', () => {
    expect(agendaError({ data: { code: 'bad-student' }, message: 'bad student' })).toBe('Choose a student')
    expect(agendaError({ data: { code: 'new-code' }, message: 'new code' })).toBe('Could not save. Try again.')
    expect(agendaError(new Error('offline'))).toBe('Could not save. Try again.')
    expect(agendaError({ data: { code: 'paused' } })).toBe('This student was inactive on that day. Choose another date.')
  })

  it('does not ask to try again what can never be saved', () => {
    const again = 'This appointment was already saved or changed. Open it again from the agenda.'
    for (const code of ['series', 'fixed', 'bad-from', 'bad-id']) expect(agendaError({ status: 400, data: { code } }), code).toBe(again)
    expect(agendaError({ status: 404, data: { error: 'not found' } })).toBe(again)
  })
})
