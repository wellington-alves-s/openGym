import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { startServer } from './trainer-harness.mjs';
import { createFileStore } from '../files.js';
import { fileRoutes } from '../file-routes.js';

const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
const coach = id => user(id, 'Coach ' + id, { role: 'trainer', trainerStatus: 'approved' });
const USERS = [
  user('owner001', 'Owner', { admin: true, owner: true }), coach('coachAAA'), coach('coachBBB'),
  user('stud0001', 'Ana', { role: 'student', trainerId: 'coachAAA' }),
  user('stud0002', 'Bia', { role: 'student', trainerId: 'coachBBB' }),
  user('solo0001', 'Solo')
];
const ON = { env: { TRAINER_MODE: '1' }, users: USERS };
const F = '/api/media/files/stud0001';
const ID = 'file00000001', ID2 = 'file00000002';
const PDF = Buffer.from('%PDF-1.4\nfile\n%%EOF\n');

const headers = (s, as) => ({ 'Content-Type': 'application/pdf', 'Sec-Fetch-Site': 'same-origin', ...(as ? { Cookie: s.mint(as) } : {}) });
const put = async (s, url, as, body = PDF) => { const r = await fetch(s.base + url, { method: 'PUT', headers: headers(s, as), body }); return { status: r.status, body: await r.json() }; };
const announce = (s, as, id = ID, over = {}) => s.call(F, { method: 'POST', as, body: { id, name: 'Hemograma', category: 'exam', ...over } });
const upload = async (s, as, id = ID) => { assert.equal((await announce(s, as, id)).status, 200); const r = await put(s, `${F}/${id}`, as); assert.equal(r.status, 201); return r; };
const list = async (s, as) => (await s.call(F, { as })).body.files;
const download = (s, as, id = ID) => fetch(`${s.base}${F}/${id}`, { headers: headers(s, as) });
const folder = s => path.join(s.dir, 'files', 'stud0001');

test('files: the trainer sends, the student sees and downloads it as an attachment', async t => {
  const s = await startServer(t, ON);
  await upload(s, 'coachAAA');
  const [file] = await list(s, 'stud0001');
  assert.deepEqual([file.name, file.category, file.by, file.type, file.size, 'trainerId' in file], ['Hemograma', 'exam', 'trainer', 'pdf', PDF.length, false]);
  const r = await download(s, 'stud0001');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.equal(r.headers.get('content-disposition'), `attachment; filename="${ID}.pdf"`);
  assert.match(r.headers.get('cache-control'), /no-store/);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), PDF);
});

test('files: nobody outside the link gets anything, on any route', async t => {
  const s = await startServer(t, ON);
  await upload(s, 'coachAAA');
  for (const as of ['coachBBB', 'stud0002', 'solo0001', 'owner001']) {
    assert.equal((await s.call(F, { as })).status, 404, as);
    assert.equal((await announce(s, as, ID2)).status, 404, as);
    assert.equal((await put(s, `${F}/${ID}`, as)).status, 404, as);
    assert.equal((await download(s, as)).status, 404, as);
    assert.equal((await s.call(`${F}/${ID}`, { method: 'DELETE', as })).status, 404, as);
  }
  assert.equal((await s.call(F)).status, 401);
  assert.equal((await list(s, 'stud0001')).length, 1);
});

test('files: a trainer deletes only what they sent, the student deletes anything', async t => {
  const s = await startServer(t, ON);
  await upload(s, 'coachAAA', ID);
  await upload(s, 'stud0001', ID2);
  assert.equal((await s.call(`${F}/${ID2}`, { method: 'DELETE', as: 'coachAAA' })).status, 404);
  assert.equal((await s.call(`${F}/${ID}`, { method: 'DELETE', as: 'stud0001' })).status, 200);
  assert.equal((await s.call(`${F}/${ID}`, { method: 'DELETE', as: 'coachAAA' })).status, 200);
  assert.deepEqual((await list(s, 'coachAAA')).map(f => f.id), [ID2]);
});

test('files: after the link ends the student keeps them and the trainer loses them', async t => {
  const s = await startServer(t, ON);
  await upload(s, 'coachAAA');
  await s.call('/api/student/unlink', { method: 'POST', body: {}, as: 'stud0001' });
  assert.equal((await s.call(F, { as: 'coachAAA' })).status, 404);
  assert.equal((await list(s, 'stud0001')).length, 1);
  assert.equal((await download(s, 'stud0001')).status, 200);
  const r = await announce(s, 'stud0001', ID2);
  assert.deepEqual([r.status, r.body.code], [400, 'not-linked']);
  assert.equal((await s.call(`${F}/${ID}`, { method: 'DELETE', as: 'stud0001' })).status, 200);
});

