/* The trainer's own side of a student: private notes, phone, the inactive mark, and the WhatsApp
   number a trainer publishes to their students. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './trainer-harness.mjs';

const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
const coach = (id, extra = {}) => user(id, 'Coach ' + id, { role: 'trainer', trainerStatus: 'approved', ...extra });
const USERS = [
  user('owner001', 'Owner', { admin: true, owner: true }),
  coach('coachAAA', { phone: '+55 11 90000-0000' }),
  coach('coachBBB'),
  // Was coachBBB's before: the old record there is unlinked and holds notes too.
  user('stud0001', 'Student', { role: 'student', trainerId: 'coachAAA' }),
  user('gone0001', 'Gone', { role: 'student' })
];
const record = (t, id, status) => ({ [`trainers/${t}/students/${id}.json`]: JSON.stringify({ id, name: id, status, created: 1, _rev: 1 }) });
const note = (t, id, text) => ({ [`trainers/${t}/notes/${id}.json`]: JSON.stringify({ text, updated: 1, _rev: 1 }) });
const FILES = {
  ...record('coachAAA', 'stud0001', 'active'),
  ...record('coachAAA', 'invited01', 'invited'),
  ...record('coachAAA', 'gone0001', 'unlinked'),
  ...record('coachBBB', 'stud0001', 'unlinked'),
  ...note('coachBBB', 'stud0001', 'SECRET OLD'),
  ...note('coachAAA', 'gone0001', 'SECRET GONE')
};
const ON = { env: { TRAINER_MODE: '1' }, users: USERS, files: FILES };
const NOT_FOUND = { error: 'not found' };

const url = (id = 'stud0001') => `/api/trainer/students/${id}/notes`;
const read = (s, id, as = 'coachAAA') => s.call(url(id), { as });
const save = (s, body, id, as = 'coachAAA') => s.call(url(id), { method: 'PUT', as, body });
const patch = (s, body, id = 'stud0001', as = 'coachAAA') => s.call(`/api/trainer/students/${id}`, { method: 'PUT', as, body });
const notesPath = (s, t, id) => path.join(s.dir, 'trainers', t, 'notes', id + '.json');

test('notes: empty, a round trip cut to 4000, and a stale _rev is a 409 with what is there', async t => {
  const s = await startServer(t, ON);
  const empty = await read(s);
  assert.deepEqual([empty.status, empty.body], [200, { text: '', _rev: 0 }]);
  assert.equal(empty.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await save(s, { text: 'bad knee', _rev: 0 })).body, { text: 'bad knee', _rev: 1 });
  assert.deepEqual((await read(s)).body, { text: 'bad knee', _rev: 1 });
  const stale = await save(s, { text: 'from another tab', _rev: 0 });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'conflict');
  assert.deepEqual(stale.body.notes, { text: 'bad knee', _rev: 1 });
  assert.equal((await save(s, { text: 'x'.repeat(5000), _rev: 1 })).body.text.length, 4000);
  for (const body of [{ text: 'x' }, { text: 'x', _rev: '2' }, { _rev: 2 }, { text: null, _rev: 2 }]) {
    assert.equal((await save(s, body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await read(s)).body.text.length, 4000, 'a refused save writes nothing');
  // A student who has not joined yet takes notes too.
  assert.equal((await save(s, { text: 'starts monday', _rev: 0 }, 'invited01')).status, 200);
});

test('notes: a file that cannot be parsed is a 500 and is not written over', async t => {
  const s = await startServer(t, { ...ON, files: { ...FILES, 'trainers/coachAAA/notes/stud0001.json': '{"text":"half' } });
  assert.equal((await read(s)).status, 500);
  assert.equal((await save(s, { text: 'new', _rev: 0 })).status, 500);
  assert.equal(fs.readFileSync(notesPath(s, 'coachAAA', 'stud0001'), 'utf8'), '{"text":"half');
});

test('notes: no student route returns them, another trainer gets 404, unlinking keeps them', async t => {
  const s = await startServer(t, ON);
  await save(s, { text: 'SECRET NEW', _rev: 0 });
  for (const p of ['/api/student/trainer', '/api/student/rx', '/api/student/rx/rev', '/api/data', '/api/me']) {
    const r = await s.call(p, { as: 'stud0001' });
    assert.doesNotMatch(JSON.stringify(r.body), /SECRET/, p);
  }
  assert.deepEqual((await read(s, 'stud0001', 'stud0001')).body, NOT_FOUND);
  for (const id of ['invited01', 'gone0001', '..%2Fx']) {
    assert.deepEqual((await read(s, id, 'coachBBB')).body, NOT_FOUND, id);
    assert.equal((await save(s, { text: 'x', _rev: 0 }, id, 'coachBBB')).status, 404, id);
  }
  assert.equal((await s.call('/api/trainer/students/stud0001/unlink', { method: 'POST', as: 'coachAAA' })).status, 200);
  assert.deepEqual((await read(s)).body, { text: 'SECRET NEW', _rev: 1 });
});

test('notes: deleting a student account removes them everywhere, linked or unlinked', async t => {
  const s = await startServer(t, ON);
  await save(s, { text: 'SECRET NEW', _rev: 0 });
  for (const id of ['stud0001', 'gone0001']) {
    assert.equal((await s.call('/api/admin/user/delete', { method: 'POST', as: 'owner001', body: { id } })).status, 200);
  }
  for (const [tr, id] of [['coachAAA', 'stud0001'], ['coachBBB', 'stud0001'], ['coachAAA', 'gone0001']]) {
    assert.equal(fs.existsSync(notesPath(s, tr, id)), false, `${tr} ${id}`);
  }
});

test('notes: once the account is gone nobody reads or writes them, and the list says so', async t => {
  const linked = (id, status, linkedAt) => ({ [`trainers/coachAAA/students/${id}.json`]: JSON.stringify({ id, name: id, status, created: 1, linkedAt, _rev: 1 }) });
  const s = await startServer(t, { ...ON, files: { ...FILES, ...linked('stud0001', 'active', 2), ...linked('gone0001', 'unlinked', 2), ...linked('never001', 'unlinked') } });
  const row = async id => (await s.call('/api/trainer/students', { as: 'coachAAA' })).body.students.find(x => x.id === id);
  assert.equal((await save(s, { text: 'kept', _rev: 1 }, 'gone0001')).status, 200, 'unlinked, the account still there');
  assert.equal((await save(s, { text: 'x', _rev: 0 })).status, 200);
  for (const id of ['stud0001', 'gone0001']) {
    assert.equal('gone' in await row(id), false);
    assert.equal((await s.call('/api/admin/user/delete', { method: 'POST', as: 'owner001', body: { id } })).status, 200);
    const got = await read(s, id), put = await save(s, { text: 'written back', _rev: 0 }, id);
    assert.deepEqual([got.status, got.body, put.status, put.body], [404, NOT_FOUND, 404, NOT_FOUND], id);
    assert.equal(fs.existsSync(notesPath(s, 'coachAAA', id)), false, id);
    assert.equal((await row(id)).gone, true);
  }
  // Never had an account: the notes from before the invite are still the trainer's.
  assert.equal((await save(s, { text: 'x', _rev: 0 }, 'never001')).status, 200);
  assert.equal('gone' in await row('never001'), false);
});

test('notes: deleting a student account removes them with TRAINER_MODE off too', async t => {
  const s = await startServer(t, { ...ON, env: {} });
  assert.equal(fs.existsSync(notesPath(s, 'coachBBB', 'stud0001')), true);
  assert.equal((await s.call('/api/admin/user/delete', { method: 'POST', as: 'owner001', body: { id: 'stud0001' } })).status, 200);
  assert.equal(fs.existsSync(notesPath(s, 'coachBBB', 'stud0001')), false);
});

test('deleting an account takes its trainer folder, trainer mode turned off before or not', async t => {
  const s = await startServer(t, ON);
  const post = (p, body) => s.call(p, { method: 'POST', as: 'owner001', body });
  assert.equal((await post('/api/admin/user/trainer', { id: 'coachAAA', on: false })).status, 200);
  assert.equal(fs.existsSync(notesPath(s, 'coachAAA', 'gone0001')), true, 'turning the mode off keeps the folder');
  assert.equal((await post('/api/admin/user/delete', { id: 'coachAAA' })).status, 200);
  assert.equal(fs.existsSync(path.join(s.dir, 'trainers', 'coachAAA')), false);
});

test('notes: removing a student who never joined removes them', async t => {
  const s = await startServer(t, ON);
  await save(s, { text: 'x', _rev: 0 }, 'invited01');
  assert.equal(fs.existsSync(notesPath(s, 'coachAAA', 'invited01')), true);
  assert.equal((await s.call('/api/trainer/students/invited01', { method: 'DELETE', as: 'coachAAA' })).status, 200);
  assert.equal(fs.existsSync(notesPath(s, 'coachAAA', 'invited01')), false);
});

test('phone and inactive show in the list; bad input changes nothing', async t => {
  const s = await startServer(t, ON);
  const listed = async () => (await s.call('/api/trainer/students', { as: 'coachAAA' })).body.students.find(x => x.id === 'stud0001');
  assert.deepEqual([(await listed()).phone, (await listed()).inactive], [null, false]);
  const r = await patch(s, { phone: '  ' + '9'.repeat(40) + '  ', inactive: true });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.student.phone, r.body.student.inactive], ['9'.repeat(30), true]);
  assert.deepEqual(await listed(), r.body.student);
  for (const body of [{ inactive: 'true' }, { inactive: null }, { phone: null }, { phone: {} }, { phone: '1', inactive: 1 }]) {
    assert.equal((await patch(s, body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual(await listed(), r.body.student);
  // One field leaves the other alone; an empty phone removes it.
  assert.deepEqual((await patch(s, { inactive: false })).body.student, { ...r.body.student, inactive: false });
  assert.equal((await patch(s, { phone: '   ' })).body.student.phone, null);
  assert.equal('phone' in JSON.parse(fs.readFileSync(path.join(s.dir, 'trainers', 'coachAAA', 'students', 'stud0001.json'), 'utf8')), false);
  assert.equal((await patch(s, { phone: '123' }, 'invited01')).status, 200);
  assert.deepEqual((await patch(s, { inactive: true }, 'stud0001', 'coachBBB')).body.student.id, 'stud0001', 'their own old record');
  assert.equal((await listed()).inactive, false, "and not this trainer's");
  assert.deepEqual((await patch(s, { inactive: true }, 'invited01', 'coachBBB')).body, NOT_FOUND);
  // Inactive is the trainer's own bookkeeping: the link stays.
  await patch(s, { inactive: true });
  assert.equal(s.db().users.find(u => u.id === 'stud0001').trainerId, 'coachAAA');
  assert.equal((await s.call('/api/trainer/students/stud0001/data', { as: 'coachAAA' })).status, 200);
});

test('whatsapp: saved on the trainer, shown to the student only when set, phone never', async t => {
  const s = await startServer(t, ON);
  const me = (body, as = 'coachAAA') => s.call('/api/trainer/me', body === undefined ? { as } : { method: 'PUT', as, body });
  const mine = async () => (await s.call('/api/student/trainer', { as: 'stud0001' })).body;
  assert.deepEqual((await me()).body, { whatsapp: null });
  assert.deepEqual((await mine()).trainer, { name: 'Coach coachAAA' });
  assert.deepEqual((await me({ whatsapp: '  ' + '8'.repeat(40) })).body, { whatsapp: '8'.repeat(30) });
  assert.deepEqual((await me()).body, { whatsapp: '8'.repeat(30) });
  assert.deepEqual((await mine()).trainer, { name: 'Coach coachAAA', whatsapp: '8'.repeat(30) });
  assert.doesNotMatch(JSON.stringify(await mine()), /90000|phone/);
  for (const body of [{}, { whatsapp: null }, { whatsapp: 5 }]) assert.equal((await me(body)).status, 400, JSON.stringify(body));
  assert.equal((await me(undefined, 'stud0001')).status, 404);
  assert.equal((await me({ whatsapp: '1' }, 'stud0001')).status, 404);
  assert.deepEqual((await me({ whatsapp: ' ' })).body, { whatsapp: null });
  assert.equal('whatsapp' in s.db().users.find(u => u.id === 'coachAAA'), false);
});

test('switching trainer mode off deletes whatsapp with phone', async t => {
  const s = await startServer(t, ON);
  await s.call('/api/trainer/me', { method: 'PUT', as: 'coachAAA', body: { whatsapp: '+55 11 91234-5678' } });
  assert.equal(s.db().users.find(x => x.id === 'coachAAA').whatsapp, '+55 11 91234-5678');
  assert.equal((await s.call('/api/admin/user/trainer', { method: 'POST', as: 'owner001', body: { id: 'coachAAA', on: false } })).status, 200);
  const u = s.db().users.find(x => x.id === 'coachAAA');
  assert.deepEqual(['whatsapp' in u, 'phone' in u], [false, false]);
});

test('without TRAINER_MODE the new paths do not exist', async t => {
  const s = await startServer(t, { ...ON, env: {} });
  for (const [p, method] of [[url(), 'GET'], [url(), 'PUT'], ['/api/trainer/students/stud0001', 'PUT'], ['/api/trainer/me', 'GET'], ['/api/trainer/me', 'PUT']]) {
    assert.equal((await s.call(p, { method, as: 'coachAAA', ...(method === 'PUT' ? { body: {} } : {}) })).status, 404, `${method} ${p}`);
  }
});
