// @vitest-environment happy-dom
// The tests section of an assessment, with the real picker and the marks of the real rules.
import React, { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AssessmentTests from './AssessmentTests.jsx'
import { outOfRange, validContent } from '../lib/assessments.js'
import { EXDB, isAssisted, isCardio, isHold } from '../lib/exercises.js'
import { oneRmEligible } from '../lib/assessment-tests.js'
import { isBellEx } from '../lib/dumbbells.js'
import { exerciseNameText } from '../lib/format.js'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const barbell = EXDB.find(e => e.eq === 'barbell' && oneRmEligible(e))
const bell = EXDB.find(e => isBellEx(e) && oneRmEligible(e))
const WOMAN = { sex: 'f', birthDate: '1990-05-03' }   // 36 on the date of the record

let host, root, sheetHost, sheetRoot, now, toast, setTests
function Harness({ start, profile, unit, suggestions }) {
  const [tests, set] = useState(start)
  now = tests
  setTests = set
  const content = { date: '2026-12-20', profile, values: {}, note: '', tests }
  return <AssessmentTests tests={tests} onChange={set} profile={profile} date={content.date} unit={unit} wrong={outOfRange(content)} suggestions={suggestions} />
}
const show = (start = {}, { profile = WOMAN, unit = 'kg', suggestions = [] } = {}) =>
  act(() => root.render(<Harness start={start} profile={profile} unit={unit} suggestions={suggestions} />))
const sent = () => validContent({ date: '2026-12-20', profile: {}, values: {}, note: '', tests: now }).tests
const field = (label, el = host) => [...el.querySelectorAll('label')].find(l => l.querySelector('span').textContent === label)?.querySelector('input, textarea')
const button = (name, el = host) => [...el.querySelectorAll('button')].filter(b => b.textContent.trim() === name).at(-1)
const press = (name, el) => act(() => button(name, el).click())
const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const marked = el => el.getAttribute('aria-invalid') === 'true'
const saidOf = el => document.getElementById(el.getAttribute('aria-describedby')).textContent
const openPicker = () => {
  press('Add exercise')
  const sheet = useUI.getState().sheets.at(-1)
  act(() => sheetRoot.render(sheet.render(() => useUI.getState().closeSheet(sheet.id))))
}
const search = q => type(sheetHost.querySelector('.search input'), q)
const rowsOf = () => [...sheetHost.querySelectorAll('.list .item:not(.ex-new)')]
const pick = ex => {
  search(ex.n)
  act(() => rowsOf().find(r => r.querySelector('.tt').textContent.toLowerCase() === exerciseNameText(ex).toLowerCase()).click())
}

beforeEach(() => {
  toast = vi.fn()
  useUI.setState({ sheets: [], toast })
  useStore.setState({ S: structuredClone(DEF), user: { id: 't1' } })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  sheetHost = document.createElement('div'); document.body.appendChild(sheetHost); sheetRoot = createRoot(sheetHost)
})
afterEach(() => { act(() => { root.unmount(); sheetRoot.unmount() }); host.remove(); sheetHost.remove() })

describe('sit and reach', () => {
  it('without the zero of the box the reach is marked; with it, the category and the row of the table', () => {
    show()
    type(field('Sit and reach'), '30,5')
    expect(marked(field('Sit and reach'))).toBe(true)
    expect(saidOf(field('Sit and reach'))).toBe('Choose the zero of the box.')
    expect(host.textContent).not.toContain('Classification')
    press('26 cm')
    expect(marked(field('Sit and reach'))).toBe(false)
    expect(sent()).toEqual({ wells: { cm: 30.5, zero: 26 } })
    expect(host.textContent).toContain('ClassificationFair')
    const cells = () => [...host.querySelector('table').querySelectorAll('td')].map(c => c.textContent)
    expect(cells()).toEqual(['27', '32', '36', '41'])
    press('23 cm')
    expect(host.textContent).toContain('ClassificationGood')
    expect(cells()).toEqual(['24', '29', '33', '38'])
    expect(host.textContent).toContain('CSEP')
  })

  it('without the sex it says why, and the whole table is still there', () => {
    show({ wells: { cm: 30, zero: 26 } }, { profile: {} })
    expect(host.textContent).toContain('Not classified: the sex is missing')
    expect(host.querySelectorAll('tbody tr')).toHaveLength(10)
  })
})

describe('the fixed tests', () => {
  it('an analysis without a result is marked, and what is out of range says the range', () => {
    show()
    type(host.querySelector('textarea[aria-label="Vertical jump: analysis"]'), 'better')
    expect(marked(field('Vertical jump'))).toBe(true)
    expect(saidOf(field('Vertical jump'))).toBe('Fill in the result or clear the analysis.')
    type(field('Vertical jump'), '151')
    expect(saidOf(field('Vertical jump'))).toBe('Between 0 and 150 cm. Not saved.')
    type(field('Vertical jump'), '45.125')
    expect(marked(field('Vertical jump'))).toBe(false)
    expect(sent()).toEqual({ vjump: { cm: 45.125, note: 'better' } })
    type(field('Vertical jump'), '')
    type(host.querySelector('textarea[aria-label="Vertical jump: analysis"]'), '')
    expect(host.querySelector('[aria-invalid="true"]')).toBeNull()
    expect(sent()).toEqual({})
  })

  it('push-ups say whether the knees were down', () => {
    show()
    type(field('Push-ups'), '20')
    act(() => host.querySelector('[role="switch"]').click())
    expect(sent()).toEqual({ pushups: { reps: 20, knees: true } })
  })

  it('the instructions hold no field, and the texts stop at the limit', () => {
    show({ oneRm: [{ exId: barbell.id, name: 'x' }], custom: [{ name: '', unit: '' }] })
    expect(host.querySelectorAll('details').length).toBeGreaterThanOrEqual(6)
    expect(host.querySelector('details :is(input, textarea, button)')).toBeNull()
    for (const el of host.querySelectorAll('textarea')) expect(el.maxLength).toBe(300)
    expect([field('Name').maxLength, field('Unit').maxLength]).toEqual([60, 12])
  })
})

describe('1RM', () => {
  const row = { exId: barbell.id, name: barbell.n }
  it('shows the estimate, its formula and the loads', () => {
    show({ oneRm: [row] })
    expect(marked(field('Load'))).toBe(true)
    expect(marked(field('Reps'))).toBe(true)
    expect(host.textContent).toContain('Fill in or remove this row.')
    type(field('Load'), '100')
    type(field('Reps'), '10')
    expect(host.textContent).not.toContain('Fill in or remove this row.')
    expect(host.textContent).toContain('Estimated 1RM (Epley)133.3 kg')
    expect(host.textContent).toContain('50%:\u00a066.65\u00a0kg')
    expect(host.textContent).toContain('90%:\u00a0119.97\u00a0kg')
    expect(now.oneRm[0]).toMatchObject({ kg: 100, reps: 10, formula: 'epley', est: 133.3 })
    type(field('Reps'), '1')
    expect(host.textContent).toContain('Estimated 1RM (Epley)100 kg')
    type(field('Reps'), '20')
    expect(host.textContent).not.toContain('Estimated 1RM')
    expect(now.oneRm[0]).not.toHaveProperty('est')
    expect(sent().oneRm).toEqual([{ ...row, kg: 100, reps: 20 }])
  })

  it('an estimate already kept only changes with the load or the repetitions', () => {
    const kept = { ...row, kg: 100, reps: 10, formula: 'weighted', est: 131 }
    show({ oneRm: [kept] })
    expect(host.textContent).toContain('Estimated 1RM (Blend of all)131 kg')
    type(field('Load'), '100.')
    type(host.querySelector(`textarea[aria-label="${exerciseNameText(barbell)}: analysis"]`), 'good')
    expect(now.oneRm[0]).toEqual({ ...kept, note: 'good' })
    type(field('Load'), '101')
    expect(now.oneRm[0].formula).toBe('epley')
  })

  it('reads pounds and says a range that converts back inside it', () => {
    show({ oneRm: [row] }, { unit: 'lb' })
    type(field('Reps'), '1')
    type(field('Load'), '1.1')
    expect(saidOf(field('Load'))).toBe('Between 1.11 and 2,204.62 lb. Not saved.')
    type(field('Load'), '220.46')
    expect(now.oneRm[0].kg).toBeCloseTo(100, 2)
    expect(host.textContent).toContain('220.46 lb')
  })

  it('the picker closes on a tap, adds a dumbbell as one and never twice', () => {
    show()
    openPicker()
    pick(bell)
    expect(useUI.getState().sheets).toEqual([])
    expect(now.oneRm).toEqual([{ exId: bell.id, name: exerciseNameText(bell), bell: true }])
    expect(field('Load of one dumbbell or kettlebell')).toBeTruthy()
    openPicker()
    pick(bell)
    expect(now.oneRm).toHaveLength(1)
    expect(toast).toHaveBeenCalledWith(`“${exerciseNameText(bell)}” is already in this assessment.`)
    openPicker()
    pick(barbell)
    expect(now.oneRm[1]).not.toHaveProperty('bell')
    press('Remove')
    expect(now.oneRm.map(r => r.exId)).toEqual([bell.id])
  })

  it('a pick keeps what changed under the picker, and does nothing once the section is gone', () => {
    show()
    openPicker()
    act(() => setTests({ situps: { reps: 30 } }))
    pick(barbell)
    expect(now).toMatchObject({ situps: { reps: 30 }, oneRm: [{ exId: barbell.id }] })
    openPicker()
    act(() => root.render(null))
    const before = now
    pick(bell)
    expect(now).toBe(before)
  })

  it('an own exercise just made that has no load is refused, and said', () => {
    show()
    openPicker()
    act(() => sheetHost.querySelector('.ex-new').click())
    const form = useUI.getState().sheets.at(-1)
    act(() => sheetRoot.render(form.render(() => useUI.getState().closeSheet(form.id))))
    type(sheetHost.querySelector('input'), 'Zorblax hold')
    press('back', sheetHost); press('body weight', sheetHost); press('Create exercise', sheetHost)
    expect(toast).toHaveBeenLastCalledWith('A 1RM needs an exercise with a load to lift.')
    expect(now.oneRm ?? []).toEqual([])
  })

  it('offers no cardio, hold or assisted exercise, in the list and by muscle', () => {
    show()
    openPicker()
    const out = [EXDB.find(isCardio), EXDB.find(isHold), EXDB.find(isAssisted)]
    const names = () => rowsOf().map(r => r.querySelector('.tt').textContent.toLowerCase())
    const check = () => {
      for (const ex of out) { search(ex.n); expect(names(), ex.n).not.toContain(exerciseNameText(ex).toLowerCase()) }
      search(barbell.n)
      expect(names()).toContain(exerciseNameText(barbell).toLowerCase())
    }
    check()
    search('')
    press('By muscle', sheetHost)
    check()
  })

  it('stops at ten', () => {
    show({ oneRm: EXDB.filter(oneRmEligible).slice(0, 10).map(e => ({ exId: e.id, name: e.n, kg: 10, reps: 1 })) })
    expect(button('Add exercise')).toBeUndefined()
  })
})

describe('own tests', () => {
  it('a suggestion goes once added, is marked until filled in, and Remove takes it out', () => {
    show({}, { suggestions: [{ name: 'Plank', unit: 's' }, { name: 'Balance', unit: '' }] })
    expect(button('Plank (s)').getAttribute('aria-label')).toBe('Add “Plank (s)”')
    press('Plank (s)')
    expect(button('Plank (s)')).toBeUndefined()
    expect(button('Balance')).toBeTruthy()
    expect(marked(field('Value'))).toBe(true)
    expect(saidOf(field('Value'))).toBe('Fill in or remove this row.')
    press('Remove')
    expect(host.querySelector('[aria-invalid="true"]')).toBeNull()
    expect(button('Plank (s)')).toBeTruthy()
  })

  it('a name of 60 letters with no space may break, on its button and in the message', () => {
    const name = 'x'.repeat(60)
    show({}, { suggestions: [{ name, unit: '' }] })
    expect(button(name).style.overflowWrap).toBe('anywhere')
    show({}, {})
    act(() => setTests({ custom: [{ name, unit: '', value: 1 }, { name, unit: '', value: 2 }] }))
    expect(host.querySelector('[role="alert"]').style.overflowWrap).toBe('anywhere')
  })

  it('takes a negative value', () => {
    show()
    press('Add test')
    type(field('Name'), 'Temperature')
    type(field('Unit'), 'C')
    type(field('Value'), '-12,5')
    expect(now.custom).toEqual([{ name: 'Temperature', unit: 'C', value: -12.5 }])
    expect(field('Value').value).toBe('-12.5')
    type(field('Value'), '-100001')
    expect(saidOf(field('Value'))).toBe('Between -100,000 and 100,000 C. Not saved.')
  })

  it('the same name and unit twice is marked on the name', () => {
    show({ custom: [{ name: 'Plank', unit: 's', value: 1 }, { name: 'Plank', unit: 's', value: 2 }] })
    const again = host.querySelector('[aria-invalid="true"]')
    expect(again.value).toBe('Plank')
    expect(saidOf(again)).toBe('“Plank” is already in this assessment.')
  })
})