test('files: deleting the trainer keeps them, deleting the student removes them', async t => {
  const s = await startServer(t, ON);
  await upload(s, 'coachAAA');
  const remove = id => s.call('/api/admin/user/delete', { method: 'POST', body: { id }, as: 'owner001' });
  assert.equal((await remove('coachAAA')).status, 200);
  assert.equal(fs.existsSync(path.join(folder(s), ID)), true);
  assert.equal((await remove('stud0001')).status, 200);
  assert.equal(fs.existsSync(folder(s)), false);
});

test('files: the log and the audit never carry a name', async t => {
  const s = await startServer(t, ON);
  await upload(s, 'coachAAA');
  await (await download(s, 'coachAAA')).arrayBuffer();
  await s.call(`${F}/${ID}`, { method: 'DELETE', as: 'coachAAA' });
  const audit = fs.readFileSync(path.join(s.dir, 'audit.log'), 'utf8');
  for (const ev of ['file.add', 'file.read', 'file.delete']) assert.match(audit, new RegExp(ev));
  assert.doesNotMatch(audit + s.log(), /Hemograma/);
});

test('files: the 61st upload of the hour waits', async t => {
  const s = await startServer(t, ON);
  await announce(s, 'coachAAA');
  for (let i = 0; i < 60; i++) assert.notEqual((await put(s, `${F}/${ID}`, 'coachAAA')).status, 429);
  const r = await put(s, `${F}/${ID}`, 'coachAAA');
  assert.deepEqual([r.status, r.body.code], [429, 'locked']);
});

test('files: a refusal before the body is read still arrives', async t => {
  const s = await startServer(t, ON);
  const big = Buffer.alloc(10 * 1048576);
  assert.equal((await put(s, `${F}/${ID}`, undefined, big)).status, 401);
  assert.equal((await put(s, `${F}/${ID}`, 'coachBBB', big)).status, 404);
});

test('files: a slow upload outlives the body deadline', async t => {
  const s = await startServer(t, { env: { TRAINER_MODE: '1', BODY_TIMEOUT_MS: '300' }, users: USERS });
  await announce(s, 'coachAAA');
  const status = await new Promise((resolve, reject) => {
    const r = http.request(`${s.base}${F}/${ID}`, { method: 'PUT', headers: { ...headers(s, 'coachAAA'), 'Content-Length': PDF.length } }, res => { res.resume(); resolve(res.statusCode); });
    r.on('error', reject);
    r.write(PDF.subarray(0, 5));
    setTimeout(() => r.end(PDF.subarray(5)), 900);
  });
  assert.equal(status, 201);
});

test('files: with trainer mode off there are no routes and nothing is touched', async t => {
  const index = JSON.stringify({ files: [] });
  const s = await startServer(t, { users: USERS, files: { 'files/stud0001/index.json': index } });
  assert.equal((await s.call(F, { as: 'stud0001' })).status, 404);
  assert.equal(fs.readFileSync(path.join(folder(s), 'index.json'), 'utf8'), index);
});

test('files: one notification, to the other side, when the bytes are in', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-files-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = createFileStore({ dir, minFreeMB: 0 });
  const pushed = [];
  const routes = fileRoutes({
    files, db: { users: USERS }, readSession: r => USERS.find(u => u.id === r.as), readBody: async r => r.body,
    json: () => {}, audit: () => {}, sendFile: async () => {}, budget: { take: () => 0 },
    sendPush: async (to, payload) => pushed.push([to, payload.open]), langOf: () => 'en'
  });
  const at = { fileStudent: 'stud0001', fileId: ID };
  await routes['POST /api/media/files/{student}']({ ...at, as: 'coachAAA', body: { id: ID, name: 'Plan', category: 'diet' } }, {});
  assert.deepEqual(pushed, []);
  const bytes = () => Object.assign(Readable.from([PDF]), { ...at, as: 'coachAAA', headers: { 'content-length': String(PDF.length) } });
  await routes['PUT /api/media/files/{student}/{id}'](bytes(), {});
  await routes['PUT /api/media/files/{student}/{id}'](bytes(), {});
  assert.deepEqual(pushed, [['stud0001', '#/files']]);
});

test('files: a link that ends while the bytes arrive writes nothing, whoever is sending', async t => {
  for (const as of ['stud0001', 'coachAAA']) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-files-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const files = createFileStore({ dir, minFreeMB: 0 });
    const users = structuredClone(USERS);
    const pushed = [];
    const routes = fileRoutes({
      files, db: { users }, readSession: r => users.find(u => u.id === r.as), readBody: async r => r.body,
      json: () => {}, audit: () => {}, sendFile: async () => {}, budget: { take: () => 0 },
      sendPush: async to => pushed.push(to), langOf: () => 'en'
    });
    const at = { fileStudent: 'stud0001', fileId: ID, as };
    await routes['POST /api/media/files/{student}']({ ...at, body: { id: ID, name: 'Plan', category: 'diet' } }, {});
    async function* body() {
      yield PDF.subarray(0, 5);
      delete users.find(u => u.id === 'stud0001').trainerId;
      yield PDF.subarray(5);
    }
    const req = Object.assign(Readable.from(body()), { ...at, headers: { 'content-length': String(PDF.length) } });
    await assert.rejects(routes['PUT /api/media/files/{student}/{id}'](req, {}), e => e.code === 'not-found', as);
    assert.deepEqual(files.list('stud0001'), []);
    assert.deepEqual(pushed, []);
  }
});

