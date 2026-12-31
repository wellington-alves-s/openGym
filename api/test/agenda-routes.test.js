/* The agenda's routes and store with their dependencies stubbed: the notices, the trainer's "today" and the
 * clock, none of which the real server lets a test choose. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agendaKey, agendaRoutes } from '../agenda-routes.js';
import { agendaTrainers, changeAgenda, readAgenda, removeAgendaEverywhere, writeAgenda } from '../agenda-store.js';
import { emptyAgenda } from '../agenda.js';
import { trainerRoutes, trainerStudentKey } from '../trainer-routes.js';
import { writeStudent } from '../trainer-store.js';

const EVERY = [0, 1, 2, 3, 4, 5, 6];
const COACH = { id: 'coachAAA', name: 'Ana', role: 'trainer', trainerStatus: 'approved' };

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-agenda-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function setup(t, now, { sendPush } = {}) {
  t.mock.method(Date, 'now', () => Date.parse(now));
  const DATA = tmp(t);
  const db = { users: [COACH] };
  for (const [id, status, extra] of [['stud0001', 'active'], ['stud0002', 'invited'], ['stud0003', 'active'], ['stud0004', 'active']]) {
    writeStudent(DATA, COACH.id, { id, name: 'Name ' + id, status, ...extra });
    if (status === 'active') db.users.push({ id, role: 'student', trainerId: COACH.id });
  }
  const pushes = [];
  const routes = agendaRoutes({
    DATA, db,
    json: (res, status, body) => Object.assign(res, { status, body }),
    readBody: async req => req.body,
    trainerGuard: () => COACH,
    studentAndTrainer: () => null,
    sendPush: sendPush || (async (to, payload) => { pushes.push([to, payload]); }),
    langOf: () => 'en'
  });
  const call = async (method, url, body) => {
    const req = { method, url, body };
    const key = agendaKey(req, url.split('?')[0]) || `${method} ${url.split('?')[0]}`;
    const res = {};
    await routes[key](req, res);
    return res;
  };
  const put = (id, body) => call('PUT', `/api/trainer/agenda/${id}`, body);
  const mark = (id, on, body) => call('PUT', `/api/trainer/agenda/${id}/on/${on}`, body);
  const del = (id, query = '') => call('DELETE', `/api/trainer/agenda/${id}${query}`);
  return { DATA, db, pushes, call, put, mark, del };
}

const slot = (over = {}) => ({ kind: 'session', studentId: 'stud0001', date: '2027-03-10', time: '10:00', minutes: 60, tz: 'UTC', ...over });
const clashOf = r => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.clash; };

test('one notice for a change to an active student, none for invited, inactive, done or a past edit', async t => {
  const s = setup(t, '2027-03-10T12:00Z');
  const told = () => s.pushes.splice(0);
  const series = slot({ date: '2027-03-01', days: EVERY });

  await s.put('serie0001', series);
  assert.deepEqual(told(), [['stud0001', { title: 'openGym', body: 'Ana changed your schedule', tag: 'agenda', open: '#/agenda' }]]);
  await s.put('serie0001', series);   // the same request again
  assert.equal(readAgenda(s.DATA, COACH.id).entries.length, 1);
  assert.deepEqual(told(), []);

  await s.mark('serie0001', '2027-03-10', { st: 'done' });
  await s.mark('serie0001', '2027-03-09', { st: 'cancelled' });
  await s.put('past00001', slot({ date: '2027-03-02' }));
  await s.put('invited01', slot({ studentId: 'stud0002' }));
  await s.put('mine00001', { kind: 'personal', title: 'Dentist', date: '2027-03-10', time: '18:00', minutes: 30 });
  assert.deepEqual(told(), []);

  await s.mark('serie0001', '2027-03-11', { st: 'cancelled' });
  assert.equal(told().length, 1);
  await s.del('serie0001', '?from=2027-03-12');
  assert.equal(told().length, 1);

  await s.put('later0001', slot({ studentId: 'stud0003', date: '2027-03-20' }));
  assert.equal(told().length, 1);
  writeStudent(s.DATA, COACH.id, { id: 'stud0003', name: 'C', status: 'active', inactive: true });
  await s.del('later0001');
  assert.deepEqual(told(), []);

  // The record still says active, but the account is another trainer's by now.
  await s.put('moved0001', slot({ studentId: 'stud0004', date: '2027-03-20' }));
  assert.equal(told().length, 1);
  s.db.users.find(u => u.id === 'stud0004').trainerId = 'coachBBB';
  await s.del('moved0001');
  assert.deepEqual(told(), []);
});

test('a notice that fails does not fail what is saved', async t => {
  const logged = t.mock.method(console, 'error', () => {});
  const s = setup(t, '2027-03-10T12:00Z', { sendPush: async () => { throw new Error('push down'); } });
  assert.equal((await s.put('entry0001', slot())).status, 200);
  await new Promise(setImmediate);
  assert.equal(logged.mock.callCount(), 1);
  assert.equal(readAgenda(s.DATA, COACH.id).entries.length, 1);
});

test('"today" is the trainer\'s', async t => {
  const s = setup(t, '2027-03-10T01:00Z');   // still the 9th in São Paulo
  const series = over => slot({ date: '2027-03-01', days: EVERY, tz: 'America/Sao_Paulo', ...over });
  await s.put('serie0001', series());
  await s.put('serie0002', series({ time: '14:00' }));

  const utc = await s.put('serie0001', { ...series({ time: '11:00', tz: 'UTC' }), from: '2027-03-09', newId: 'serie0003' });
  assert.deepEqual([utc.status, utc.body.code], [400, 'past']);
  assert.equal((await s.put('serie0001', { ...series({ time: '11:00' }), from: '2027-03-09', newId: 'serie0003' })).status, 200);
  // A delete sends no zone: the stored one counts.
  assert.equal((await s.del('serie0002', '?from=2027-03-09')).status, 200);
  const past = await s.del('serie0001', '?from=2027-03-08');
  assert.deepEqual([past.status, past.body.code], [400, 'past']);
});

test('clash: the saved entry over the coming days, or the one day marked', async t => {
  const s = setup(t, '2027-03-10T12:00Z');
  const personal = { kind: 'personal', title: 'x', date: '2027-03-15', time: '10:30', minutes: 60, tz: 'UTC' };
  assert.equal(clashOf(await s.put('mine00001', personal)), false);
  // The series starts clear of it and runs into it five days on.
  assert.equal(clashOf(await s.put('serie0001', slot({ days: EVERY }))), true);
  assert.equal(clashOf(await s.put('serie0001', { ...slot({ days: EVERY, time: '08:00' }), from: '2027-03-12', newId: 'serie0002' })), false);
  assert.equal(clashOf(await s.put('serie0002', { ...slot({ days: EVERY }), from: '2027-03-13', newId: 'serie0003' })), true);
  // From the first day there is no split: the entry keeps its id and newId never exists.
  assert.equal(clashOf(await s.put('serie0003', { ...slot({ days: EVERY, time: '10:45' }), from: '2027-03-13', newId: 'serie0004' })), true);
  assert.equal(clashOf(await s.mark('serie0003', '2027-03-14', { tz: 'UTC' })), false);
  assert.equal(clashOf(await s.mark('serie0003', '2027-03-14', { date: '2027-03-15', tz: 'UTC' })), true);
  // A past one-off is checked on its own date.
  await s.put('old000001', { ...personal, date: '2027-01-05' });
  assert.equal(clashOf(await s.put('old000002', { ...personal, date: '2027-01-05' })), true);
});

test('the store: only a missing file is empty, and a student leaves every agenda', t => {
  const dir = tmp(t);
  const of = id => path.join(dir, 'trainers', id, 'agenda.json');
  const entry = { id: 'entry0001', kind: 'session', studentId: 'stud0001', date: '2027-03-10', time: '10:00', minutes: 60, ex: {} };
  assert.deepEqual(readAgenda(dir, 'coachAAA'), emptyAgenda());
  assert.deepEqual(readAgenda(dir, '../x'), emptyAgenda());
  assert.deepEqual(agendaTrainers(dir), []);
  removeAgendaEverywhere(dir, 'stud0001');
  changeAgenda(dir, 'coachAAA', () => assert.fail('no file, nothing to change'));
  assert.equal(fs.existsSync(of('coachAAA')), false);

  writeAgenda(dir, 'coachBBB', { ...emptyAgenda(), entries: [entry] });
  writeAgenda(dir, 'coachCCC', { ...emptyAgenda(), entries: [entry] });
  fs.mkdirSync(path.join(dir, 'trainers', 'coachAAA'));
  fs.writeFileSync(of('coachAAA'), '{nope');
  assert.deepEqual(agendaTrainers(dir).sort(), ['coachAAA', 'coachBBB', 'coachCCC']);

  const before = fs.statSync(of('coachBBB')).mtimeMs;
  changeAgenda(dir, 'coachBBB', a => a);
  assert.equal(fs.statSync(of('coachBBB')).mtimeMs, before);

  assert.throws(() => removeAgendaEverywhere(dir, 'stud0001'), /malformed/);
  assert.equal(fs.readFileSync(of('coachAAA'), 'utf8'), '{nope');
  for (const id of ['coachBBB', 'coachCCC']) assert.deepEqual(readAgenda(dir, id).entries, []);
});

// The trainer's own routes over the same DATA, for the notice that follows a link or a pause.
function students(s) {
  const routes = trainerRoutes({
    DATA: s.DATA, db: s.db,
    json: (res, status, body) => Object.assign(res, { status, body }),
    readBody: async req => req.body,
    readSession: req => req.user,
    saveDb: () => {}, audit: () => {},
    billing: { update: () => {} },
    sendPush: async (to, payload) => { s.pushes.push([to, payload]); },
    langOf: () => 'en'
  });
  return async (method, url, body, user = COACH) => {
    const req = { method, url, body, user };
    const res = {};
    await routes[trainerStudentKey(req, url) || `${method} ${url}`](req, res);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    await new Promise(setImmediate);
  };
}

test('lifecycle: one notice on inactivate or trainer unlink with sessions ahead, none otherwise', async t => {
  const s = setup(t, '2027-03-10T12:00Z');
  const call = students(s);
  const put = (id, body) => call('PUT', `/api/trainer/students/${id}`, body);
  const unlink = id => call('POST', `/api/trainer/students/${id}/unlink`);
  const told = () => s.pushes.splice(0).map(([to, p]) => [to, p.body]);
  const one = id => [[id, 'Ana changed your schedule']];
  for (const id of ['stud0001', 'stud0002', 'stud0004']) await s.put('s-' + id, slot({ studentId: id, date: '2027-03-20' }));
  await s.put('today0001', slot({ studentId: 'stud0003' }));   // today only: nothing ahead
  told();

  await put('stud0001', { inactive: true });
  assert.deepEqual(told(), one('stud0001'));
  await put('stud0001', { inactive: true });
  await put('stud0001', { phone: '123' });
  await put('stud0001', { inactive: false });
  await put('stud0003', { inactive: true });
  await put('stud0002', { inactive: true });   // invited
  assert.deepEqual(told(), []);

  await unlink('stud0001');
  assert.deepEqual(told(), one('stud0001'));
  await unlink('stud0001');   // already unlinked
  await unlink('stud0002');   // never joined
  await unlink('stud0003');   // nothing ahead
  assert.deepEqual(told(), []);

  // The record still says active, but the account is another trainer's by now.
  s.db.users.find(u => u.id === 'stud0004').trainerId = 'coachBBB';
  await unlink('stud0004');
  assert.deepEqual(told(), []);
});

test('lifecycle: none when the student leaves, and the cut is on the trainer\'s "today"', async t => {
  const s = setup(t, '2027-03-10T01:00Z');   // still the 9th in São Paulo
  const call = students(s);
  await s.put('serie0001', slot({ date: '2027-03-01', days: EVERY, tz: 'America/Sao_Paulo' }));
  s.pushes.splice(0);
  await call('POST', '/api/student/unlink', {}, s.db.users.find(u => u.id === 'stud0001'));
  assert.deepEqual(s.pushes, []);
  assert.equal(readAgenda(s.DATA, COACH.id).entries[0].cut, '2027-03-09');
});
