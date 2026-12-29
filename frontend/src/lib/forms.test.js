import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as server from '../../../api/forms.js'
import { api } from './api.js'
import { FORM_LIMITS, questionTypes, starterModel, modelError, answersFrom, valuesFrom, missingOf, answerText, formsCsv } from './forms.js'
import * as client from './forms-api.js'
import { _setLangState } from './i18n-core.js'

vi.mock('./api.js', () => ({ api: vi.fn(async () => ({})) }))

const q = (id, type, extra) => ({ id, type, label: id, required: false, ...extra })
const questions = [
  q('t', 'text'), q('y', 'yesno'), q('s', 'single', { options: ['a', 'b'] }),
  q('m', 'multi', { options: ['a', 'b'] }), q('n', 'number'), q('d', 'date')
]
const blank = { t: '', y: { yes: null, detail: '' }, s: '', m: [], n: '', d: '' }

describe('the rules match the API', () => {
  it('has the same limits and question types', () => {
    expect(FORM_LIMITS).toEqual(server.FORM_LIMITS)
    expect(questionTypes().map(x => x.value)).toEqual(server.QUESTION_TYPES)
    expect(questionTypes().every(x => x.label)).toBe(true)
  })

  it('refuses a model for the same reason as the server', () => {
    const one = q('a', 'text'), pick = o => ({ name: 'x', questions: [q('a', 'single', { options: o })] })
    const models = [
      undefined, {}, { name: '  ', questions: [one] }, { name: 'x'.repeat(81), questions: [one] },
      { name: 'x' }, { name: 'x', questions: [] }, { name: 'x', questions: Array.from({ length: 61 }, (_, i) => q('a' + i, 'text')) },
      { name: 'x', questions: [null] }, { name: 'x', questions: [q('a', 'nope')] }, { name: 'x', questions: [q('_a', 'text')] },
      { name: 'x', questions: [one, one] }, { name: 'x', questions: [q('a', 'text', { label: ' ' })] },
      { name: 'x', questions: [q('a', 'text', { label: 'x'.repeat(201) })] },
      pick(undefined), pick(['a']), pick(['a', ' ']), pick(['a', 'a ']), pick(['a', 'x'.repeat(81)]), pick(Array.from({ length: 13 }, (_, i) => 'o' + i)),
      pick(['a', 'b']), { name: ' x ', questions: [one] }
    ]
    for (const m of models) expect(modelError(m), JSON.stringify(m)).toBe(server.modelOf(m).code ?? null)
  })
})