test('files: a linked trainer never sees what was exchanged with another', async t => {
  const old = { id: ID, name: 'Antigo', category: 'exam', by: 'trainer', trainerId: 'coachBBB', type: 'pdf', size: PDF.length, at: 1 };
  const s = await startServer(t, { ...ON, files: { 'files/stud0001/index.json': JSON.stringify({ files: [old] }), [`files/stud0001/${ID}`]: PDF } });
  assert.deepEqual((await s.call(F, { as: 'coachAAA' })).body, { files: [], bytes: 0, count: 0 });
  assert.deepEqual(await list(s, 'coachAAA'), []);
  assert.equal((await download(s, 'coachAAA')).status, 404);
  assert.equal((await s.call(`${F}/${ID}`, { method: 'DELETE', as: 'coachAAA' })).status, 404);
  const mine = (await s.call(F, { as: 'stud0001' })).body;
  assert.deepEqual([mine.bytes, mine.count], [PDF.length, 1]);
  assert.equal((await list(s, 'stud0001')).length, 1);
  assert.equal((await download(s, 'stud0001')).status, 200);
});

test('files: MEDIA_UPLOADS=0 does not switch them off', async t => {
  const s = await startServer(t, { env: { TRAINER_MODE: '1', MEDIA_UPLOADS: '0' }, users: USERS });
  await upload(s, 'stud0001');
  assert.equal((await list(s, 'coachAAA')).length, 1);
});

test('files: only the sender can send the bytes of an announcement', async t => {
  const s = await startServer(t, ON);
  await announce(s, 'coachAAA');
  assert.equal((await put(s, `${F}/${ID}`, 'stud0001')).status, 404);
  assert.equal((await download(s, 'stud0001')).status, 404);
  assert.deepEqual(await list(s, 'stud0001'), []);
  assert.equal((await put(s, `${F}/${ID}`, 'coachAAA')).status, 201);
});

test('files: a notification that cannot be made does not fail a stored upload', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-files-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.mock.method(console, 'error', () => {});
  const files = createFileStore({ dir, minFreeMB: 0 });
  const sent = [];
  const routes = fileRoutes({
    files, db: { users: USERS }, readSession: r => USERS.find(u => u.id === r.as), readBody: async r => r.body,
    json: (_, status) => sent.push(status), audit: () => {}, sendFile: async () => {}, budget: { take: () => 0 },
    sendPush: async () => {}, langOf: () => { throw new Error('unreadable'); }
  });
  const at = { fileStudent: 'stud0001', fileId: ID, as: 'stud0001' };
  await routes['POST /api/media/files/{student}']({ ...at, body: { id: ID, name: 'Exam', category: 'exam' } }, {});
  await routes['PUT /api/media/files/{student}/{id}'](Object.assign(Readable.from([PDF]), { ...at, headers: {} }), {});
  assert.deepEqual(sent, [200, 201]);
});

test('files: deleting a student removes them with trainer mode off too', async t => {
  const s = await startServer(t, { users: USERS, files: { 'files/stud0001/index.json': '{"files":[]}', [`files/stud0001/${ID}`]: PDF } });
  assert.equal((await s.call('/api/admin/user/delete', { method: 'POST', body: { id: 'stud0001' }, as: 'owner001' })).status, 200);
  assert.equal(fs.existsSync(folder(s)), false);
});

test('files: an id that differs only in case cannot replace, read or delete the other side\'s file', async t => {
  const s = await startServer(t, ON);
  const id = 'abcdefgh01', twin = 'ABCDEFGH01';
  const other = Buffer.from('%PDF-1.4\nother\n%%EOF\n');
  for (const [owner, intruder] of [['stud0001', 'coachAAA'], ['coachAAA', 'stud0001']]) {
    await upload(s, owner, id);
    const r = await announce(s, intruder, twin);
    assert.deepEqual([r.status, r.body.code], [409, 'file-taken'], intruder);
    assert.equal((await put(s, `${F}/${twin}`, intruder, other)).status, 404, intruder);
    assert.equal((await download(s, intruder, twin)).status, 404, intruder);
    assert.equal((await s.call(`${F}/${twin}`, { method: 'DELETE', as: intruder })).status, 200, intruder);   // nothing by that id
    assert.deepEqual((await list(s, owner)).map(f => f.id), [id], intruder);
    assert.deepEqual(Buffer.from(await (await download(s, owner, id)).arrayBuffer()), PDF, intruder);
    assert.equal((await s.call(`${F}/${id}`, { method: 'DELETE', as: owner })).status, 200);
  }
});
