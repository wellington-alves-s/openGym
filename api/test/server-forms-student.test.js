/* The student's side of questionnaires: drafting, sending, taking back and deleting, what a lost link leaves,
   what goes with a deleted account, the trainer's list of the week, and that nothing written reaches a log. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from './trainer-harness.mjs';
import { formRoutes } from '../form-routes.js';

const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
const coach = id => user(id, 'Coach ' + id, { role: 'trainer', trainerStatus: 'approved' });
const student = (id, name) => user(id, name, { role: 'student', trainerId: 'trainer01' });
const USERS = [
  user('owner001', 'Owner', { admin: true, owner: true }),
  coach('trainer01'), coach('trainer02'),
  student('student01', 'Student'), student('student02', 'Other'),
  user('plain001', 'Plain')
];
const rec = id => ({ [`trainers/trainer01/students/${id}.json`]: JSON.stringify({ id, name: id, status: 'active', created: 1, linkedAt: 2, _rev: 1 }) });
const files = { ...rec('student01'), ...rec('student02') };
const ON = { env: { TRAINER_MODE: '1' }, users: USERS, files };
const NOT_FOUND = { error: 'not found' };
const MINE = '/api/student/forms';
const DAY = 86400000;

const questions = (label = 'Goal?') => [
  { id: 'q1', type: 'text', label, required: true },
  { id: 'q2', type: 'yesno', label: 'Pain?', required: false }
];
const record = (id, extra = {}) => ({
  id, trainerId: 'trainer01', name: 'Base', questions: questions(), askedAt: 10, answers: {},
  sentAt: null, consentAt: null, withdrawnAt: null, cancelledAt: null, ...extra
});
const sent = (id, extra = {}) => record(id, { answers: { q1: 'run' }, sentAt: 20, consentAt: 20, ...extra });
const formFile = (id, sid = 'student01') => `forms/${sid}/${id}.json`;
const seedForms = (...records) => Object.fromEntries(records.map(r => [formFile(r.id), JSON.stringify(r)]));
const seeded = (...records) => ({ ...ON, files: { ...files, ...seedForms(...records) } });

const at = (s, p) => path.join(s.dir, p);
const onDisk = (s, p) => JSON.parse(fs.readFileSync(at(s, p), 'utf8'));
const call = (s, method, p, body, as = 'student01') => s.call(p, { method, body, as });
const got = r => [r.status, r.body.code];
const answered = r => [r.status, r.body];
const auditRows = s => fs.readFileSync(at(s, 'audit.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
const trainerReads = (s, id) => call(s, 'GET', `/api/trainer/students/student01/forms/${id}`, undefined, 'trainer01');

test('a draft is saved, and sending needs consent and the required answers', async t => {
  const s = await startServer(t, seeded(record('form00000001')));
  const one = `${MINE}/form00000001`;
  assert.deepEqual(answered(await call(s, 'PUT', one, { answers: { q2: { yes: true, detail: 'knee' } } })), [200, { ok: true }]);
  assert.deepEqual(onDisk(s, formFile('form00000001')).answers, { q2: { yes: true, detail: 'knee' } });
  assert.deepEqual(got(await call(s, 'PUT', one, { answers: { q9: 'x' } })), [400, 'bad-answers']);
  assert.deepEqual(got(await call(s, 'PUT', one, {})), [400, 'bad-answers']);
  assert.equal((await trainerReads(s, 'form00000001')).status, 404);

  const summary = { id: 'form00000001', name: 'Base', status: 'pending', askedAt: 10, sentAt: null, withdrawnAt: null };
  assert.deepEqual((await call(s, 'GET', MINE)).body, { forms: [{ ...summary, linked: true }] });
  const read = await call(s, 'GET', one);
  assert.deepEqual(answered(read), [200, { form: { ...summary, questions: questions(), answers: { q2: { yes: true, detail: 'knee' } } }, trainerName: 'Coach trainer01' }]);
  assert.equal(read.headers.get('cache-control'), 'no-store');

  const answers = { q1: 'run', q2: { yes: false } };
  assert.deepEqual(got(await call(s, 'POST', `${one}/send`, { answers })), [400, 'consent-required']);
  assert.deepEqual(got(await call(s, 'POST', `${one}/send`, { answers, consent: 'true' })), [400, 'consent-required']);
  assert.deepEqual(got(await call(s, 'POST', `${one}/send`, { answers: { q2: { yes: false } }, consent: true })), [400, 'required-missing']);
  assert.equal(onDisk(s, formFile('form00000001')).sentAt, null);

  const before = Date.now();
  const done = await call(s, 'POST', `${one}/send`, { answers, consent: true });
  assert.equal(done.status, 200);
  assert.deepEqual(Object.keys(done.body.form).sort(), ['askedAt', 'id', 'name', 'sentAt', 'status', 'withdrawnAt']);
  assert.equal(done.body.form.status, 'sent');
  const stored = onDisk(s, formFile('form00000001'));
  assert.ok(stored.sentAt >= before && stored.consentAt === stored.sentAt);
  assert.deepEqual((await trainerReads(s, 'form00000001')).body.form.answers, answers);

  assert.deepEqual(got(await call(s, 'PUT', one, { answers: { q1: 'late' } })), [400, 'already-sent']);
  assert.deepEqual(got(await call(s, 'POST', `${one}/send`, { answers, consent: true })), [400, 'already-sent']);
  assert.deepEqual(onDisk(s, formFile('form00000001')), stored);
});

test('withdrawing turns it back into a draft the trainer cannot read, whatever the pending count', async t => {
  const pending = Array.from({ length: 5 }, (_, i) => record('pending0000' + i));
  const s = await startServer(t, seeded(sent('form00000001'), ...pending));
  const one = `${MINE}/form00000001`;
  assert.equal((await trainerReads(s, 'form00000001')).status, 200);
  const out = await call(s, 'POST', `${one}/withdraw`);
  assert.equal(out.status, 200);
  assert.deepEqual([out.body.form.status, out.body.form.sentAt, out.body.form.withdrawnAt > 0], ['pending', null, true]);
  assert.deepEqual(onDisk(s, formFile('form00000001')).answers, { q1: 'run' });
  assert.deepEqual(answered(await trainerReads(s, 'form00000001')), [404, NOT_FOUND]);
  assert.deepEqual(got(await call(s, 'POST', `${one}/withdraw`)), [400, 'not-sent']);
});

test('a cancelled questionnaire stays readable and takes nothing more', async t => {
  const s = await startServer(t, seeded(record('form00000001', { answers: { q1: 'DRAFT' }, cancelledAt: 30 })));
  const one = `${MINE}/form00000001`;
  assert.deepEqual(got(await call(s, 'POST', `${one}/send`, { answers: { q1: 'x' }, consent: true })), [400, 'cancelled']);
  assert.deepEqual(got(await call(s, 'PUT', one, { answers: { q1: 'x' } })), [400, 'cancelled']);
  assert.deepEqual(got(await call(s, 'POST', `${one}/withdraw`)), [400, 'not-sent']);
  assert.equal((await call(s, 'GET', one)).body.form.status, 'cancelled');
  assert.equal((await call(s, 'GET', MINE)).body.forms[0].status, 'cancelled');
  assert.deepEqual(onDisk(s, formFile('form00000001')).answers, { q1: 'DRAFT' });
});

test('after unlinking, the student reads, exports and deletes, and nothing else', async t => {
  const s = await startServer(t, seeded(sent('sent00000001', { askedAt: 40 }), record('draft0000001', { askedAt: 30, answers: { q1: 'DRAFT' } })));
  assert.equal((await call(s, 'POST', '/api/student/unlink', {})).status, 200);
  assert.deepEqual((await call(s, 'GET', MINE)).body.forms.map(f => [f.id, f.linked]), [['sent00000001', false], ['draft0000001', false]]);
  assert.deepEqual(got(await call(s, 'PUT', `${MINE}/draft0000001`, { answers: { q1: 'x' } })), [400, 'not-linked']);
  assert.deepEqual(got(await call(s, 'POST', `${MINE}/draft0000001/send`, { answers: { q1: 'x' }, consent: true })), [400, 'not-linked']);
  assert.deepEqual(got(await call(s, 'POST', `${MINE}/sent00000001/withdraw`)), [400, 'not-linked']);

  const read = await call(s, 'GET', `${MINE}/draft0000001`);
  assert.deepEqual([read.status, read.body.trainerName, read.body.form.answers], [200, null, { q1: 'DRAFT' }]);
  const exported = await call(s, 'GET', `${MINE}/export`);
  assert.equal(exported.headers.get('cache-control'), 'no-store');
  assert.deepEqual(exported.body.forms.map(f => [f.id, f.answers, f.questions.length]), [['sent00000001', { q1: 'run' }, 2], ['draft0000001', { q1: 'DRAFT' }, 2]]);
  assert.doesNotMatch(JSON.stringify([read.body, exported.body]), /trainerId|trainer01/);

  assert.deepEqual(answered(await trainerReads(s, 'sent00000001')), [404, NOT_FOUND]);
  assert.deepEqual(answered(await call(s, 'DELETE', `${MINE}/sent00000001`)), [200, { ok: true }]);
  assert.equal(fs.existsSync(at(s, formFile('sent00000001'))), false);
});

test('a questionnaire from another trainer is not linked', async t => {
  const s = await startServer(t, seeded(record('form00000001', { trainerId: 'trainer02' })));
  assert.equal((await call(s, 'GET', MINE)).body.forms[0].linked, false);
  assert.equal((await call(s, 'GET', `${MINE}/form00000001`)).body.trainerName, null);
  assert.deepEqual(got(await call(s, 'PUT', `${MINE}/form00000001`, { answers: {} })), [400, 'not-linked']);
});

test('who may call: no student role, another student, signed out, mode off', async t => {
  const s = await startServer(t, seeded(sent('form00000001')));
  const one = `${MINE}/form00000001`;
  const paths = [['GET', MINE], ['GET', `${MINE}/export`], ['GET', one], ['PUT', one, { answers: {} }], ['DELETE', one], ['POST', `${one}/send`, { answers: {}, consent: true }], ['POST', `${one}/withdraw`]];
  for (const [method, p, body] of paths) {
    for (const as of ['plain001', 'trainer01']) assert.deepEqual(answered(await call(s, method, p, body, as)), [404, NOT_FOUND], `${as} ${method} ${p}`);
    assert.equal((await s.call(p, { method, body })).status, 401, method + p);
  }
  // Another student only ever looks in their own folder.
  for (const [method, p, body] of paths.slice(2)) {
    const r = await call(s, method, p, body, 'student02');
    assert.deepEqual(answered(r), method === 'DELETE' ? [200, { ok: true }] : [404, NOT_FOUND], method + p);
  }
  assert.ok(fs.existsSync(at(s, formFile('form00000001'))));
  // "export" is no id, and neither is a hostile one.
  assert.equal((await call(s, 'DELETE', `${MINE}/export`)).status, 404);
  assert.equal((await call(s, 'POST', `${MINE}/export/send`, {})).status, 404);
  assert.deepEqual(answered(await call(s, 'GET', `${MINE}/x`)), [404, NOT_FOUND]);

  const off = await startServer(t, { ...seeded(sent('form00000001')), env: {} });
  for (const [method, p, body] of paths) assert.deepEqual(answered(await call(off, method, p, body)), [404, NOT_FOUND], method + p);
});

test('deleting removes the file and an interrupted write beside it, and is audited once', async t => {
  const s = await startServer(t, { ...ON, files: {
    ...files, ...seedForms(record('form00000001')),
    [formFile('form00000001') + '.tmp']: 'SENTINEL-TMP',
    [formFile('onlytmp00001') + '.tmp']: 'SENTINEL-TMP',
    [formFile('broken000001')]: 'SENTINEL not json'
  } });
  for (const id of ['form00000001', 'onlytmp00001', 'broken000001']) {
    assert.deepEqual(answered(await call(s, 'DELETE', `${MINE}/${id}`)), [200, { ok: true }], id);
    assert.deepEqual(answered(await call(s, 'DELETE', `${MINE}/${id}`)), [200, { ok: true }], id);
  }
  assert.deepEqual(fs.readdirSync(at(s, 'forms/student01')), []);
  const rows = auditRows(s).filter(r => r.ev === 'form.delete');
  assert.equal(rows.length, 3);
});

test('cancelling an empty request also removes its interrupted write', async t => {
  const s = await startServer(t, { ...ON, files: { ...files, ...seedForms(record('form00000001')), [formFile('form00000001') + '.tmp']: 'x' } });
  assert.equal((await call(s, 'DELETE', '/api/trainer/students/student01/forms/form00000001', undefined, 'trainer01')).status, 200);
  assert.deepEqual(fs.readdirSync(at(s, 'forms/student01')), []);
});

test('a damaged file is never written over', async t => {
  const s = await startServer(t, { ...ON, files: { ...files, [formFile('broken000001')]: 'SENTINEL not json' } });
  const one = `${MINE}/broken000001`;
  for (const [method, p, body] of [['GET', MINE], ['GET', `${MINE}/export`], ['GET', one], ['PUT', one, { answers: {} }], ['POST', `${one}/send`, { answers: {}, consent: true }], ['POST', `${one}/withdraw`]]) {
    assert.equal((await call(s, method, p, body)).status, 500, method + p);
  }
  assert.equal(fs.readFileSync(at(s, formFile('broken000001')), 'utf8'), 'SENTINEL not json');
  assert.doesNotMatch(s.log(), /SENTINEL/);
});

test('a deleted student takes the folder, a deleted trainer leaves it', async t => {
  for (const env of [ON.env, {}]) {
    const s = await startServer(t, { ...seeded(sent('form00000001')), env });
    assert.equal((await call(s, 'POST', '/api/admin/user/delete', { id: 'student01' }, 'owner001')).status, 200);
    assert.equal(fs.existsSync(at(s, 'forms/student01')), false, JSON.stringify(env));
  }
  const s = await startServer(t, seeded(sent('form00000001')));
  assert.equal((await call(s, 'POST', '/api/admin/user/delete', { id: 'trainer01' }, 'owner001')).status, 200);
  assert.ok(fs.existsSync(at(s, formFile('form00000001'))));
  assert.equal((await call(s, 'GET', MINE)).body.forms[0].linked, false);
});

test('engagement carries what was sent to this trainer in the last week', async t => {
  const now = Date.now();
  const s = await startServer(t, { ...ON, files: { ...files, ...seedForms(
    sent('recent000001', { sentAt: now - DAY }),
    sent('old000000001', { sentAt: now - 8 * DAY }),
    sent('foreign00001', { trainerId: 'trainer02', sentAt: now - DAY }),
    record('pending00001', { answers: { q1: 'SENTINEL-A' } }),
    record('cancelled001', { sentAt: now - DAY, cancelledAt: now })
  ), [formFile('broken000001', 'student02')]: 'SENTINEL not json' } });
  const r = await call(s, 'GET', '/api/trainer/engagement', undefined, 'trainer01');
  assert.equal(r.status, 200);
  const of = id => r.body.students.find(x => x.id === id);
  assert.deepEqual(of('student01').forms, [{ id: 'recent000001', name: 'Base', sentAt: now - DAY }]);
  assert.deepEqual(of('student02').forms, []);
  assert.match(s.log(), /student02/);
  assert.doesNotMatch(s.log(), /SENTINEL/);
});

test('sending, withdrawing and deleting leave nothing written in the server log or the activity log', async t => {
  const s = await startServer(t, seeded(record('form00000001', { name: 'SENTINEL-NAME', questions: questions('SENTINEL-Q') })));
  const one = `${MINE}/form00000001`;
  const answers = { q1: 'SENTINEL-A' };
  assert.equal((await call(s, 'PUT', one, { answers })).status, 200);
  assert.equal((await call(s, 'POST', `${one}/send`, { answers, consent: true })).status, 200);
  assert.equal((await call(s, 'POST', `${one}/withdraw`)).status, 200);
  assert.equal((await call(s, 'DELETE', one)).status, 200);

  assert.doesNotMatch(s.log(), /SENTINEL/);
  assert.doesNotMatch(fs.readFileSync(at(s, 'audit.log'), 'utf8'), /SENTINEL/);
  const rows = auditRows(s).filter(r => r.ev.startsWith('form'));
  assert.deepEqual(rows.map(r => r.ev), ['form.send', 'form.withdraw', 'form.delete']);
  for (const r of rows) assert.deepEqual([r.uid, r.tgt, r.msg], ['student01', 'student01', undefined], r.ev);
});

// The push cannot be seen from outside the server, so the route is called with its collaborators.
test('a send tells the trainer, and a notice that fails does not fail the send', async t => {
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-forms-'));
  t.after(() => fs.rmSync(DATA, { recursive: true, force: true }));
  fs.mkdirSync(path.join(DATA, 'forms', 'student01'), { recursive: true });
  const me = USERS.find(u => u.id === 'student01');
  const run = async langOf => {
    fs.writeFileSync(path.join(DATA, formFile('form00000001')), JSON.stringify(record('form00000001')));
    const pushed = [], out = [];
    const routes = formRoutes({
      json: (res, status) => out.push(status), readBody: async () => ({ answers: { q1: 'run' }, consent: true }),
      audit: () => {}, DATA, db: { users: USERS }, studentSession: () => me,
      sendPush: async (to, payload) => pushed.push([to, payload]), langOf
    });
    await routes['POST /api/student/forms/{id}/send']({ formId: 'form00000001' }, {});
    await new Promise(setImmediate);
    return { out, pushed };
  };
  assert.deepEqual(await run(() => 'en'), { out: [200], pushed: [['trainer01', { title: 'openGym', body: 'Student answered a questionnaire', tag: 'form-student01', open: '#/students/student01' }]] });
  t.mock.method(console, 'error', () => {});
  assert.deepEqual(await run(() => { throw new Error('unreadable'); }), { out: [200], pushed: [] });
});
