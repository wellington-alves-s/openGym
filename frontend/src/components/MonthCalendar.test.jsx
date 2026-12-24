// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRoot } from 'react-dom/client'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { fmtDate, todayISO } from '../lib/format.js'
import { calendarSheet, workoutDetailSheet } from '../sheets.jsx'
import MonthCalendar from './MonthCalendar.jsx'

const mounted = []

function renderTop() {
  const sheet = useUI.getState().sheets.at(-1)
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  act(() => root.render(sheet.render(() => useUI.getState().closeSheet(sheet.id))))
  return host
}

describe('Calendar canonical workout days', () => {
  let original

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    original = useStore.getState().S
    useUI.setState({ sheets: [] })
    document.body.innerHTML = ''
  })

  afterEach(() => {
    act(() => { mounted.splice(0).forEach(root => root.unmount()) })
    useStore.setState({ S: original })
  })

  it('adds up the month time past a workout that has no start', () => {
    const day = todayISO()
    const start = new Date(day + 'T09:00:00').getTime()
    useStore.setState({ S: { ...original, workouts: [
      { id: 'timed', d: day, start, end: start + 45 * 60000, name: 'Timed', entries: [] },
      { id: 'clockless', d: day, name: 'Clockless', entries: [] },
    ] } })
    calendarSheet(day)
    const host = renderTop()
    expect(host.textContent).toContain('2 workouts · 45 min')
    expect(host.textContent).not.toContain('NaN')
  })

  it('heads a legacy workout with its start day in the detail sheet', () => {
    const start = new Date('2026-09-03T09:00:00').getTime()
    const w = { id: 'legacy', d: '', start, end: start + 15 * 60000, name: 'Legacy', entries: [] }
    useStore.setState({ S: { ...original, workouts: [w] } })
    workoutDetailSheet(w)
    const host = renderTop()
    expect(host.textContent).toContain(fmtDate('2026-09-03', true))
    expect(host.textContent).not.toContain('Invalid Date')
  })

  it('keeps multiple legacy sessions on the heatmap fallback day clickable in Calendar', () => {
    const day = todayISO()
    const start = new Date(day + 'T09:00:00').getTime()
    useStore.setState({ S: {
      ...original,
      workouts: [
        { id: 'legacy-a', d: '', start, end: start + 15 * 60000, name: 'Legacy A', vol: 100, entries: [] },
        { id: 'legacy-b', d: 'not-a-day', start: start + 30 * 60000, end: start + 45 * 60000, name: 'Legacy B', vol: 200, entries: [] },
      ],
    } })

    calendarSheet(day)
    const host = renderTop()
    expect(host.textContent).toContain('2 workouts')
    const trainedDay = host.querySelector('button.cal-d.has')
    expect(trainedDay).toBeTruthy()

    act(() => trainedDay.click())
    const sessions = renderTop()
    expect(sessions.textContent).toContain('Legacy A')
    expect(sessions.textContent).toContain('Legacy B')
  })

  // Renders the calendar on its own; the returned function re-renders it with new props.
  function renderCalendar(props) {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    mounted.push(root)
    const draw = next => act(() => root.render(<MonthCalendar {...next} />))
    draw(props)
    return { host, draw }
  }
  const title = host => host.querySelector('h3').textContent
  const press = (host, label) => act(() => host.querySelector(`[aria-label="${label}"]`).click())

  it('shows the month it is given and asks its owner to change it, across the turn of the year', () => {
    const asked = []
    const onMonth = m => asked.push(m)
    const { host, draw } = renderCalendar({ month: '2026-01', onMonth })
    expect(title(host)).toBe('January 2026')

    press(host, 'Previous month')
    press(host, 'Next month')
    expect(asked).toEqual(['2025-12', '2026-02'])
    expect(title(host)).toBe('January 2026')

    draw({ month: '2025-12', onMonth })
    expect(title(host)).toBe('December 2025')
    press(host, 'Next month')
    expect(asked.at(-1)).toBe('2026-01')
  })

  it('keeps its own month when none is given, starting from start', () => {
    const { host } = renderCalendar({ start: '2026-01-01' })
    expect(title(host)).toBe('January 2026')
    press(host, 'Previous month')
    expect(title(host)).toBe('December 2025')
    press(host, 'Next month')
    expect(title(host)).toBe('January 2026')
  })

  it('opens the day without a close, as it does on a screen rather than in a sheet', () => {
    const start = new Date('2026-01-05T09:00:00').getTime()
    useStore.setState({ S: {
      ...original,
      workouts: [{ id: 'a', d: '2026-01-05', start, end: start + 15 * 60000, name: 'A', vol: 100, entries: [] }],
    } })
    const { host } = renderCalendar({ month: '2026-01', onMonth: () => {} })

    act(() => host.querySelector('button.cal-d.has').click())
    expect(useUI.getState().sheets).toHaveLength(1)
    act(() => host.querySelector('button.cal-d:not(.has)').click())
    expect(useUI.getState().sheets).toHaveLength(2)
  })
})
