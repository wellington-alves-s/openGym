/* A trainer's side of the diet plan: draft, publish, restore, models and own foods, who may touch them,
   and what deleting an account takes with it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './trainer-harness.mjs';
import { newInvoice } from '../billing.js';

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
const S = '/api/trainer/students/student01/diet';
const MODELS = '/api/trainer/diet-models';
const FOODS = '/api/trainer/foods';

const plan = (text = 'bread', extra = {}) => ({
  until: null, note: '',
  menus: [{ id: 'm1', name: 'Training', meals: [{ id: 'b1', name: 'Breakfast', time: '07:00', note: '', items: [{ text }] }] }],
  ...extra
});
const food = (id, extra = {}) => ({ id, name: 'Food ' + id, unit: 'g', per100: { kcal: 100, p: 1, c: 2, f: 3, fib: 0 }, ...extra });
const version = (v, p) => ({ v, at: 10, note: 'one', plan: p });
const dietDoc = () => JSON.stringify({ _rev: 1, draft: { plan: plan('draft'), updated: 5 }, versions: [version(1, plan('v1'))], current: 1 });
const modelDoc = (id = 'model0000001') => ({ id, name: 'Base', updated: 1, _rev: 1, plan: plan() });
const DIET = 'trainers/trainer01/diet/student01.json';
const MODEL_FILE = 'trainers/trainer01/diet-models.json';
const FOOD_FILE = 'trainers/trainer01/foods.json';
const seeded = {
  ...files,
  [DIET]: dietDoc(),
  [MODEL_FILE]: JSON.stringify({ models: [modelDoc()] }),
  [FOOD_FILE]: JSON.stringify({ _rev: 1, foods: [food('f1')], measures: {} })
};

const at = (s, p) => path.join(s.dir, p);
const onDisk = (s, p) => JSON.parse(fs.readFileSync(at(s, p), 'utf8'));
const call = (s, method, p, body, as = 'trainer01') => s.call(p, { method, body, as });
const put = (s, p, _rev) => call(s, 'PUT', S + '/draft', { plan: p, _rev });
const publish = (s, _rev, note = '') => call(s, 'POST', S + '/publish', { note, _rev });
const got = r => [r.status, r.body.code];
// Every file under trainers/, with its bytes: what a refused call must leave alone.
const snapshot = s => fs.readdirSync(at(s, 'trainers'), { recursive: true }).map(String).sort()
  .filter(f => fs.statSync(at(s, 'trainers/' + f)).isFile())
  .map(f => [f, fs.readFileSync(at(s, 'trainers/' + f), 'utf8')]);

test('draft, publish, restore and read a version', async t => {
  const s = await startServer(t, ON);
  const empty = await call(s, 'GET', S);
  assert.deepEqual([empty.status, empty.body], [200, { diet: { _rev: 0, draft: { plan: null, updated: 0 }, current: null, versions: [] } }]);
  assert.equal(empty.headers.get('cache-control'), 'no-store');
  assert.deepEqual(got(await publish(s, 0)), [400, 'empty-draft']);
  const bare = plan(); bare.menus[0].meals[0].items = [];
  const saved = await put(s, bare, 0);
  assert.deepEqual([saved.status, saved.body.diet._rev], [200, 1]);
  assert.deepEqual(got(await publish(s, 1)), [400, 'empty-draft']);

  let rev = (await put(s, plan('SECRET ONE'), 1)).body.diet._rev;
  const p1 = await publish(s, rev, 'first');
  assert.deepEqual([p1.status, p1.body.v, p1.body.diet.current], [200, 1, 1]);
  assert.equal(p1.body.diet.versions[0].plan, undefined);   // the view never carries old plans
  rev = (await put(s, plan('two'), p1.body.diet._rev)).body.diet._rev;
  const p2 = await publish(s, rev);
  assert.deepEqual(p2.body.diet.versions.map(v => [v.v, v.note]), [[1, 'first'], [2, '']]);
  rev = p2.body.diet._rev;

  const r = await call(s, 'POST', S + '/restore', { v: 1, _rev: rev });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.diet.draft.plan, plan('SECRET ONE'));
  assert.equal(r.body.diet.current, 2);
  assert.equal(onDisk(s, DIET).versions.length, 2);
  assert.deepEqual(Object.keys(onDisk(s, DIET)).sort(), ['_rev', 'current', 'draft', 'versions']);
  assert.deepEqual(got(await call(s, 'POST', S + '/restore', { v: 9, _rev: r.body.diet._rev })), [404, 'no-such-version']);
  assert.deepEqual(got(await call(s, 'POST', S + '/restore', { v: 'x', _rev: r.body.diet._rev })), [400, 'bad-version']);

  const v1 = await call(s, 'GET', S + '/versions/1');
  assert.deepEqual(Object.keys(v1.body.version).sort(), ['at', 'note', 'plan', 'v']);
  assert.deepEqual(v1.body.version.plan, plan('SECRET ONE'));
  assert.deepEqual(got(await call(s, 'GET', S + '/versions/9')), [404, 'no-such-version']);
  assert.equal((await call(s, 'GET', S + '/versions/abc')).status, 404);

  const audit = fs.readFileSync(at(s, 'audit.log'), 'utf8');
  assert.match(audit, /"ev":"diet\.publish"[^\n]*v2/);
  assert.doesNotMatch(audit, /SECRET|first|Breakfast/);
});

test('a stale revision is a 409 with the current plan; a bad one and a bad plan are 400; none writes', async t => {
  const s = await startServer(t, { ...ON, files: seeded });
  const before = fs.readFileSync(at(s, DIET), 'utf8');
  for (const r of [await put(s, plan('x'), 0), await publish(s, 0), await call(s, 'POST', S + '/restore', { v: 1, _rev: 0 })]) {
    assert.deepEqual(got(r), [409, 'conflict']);
    assert.equal(r.body.diet._rev, 1);
    assert.deepEqual(r.body.diet.draft.plan, plan('draft'));
  }
  assert.deepEqual(got(await put(s, plan(), '1')), [400, 'bad-rev']);
  assert.deepEqual(got(await put(s, undefined, 1)), [400, 'bad-plan']);
  assert.deepEqual(got(await put(s, plan('x'.repeat(121)), 1)), [400, 'bad-item']);
  assert.deepEqual(got(await put(s, plan('x', { junk: 'x'.repeat(270000) }), 1)), [400, 'too-big']);
  assert.equal(fs.readFileSync(at(s, DIET), 'utf8'), before);
});

// [method, path, body], with the revisions the owner's calls, made in this order, have to send.
const STUDENT_ROUTES = [
  ['GET', S],
  ['PUT', S + '/draft', { plan: plan(), _rev: 1 }],
  ['POST', S + '/publish', { note: '', _rev: 2 }],
  ['POST', S + '/restore', { v: 1, _rev: 3 }],
  ['GET', S + '/versions/1']
];
const MODEL_ROUTES = [
  ['GET', MODELS + '/model0000001'],
  ['PUT', MODELS + '/model0000001', { name: 'Renamed', _rev: 1 }],
  ['DELETE', MODELS + '/model0000001']
];
const OWN_ROUTES = [
  ['GET', MODELS],
  ['POST', MODELS, { name: 'New', plan: plan() }],
  ['GET', FOODS],
  ['PUT', FOODS, { doc: { _rev: 1, foods: [food('f2')], measures: {} } }]
];
const ALL = [...STUDENT_ROUTES, ...OWN_ROUTES, ...MODEL_ROUTES];

test('who may touch what, on every route; a refused call never touches the disk', async t => {
  const s = await startServer(t, { ...ON, files: seeded });
  const before = snapshot(s);
  const refuses = async (method, p, body, as, status, extra) => {
    const r = await s.call(p, { method, body, as });
    assert.equal(r.status, status, `${method} ${p} as ${as}`);
    if (status === 404) assert.deepEqual(r.body, NOT_FOUND, `${method} ${p} as ${as}`);
    if (extra) assert.equal(r.body.code, extra, `${method} ${p} as ${as}`);
  };
  for (const [method, p, body] of ALL) {
    await refuses(method, p, body, undefined, 401);
    await refuses(method, p, body, 'student01', 404);
    await refuses(method, p, body, 'trainer03', 403, 'trainer-pending');
  }
  for (const [method, p, body] of STUDENT_ROUTES) {
    await refuses(method, p, body, 'trainer02', 404);
    await refuses(method, p.replace('student01', 'student02'), body, 'trainer01', 400, 'not-linked');
    await refuses(method, p.replace('student01', 'student03'), body, 'trainer01', 400, 'not-linked');
    for (const id of ['..%2f..', '..%2F..%2Ftrainer01', 'nobody999', 'a', '']) await refuses(method, p.replace('student01', id), body, 'trainer01', 404);
  }
  for (const [method, p, body] of MODEL_ROUTES) {
    await refuses(method, p, body, 'trainer02', 404);
    for (const id of ['..%2f..', 'nobody999', 'a', '']) await refuses(method, p.replace('model0000001', id), body, 'trainer01', 404);
  }
  // Another trainer's lists are their own: empty, whatever trainer01 has.
  assert.deepEqual((await call(s, 'GET', MODELS, undefined, 'trainer02')).body, { models: [] });
  assert.deepEqual((await call(s, 'GET', FOODS, undefined, 'trainer02')).body, { doc: { _rev: 0, foods: [], measures: {} } });
  assert.deepEqual(snapshot(s), before);
  // The same calls, made by the owner, do work: the refusals above are not a missing route.
  for (const [method, p, body] of ALL) assert.equal((await call(s, method, p, body)).status, 200, `${method} ${p}`);
});

test('with trainer mode off none of the routes exists', async t => {
  const s = await startServer(t, { users: USERS, files: seeded });
  for (const [method, p, body] of ALL) {
    const r = await call(s, method, p, body);
    assert.deepEqual([r.status, r.body], [404, NOT_FOUND], `${method} ${p}`);
  }
});

test('a damaged file is a 500 and is never written over', async t => {
  for (const bad of ['{"_rev":1,', '{"x":1}', 'null']) {
    const s = await startServer(t, { ...ON, files: { ...files, [DIET]: bad, [MODEL_FILE]: bad, [FOOD_FILE]: bad } });
    for (const [method, p, body] of ALL) assert.equal((await call(s, method, p, body)).status, 500, `${bad} ${method} ${p}`);
    for (const f of [DIET, MODEL_FILE, FOOD_FILE]) assert.equal(fs.readFileSync(at(s, f), 'utf8'), bad, f);
  }
});

test('models: create, list, read, change and delete', async t => {
  const s = await startServer(t, ON);
  const create = body => call(s, 'POST', MODELS, body);
  const made = await create({ name: '  Cutting  ', plan: plan('a', { until: '2027-01-01' }), _rev: 9, junk: 1 });
  assert.equal(made.status, 200);
  const { model } = made.body;
  assert.deepEqual(Object.keys(model).sort(), ['_rev', 'id', 'name', 'plan', 'updated']);
  assert.deepEqual([model.name, model._rev, model.plan.until], ['Cutting', 1, null]);
  const list = (await call(s, 'GET', MODELS)).body.models;
  assert.deepEqual(list, [{ id: model.id, name: 'Cutting', updated: model.updated, menus: 1, meals: 1 }]);
  const one = `${MODELS}/${model.id}`;
  assert.deepEqual((await call(s, 'GET', one)).body, { model });

  const change = body => call(s, 'PUT', one, body);
  const changed = await change({ plan: plan('b', { until: '2027-01-01' }), _rev: 1 });
  assert.deepEqual([changed.body.model._rev, changed.body.model.name, changed.body.model.plan], [2, 'Cutting', plan('b')]);
  const stale = await change({ name: 'Late', _rev: 1 });
  assert.deepEqual([...got(stale), stale.body.model._rev], [409, 'conflict', 2]);
  const before = fs.readFileSync(at(s, MODEL_FILE), 'utf8');
  assert.deepEqual(got(await change({ name: 'x' })), [400, 'bad-rev']);
  assert.deepEqual(got(await change({ _rev: 2 })), [400, 'bad-model']);
  assert.deepEqual(got(await change({ name: ' ', _rev: 2 })), [400, 'bad-name']);
  assert.deepEqual(got(await change({ plan: 'x', _rev: 2 })), [400, 'bad-plan']);
  assert.deepEqual(got(await create({ name: 'x'.repeat(41), plan: plan() })), [400, 'bad-name']);
  assert.deepEqual(got(await create({ plan: plan() })), [400, 'bad-name']);
  assert.deepEqual(got(await create({ name: 'x' })), [400, 'bad-plan']);
  assert.deepEqual(got(await create({ name: 'x', plan: plan('x', { menus: [] }) })), [400, 'bad-plan']);
  assert.equal(fs.readFileSync(at(s, MODEL_FILE), 'utf8'), before);

  assert.deepEqual((await call(s, 'DELETE', one)).body, { ok: true });
  assert.deepEqual((await call(s, 'GET', MODELS)).body, { models: [] });
});

test('models: the 101st is refused', async t => {
  const full = JSON.stringify({ models: Array.from({ length: 100 }, (_, i) => modelDoc('model' + String(i).padStart(7, '0'))) });
  const s = await startServer(t, { ...ON, files: { ...files, [MODEL_FILE]: full } });
  assert.deepEqual(got(await call(s, 'POST', MODELS, { name: 'one more', plan: plan() })), [400, 'too-many-models']);
  assert.equal(fs.readFileSync(at(s, MODEL_FILE), 'utf8'), full);
});

test('foods: the whole document with its revision, only its own fields kept', async t => {
  const s = await startServer(t, ON);
  const save = doc => call(s, 'PUT', FOODS, { doc });
  assert.deepEqual((await call(s, 'GET', FOODS)).body, { doc: { _rev: 0, foods: [], measures: {} } });
  const doc = { _rev: 0, foods: [food('f1')], measures: { 'taco-1': [{ name: 'spoon', grams: 25 }] } };
  const saved = await save({ ...doc, junk: 'x' });
  assert.deepEqual([saved.status, saved.body], [200, { doc: { ...doc, _rev: 1 } }]);
  assert.deepEqual(onDisk(s, FOOD_FILE), { ...doc, _rev: 1 });
  const stale = await save(doc);
  assert.deepEqual([...got(stale), stale.body.doc], [409, 'conflict', { ...doc, _rev: 1 }]);

  const before = fs.readFileSync(at(s, FOOD_FILE), 'utf8');
  const next = { ...doc, _rev: 1 };
  const many = n => Array.from({ length: n }, (_, i) => food('f' + i));
  const keys = n => Object.fromEntries(Array.from({ length: n }, (_, i) => ['k' + i, []]));
  assert.deepEqual(got(await call(s, 'PUT', FOODS, {})), [400, 'bad-foods']);
  assert.deepEqual(got(await save('x')), [400, 'bad-foods']);
  assert.deepEqual(got(await save({ foods: [], measures: {} })), [400, 'bad-rev']);
  assert.deepEqual(got(await save({ ...next, foods: [food('a', { name: '' })] })), [400, 'bad-foods']);
  assert.deepEqual(got(await save({ ...next, foods: many(1001) })), [400, 'too-many-foods']);
  assert.deepEqual(got(await save({ ...next, measures: keys(1601) })), [400, 'too-many-measures']);
  assert.deepEqual(got(await save({ ...next, foods: [food('a', { junk: 'x'.repeat(1100000) })] })), [400, 'too-big']);
  assert.equal(fs.readFileSync(at(s, FOOD_FILE), 'utf8'), before);
  assert.equal((await save({ ...next, foods: many(1000), measures: keys(1600) })).status, 200);
});

const otherDiet = 'trainers/trainer02/diet/student01.json';   // left by an old link
const linked = { ...seeded, ...rec('trainer02', 'student01', 'unlinked'), [otherDiet]: dietDoc() };
const bothGone = s => assert.deepEqual([fs.existsSync(at(s, DIET)), fs.existsSync(at(s, otherDiet))], [false, false]);

test('unlinking keeps the diet plan; the admin deleting the account removes it from every trainer', async t => {
  const s = await startServer(t, { ...ON, files: linked });
  assert.equal((await call(s, 'POST', '/api/trainer/students/student01/unlink')).status, 200);
  assert.equal(fs.existsSync(at(s, DIET)), true);
  assert.equal((await call(s, 'POST', '/api/admin/user/delete', { id: 'student01' }, 'owner001')).status, 200);
  bothGone(s);
});

test('the student deleting their own account removes it from every trainer', async t => {
  const s = await startServer(t, { ...ON, files: linked });
  // The token a pairing makes: the proof a passkey-only account has on its own delete.
  const payload = `student01:${Date.now() + 86400000}:0:b`;
  const token = payload + '.' + crypto.createHmac('sha256', fs.readFileSync(at(s, 'secret'), 'utf8')).update(payload).digest('base64url');
  const r = await fetch(`${s.base}/api/account/delete`, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Student' }) });
  assert.equal(r.status, 200);
  bothGone(s);
});

test('deleting the account removes the diet plan with TRAINER_MODE off too', async t => {
  const s = await startServer(t, { ...ON, env: {}, files: linked });
  assert.equal((await call(s, 'POST', '/api/admin/user/delete', { id: 'student01' }, 'owner001')).status, 200);
  bothGone(s);
});

test('removing a student who never joined removes their diet plan', async t => {
  const file = 'trainers/trainer01/diet/student02.json';
  const s = await startServer(t, { ...ON, files: { ...seeded, [file]: dietDoc() } });
  assert.equal((await call(s, 'DELETE', '/api/trainer/students/student02')).status, 200);
  assert.equal(fs.existsSync(at(s, file)), false);
  assert.equal(fs.existsSync(at(s, DIET)), true);
});

/* ---------- the student's side, and the billing block ---------- */
const MINE = ['/api/student/diet/rev', '/api/student/diet'];
const RX = 'trainers/trainer01/rx/student01.json';
const BILL = 'trainers/trainer01/billing/student01.json';
const rxBundle = { opengym_plan: 1, unit: 'kg', week: { 1: 'r1' }, routines: [{ id: 'r1', name: 'A', ex: [{ id: 'squat' }] }], customEx: [] };
const rxDoc = JSON.stringify({ _rev: 1, draft: { bundle: rxBundle, updated: 1 }, current: 1, versions: [{ v: 1, at: 1, note: '', bundle: rxBundle }] });
const withRx = { ...seeded, [RX]: rxDoc };
const INVOICE = newInvoice({ amount: 100, due: '2020-01-01', description: '' }, '2020-01-01');
// A block switched on with an invoice long overdue; without `frozen` it is due but not recorded yet.
const bill = (block = {}) => JSON.stringify({ subscription: null, block: { on: true, ...block }, invoices: [INVOICE] });
// Written once the server is up, so that its boot check does not record the block first.
const seedBill = (s, text = bill()) => { fs.mkdirSync(path.dirname(at(s, BILL)), { recursive: true }); fs.writeFileSync(at(s, BILL), text); };
const mine = (s, p = MINE[1]) => call(s, 'GET', p, undefined, 'student01');
const rev = async s => (await mine(s, MINE[0])).body;
const setBlock = (s, on) => call(s, 'PUT', '/api/trainer/students/student01/billing/block', { on });
const release = async (s, text, _rev) => {   // save and publish → the next _rev
  const saved = await put(s, plan(text), _rev);
  const done = await publish(s, saved.body.diet._rev);
  assert.equal(done.status, 200);
  return done.body.diet._rev;
};

