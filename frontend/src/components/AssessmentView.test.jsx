// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import AssessmentView from './AssessmentView.jsx'
import { dateOf } from './VersionsSheet.jsx'
import { fmtDate } from '../lib/format.js'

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
