/* What a trainer reads of a student: the data copy, one media file, the engagement list, and the
   version of the consent text that decides how much of it goes. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './trainer-harness.mjs';
import { softPasskey } from './soft-passkey.mjs';
import * as M from './media-samples.mjs';

const DAY = 86400000;
const NOW = Date.now();
const day = ago => new Date(NOW - ago * DAY).toISOString().slice(0, 10);
const LINKED = NOW - 10 * DAY;

const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
const SHARED = { measures: true, photos: true, diet: false, text: 2, at: '2026-01-01T00:00:00.000Z' };
const student = (id, extra = {}) => user(id, 'S ' + id, { role: 'student', trainerId: 'coachAAA', consent: SHARED, ...extra });
const USERS = [
  user('coachAAA', 'Coach Ana', { role: 'trainer', trainerStatus: 'approved' }),
  user('coachBBB', 'Coach Bia', { role: 'trainer', trainerStatus: 'approved' }),
  student('stud0001'),
  student('stud0002', { disabled: true }),
  student('stud0003'),
  user('coachNEW', 'Coach New', { role: 'trainer', trainerStatus: 'pending' }),
  user('gone0001', 'Gone', { role: 'student' })
];

const PHOTO = M.jpeg(64), CLIP = M.jpeg(96), LOOSE = M.jpeg(128), POSTER = M.jpeg(160), OTHER = M.jpeg(192);
const ref = bytes => ({ kind: 'image', hash: M.sha(bytes), mime: 'image/jpeg', size: bytes.length, width: 1, height: 1, at: 1 });
const workout = (id, ago, extra = {}) => ({ id, d: day(ago), start: NOW - ago * DAY, end: NOW - ago * DAY + 3600000, name: 'Legs', entries: [{ id: 'back_squat', sets: [{ w: 100, r: 5, done: true }] }], ...extra });
const msg = (text, ago) => ({ toTrainer: { text, at: NOW - ago * DAY } });
const STATE = {
  unit: 'kg',
  _rev: 3,
  workouts: [
    workout('w-ancient', 200),
    workout('w-before', 100, msg('written before the link', 1)),
    workout('w-old-msg', 9, msg('older than a week', 8)),
    workout('w-new', 1, { ...msg('knee felt fine', 1), note: 'SECRET NOTE', media: [{ ...ref(CLIP), poster: ref(POSTER) }] })
  ],
  bodyweight: [{ d: day(1), w: 80 }],
  dayNotes: { [day(1)]: { text: 'SECRET DAY' } },
  dayPhotos: { [M.sha(PHOTO)]: { d: day(1), m: ref(PHOTO) } }
};

const bundle = week => ({
  opengym_plan: 1, unit: 'kg', week, customEx: [],
  routines: [{ id: 'r1', name: 'A', ex: [{ id: 'back_squat' }] }, { id: 'r2', name: 'B', ex: [{ id: 'bench_press' }] }]
});
const RX = {
  _rev: 2, draft: {}, current: 2,
  versions: [
    { v: 1, at: 111, note: 'old shape', bundle: bundle({ 2: 'r1' }) },
    { v: 2, at: 222, note: 'n', program: { start: '2026-11-09', phases: [{ id: 'p1', name: 'Base', weeks: 4, bundle: bundle({ 1: 'r1', 3: ['r1', 'r2'], 5: [] }) }] } }
  ]
};
const CALENDAR = [
  { at: 111, start: null, phases: [{ weeks: 0, days: [2] }] },
  { at: 222, start: '2026-11-09', phases: [{ weeks: 4, days: [1, 3] }] }
];

const record = (id, status, extra = {}) => JSON.stringify({ id, name: id, status, created: 1, linkedAt: LINKED, _rev: 1, ...extra });
const recFile = (id, status, extra) => ({ [`trainers/coachAAA/students/${id}.json`]: record(id, status, extra) });
const FILES = {
  ...recFile('stud0001', 'active'),
  ...recFile('stud0002', 'active'),
  ...recFile('stud0003', 'active'),
  ...recFile('invited01', 'invited', { linkedAt: undefined }),
  ...recFile('gone0001', 'unlinked'),
  'trainers/coachAAA/rx/stud0001.json': JSON.stringify(RX),
  'state-stud0001.json': JSON.stringify(STATE),
  'state-stud0002.json': JSON.stringify(STATE),
  [`uploads/stud0001/${M.sha(PHOTO)}.jpg`]: PHOTO,
  [`uploads/stud0001/${M.sha(CLIP)}.jpg`]: CLIP,
  [`uploads/stud0001/${M.sha(LOOSE)}.jpg`]: LOOSE,
  [`uploads/stud0001/${M.sha(POSTER)}.jpg`]: POSTER
};
const ON = { env: { TRAINER_MODE: '1' }, users: USERS, files: FILES };
const NOT_FOUND = { error: 'not found' };

const dataOf = (s, id = 'stud0001', as = 'coachAAA') => s.call(`/api/trainer/students/${id}/data`, { as });
const mediaOf = async (s, bytes, id = 'stud0001', as = 'coachAAA') => {
  const r = await fetch(`${s.base}/api/trainer/students/${id}/media/${M.sha(bytes)}`, { headers: { Cookie: s.mint(as) } });
  return { status: r.status, headers: r.headers, bytes: Buffer.from(await r.arrayBuffer()) };
};
const consent = (s, body) => s.call('/api/student/consent', { method: 'PUT', as: 'stud0001', body: { measures: true, photos: true, diet: false, ...body } });
const audit = s => { try { return fs.readFileSync(path.join(s.dir, 'audit.log'), 'utf8'); } catch { return ''; } };

test('data and media: a stranger, a hostile id and a disabled student are 404, a record not active 400', async t => {
  const s = await startServer(t, ON);
  const paths = id => [`/api/trainer/students/${id}/data`, `/api/trainer/students/${id}/media/${M.sha(PHOTO)}`];
  const cases = [['coachBBB', 'stud0001'], ['coachAAA', 'nobody001'], ['coachAAA', '..%2F..%2Fdb'], ['coachAAA', 'stud0002'], ['stud0001', 'stud0001']];
  for (const [as, id] of cases) {
    for (const p of paths(id)) {
      const r = await s.call(p, { as });
      assert.deepEqual([r.status, r.body], [404, NOT_FOUND], `${p} as ${as}`);
    }
  }
  for (const id of ['invited01', 'gone0001']) {
    for (const p of paths(id)) {
      const r = await s.call(p, { as: 'coachAAA' });
      assert.deepEqual([r.status, r.body.code], [400, 'not-linked'], p);
    }
  }
  for (const p of paths('stud0001')) assert.equal((await s.call(p)).status, 401, p);
});

test('a trainer waiting for approval is told so on the three routes', async t => {
  const s = await startServer(t, ON);
  for (const p of ['/api/trainer/students/stud0001/data', `/api/trainer/students/stud0001/media/${M.sha(PHOTO)}`, '/api/trainer/engagement']) {
    const r = await s.call(p, { as: 'coachNEW' });
    assert.deepEqual([r.status, r.body.code], [403, 'trainer-pending'], p);
  }
});

test('data carries no note, says what is shared, and follows the consent of the moment', async t => {
  const s = await startServer(t, ON);
  const r = await dataOf(s);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Object.keys(r.body).sort(), ['data', 'linkedAt', 'shares', 'versions']);
  assert.deepEqual(r.body.shares, { measures: true, photos: true, extras: true, diet: false, tracking: false, assessments: false, physical: false });
  assert.equal(r.body.linkedAt, LINKED);
  assert.deepEqual(r.body.versions, CALENDAR);
  assert.doesNotMatch(JSON.stringify(r.body), /SECRET|written before the link|_rev/);
  assert.equal(r.body.data.workouts.length, 4);
  assert.equal(r.body.data.workouts[3].toTrainer.text, 'knee felt fine');
  assert.ok(r.body.data.dayPhotos);
  assert.equal((audit(s).match(/"ev":"student\.data"/g) || []).length, 1);

  await consent(s, { photos: false });
  const off = (await dataOf(s)).body;
  assert.deepEqual(off.shares, { measures: true, photos: false, extras: true, diet: false, tracking: false, assessments: false, physical: false });
  assert.equal(off.data.dayPhotos, undefined);
  assert.equal(off.data.workouts[3].media, undefined);

  // The assessment switch waits for text 5; a PUT without its key keeps it.
  await consent(s, { assessments: true, text: 4 });
  assert.equal((await dataOf(s)).body.shares.assessments, false);
  await consent(s, { text: 5 });
  assert.equal((await dataOf(s)).body.shares.assessments, true);
  assert.equal((await dataOf(s)).body.shares.physical, false);
  await consent(s, { text: 6 });
  assert.equal((await dataOf(s)).body.shares.physical, true);
});

test('a student with no state file answers an empty copy, not an error', async t => {
  const s = await startServer(t, ON);
  const r = await dataOf(s, 'stud0003');
  assert.equal(r.status, 200);
  assert.equal(r.body.data.workouts, undefined);
  assert.equal(r.body.data.bodyweight, undefined);
  assert.deepEqual(r.body.versions, []);
});

test('a state file that cannot be read is a 500 on data and media, never an empty copy', async t => {
  const s = await startServer(t, { ...ON, files: { ...FILES, 'state-stud0001.json': '{ broken' } });
  const r = await dataOf(s);
  assert.equal(r.status, 500);
  assert.equal(r.body.data, undefined);
  assert.equal((await mediaOf(s, PHOTO)).status, 500);
});

test('media: only what the projection references, only while photos are shared', async t => {
  // A second student of the same trainer, with a photo of their own.
  const s = await startServer(t, { ...ON, files: {
    ...FILES,
    'state-stud0003.json': JSON.stringify({ unit: 'kg', dayPhotos: { [M.sha(OTHER)]: { d: day(1), m: ref(OTHER) } } }),
    [`uploads/stud0003/${M.sha(OTHER)}.jpg`]: OTHER
  } });
  const ok = await mediaOf(s, PHOTO);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.bytes, PHOTO);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.equal(ok.headers.get('content-type'), 'image/jpeg');
  assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await mediaOf(s, CLIP)).status, 200);
  assert.deepEqual((await mediaOf(s, POSTER)).bytes, POSTER);
  assert.equal((await mediaOf(s, LOOSE)).status, 404);   // on disk, referenced by nothing
  assert.equal((await mediaOf(s, OTHER, 'stud0003')).status, 200);
  assert.equal((await mediaOf(s, OTHER)).status, 404);   // the other student's file
  assert.doesNotMatch(audit(s), /student\.data/);

  // Consent given to the older text: progress photos go, workout media does not.
  await s.call('/api/student/consent', { method: 'PUT', as: 'stud0001', body: { measures: true, photos: true, diet: false } });
  assert.equal((await mediaOf(s, CLIP)).status, 200);    // no `text` keeps the stored 2
  const db = s.db();
  delete db.users.find(u => u.id === 'stud0001').consent.text;
  const old = await startServer(t, { ...ON, users: db.users });
  assert.equal((await mediaOf(old, CLIP)).status, 404);
  assert.equal((await mediaOf(old, PHOTO)).status, 200);

  await consent(s, { photos: false });
  assert.equal((await mediaOf(s, PHOTO)).status, 404);
  assert.equal((await mediaOf(s, CLIP)).status, 404);
});

test('media: with MEDIA_UPLOADS=0 a stored file is as missing for the trainer as for its owner', async t => {
  const s = await startServer(t, { ...ON, env: { ...ON.env, MEDIA_UPLOADS: '0' } });
  const r = await s.call(`/api/trainer/students/stud0001/media/${M.sha(PHOTO)}`, { as: 'coachAAA' });
  assert.deepEqual([r.status, r.body], [404, NOT_FOUND]);
});

test('GET /api/me of a linked student carries since', async t => {
  const s = await startServer(t, ON);
  assert.deepEqual((await s.call('/api/me', { as: 'stud0001' })).body.user.trainer, { name: 'Coach Ana', since: LINKED });
});

test('engagement: active students only, days and calendars, and the messages of the last week', async t => {
  const s = await startServer(t, ON);
  const r = await s.call('/api/trainer/engagement', { as: 'coachAAA' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.students.map(x => x.id).sort(), ['stud0001', 'stud0003']);
  const one = r.body.students.find(x => x.id === 'stud0001');
  assert.deepEqual(Object.keys(one).sort(), ['forms', 'id', 'linkedAt', 'messages', 'trained', 'versions']);
  assert.equal(one.linkedAt, LINKED);
  // The window's days, plus the latest one before it; the ancient one stays home.
  assert.deepEqual(one.trained.map(w => w.d), [day(100), day(9), day(1)]);
  assert.deepEqual(Object.keys(one.trained[0]).sort(), ['d', 'end', 'start']);
  assert.deepEqual(one.versions, CALENDAR);
  assert.deepEqual(one.messages.map(m => m.text), ['knee felt fine']);
  assert.doesNotMatch(JSON.stringify(r.body), /entries|SECRET|back_squat|older than a week|before the link/);
  assert.deepEqual(r.body.students.find(x => x.id === 'stud0003'),
    { id: 'stud0003', linkedAt: LINKED, trained: [], versions: [], messages: [], forms: [] });
  assert.deepEqual((await s.call('/api/trainer/engagement', { as: 'coachBBB' })).body, { students: [] });
  assert.equal((await s.call('/api/trainer/engagement', { as: 'stud0001' })).status, 404);
  assert.equal((await s.call('/api/trainer/engagement')).status, 401);
});

test('engagement: one unreadable state file marks that student and nobody else', async t => {
  const s = await startServer(t, { ...ON, files: { ...FILES, 'state-stud0003.json': '{ broken' } });
  const r = await s.call('/api/trainer/engagement', { as: 'coachAAA' });
  assert.equal(r.status, 200);
  const broken = r.body.students.find(x => x.id === 'stud0003');
  assert.deepEqual([broken.unreadable, broken.trained, broken.messages], [true, [], []]);
  const fine = r.body.students.find(x => x.id === 'stud0001');
  assert.equal(fine.unreadable, undefined);
  assert.equal(fine.trained.length, 3);
});

test('with TRAINER_MODE off the three routes do not exist', async t => {
  const s = await startServer(t, { users: USERS, files: FILES });
  for (const p of ['/api/trainer/students/stud0001/data', `/api/trainer/students/stud0001/media/${M.sha(PHOTO)}`, '/api/trainer/engagement']) {
    const r = await s.call(p, { as: 'coachAAA' });
    assert.deepEqual([r.status, r.body], [404, NOT_FOUND], p);
  }
});

test('consent keeps the version of the text accepted, and reads 0 before any', async t => {
  const s = await startServer(t, { ...ON, users: USERS.map(u => (u.id === 'stud0001' ? { ...u, consent: undefined } : u)) });
  const read = async () => (await s.call('/api/student/trainer', { as: 'stud0001' })).body.consent.text;
  assert.equal(await read(), 0);
  await consent(s, { text: '2' });
  assert.equal(await read(), 0);
  await consent(s, { text: 2 });
  assert.equal(await read(), 2);
  await consent(s, {});
  assert.equal(await read(), 2);
  await consent(s, { text: 1.5 });
  assert.equal(await read(), 2);
  for (const text of [0, -1]) {
    await consent(s, { text });
    assert.equal(await read(), 2, `text ${text}`);
  }
  // A number from the future accepts no future text.
  await consent(s, { text: 999 });
  assert.equal(await read(), 6);
});

test('a join stores the version of the text when the body sends it, by password or passkey', async t => {
  const s = await startServer(t, { env: { TRAINER_MODE: '1', PASSWORD_LOGIN: '1' }, users: USERS });
  const code = async name => (await s.call('/api/trainer/students', { method: 'POST', as: 'coachAAA', body: { name } })).body.code;
  const stored = id => s.db().users.find(u => u.id === id).consent.text;

  const pw = await s.call(`/api/join/${await code('Rita')}/password`, { method: 'POST', body: { password: 'correct horse battery staple', consent: { measures: true, text: 999 } } });
  assert.equal(pw.status, 200);
  assert.equal(stored(pw.body.user.id), 6);

  const c = await code('Bia');
  const opt = await s.call(`/api/join/${c}/options`, { method: 'POST', body: {} });
  const key = await s.call(`/api/join/${c}/verify`, { method: 'POST', body: { cid: opt.body.cid, credential: softPasskey().attestation(opt.body.options.challenge), consent: { photos: true } } });
  assert.equal(key.status, 200);
  assert.equal(stored(key.body.user.id), undefined);
});