test('the student reads the published plan, never the draft', async t => {
  const s = await startServer(t, { ...ON, files: seeded });
  const r = await mine(s);
  assert.deepEqual([r.status, r.body], [200, { v: 1, at: 10, note: 'one', plan: plan('v1') }]);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const n = await mine(s, MINE[0]);
  assert.deepEqual([n.body, n.headers.get('cache-control')], [{ v: 1 }, 'no-store']);
  await release(s, 'two', 1);
  assert.deepEqual([await rev(s), (await mine(s)).body.plan], [{ v: 2 }, plan('two')]);
});

test('nothing published is v null; anyone but a linked student gets 404, nobody 401', async t => {
  const s = await startServer(t, ON);
  for (const p of MINE) assert.deepEqual((await mine(s, p)).body, { v: null }, p);
  for (const p of MINE) {
    assert.equal((await s.call(p)).status, 401, p);
    for (const as of ['trainer01', 'owner001']) {
      const r = await s.call(p, { as });
      assert.deepEqual([r.status, r.body], [404, NOT_FOUND], `${p} as ${as}`);
    }
  }
  assert.equal((await s.call('/api/student/unlink', { method: 'POST', as: 'student01' })).status, 200);
  for (const p of MINE) assert.deepEqual((await mine(s, p)).body, NOT_FOUND, p);
});

