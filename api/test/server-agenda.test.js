/* The trainer's agenda, against the real server. It runs on the real clock, so every date comes from today. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './trainer-harness.mjs';
import { addDays } from '../agenda.js';

const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
const coach = (id, trainerStatus = 'approved') => user(id, 'Coach ' + id, { role: 'trainer', trainerStatus });
const student = (id, extra = {}) => user(id, 'Student ' + id, { role: 'student', trainerId: 'coachAAA', ...extra });
const SHARED = { consent: { assessments: true, text: 5 } };
const USERS = [
  user('owner001', 'Owner', { admin: true, owner: true }),
  coach('coachAAA'), coach('coachBBB'), coach('pending1', 'pending'),
  student('stud0001', SHARED), student('stud0002'), student('stud0003', SHARED),
  student('stud0004', { trainerId: undefined }), student('stud0005', { trainerId: 'coachBBB' }),
  user('stud9999', 'Alone', { role: 'student' })
];
const record = (id, status, extra = {}) =>
  [`trainers/coachAAA/students/${id}.json`, JSON.stringify({ id, name: 'Name ' + id, status, created: 1, linkedAt: status === 'invited' ? null : 1, _rev: 1, ...extra })];
const RECORDS = Object.fromEntries([
  record('stud0001', 'active'), record('stud0002', 'active'), record('stud0003', 'active', { inactive: true }),
  record('stud0004', 'unlinked'), record('stud0005', 'active'), record('invit001', 'invited')
]);
const ON = { env: { TRAINER_MODE: '1' }, users: USERS, files: RECORDS };

const today = new Date().toISOString().slice(0, 10);
const day = n => addDays(today, n);
const EVERY = [0, 1, 2, 3, 4, 5, 6];
const A = '/api/trainer/agenda';
const slot = (over = {}) => ({ kind: 'session', studentId: 'stud0001', date: today, time: '10:00', minutes: 60, tz: 'UTC', ...over });
const personal = (title, over = {}) => ({ kind: 'personal', title, date: today, time: '10:30', minutes: 60, tz: 'UTC', ...over });

// Every agenda answer is no-store, so every call checks it.
async function send(s, method, url, body, as = 'coachAAA') {
  const r = await s.call(url, { method, body, as });
  assert.equal(r.headers.get('cache-control'), 'no-store', `${method} ${url}`);
  return r;
}
const put = (s, id, body, as) => send(s, 'PUT', `${A}/${id}`, body, as);
const mark = (s, id, on, body, as) => send(s, 'PUT', `${A}/${id}/on/${on}`, { tz: 'UTC', ...body }, as);
const del = (s, id, query = '', as) => send(s, 'DELETE', `${A}/${id}${query}`, undefined, as);
const list = (s, from = today, to = day(6), as) => send(s, 'GET', `${A}?from=${from}&to=${to}`, undefined, as);
const mine = (s, as) => send(s, 'GET', '/api/student/agenda', undefined, as);
const ok = (r, clash = false) => assert.deepEqual([r.status, r.body], [200, { ok: true, clash }]);
const refused = (r, code, what) => assert.deepEqual([r.status, r.body.code], [400, code], what);

const file = (s, trainer = 'coachAAA') => path.join(s.dir, 'trainers', trainer, 'agenda.json');
const raw = s => fs.readFileSync(file(s), 'utf8');
function seed(s, p, value) {
  const at = path.join(s.dir, p);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, typeof value === 'string' ? value : JSON.stringify(value));
}
const series = (id, studentId, date) => ({ id, kind: 'session', studentId, date, time: '10:00', minutes: 60, days: EVERY, ex: {} });

test('agenda: book, list, mark, end', async t => {
  const s = await startServer(t, ON);
  const first = await list(s);
  assert.deepEqual([first.status, first.body], [200, { items: [], due: [] }]);
  ok(await put(s, 'serie0001', slot({ days: EVERY })));
  ok(await put(s, 'personal01', personal('Dentist')), true);
  const listed = (await list(s)).body.items;
  assert.equal(listed.length, 8);
  assert.deepEqual(listed.slice(0, 2).map(i => [i.id, i.name, i.clash]), [['serie0001', 'Name stud0001', true], ['personal01', '', true]]);

  ok(await mark(s, 'serie0001', today, { st: 'done' }), true);
  ok(await mark(s, 'serie0001', day(1), { time: '15:00' }), false);
  assert.deepEqual((await list(s, today, day(1))).body.items.map(i => [i.id, i.on, i.time, i.st]),
    [['serie0001', today, '10:00', 'done'], ['personal01', today, '10:30', null], ['serie0001', day(1), '15:00', null]]);
  assert.equal((await mark(s, 'nothing001', today, { st: 'done' })).status, 404);

  assert.deepEqual((await del(s, 'serie0001', `?from=${day(1)}`)).body, { ok: true });
  assert.deepEqual((await del(s, 'personal01')).body, { ok: true });
  assert.deepEqual((await list(s)).body.items.map(i => [i.id, i.date]), [['serie0001', today]]);

  refused(await del(s, 'serie0001'), 'series');
  refused(await del(s, 'serie0001', '?from='), 'bad-from');
  refused(await put(s, 'serie0002', slot({ time: '25:00' })), 'bad-time');
  refused(await list(s, today, 'x'), 'bad-date');
  refused(await send(s, 'GET', A), 'bad-date');
  refused(await list(s, today, day(-1)), 'bad-range');
  refused(await list(s, today, day(62)), 'bad-range');
  assert.equal((await list(s, today, day(61))).status, 200);
});

test('agenda: another trainer, a student, a hostile id and TRAINER_MODE off get 404; a pending trainer 403', async t => {
  const s = await startServer(t, ON);
  ok(await put(s, 'serie0001', slot({ days: EVERY })));
  const before = raw(s);

  assert.equal((await put(s, 'serie0001', slot({ days: EVERY, time: '11:00' }), 'coachBBB')).status, 404);
  assert.equal((await mark(s, 'serie0001', today, { st: 'done' }, 'coachBBB')).status, 404);
  assert.deepEqual((await list(s, today, day(1), 'coachBBB')).body, { items: [], due: [] });
  // Deleting what is not in the caller's own file is already done, and touches nobody's.
  assert.equal((await del(s, 'serie0001', `?from=${today}`, 'coachBBB')).status, 200);
  assert.equal(fs.existsSync(file(s, 'coachBBB')), false);

  const all = as => [list(s, today, day(1), as), put(s, 'serie0001', slot(), as), mark(s, 'serie0001', today, {}, as), del(s, 'serie0001', '', as)];
  assert.deepEqual((await Promise.all(all('stud0001'))).map(r => r.status), [404, 404, 404, 404]);
  assert.deepEqual((await Promise.all(all('pending1'))).map(r => r.status), [403, 403, 403, 403]);
  assert.deepEqual((await Promise.all(all(null))).map(r => r.status), [401, 401, 401, 401]);

  for (const id of ['short', '..%2F..', 'a.b.c.d.e.f']) {
    assert.equal((await put(s, id, slot())).status, 404, id);
    assert.equal((await mark(s, id, today, { st: 'done' })).status, 404, id);
    assert.equal((await del(s, id)).status, 404, id);
  }
  for (const on of ['__proto__', 'constructor', '..%2F..']) assert.equal((await mark(s, 'serie0001', on, { st: 'done' })).status, 404, on);
  for (const studentId of ['__proto__', 'constructor', '../stud0001']) assert.equal((await put(s, 'other0001', slot({ studentId }))).status < 500, true, studentId);
  assert.equal((await put(s, 'other0001', slot({ studentId: '__proto__' }))).status, 404);
  refused(await put(s, 'other0001', slot({ studentId: '../stud0001' })), 'bad-student');
  assert.equal(raw(s), before);

  const off = await startServer(t, { users: USERS, files: RECORDS });
  const gone = [list(off), put(off, 'serie0001', slot()), mark(off, 'serie0001', today, {}), del(off, 'serie0001'), mine(off, 'stud0001')];
  assert.deepEqual((await Promise.all(gone)).map(r => r.status), [404, 404, 404, 404, 404]);
});

test('agenda: unknown, unlinked and inactive students are refused', async t => {
  const s = await startServer(t, ON);
  // stud0005's record is still active here, but the account is another trainer's by now.
  for (const studentId of ['nobody001', 'stud0005']) assert.equal((await put(s, 'entry0001', slot({ studentId }))).status, 404, studentId);
  refused(await put(s, 'entry0001', slot({ studentId: 'stud0004' })), 'unlinked');
  refused(await put(s, 'entry0001', slot({ studentId: 'stud0003', kind: 'assessment' })), 'inactive');
  assert.equal(fs.existsSync(file(s)), false);
  ok(await put(s, 'entry0001', slot({ studentId: 'invit001' })));

  for (const [studentId, code] of [['stud0004', 'unlinked'], ['stud0003', 'inactive']]) {
    seed(s, 'trainers/coachAAA/agenda.json', { entries: [series('serie0004', studentId, day(-14))], pauses: {}, tz: 'UTC', reminded: {} });
    const before = raw(s);
    refused(await put(s, 'serie0004', { ...slot({ studentId, days: EVERY, time: '11:00' }), from: today, newId: 'serie0005' }), code);
    refused(await mark(s, 'serie0004', today, { time: '11:00' }), code);
    refused(await mark(s, 'serie0004', today, { date: day(1) }), code);
    refused(await mark(s, 'serie0004', today, { minutes: 30 }), code);
    assert.equal(raw(s), before);
    ok(await mark(s, 'serie0004', day(-7), { st: 'done' }));
    ok(await mark(s, 'serie0004', today, { st: 'cancelled' }));
    assert.equal((await list(s, day(-7), day(-7))).body.items[0].name, 'Name ' + studentId);
    assert.equal((await del(s, 'serie0004', `?from=${day(1)}`)).status, 200);
  }

  // A split whose answer was lost, sent again after the link ended.
  seed(s, 'trainers/coachAAA/agenda.json', { entries: [series('serie0001', 'stud0001', day(-14))], pauses: {}, tz: 'UTC', reminded: {} });
  const split = { ...slot({ days: EVERY, time: '11:00' }), from: today, newId: 'serie0009' };
  ok(await put(s, 'serie0001', split));
  seed(s, ...record('stud0001', 'unlinked'));
  ok(await put(s, 'serie0001', split));
});

test('agenda: the student gets only their own, field by field', async t => {
  const s = await startServer(t, ON);
  await put(s, 'mine00001', slot());
  await mark(s, 'mine00001', today, { st: 'done' });
  await put(s, 'mine00002', slot({ date: day(2), kind: 'assessment' }));
  await mark(s, 'mine00002', day(2), { st: 'cancelled' });
  await put(s, 'theirs001', slot({ studentId: 'stud0002', time: '14:00' }));
  await put(s, 'personal01', personal('SECRET'));
  await put(s, 'far000001', slot({ date: day(61) }));

  const r = await mine(s, 'stud0001');
  assert.deepEqual([r.status, r.body], [200, {
    trainer: { name: 'Coach coachAAA' },
    items: [
      { date: today, time: '10:00', minutes: 60, kind: 'session', cancelled: false },
      { date: day(2), time: '10:00', minutes: 60, kind: 'assessment', cancelled: true }
    ]
  }]);
  for (const secret of ['SECRET', 'stud0002', 'done']) assert.equal(JSON.stringify(r.body).includes(secret), false, secret);
  assert.equal((await mine(s, 'stud9999')).status, 404);
  assert.equal((await mine(s, 'coachAAA')).status, 404);
  assert.equal((await mine(s, null)).status, 401);
});

test('agenda: a damaged file is a 500 and is not written over', async t => {
  const s = await startServer(t, ON);
  for (const damaged of ['{nope', '{"entries":[1],"pauses":{},"reminded":{}}', '{"entries":[]}']) {
    seed(s, 'trainers/coachAAA/agenda.json', damaged);
    const calls = [list(s), put(s, 'entry0001', slot()), mark(s, 'entry0001', today, { st: 'done' }), del(s, 'entry0001'), mine(s, 'stud0001')];
    assert.deepEqual((await Promise.all(calls)).map(r => r.status), [500, 500, 500, 500, 500], damaged);
    assert.equal(raw(s), damaged);
  }
});

test('agenda: the assessment hint needs the share and goes once booked', async t => {
  const s = await startServer(t, ON);
  const sheet = (studentId, id, over = {}) => seed(s, `assessments/${studentId}/${id}.json`,
    { id, trainerId: 'coachAAA', date: day(-30), profile: {}, values: {}, nextDate: day(5), concludedAt: 1, _rev: 1, ...over });
  const due = async () => (await list(s)).body.due;

  sheet('stud0001', 'sheet0001');
  sheet('stud0002', 'sheet0002');   // no share
  sheet('stud0003', 'sheet0003');   // inactive
  sheet('stud0005', 'sheet0005');   // another trainer's account by now
  sheet('stud0001', 'sheet0006', { date: day(-1), nextDate: day(2), trainerId: 'coachBBB' });
  sheet('stud0001', 'sheet0007', { date: day(-1), nextDate: day(3), concludedAt: null });
  assert.deepEqual(await due(), [{ studentId: 'stud0001', date: day(5), name: 'Name stud0001' }]);
  // The latest concluded one of this trainer decides, even when it asks for nothing.
  sheet('stud0001', 'sheet0008', { date: day(-2), nextDate: null });
  assert.deepEqual(await due(), []);
  fs.rmSync(path.join(s.dir, 'assessments', 'stud0001', 'sheet0008.json'));

  ok(await put(s, 'entry0001', slot({ kind: 'assessment', date: day(5) })));
  assert.deepEqual(await due(), []);

  // A damaged assessment costs that student's hint, not the agenda.
  seed(s, 'assessments/stud0001/sheet0001.json', '{nope');
  const r = await list(s);
  assert.deepEqual([r.status, r.body.items.length, r.body.due], [200, 1, []]);
  assert.equal(s.log().includes('sheet0001'), false);
});
