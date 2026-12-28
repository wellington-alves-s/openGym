/* The rules of trainer questionnaires: a model the trainer builds, and a request a student answers.
 *
 *   model   { name, questions: [ { id, type, label, required, options? } ] }
 *   record  { id, trainerId, name, questions, askedAt, answers, sentAt, consentAt, withdrawnAt, cancelledAt }
 *
 * The status is read from the dates, never stored. Every function returns a new value and never mutates its
 * argument. Errors carry a `.code`. No I/O here, and no imports: the app's tests load this file too. */

export const FORM_LIMITS = { models: 30, questions: 60, name: 80, label: 200, minOptions: 2, maxOptions: 12, option: 80, text: 2000, detail: 500, number: 1e9, pending: 5, records: 50 };
export const QUESTION_TYPES = ['text', 'yesno', 'single', 'multi', 'number', 'date'];

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const fail = c => Object.assign(new Error(c), { code: c });
const trimmed = (v, max) => { const s = typeof v === 'string' ? v.trim() : ''; return s && s.length <= max ? s : null; };
const isDate = s => { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };   // as in rx.js

export function modelOf(body) {
  const name = trimmed(body?.name, FORM_LIMITS.name);
  if (!name) return { code: 'bad-name' };
  if (!Array.isArray(body.questions) || !body.questions.length) return { code: 'no-questions' };
  if (body.questions.length > FORM_LIMITS.questions) return { code: 'too-many-questions' };
  const ids = new Set(), questions = [];
  for (const q of body.questions) {
    const label = trimmed(q?.label, FORM_LIMITS.label);
    if (!label || typeof q.id !== 'string' || !ID.test(q.id) || ids.has(q.id) || !QUESTION_TYPES.includes(q.type)) return { code: 'bad-question' };
    ids.add(q.id);
    const out = { id: q.id, type: q.type, label, required: q.required === true };
    if (q.type === 'single' || q.type === 'multi') {
      const options = Array.isArray(q.options) ? q.options.map(o => trimmed(o, FORM_LIMITS.option)) : [];
      if (options.length < FORM_LIMITS.minOptions || options.length > FORM_LIMITS.maxOptions || options.includes(null) || new Set(options).size < options.length) return { code: 'bad-options' };
      out.options = options;
    }
    questions.push(out);
  }
  return { name, questions };
}

// Nothing typed or picked. null is not blank: it is what NaN becomes in JSON, and must be refused, not dropped.
const isBlank = (q, v) => (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length) || (q.type === 'yesno' && isObj(v) && v.yes === undefined);

// The answer as it is kept, or undefined when the value does not answer the question.
function answerOf(q, v) {
  switch (q.type) {
    case 'text': return typeof v === 'string' && v.length <= FORM_LIMITS.text ? v : undefined;
    case 'single': return q.options.includes(v) ? v : undefined;
    case 'multi': return Array.isArray(v) && v.every(o => q.options.includes(o)) && new Set(v).size === v.length ? [...v] : undefined;
    case 'number': return Number.isFinite(v) && Math.abs(v) <= FORM_LIMITS.number ? v : undefined;
    case 'date': return isDate(v) ? v : undefined;
    case 'yesno': {
      if (!isObj(v) || typeof v.yes !== 'boolean') return undefined;
      const { yes, detail } = v;
      if (!yes || detail === undefined) return { yes };
      if (typeof detail !== 'string' || detail.length > FORM_LIMITS.detail) return undefined;
      return detail.trim() ? { yes, detail } : { yes };
    }
  }
}

export function cleanAnswers(questions, answers) {
  const bad = { code: 'bad-answers' };
  if (!isObj(answers)) return bad;
  const byId = new Map(questions.map(q => [q.id, q]));
  const out = {};
  for (const [id, value] of Object.entries(answers)) {
    const q = byId.get(id);
    if (!q) return bad;
    if (isBlank(q, value)) continue;
    const kept = answerOf(q, value);
    if (kept === undefined) return bad;
    out[id] = kept;
  }
  return { answers: out };
}

// hasOwn: "constructor" is a valid id, and every object inherits one.
export const missingRequired = (questions, answers) =>
  questions.filter(q => q.required && (!Object.hasOwn(answers, q.id) || answers[q.id] == null || isBlank(q, answers[q.id]))).map(q => q.id);

export const statusOf = rec => (rec.cancelledAt != null ? 'cancelled' : rec.sentAt != null ? 'sent' : 'pending');

export const newRequest = ({ id, trainerId, name, questions }, now) =>
  ({ id, trainerId, name, questions: structuredClone(questions), askedAt: now, answers: {}, sentAt: null, consentAt: null, withdrawnAt: null, cancelledAt: null });

function mustBePending(rec) {
  const status = statusOf(rec);
  if (status !== 'pending') throw fail(status === 'sent' ? 'already-sent' : 'cancelled');
}

function mustClean(questions, answers) {
  const res = cleanAnswers(questions, answers);
  if (res.code) throw fail(res.code);
  return res.answers;
}

export function saveDraft(rec, answers) {
  mustBePending(rec);
  return { ...rec, answers: mustClean(rec.questions, answers) };
}

export function sendAnswers(rec, answers, consent, now) {
  mustBePending(rec);
  if (consent !== true) throw fail('consent-required');
  const clean = mustClean(rec.questions, answers);
  if (missingRequired(rec.questions, clean).length) throw fail('required-missing');
  return { ...rec, answers: clean, sentAt: now, consentAt: now, withdrawnAt: null };
}

export function withdrawAnswers(rec, now) {
  if (statusOf(rec) !== 'sent') throw fail('not-sent');
  return { ...rec, sentAt: null, consentAt: null, withdrawnAt: now };
}

// null: nothing was written, so the record is to be deleted.
export function cancelRequest(rec, now) {
  mustBePending(rec);
  return Object.keys(rec.answers).length ? { ...rec, cancelledAt: now } : null;
}

// Cancelled ones are in neither count: a limit must not tell the trainer the student had written something.
export function countsOf(records, trainerId) {
  const live = records.filter(r => r.trainerId === trainerId && statusOf(r) !== 'cancelled');
  return { pending: live.filter(r => statusOf(r) === 'pending').length, total: live.length };
}

export const summaryOf = rec =>
  ({ id: rec.id, name: rec.name, status: statusOf(rec), askedAt: rec.askedAt, sentAt: rec.sentAt, withdrawnAt: rec.withdrawnAt });
