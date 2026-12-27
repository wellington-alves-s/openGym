import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createFileStore, sniffFile, LIMITS } from '../files.js';

const STU = 'stud00000001';
const A = 'file00000001', B = 'file00000002';
const PDF = Buffer.from('%PDF-1.4\nfile\n%%EOF\n');
const req = buf => Object.assign(Readable.from([buf]), { headers: { 'content-length': String(buf.length) } });
const meta = (id, over = {}) => ({ id, name: 'Exam', category: 'exam', by: 'trainer', trainerId: 'coachAAA', ...over });
const open = (t, opts = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-files-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const clock = { at: 1000000 };
  return { dir, clock, store: createFileStore({ dir, minFreeMB: 0, now: () => clock.at, ...opts }) };
};
const send = (store, id, buf = PDF) => { store.announce(STU, meta(id)); return store.receive(STU, id, req(buf), { still: () => true }); };
const refused = code => e => e.code === code;
const tmpLeft = dir => fs.existsSync(path.join(dir, STU, '.tmp')) ? fs.readdirSync(path.join(dir, STU, '.tmp')) : [];

test('sniffFile knows PDF, JPG, PNG and WebP and nothing else', () => {
  assert.equal(sniffFile(PDF), 'pdf');
  assert.equal(sniffFile(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
  assert.equal(sniffFile(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png');
  assert.equal(sniffFile(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'webp');
  for (const other of ['GIF89a', '\0\0\0\x18ftypisom', 'hello', '']) assert.equal(sniffFile(Buffer.from(other)), null, other);
});

test('a file shows only once its bytes are in, and sent again it stays one', async t => {
  const { store } = open(t);
  store.announce(STU, meta(A));
  assert.deepEqual(store.list(STU), []);
  const first = await store.receive(STU, A, req(PDF), { still: () => true });
  assert.deepEqual([first.existed, first.entry.type, first.entry.size], [false, 'pdf', PDF.length]);
  assert.equal((await store.receive(STU, A, req(PDF), { still: () => true })).existed, true);
  assert.equal(store.list(STU).length, 1);
  assert.equal(store.announce(STU, meta(A)).existed, true);
});

test('an id announced again by another sender, or with another name or category, is refused', t => {
  const { store } = open(t);
  store.announce(STU, meta(A));
  for (const over of [{ by: 'student' }, { trainerId: 'coachBBB' }, { name: 'Other' }, { category: 'diet' }]) {
    assert.throws(() => store.announce(STU, meta(A, over)), e => e.code === 'file-taken' && e.status === 409);
  }
});

test('hostile ids and bad names touch no disk', t => {
  const { dir, store } = open(t);
  for (const id of ['..', '../x', 'a/b', '', 'x'.repeat(41)]) {
    assert.throws(() => store.announce(STU, meta(id)), refused('bad-id'), id);
    assert.throws(() => store.announce(id, meta(A)), refused('bad-id'), id);
    assert.equal(store.get(id, A), null);
  }
  for (const name of ['', '  ', 'a/b', 'a\\b', 'a\nb', 'x'.repeat(121), 'a\ud800', '\udc00b', 'a\u202egpj', '\u202ab', 'a\u2066b', 'a\u2069']) assert.throws(() => store.announce(STU, meta(A, { name })), refused('bad-name'), JSON.stringify(name));
  assert.throws(() => store.announce(STU, meta(A, { category: 'food' })), refused('bad-category'));
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a wrong type, a big file and a full store are refused and leave nothing', async t => {
  const { dir, store } = open(t, { limits: { ...LIMITS, fileBytes: 100, totalBytes: 150 } });
  const pdf = n => Buffer.concat([PDF, Buffer.alloc(n - PDF.length)]);
  await assert.rejects(send(store, A, Buffer.from('GIF89a......')), refused('media-type'));
  await assert.rejects(send(store, A, pdf(101)), refused('media-too-large'));
  await send(store, A, pdf(80));
  await assert.rejects(send(store, B, pdf(80)), refused('files-quota'));
  assert.equal(store.list(STU).length, 1);
  assert.deepEqual(tmpLeft(dir), []);
});

test('the count limit counts files and announcements still waiting', t => {
  const { store } = open(t, { limits: { ...LIMITS, count: 2 } });
  store.announce(STU, meta(A)); store.announce(STU, meta(B));
  assert.throws(() => store.announce(STU, meta('file00000003')), refused('too-many-files'));
});

test('an announcement with no bytes expires after an hour', async t => {
  const { clock, store } = open(t);
  store.announce(STU, meta(A));
  clock.at += 3600001;
  assert.equal(store.get(STU, A), null);
  await assert.rejects(store.receive(STU, A, req(PDF), { still: () => true }), refused('not-found'));
});

test('permission lost while the bytes arrive writes nothing', async t => {
  const { dir, store } = open(t);
  store.announce(STU, meta(A));
  await assert.rejects(store.receive(STU, A, req(PDF), { still: () => false }), refused('not-found'));
  assert.deepEqual(store.list(STU), []);
  assert.equal(fs.existsSync(store.pathOf(STU, A)), false);
  assert.deepEqual(tmpLeft(dir), []);
});

test('a damaged index is an error and is never written over', t => {
  const { dir, store } = open(t);
  fs.mkdirSync(path.join(dir, STU));
  const index = path.join(dir, STU, 'index.json');
  fs.writeFileSync(index, 'not json');
  assert.throws(() => store.list(STU));
  assert.throws(() => store.announce(STU, meta(A)));
  assert.equal(fs.readFileSync(index, 'utf8'), 'not json');
});

test('remove takes the entry and the bytes; removeStudent takes the folder; cleanTmp the leftovers', async t => {
  const { dir, store } = open(t);
  await send(store, A);
  assert.equal(store.remove(STU, A), true);
  assert.equal(fs.existsSync(store.pathOf(STU, A)), false);
  assert.equal(store.remove(STU, A), false);
  fs.mkdirSync(path.join(dir, STU, '.tmp'), { recursive: true });
  fs.writeFileSync(path.join(dir, STU, '.tmp', 'left'), 'x');
  assert.equal(store.cleanTmp(), 1);
  store.removeStudent('..');
  store.removeStudent(STU);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a third upload for a student at once is busy, and both slots come back', async t => {
  const { store } = open(t);
  const C = 'file00000003';
  for (const id of [A, B, C]) store.announce(STU, meta(id));
  const held = () => Object.assign(new Readable({ read() {} }), { headers: {} });
  const put = (id, r) => store.receive(STU, id, r, { still: () => true });
  const finish = r => { r.push(PDF); r.push(null); };
  const one = held(), two = held();
  const first = put(A, one), second = put(B, two);
  await assert.rejects(put(C, req(PDF)), e => e.code === 'busy' && e.status === 429);
  const lost = assert.rejects(second, /gone/);
  finish(one);
  two.destroy(new Error('gone'));
  await first;
  await lost;
  // one ended well and one lost its client: both places are free again
  const three = held(), four = held();
  const again = [put(B, three), put(C, four)];
  finish(three); finish(four);
  await Promise.all(again);
  assert.equal(store.list(STU).length, 3);
});

test('accents, emoji and right-to-left letters are fine in a name', t => {
  const { store } = open(t);
  for (const [i, name] of ['Avaliação', 'Dieta 💪', 'בדיקה'].entries()) {
    assert.equal(store.announce(STU, meta('file0000001' + i, { name })).entry.name, name);
  }
});

// An upload with no declared length, held open: `during` runs once it is under way, then the bytes end.
async function midUpload(store, id, during) {
  const r = Object.assign(new Readable({ read() {} }), { headers: {} });
  const done = store.receive(STU, id, r, { still: () => true });
  r.push(PDF.subarray(0, 5));
  await new Promise(resolve => setImmediate(resolve));
  await during();
  r.push(PDF.subarray(5));
  r.push(null);
  return done;
}

test('an id announced again by another sender mid-upload does not get the first one\'s bytes', async t => {
  for (const over of [{ by: 'student' }, { trainerId: 'coachBBB' }]) {
    const { dir, store } = open(t);
    store.announce(STU, meta(A));
    await assert.rejects(midUpload(store, A, () => {
      store.remove(STU, A);
      store.announce(STU, meta(A, over));
    }), refused('not-found'));
    assert.deepEqual([store.get(STU, A).by, store.get(STU, A).trainerId, store.get(STU, A).type], [over.by || 'trainer', over.trainerId || 'coachAAA', undefined]);
    assert.equal(fs.existsSync(store.pathOf(STU, A)), false);
    assert.deepEqual(tmpLeft(dir), []);
  }
});

test('the space left is judged again when the bytes are in', async t => {
  const { dir, store } = open(t, { limits: { ...LIMITS, totalBytes: PDF.length + 5 } });
  store.announce(STU, meta(A)); store.announce(STU, meta(B));
  await assert.rejects(midUpload(store, A, () => store.receive(STU, B, req(PDF), { still: () => true })), refused('files-quota'));
  assert.deepEqual(store.list(STU).map(f => f.id), [B]);
  assert.equal(fs.existsSync(store.pathOf(STU, A)), false);
  assert.deepEqual(tmpLeft(dir), []);
});

test('a file removed while its bytes arrive stays removed', async t => {
  const { dir, store } = open(t);
  store.announce(STU, meta(A));
  await assert.rejects(midUpload(store, A, () => store.remove(STU, A)), refused('not-found'));
  assert.deepEqual(store.list(STU), []);
  assert.equal(fs.existsSync(store.pathOf(STU, A)), false);
  assert.deepEqual(tmpLeft(dir), []);
});

// On NTFS, on macOS and on a bind mount from either, both ids name one file.
test('an id that differs only in case is taken, and reaches nobody else\'s bytes', async t => {
  const { store } = open(t);
  const id = 'abcdefgh01', twin = 'ABCDEFGH01';
  store.announce(STU, meta(id));
  assert.throws(() => store.announce(STU, meta(twin)), refused('file-taken'));   // still waiting for its bytes
  await store.receive(STU, id, req(PDF), { still: () => true });
  assert.throws(() => store.announce(STU, meta(twin)), e => e.code === 'file-taken' && e.status === 409);
  assert.equal(store.get(STU, twin), null);
  await assert.rejects(store.receive(STU, twin, req(Buffer.from('%PDF-other')), { still: () => true }), refused('not-found'));
  assert.equal(store.remove(STU, twin), false);
  assert.deepEqual(store.list(STU).map(f => f.id), [id]);
  assert.deepEqual(fs.readFileSync(store.pathOf(STU, id)), PDF);
  store.remove(STU, id);
  assert.equal(store.announce(STU, meta(twin)).existed, false);   // free once the file is gone
});

test('bytes a crash left without an entry do not block a retry', async t => {
  const { store } = open(t);
  store.announce(STU, meta(A));
  fs.writeFileSync(store.pathOf(STU, A), 'left by a crash');
  assert.equal((await store.receive(STU, A, req(PDF), { still: () => true })).existed, false);
  assert.deepEqual(fs.readFileSync(store.pathOf(STU, A)), PDF);
});
