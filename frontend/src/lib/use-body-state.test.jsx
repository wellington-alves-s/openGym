// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEF, useStore } from '../store/useStore.js'
import { writeAssessmentCache } from './assessment-cache.js'
import { studentView } from './student-view.js'
import { useBodyS } from './use-body-state.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const D = '2026-11-01'
const rec = (values, extra) => ({ id: 'a1', date: D, profile: {}, values, note: '', concludedAt: 1, ...extra })
const own = () => useStore.getState().S

let root, seen
function Probe({ view }) { seen.push(useBodyS(view)); return null }
const draw = view => act(() => root.render(<Probe view={view} />))
const last = () => seen.at(-1)

beforeEach(() => {
  localStorage.clear()
  seen = []
  root = createRoot(document.createElement('div'))
  useStore.setState({ S: { ...structuredClone(DEF), unit: 'kg', bodyweight: [{ d: D, w: 80, t: 1 }] }, user: { id: 'u1', role: 'student' } })
})
afterEach(() => act(() => root.unmount()))

describe('useBodyS', () => {
  it('joins the copy of a student, follows it, and keeps one object between renders', () => {
    draw()
    expect(last()).toBe(own())
    act(() => writeAssessmentCache('u1', [rec({ weightKg: 78 })]))
    expect(last().bodyweight).toMatchObject([{ d: D, w: 78 }])
    expect(own().bodyweight).toEqual([{ d: D, w: 80, t: 1 }])
    const joined = last()
    draw()
    expect(last()).toBe(joined)
  })

  it('is the own data for an account that is not a student', () => {
    writeAssessmentCache('u1', [rec({ weightKg: 78 })])
    useStore.setState({ user: { id: 'u1', role: 'trainer' } })
    draw()
    expect(last()).toBe(own())
  })

  it('joins the list of a view only with measurements shared, never the signed-in copy, and leaves view.S alone', () => {
    writeAssessmentCache('u1', [rec({ weightKg: 60 })])
    const view = shares => ({ ...studentView('s1', { data: { unit: 'kg', bodyweight: [{ d: D, w: 90, t: 1 }] }, shares }), assessments: [rec({ weightKg: 88 }), rec({ weightKg: 1 }, { id: 'draft', date: '2026-11-02', concludedAt: null })] })
    const shared = view({ measures: true })
    const before = structuredClone(shared.S)
    draw(shared)
    expect(last().bodyweight.map(b => b.w)).toEqual([88])
    expect(shared.S).toEqual(before)
    draw(view({ measures: false }))
    expect(last().bodyweight.map(b => b.w)).toEqual([90])
    expect(last().sheets).toBeUndefined()
  })
})
