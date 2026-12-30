// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ listStudents: vi.fn(), getStudentData: vi.fn() }))
vi.mock('./trainer-api.js', async load => ({ ...(await load()), ...api }))
const listStudentAssessments = vi.hoisted(() => vi.fn())
vi.mock('./assessments-api.js', async load => ({ ...(await load()), listStudentAssessments }))

import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { EXIDX } from './exercises.js'
import { weightDecimals } from './format.js'
import { studentViewOpen } from './student-view-open.js'
import { dropStudentSession, reloadStudentSession, setStudentRecord, syncStudentSession, useOpenStudentView, useStudentSession } from './student-session.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const rec = (id, over) => ({ id, name: 'Name ' + id, status: 'active', phone: null, inactive: false, created: 1, linkedAt: 5, ...over })
const answer = id => ({ data: { wdec: 2, customEx: [{ id: 'c-' + id, n: 'move of ' + id }] }, shares: {}, linkedAt: 5, versions: [] })
const fail = status => Object.assign(new Error('x'), { status, data: {} })
const defer = () => { let resolve, reject; const p = new Promise((a, b) => { resolve = a; reject = b }); return { p, resolve, reject } }
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const go = async path => { act(() => syncStudentSession(path)); await settle() }
const guests = () => Object.keys(EXIDX).filter(k => k.startsWith('guest:'))

// What a page of each student gets, every render of it kept.
let root, seen, open
function Probe({ sid }) {
  seen[sid].push({ ...useStudentSession(sid), index: guests() })
  open = useOpenStudentView()
  return null
}
const now = sid => seen[sid].at(-1)

beforeEach(() => {
  seen = { a: [], b: [] }
  useStore.setState({ S: { ...structuredClone(DEF), wdec: 1 }, user: { id: 't1' }, sync: { ...useStore.getState().sync, auth: false } })
  useUI.setState({ sheets: [] })
  api.listStudents.mockReset().mockResolvedValue([rec('a'), rec('b')])
  api.getStudentData.mockReset().mockImplementation(async id => answer(id))
  listStudentAssessments.mockReset().mockResolvedValue({ shared: true, assessments: [{ id: 'x' }] })
  root = createRoot(document.createElement('div'))
  act(() => root.render(['a', 'b'].map(sid => createElement(Probe, { key: sid, sid }))))
})
afterEach(() => { act(() => { root.unmount(); dropStudentSession() }) })

