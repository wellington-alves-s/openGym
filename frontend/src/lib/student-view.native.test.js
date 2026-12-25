// @vitest-environment happy-dom
// A trainer reading a student: the weight decimals are the student's then and the exercise
// index holds theirs too, and what the phone writes outside the app (Apple Health, widgets, watch, Lock Screen) is built
// with both from the trainer's own log. All of it waits for the student's page to close.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ st: null, subs: new Set(), files: {}, health: [], write: null }))
vi.mock('../store/useStore.js', () => {
  const useStore = sel => sel(h.st)
  useStore.getState = () => h.st
  useStore.setState = patch => { const prev = h.st; h.st = { ...prev, ...patch }; h.subs.forEach(fn => fn(h.st, prev)) }
  useStore.subscribe = fn => { h.subs.add(fn); return () => h.subs.delete(fn) }
  return { DEF: { customEx: [], wdec: 1 }, useStore }
})
vi.mock('./mobile.js', () => ({
  MOBILE: true, nativePlatform: async () => 'ios',
  readJsonFile: async f => h.files[f] || null, writeJsonFile: async (f, v) => { h.files[f] = v },
}))
vi.mock('@capacitor/app', () => ({ App: { addListener: () => ({ remove() {} }) } }))
vi.mock('@capacitor/core', () => ({
  registerPlugin: () => ({
    setEnabled: async () => {}, status: async () => ({ status: 'available', granted: true }),
    write: async arg => { h.health.push(arg); if (h.write) await h.write() }, remove: async () => {},
  }),
}))

import { useStore } from '../store/useStore.js'
import { registerCustom } from './exercises.js'
import { setWeightDecimals } from './format.js'
import { initHealthSync, syncHealth } from './health-sync.js'
import { _resetLiveActivity, _setLivePluginForTest, startLiveActivitySync } from './live-activity.js'
import { openStudentView, studentView } from './student-view.js'
import { _resetWatchSync, _setWatchPluginForTest, startWatchSync } from './watch-sync.js'
import { _resetWidgets, _setWidgetPluginForTest, startWidgetSync } from './widgets.js'

const mine = { id: 'im1', n: 'Trainer lift', custom: true, bp: 'back' }
const theirs = { id: 'im1', n: 'Student lift', custom: true, bp: 'back' }
const entry = done => ({ id: 'im1', target: { mode: 'reps' }, sets: [{ w: 60.25, r: 8, done }] })
const NOW = new Date(2026, 9, 14, 12).getTime()
const workout = id => ({ id, d: '2026-10-13', start: NOW - 9e7, end: NOW - 8.6e7, name: 'Push', prs: ['im1'], entries: [entry(true)] })
const own = () => ({
  unit: 'kg', wdec: 2, customEx: [mine], bodyweight: [], dayPlan: {}, week: { 3: ['r1'] }, workouts: [workout('w1')],
  routines: [{ id: 'r1', name: 'Push', ex: [{ id: 'im1', sets: 3, reps: 8, weight: 60.25 }] }],
  active: { id: 'a1', name: 'Push', start: NOW - 6e5, cur: 0, entries: [entry(false)] },
})
const change = patch => useStore.setState({ S: { ...useStore.getState().S, ...patch } })
const flush = () => vi.advanceTimersByTimeAsync(5000)

let sent, stops, close
const last = kind => sent.filter(x => x[0] === kind).at(-1)?.[1] || ''
const all = () => JSON.stringify([sent, h.health])

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW })
  localStorage.clear()
  sent = []; h.health = []; h.write = null; h.subs.clear(); close = null
  h.files = { 'opengym-health.json': { on: true, written: {} } }
  h.st = { S: own(), ready: true }
  registerCustom([mine]); setWeightDecimals(2)
  const rest = { drain: async () => ({ events: [] }), ack: async () => {}, addListener: async () => ({ remove() {} }) }
  _setWidgetPluginForTest({ write: async ({ json }) => { sent.push(['widget', json]) } })
  _setLivePluginForTest({ ...rest, status: async () => ({ supported: true }), update: async a => { sent.push(['live', a.state]) }, end: async () => { sent.push(['live', 'end']) } })
  _setWatchPluginForTest({
    ...rest, status: async () => ({ paired: true, installed: true }), openOnWatch: async a => { sent.push(['open', JSON.stringify(a)]) },
    sendSnapshot: async ({ json }) => { sent.push(['watch', json]); return { sent: true } },
    sendClips: async a => { sent.push(['clips', JSON.stringify(a)]) }, dropClips: async () => { sent.push(['clips', 'drop']) },
  })
  const useUI = { getState: () => ({ timer: null }), subscribe: () => () => {} }
  initHealthSync(() => useStore.getState().S)
  stops = [await startWidgetSync({ useStore }), await startLiveActivitySync({ useStore, useUI }), await startWatchSync({ useStore, useUI })]
  await flush()
  await syncHealth(useStore.getState().S)
})
afterEach(() => {
  close?.()
  stops.forEach(stop => stop())
  _resetWidgets(); _resetLiveActivity(); _resetWatchSync()
  vi.useRealTimers()
})
const open = () => { close = openStudentView(studentView('s1', { data: { wdec: 1, customEx: [theirs] } })) }

it('writes nothing while a student’s page is open, and the trainer’s own once it closes', async () => {
  expect(last('widget')).toContain('60.25 kg')
  expect(last('live')).toContain('Trainer Lift')
  expect(last('watch')).toContain('Trainer Lift')
  change({ workouts: [workout('w1'), workout('w2')] })   // a send is already waiting as the page opens
  open()
  sent = []; h.health = []
  change({ active: { ...useStore.getState().S.active, name: 'Pull' }, workouts: [...useStore.getState().S.workouts, workout('w3')] })
  syncHealth(useStore.getState().S)
  document.dispatchEvent(new Event('visibilitychange'))
  await flush()
  expect(sent).toEqual([])
  expect(h.health).toEqual([])

  close()
  await flush()
  expect(['widget', 'live', 'watch'].map(k => sent.filter(x => x[0] === k).length)).toEqual([1, 1, 1])
  expect(h.health).toHaveLength(1)
  // The workouts that came in meanwhile, and not the one written before again.
  expect(h.health[0].sessions.map(s => s.id)).toEqual(['opengym-w-w2', 'opengym-w-w3'])
  expect(all()).toContain('60.25')
  expect(all()).not.toMatch(/student lift/i)
  expect(last('live')).toContain('Pull')
})

it('a pass under way as the page opens writes no further one until it closes', async () => {
  // Ids of its own: the module remembers what an earlier test wrote.
  let go
  h.health = []
  h.write = () => new Promise(r => { go = r })
  change({ workouts: [workout('w8')] })
  syncHealth(useStore.getState().S)
  await flush()
  change({ workouts: [workout('w8'), workout('w9')] })
  syncHealth(useStore.getState().S)
  open()
  h.write = null
  go(); await flush()
  expect(h.health).toHaveLength(1)
  close(); await flush()
  expect(h.health).toHaveLength(2)
  expect(JSON.stringify(h.health)).not.toMatch(/student lift/i)
})

it('a workout that turns up meanwhile opens the watch app with the type the trainer’s own exercise has', async () => {
  open()
  sent = []
  change({ active: { ...useStore.getState().S.active, id: 'a2', start: Date.now() } })
  await flush()
  expect(sent).toEqual([['open', '{"type":"strength_training"}']])
})

it('switching to another student holds on', async () => {
  open()
  const first = close
  open()
  sent = []
  first()
  change({ active: null })
  await flush()
  expect(sent).toEqual([])
})
