import { describe, it, expect } from 'vitest'
import { TIME_KEYS, WORK_MAX_SEC, tickTimes, addTimes, clearTimes, applyRestOver, dropMarks, timeSplit } from './set-timing.js'
import { copyRowAt, makeWarmupAt, makeWorkAt } from './history.js'

describe('tickTimes', () => {
  it('splits a tick after rest and prep into its three parts', () => {
    const timing = { restMs: 90000, prepMs: 5000, workAt: 1000000 }
    expect(tickTimes({ timing, timer: null, now: 1030000, mode: 'reps' })).toEqual({ tRest: 90, tPrep: 5, tWork: 30 })
  })
  it('takes a running rest up to the tick', () => {
    expect(tickTimes({ timing: null, timer: { startedAt: 1000, paused: true }, now: 41000, mode: 'reps' })).toEqual({ tRest: 40 })
  })
  it('takes a running preparation as preparation, on top of what was banked', () => {
    const timing = { restMs: 60000, prepMs: 2000 }
    expect(tickTimes({ timing, timer: { startedAt: 1000, kind: 'prep' }, now: 4000, mode: 'reps' })).toEqual({ tRest: 60, tPrep: 5 })
  })
  it('counts no lifting while a countdown runs', () => {
    expect(tickTimes({ timing: { workAt: 1000 }, timer: { startedAt: 11000 }, now: 21000, mode: 'reps' })).toEqual({ tRest: 10 })
    expect(tickTimes({ timing: { workAt: 1000 }, timer: { startedAt: 11000, kind: 'switch' }, now: 21000, mode: 'reps' })).toEqual({ tRest: 10 })
  })
  it('ignores a finished countdown', () => {
    expect(tickTimes({ timing: { workAt: 1000 }, timer: { startedAt: 500, ready: true }, now: 21000, mode: 'reps' })).toEqual({ tWork: 20 })
  })
  it('measures lifting for reps only', () => {
    expect(tickTimes({ timing: { workAt: 1000 }, timer: null, now: 21000, mode: 'time' })).toEqual({})
  })
  it('drops a phone left aside', () => {
    expect(WORK_MAX_SEC).toBe(300)
    expect(tickTimes({ timing: { workAt: 1000 }, timer: null, now: 302000, mode: 'reps' })).toEqual({})
    expect(tickTimes({ timing: { workAt: 1000 }, timer: null, now: 301000, mode: 'reps' })).toEqual({ tWork: 300 })
  })
  it('leaves out of a tick heard of late what a countdown ran after it', () => {
    expect(tickTimes({ timing: { restMs: 90000, over: { at: 100000 } }, timer: null, now: 70000, mode: 'reps' })).toEqual({ tRest: 60 })
    expect(tickTimes({ timing: { restMs: 90000, prepMs: 5000, workAt: 105000 }, timer: null, now: 70000, mode: 'reps' })).toEqual({ tRest: 60 })
  })
  it('drops a late tick without eating banked time', () => {
    expect(tickTimes({ timing: null, timer: { startedAt: 5000 }, now: 1000, mode: 'reps' })).toEqual({})
    expect(tickTimes({ timing: { restMs: 30000 }, timer: { startedAt: 5000 }, now: 1000, mode: 'reps' })).toEqual({ tRest: 30 })
  })
})

describe('set times on a row', () => {
  it('adds the two sides of one set', () => {
    const row = {}; addTimes(row, { tWork: 20 }); addTimes(row, { tWork: 25, tRest: 10 })
    expect(row).toEqual({ tWork: 45, tRest: 10 })
  })
  it('clears the three fields and nothing else', () => {
    const row = { w: 50, done: true, tPrep: 5, tWork: 30, tRest: 90 }
    clearTimes(row)
    expect(row).toEqual({ w: 50, done: true })
    expect(TIME_KEYS).toEqual(['tPrep', 'tWork', 'tRest'])
  })
  it('does not carry set times to a copy', () => {
    expect(copyRowAt([{ w: 50, r: 5, done: true, tWork: 30, tRest: 90, tPrep: 5 }], 0)[1]).toEqual({ w: 50, r: 5, done: false })
  })
  it('keeps the times of a set made a warm-up and back', () => {
    const times = { tPrep: 5, tWork: 30, tRest: 90 }
    const side = { w: 20, r: 5, done: true }
    for (const row of [{ w: 50, r: 5, done: true, ...times }, { w: 20, r: 10, done: true, sides: { L: side, R: side }, ...times }]) {
      const warm = makeWarmupAt([row], 0)
      expect(warm[0]).toMatchObject({ phase: 'warmup', ...times })
      expect(makeWorkAt(warm, 0)[0]).toMatchObject(times)
    }
  })
})

describe('applyRestOver', () => {
  it('banks a normal rest and a switch pause as rest', () => {
    for (const kind of [undefined, 'switch']) {
      expect(applyRestOver({ restMs: 1000, workAt: 7 }, { kind, startedAt: 10000, at: 70000 }))
        .toEqual({ restMs: 61000, workAt: 7, over: { kind: 'rest', at: 70000 } })
    }
  })
  it('banks a preparation as preparation, from nothing', () => {
    expect(applyRestOver(null, { kind: 'prep', startedAt: 1000, at: 6000 })).toEqual({ prepMs: 5000, over: { kind: 'prep', at: 6000 } })
  })
  it('adds nothing for a countdown with no usable start', () => {
    expect(applyRestOver({ restMs: 1000 }, { startedAt: 9000, at: 1000 })).toMatchObject({ restMs: 1000 })
    expect(applyRestOver({ restMs: 1000 }, { at: 1000 })).toMatchObject({ restMs: 1000 })
  })
})

describe('dropMarks', () => {
  it('keeps the banked time and an ended rest, nothing of the set under way', () => {
    const bank = { restMs: 60000, prepMs: 5000 }
    const rest = { kind: 'rest', at: 9 }
    expect(dropMarks({ ...bank, workAt: 7, hold: { idx: 0, i: 0 }, over: { kind: 'prep', at: 9 } })).toEqual(bank)
    expect(dropMarks({ ...bank, workAt: 7, over: rest })).toEqual({ ...bank, over: rest })
  })
})

describe('timeSplit', () => {
  const measured = { entries: [
    { target: { mode: 'reps' }, sets: [{ w: 50, r: 5, done: true, tPrep: 5, tWork: 30, tRest: 90 }] },
    { target: { mode: 'time', sec: 45 }, sets: [
      { sec: 20, w: 0, done: true, phase: 'warmup', warmup: true },
      { sec: 40, w: 0, done: true, tPrep: 5 },
      { sec: 45, w: 0, done: false },
    ] },
    { target: { mode: 'cardio', min: 20 }, sets: [{ min: 2.5, speed: 8, done: true }, { min: 20, speed: 8, done: false }] },
  ] }
  const old = { entries: [{ target: { mode: 'time' }, sets: [{ sec: 45, w: 0, done: true }] }] }

  it('adds up preparation, execution, rest and the rest of the time', () => {
    // exec: 30 lifting + 20 warm-up hold + 40 hold + 150 cardio
    expect(timeSplit(measured, 600000)).toEqual({ prep: 10, exec: 240, rest: 90, other: 260, total: 600 })
  })
  it('never shows a negative rest of the time', () => {
    expect(timeSplit(measured, 10000)).toEqual({ prep: 10, exec: 240, rest: 90, other: 0, total: 340 })
  })
  it('leaves old workouts without a split', () => {
    expect(timeSplit(old, 3600000)).toBeNull()
  })
})