test('with trainer mode off the student has no diet routes', async t => {
  const s = await startServer(t, { users: USERS, files: seeded });
  for (const p of MINE) assert.equal((await mine(s, p)).status, 404, p);
});

test('publishing settles billing first: a block that is due keeps the plan the student has', async t => {
  const s = await startServer(t, { ...ON, files: withRx });
  seedBill(s);
  let _rev = await release(s, 'two', 1);
  assert.deepEqual(onDisk(s, BILL).block, { on: true, frozen: 1, frozenDiet: 1 });
  assert.deepEqual([await rev(s), (await mine(s)).body.plan], [{ v: 1 }, plan('v1')]);
  assert.equal((await setBlock(s, false)).status, 200);
  assert.deepEqual(onDisk(s, BILL).block, { on: false });
  assert.deepEqual(await rev(s), { v: 2 });

  assert.equal((await setBlock(s, true)).status, 200);
  _rev = await release(s, 'three', _rev);
  assert.equal((await setBlock(s, true)).status, 200);   // on again: the frozen versions stay
  assert.deepEqual(onDisk(s, BILL).block, { on: true, frozen: 1, frozenDiet: 2 });
  assert.deepEqual(await rev(s), { v: 2 });
  assert.equal((await setBlock(s, false)).status, 200);
  assert.deepEqual(await rev(s), { v: 3 });
});

