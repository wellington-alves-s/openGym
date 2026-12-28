/* The food diary's routes and files: what the student writes (linked or not), what their trainer reads
   under consent, and what deleting the account takes with it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './trainer-harness.mjs';

const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
const coach = id => user(id, 'Coach ' + id, { role: 'trainer', trainerStatus: 'approved' });
const student = (id, trainerId) => user(id, id, { role: 'student', ...(trainerId ? { trainerId } : {}) });
const USERS = [
  user('owner001', 'Owner', { admin: true, owner: true }),
  coach('trainer01'), coach('trainer02'),
  student('student01', 'trainer01'), student('student02', 'trainer01'), student('student03', 'trainer01'),
  student('student04', 'trainer02'), student('student05'),   // another trainer's, and one with none
  user('plain001', 'Plain')
];
const DAY = 86400000;
const LINKED = Date.UTC(2026, 2, 10, 12);   // from = 2026-03-10
const rec = (t, id, status) => ({ [`trainers/${t}/students/${id}.json`]: JSON.stringify({ id, name: id, status, created: 1, linkedAt: status === 'invited' ? undefined : LINKED, _rev: 1 }) });
const files = {
  ...rec('trainer01', 'student01', 'active'),
  ...rec('trainer01', 'student02', 'invited'),
  ...rec('trainer01', 'student03', 'unlinked'),
  ...rec('trainer02', 'student04', 'active')
};
const ON = { env: { TRAINER_MODE: '1' }, users: USERS, files };
const NOT_FOUND = { error: 'not found' };
const MINE = '/api/student/diary';
const theirs = (month, id = 'student01') => `/api/trainer/students/${id}/diary/${month}`;

const dayAgo = n => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
const TODAY = dayAgo(0), MONTH = TODAY.slice(0, 7);
const OLD = dayAgo(70), OLD_MONTH = OLD.slice(0, 7);   // always another month than today's
const item = (name = 'bread') => ({ food: 'taco-1', name, unit: 'g', amount: 50, per100: { kcal: 100, p: 1, c: 2, f: 3, fib: 0 } });
const entry = (extra = {}) => ({ name: 'Breakfast', time: '07:00', skipped: false, asPlanned: true, items: [item()], note: '', ...extra });
const meal = (extra = {}) => ({ kind: 'meal', date: TODAY, slot: 'breakfast', at: Date.now(), entry: entry(), ...extra });
const menu = { id: 'm1', name: 'Training', meals: [{ id: 'b1', name: 'Breakfast', time: '07:00', note: '', items: [item()] }] };
const REF = '1:2:m1';
const dayPlan = (extra = {}) => ({ kind: 'day', date: TODAY, at: Date.now(), ref: REF, menu, ...extra });
const food = id => ({ id, name: 'Food ' + id, unit: 'g', per100: { kcal: 100, p: 1, c: 2, f: 3, fib: 0 } });

const at = (s, p) => path.join(s.dir, p);
const bytes = (s, p) => fs.readFileSync(at(s, p), 'utf8');
// The audit lines of a trainer reading a diary; no file means nothing was audited.
const reads = s => (fs.existsSync(at(s, 'audit.log')) ? bytes(s, 'audit.log') : '').split('\n').filter(l => l.includes('"student.diary"')).map(l => JSON.parse(l));
const fileOf = (month, id = 'student01') => `diary/${id}/${month}.json`;
const get = (s, p, as = 'student01') => s.call(p, { as });
const send = (s, changes, as = 'student01') => s.call(MINE, { method: 'PUT', body: { changes }, as });
const got = r => [r.status, r.body.code];
const oks = r => r.body.results.map(x => (x.ok ? 'ok' : x.code));

test('the student writes meals, a menu, a food and its measures, and reads them back', async t => {
  const s = await startServer(t, ON);
  assert.deepEqual((await get(s, MINE)).body, { months: [], foods: { foods: {}, measures: {} } });
  assert.deepEqual((await get(s, `${MINE}/${MONTH}`)).body, { days: {}, plans: {} });
  const now = Date.now();
  const r = await send(s, [
    meal({ at: now }), dayPlan({ at: now }), meal({ date: OLD, at: now }),
    { kind: 'food', id: 'f1', at: now, food: food('f1') },
    { kind: 'measures', food: 'f1', at: now, list: [{ name: 'spoon', grams: 25 }] }
  ]);
  assert.deepEqual([r.status, r.body], [200, { results: Array(5).fill({ ok: true, at: now }) }]);
  assert.ok(fs.existsSync(at(s, fileOf(MONTH))));

  const month = await get(s, `${MINE}/${MONTH}`);
  assert.equal(month.headers.get('cache-control'), 'no-store');
  assert.deepEqual(month.body, { days: { [TODAY]: { meals: { breakfast: { at: now, ...entry() } }, plan: { at: now, ref: REF } } }, plans: { [REF]: menu } });
  assert.deepEqual((await get(s, MINE)).body, {
    months: [OLD_MONTH, MONTH],
    foods: { foods: { f1: { at: now, food: food('f1') } }, measures: { f1: { at: now, list: [{ name: 'spoon', grams: 25 }] } } }
  });

  // an older edit changes nothing and says which one is kept
  const before = bytes(s, fileOf(MONTH));
  const late = await send(s, [meal({ at: now - 1, entry: entry({ note: 'late' }) })]);
  assert.deepEqual(late.body, { results: [{ ok: true, at: now, stale: true }] });
  assert.equal(bytes(s, fileOf(MONTH)), before);

  for (const bad of ['2026-1', '..%2f..', 'foods', '']) assert.equal((await get(s, `${MINE}/${bad}`)).status, 404, bad);
});

test('a student with no trainer keeps a diary; no role is 404 and no session 401', async t => {
  const s = await startServer(t, ON);
  assert.deepEqual(oks(await send(s, [meal()], 'student05')), ['ok']);
  assert.ok((await get(s, `${MINE}/${MONTH}`, 'student05')).body.days[TODAY]);
  assert.deepEqual((await get(s, MINE, 'student05')).body.months, [MONTH]);

  const calls = [[MINE], [`${MINE}/${MONTH}`], [MINE, { method: 'PUT', body: { changes: [meal()] } }]];
  for (const [p, opts] of calls) {
    assert.equal((await s.call(p, opts)).status, 401, p);
    for (const as of ['plain001', 'trainer01', 'owner001']) {
      const r = await s.call(p, { ...opts, as });
      assert.deepEqual([r.status, r.body], [404, NOT_FOUND], `${p} as ${as}`);
    }
  }
  assert.deepEqual(fs.readdirSync(at(s, 'diary')), ['student05']);
});

test('a refused change does not stop the others in the same send', async t => {
  const s = await startServer(t, ON);
  assert.deepEqual(oks(await send(s, [meal(), meal({ slot: '' }), meal({ slot: 'lunch' }), null, meal({ date: '2000-01-01' })])),
    ['ok', 'bad-slot', 'ok', 'bad-change', 'bad-date']);
  const many = Array.from({ length: 19 }, (_, i) => meal({ slot: 'extra' + i }));
  assert.deepEqual(oks(await send(s, [...many.slice(0, 18), many[18], meal({ date: OLD })])),
    [...Array(18).fill('ok'), 'too-many-meals', 'ok']);
  assert.equal(Object.keys((await get(s, `${MINE}/${MONTH}`)).body.days[TODAY].meals).length, 20);
});

test('limits of one send and of a month file', async t => {
  // a month already close to 4 MB: a menu one of its days uses, padded
  const full = JSON.stringify({ days: { [TODAY]: { plan: { at: 1, ref: REF }, meals: {} } }, plans: { [REF]: { ...menu, pad: 'x'.repeat(4194000) } } });
  const s = await startServer(t, { ...ON, files: { ...files, [fileOf(MONTH)]: full } });
  assert.deepEqual(got(await send(s, 'x')), [400, 'too-many-changes']);
  assert.deepEqual(got(await send(s, undefined)), [400, 'too-many-changes']);
  assert.deepEqual(got(await send(s, Array(101).fill(meal()))), [400, 'too-many-changes']);
  assert.deepEqual(got(await send(s, ['x'.repeat(1048576)])), [413, 'too-big']);
  assert.equal(bytes(s, fileOf(MONTH)), full);

  const r = await send(s, [meal(), meal({ slot: '' }), meal({ date: OLD }), { kind: 'food', id: 'f1', at: Date.now(), food: food('f1') }]);
  assert.deepEqual([r.status, oks(r)], [200, ['month-full', 'bad-slot', 'ok', 'ok']]);
  assert.equal(bytes(s, fileOf(MONTH)), full);
  assert.ok(JSON.parse(bytes(s, fileOf(OLD_MONTH))).days[OLD]);
  assert.ok((await get(s, MINE)).body.foods.foods.f1);
});

// Written straight to disk: what the trainer reads has no date window, the link day does.
const seededMonth = JSON.stringify({
  days: {
    '2026-03-09': { meals: { breakfast: { at: 1, ...entry({ name: 'Before' }) } } },
    '2026-03-10': { plan: { at: 1, ref: REF }, meals: { breakfast: { at: 1, ...entry({ note: 'private note' }) } } }
  },
  plans: { [REF]: menu }
});

test('the trainer reads the diary only with consent 3, from the link day, without notes', async t => {
  const s = await startServer(t, { ...ON, files: { ...files, [fileOf('2026-03')]: seededMonth } });
  const read = () => get(s, theirs('2026-03'), 'trainer01');
  const consent = async text => assert.equal((await s.call('/api/student/consent', { method: 'PUT', as: 'student01', body: { measures: true, photos: true, diet: true, ...(text ? { text } : {}) } })).status, 200);
  assert.deepEqual((await read()).body, { shared: false });
  await consent(2);
  assert.deepEqual((await read()).body, { shared: false });
  assert.deepEqual(reads(s), []);   // nothing was served
  await consent(3);
  const r = await read();
  assert.deepEqual([r.status, r.headers.get('cache-control')], [200, 'no-store']);
  assert.deepEqual([r.body.shared, r.body.from, Object.keys(r.body.days), Object.keys(r.body.plans)], [true, '2026-03-10', ['2026-03-10'], [REF]]);
  assert.equal(r.body.days['2026-03-10'].meals.breakfast.items[0].name, 'bread');
  const raw = JSON.stringify(r.body);
  assert.ok(!raw.includes('private note') && !raw.includes('Before'), raw);
  // one line, saying who read whose diary and nothing of what or when in it
  const [{ id, ts, ...line }, ...more] = reads(s);
  assert.deepEqual([line, more], [{ ev: 'student.diary', ok: true, uid: 'trainer01', name: 'Coach trainer01', tgt: 'student01', tname: 'student01' }, []]);
  assert.deepEqual((await get(s, theirs('2026-04'), 'trainer01')).body, { shared: true, tracking: false, from: '2026-03-10', days: {}, plans: {} });
});

test('water goes to the month file, adjustments to the foods, and both are read back', async t => {
  const s = await startServer(t, ON);
  const now = Date.now();
  const adjust = { kind: 'goal', id: 'm1', at: now, name: 'Training', goal: { kcal: 1800 }, base: { kcal: 2000 } };
  assert.deepEqual(oks(await send(s, [{ kind: 'water', date: TODAY, at: now, ml: 700 }])), ['ok']);
  assert.deepEqual(fs.readdirSync(at(s, 'diary/student01')), [`${MONTH}.json`]);
  assert.deepEqual(oks(await send(s, [adjust, { ...adjust, id: 'm2', goal: { kcal: -1 } }])), ['ok', 'bad-goal']);
  assert.deepEqual((await get(s, `${MINE}/${MONTH}`)).body.days, { [TODAY]: { meals: {}, water: { at: now, ml: 700 } } });
  assert.deepEqual((await get(s, MINE)).body.foods.goals, { m1: { at: now, name: 'Training', goal: { kcal: 1800 }, base: { kcal: 2000 } } });
});

test('water and the goal of a day wait for consent 4; the prescribed goal goes with 3', async t => {
  const goaled = { ...menu, goal: { kcal: 2000 } };
  const seeded = JSON.stringify({
    days: {
      '2026-03-10': { plan: { at: 1, ref: REF, goal: { kcal: 1800 } }, water: { at: 1, ml: 700 }, meals: { breakfast: { at: 1, ...entry() } } },
      '2026-03-11': { water: { at: 1, ml: 900 }, meals: {} }
    },
    plans: { [REF]: goaled }
  });
  const own = JSON.stringify({ foods: {}, measures: {}, goals: { m1: { at: 1, name: 'SECRETNAME', goal: { kcal: 1800 }, base: { kcal: 2222 } } } });
  const users = USERS.map(u => (u.id === 'student01' ? { ...u, consent: { diet: true, text: 3 } } : u));
  const s = await startServer(t, { ...ON, users, files: { ...files, [fileOf('2026-03')]: seeded, [fileOf('foods')]: own } });
  const read = async () => (await get(s, theirs('2026-03'), 'trainer01')).body;
  const three = await read();
  assert.deepEqual([three.shared, three.tracking, Object.keys(three.days), three.plans[REF].goal], [true, false, ['2026-03-10'], { kcal: 2000 }]);
  assert.deepEqual(three.days['2026-03-10'].plan, { at: 1, ref: REF });
  assert.equal(three.days['2026-03-10'].water, undefined);
  assert.equal((await s.call('/api/student/consent', { method: 'PUT', as: 'student01', body: { measures: false, photos: false, diet: true, text: 4 } })).status, 200);
  const four = await read();
  assert.deepEqual([four.tracking, Object.keys(four.days)], [true, ['2026-03-10', '2026-03-11']]);
  assert.deepEqual([four.days['2026-03-10'].plan.goal, four.days['2026-03-10'].water], [{ kcal: 1800 }, { at: 1, ml: 700 }]);
  assert.doesNotMatch(JSON.stringify([three, four]), /SECRETNAME|2222|"goals"|"base"/);
});

test('nobody else gets another student\'s diary', async t => {
  const users = USERS.map(u => (u.role === 'student' ? { ...u, consent: { diet: true, text: 3 } } : u));
  const s = await startServer(t, { ...ON, users, files: { ...files, [fileOf('2026-03')]: seededMonth } });
  const refuses = async (p, as, status, code) => {
    const r = await s.call(p, { as });
    assert.equal(r.status, status, `${p} as ${as}`);
    if (status === 404) assert.deepEqual(r.body, NOT_FOUND, `${p} as ${as}`);
    if (code) assert.equal(r.body.code, code, `${p} as ${as}`);
    assert.ok(!JSON.stringify(r.body).includes('bread'), `${p} as ${as}`);
  };
  const p = theirs('2026-03');
  await refuses(p, undefined, 401);
  await refuses(p, 'student01', 404);
  await refuses(p, 'trainer02', 404);
  await refuses(theirs('2026-03', 'student04'), 'trainer01', 404);
  await refuses(theirs('2026-03', 'student05'), 'trainer01', 404);
  for (const id of ['..%2f..', 'nobody999', 'a', '']) await refuses(theirs('2026-03', id), 'trainer01', 404);
  await refuses(theirs('2026-03', 'student02'), 'trainer01', 400, 'not-linked');
  await refuses(theirs('2026-03', 'student03'), 'trainer01', 400, 'not-linked');
  await refuses(theirs('..%2f..'), 'trainer01', 404);
});

test('a damaged file is a 500 and is never written over', async t => {
  const users = USERS.map(u => (u.id === 'student01' ? { ...u, consent: { diet: true, text: 3 } } : u));
  for (const bad of ['{"days":', '{"x":1}', 'null', '{"foods":{},"measures":{},"goals":[]}']) {
    const s = await startServer(t, { ...ON, users, files: { ...files, [fileOf(MONTH)]: bad } });
    assert.equal((await get(s, `${MINE}/${MONTH}`)).status, 500, bad);
    assert.equal((await get(s, theirs(MONTH), 'trainer01')).status, 500, bad);
    // the healthy month and the food of the same send are not written either
    assert.equal((await send(s, [meal({ date: OLD }), meal(), { kind: 'food', id: 'f1', at: 1, food: food('f1') }])).status, 500, bad);
    assert.equal(bytes(s, fileOf(MONTH)), bad);
    assert.deepEqual(fs.readdirSync(at(s, 'diary/student01')), [`${MONTH}.json`]);

    const f = await startServer(t, { ...ON, files: { ...files, [fileOf('foods')]: bad } });
    assert.equal((await get(f, MINE)).status, 500, bad);
    assert.equal((await send(f, [meal(), { kind: 'food', id: 'f1', at: 1, food: food('f1') }])).status, 500, bad);
    assert.equal(bytes(f, fileOf('foods')), bad);
    assert.deepEqual(fs.readdirSync(at(f, 'diary/student01')), ['foods.json']);
  }
});

test('deleting the account removes the diary, with TRAINER_MODE on or off; unlinking keeps it', async t => {
  for (const env of [ON.env, {}]) {
    const s = await startServer(t, { ...ON, env, files: { ...files, [fileOf(MONTH)]: seededMonth, [fileOf('foods')]: '{}', [fileOf(MONTH, 'student05')]: seededMonth } });
    if (env.TRAINER_MODE) {
      assert.equal((await s.call('/api/student/unlink', { method: 'POST', as: 'student01' })).status, 200);
      assert.ok(fs.existsSync(at(s, fileOf(MONTH))));
    }
    assert.equal((await s.call('/api/admin/user/delete', { method: 'POST', body: { id: 'student01' }, as: 'owner001' })).status, 200);
    assert.deepEqual(fs.readdirSync(at(s, 'diary')), ['student05']);
  }
});

test('with trainer mode off none of the routes exists and the files stay', async t => {
  const s = await startServer(t, { users: USERS, files: { ...files, [fileOf(MONTH)]: seededMonth } });
  for (const [p, opts] of [
    [MINE, { as: 'student01' }], [`${MINE}/${MONTH}`, { as: 'student01' }],
    [MINE, { method: 'PUT', body: { changes: [meal()] }, as: 'student01' }], [theirs(MONTH), { as: 'trainer01' }]
  ]) {
    const r = await s.call(p, opts);
    assert.deepEqual([r.status, r.body], [404, NOT_FOUND], p);
  }
  assert.equal(bytes(s, fileOf(MONTH)), seededMonth);
});

test('nothing of the diary reaches the audit or the server log', async t => {
  const users = USERS.map(u => (u.id === 'student01' ? { ...u, consent: { diet: true, text: 3 } } : u));
  const s = await startServer(t, { ...ON, users });
  const secret = entry({ items: [item('SECRETFOOD')], note: 'private note' });
  assert.deepEqual(oks(await send(s, [meal({ entry: secret }), meal({ slot: 'lunch', entry: { ...secret, skipped: 'SECRETFOOD' } }),
    { kind: 'water', date: TODAY, at: 1, ml: 4321 }, { kind: 'goal', id: 'm1', at: 1, name: 'SECRETGOAL', goal: { kcal: 1234 }, base: {} }])), ['ok', 'bad-meal', 'ok', 'ok']);
  assert.equal((await get(s, theirs(MONTH), 'trainer01')).status, 200);
  assert.equal(reads(s).length, 1);
  assert.equal((await get(s, theirs(MONTH), 'trainer02')).status, 404);   // audited
  assert.equal((await s.call('/api/student/unlink', { method: 'POST', as: 'student01' })).status, 200);
  for (const text of [bytes(s, 'audit.log'), s.log()]) assert.doesNotMatch(text, /SECRETFOOD|SECRETGOAL|private note|Breakfast|kcal|"ml"/);
});
