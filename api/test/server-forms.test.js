/* The trainer's side of questionnaires: templates, asking a student, reading what was sent, cancelling, who may
   touch any of it, and that nothing written reaches a log or a notification. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './trainer-harness.mjs';
import { formPush } from '../push-messages.js';

const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
const coach = (id, status = 'approved') => user(id, 'Coach ' + id, { role: 'trainer', trainerStatus: status });
const student = (id, name) => user(id, name, { role: 'student', trainerId: 'trainer01' });
const USERS = [
  user('owner001', 'Owner', { admin: true, owner: true }),
  coach('trainer01'), coach('trainer02'), coach('trainer03', 'pending'),
  student('student01', 'Student'), student('student02', 'Waiting'), student('student03', 'Gone')
];
const rec = (t, id, status) => ({ [`trainers/${t}/students/${id}.json`]: JSON.stringify({ id, name: id, status, created: 1, linkedAt: status === 'invited' ? undefined : 2, _rev: 1 }) });
const files = {
  ...rec('trainer01', 'student01', 'active'),
  ...rec('trainer01', 'student02', 'invited'),
  ...rec('trainer01', 'student03', 'unlinked')
};
const ON = { env: { TRAINER_MODE: '1' }, users: USERS, files };
const NOT_FOUND = { error: 'not found' };
const MODELS = '/api/trainer/form-models';
const FORMS = '/api/trainer/students/student01/forms';

const questions = (label = 'Goal?') => [
  { id: 'q1', type: 'text', label, required: true },
  { id: 'q2', type: 'single', label: 'Stress', required: false, options: ['Low', 'High'] }
];
const modelDoc = (id = 'model0000001', extra = {}) => ({ id, name: 'Base', updated: 1, _rev: 1, questions: questions(), ...extra });
const modelsDoc = (...models) => JSON.stringify({ models });
const MODEL_FILE = 'trainers/trainer01/form-models.json';
const record = (id, extra = {}) => ({
  id, trainerId: 'trainer01', name: 'Base', questions: questions(), askedAt: 10, answers: {},
  sentAt: null, consentAt: null, withdrawnAt: null, cancelledAt: null, ...extra
});
const sent = (id, extra = {}) => record(id, { answers: { q1: 'run' }, sentAt: 20, consentAt: 20, ...extra });
const formFile = id => `forms/student01/${id}.json`;
const seedForms = (...records) => Object.fromEntries(records.map(r => [formFile(r.id), JSON.stringify(r)]));
const seeded = (...records) => ({ ...ON, files: { ...files, [MODEL_FILE]: modelsDoc(modelDoc()), ...seedForms(...records) } });

const at = (s, p) => path.join(s.dir, p);
const onDisk = (s, p) => JSON.parse(fs.readFileSync(at(s, p), 'utf8'));
const call = (s, method, p, body, as = 'trainer01') => s.call(p, { method, body, as });
const ask = (s, model = 'model0000001') => call(s, 'POST', FORMS, { model });
const got = r => [r.status, r.body.code];
const answered = r => [r.status, r.body];
const auditRows = s => fs.readFileSync(at(s, 'audit.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l));

test('templates: create, list, read, change and delete', async t => {
  const s = await startServer(t, ON);
  assert.deepEqual(answered(await call(s, 'GET', MODELS)), [200, { models: [] }]);
  assert.deepEqual(got(await call(s, 'POST', MODELS, { name: ' ', questions: questions() })), [400, 'bad-name']);
  assert.deepEqual(got(await call(s, 'POST', MODELS, { name: 'A', questions: [] })), [400, 'no-questions']);

  const made = await call(s, 'POST', MODELS, { name: ' Intake ', questions: questions() });
  assert.equal(made.status, 200);
  assert.equal(made.headers.get('cache-control'), 'no-store');
  const { id } = made.body.model;
  assert.deepEqual([made.body.model.name, made.body.model._rev, made.body.model.questions.length], ['Intake', 1, 2]);
  const listed = (await call(s, 'GET', MODELS)).body.models;
  assert.deepEqual(listed, [{ id, name: 'Intake', updated: made.body.model.updated, questions: 2 }]);
  assert.deepEqual(answered(await call(s, 'GET', `${MODELS}/${id}`)), [200, made.body]);

  assert.deepEqual(got(await call(s, 'PUT', `${MODELS}/${id}`, { name: 'New' })), [400, 'bad-rev']);
  assert.deepEqual(got(await call(s, 'PUT', `${MODELS}/${id}`, { _rev: 1 })), [400, 'bad-model']);
  assert.deepEqual(got(await call(s, 'PUT', `${MODELS}/${id}`, { name: null, _rev: 1 })), [400, 'bad-name']);
  const changed = await call(s, 'PUT', `${MODELS}/${id}`, { name: 'New', _rev: 1 });
  assert.deepEqual([changed.status, changed.body.model.name, changed.body.model._rev, changed.body.model.questions.length], [200, 'New', 2, 2]);
  const stale = await call(s, 'PUT', `${MODELS}/${id}`, { name: 'Late', _rev: 1 });
  assert.deepEqual([stale.status, stale.body.code, stale.body.model.name], [409, 'conflict', 'New']);

  // Another trainer's, an unknown and a hostile id are one 404.
  for (const [method, body] of [['GET'], ['PUT', { name: 'x', _rev: 2 }], ['DELETE']]) {
    assert.deepEqual(answered(await call(s, method, `${MODELS}/${id}`, body, 'trainer02')), [404, NOT_FOUND]);
    assert.deepEqual(answered(await call(s, method, `${MODELS}/nothing00001`, body)), [404, NOT_FOUND]);
    assert.deepEqual(answered(await call(s, method, `${MODELS}/x`, body)), [404, NOT_FOUND]);
  }
  assert.deepEqual(answered(await call(s, 'DELETE', `${MODELS}/${id}`)), [200, { ok: true }]);
  assert.deepEqual((await call(s, 'GET', MODELS)).body.models, []);
});

test('a trainer keeps 30 templates', async t => {
  const many = Array.from({ length: 30 }, (_, i) => modelDoc('model' + String(i).padStart(7, '0')));
  const s = await startServer(t, { ...ON, files: { ...files, [MODEL_FILE]: modelsDoc(...many) } });
  assert.deepEqual(got(await call(s, 'POST', MODELS, { name: 'One more', questions: questions() })), [400, 'too-many-models']);
  assert.equal(onDisk(s, MODEL_FILE).models.length, 30);
});

test('who may call: pending trainer, another trainer, signed out, mode off', async t => {
  const s = await startServer(t, seeded(sent('form00000001')));
  const paths = [['GET', MODELS], ['POST', MODELS, {}], ['GET', FORMS], ['POST', FORMS, {}], ['GET', FORMS + '/form00000001'], ['DELETE', FORMS + '/form00000001'],
    ['GET', MODELS + '/model0000001'], ['PUT', MODELS + '/model0000001', { name: 'x', _rev: 1 }], ['DELETE', MODELS + '/model0000001']];
  for (const [method, p, body] of paths) {
    assert.deepEqual(got(await call(s, method, p, body, 'trainer03')), [403, 'trainer-pending'], method + p);
    assert.equal((await s.call(p, { method, body })).status, 401, method + p);
    assert.equal((await call(s, method, p, body, 'student01')).status, 404, method + p);
  }
  for (const [method, p, body] of paths.slice(2)) assert.deepEqual(answered(await call(s, method, p, body, 'trainer02')), [404, NOT_FOUND], method + p);

  const off = await startServer(t, { ...seeded(sent('form00000001')), env: {} });
  for (const [method, p, body] of paths) assert.deepEqual(answered(await call(off, method, p, body)), [404, NOT_FOUND], method + p);
});

test('asking copies the template; only a joined student can be asked', async t => {
  const s = await startServer(t, seeded());
  const asked = await ask(s);
  assert.equal(asked.status, 200);
  const { form } = asked.body;
  assert.deepEqual(Object.keys(form).sort(), ['askedAt', 'id', 'name', 'sentAt', 'status', 'withdrawnAt']);
  assert.deepEqual([form.name, form.status], ['Base', 'pending']);
  const stored = onDisk(s, formFile(form.id));
  assert.deepEqual([stored.trainerId, stored.name, stored.questions, stored.answers], ['trainer01', 'Base', questions(), {}]);
  assert.deepEqual((await call(s, 'GET', FORMS)).body, { forms: [form] });

  await call(s, 'PUT', `${MODELS}/model0000001`, { name: 'Other', questions: questions('Changed?'), _rev: 1 });
  assert.deepEqual(onDisk(s, formFile(form.id)), stored);
  assert.deepEqual(answered(await ask(s, 'nothing00001')), [404, NOT_FOUND]);
  assert.deepEqual(answered(await call(s, 'POST', FORMS, {})), [404, NOT_FOUND]);

  for (const [method, tail, body] of [['GET', ''], ['POST', '', { model: 'model0000001' }], ['GET', '/form00000001'], ['DELETE', '/form00000001']]) {
    assert.deepEqual(got(await call(s, method, `/api/trainer/students/student02/forms${tail}`, body)), [400, 'not-linked'], method + tail);
    assert.deepEqual(answered(await call(s, method, `/api/trainer/students/student03/forms${tail}`, body)), [404, NOT_FOUND], method + tail);
  }
  assert.equal(fs.existsSync(at(s, 'forms/student02')), false);
});

test('5 pending and 50 records, cancelled ones in neither count', async t => {
  const cancelled = Array.from({ length: 6 }, (_, i) => record('cancel00000' + i, { answers: { q1: 'x' }, cancelledAt: 30 }));
  const pending = Array.from({ length: 4 }, (_, i) => record('pending0000' + i));
  const s = await startServer(t, seeded(...cancelled, ...pending));
  assert.equal((await ask(s)).status, 200);
  assert.deepEqual(got(await ask(s)), [400, 'too-many-pending']);

  const done = Array.from({ length: 49 }, (_, i) => sent('sent000000' + String(i).padStart(2, '0')));
  const full = await startServer(t, seeded(...cancelled, ...done));
  assert.equal((await ask(full)).status, 200);
  assert.deepEqual(got(await ask(full)), [400, 'too-many-forms']);
});

test('the trainer reads only what was sent, and only their own', async t => {
  const s = await startServer(t, seeded(
    sent('sent00000001', { askedAt: 40 }),
    record('draft0000001', { askedAt: 30, answers: { q1: 'DRAFT' } }),
    record('withdrawn001', { askedAt: 20, answers: { q1: 'DRAFT' }, withdrawnAt: 25 }),
    sent('foreign00001', { trainerId: 'trainer02' }),
    record('cancelled001', { answers: { q1: 'DRAFT' }, cancelledAt: 30 })
  ));
  const list = await call(s, 'GET', FORMS);
  assert.deepEqual(list.body.forms.map(f => [f.id, f.status, f.withdrawnAt]), [['sent00000001', 'sent', null], ['draft0000001', 'pending', null], ['withdrawn001', 'pending', 25]]);
  assert.doesNotMatch(JSON.stringify(list.body), /DRAFT|answers|trainerId/);

  const one = await call(s, 'GET', FORMS + '/sent00000001');
  assert.deepEqual(answered(one), [200, { form: { id: 'sent00000001', name: 'Base', status: 'sent', askedAt: 40, sentAt: 20, withdrawnAt: null, questions: questions(), answers: { q1: 'run' } } }]);
  assert.equal(one.headers.get('cache-control'), 'no-store');
  for (const id of ['draft0000001', 'withdrawn001', 'foreign00001', 'cancelled001', 'nothing00001', 'x']) {
    assert.deepEqual(answered(await call(s, 'GET', `${FORMS}/${id}`)), [404, NOT_FOUND], id);
  }
  for (const id of ['foreign00001', 'cancelled001', 'nothing00001']) {
    assert.deepEqual(answered(await call(s, 'DELETE', `${FORMS}/${id}`)), [404, NOT_FOUND], id);
  }
  assert.deepEqual(got(await call(s, 'DELETE', FORMS + '/sent00000001')), [400, 'already-sent']);
  assert.ok(fs.existsSync(at(s, formFile('sent00000001'))) && fs.existsSync(at(s, formFile('foreign00001'))));
});

test('cancelling answers the same whether the record goes or stays with the student', async t => {
  const s = await startServer(t, seeded(record('empty0000001'), record('draft0000001', { answers: { q1: 'DRAFT' } })));
  const seen = [];
  for (const id of ['empty0000001', 'draft0000001']) {
    const first = await call(s, 'DELETE', `${FORMS}/${id}`);
    const again = await call(s, 'DELETE', `${FORMS}/${id}`);
    const read = await call(s, 'GET', `${FORMS}/${id}`);
    seen.push([answered(first), answered(again), answered(read)]);
  }
  assert.deepEqual(seen[0], [[200, { ok: true }], [404, NOT_FOUND], [404, NOT_FOUND]]);
  assert.deepEqual(seen[1], seen[0]);
  assert.equal(fs.existsSync(at(s, formFile('empty0000001'))), false);
  const kept = onDisk(s, formFile('draft0000001'));
  assert.ok(kept.cancelledAt > 0);
  assert.deepEqual(kept.answers, { q1: 'DRAFT' });
  assert.deepEqual((await call(s, 'GET', FORMS)).body, { forms: [] });
});

test('a damaged request file is never read as absent or written over', async t => {
  const s = await startServer(t, { ...ON, files: { ...files, [MODEL_FILE]: modelsDoc(modelDoc()), [formFile('broken000001')]: 'SENTINEL not json' } });
  assert.equal((await ask(s)).status, 500);
  assert.equal((await call(s, 'DELETE', FORMS + '/broken000001')).status, 500);
  assert.equal(fs.readFileSync(at(s, formFile('broken000001')), 'utf8'), 'SENTINEL not json');
  assert.doesNotMatch(s.log(), /SENTINEL/);
});

test('a damaged templates file is never read as empty or written over', async t => {
  const s = await startServer(t, { ...ON, files: { ...files, [MODEL_FILE]: 'SENTINEL not json' } });
  assert.equal((await call(s, 'POST', MODELS, { name: 'A', questions: questions() })).status, 500);
  assert.equal(fs.readFileSync(at(s, MODEL_FILE), 'utf8'), 'SENTINEL not json');
  assert.doesNotMatch(s.log(), /SENTINEL/);
});

test('nothing written reaches the server log or the activity log', async t => {
  const s = await startServer(t, ON);
  const made = await call(s, 'POST', MODELS, { name: 'SENTINEL-NAME', questions: questions('SENTINEL-Q') });
  const { id } = made.body.model;
  await call(s, 'PUT', `${MODELS}/${id}`, { name: 'SENTINEL-NAME 2', _rev: 1 });
  const first = (await ask(s, id)).body.form.id;
  fs.writeFileSync(at(s, formFile(first)), JSON.stringify({ ...onDisk(s, formFile(first)), answers: { q1: 'SENTINEL-A' }, sentAt: 20, consentAt: 20 }));
  assert.equal((await call(s, 'GET', `${FORMS}/${first}`)).body.form.answers.q1, 'SENTINEL-A');
  const second = (await ask(s, id)).body.form.id;
  assert.equal((await call(s, 'DELETE', `${FORMS}/${second}`)).status, 200);
  await call(s, 'DELETE', `${MODELS}/${id}`);

  assert.doesNotMatch(s.log(), /SENTINEL/);
  assert.doesNotMatch(fs.readFileSync(at(s, 'audit.log'), 'utf8'), /SENTINEL/);
  const rows = auditRows(s).filter(r => r.ev.startsWith('form'));
  assert.deepEqual(rows.map(r => r.ev), ['form-model.create', 'form-model.update', 'form.ask', 'form.read', 'form.ask', 'form.cancel', 'form-model.delete']);
  for (const r of rows) {
    assert.equal(r.msg, undefined);
    assert.equal(r.uid, 'trainer01');
    assert.equal(r.tgt, r.ev.startsWith('form.') ? 'student01' : undefined, r.ev);
  }
});

test('the notices name no questionnaire', () => {
  assert.deepEqual(formPush('en', 'trainer', 'student01'), { title: 'openGym', body: 'Your trainer asked you to answer a questionnaire', tag: 'form-student01', open: '#/forms' });
  assert.deepEqual(formPush('en', 'student', 'student01', 'Ana $&'), { title: 'openGym', body: 'Ana $& answered a questionnaire', tag: 'form-student01', open: '#/students/student01' });
  assert.equal(formPush('pt', 'trainer', 'student01').body, 'Seu personal pediu que você responda um questionário');
  assert.equal(formPush('pt-BR', 'student', 'student01', 'Ana').body, 'Ana respondeu um questionário');
  assert.equal(formPush('de', 'trainer', 'student01').body, 'Your trainer asked you to answer a questionnaire');
});
