// @vitest-environment happy-dom
// The "Assessments" card of a student's page and the answers it opens. The page around it: StudentPages.test.jsx.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StudentForms from './StudentForms.jsx'
import { formAnswersSheet } from '../../components/FormAnswers.jsx'
import { setNav } from '../../lib/nav.js'
import { dateOf } from '../../components/VersionsSheet.jsx'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const api = vi.hoisted(() => ({ listStudentForms: vi.fn(), askForm: vi.fn(), getStudentForm: vi.fn(), cancelForm: vi.fn(), listFormModels: vi.fn() }))
vi.mock('../../lib/forms-api.js', async load => ({ ...(await load()), ...api }))
const physical = vi.hoisted(() => ({ listStudentAssessments: vi.fn() }))
vi.mock('../../lib/assessments-api.js', async load => ({ ...(await load()), ...physical }))

const T = Date.UTC(2026, 9, 5, 12)
const DAY = 864e5
const bia = { id: 'b', name: 'Bia', status: 'active' }
const rec = (id, over) => ({ id, name: 'Form ' + id, status: 'pending', askedAt: T, sentAt: null, withdrawnAt: null, ...over })
const sentForm = { form: { ...rec('s', { status: 'sent', sentAt: T + DAY }), questions: [
  { id: 'q1', type: 'text', label: 'Anything else?' }, { id: 'q2', type: 'number', label: 'Days a week' },
  { id: 'q3', type: 'yesno', label: 'Do you smoke?' }, { id: 'constructor', type: 'text', label: 'Odd id' },
], answers: { q2: 0, q3: { yes: false } } } }
const refused = (status, code) => Object.assign(new Error('refused'), { status, data: { code, error: 'raw server text' } })

let host, root, go
function Sheets() {
  const sheets = useUI(s => s.sheets)
  go = useNavigate()
  return sheets.map(s => <div key={s.id} data-sheet="">{s.render(() => useUI.getState().closeSheet(s.id))}</div>)
}
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const mount = async (student = bia) => {
  await act(async () => root.render(<MemoryRouter initialEntries={['/students/b']}><StudentForms student={student} /><Sheets /></MemoryRouter>))
  await settle()
}
const button = (name, el = host) => [...el.querySelectorAll('button, [role="button"]')].find(b => b.textContent.trim() === name)
const press = async (name, el) => { await act(async () => button(name, el).click()); await settle() }
const rows = () => [...host.querySelectorAll('li')]
const sheet = () => [...host.querySelectorAll('[data-sheet]')].at(-1)
const tapRow = async i => { await act(async () => rows()[i].querySelector('[role="button"]').click()); await settle() }

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset()
  api.listStudentForms.mockResolvedValue([])
  physical.listStudentAssessments.mockReset().mockResolvedValue({ shared: true, assessments: [] })
  api.listFormModels.mockResolvedValue([{ id: 'm1', name: 'Anamnesis', updated: T, questions: 3 }])
  api.askForm.mockResolvedValue({ form: rec('n') })
  api.cancelForm.mockResolvedValue({ ok: true })
  api.getStudentForm.mockResolvedValue(sentForm)
  useUI.setState({ sheets: [], toastMsg: '' })
  useStore.setState({ user: { id: 't1' } })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useUI.setState({ sheets: [] }); useStore.setState({ user: null }); setNav(() => {}) })

