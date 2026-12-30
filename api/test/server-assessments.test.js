/* Physical assessments over HTTP: the life of a record, who may touch it, what a lost link or a deleted account
   takes, and that no value or note reaches a log or a notification. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from './trainer-harness.mjs';
import { assessmentRoutes } from '../assessment-routes.js';
import { removeDrafts } from '../assessments-store.js';
import { assessmentPush } from '../push-messages.js';

const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
const coach = (id, status = 'approved') => user(id, 'Coach ' + id, { role: 'trainer', trainerStatus: status });
const YES = { assessments: true, text: 5 };
const student = (id, name, consent = YES, trainerId = 'trainer01') => user(id, name, { role: 'student', trainerId, consent });
const USERS = [
  user('owner001', 'Owner', { admin: true, owner: true }),
  coach('trainer01'), coach('trainer02'), coach('trainer03', 'pending'),
  student('student01', 'Student'), student('student02', 'Waiting'), student('student03', 'Gone'),
  student('student04', 'Off', { assessments: false, text: 5 }), student('student05', 'Old text', { assessments: true, text: 4 }),
  student('student06', 'Elsewhere', YES, 'trainer02'),
  student('student07', 'Tests', { assessments: true, text: 6 }),
  user('plain001', 'Plain')
];
const rec = (t, id, status) => ({ [`trainers/${t}/students/${id}.json`]: JSON.stringify({ id, name: id, status, created: 1, linkedAt: status === 'invited' ? undefined : 2, _rev: 1 }) });
const files = {
  ...rec('trainer01', 'student01', 'active'), ...rec('trainer01', 'student02', 'invited'), ...rec('trainer01', 'student03', 'unlinked'),
  ...rec('trainer01', 'student04', 'active'), ...rec('trainer01', 'student05', 'active'), ...rec('trainer02', 'student06', 'active'),
  ...rec('trainer01', 'student07', 'active')
};
const ON = { env: { TRAINER_MODE: '1' }, users: USERS, files };
const NOT_FOUND = { error: 'not found' };
const MINE = '/api/student/assessments';
const of = sid => `/api/trainer/students/${sid}/assessments`;
const LIST = of('student01');

const record = (id, extra = {}) => ({
  id, trainerId: 'trainer01', date: '2026-01-10', profile: {}, values: { weightKg: 83.217 }, note: '',
  createdAt: 10, updatedAt: 10, concludedAt: null, _rev: 1, ...extra
});
const done = (id, extra = {}) => record(id, { concludedAt: 20, ...extra });
const fileOf = (id, sid = 'student01') => `assessments/${sid}/${id}.json`;
const seed = (sid, ...records) => Object.fromEntries(records.map(r => [fileOf(r.id, sid), JSON.stringify(r)]));
const seeded = (...records) => ({ ...ON, files: { ...files, ...seed('student01', ...records) } });
const content = (extra = {}) => ({ date: '2026-02-01', profile: {}, values: { weightKg: 80 }, note: '', ...extra });

const at = (s, p) => path.join(s.dir, p);
const exists = (s, p) => fs.existsSync(at(s, p));
const onDisk = (s, p) => JSON.parse(fs.readFileSync(at(s, p), 'utf8'));
const call = (s, method, p, body, as = 'trainer01') => s.call(p, { method, body, as });
const got = r => [r.status, r.body.code];
const answered = r => [r.status, r.body];
const auditText = s => (exists(s, 'audit.log') ? fs.readFileSync(at(s, 'audit.log'), 'utf8') : '');
const auditRows = s => auditText(s).split('\n').filter(Boolean).map(l => JSON.parse(l));
const rowsOf = (s, prefix = 'assessment') => auditRows(s).filter(r => r.ev.startsWith(prefix));
const studentList = async (s, as = 'student01') => (await call(s, 'GET', MINE, undefined, as)).body.assessments;

test('create, save, conclude, correct and delete; the student sees only the concluded one', async t => {
  const s = await startServer(t, ON);
  assert.deepEqual(answered(await call(s, 'GET', LIST)), [200, { shared: true, assessments: [] }]);
  assert.deepEqual(got(await call(s, 'POST', LIST, content({ date: '2999-01-01' }))), [400, 'bad-date']);

  const made = await call(s, 'POST', LIST, content({ values: {}, trainerId: 'trainer02', concludedAt: 5 }));
  assert.equal(made.status, 200);
  assert.equal(made.headers.get('cache-control'), 'no-store');
  const { id } = made.body.assessment;
  assert.deepEqual([made.body.assessment._rev, made.body.assessment.concludedAt, made.body.assessment.trainerId, made.body.existed], [1, null, undefined, undefined]);
  assert.equal(onDisk(s, fileOf(id)).trainerId, 'trainer01');
  assert.deepEqual(await studentList(s), []);

  const one = `${LIST}/${id}`;
  const bad = await call(s, 'PUT', one, { ...content({ values: { weightKg: 8 } }), _rev: 1 });
  assert.deepEqual([bad.status, bad.body.code, bad.body.field], [400, 'bad-value', 'weightKg']);
  assert.deepEqual(got(await call(s, 'PUT', one, content())), [400, 'bad-rev']);
  assert.deepEqual(got(await call(s, 'POST', `${one}/conclude`, { ...content({ values: {} }), _rev: 1 })), [400, 'no-values']);
  const saved = await call(s, 'PUT', one, { ...content(), _rev: 1 });
  assert.deepEqual([saved.status, saved.body.assessment._rev, saved.body.assessment.values], [200, 2, { weightKg: 80 }]);

  const concluded = await call(s, 'POST', `${one}/conclude`, { ...content({ note: 'ok' }), _rev: 2 });
  assert.equal(concluded.status, 200);
  assert.ok(concluded.body.assessment.concludedAt > 0);
  const mine = await call(s, 'GET', MINE, undefined, 'student01');
  assert.equal(mine.headers.get('cache-control'), 'no-store');
  assert.deepEqual(mine.body.assessments.map(a => [a.id, a.note]), [[id, 'ok']]);
  assert.doesNotMatch(JSON.stringify(mine.body), /trainerId|trainer01|_rev/);

  assert.deepEqual(got(await call(s, 'POST', `${one}/conclude`, { ...content(), _rev: 3 })), [400, 'already-concluded']);
  assert.deepEqual(got(await call(s, 'PUT', one, { ...content({ values: {} }), _rev: 3 })), [400, 'no-values']);
  const fixed = await call(s, 'PUT', one, { ...content({ values: { weightKg: 81 } }), _rev: 3 });
  assert.deepEqual([fixed.status, fixed.body.assessment.values.weightKg, fixed.body.assessment.concludedAt], [200, 81, concluded.body.assessment.concludedAt]);

  assert.deepEqual(answered(await call(s, 'DELETE', one)), [200, { ok: true }]);
  assert.equal(exists(s, fileOf(id)), false);
  assert.deepEqual(await studentList(s), []);
  assert.deepEqual(answered(await call(s, 'DELETE', one)), [404, NOT_FOUND]);
  // A draft save is not an event of its own; a correction is.
  assert.deepEqual(rowsOf(s).map(r => r.ev), ['assessment.read', 'assessment.create', 'assessment.conclude', 'assessment.update', 'assessment.delete']);
});

test('one per date and trainer, stale revisions, and a date already taken', async t => {
  const s = await startServer(t, seeded(
    done('mine00000001', { date: '2026-01-10' }),
    record('mine00000002', { date: '2026-03-10' }),
    done('other0000001', { date: '2026-02-01', trainerId: 'trainer02' })
  ));
  assert.deepEqual((await call(s, 'GET', LIST)).body.assessments.map(a => a.id), ['mine00000002', 'mine00000001']);
  const again = await call(s, 'POST', LIST, content({ date: '2026-01-10' }));
  assert.deepEqual([again.status, again.body.existed, again.body.assessment.id, again.body.assessment.values, again.body.assessment.trainerId], [200, true, 'mine00000001', { weightKg: 83.217 }, undefined]);
  assert.equal(rowsOf(s, 'assessment.create').length, 0);
  // Another trainer's on that date does not count.
  const made = await call(s, 'POST', LIST, content({ date: '2026-02-01' }));
  assert.deepEqual([made.status, made.body.existed], [200, undefined]);

  const one = `${LIST}/mine00000002`;
  for (const [method, p] of [['PUT', one], ['POST', `${one}/conclude`]]) {
    const stale = await call(s, method, p, { ...content(), _rev: 9 });
    assert.deepEqual([stale.status, stale.body.code, stale.body.assessment.id, stale.body.assessment._rev, stale.body.assessment.trainerId], [409, 'conflict', 'mine00000002', 1, undefined]);
    assert.deepEqual(got(await call(s, method, p, { ...content({ date: '2026-01-10' }), _rev: 1 })), [400, 'date-taken']);
  }
  assert.equal(onDisk(s, fileOf('mine00000002'))._rev, 1);
});

test('100 assessments per student for one trainer, drafts included', async t => {
  const day = i => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10);
  const many = Array.from({ length: 99 }, (_, i) => record('many' + String(i).padStart(8, '0'), { date: day(i) }));
  const s = await startServer(t, seeded(...many, done('other0000001', { trainerId: 'trainer02' })));
  assert.equal((await call(s, 'POST', LIST, content({ date: day(200) }))).status, 200);
  assert.deepEqual(got(await call(s, 'POST', LIST, content({ date: day(201) }))), [400, 'too-many-assessments']);
  assert.equal((await call(s, 'POST', LIST, content({ date: day(0) }))).body.existed, true);
});

test('who may touch it: the trainer side', async t => {
  const s = await startServer(t, seeded(done('mine00000001'), done('other0000001', { trainerId: 'trainer02' })));
  const writes = sid => [['POST', of(sid), content()], ['PUT', `${of(sid)}/mine00000001`, { ...content(), _rev: 1 }], ['POST', `${of(sid)}/mine00000001/conclude`, { ...content(), _rev: 1 }], ['DELETE', `${of(sid)}/mine00000001`]];
  const all = sid => [['GET', of(sid)], ...writes(sid)];
  const refused = async (method, p, body, as, label) => assert.deepEqual(answered(await call(s, method, p, body, as)), [404, NOT_FOUND], `${label || as} ${method} ${p}`);

  // Another trainer, a role-less account and a student.
  for (const as of ['trainer02', 'plain001', 'student01']) for (const [method, p, body] of all('student01')) await refused(method, p, body, as);
  // Invited, unlinked, somebody else's student, unknown and hostile ids.
  for (const sid of ['student02', 'student03', 'student06', 'nobody0001', 'x', '%2e%2e%2f']) for (const [method, p, body] of all(sid)) await refused(method, p, body, 'trainer01');
  // Another trainer's record, an unknown and a hostile id.
  for (const id of ['other0000001', 'nothing00001', 'x', '%2e%2e%2f']) {
    for (const [method, tail, body] of [['PUT', '', { ...content(), _rev: 1 }], ['POST', '/conclude', { ...content(), _rev: 1 }], ['DELETE', '']]) await refused(method, `${LIST}/${id}${tail}`, body, 'trainer01');
  }
  assert.ok(rowsOf(s, 'trainer.denied').length > 0);
  // Switched off, or accepted before the text that names it: the list says so, the rest is a 404.
  for (const sid of ['student04', 'student05']) {
    assert.deepEqual(answered(await call(s, 'GET', of(sid))), [200, { shared: false }]);
    for (const [method, p, body] of writes(sid)) await refused(method, p, body, 'trainer01', sid);
    assert.equal(exists(s, `assessments/${sid}`), false);
  }
  // A pending trainer and nobody at all get what every trainer route gives them.
  for (const [method, p, body] of all('student01')) {
    assert.deepEqual(got(await call(s, method, p, body, 'trainer03')), [403, 'trainer-pending'], method + p);
    assert.equal((await s.call(p, { method, body })).status, 401, method + p);
  }
  assert.equal(onDisk(s, fileOf('mine00000001'))._rev, 1);
  assert.equal(rowsOf(s).length, 0);
});

test('who may touch it: the student side, and mode off', async t => {
  const s = await startServer(t, seeded(done('mine00000001'), record('draft0000001', { date: '2026-03-10' })));
  const paths = [['GET', MINE], ['DELETE', `${MINE}/mine00000001`]];
  for (const [method, p] of paths) {
    for (const as of ['plain001', 'trainer01']) assert.deepEqual(answered(await call(s, method, p, undefined, as)), [404, NOT_FOUND], `${as} ${method} ${p}`);
    assert.equal((await s.call(p, { method })).status, 401, method + p);
  }
  // Another student only ever looks in their own folder.
  assert.deepEqual(await studentList(s, 'student04'), []);
  for (const id of ['mine00000001', 'draft0000001']) assert.deepEqual(answered(await call(s, 'DELETE', `${MINE}/${id}`, undefined, 'student04')), [200, { ok: true }]);
  assert.ok(exists(s, fileOf('mine00000001')) && exists(s, fileOf('draft0000001')));
  assert.equal(rowsOf(s).length, 0);

  const off = await startServer(t, { ...seeded(done('mine00000001')), env: {} });
  for (const [method, p, body, as] of [...paths.map(([m, p2]) => [m, p2, undefined, 'student01']), ['GET', LIST], ['POST', LIST, content()], ['PUT', `${LIST}/mine00000001`, {}], ['POST', `${LIST}/mine00000001/conclude`, {}], ['DELETE', `${LIST}/mine00000001`]]) {
    assert.deepEqual(answered(await call(off, method, p, body, as)), [404, NOT_FOUND], method + p);
  }
  assert.ok(exists(off, fileOf('mine00000001')));
});

test('the student never touches a draft, and can delete a damaged file', async t => {
  const s = await startServer(t, { ...ON, files: {
    ...files, ...seed('student01', record('draft0000001'), done('mine00000001', { date: '2026-03-10' })),
    [fileOf('mine00000001') + '.tmp']: 'x',
    [fileOf('broken000001')]: 'SENTINEL not json'
  } });
  const del = id => call(s, 'DELETE', `${MINE}/${id}`, undefined, 'student01');
  assert.deepEqual(answered(await del('draft0000001')), [404, NOT_FOUND]);
  assert.ok(exists(s, fileOf('draft0000001')));
  for (const id of ['mine00000001', 'broken000001']) {
    assert.deepEqual(answered(await del(id)), [200, { ok: true }], id);
    assert.deepEqual(answered(await del(id)), [200, { ok: true }], id);
  }
  assert.deepEqual(fs.readdirSync(at(s, 'assessments/student01')), ['draft0000001.json']);
  assert.deepEqual(rowsOf(s).map(r => [r.ev, r.uid, r.tgt]), [['assessment.delete', 'student01', 'student01'], ['assessment.delete', 'student01', 'student01']]);
  assert.doesNotMatch(s.log(), /SENTINEL/);
});

test('a file that says another id is damaged', async t => {
  const s = await startServer(t, { ...ON, files: { ...files, [fileOf('mine00000001')]: JSON.stringify(done('other0000001')) } });
  assert.equal((await call(s, 'PUT', `${LIST}/mine00000001`, { ...content(), _rev: 1 })).status, 500);
  assert.deepEqual(fs.readdirSync(at(s, 'assessments/student01')), ['mine00000001.json']);
});

test('removing the drafts takes the leftover of a first write too, and nothing of a concluded record', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-assessments-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const folder = path.join(dir, 'assessments', 'student01');
  fs.mkdirSync(folder, { recursive: true });
  const put = (name, rec) => fs.writeFileSync(path.join(folder, name), rec ? JSON.stringify(rec) : 'half');
  put('draft0000001.json', record('draft0000001')); put('draft0000001.json.tmp');
  put('mine00000001.json', done('mine00000001')); put('mine00000001.json.tmp');
  put('orphan000001.json.tmp');
  put('notes.txt');
  removeDrafts(dir, 'student01', 'trainer01');
  assert.deepEqual(fs.readdirSync(folder).sort(), ['mine00000001.json', 'mine00000001.json.tmp', 'notes.txt']);
});

test('a damaged file is never read as absent or written over', async t => {
  const s = await startServer(t, { ...ON, files: { ...files, [fileOf('broken000001')]: 'SENTINEL not json' } });
  const one = `${LIST}/broken000001`;
  for (const [method, p, body, as] of [['GET', LIST], ['POST', LIST, content()], ['PUT', one, { ...content(), _rev: 1 }], ['POST', `${one}/conclude`, { ...content(), _rev: 1 }], ['DELETE', one], ['GET', MINE, undefined, 'student01']]) {
    assert.equal((await call(s, method, p, body, as)).status, 500, method + p);
  }
  assert.equal(fs.readFileSync(at(s, fileOf('broken000001')), 'utf8'), 'SENTINEL not json');
  assert.deepEqual(fs.readdirSync(at(s, 'assessments/student01')), ['broken000001.json']);
  assert.doesNotMatch(s.log(), /SENTINEL/);
});

const linkFiles = () => ({
  ...files,
  ...seed('student01', record('draft0000001'), done('done00000001', { date: '2026-03-10' }), record('foreign00001', { trainerId: 'trainer02' })),
  [fileOf('broken000001')]: 'SENTINEL not json'
});
// What is left once the link has ended: this trainer's drafts are gone, the rest stays.
const afterLink = async (s, label) => {
  assert.deepEqual(fs.readdirSync(at(s, 'assessments/student01')).sort(), ['broken000001.json', 'done00000001.json', 'foreign00001.json'], label);
  assert.doesNotMatch(s.log(), /SENTINEL/, label);
  assert.match(s.log(), /assessments: .*student01/, label);
  // The damaged one is the student's to delete; the concluded one is still theirs to read.
  assert.equal((await call(s, 'DELETE', `${MINE}/broken000001`, undefined, 'student01')).status, 200);
  assert.deepEqual((await studentList(s)).map(a => a.id), ['done00000001'], label);
};

for (const [label, method, p, body, as] of [
  ['unlinked by the trainer', 'POST', '/api/trainer/students/student01/unlink', {}, 'trainer01'],
  ['unlinked by the student', 'POST', '/api/student/unlink', {}, 'student01'],
  ['trainer disabled', 'POST', '/api/admin/user/disable', { id: 'trainer01', disabled: true }, 'owner001'],
  ['trainer deleted', 'POST', '/api/admin/user/delete', { id: 'trainer01' }, 'owner001']
]) {
  test(`${label}: drafts go, concluded ones stay with the student`, async t => {
    const s = await startServer(t, { ...ON, files: linkFiles() });
    assert.equal((await call(s, method, p, body, as)).status, 200);
    await afterLink(s, label);
  });
}

test('a trainer who leaves takes the drafts also of a student whose record is damaged', async t => {
  const s = await startServer(t, { ...ON, files: {
    ...files, ...seed('student01', record('draft0000001')), 'trainers/trainer01/students/student01.json': 'not json'
  } });
  assert.equal((await call(s, 'POST', '/api/admin/user/disable', { id: 'trainer01', disabled: true }, 'owner001')).status, 200);
  assert.equal(exists(s, fileOf('draft0000001')), false);
});

test('a deleted student takes the folder, with the mode on or off', async t => {
  for (const env of [ON.env, {}]) {
    const s = await startServer(t, { ...seeded(done('done00000001')), env });
    assert.equal((await call(s, 'POST', '/api/admin/user/delete', { id: 'student01' }, 'owner001')).status, 200);
    assert.equal(exists(s, 'assessments/student01'), false, JSON.stringify(env));
  }
});

test('no value or note reaches the server log or the activity log', async t => {
  const s = await startServer(t, ON);
  const secret = content({ profile: { sex: 'f', birthDate: '1987-03-19', heightCm: 171.4 }, values: { weightKg: 83.217, skTriceps: 12.345 }, note: 'SENTINEL-NOTE' });
  const { id } = (await call(s, 'POST', LIST, secret)).body.assessment;
  const one = `${LIST}/${id}`;
  await call(s, 'PUT', one, { ...secret, values: { weightKg: 8321.7 }, _rev: 1 });
  await call(s, 'PUT', one, { ...secret, _rev: 9 });
  assert.equal((await call(s, 'PUT', one, { ...secret, _rev: 1 })).status, 200);
  assert.equal((await call(s, 'POST', `${one}/conclude`, { ...secret, _rev: 2 })).status, 200);
  assert.equal((await call(s, 'PUT', one, { ...secret, _rev: 3 })).status, 200);
  assert.equal((await call(s, 'GET', LIST)).body.assessments[0].note, 'SENTINEL-NOTE');
  assert.equal((await studentList(s))[0].values.skTriceps, 12.345);
  assert.equal((await call(s, 'DELETE', `${MINE}/${id}`, undefined, 'student01')).status, 200);

  const written = /SENTINEL|83\.217|8321\.7|12\.345|171\.4|1987-03-19/;
  assert.doesNotMatch(s.log(), written);
  // `t` is the row's own timestamp.
  assert.doesNotMatch(JSON.stringify(auditRows(s).map(({ t: _, ...row }) => row)), written);
  const rows = rowsOf(s);
  assert.deepEqual(rows.map(r => r.ev), ['assessment.create', 'assessment.conclude', 'assessment.update', 'assessment.read', 'assessment.delete']);
  for (const r of rows) assert.deepEqual([r.uid, r.tgt, r.msg], [r.ev === 'assessment.delete' ? 'student01' : 'trainer01', 'student01', undefined], r.ev);
});

// What a text 6 student allows, typed once: the names must reach no log.
const TESTS = {
  oneRm: [{ exId: 'custom-1', name: 'SENTINEL-EXERCISE', kg: 80, reps: 5 }],
  custom: [{ name: 'SENTINEL-TEST', unit: 's', value: 12, note: 'SENTINEL-ANALYSIS' }]
};
const POSTURE = { head: { devs: { forward: true }, note: 'SENTINEL-POSTURE' } };
const PHYS = { tests: TESTS, posture: POSTURE };
const TEXT6 = of('student07');
const lacksPhysical = (rec, label) => assert.deepEqual(['tests' in rec, 'posture' in rec], [false, false], label);

test('text 5 keeps the rest and takes no tests or posture', async t => {
  const s = await startServer(t, seeded(record('mine00000001')));
  const one = `${LIST}/mine00000001`;
  for (const part of [{ tests: {} }, { posture: {} }, { tests: null }, { posture: null }, PHYS]) {
    for (const [method, p, body] of [['POST', LIST, content(part)], ['POST', LIST, content({ date: '2026-01-10', ...part })],
      ['PUT', one, { ...content(part), _rev: 1 }], ['POST', `${one}/conclude`, { ...content(part), _rev: 1 }],
      // Said before the content is read, and before the revision is compared.
      ['POST', LIST, content({ date: 'x', ...part })], ['PUT', one, { ...content(part), _rev: 9 }]]) {
      assert.deepEqual(got(await call(s, method, p, body)), [400, 'consent-tests'], method + p + JSON.stringify(part));
    }
  }
  assert.equal(onDisk(s, fileOf('mine00000001'))._rev, 1);
  assert.deepEqual(fs.readdirSync(at(s, 'assessments/student01')), ['mine00000001.json']);

  const saved = await call(s, 'PUT', one, { ...content({ nextDate: '2026-08-01', fatGoal: 18 }), _rev: 1 });
  assert.deepEqual([saved.status, saved.body.assessment.nextDate, saved.body.assessment.fatGoal], [200, '2026-08-01', 18]);
  lacksPhysical(saved.body.assessment);
});

test('once the text goes back to 5, nothing sent to the trainer carries tests or posture', async t => {
  const s = await startServer(t, ON);
  const has = (rec, label) => assert.deepEqual([rec.tests, rec.posture], [TESTS, POSTURE], label);
  const made = (await call(s, 'POST', TEXT6, content(PHYS))).body.assessment;
  has(made, 'POST');
  const second = (await call(s, 'POST', TEXT6, content({ date: '2026-02-02', ...PHYS }))).body.assessment;
  const one = `${TEXT6}/${made.id}`, two = `${TEXT6}/${second.id}`;
  has((await call(s, 'PUT', one, { ...content(PHYS), _rev: 1 })).body.assessment, 'PUT');
  has((await call(s, 'POST', `${one}/conclude`, { ...content(PHYS), _rev: 2 })).body.assessment, 'conclude');
  has((await call(s, 'PUT', one, { ...content(PHYS), _rev: 9 })).body.assessment, '409');
  has((await call(s, 'POST', TEXT6, content())).body.assessment, 'existed');
  const listed = (await call(s, 'GET', TEXT6)).body.assessments;
  assert.equal(listed.length, 2);
  listed.forEach(r => has(r, 'list'));

  const back = await call(s, 'PUT', '/api/student/consent', { measures: false, photos: false, diet: false, assessments: true, text: 5 }, 'student07');
  assert.equal(back.status, 200);

  const after = (await call(s, 'GET', TEXT6)).body.assessments;
  assert.equal(after.length, 2);
  after.forEach(r => lacksPhysical(r, 'list'));
  lacksPhysical((await call(s, 'PUT', one, { ...content(), _rev: 9 })).body.assessment, '409');
  lacksPhysical((await call(s, 'POST', TEXT6, content())).body.assessment, 'existed');
  lacksPhysical((await call(s, 'PUT', one, { ...content(), _rev: 3 })).body.assessment, 'PUT');
  lacksPhysical((await call(s, 'POST', `${two}/conclude`, { ...content({ date: '2026-02-02' }), _rev: 1 })).body.assessment, 'conclude');
  lacksPhysical((await call(s, 'POST', TEXT6, content({ date: '2026-02-03' }))).body.assessment, 'POST');

  for (const id of [made.id, second.id]) has(onDisk(s, fileOf(id, 'student07')), 'disk');
  const mine = await studentList(s, 'student07');
  assert.equal(mine.length, 2);
  mine.forEach(r => has(r, 'student'));

  assert.doesNotMatch(s.log(), /SENTINEL/);
  assert.doesNotMatch(auditText(s), /SENTINEL/);
  assert.ok(rowsOf(s).length > 0);
});

test('the notice says nothing of the assessment', () => {
  assert.deepEqual(assessmentPush('pt-BR'), { title: 'openGym', body: 'Seu personal registrou uma avaliação', tag: 'assessment', open: '#/forms' });
  assert.equal(assessmentPush('pt').body, 'Seu personal registrou uma avaliação');
  assert.equal(assessmentPush('de').body, 'Your trainer recorded an assessment');
});

// The push cannot be seen from outside the server, so the routes are called with their collaborators.
test('concluding tells the student once, a correction does not, and a failed notice fails nothing', async t => {
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-assessments-'));
  t.after(() => fs.rmSync(DATA, { recursive: true, force: true }));
  fs.mkdirSync(path.join(DATA, 'assessments', 'student01'), { recursive: true });
  const run = async (key, rec, langOf = () => 'en') => {
    fs.writeFileSync(path.join(DATA, fileOf('mine00000001')), JSON.stringify(rec));
    const pushed = [], out = [];
    const routes = assessmentRoutes({
      json: (res, status) => out.push(status), readBody: async () => ({ ...content(), _rev: 1 }), audit: () => {},
      DATA, db: { users: USERS }, trainerAndStudent: () => ({ trainer: USERS[1], rec: { id: 'student01', status: 'active' } }),
      sendPush: async (to, payload) => pushed.push([to, payload]), langOf
    });
    await routes[key]({ assessmentId: 'mine00000001' }, {});
    await new Promise(setImmediate);
    return { out, pushed };
  };
  const conclude = 'POST /api/trainer/students/{id}/assessments/{aid}/conclude';
  assert.deepEqual(await run(conclude, record('mine00000001')), { out: [200], pushed: [['student01', assessmentPush('en')]] });
  assert.deepEqual(await run('PUT /api/trainer/students/{id}/assessments/{aid}', done('mine00000001')), { out: [200], pushed: [] });
  t.mock.method(console, 'error', () => {});
  assert.deepEqual(await run(conclude, record('mine00000001'), () => { throw new Error('unreadable'); }), { out: [200], pushed: [] });
});
