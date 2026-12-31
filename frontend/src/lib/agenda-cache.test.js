// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agendaStamp, clearAgendaCache, readAgendaCache, subscribeAgenda, writeAgendaCache } from './agenda-cache.js'

const KEY = 'gym_agenda_v1:u1'
const item = (over = {}) => ({ date: '2027-03-09', time: '07:00', minutes: 60, kind: 'session', cancelled: false, ...over })
const agenda = (items = [item()]) => ({ trainer: { name: 'Carla' }, items })

afterEach(() => localStorage.clear())

describe('agenda cache', () => {
  it('keeps one copy per account', () => {
    writeAgendaCache('u1', agenda())
    expect(readAgendaCache('u1')).toEqual(agenda())
    expect(readAgendaCache('u2')).toBeNull()
    expect(readAgendaCache(undefined)).toBeNull()
  })

  it('reads a value off shape as null', () => {
    for (const raw of ['not json', 'null', '[]', '{}', '{"items":[]}', '{"trainer":{"name":1},"items":[]}', '{"trainer":{"name":"C"},"items":{}}']) {
      localStorage.setItem(KEY, raw)
      expect(readAgendaCache('u1'), raw).toBeNull()
    }
  })

  it('leaves out an item off shape, which the screen could not draw', () => {
    const bad = [null, item({ date: 'soon' }), item({ time: 7 }), item({ minutes: '60' }), item({ kind: 'personal' }), item({ cancelled: undefined })]
    localStorage.setItem(KEY, JSON.stringify(agenda([item(), ...bad])))
    expect(readAgendaCache('u1').items).toEqual([item()])
  })

  it('answers the same object until the copy changes', () => {
    writeAgendaCache('u1', agenda())
    const first = readAgendaCache('u1')
    expect(readAgendaCache('u1')).toBe(first)
    writeAgendaCache('u1', agenda([]))
    expect(readAgendaCache('u1')).not.toBe(first)
  })

  it('a clear removes the copy and changes the stamp, with nothing there too', () => {
    writeAgendaCache('u1', agenda())
    const before = agendaStamp('u1')
    clearAgendaCache('u1')
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(agendaStamp('u1')).not.toBe(before)
    const empty = agendaStamp('u1')
    clearAgendaCache('u1')
    expect(agendaStamp('u1')).not.toBe(empty)
  })

  it('tells who subscribed of a write, a clear and a return to the app, until they leave', () => {
    const seen = vi.fn()
    const off = subscribeAgenda(seen)
    writeAgendaCache('u1', agenda())
    clearAgendaCache('u1')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(seen).toHaveBeenCalledTimes(3)
    off()
    writeAgendaCache('u1', agenda())
    document.dispatchEvent(new Event('visibilitychange'))
    expect(seen).toHaveBeenCalledTimes(3)
  })
})
