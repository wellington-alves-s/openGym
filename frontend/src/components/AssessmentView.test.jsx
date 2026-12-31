// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AssessmentView from './AssessmentView.jsx'
import { dateOf } from './VersionsSheet.jsx'
import { fmtDate } from '../lib/format.js'
import { WELLS_SOURCE } from '../lib/assessment-tests.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const AT = Date.UTC(2026, 11, 20, 12)
const record = {
  id: 'a1', date: '2026-12-20', concludedAt: AT, updatedAt: AT, note: 'Slept badly.\nSore.',
  profile: { sex: 'f', birthDate: '1990-05-03', heightCm: 165 }, values: { weightKg: 70, waist: 80 },
}

let host, root
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove() })
const show = (rec, unit = 'kg') => act(() => root.render(<AssessmentView record={rec} unit={unit} />))
const titles = () => [...host.querySelectorAll('h2')].map(h => h.textContent)

describe('a physical assessment as read', () => {
  it('shows the date, the account data, the groups filled in, the results and the note', () => {
    show(record)
    expect(host.textContent).toContain('Assessed on ' + fmtDate('2026-12-20', true, true))
    expect(host.textContent).toContain('SexFemale')
    expect(host.textContent).toContain('Birth date' + fmtDate('1990-05-03', true, true))
    expect(host.textContent).toContain('Height165 cm')
    expect(host.textContent).toContain('Weight70 kg')
    expect(host.textContent).toContain('Waist80 cm')
    expect(titles()).toEqual(['Data', 'Circumferences', 'Results', 'Note'])
    expect(host.textContent).toContain('Slept badly.')
    expect(host.querySelector('input, textarea, button')).toBeNull()
    expect(host.textContent).not.toContain('Last changed')
  })

  it('names the two calculated compositions, apart from the bioimpedance', () => {
    show({ ...record, note: '', profile: { sex: 'm', birthDate: '1990-01-01', heightCm: 175 },
      values: { weightKg: 80, skChest: 20, skAbdominal: 20, skThigh: 10, bnWrist: 5.6, bnFemur: 9.5, bioMuscle: 36.5 } })
    const cards = Object.fromEntries([...host.querySelectorAll('.card')].filter(c => c.querySelector('h2')).map(c => [c.querySelector('h2').textContent, c.textContent]))
    expect(cards['Simple composition, calculated from skinfolds']).toMatch(/Fat mass.*Lean mass/)
    expect(cards['Advanced composition, calculated from skinfolds and bones']).toMatch(/Fat mass.*Bone mass.*Residual mass.*Muscle mass/)
    expect(cards.Bioimpedance).toContain('Muscle mass36.5 kg')
    expect(titles()).not.toContain('Body composition')
  })

  it('is in the reader\'s unit', () => {
    show(record, 'lb')
    expect(host.textContent).toContain('Weight154.32 lb')
    expect(host.textContent).toContain('Waist31.5 in')
  })

  it('says when it was last changed, if after it was concluded', () => {
    show({ ...record, updatedAt: AT + 3 * 864e5 })
    expect(host.textContent).toContain('Last changed ' + dateOf(AT + 3 * 864e5))
  })

  it('leaves out what is not there', () => {
    show({ ...record, note: '', profile: {}, values: { waist: 80 } })
    expect(titles()).toEqual(['Circumferences'])
  })
})

const full = {
  ...record, note: 'General.',
  tests: {
    wells: { cm: 10, zero: 26, note: 'Tight\nhamstrings' },
    pushups: { reps: 12, knees: true },
    oneRm: [{ exId: 'trainer-only', name: 'Sled thing', kg: 100, reps: 5, formula: 'epley', est: 116.667 },
      { exId: 'trainer-other', name: 'Other thing', kg: 40, reps: 5, formula: 'epley', est: 46.667 }],
    custom: [{ name: 'Plank', unit: 's', value: 60, note: '<script>x()</script>' }],
  },
  posture: { knees: { devs: { valgus: 'l' }, note: 'watch' }, head: { devs: {} } },
  nextDate: '2027-03-01', fatGoal: 18,
}
const cardOf = title => [...host.querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent === title)
const SOURCE = 'Source: ' + WELLS_SOURCE

describe('the tests, the posture and what comes next as read', () => {
  it('come after what was there, each with its analysis, the source under a classified reach', () => {
    const errors = vi.spyOn(console, 'error')
    show(full)
    expect(titles()).toEqual(['Data', 'Circumferences', 'Results', 'Note', 'Tests', 'Posture', 'Follow-up'])
    for (const x of ['Sit and reach10 cm, zero at 26 cm', 'Tight\nhamstrings', 'ClassificationNeeds improvement' + SOURCE, 'Push-ups on the knees12 reps',
      '1RM: Sled thing100 kg × 5 reps', 'Estimated 1RM (Epley)116.667 kg', '1RM: Other thing', 'Plank60 s', '<script>x()</script>']) {
      expect(cardOf('Tests').textContent, x).toContain(x)
    }
    expect(cardOf('Posture').textContent).toContain('KneesValgus: Leftwatch')
    expect(cardOf('Posture').textContent).toContain('Head and neckNo deviation')
    expect(cardOf('Follow-up').textContent).toContain('Next assessment' + fmtDate('2027-03-01', true, true) + 'Body fat goal18%')
    expect(host.querySelector('script')).toBeNull()
    expect(errors).not.toHaveBeenCalled()   // two 1RMs repeat labels: no duplicate React key
    errors.mockRestore()
  })

  it('shows the kept name of an exercise the reader does not have, with the load in lb', () => {
    show(full, 'lb')
    expect(cardOf('Tests').textContent).toContain('1RM: Sled thing220.46 lb × 5 reps')
  })

  it('writes the analysis and the posture note in the readable grey, not the faint one', () => {
    show(full)
    for (const text of ['Tight\nhamstrings', 'watch']) {
      const note = [...host.querySelectorAll('.small')].find(e => e.textContent === text)
      expect(note.classList.contains('muted'), text).toBe(true)
    }
  })

  it('cites no source for a reach left unclassified', () => {
    show({ ...full, profile: {} })
    expect(cardOf('Tests').textContent).toContain('Not classified: the sex is missing')
    expect(host.textContent).not.toContain(WELLS_SOURCE)
  })
})

const only = part => ({ ...record, note: '', profile: {}, values: {}, ...part })

describe('a record with only tests or only posture, as read', () => {
  it('shows the tests alone, without the posture caveat', () => {
    show(only({ tests: { situps: { reps: 30 } } }))
    expect(titles()).toEqual(['Tests'])
    expect(host.textContent).toContain('Sit-ups in 1 minute30 reps')
    expect(host.textContent).not.toContain('diagnosis')
  })

  it('shows the posture alone, saying it is not a diagnosis', () => {
    show(only({ posture: { knees: { devs: { valgus: 'l' } } } }))
    expect(titles()).toEqual(['Posture'])
    expect(cardOf('Posture').textContent).toBe('PostureObservation, not a diagnosis.KneesValgus: Left')
  })
})