test('restore settles billing too', async t => {
  const s = await startServer(t, { ...ON, files: withRx });
  seedBill(s);
  assert.equal((await call(s, 'POST', S + '/restore', { v: 1, _rev: 1 })).status, 200);
  assert.deepEqual(onDisk(s, BILL).block, { on: true, frozen: 1, frozenDiet: 1 });
});

test('a block with no diet version, from before there was one or with nothing published, is v null', async t => {
  const s = await startServer(t, { ...ON, files: withRx });
  seedBill(s, bill({ frozen: 1 }));
  await release(s, 'two', 1);
  for (const p of MINE) assert.deepEqual((await mine(s, p)).body, { v: null }, p);
});

test('a version that should be there and is not is a 500, never v null', async t => {
  const s = await startServer(t, { ...ON, files: withRx });
  const dangling = JSON.stringify({ _rev: 1, draft: { plan: null, updated: 0 }, versions: [version(1, plan('v1'))], current: 7 });
  const fails = async why => { for (const p of MINE) assert.equal((await mine(s, p)).status, 500, `${why} ${p}`); };
  seedBill(s, bill({ frozen: 1, frozenDiet: 9 }));
  await fails('frozen version');
  fs.rmSync(at(s, DIET));
  await fails('no diet file');
  fs.rmSync(at(s, BILL));
  fs.writeFileSync(at(s, DIET), dangling);
  await fails('current');
});

