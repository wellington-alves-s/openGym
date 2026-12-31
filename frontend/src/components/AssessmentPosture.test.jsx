// @vitest-environment happy-dom
// The posture, the next assessment and the fat goal, in the real form and with the marks of the real rules.
import React, { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import AssessmentForm from './AssessmentForm.jsx'
import { validContent } from '../lib/assessments.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const BASE = { date: '2026-12-20', profile: {}, values: {}, note: '' }
const FULL = { ...BASE, tests: {}, posture: {}, nextDate: null, fatGoal: null }

let host, root, now, setContent
function Harness({ start }) {
  const [content, set] = useState(start)
  now = content
  setContent = set
  return <AssessmentForm content={content} onChange={set} unit="kg" />
}
const show = (start = FULL) => act(() => root.render(<Harness start={start} />))
const sent = () => validContent(now)
const group = (name, el = host) => el.querySelector(`[role="group"][aria-label="${name}"]`)
const button = (name, el = host) => [...el.querySelectorAll('button')].find(b => b.textContent.trim() === name)
const press = (name, el) => act(() => button(name, el).click())
const field = label => [...host.querySelectorAll('label')].find(l => l.querySelector('span')?.textContent === label)?.querySelector('input')
const noteOf = region => host.querySelector(`textarea[aria-label="${region}: note"]`)
const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const marked = el => el.getAttribute('aria-invalid') === 'true'
const saidOf = el => document.getElementById(el.getAttribute('aria-describedby')).textContent
const summaryOf = el => el.closest('details').querySelector('summary').textContent

beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove() })

describe('posture', () => {
  it('says it is no diagnosis, and a valgus on the left leaves when a varus on both is marked', () => {
    show()
    expect(host.textContent).toContain('Observation, not a diagnosis.')
    press('Left', group('Valgus'))
    expect(sent().posture).toEqual({ knees: { devs: { valgus: 'l' } } })
    expect(button('Left', group('Valgus')).getAttribute('aria-pressed')).toBe('true')
    press('Both', group('Varus'))
    expect(sent().posture).toEqual({ knees: { devs: { varus: 'b' } } })
    expect(button('–', group('Valgus')).getAttribute('aria-pressed')).toBe('true')
    expect(button('–', group('Valgus')).getAttribute('aria-label')).toBe('Not marked')
    expect(button('Left', group('Valgus')).hasAttribute('aria-label')).toBe(false)
    press('–', group('Varus'))
    expect(sent().posture).toEqual({})
  })

  it('No deviation clears the deviations, and a deviation turns it off', () => {
    show()
    const head = () => group('Head and neck')
    const none = () => button('No deviation', head())
    press('Head forward', head())
    press('Right', group('Head tilted'))
    expect(sent().posture).toEqual({ head: { devs: { forward: true, tilted: 'r' } } })
    press('No deviation', head())
    expect(sent().posture).toEqual({ head: { devs: {} } })
    expect(none().getAttribute('aria-pressed')).toBe('true')
    expect(button('Head forward', head()).getAttribute('aria-pressed')).toBe('false')
    press('Head forward', head())
    expect(none().getAttribute('aria-pressed')).toBe('false')
    press('Head forward', head())
    expect(sent().posture).toEqual({})
    press('No deviation', head())
    press('No deviation', head())
    expect(now.posture).toEqual({})
  })

  it('the note shows with a state; without one it is marked, and clearing it keeps the field', () => {
    show()
    expect(noteOf('Hip')).toBeNull()
    press('No deviation', group('Hip'))
    expect(noteOf('Hip').getAttribute('maxlength')).toBe('500')
    type(noteOf('Hip'), 'left higher')
    expect(marked(noteOf('Hip'))).toBe(false)
    expect(sent().posture).toEqual({ hip: { devs: {}, note: 'left higher' } })
    press('No deviation', group('Hip'))
    expect(marked(noteOf('Hip'))).toBe(true)
    expect(saidOf(noteOf('Hip'))).toBe('Choose “No deviation” or a deviation, or clear the note.')
    expect(summaryOf(noteOf('Hip'))).toContain('Incomplete or out of range')
    expect(sent().posture).toEqual({})
    type(noteOf('Hip'), '')
    expect(marked(noteOf('Hip'))).toBe(false)
    press('Anteversion', group('Hip'))
    expect(sent().posture).toEqual({ hip: { devs: { anteversion: true } } })
  })
})

describe('next assessment and fat goal', () => {
  it('a date before the record is marked and not sent, also when the record moves past it', () => {
    show()
    const next = () => field('Next assessment')
    expect(next().getAttribute('min')).toBe('2026-12-20')
    type(next(), '2027-03-01')
    expect(marked(next())).toBe(false)
    expect(sent().nextDate).toBe('2027-03-01')
    type(next(), '2026-12-19')
    expect(marked(next())).toBe(true)
    expect(saidOf(next())).toBe('Before the date of this assessment. Not saved.')
    expect(summaryOf(next())).toContain('Value out of range')
    expect(sent()).toHaveProperty('nextDate', null)
    type(next(), '2026-12-20')
    expect(marked(next())).toBe(false)
    act(() => setContent(c => ({ ...c, date: '2026-12-21' })))
    expect(marked(next())).toBe(true)
  })

  it('a date with a part still missing is marked', () => {
    show()
    const next = field('Next assessment')
    Object.defineProperty(next, 'validity', { configurable: true, value: { badInput: true } })
    act(() => { next.dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })
    expect(marked(next)).toBe(true)
    expect(saidOf(next)).toBe('Choose a valid date')
  })

  it('a goal of 61 is marked and not sent', () => {
    show()
    type(field('Body fat goal'), '61')
    expect(marked(field('Body fat goal'))).toBe(true)
    expect(saidOf(field('Body fat goal'))).toBe('Between 2 and 60 %. Not saved.')
    expect(sent()).toHaveProperty('fatGoal', null)
    type(field('Body fat goal'), '18,5')
    expect(marked(field('Body fat goal'))).toBe(false)
    expect(sent().fatGoal).toBe(18.5)
  })

  it('each section shows only when the record read had its key', () => {
    show(BASE)
    for (const text of ['Posture', 'Next assessment', 'Body fat goal', 'not a diagnosis']) expect(host.textContent).not.toContain(text)
    act(() => root.unmount()); root = createRoot(host)
    show({ ...BASE, nextDate: null, fatGoal: null })
    expect(field('Next assessment')).toBeTruthy()
    expect(field('Body fat goal')).toBeTruthy()
    expect(host.textContent).not.toContain('not a diagnosis')
    expect(group('Knees')).toBeNull()
  })
})
