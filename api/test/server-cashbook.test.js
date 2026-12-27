/* The trainer's cash book, against the real server. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './trainer-harness.mjs';

const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
const coach = (id, trainerStatus = 'approved') => user(id, 'Coach ' + id, { role: 'trainer', trainerStatus });
const USERS = [
  user('owner001', 'Owner', { admin: true, owner: true }),
  coach('coachAAA'), coach('coachBBB'), coach('pending1', 'pending'),
  user('stud0001', 'Student', { role: 'student', trainerId: 'coachAAA' })
];
const ON = { env: { TRAINER_MODE: '1' }, users: USERS };

const C = '/api/trainer/cashbook';
const ID = 'entry00000001';
const ENTRY = { type: 'out', amount: 60000, date: '2026-12-03', category: 'rent', description: 'Studio' };

// Every cash book answer is no-store, so every call checks it.
async function send(s, method, url, body, as = 'coachAAA') {
  const r = await s.call(url, { method, body, as });
  assert.equal(r.headers.get('cache-control'), 'no-store', `${method} ${url}`);
  return r;
}
const get = (s, as) => send(s, 'GET', C, undefined, as);
const putEntry = (s, id = ID, over = {}, as) => send(s, 'PUT', `${C}/entries/${id}`, { ...ENTRY, ...over }, as);
const putCat = (s, id, body, as) => send(s, 'PUT', `${C}/categories/${id}`, body, as);
const del = (s, kind, id, as) => send(s, 'DELETE', `${C}/${kind}/${id}`, undefined, as);

const bookPath = (s, trainer = 'coachAAA') => path.join(s.dir, 'trainers', trainer, 'cashbook.json');
const raw = s => fs.readFileSync(bookPath(s), 'utf8');
function seed(s, book) {
  fs.mkdirSync(path.dirname(bookPath(s)), { recursive: true });
  fs.writeFileSync(bookPath(s), typeof book === 'string' ? book : JSON.stringify(book));
}
const refused = (r, code, what) => assert.deepEqual([r.status, r.body.code], [400, code], what);

test('cashbook: an entry is created once per id and changed by the same id', async t => {
  const s = await startServer(t, ON);
  const first = await get(s);
  assert.deepEqual([first.status, first.body], [200, { categories: [], entries: [] }]);
  await putEntry(s);
  const again = await putEntry(s);
  assert.deepEqual([again.status, again.body], [200, { cashbook: { categories: [], entries: [{ id: ID, ...ENTRY }] } }]);
  const changed = (await putEntry(s, ID, { amount: 61000, description: undefined })).body.cashbook.entries;
  assert.deepEqual(changed, [{ id: ID, ...ENTRY, amount: 61000, description: '' }]);
  assert.deepEqual((await get(s)).body.entries, changed);
  for (let i = 0; i < 2; i++) {
    const gone = await del(s, 'entries', ID);
    assert.deepEqual([gone.status, gone.body.cashbook.entries], [200, []]);
  }
});

test('cashbook: what an entry refuses', async t => {
  const s = await startServer(t, ON);
  await putEntry(s);
  const before = raw(s);
  for (const [over, code] of [
    [{ type: 'x' }, 'bad-type'], [{ type: 'constructor' }, 'bad-type'], [{ type: ['out'] }, 'bad-type'],
    [{ amount: 0 }, 'bad-amount'], [{ amount: 1.5 }, 'bad-amount'], [{ amount: 100000000 }, 'bad-amount'],
    [{ date: '2026-02-30' }, 'bad-date'], [{ date: '0026-12-03' }, 'bad-date'], [{ date: '1999-12-31' }, 'bad-date'],
    [{ category: 'classes' }, 'bad-category'], [{ category: 'nope0000000' }, 'bad-category'],
    [{ description: 'a'.repeat(101) }, 'bad-description'], [{ description: 7 }, 'bad-description']
  ]) refused(await putEntry(s, ID, over), code, JSON.stringify(over));
  for (const id of ['short', '..%2F..', 'transport']) refused(await putEntry(s, id), 'bad-id', id);
  refused(await del(s, 'entries', 'short'), 'bad-id', 'delete short');
  assert.equal(raw(s), before);
  assert.equal((await putEntry(s, ID, { date: '2000-01-01' })).status, 200);
});

test('cashbook: own categories', async t => {
  const s = await startServer(t, ON);
  const CAT = 'category0001';
  const made = await putCat(s, CAT, { type: 'out', name: ' Fuel ' });
  assert.deepEqual([made.status, made.body.cashbook.categories], [200, [{ id: CAT, type: 'out', name: 'Fuel' }]]);
  assert.deepEqual((await putCat(s, CAT, { type: 'out', name: 'Gas' })).body.cashbook.categories, [{ id: CAT, type: 'out', name: 'Gas' }]);

  refused(await putCat(s, CAT, { type: 'out', name: '  ' }), 'bad-name');
  refused(await putCat(s, CAT, { type: 'out', name: 'a'.repeat(41) }), 'bad-name');
  refused(await putCat(s, CAT, { type: 'x', name: 'Gas' }), 'bad-type');
  refused(await putCat(s, CAT, { type: 'in', name: 'Gas' }), 'bad-type');
  refused(await putCat(s, 'transport', { type: 'out', name: 'Gas' }), 'bad-id');
  refused(await putCat(s, 'short', { type: 'out', name: 'Gas' }), 'bad-id');

  // An entry may use it, on its own type only.
  assert.equal((await putEntry(s, ID, { category: CAT })).status, 200);
  refused(await putEntry(s, ID, { type: 'in', category: CAT }), 'bad-category');
  await putEntry(s, 'entry00000002', { category: CAT });
  await putEntry(s, 'entry00000003');
  const left = (await del(s, 'categories', CAT)).body.cashbook;
  assert.deepEqual(left.categories, []);
  assert.deepEqual(left.entries.map(e => e.category), ['other-out', 'other-out', 'rent']);
  assert.deepEqual(left.entries[2], { id: 'entry00000003', ...ENTRY });

  const unknown = await del(s, 'categories', 'nothing00000');
  assert.deepEqual([unknown.status, unknown.body.cashbook], [200, left]);
  refused(await del(s, 'categories', 'other-out'), 'bad-id');

  for (let i = 0; i < 30; i++) assert.equal((await putCat(s, `category${100 + i}`, { type: 'out', name: 'C' + i })).status, 200);
  refused(await putCat(s, 'category0999', { type: 'out', name: 'One more' }), 'too-many-categories');
  assert.equal((await putCat(s, 'category100', { type: 'out', name: 'Renamed' })).status, 200);
  assert.equal((await putCat(s, 'category0999', { type: 'in', name: 'Other side' })).status, 200);
});

test('cashbook: the limit refuses a new entry and still lets one be changed', async t => {
  const s = await startServer(t, ON);
  seed(s, { categories: [], entries: Array.from({ length: 5000 }, (_, i) => ({ ...ENTRY, id: `seeded${String(i).padStart(6, '0')}` })) });
  refused(await putEntry(s), 'too-many-entries');
  const changed = await putEntry(s, 'seeded000000', { amount: 1 });
  assert.deepEqual([changed.status, changed.body.cashbook.entries.length, changed.body.cashbook.entries[0].amount], [200, 5000, 1]);
});

test('cashbook: nobody else reaches it', async t => {
  const s = await startServer(t, ON);
  await putEntry(s);
  const before = raw(s);
  assert.deepEqual((await get(s, 'coachBBB')).body, { categories: [], entries: [] });
  assert.equal((await putEntry(s, ID, { amount: 5 }, 'coachBBB')).status, 200);
  assert.equal(raw(s), before);
  for (const [as, status] of [['stud0001', 404], ['pending1', 403], [null, 401], ['owner001', 404]]) {
    assert.deepEqual([
      (await get(s, as)).status, (await putEntry(s, ID, {}, as)).status, (await del(s, 'entries', ID, as)).status,
      (await putCat(s, 'category0001', { type: 'out', name: 'Fuel' }, as)).status, (await del(s, 'categories', 'category0001', as)).status
    ], Array(5).fill(status), String(as));
  }
  assert.equal(raw(s), before);
});

test('cashbook: without TRAINER_MODE no route exists', async t => {
  const s = await startServer(t, { ...ON, env: {} });
  for (const [method, url] of [
    ['GET', C], ['PUT', `${C}/entries/${ID}`], ['DELETE', `${C}/entries/${ID}`],
    ['PUT', `${C}/categories/category0001`], ['DELETE', `${C}/categories/category0001`]
  ]) assert.equal((await s.call(url, { method, as: 'coachAAA', body: method === 'PUT' ? ENTRY : undefined })).status, 404, `${method} ${url}`);
});

test('cashbook: a damaged file fails and is not written over', async t => {
  const s = await startServer(t, ON);
  for (const broken of ['{', '{"categories":[],"entries":[1]}', '{"entries":[]}']) {
    seed(s, broken);
    for (const r of [
      await get(s), await putEntry(s), await del(s, 'entries', ID),
      await putCat(s, 'category0001', { type: 'out', name: 'Fuel' }), await del(s, 'categories', 'category0001')
    ]) assert.equal(r.status, 500, broken);
    assert.equal(raw(s), broken);
  }
});

test('cashbook: nothing of it is audited', async t => {
  const s = await startServer(t, ON);
  for (const r of [
    await get(s), await putEntry(s), await putCat(s, 'category0001', { type: 'out', name: 'Fuel' }),
    await del(s, 'categories', 'category0001'), await del(s, 'entries', ID)
  ]) assert.equal(r.status, 200);
  const file = path.join(s.dir, 'audit.log');
  assert.equal(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '', '');
});
