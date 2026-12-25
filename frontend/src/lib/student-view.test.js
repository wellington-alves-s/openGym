// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const net = vi.hoisted(() => ({ apiBlob: vi.fn() }))
vi.mock('./api.js', async load => ({ ...(await load()), apiBlob: (...a) => net.apiBlob(...a) }))

import { DEF, useStore } from '../store/useStore.js'
import { EXIDX, isCustomEx, registerCustom, registerGuestCustom } from './exercises.js'
import { EXALIAS } from './exercises-data.js'
import { bestSetFor } from './exercise-history.js'
import { exerciseNameFor } from './i18n-core.js'
import { loadOf } from './muscles.js'
import { setWeightDecimals, weightDecimals } from './format.js'
import { createMediaStore, memoryBackend, _setMediaStore } from './media-store.js'
import { jpeg, png } from './media-samples.test-util.js'
import { sha256Hex } from './sha256.js'
import { useMediaUrl } from '../components/CustomMedia.jsx'
import { openStudentView, remoteMediaPath, studentView, useViewS } from './student-view.js'
import { studentViewOpen } from './student-view-open.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const answer = (data = {}, over = {}) => ({ data, shares: { photos: true }, linkedAt: 5, versions: [{ v: 1 }], ...over })
const own = { id: 'c1', n: 'mine', custom: true }
const theirs = { id: 'c1', n: 'theirs', custom: true }

const opened = []
const open = view => { const close = openStudentView(view); opened.push(close); return close }

beforeEach(() => {
  useStore.setState({ S: structuredClone(DEF), user: null, config: null })
  setWeightDecimals(1)
})
afterEach(() => {
  opened.splice(0).forEach(close => close())
  registerGuestCustom([])
  registerCustom([])
})

describe('registerGuestCustom', () => {
  it('survives a later registerCustom of the own list, and leaves it in place when removed', () => {
    registerCustom([own])
    registerGuestCustom([theirs, { id: 'c2', n: 'only theirs' }])
    const synced = { ...own, n: 'mine, renamed' }
    registerCustom([synced, { id: 'c3', n: 'new', custom: true }])
    expect(EXIDX.c1).toBe(theirs)
    expect(EXIDX.c2.n).toBe('only theirs')
    registerGuestCustom([])
    expect(EXIDX.c1).toBe(synced)
    expect(EXIDX.c2).toBeUndefined()
    expect(EXIDX.c3.n).toBe('new')
  })

  it('gives a catalogue id and a drawing id back to the catalogue', () => {
    const alias = Object.keys(EXALIAS).find(id => EXIDX[id])
    const before = [EXIDX['0025'], EXIDX[alias], Object.keys(EXIDX).length]
    registerGuestCustom([{ id: '0025', n: 'a' }, { id: alias, n: 'b' }])
    expect([EXIDX['0025'].n, EXIDX[alias].n]).toEqual(['a', 'b'])
    registerGuestCustom([])
    expect([EXIDX['0025'], EXIDX[alias], Object.keys(EXIDX).length]).toEqual(before)
  })

  it('takes any id a document holds, and skips what is no exercise', () => {
    registerGuestCustom([null, { n: 'no id' }, JSON.parse('{"id":"__proto__","n":"odd"}')])
    expect(Object.getPrototypeOf(EXIDX)).toBe(Object.prototype)
    expect(EXIDX.n).toBeUndefined()
    registerGuestCustom(undefined)
  })

  it('counts a guest exercise without the flag as custom', () => {
    const ex = { id: 'g1', n: 'old' }
    registerGuestCustom([ex])
    expect(isCustomEx(ex)).toBe(true)
    registerGuestCustom([])
    expect(isCustomEx(ex)).toBe(false)
  })
})

