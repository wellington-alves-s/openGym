// Questionnaires on the app side: the rules of api/forms.js, what the fields of a form hold, and the starter
// anamnesis. An answer leaves the device in exactly the shape the server's cleanAnswers takes.
import { dateLocale, t } from './i18n-core.js'
import { parseDecimal } from './foods.js'
import { csvField } from './export-csv.js'
import { fmtDate, fmtPlate, isoOf } from './format.js'

// A copy of the API's; forms.test.js compares them.
export const FORM_LIMITS = { models: 30, questions: 60, name: 80, label: 200, minOptions: 2, maxOptions: 12, option: 80, text: 2000, detail: 500, number: 1e9, pending: 5, records: 50 }

export const questionTypes = () => [
  { value: 'text', label: t('Text') }, { value: 'yesno', label: t('Yes or no') }, { value: 'single', label: t('Single choice') },
  { value: 'multi', label: t('Multiple choice') }, { value: 'number', label: t('Number') }, { value: 'date', label: t('Date') }
]

// Written in the trainer's language when called; from then on it is their own text.
export function starterModel() {
  const questions = [
    ['text', t('What is your main goal with training?'), true],
    ['text', t('What physical activity do you do today, and how often?')],
    ['number', t('How many days a week can you train?')],
    ['yesno', t('Do you have, or have you had, a heart, circulation or blood pressure problem?'), true],
    ['yesno', t('Have you ever felt unwell during effort (chest pain, dizziness, fainting, severe shortness of breath)?'), true],
    ['yesno', t('Do you have diabetes, asthma, a thyroid problem or another health condition?'), true],
    ['yesno', t('Do you take any medicine regularly?'), true],
    ['yesno', t('Have you ever had surgery?'), true],
    ['yesno', t('Do you have an injury or pain in a joint, muscle or your back?'), true],
    ['yesno', t('Is there any exercise or movement you need to avoid?'), true],
    ['single', t('Pregnancy or childbirth in the last 12 months?'), false, [t('No'), t('Pregnant now'), t('Gave birth'), t('Does not apply')]],
    ['yesno', t('Do you smoke?')],
    ['single', t('How often do you drink alcohol?'), false, [t("I don't drink"), t('Now and then'), t('Every week'), t('Almost every day')]],
    ['number', t('How many hours do you sleep a night, on average?')],
    ['single', t('How is your stress level?'), false, [t('Low stress'), t('Medium stress'), t('High stress')]],
    ['single', t('What is your work or study routine like?'), false, [t('Mostly sitting'), t('Standing or walking'), t('Heavy physical effort')]],
    ['text', t('Is there anything else I should know?')]
  ].map(([type, label, required = false, options], i) => ({ id: 'q' + (i + 1), type, label, required, ...(options && { options }) }))
  return { name: t('Anamnesis'), questions }
}

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/
const TYPES = ['text', 'yesno', 'single', 'multi', 'number', 'date']
const fits = (v, max) => { const s = typeof v === 'string' ? v.trim() : ''; return s && s.length <= max ? s : null }

/** Why the server would refuse this model (the codes of its modelOf), or null. */
export function modelError(model) {
  if (!fits(model?.name, FORM_LIMITS.name)) return 'bad-name'
  if (!Array.isArray(model.questions) || !model.questions.length) return 'no-questions'
  if (model.questions.length > FORM_LIMITS.questions) return 'too-many-questions'
  const ids = new Set()
  for (const q of model.questions) {
    if (!fits(q?.label, FORM_LIMITS.label) || typeof q.id !== 'string' || !ID.test(q.id) || ids.has(q.id) || !TYPES.includes(q.type)) return 'bad-question'
    ids.add(q.id)
    if (q.type !== 'single' && q.type !== 'multi') continue
    const options = Array.isArray(q.options) ? q.options.map(o => fits(o, FORM_LIMITS.option)) : []
    if (options.length < FORM_LIMITS.minOptions || options.length > FORM_LIMITS.maxOptions || options.includes(null) || new Set(options).size < options.length) return 'bad-options'
  }
  return null
}