describe('starterModel', () => {
  it('is a valid model of 17 questions', () => {
    const m = starterModel()
    expect(m.name).toBe('Anamnesis')
    expect(server.modelOf(m).code).toBeUndefined()
    expect(modelError(m)).toBeNull()
    expect(m.questions.map(x => x.id)).toEqual(Array.from({ length: 17 }, (_, i) => 'q' + (i + 1)))
    expect(m.questions.filter(x => x.required).map(x => x.id)).toEqual(['q1', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q10'])
    expect(m.questions.map(x => x.type)).toEqual([
      'text', 'text', 'number', 'yesno', 'yesno', 'yesno', 'yesno', 'yesno', 'yesno', 'yesno',
      'single', 'yesno', 'single', 'number', 'single', 'single', 'text'
    ])
    expect(m.questions.filter(x => x.options).map(x => x.options.length)).toEqual([4, 4, 3, 3])
  })
})

describe('field values and answers', () => {
  it('leaves out every blank field', () => {
    expect(answersFrom(questions, blank)).toEqual({ answers: {}, invalid: [] })
    expect(answersFrom(questions, {})).toEqual({ answers: {}, invalid: [] })
    expect(answersFrom(questions, { ...blank, t: '  ', n: ' ', y: { yes: null, detail: 'typed' } })).toEqual({ answers: {}, invalid: [] })
  })

  it('makes what the server accepts, and gives the fields back', () => {
    const values = { t: ' run ', y: { yes: true, detail: 'knee' }, s: 'b', m: ['a', 'b'], n: '7,5', d: '2026-12-28' }
    const { answers, invalid } = answersFrom(questions, values)
    expect(invalid).toEqual([])
    expect(answers).toEqual({ t: ' run ', y: { yes: true, detail: 'knee' }, s: 'b', m: ['a', 'b'], n: 7.5, d: '2026-12-28' })
    expect(server.cleanAnswers(questions, answers)).toEqual({ answers })
    expect(valuesFrom(questions, answers)).toEqual({ ...values, n: '7.5' })
    expect(valuesFrom(questions, {})).toEqual(blank)
  })

  it('sends a detail only with "yes"', () => {
    expect(answersFrom(questions, { y: { yes: false, detail: 'knee' } }).answers).toEqual({ y: { yes: false } })
    expect(answersFrom(questions, { y: { yes: true, detail: '  ' } }).answers).toEqual({ y: { yes: true } })
  })

  it('names what cannot be sent instead of dropping it', () => {
    for (const n of ['abc', '7..5', '1000000001']) expect(answersFrom(questions, { n })).toEqual({ answers: {}, invalid: ['n'] })
    expect(answersFrom(questions, { d: '20000-01-01' })).toEqual({ answers: {}, invalid: ['d'] })
    expect(answersFrom(questions, { d: '2026-02-30' })).toEqual({ answers: {}, invalid: ['d'] })
  })

  // The app language's decimal sign is never a thousands separator.
  describe.each([
    ['pt', ',', [['72,500', 72.5], ['1,125', 1.125], ['0,500', 0.5], ['7,5', 7.5], ['7.5', 7.5], ['1.500', 1500], ['10.000', 10000], ['1.234.567', 1234567], ['0.125', 0.125]],
      ['1.500,250', '1,500.250', '1.234,567', '1.500,25', '1,234,567']],
    ['pt-BR', ',', [['72,500', 72.5], ['1,125', 1.125], ['0,500', 0.5], ['7,5', 7.5], ['7.5', 7.5], ['1.500', 1500], [' 1.500 ', 1500]],
      ['1.500,250', '1,234,567']],
    ['en', '.', [['72.500', 72.5], ['1,500', 1500], [' 1,500 ', 1500], ['10,000', 10000], ['1,234,567', 1234567], ['1.500', 1.5], ['7,5', 7.5], ['0,500', 0.5], ['0.125', 0.125], ['0,125', 0.125]],
      ['1.500,250', '1,500.250', '1.234,567', '1.500,25', '1.234.567']]
  ])('numbers typed in %s', (lang, sign, read, refusedOnes) => {
    beforeEach(() => _setLangState(lang, {}, null, null))
    afterEach(() => _setLangState('en', {}, null, null))

    it('reads them', () => {
      for (const [typed, n] of read) expect(answersFrom(questions, { n: typed }).answers, typed).toEqual({ n })
      for (const typed of refusedOnes) expect(answersFrom(questions, { n: typed }), typed).toEqual({ answers: {}, invalid: ['n'] })
    })

    it('gives a stored number back with its own decimal sign, not grouped or rounded, to be read as the same', () => {
      for (const n of [1.125, 100.125, 1000.125, 0.125, 7.5, 72.5, 1500, 1234567, 1.1234]) {
        const field = valuesFrom(questions, { n }).n
        // Three decimals get a zero, so that they never look like a group of thousands.
        expect(field).toBe(String(n).replace(/\.\d{3}$/, '$&0').replace('.', sign))
        expect(answersFrom(questions, { n: field }).answers).toEqual({ n })
      }
      expect(valuesFrom(questions, { t: '1.125' }).t).toBe('1.125')
    })
  })

  // The language pack can arrive between writing a field and reading it back.
  it.each([['en', 'pt-BR'], ['pt-BR', 'en']])('reads a stored number written in %s after a switch to %s', (from, to) => {
    for (const n of [1.125, 100.125, 72.5, 1500, 1.1234]) {
      _setLangState(from, {}, null, null)
      const field = valuesFrom(questions, { n }).n
      _setLangState(to, {}, null, null)
      expect(answersFrom(questions, { n: field }).answers, field).toEqual({ n })
    }
    _setLangState('en', {}, null, null)
  })

  it('does not take an inherited property for an answer', () => {
    const odd = [q('constructor', 'text', { required: true })]
    expect(answersFrom(odd, {})).toEqual({ answers: {}, invalid: [] })
    expect(valuesFrom(odd, {})).toEqual({ constructor: '' })
    expect(missingOf(odd, {})).toEqual(['constructor'])
  })

  it('counts "no" and 0 as answered', () => {
    const required = questions.map(x => ({ ...x, required: true }))
    const { answers } = answersFrom(required, { ...blank, y: { yes: false, detail: '' }, n: '0' })
    expect(missingOf(required, answers)).toEqual(['t', 's', 'm', 'd'])
    expect(missingOf(required, answers)).toEqual(server.missingRequired(required, answers))
    expect(missingOf(required, { t: ' ', m: [], y: {} })).toEqual(required.map(x => x.id))
    expect(missingOf(questions, {})).toEqual([])
  })
})

describe('answerText', () => {
  const [text, yesno, single, multi, number, date] = questions

  it('writes each type', () => {
    expect(answerText(text, 'run')).toBe('run')
    expect(answerText(yesno, { yes: false })).toBe('No')
    expect(answerText(yesno, { yes: true })).toBe('Yes')
    expect(answerText(yesno, { yes: true, detail: '{0} knee' })).toBe('Yes: {0} knee')
    expect(answerText(single, 'a')).toBe('a')
    expect(answerText(multi, ['a', 'b'])).toBe('a, b')
    expect(answerText(number, 0)).toBe('0')
    expect(answerText(number, 7.25)).toBe('7.25')
    expect(answerText(date, '1998-03-05')).toMatch(/1998/)
  })

  it('is empty without an answer', () => {
    for (const x of questions) expect(answerText(x, undefined)).toBe('')
  })
})

describe('formsCsv', () => {
  const headers = ['questionnaire', 'asked', 'sent', 'question', 'answer']
  const evening = new Date(2026, 11, 28, 23, 30).getTime()

  it('writes one row per question of each record', () => {
    const record = {
      name: 'Intake, full', askedAt: evening, sentAt: null,
      questions: [q('t', 'text', { label: 'Why?' }), q('n', 'number'), q('d', 'date'), q('y', 'yesno')],
      answers: { t: '=1+1', n: 7.5, d: '2026-01-02' }
    }
    const sent = { name: 'B', askedAt: evening, sentAt: evening, questions: [q('t', 'text')], answers: { t: 'a\nb' } }
    expect(formsCsv([record, sent], headers)).toBe([
      'questionnaire,asked,sent,question,answer',
      '"Intake, full",2026-12-28,,Why?,\'=1+1',
      '"Intake, full",2026-12-28,,n,7.5',
      '"Intake, full",2026-12-28,,d,2026-01-02',
      '"Intake, full",2026-12-28,,y,',
      'B,2026-12-28,2026-12-28,t,"a\nb"', ''
    ].join('\r\n'))
  })
})

describe('the api calls', () => {
  beforeEach(() => api.mockReset())
  const last = () => { const [path, opts] = api.mock.calls.at(-1); return [opts?.method || 'GET', path, opts?.body && JSON.parse(opts.body)] }

  it('asks the trainer routes', async () => {
    api.mockResolvedValue({ models: [1], forms: [2], form: 3, ok: true })
    expect(await client.listFormModels()).toEqual([1])
    expect(last()).toEqual(['GET', '/api/trainer/form-models', undefined])
    await client.getFormModel('a/b')
    expect(last()).toEqual(['GET', '/api/trainer/form-models/a%2Fb', undefined])
    await client.createFormModel({ name: 'n', questions: [] })
    expect(last()).toEqual(['POST', '/api/trainer/form-models', { name: 'n', questions: [] }])
    await client.saveFormModel('m', { name: 'n', questions: [], _rev: 2 })
    expect(last()).toEqual(['PUT', '/api/trainer/form-models/m', { name: 'n', questions: [], _rev: 2 }])
    expect(await client.deleteFormModel('m')).toMatchObject({ ok: true })
    expect(last()).toEqual(['DELETE', '/api/trainer/form-models/m', undefined])
    expect(await client.listStudentForms('s 1')).toEqual([2])
    expect(last()).toEqual(['GET', '/api/trainer/students/s%201/forms', undefined])
    expect(await client.askForm('s', 'm')).toMatchObject({ form: 3 })
    expect(last()).toEqual(['POST', '/api/trainer/students/s/forms', { model: 'm' }])
    await client.getStudentForm('s', 'f?')
    expect(last()).toEqual(['GET', '/api/trainer/students/s/forms/f%3F', undefined])
    await client.cancelForm('s', 'f')
    expect(last()).toEqual(['DELETE', '/api/trainer/students/s/forms/f', undefined])
  })

  it('asks the student routes', async () => {
    api.mockResolvedValue({ forms: [1], form: 2, trainerName: 'T' })
    expect(await client.myForms()).toEqual([1])
    expect(last()).toEqual(['GET', '/api/student/forms', undefined])
    expect(await client.myForm('a/b')).toMatchObject({ form: 2, trainerName: 'T' })
    expect(last()).toEqual(['GET', '/api/student/forms/a%2Fb', undefined])
    expect(await client.exportMyForms()).toEqual([1])
    expect(last()).toEqual(['GET', '/api/student/forms/export', undefined])
    await client.saveFormDraft('f', { a: 'x' })
    expect(last()).toEqual(['PUT', '/api/student/forms/f', { answers: { a: 'x' } }])
    await client.sendForm('f', { a: 'x' })
    expect(last()).toEqual(['POST', '/api/student/forms/f/send', { answers: { a: 'x' }, consent: true }])
    await client.withdrawForm('f')
    expect(last()).toEqual(['POST', '/api/student/forms/f/withdraw', undefined])
    await client.deleteForm('f')
    expect(last()).toEqual(['DELETE', '/api/student/forms/f', undefined])
  })
})