describe('studentView', () => {
  it('has nothing of the signed-in store', () => {
    const S = structuredClone(DEF)
    for (const k of Object.keys(S)) S[k] = 'TRAINER'
    useStore.setState({ S })
    const v = studentView('s1', answer({ workouts: [{ id: 'w' }], unit: 'lb', active: { id: 'x' } }))
    expect(JSON.stringify(v)).not.toContain('TRAINER')
    expect(v).toEqual({
      sid: 's1', S: { ...DEF, workouts: [{ id: 'w' }], unit: 'lb', active: null },
      shares: { photos: true }, linkedAt: 5, versions: [{ v: 1 }],
    })
  })

  it('keeps the default where the document holds null or another type', () => {
    const lists = { workouts: null, routines: null, bodyweight: 'x', customEx: {}, week: [], dayPlan: 3, exWeights: null, measurements: false }
    expect(studentView('s1', answer({ ...lists, unit: null, weekStart: '0', wdec: null, volumeWarmups: null })).S).toEqual({ ...DEF, active: null })
    // Null is a value of its own where the default is null, and a key without a default passes.
    const free = { targetW: 70, queue: null, effort: 'rir', scheduleMode: null, oneRmFormula: 'brzycki', showRir: false }
    expect(studentView('s1', answer(free)).S).toMatchObject(free)
  })
})

describe('the student’s own exercise ids', () => {
  // c1 is also an exercise of the trainer's, 0025 also one of the catalogue; `gone` was deleted by
  // the student, and the trainer has an exercise of that id.
  const ex = [
    { id: 'c1', n: 'their row', custom: true, bp: 'back', muscleWeights: { lats: 1 } },
    { id: '0025', n: 'their press', custom: true, bp: 'chest', muscleWeights: { triceps: 1 } },
  ]
  const entry = (id, w) => ({ id, n: 'name ' + id, sets: [{ w, r: 5, done: true }], target: { id, mode: 'reps' }, planned: { id, sets: 1 } })
  const data = () => ({
    customEx: structuredClone(ex),
    workouts: [
      { id: 'c1', d: '2026-10-01', routineIds: ['c1'], prs: ['c1', '0025', '0043'], entries: [entry('c1', 40), entry('0025', 50), entry('0043', 60), entry('gone', 5)] },
      { id: 'w2', d: '2026-10-02', prs: null, entries: null },
    ],
    routines: [{ id: 'c1', name: 'A', ex: [{ id: 'c1' }, { id: '0025' }, { id: '0043' }] }],
    week: { 1: 'c1' },
    exWeights: { c1: { w: 40 }, '0025': { w: 50 }, '0043': { w: 60 } },
    dbLoad: { c1: 'each' }, loadKind: { '0025': { kind: 'single' } },
  })
  const G = id => 'guest:' + id

  it('get a name of their own wherever they are referred to; everything else stays', () => {
    const given = data()
    const { S } = studentView('s1', answer(given))
    expect(given).toEqual(data())
    expect(S.customEx.map(e => e.id)).toEqual([G('c1'), G('0025')])
    const [w, empty] = S.workouts
    const ids = [G('c1'), G('0025'), '0043', G('gone')]
    expect(w.entries.map(e => e.id)).toEqual(ids)
    expect(w.entries.map(e => e.target.id)).toEqual(ids)
    expect(w.entries.map(e => e.planned.id)).toEqual(ids)
    expect(w.prs).toEqual(ids.slice(0, 3))
    expect(empty).toEqual(data().workouts[1])
    expect(S.routines[0].ex.map(e => e.id)).toEqual(ids.slice(0, 3))
    expect([S.exWeights, S.dbLoad, S.loadKind]).toEqual([
      { [G('c1')]: { w: 40 }, [G('0025')]: { w: 50 }, '0043': { w: 60 } }, { [G('c1')]: 'each' }, { [G('0025')]: { kind: 'single' } }])
    // Workout and routine ids are no exercises, whatever they are called.
    expect([w.id, w.routineIds, S.routines[0].id, S.week]).toEqual(['c1', ['c1'], 'c1', { 1: 'c1' }])
  })

  it('stands up to odd shapes, and leaves out nothing it does not know', () => {
    const odd = {
      customEx: [null, { n: 'no id' }, JSON.parse('{"id":"__proto__","n":"x"}')], workouts: [null, { entries: [null, { sets: [] }, { id: 7, target: null }] }],
      routines: [null, { id: 'r' }], exWeights: null, dbLoad: JSON.parse('{"__proto__":"each"}'),
    }
    const { S } = studentView('s1', answer(odd))
    expect(S.customEx).toEqual([null, { n: 'no id' }, { id: G('__proto__'), n: 'x' }])
    expect(S.workouts).toEqual([null, { entries: [null, { sets: [] }, { id: G('7'), target: null }] }])
    expect([S.routines, S.exWeights, S.dbLoad]).toEqual([[null, { id: 'r' }], {}, { [G('__proto__')]: 'each' }])
    expect(studentView('s1', answer(undefined)).S).toEqual({ ...DEF, active: null })
  })

  it('leave the trainer’s and the catalogue’s alone while the page is open, a later sync included', () => {
    const catalogue = EXIDX['0025']
    const gone = { id: 'gone', n: 'trainer only', custom: true }
    registerCustom([own, gone])
    const v = studentView('s1', answer(data()))
    open(v)
    registerCustom([own, gone])
    expect([EXIDX.c1, EXIDX['0025'], EXIDX.gone]).toEqual([own, catalogue, gone])
    expect(v.S.workouts[0].entries.map(e => EXIDX[e.id]?.n)).toEqual(['their row', 'their press', EXIDX['0043'].n, undefined])
  })

  it('change nothing in names, muscles or best sets', () => {
    const read = (S, id) => [exerciseNameFor(EXIDX[id]), loadOf([{ id, sets: 3 }]), bestSetFor(S, id, 'reps')?.set, S.exWeights[id]]
    const asStudent = data()
    registerCustom(asStudent.customEx)
    const before = ['c1', '0025', '0043'].map(id => read(asStudent, id))
    registerCustom([own])
    const v = studentView('s1', answer(data()))
    open(v)
    expect(before[0][2]).toMatchObject({ w: 40, r: 5 })
    expect([G('c1'), G('0025'), '0043'].map(id => read(v.S, id))).toEqual(before)
  })
})