describe('the Assessments card', () => {
  it('keeps the physical assessments mounted while the questionnaires are tried again', async () => {
    api.listStudentForms.mockRejectedValueOnce(new Error('offline'))
    await mount()
    expect(host.textContent).toContain('Could not load')
    await press('Try again')
    expect(button('Send questionnaire')).toBeTruthy()
    expect(physical.listStudentAssessments).toHaveBeenCalledTimes(1)   // each read is audited
  })

  it('lists what was asked, answered and withdrawn; only what is not sent can be cancelled', async () => {
    api.listStudentForms.mockResolvedValue([
      rec('p'), rec('s', { status: 'sent', sentAt: T + DAY }), rec('w', { withdrawnAt: T + 2 * DAY }),
    ])
    await mount()
    expect(api.listStudentForms).toHaveBeenCalledWith('b')
    const [pending, sent, withdrawn] = rows()
    expect(pending.textContent).toContain('Form p')
    expect(pending.textContent).toContain('Asked ' + dateOf(T))
    expect(pending.textContent).not.toContain('withdrew')
    expect(sent.textContent).toContain('Answered ' + dateOf(T + DAY))
    expect(withdrawn.textContent).toContain('Asked ' + dateOf(T))
    expect(withdrawn.textContent).toContain('The student withdrew the answers')
    expect(rows().map(r => !!button('Cancel request', r))).toEqual([true, false, true])
    expect(api.getStudentForm).not.toHaveBeenCalled()   // each read is audited
  })

  it('a student who has not joined has no card, and nothing is asked for', async () => {
    await mount({ ...bia, status: 'invited' })
    expect(host.textContent).toBe('')
    expect(api.listStudentForms).not.toHaveBeenCalled()
    expect(physical.listStudentAssessments).not.toHaveBeenCalled()
  })

  it('says when the list could not be read and tries again', async () => {
    api.listStudentForms.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([rec('p')])
    await mount()
    expect(host.querySelector('[role="alert"]').textContent).toContain('Assessments')
    expect(host.textContent).toContain('Physical assessments')   // they do not depend on the questionnaires
    await press('Try again')
    expect(host.textContent).toContain('Form p')
  })

  it('a double tap on a template asks once, then reads the list again', async () => {
    await mount()
    api.listStudentForms.mockResolvedValue([rec('n')])
    await press('Send questionnaire')
    expect(sheet().textContent).toContain('3 questions')
    const row = sheet().querySelector('li [role="button"]')
    await act(async () => { row.click(); row.click() })
    await settle()
    expect(api.askForm.mock.calls).toEqual([['b', 'm1']])
    expect(sheet()).toBeUndefined()
    expect(host.textContent).toContain('Form n')
  })

  it('sends nothing more while a request is still going up', async () => {
    let done
    api.askForm.mockReturnValue(new Promise(r => { done = r }))
    await mount()
    await press('Send questionnaire')
    await act(async () => sheet().querySelector('li [role="button"]').click())
    await settle()
    await press('Send questionnaire')
    expect(sheet()).toBeUndefined()   // picking another now would be dropped without a word
    expect(button('Send questionnaire').getAttribute('aria-disabled')).toBe('true')
    await act(async () => done({ form: rec('n') }))
    await settle()
    await press('Send questionnaire')
    expect(sheet()).toBeDefined()
  })

  it('says why a request was refused, in the app language, and reads the list again', async () => {
    api.askForm.mockRejectedValue(refused(400, 'too-many-pending'))
    await mount()
    await press('Send questionnaire')
    await act(async () => sheet().querySelector('li [role="button"]').click())
    await settle()
    expect(useUI.getState().toastMsg).toBe('This student already has 5 questionnaires to answer. Cancel one to send another.')
    expect(api.listStudentForms).toHaveBeenCalledTimes(2)
  })

  it('with no templates, says so and leads to them', async () => {
    api.listFormModels.mockResolvedValue([])
    const nav = vi.fn()
    setNav(nav)
    await mount()
    await press('Send questionnaire')
    expect(sheet().textContent).toContain('No questionnaires yet')
    await press('Models', sheet())
    expect(nav).toHaveBeenCalledWith('/models?tab=forms')
    expect(sheet()).toBeUndefined()
  })

  it('cancels after a confirmation', async () => {
    api.listStudentForms.mockResolvedValueOnce([rec('p')])
    await mount()
    await press('Cancel request', rows()[0])
    expect(api.cancelForm).not.toHaveBeenCalled()
    await press('Cancel request', sheet())
    expect(api.cancelForm).toHaveBeenCalledWith('b', 'p')
    expect(rows()).toHaveLength(0)
  })

  it('a cancel that lost to the answers says so and shows them', async () => {
    api.listStudentForms.mockResolvedValueOnce([rec('p')]).mockResolvedValue([rec('p', { status: 'sent', sentAt: T + DAY })])
    api.cancelForm.mockRejectedValue(refused(400, 'already-sent'))
    await mount()
    await press('Cancel request', rows()[0])
    await press('Cancel request', sheet())
    expect(useUI.getState().toastMsg).toBe('The student already sent the answers.')
    expect(rows()[0].textContent).toContain('Answered')
  })
})

