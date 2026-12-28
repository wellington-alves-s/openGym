import { describe, expect, it } from 'vitest'
import { roster } from './roster.js'
import { addDays } from './program.js'

const TODAY = '2026-12-25'
const ago = n => addDays(TODAY, -n)
const at = iso => new Date(iso + 'T12:00:00').getTime()
const student = (id, over) => ({ id, name: id, status: 'active', phone: null, created: at(ago(200)), linkedAt: at(ago(100)), inactive: false, ...over })
const sent = (id, days, over) => ({ id, linkedAt: at(ago(100)), trained: days.map(n => ({ d: ago(n), start: null, end: null })), versions: [], messages: [], ...over })
const EVERY_DAY = [{ at: at(ago(90)), start: null, phases: [{ weeks: 0, days: [0, 1, 2, 3, 4, 5, 6] }] }]
const one = (s, e) => roster([s], e, TODAY)[0]

describe('roster', () => {
  it('holds the linked students only, an inactive one with its flag', () => {
    const list = [student('a'), student('b', { status: 'invited', linkedAt: null }), student('c', { status: 'unlinked' }), student('d', { inactive: true })]
    const out = roster(list, list.map(s => sent(s.id, [40])), TODAY)
    expect(out.map(s => [s.id, s.inactive, s.level])).toEqual([['a', false, 'lapsed'], ['d', true, 'lapsed']])
  })

  it('works the level out from the training days and the plan', () => {
    expect(one(student('a'), [sent('a', [2, 20], { versions: EVERY_DAY })])).toMatchObject({ level: 'returned', sinceLast: 2 })
    expect(one(student('a'), [sent('a', [1, 3, 9, 16, 23], { versions: EVERY_DAY })])).toMatchObject({ level: 'risk', sinceLast: 1 })
    expect(one(student('a'), [sent('a', Array.from({ length: 28 }, (_, i) => i + 1), { versions: EVERY_DAY })])).toMatchObject({ level: 'engaged' })
    expect(one(student('a'), [sent('a', [1, 5, 9, 16, 23])])).toMatchObject({ level: 'noplan' })
  })

  it('takes the day of a workout with no date from its start', () => {
    expect(one(student('a'), [sent('a', [], { trained: [{ d: null, start: at(ago(3)), end: null }, { d: null, start: null, end: null }] })]).sinceLast).toBe(3)
  })

  it('counts from the link the server sends, then from the record', () => {
    expect(one(student('a'), [sent('a', [], { linkedAt: at(ago(5)) })])).toMatchObject({ level: 'new', sinceLast: null, stopped: 5 })
    expect(one(student('a', { linkedAt: at(ago(20)) }), [sent('a', [], { linkedAt: null })])).toMatchObject({ level: 'risk', stopped: 20 })
    expect(one(student('a', { linkedAt: null, created: at(ago(31)) }), [sent('a', [], { linkedAt: null })])).toMatchObject({ level: 'lapsed', stopped: 31 })
  })

  it('has no level for a student who could not be read, was not sent, or when nothing came', () => {
    const none = { level: null, sinceLast: null, messages: [], forms: [] }
    expect(one(student('a'), [sent('a', [], { unreadable: true })])).toMatchObject(none)
    expect(one(student('a'), [sent('other', [1])])).toMatchObject(none)
    expect(one(student('a'), null)).toMatchObject(none)
  })

  it('carries the questionnaires answered, of a student who could not be read too', () => {
    const forms = [{ id: 'f', name: 'Anamnesis', sentAt: 1 }]
    expect(one(student('a'), [sent('a', [1], { forms })]).forms).toEqual(forms)
    expect(one(student('a'), [sent('a', [], { unreadable: true, forms })]).forms).toEqual(forms)
  })

  it('carries the messages', () => {
    const messages = [{ workoutId: 'w', d: ago(1), start: null, name: 'Push', text: 'Hi', at: 1 }]
    expect(one(student('a'), [sent('a', [1], { messages })]).messages).toEqual(messages)
  })
})