describe('openStudentView', () => {
  const view = (sid, data) => studentView(sid, answer(data))

  it('registers the exercises, the media path and the decimals, and close puts the own ones back', () => {
    registerCustom([own])
    const close = open(view('s 1', { wdec: 2, customEx: [theirs] }))
    expect(studentViewOpen()).toBe(true)
    expect(EXIDX['guest:c1'].n).toBe('theirs')
    expect(EXIDX.c1).toBe(own)
    expect(weightDecimals()).toBe(2)
    expect(remoteMediaPath('ab')).toBe('/api/trainer/students/s%201/media/ab')
    close()
    expect(studentViewOpen()).toBe(false)
    expect(EXIDX['guest:c1']).toBeUndefined()
    expect(EXIDX.c1).toBe(own)
    expect(weightDecimals()).toBe(1)
    expect(remoteMediaPath('ab')).toBeNull()
  })

  it('gives back the decimals the store holds at close, not at open', () => {
    const close = open(view('a', { wdec: 1 }))
    useStore.setState({ S: { ...useStore.getState().S, wdec: 2 } })
    close()
    expect(weightDecimals()).toBe(2)
  })

  it('closing an older view keeps the newer one, the same student opened twice included', () => {
    const a = view('a', { customEx: [{ id: 'ga', n: 'a' }] })
    const closeA = open(a)
    const closeB = open(view('b', { wdec: 2, customEx: [{ id: 'gb', n: 'b' }] }))
    closeA()
    expect(EXIDX['guest:ga']).toBeUndefined()
    expect(EXIDX['guest:gb'].n).toBe('b')
    expect(weightDecimals()).toBe(2)
    expect(remoteMediaPath('h')).toContain('/students/b/')
    const first = open(a)
    closeB()
    open(a)
    first()
    expect(EXIDX['guest:ga'].n).toBe('a')
    expect(remoteMediaPath('h')).toContain('/students/a/')
  })
})