describe('the session of a student', () => {
  it('loads once for all the read pages, and opens the view before saying it is ready', async () => {
    await go('/students/a')
    for (const p of ['/activity', '/history', '/body', '/photos', '/files', '/', '/BODY', '']) await go('/students/a' + p)
    expect(api.getStudentData).toHaveBeenCalledTimes(1)
    expect(api.listStudents).toHaveBeenCalledTimes(1)
    expect(now('a')).toMatchObject({ status: 'ready', student: rec('a'), view: { sid: 'a', paths: { body: '/students/a/body', photos: '/students/a/photos' } } })
    expect(new Set(seen.a.filter(x => x.view).map(x => x.view)).size).toBe(1)
    expect(seen.a.filter(x => x.status === 'ready').every(x => x.index.includes('guest:c-a'))).toBe(true)
    expect(open).toBe(now('a').view)
    expect(weightDecimals()).toBe(2)
  })

  describe('the physical assessments', () => {
    const share = shares => api.getStudentData.mockImplementation(async id => ({ ...answer(id), shares }))

    it('come with the view when both shares are on', async () => {
      share({ measures: true, assessments: true })
      await go('/students/a')
      expect(listStudentAssessments).toHaveBeenCalledWith('a')
      expect(now('a')).toMatchObject({ status: 'ready', view: { assessments: [{ id: 'x' }], assessmentsFailed: false } })
    })

    it.each([{ measures: false, assessments: true }, { measures: true, assessments: false }])('are not asked for with %o', async shares => {
      share(shares)
      await go('/students/a')
      expect(listStudentAssessments).not.toHaveBeenCalled()
      expect(now('a')).toMatchObject({ status: 'ready', view: { assessments: [], assessmentsFailed: false } })
    })

    it.each([404, 500])('a failure (%s) leaves the page up, saying so', async status => {
      share({ measures: true, assessments: true })
      listStudentAssessments.mockRejectedValue(fail(status))
      await go('/students/a')
      expect(now('a')).toMatchObject({ status: 'ready', view: { assessments: [], assessmentsFailed: true } })
    })

    it('arriving after the page was left open nothing', async () => {
      share({ measures: true, assessments: true })
      const late = defer()
      listStudentAssessments.mockReturnValueOnce(late.p)
      await go('/students/a'); await go('/students')
      late.resolve({ shared: true, assessments: [] }); await settle()
      expect([open, guests()]).toEqual([null, []])
    })
  })

  it('has the record before the data is in', async () => {
    api.getStudentData.mockReturnValue(defer().p)
    await go('/students/a')
    expect(now('a')).toMatchObject({ status: 'loading', student: { name: 'Name a' }, view: null })
  })

  it.each(['/students', '/students/a/plan', '/students/a/plan/p1', '/students/a/plan/p1/r1', '/students/a/other', '/settings', '', undefined])('%s drops it, and the open sheets', async path => {
    await go('/students/a')
    act(() => { useUI.getState().openSheet(() => null) })
    await go(path)
    expect(now('a')).toMatchObject({ status: 'loading', student: null, view: null })
    expect(open).toBeNull()
    expect([guests(), weightDecimals(), studentViewOpen(), useUI.getState().sheets]).toEqual([[], 1, false, []])
  })

  it('leaves the sheets of the rest of the app alone', async () => {
    act(() => { useUI.getState().openSheet(() => null) })
    await go('/students'); await go('/settings')
    expect(useUI.getState().sheets).toHaveLength(1)
  })

  it('shows another student nothing of this one', async () => {
    await go('/students/a')
    expect(now('b')).toMatchObject({ status: 'loading', student: null, view: null })
    const late = defer()
    api.getStudentData.mockReturnValue(late.p)
    await go('/students/b')
    expect(guests()).toEqual([])
    late.resolve(answer('b')); await settle()
    expect(guests()).toEqual(['guest:c-b'])
    expect(now('a').view).toBeNull()
  })

  it.each(['b', 'a'])('ignores a late answer of the first visit after leaving for %s', async next => {
    const first = defer(), second = defer()
    api.getStudentData.mockReturnValueOnce(first.p).mockReturnValueOnce(second.p)
    await go('/students/a'); await go('/students/a/plan'); await go('/students/' + next)
    second.resolve(answer(next)); await settle()
    const { view } = now(next)
    first.resolve(answer('old')); await settle()
    expect(now(next).view).toBe(view)
    expect(guests()).toEqual(['guest:c-' + next])
  })

  it('asks for no data once the visit is over', async () => {
    const list = defer()
    api.listStudents.mockReturnValueOnce(list.p)
    await go('/students/a'); await go('/students')
    list.resolve([rec('a')]); await settle()
    expect(api.getStudentData).not.toHaveBeenCalled()
  })

  it('is gone without a record, and asks for no data', async () => {
    api.listStudents.mockResolvedValue([])
    await go('/students/a')
    expect(now('a').status).toBe('gone')
    expect(api.getStudentData).not.toHaveBeenCalled()
  })

  it.each(['unlinked', 'active'])('is unlinked, with the record, once the account was deleted (%s)', async status => {
    api.listStudents.mockResolvedValue([rec('a', { status, gone: true })])
    await go('/students/a')
    expect(now('a')).toMatchObject({ status: 'unlinked', student: { name: 'Name a', gone: true }, view: null })
    expect(api.getStudentData).not.toHaveBeenCalled()
  })

  it('is invited, without asking for data, until they join', async () => {
    api.listStudents.mockResolvedValue([rec('a', { status: 'invited' })])
    await go('/students/a')
    expect(now('a')).toMatchObject({ status: 'invited', student: { name: 'Name a' }, view: null })
    expect(api.getStudentData).not.toHaveBeenCalled()
  })

  it('is unlinked, without asking for data, also when a reload finds it out', async () => {
    api.listStudents.mockResolvedValueOnce([rec('a', { status: 'unlinked' })])
    await go('/students/a')
    expect(now('a')).toMatchObject({ status: 'unlinked', student: { name: 'Name a' }, view: null })
    expect(api.getStudentData).not.toHaveBeenCalled()
    await go('/students'); await go('/students/a')
    expect(now('a').status).toBe('ready')
    api.listStudents.mockResolvedValueOnce([rec('a', { status: 'unlinked' })])
    act(() => reloadStudentSession()); await settle()
    expect([now('a').status, now('a').student.status, now('a').view, guests(), studentViewOpen()]).toEqual(['unlinked', 'unlinked', null, [], false])
  })

  it('a 404 for the data is gone; any other failure can be tried again', async () => {
    api.getStudentData.mockRejectedValueOnce(fail(404))
    await go('/students/a')
    expect(now('a').status).toBe('gone')
    api.getStudentData.mockRejectedValueOnce(fail(400))
    await go('/students'); await go('/students/a')
    expect(now('a')).toMatchObject({ status: 'failed', student: { name: 'Name a' } })
    act(() => reloadStudentSession())
    expect(now('a').status).toBe('loading')
    await settle()
    expect(now('a').status).toBe('ready')
  })

  it('a list that cannot be read is a failure, a 404 included', async () => {
    api.listStudents.mockRejectedValueOnce(fail(404))
    await go('/students/a')
    expect(now('a').status).toBe('failed')
  })

  it('a reload keeps the page up, then swaps the view; a failed one keeps it; a 404 takes it away', async () => {
    await go('/students/a')
    const { view } = now('a')
    api.getStudentData.mockResolvedValueOnce(answer('new'))
    act(() => reloadStudentSession())
    expect(now('a').view).toBe(view)
    await settle()
    expect(guests()).toEqual(['guest:c-new'])
    api.getStudentData.mockRejectedValueOnce(fail(500))
    act(() => reloadStudentSession()); await settle()
    expect(now('a').status).toBe('ready')
    api.getStudentData.mockRejectedValueOnce(fail(404))
    act(() => reloadStudentSession()); await settle()
    expect([now('a').status, now('a').view, guests(), studentViewOpen()]).toEqual(['gone', null, [], false])
  })

  it('takes a saved record, of this student only, and keeps the view', async () => {
    await go('/students/a')
    const { view } = now('a')
    act(() => setStudentRecord(rec('b', { phone: '1' })))
    expect(now('a').student.phone).toBeNull()
    act(() => setStudentRecord(rec('a', { phone: '2' })))
    expect(now('a').student.phone).toBe('2')
    expect(now('a').view).toBe(view)
  })

  it('goes when the account changes, and with the data when the server refuses this device', async () => {
    await go('/students/a')
    act(() => useStore.setState({ user: null }))
    expect([open, guests()]).toEqual([null, []])
    act(() => useStore.setState({ user: { id: 't1' } }))
    await go('/students'); await go('/students/a')
    expect(open).not.toBeNull()
    act(() => useStore.setState({ sync: { ...useStore.getState().sync, auth: true } }))
    expect([now('a').status, open, guests()]).toEqual(['failed', null, []])
  })
})