test('a full history never prunes the version a block serves', async t => {
  const full = JSON.stringify({ _rev: 1, draft: { plan: plan('new'), updated: 5 }, current: 50, versions: Array.from({ length: 50 }, (_, i) => version(i + 1, plan('v' + (i + 1)))) });
  const s = await startServer(t, { ...ON, files: { ...withRx, [DIET]: full } });
  seedBill(s, bill({ frozen: 1, frozenDiet: 1 }));
  assert.equal((await publish(s, 1)).status, 200);
  const { versions } = onDisk(s, DIET);
  assert.deepEqual([versions.length, versions[0].v, versions[1].v], [50, 1, 3]);
  assert.deepEqual((await mine(s)).body.plan, plan('v1'));
});

test('a damaged diet file matters to nothing else while no block is starting', async t => {
  const s = await startServer(t, { ...ON, files: { ...withRx, [DIET]: '{oops' } });
  for (const block of [null, { frozen: 1, frozenDiet: 1 }]) {
    if (block) seedBill(s, bill(block));
    for (const p of ['/api/student/rx', '/api/student/invoices']) assert.equal((await mine(s, p)).status, 200, p);
    for (const p of MINE) assert.equal((await mine(s, p)).status, 500, p);
  }
});

test('a damaged diet file as a block starts fails the billing calls, and the trainer can still end it', async t => {
  const s = await startServer(t, { ...ON, files: { ...withRx, [DIET]: '{oops' } });
  seedBill(s);
  for (const p of [...MINE, '/api/student/rx', '/api/student/invoices', '/api/pay/' + INVOICE.code]) assert.equal((await mine(s, p)).status, 500, p);
  const list = await call(s, 'GET', '/api/trainer/billing');
  assert.equal(list.body.students.find(x => x.id === 'student01').unreadable, true);
  assert.equal(fs.readFileSync(at(s, BILL), 'utf8'), bill());
  assert.equal((await setBlock(s, false)).status, 200);
  assert.equal((await mine(s, '/api/student/rx')).status, 200);
});
