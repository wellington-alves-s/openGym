// @vitest-environment happy-dom
// History shows one month: the calendar on top, under it that month's workouts and day notes.
// The month picked is kept for the session, so coming back shows it again.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { fmtDate } from '../lib/format.js'
let DEF, useStore, History, historyRows, monthRows
// Each test reloads the module graph (the remembered month), which takes over 10 s on a loaded machine.
vi.setConfig({ hookTimeout: 30000 })

const clone = v => JSON.parse(JSON.stringify(v))
const w = (id, d, start = d) => ({ id, d, start: Date.parse(start + 'T10:00:00'), end: Date.parse(start + 'T11:00:00'), name: id, entries: [], prs: [] })
const note = text => ({ tag: 'sick', text, _ts: 5 })
function install(extra = {}) {
  const st = clone(DEF)
  Object.assign(st, { routines: [], week: {}, dayPlan: {}, dayNotes: {}, active: null, workouts: [], weighIn: false }, extra)
  useStore.setState({ S: st, user: null })
  return st
}

const roots = []
function mount() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push(root)
  act(() => root.render(<MemoryRouter><History /></MemoryRouter>))
  return host
}
const names = host => [...host.querySelectorAll('.list .item .tt')].map(e => e.textContent)
const month = host => host.querySelector('.card h3').textContent
const click = (host, label) => act(() => { host.querySelector(`[aria-label="${label}"]`).click() })

describe('History shows a month', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-09-16T12:00:00'))
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    vi.resetModules()   // the remembered month is a module variable
    ;({ DEF, useStore } = await import('../store/useStore.js'))
    ;({ default: History, historyRows, monthRows } = await import('./History.jsx'))
  })
  afterEach(() => {
    for (const r of roots.splice(0)) act(() => r.unmount())
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  const two = () => ({
    workouts: [w('aug', '2026-08-30'), w('sep', '2026-09-02'), w('late', '2026-09-15')],
    dayNotes: { '2026-09-10': note('Flu'), '2026-08-12': note('Cold') },
  })

  it('monthRows gives only that month, newest first, days off with a note among them', () => {
    const st = install(two())
    expect(monthRows(st, '2026-09').map(r => r.w ? r.w.id : 'note ' + r.d)).toEqual(['late', 'note 2026-09-10', 'sep'])
    expect(monthRows(st, '2026-07')).toEqual([])
  })

  it('a workout with no usable d goes by its start, and its day is a trained one', () => {
    const st = install({ workouts: [w('old', '', '2026-09-03')], dayNotes: { '2026-09-03': note('Flu') } })
    expect(historyRows(st).map(r => r.d)).toEqual(['2026-09-03'])
    expect(monthRows(st, '2026-09').map(r => r.w?.id)).toEqual(['old'])
  })

  it('a workout with no day at all is in no month, as on the calendar', () => {
    const st = install({ workouts: [{ id: 'lost', d: '2026-09-99', entries: [], prs: [] }] })
    expect(monthRows(st, '2026-09')).toEqual([])
  })

  it('the row of a workout with no usable d reads its start day', () => {
    install({ workouts: [w('old', '', '2026-09-03'), w('bad', '2026-13-40', '2026-09-04')] })
    const lines = [...mount().querySelectorAll('.list .item .ss')].map(e => e.textContent)
    expect(lines).toHaveLength(2)
    expect(lines.join()).not.toContain('Invalid Date')
    // Newest first: 'bad' started on the 4th, 'old' on the 3rd.
    expect(lines[0]).toContain(fmtDate('2026-09-04', true))
    expect(lines[1]).toContain(fmtDate('2026-09-03', true))
  })

  // A full desktop window made the calendar's square cells push the list below the fold.
  it('keeps the calendar and the list in one narrow column', () => {
    install(two())
    const host = mount()
    expect(host.querySelector('.narrow > .card .cal-grid')).not.toBeNull()
    expect(host.querySelector('.narrow > .list')).not.toBeNull()
  })

  it('opens on the current month, and the arrows change the list with the calendar', () => {
    install(two())
    const host = mount()
    expect(month(host)).toBe('September 2026')
    expect(names(host)).toEqual(['late', 'Sick', 'sep'])
    click(host, 'Previous month')
    expect(month(host)).toBe('August 2026')
    expect(names(host)).toEqual(['aug', 'Sick'])
  })

  it('says so once for an empty month of a history that has workouts', () => {
    install(two())
    const host = mount()
    click(host, 'Next month')
    expect(host.querySelector('.list')).toBeNull()
    expect(host.querySelector('.empty')).toBeNull()
    expect(host.textContent.split('No workouts this month')).toHaveLength(2)
  })

  it('welcomes someone with no workout and no note', () => {
    install()
    expect(mount().querySelector('.empty').textContent).toBe('No workouts yet. Your first one will land here.')
  })

  it('keeps the picked month after leaving and coming back', () => {
    install(two())
    click(mount(), 'Previous month')
    act(() => roots.pop().unmount())
    document.body.innerHTML = ''
    const host = mount()
    expect(month(host)).toBe('August 2026')
    expect(names(host)).toEqual(['aug', 'Sick'])
  })

  it('stepping back to the current month does not pin it past its end', () => {
    install(two())
    const first = mount()
    click(first, 'Previous month')
    click(first, 'Next month')
    act(() => roots.pop().unmount())
    document.body.innerHTML = ''
    vi.setSystemTime(new Date('2026-10-02T12:00:00'))
    expect(month(mount())).toBe('October 2026')
  })
})