// hasOwn: "constructor" is a valid question id.
const own = (obj, id) => (Object.hasOwn(obj, id) ? obj[id] : undefined)
const isBlank = v => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)
const isDate = s => { if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s }

// A point or comma before groups of three is thousands, unless it is the app language's decimal sign: in Portuguese
// "72,500" is 72.5 and "1.500" is 1500. The first group does not start with 0 and the separator never changes, so
// "0,500" is a half and "1.500,250" is refused.
const GROUPED = /^[1-9]\d{0,2}([.,])\d{3}(\1\d{3})*$/
// A comma, else a point: what parseDecimal reads, whatever else a language may use.
const decimalSign = () => (new Intl.NumberFormat(dateLocale()).formatToParts(1.5).some(p => p.value === ',') ? ',' : '.')
const numberOf = v => {
  const s = String(v).trim(), sep = GROUPED.exec(s)?.[1]
  return sep && sep !== decimalSign() ? Number(s.replaceAll(sep, '')) : parseDecimal(s)
}
// Three decimals get a zero: the language pack may arrive before the field is read, and "1,125" would be thousands.
const numberField = n => String(n).replace(/\.\d{3}$/, '$&0').replace('.', decimalSign())

/** Field values into the answers to send; `invalid` names the questions whose value cannot be sent. */
export function answersFrom(questions, values) {
  const answers = {}, invalid = []
  for (const q of questions) {
    const v = own(values, q.id)
    if (q.type === 'yesno') {
      if (typeof v?.yes === 'boolean') answers[q.id] = v.yes && v.detail?.trim() ? { yes: true, detail: v.detail } : { yes: v.yes }
      continue
    }
    if (isBlank(v)) continue
    if (q.type === 'number') {
      const n = numberOf(v)
      if (n <= FORM_LIMITS.number) answers[q.id] = n   // NaN is not
      else invalid.push(q.id)
    } else if (q.type === 'date' && !isDate(v)) invalid.push(q.id)
    else answers[q.id] = v
  }
  return { answers, invalid }
}

/** Saved answers into the values of the fields, every question with one. */
export function valuesFrom(questions, answers) {
  return Object.fromEntries(questions.map(q => {
    const a = own(answers, q.id)
    if (q.type === 'yesno') return [q.id, { yes: a?.yes ?? null, detail: a?.detail ?? '' }]
    if (q.type === 'multi') return [q.id, a ? [...a] : []]
    return [q.id, a == null ? '' : q.type === 'number' ? numberField(a) : String(a)]
  }))
}

/** Ids of the required questions still without an answer. "No" and 0 are answers. */
export const missingOf = (questions, answers) =>
  questions.filter(q => {
    const a = own(answers, q.id)
    return q.required && (isBlank(a) || (q.type === 'yesno' && typeof a.yes !== 'boolean'))
  }).map(q => q.id)

/** An answer as the screens show it; '' without one. */
export function answerText(question, value) {
  if (value == null) return ''
  switch (question.type) {
    case 'yesno': {
      if (typeof value.yes !== 'boolean') return ''
      // Joined by hand: the student's own text must not go through t()'s placeholders.
      return value.yes ? t('Yes') + (value.detail ? ': ' + value.detail : '') : t('No')
    }
    case 'multi': return value.join(', ')
    case 'number': return fmtPlate(value)   // not fmtNum: it follows the weight decimals and would show 7.25 as 7.3
    case 'date': return fmtDate(value, false, true)
    default: return value
  }
}

/** One row per question of each record. Dates are ISO and numbers use a dot, as in export-csv.js. No BOM. */
export function formsCsv(records, headers) {
  const day = ts => (ts == null ? '' : isoOf(new Date(ts)))
  const rows = [headers]
  for (const r of records) {
    for (const q of r.questions) {
      const a = own(r.answers, q.id)
      const answer = q.type === 'number' || q.type === 'date' ? a : answerText(q, a)
      rows.push([r.name, day(r.askedAt), day(r.sentAt), q.label, answer])
    }
  }
  return rows.map(cells => cells.map(csvField).join(',')).join('\r\n') + '\r\n'
}