describe('in a component', () => {
  let host, root, media, made, revoked, got
  const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) }) }
  const Probe = ({ file, auto = true }) => { got = useMediaUrl(file, { auto }); return null }
  const mount = async el => { act(() => root.render(el)); await settle() }
  const file = jpeg()
  let hash

  beforeEach(async () => {
    hash = await sha256Hex(file)
    made = []; revoked = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation(b => 'blob:r/' + made.push(b))
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(u => { revoked.push(u) })
    media = createMediaStore(memoryBackend(), { objectURL: { createObjectURL: () => 'blob:local', revokeObjectURL: () => {} } })
    _setMediaStore(media)
    net.apiBlob.mockReset().mockImplementation(async () => new Blob([file]))
    // Signed in to a server that stores media: the own route would be asked without the view.
    useStore.setState({ user: { id: 't' }, config: { media: {} } })
    host = document.createElement('div')
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); _setMediaStore(null); vi.restoreAllMocks() })

  it('useViewS reads the view, else the store', async () => {
    let S
    const Read = ({ view }) => { S = useViewS(view); return null }
    const v = studentView('a', answer({ unit: 'lb' }))
    await mount(createElement(Read, { view: v }))
    expect(S).toBe(v.S)
    await mount(createElement(Read))
    expect(S).toBe(useStore.getState().S)
  })

  it('a remote file comes from the student route once, stays out of the store and is revoked', async () => {
    open(studentView('a', answer()))
    await mount(createElement(Probe, { file: { hash, mime: 'image/jpeg', size: file.length } }))
    expect(got).toMatchObject({ url: 'blob:r/1', status: 'ready' })
    expect(made[0].type).toBe('image/jpeg')
    expect(net.apiBlob.mock.calls).toEqual([[`/api/trainer/students/a/media/${hash}`, { expectSize: file.length }]])
    expect(await media.list()).toEqual([])
    expect(revoked).toEqual([])
    await mount(null)
    expect(revoked).toEqual(['blob:r/1'])
  })

  it('a copy the device already has is used', async () => {
    await media.put(hash, new Blob([file]), { mime: 'image/jpeg', pending: false })
    open(studentView('a', answer()))
    await mount(createElement(Probe, { file: { hash, mime: 'image/jpeg' } }))
    expect(got.url).toBe('blob:local')
    expect(net.apiBlob).not.toHaveBeenCalled()
  })

  it('waits for a tap where it should, and a tap while loading does not start over', async () => {
    let answerNow
    net.apiBlob.mockImplementation(() => new Promise(r => { answerNow = () => r(new Blob([file])) }))
    open(studentView('a', answer()))
    await mount(createElement(Probe, { auto: false, file: { hash, mime: 'image/jpeg' } }))
    expect(got.status).toBe('idle')
    act(() => got.load()); await settle()
    act(() => got.load()); await settle()
    expect(net.apiBlob).toHaveBeenCalledTimes(1)
    answerNow(); await settle()
    expect(got.status).toBe('ready')
  })

  it('a connection that turns metered or drops does not take away what is showing', async () => {
    open(studentView('a', answer()))
    const f = { hash, mime: 'image/jpeg' }
    await mount(createElement(Probe, { file: f }))
    await mount(createElement(Probe, { file: f, auto: false }))
    expect(got).toMatchObject({ url: 'blob:r/1', status: 'ready' })
    expect(revoked).toEqual([])
    expect(net.apiBlob).toHaveBeenCalledTimes(1)
  })

  it('a config that arrives late does not start a download over', async () => {
    useStore.setState({ config: null })
    open(studentView('a', answer()))
    await mount(createElement(Probe, { file: { hash, mime: 'image/jpeg' } }))
    await act(async () => useStore.setState({ config: { media: {} } })); await settle()
    expect(got).toMatchObject({ url: 'blob:r/1', status: 'ready' })
    expect(net.apiBlob).toHaveBeenCalledTimes(1)
  })

  it('bytes that are not the file are not shown, nor asked for on the own route', async () => {
    net.apiBlob.mockImplementation(async () => new Blob([png()]))
    open(studentView('a', answer()))
    await mount(createElement(Probe, { file: { hash, mime: 'image/jpeg' } }))
    expect(got).toMatchObject({ url: null, status: 'missing' })
    expect(made).toEqual([])
    expect(net.apiBlob).toHaveBeenCalledTimes(1)
  })

  it('an answer after the page is gone makes no URL', async () => {
    let answerNow
    net.apiBlob.mockImplementation(() => new Promise(r => { answerNow = () => r(new Blob([file])) }))
    const close = open(studentView('a', answer()))
    await mount(createElement(Probe, { file: { hash, mime: 'image/jpeg' } }))
    await mount(null)
    close()
    answerNow(); await settle()
    expect(made).toEqual([])
    expect(await media.list()).toEqual([])
  })

  it('a picture still on screen as the view closes never turns to the own route', async () => {
    const close = open(studentView('a', answer()))
    net.apiBlob.mockRejectedValue(Object.assign(new Error('gone'), { status: 404 }))
    await mount(createElement(Probe, { file: { hash, mime: 'image/jpeg' } }))
    close()
    act(() => got.load()); await settle()
    expect(net.apiBlob).toHaveBeenCalledTimes(2)
    for (const [path] of net.apiBlob.mock.calls) expect(path).toContain('/api/trainer/students/a/')
  })
})