describe('a request or a student that is gone', () => {
  it('has words of its own, and the list is read again', async () => {
    api.listStudentForms.mockResolvedValueOnce([rec('p')])
    api.cancelForm.mockRejectedValue(refused(404))
    await mount()
    await press('Cancel request', rows()[0])
    await press('Cancel request', sheet())
    expect(useUI.getState().toastMsg).toBe('This questionnaire is no longer available.')
    expect(api.listStudentForms).toHaveBeenCalledTimes(2)
    expect(rows()).toHaveLength(0)
  })

  it('clears the old rows when the list answers 404 too', async () => {
    api.listStudentForms.mockResolvedValueOnce([rec('p'), rec('s', { status: 'sent', sentAt: T + DAY })]).mockRejectedValue(refused(404))
    api.cancelForm.mockRejectedValue(refused(404))
    await mount()
    await press('Cancel request', rows()[0])
    await press('Cancel request', sheet())
    expect(rows()).toHaveLength(0)
    expect(button('Send questionnaire')).toBeDefined()
  })

  it('keeps the rows when the list only could not be read', async () => {
    api.listStudentForms.mockResolvedValueOnce([rec('p')]).mockRejectedValue(new Error('offline'))
    await mount()
    await press('Cancel request', rows()[0])
    await press('Cancel request', sheet())
    expect(rows()).toHaveLength(1)
  })

  it('names the questionnaire on each cancel button', async () => {
    api.listStudentForms.mockResolvedValue([rec('p'), rec('w')])
    await mount()
    expect(rows().map(r => button('Cancel request', r).getAttribute('aria-label'))).toEqual(['Cancel request: Form p', 'Cancel request: Form w'])
  })
})

describe('the answers', () => {
  beforeEach(() => api.listStudentForms.mockResolvedValue([rec('s', { status: 'sent', sentAt: T + DAY })]))

  it('shows each question with its answer, "–" for one left empty, and keeps nothing', async () => {
    const before = useStore.getState().S
    await mount()
    await tapRow(0)
    expect(api.getStudentForm).toHaveBeenCalledWith('b', 's')
    expect(sheet().textContent).toContain('Bia')
    expect(sheet().textContent).toContain('Form s')
    expect([...sheet().querySelectorAll('dt')].map(e => e.textContent)).toEqual(['Anything else?', 'Days a week', 'Do you smoke?', 'Odd id'])
    expect([...sheet().querySelectorAll('dd')].map(e => e.textContent)).toEqual(['–', '0', 'No', '–'])
    expect(useStore.getState().S).toBe(before)
    expect(JSON.stringify({ ...localStorage })).not.toContain('Days a week')
  })

  it('says when they could not be read and tries again', async () => {
    api.getStudentForm.mockRejectedValueOnce(new Error('offline'))
    await mount()
    await tapRow(0)
    await press('Try again', sheet())
    expect(sheet().textContent).toContain('Days a week')
  })

  it('says when they are no longer there', async () => {
    api.getStudentForm.mockRejectedValue(refused(404))
    await mount()
    await tapRow(0)
    expect(sheet().textContent).toContain('These answers are no longer available.')
    expect(button('Try again', sheet())).toBeUndefined()
  })

  it.each([
    ['another page', () => go('/students/c')],
    ['another user', () => useStore.setState({ user: { id: 't2' } })],
    ['a refused session', () => useStore.setState({ sync: { ...useStore.getState().sync, auth: true } })],
  ])('does not survive %s', async (_, leave) => {
    const sync = useStore.getState().sync
    await act(async () => root.render(<MemoryRouter initialEntries={['/home']}><Sheets /></MemoryRouter>))
    await act(async () => formAnswersSheet('b', 's', 'Bia'))
    await settle()
    expect(sheet().textContent).toContain('Days a week')
    await act(async () => { leave() })
    await settle()
    expect(useUI.getState().sheets).toEqual([])
    useStore.setState({ sync })
  })
})
