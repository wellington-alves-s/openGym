/* The rules of trainer questionnaires: what a model and an answer may be, and how a request moves. Pure, no I/O. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORM_LIMITS, QUESTION_TYPES, modelOf, cleanAnswers, missingRequired, statusOf, newRequest, saveDraft, sendAnswers,
  withdrawAnswers, cancelRequest, countsOf, summaryOf } from '../forms.js';

// Every record and model goes in frozen: a rule that writes on its argument throws.
const freeze = o => { if (o && typeof o === 'object') Object.values(o).forEach(freeze); return Object.freeze(o); };
const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

const q = (id, type = 'text', over = {}) => ({ id, type, label: 'Label ' + id, required: false, ...over });
const model = (questions = [q('a')], over = {}) => ({ name: 'Intake', questions, ...over });
const code = body => modelOf(freeze(body)).code;

const QUESTIONS = freeze([
  q('t', 'text', { required: true }),
  q('y', 'yesno', { required: true }),
  q('s', 'single', { options: ['Low', 'High'] }),
  q('m', 'multi', { options: ['A', 'B', 'C'] }),
  q('n', 'number', { required: true }),
  q('d', 'date'),
]);
const FULL = freeze({ t: 'Get stronger', y: { yes: true, detail: 'knee' }, s: 'Low', m: ['C', 'A'], n: 0, d: '2026-12-28' });
const expectBad = answers => assert.deepEqual(cleanAnswers(QUESTIONS, freeze(answers)), { code: 'bad-answers' }, JSON.stringify(answers));
const ok = answers => cleanAnswers(QUESTIONS, freeze(answers)).answers;

const request = (over = {}) => freeze({ ...newRequest({ id: 'f1', trainerId: 'tr', name: 'Intake', questions: QUESTIONS }, 100), ...over });
const sent = () => freeze(sendAnswers(request(), FULL, true, 200));
const throwsCode = (fn, c) => assert.throws(fn, e => e.code === c, c);

test('limits and types', () => {
  assert.deepEqual(FORM_LIMITS, { models: 30, questions: 60, name: 80, label: 200, minOptions: 2, maxOptions: 12, option: 80, text: 2000, detail: 500, number: 1e9, pending: 5, records: 50 });
  assert.deepEqual(QUESTION_TYPES, ['text', 'yesno', 'single', 'multi', 'number', 'date']);
});

test('a model is copied with the known keys only and trimmed texts', () => {
  const out = modelOf(freeze({ name: '  Intake ', owner: 'x', questions: [
    { id: 'a', type: 'text', label: ' Goal? ', required: true, options: ['x', 'y'], hint: 'no' },
    { id: 'b', type: 'single', label: 'Pick', options: [' One ', 'Two'], required: 'yes' },
  ] }));
  assert.deepEqual(out, { name: 'Intake', questions: [
    { id: 'a', type: 'text', label: 'Goal?', required: true },
    { id: 'b', type: 'single', label: 'Pick', required: false, options: ['One', 'Two'] },
  ] });
});

test('model name, question count, label: at the edge and past it', () => {
  assert.equal(code(model([q('a')], { name: 'x'.repeat(80) })), undefined);
  for (const name of ['x'.repeat(81), '', '   ', 5, undefined]) assert.equal(code(model([q('a')], { name })), 'bad-name');
  assert.equal(code(model(many(60, i => q('q' + i)))), undefined);
  assert.equal(code(model(many(61, i => q('q' + i)))), 'too-many-questions');
  for (const questions of [[], undefined, null, {}, 'x']) assert.equal(code({ name: 'n', questions }), 'no-questions');
  assert.equal(code(model([q('a', 'text', { label: ' ' + 'x'.repeat(200) + ' ' })])), undefined);
  for (const label of ['x'.repeat(201), ' ', 5, undefined]) assert.equal(code(model([q('a', 'text', { label })])), 'bad-question');
});

test('question ids and types', () => {
  for (const id of ['a', '9', 'constructor', 'a_b-c', 'x'.repeat(40)]) assert.equal(code(model([q(id)])), undefined, id);
  for (const id of ['', '_a', '-a', '__proto__', 'a b', 'a.b', 'x'.repeat(41), 5, undefined]) assert.equal(code(model([q('z', 'text', { id })])), 'bad-question', String(id));
  assert.equal(code(model([q('a'), q('a', 'number')])), 'bad-question');
  for (const type of ['photo', '', undefined]) assert.equal(code(model([q('a', 'text', { type })])), 'bad-question');
  for (const question of [null, 5, 'x', []]) assert.equal(code(model([question])), 'bad-question');
});

test('options: 2 to 12, up to 80 characters, none repeated', () => {
  for (const type of ['single', 'multi']) {
    const of = options => code(model([q('a', type, { options })]));
    assert.equal(of(many(2, String)), undefined);
    assert.equal(of(many(12, String)), undefined);
    assert.equal(of(['x'.repeat(80), 'b']), undefined);
    for (const options of [undefined, 'ab', [], ['a'], many(13, String), ['a', 'a'], ['a', ' a '], ['a', ''], ['a', '  '], ['a', 5], ['x'.repeat(81), 'b']]) {
      assert.equal(of(options), 'bad-options', JSON.stringify(options));
    }
  }
});

test('a hostile model body gets a code, never a throw', () => {
  for (const body of [undefined, null, 5, 'x', [], {}]) assert.equal(modelOf(body).code, 'bad-name');
});

test('each answer type is accepted', () => {
  assert.deepEqual(ok(FULL), FULL);
  assert.notEqual(ok(FULL).m, FULL.m);
  assert.deepEqual(ok({ t: 'x'.repeat(2000), n: -1e9, y: { yes: false } }), { t: 'x'.repeat(2000), n: -1e9, y: { yes: false } });
  assert.deepEqual(ok({ n: 7.5, y: { yes: true, detail: 'x'.repeat(500) } }), { n: 7.5, y: { yes: true, detail: 'x'.repeat(500) } });
  assert.equal(ok({ t: ' kept as typed ' }).t, ' kept as typed ');
});

test('empty values are left out, and detail only goes with yes', () => {
  assert.deepEqual(ok({ t: '', y: {}, s: '', m: [], n: '', d: '' }), {});
  assert.deepEqual(ok({ t: '  \n ', y: { detail: 'alone' } }), {});
  assert.deepEqual(ok({ y: { yes: false, detail: 'dropped' } }), { y: { yes: false } });
  assert.deepEqual(ok({ y: { yes: true, detail: ' ', extra: 1 } }), { y: { yes: true } });
});

test('each answer type is refused', () => {
  for (const t of [5, true, ['a'], {}, 'x'.repeat(2001)]) expectBad({ t });
  for (const y of ['yes', true, [true], { yes: 'no' }, { yes: 1 }, { yes: null }, { yes: true, detail: 5 }, { yes: true, detail: 'x'.repeat(501) }]) expectBad({ y });
  for (const s of ['Middle', 'low', 1, ['Low']]) expectBad({ s });
  for (const m of ['A', ['D'], ['A', 'A'], [1], ['A', null], { 0: 'A' }]) expectBad({ m });
  for (const n of ['7', 'abc', Infinity, -Infinity, NaN, 1e9 + 1, -1e9 - 1, true]) expectBad({ n });
  for (const d of ['2026-02-30', '2026-2-3', '28/12/2026', 20261228, '2026-12-28T00:00:00Z']) expectBad({ d });
  // NaN turns into null in JSON: leaving it out would lose what was typed without a word
  for (const id of ['t', 'y', 's', 'm', 'n', 'd']) expectBad({ [id]: null });
});

test('answers to unknown questions, and answers that are not an object', () => {
  expectBad({ zz: 'x' });
  expectBad({ constructor: 'x' });
  expectBad(JSON.parse('{"__proto__":"x"}'));
  for (const answers of [undefined, null, 5, 'x', []]) assert.deepEqual(cleanAnswers(QUESTIONS, answers), { code: 'bad-answers' });
});

test('missing required: "no" and 0 are answers, inherited names are not', () => {
  assert.deepEqual(missingRequired(QUESTIONS, freeze({})), ['t', 'y', 'n']);
  assert.deepEqual(missingRequired(QUESTIONS, freeze({ t: 'x', y: { yes: false }, n: 0 })), []);
  assert.deepEqual(missingRequired(QUESTIONS, freeze({ t: '  ', y: { detail: 'x' }, n: '' })), ['t', 'y', 'n']);
  const own = freeze([q('constructor', 'text', { required: true }), q('toString', 'multi', { required: true, options: ['a', 'b'] })]);
  assert.deepEqual(missingRequired(own, {}), ['constructor', 'toString']);
  assert.deepEqual(missingRequired(own, { constructor: 'x', toString: [] }), ['toString']);
  assert.deepEqual(cleanAnswers(own, { constructor: 'x' }), { answers: { constructor: 'x' } });
});

test('a new request is pending and keeps its own copy of the questions', () => {
  const source = [q('a', 'single', { options: ['x', 'y'] })];
  const rec = newRequest({ id: 'f1', trainerId: 'tr', name: 'Intake', questions: source }, 100);
  source[0].options.push('z');
  source.push(q('b'));
  assert.deepEqual(rec, { id: 'f1', trainerId: 'tr', name: 'Intake', questions: [q('a', 'single', { options: ['x', 'y'] })],
    askedAt: 100, answers: {}, sentAt: null, consentAt: null, withdrawnAt: null, cancelledAt: null });
  assert.equal(statusOf(rec), 'pending');
});

test('status comes from the dates', () => {
  assert.equal(statusOf(request({ sentAt: 0 })), 'sent');
  assert.equal(statusOf(request({ cancelledAt: 5 })), 'cancelled');
  assert.equal(statusOf(request({ withdrawnAt: 5 })), 'pending');
});

test('a draft is saved clean and only while pending', () => {
  const rec = saveDraft(request({ withdrawnAt: 150 }), freeze({ t: 'half', m: [] }));
  assert.deepEqual(rec.answers, { t: 'half' });
  assert.equal(rec.sentAt, null);
  assert.equal(rec.withdrawnAt, 150);
  throwsCode(() => saveDraft(request(), { n: 'abc' }), 'bad-answers');
  throwsCode(() => saveDraft(sent(), FULL), 'already-sent');
  throwsCode(() => saveDraft(request({ cancelledAt: 5 }), FULL), 'cancelled');
});

test('sending takes consent and every required answer', () => {
  const rec = sendAnswers(request({ withdrawnAt: 150, answers: { t: 'old draft' } }), FULL, true, 200);
  assert.deepEqual(rec.answers, FULL);
  assert.equal(rec.sentAt, 200);
  assert.equal(rec.consentAt, 200);
  assert.equal(rec.withdrawnAt, null);
  assert.equal(statusOf(rec), 'sent');
  for (const consent of [false, undefined, 'true', 1]) throwsCode(() => sendAnswers(request(), FULL, consent, 200), 'consent-required');
  throwsCode(() => sendAnswers(request(), { ...FULL, n: '' }, true, 200), 'required-missing');
  throwsCode(() => sendAnswers(request(), { ...FULL, n: 'abc' }, true, 200), 'bad-answers');
  throwsCode(() => sendAnswers(sent(), FULL, true, 300), 'already-sent');
  throwsCode(() => sendAnswers(request({ cancelledAt: 5 }), FULL, true, 300), 'cancelled');
});

test('withdrawing keeps the answers and can be followed by another send', () => {
  const rec = withdrawAnswers(sent(), 300);
  assert.equal(statusOf(rec), 'pending');
  assert.deepEqual([rec.sentAt, rec.consentAt, rec.withdrawnAt], [null, null, 300]);
  assert.deepEqual(rec.answers, FULL);
  assert.equal(sendAnswers(freeze(rec), FULL, true, 400).sentAt, 400);
  throwsCode(() => withdrawAnswers(request(), 300), 'not-sent');
  throwsCode(() => withdrawAnswers(request({ cancelledAt: 5 }), 300), 'not-sent');
});

test('cancelling drops an untouched request and keeps one with answers', () => {
  assert.equal(cancelRequest(request(), 300), null);
  assert.equal(cancelRequest(freeze(saveDraft(freeze(saveDraft(request(), { t: 'x' })), { t: '' })), 300), null);
  const kept = cancelRequest(freeze(saveDraft(request(), { t: 'x' })), 300);
  assert.equal(kept.cancelledAt, 300);
  assert.deepEqual(kept.answers, { t: 'x' });
  assert.equal(cancelRequest(freeze(withdrawAnswers(sent(), 250)), 300).cancelledAt, 300);
  throwsCode(() => cancelRequest(sent(), 300), 'already-sent');
  throwsCode(() => cancelRequest(freeze(kept), 400), 'cancelled');
});

test('counts leave out cancelled requests and other trainers', () => {
  const records = freeze([
    request(), sent(), freeze(withdrawAnswers(sent(), 300)),
    request({ cancelledAt: 5, answers: { t: 'x' } }), request({ trainerId: 'other' }),
  ]);
  assert.deepEqual(countsOf(records, 'tr'), { pending: 2, total: 3 });
  assert.deepEqual(countsOf(records, 'other'), { pending: 1, total: 1 });
  assert.deepEqual(countsOf([], 'tr'), { pending: 0, total: 0 });
});

test('a summary carries no questions or answers', () => {
  assert.deepEqual(summaryOf(sent()), { id: 'f1', name: 'Intake', status: 'sent', askedAt: 100, sentAt: 200, withdrawnAt: null });
});
