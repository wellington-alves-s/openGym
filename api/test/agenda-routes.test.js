/* The agenda's routes and store with their dependencies stubbed: the notices, the trainer's "today" and the
 * clock, none of which the real server lets a test choose. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agendaKey, agendaRoutes, remindAgenda } from '../agenda-routes.js';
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

test('a one-off, or a day moved, into a pause is refused; a series over it, a mark and a cancel are not', async t => {
  const s = setup(t, '2027-03-10T12:00Z');
  await s.put('serie0001', slot({ date: '2027-03-01', days: EVERY }));
  await s.put('entry0001', slot({ date: '2027-03-02' }));
  const saved = readAgenda(s.DATA, COACH.id);
  writeAgenda(s.DATA, COACH.id, { ...saved, pauses: { stud0001: [['2027-03-04', '2027-03-08']] } });
  const before = readAgenda(s.DATA, COACH.id);
  const refused = (r, code = 'paused') => assert.deepEqual([r.status, r.body], [400, { error: code, code }]);

  for (const date of ['2027-03-04', '2027-03-08']) {
    refused(await s.put('entry0002', slot({ date })));
    refused(await s.put('entry0001', slot({ date })));
    refused(await s.mark('serie0001', '2027-03-09', { date }));
    refused(await s.mark('serie0001', '2027-03-09', { date, st: 'done' }));
  }
  assert.deepEqual(readAgenda(s.DATA, COACH.id), before);

  const ok = r => assert.equal(r.status, 200, JSON.stringify(r.body));
  ok(await s.put('entry0002', slot({ date: '2027-03-09' })));
  ok(await s.put('entry0003', slot({ date: '2027-03-05', studentId: 'stud0003' })));
  ok(await s.put('serie0002', slot({ date: '2027-03-02', days: EVERY })));
  ok(await s.mark('serie0001', '2027-03-05', { st: 'done' }));
  ok(await s.mark('serie0001', '2027-03-06', { st: 'cancelled' }));
  ok(await s.mark('serie0001', '2027-03-05', { date: '2027-03-09' }));   // out of it
  // A mark that repeats the day as it is moves nothing.
  ok(await s.mark('serie0001', '2027-03-07', { st: 'missed', date: '2027-03-07', time: '10:00', minutes: 60 }));

  // Booked before the pause, its answer lost: sent again it is still a retry.
  writeAgenda(s.DATA, COACH.id, { ...saved, pauses: { stud0001: [['2027-03-01', '2027-03-08']] } });
  ok(await s.put('entry0001', slot({ date: '2027-03-02' })));

  // Still inactive: that is the reason to give.
  writeStudent(s.DATA, COACH.id, { id: 'stud0001', name: 'A', status: 'active', inactive: true });
  writeAgenda(s.DATA, COACH.id, { ...saved, pauses: { stud0001: [['2027-03-11', null]] } });
  refused(await s.put('entry0004', slot({ date: '2027-03-12' })), 'inactive');
});

test('an edit of an entry deleted elsewhere answers 404 and books nothing', async t => {
  const s = setup(t, '2027-03-10T12:00Z');
  await s.put('entry0001', slot());
  await s.del('entry0001');
  assert.equal((await s.put('entry0001', slot({ time: '11:00', edit: true }))).status, 404);
  assert.deepEqual(readAgenda(s.DATA, COACH.id).entries, []);
  assert.equal((await s.put('entry0001', slot())).status, 200);
});

test('a record that answers for another id, as in a folder that ignores case, books nothing', async t => {
  const s = setup(t, '2027-03-10T12:00Z');
  const folder = path.join(s.DATA, 'trainers', COACH.id, 'students');
  fs.writeFileSync(path.join(folder, 'other0002.json'), fs.readFileSync(path.join(folder, 'stud0002.json')));
  assert.equal((await s.put('entry0001', slot({ studentId: 'other0002' }))).status, 404);
  assert.equal((await s.put('entry0001', slot({ studentId: 'stud0002' }))).status, 200);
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

const EVENING = Date.parse('2027-03-10T21:30:00Z');   // 18:30 in São Paulo

// An agenda with one session tomorrow for each of these, and a run of the reminders over it.
function evening(t, ids = ['stud0001'], { trainerId = COACH.id, ...over } = {}) {
  const s = setup(t, '2027-03-10T12:00Z');
  const entry = (studentId, time = '10:00') => ({ id: `e-${studentId}-${time.slice(0, 2)}`, kind: 'session', studentId, date: '2027-03-11', time, minutes: 60, ex: {} });
  const write = (entries = ids.map(id => entry(id))) =>
    writeAgenda(s.DATA, trainerId, { ...emptyAgenda(), tz: 'America/Sao_Paulo', entries, ...over });
  write();
  const run = async (now = EVENING, sendPush = async (to, payload) => { s.pushes.push([to, payload]); }) => {
    remindAgenda({ DATA: s.DATA, db: s.db, sendPush, langOf: () => 'en', now });
    await new Promise(setImmediate);
    return s.pushes.splice(0);
  };
  return { ...s, entry, write, run, reminded: () => Object.keys(readAgenda(s.DATA, trainerId).reminded) };
}

test('reminder: one push per student for tomorrow, a second run sends nothing', async t => {
  const s = evening(t);
  const cancelled = { ...s.entry('stud0001', '07:00'), ex: { '2027-03-11': { st: 'cancelled' } } };
  s.write([cancelled, s.entry('stud0001', '15:00'), s.entry('stud0001', '09:30')]);
  let onDisk;
  const sent = [];
  await s.run(EVENING + 40000, async (...args) => { onDisk = readAgenda(s.DATA, COACH.id).reminded; sent.push(args); });
  // Kept by the push service until midnight in São Paulo, 5 h 29 min 20 s on: "tomorrow" is wrong after it.
  assert.deepEqual(sent, [['stud0001', { title: 'openGym', body: 'Tomorrow at 09:30: you have an appointment with Ana', tag: 'agenda-reminder', open: '#/agenda' }, undefined, 19760]]);
  assert.deepEqual(onDisk, { stud0001: '2027-03-11' });   // written before anything is sent
  assert.deepEqual(await s.run(), []);
});

test('reminder: nothing outside the window, for an inactive, unlinked or disabled student, or a disabled trainer', async t => {
  const ids = ['stud0001', 'stud0002', 'stud0003', 'stud0004', 'stud0005', 'stud0006'];
  const s = evening(t, ids);
  for (const id of ['stud0005', 'stud0006']) {
    writeStudent(s.DATA, COACH.id, { id, name: id, status: 'active' });
    s.db.users.push({ id, role: 'student', trainerId: COACH.id });
  }
  // stud0002 is invited. No pause in the agenda for the inactive one: the record alone holds it back.
  writeStudent(s.DATA, COACH.id, { id: 'stud0003', name: 'C', status: 'active', inactive: true });
  writeStudent(s.DATA, COACH.id, { id: 'stud0004', name: 'D', status: 'unlinked' });
  s.db.users.find(u => u.id === 'stud0005').disabled = true;
  s.db.users.find(u => u.id === 'stud0006').trainerId = 'coachBBB';

  for (const now of ['2027-03-10T20:59:00Z', '2027-03-11T00:00:00Z']) assert.deepEqual(await s.run(Date.parse(now)), []);
  s.db.users[0] = { ...COACH, disabled: true };
  assert.deepEqual(await s.run(), []);
  s.db.users[0] = { ...COACH, trainerStatus: 'pending' };
  assert.deepEqual(await s.run(), []);
  assert.deepEqual(s.reminded(), []);

  s.db.users[0] = COACH;
  assert.deepEqual((await s.run()).map(([to]) => to), ['stud0001']);
  assert.deepEqual(s.reminded(), ['stud0001']);
});

test('reminder: a damaged agenda of one trainer does not stop the next', async t => {
  const logged = t.mock.method(console, 'error', () => {});
  const s = evening(t, ['stud0001', 'stud0003'], { trainerId: 'coachBBB' });
  s.db.users.push({ ...COACH, id: 'coachBBB', name: 'Bia' });
  for (const u of s.db.users) if (u.role === 'student') u.trainerId = 'coachBBB';
  for (const id of ['stud0001', 'stud0003']) writeStudent(s.DATA, 'coachBBB', { id, name: 'Name ' + id, status: 'active' });
  fs.mkdirSync(path.join(s.DATA, 'trainers', COACH.id), { recursive: true });
  fs.writeFileSync(path.join(s.DATA, 'trainers', COACH.id, 'agenda.json'), '{nope');

  const sent = [];
  await s.run(EVENING, async to => { sent.push(to); throw new Error('push down'); });
  assert.deepEqual(sent, ['stud0001', 'stud0003']);   // nor does a send that fails
  assert.equal(logged.mock.callCount(), 3);
  const log = logged.mock.calls.map(c => c.arguments.join(' ')).join('\n');
  assert.doesNotMatch(log, /Name |agenda\.json/);
  assert.match(log, /could not remind the students of coachAAA Error/);
  assert.equal(fs.readFileSync(path.join(s.DATA, 'trainers', COACH.id, 'agenda.json'), 'utf8'), '{nope');
});
