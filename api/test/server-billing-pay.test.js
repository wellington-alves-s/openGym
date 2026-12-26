/* The public payment link, the student's own invoices and the plan a billing block holds back, against the real server. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './trainer-harness.mjs';
import { DEFAULT_SETTINGS, EMPTY_FILE, addDays, clockIn, newInvoice } from '../billing.js';

const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
const coach = (id, extra = {}) => user(id, 'Coach ' + id, { role: 'trainer', trainerStatus: 'approved', ...extra });
const student = (id, trainerId = 'coachAAA') => user(id, 'Student ' + id, { role: 'student', trainerId });
const USERS = [
  coach('coachAAA'), coach('coachOFF', { disabled: true }), coach('coachNEW', { trainerStatus: 'pending' }),
  student('stud0001'), student('stud0002'), student('studOFF1', 'coachOFF'), student('studNEW1', 'coachNEW'),
  user('studLOOSE', 'Loose', { role: 'student' }), user('plain001', 'Plain')
];
const today = clockIn('UTC').date;
const PIX = { keyType: 'email', key: 'ana@example.com', name: 'Ana', city: 'Recife' };
const invoice = (over = {}) => ({ ...newInvoice({ amount: 7700, due: addDays(today, 3), description: 'Seeded' }, today), ...over });
const late = () => invoice({ due: addDays(today, -30) });
const withInvoices = (...invoices) => ({ ...EMPTY_FILE(), invoices });
const blocked = (...invoices) => ({ ...withInvoices(...invoices), block: { on: true } });

const bundle = id => ({ opengym_plan: 1, unit: 'kg', week: { 1: 'r1' }, routines: [{ id: 'r1', name: 'A', ex: [{ id }] }], customEx: [] });
const program = id => ({ start: null, phases: [{ id: 'p1', name: '', weeks: 4, bundle: bundle(id) }] });
// `n` published versions, each naming its number, and a draft ready to publish.
const plan = n => ({
  _rev: 1, draft: { program: program('draft'), updated: 1 }, current: n || null,
  versions: Array.from({ length: n }, (_, i) => ({ v: i + 1, at: i + 1, note: '', program: program('ex' + (i + 1)) }))
});

// `billing` and `rx` are files by student id, `pix: null` a trainer with no key.
const RECORDS = [['coachAAA', 'stud0001'], ['coachAAA', 'stud0002'], ['coachOFF', 'studOFF1'], ['coachNEW', 'studNEW1']];
function start(t, { billing = {}, rx = {}, pix = PIX } = {}) {
  const files = {};
  for (const [tr, id] of RECORDS) {
    files[`trainers/${tr}/billing-settings.json`] = JSON.stringify({ ...DEFAULT_SETTINGS(), pix });
    files[`trainers/${tr}/students/${id}.json`] = JSON.stringify({ id, name: 'Name ' + id, status: 'active', created: 1, linkedAt: 2, _rev: 1 });
    if (billing[id]) files[`trainers/${tr}/billing/${id}.json`] = JSON.stringify(billing[id]);
    if (rx[id]) files[`trainers/${tr}/rx/${id}.json`] = JSON.stringify(rx[id]);
  }
  return startServer(t, { env: { TRAINER_MODE: '1' }, users: USERS, files });
}

const NOT_FOUND = { error: 'not found' };
async function send(s, method, url, body, as) {
  const r = await s.call(url, { method, body, as });
  assert.equal(r.headers.get('cache-control'), 'no-store', `${method} ${url}`);
  return r;
}
const pay = (s, code) => send(s, 'GET', `/api/pay/${code}`);
const report = (s, code) => send(s, 'POST', `/api/pay/${code}/reported`, {});
const mine = (s, as) => send(s, 'GET', '/api/student/invoices', undefined, as);
const act = (s, inv, action, body = {}) => send(s, 'POST', `/api/trainer/students/stud0001/billing/invoices/${inv.id}/${action}`, body, 'coachAAA');
const block = (s, on) => send(s, 'PUT', '/api/trainer/students/stud0001/billing/block', { on }, 'coachAAA');
const rev = async s => (await send(s, 'GET', '/api/student/rx/rev', undefined, 'stud0001')).body;
const RX = '/api/trainer/students/stud0001/rx';
const trainerRx = async s => (await send(s, 'GET', RX, undefined, 'coachAAA')).body.rx;
const publish = async s => send(s, 'POST', `${RX}/publish`, { _rev: (await trainerRx(s))._rev }, 'coachAAA');
const fileOf = (s, kind) => path.join(s.dir, 'trainers', 'coachAAA', kind, 'stud0001.json');
const auditOf = (s, ev) => fs.readFileSync(path.join(s.dir, 'audit.log'), 'utf8').trim().split('\n').map(JSON.parse).filter(e => e.ev === ev);

test('pay: a good code shows the invoice and the key, and nothing about the student', async t => {
  const open = invoice({ planId: 'p1', cycle: today }), old = late(), paid = invoice({ status: 'paid', paid: today, method: 'cash' });
  const s = await start(t, { billing: { stud0001: withInvoices(open, old, paid) } });
  const r = await pay(s, open.code);
  assert.deepEqual([r.status, r.body], [200, {
    trainerName: 'Coach coachAAA', description: 'Seeded', amount: 7700, due: open.due, status: 'open',
    overdue: false, paid: null, txid: open.id, pix: { key: 'ana@example.com', name: 'Ana', city: 'Recife' }
  }]);
  assert.equal((await pay(s, old.code)).body.overdue, true);
  const p = (await pay(s, paid.code)).body;
  assert.deepEqual([p.status, p.paid, p.overdue], ['paid', today, false]);
});

test('pay: a cancelled invoice, an unknown code and a trainer who is not approved answer alike', async t => {
  const gone = invoice({ status: 'cancelled', cancelled: today }), off = invoice(), pending = invoice();
  const s = await start(t, { billing: { stud0001: withInvoices(gone), studOFF1: withInvoices(off), studNEW1: withInvoices(pending) } });
  for (const code of [gone.code, 'nothing', off.code, pending.code]) {
    for (const r of [await pay(s, code), await report(s, code)]) assert.deepEqual([r.status, r.body], [404, NOT_FOUND]);
  }
});

test('pay: wrong codes pause the address, even for a good one', async t => {
  const inv = invoice();
  const s = await start(t, { billing: { stud0001: withInvoices(inv) } });
  for (let i = 0; i < 21; i++) assert.equal((await pay(s, 'wrong' + i)).status, 404);
  for (const r of [await pay(s, 'wrong'), await pay(s, inv.code), await report(s, inv.code)]) assert.deepEqual([r.status, r.body.code], [429, 'locked']);
});

test('pay: "I have paid" moves an open invoice to review, once', async t => {
  const inv = invoice(), paid = invoice({ status: 'paid', paid: today, method: 'pix' });
  const s = await start(t, { billing: { stud0001: withInvoices(inv, paid) } });
  const first = await report(s, inv.code);
  assert.deepEqual([first.status, first.body.status, first.body.txid], [200, 'review', inv.id]);
  const before = fs.readFileSync(fileOf(s, 'billing'), 'utf8');
  const again = await report(s, inv.code);
  assert.deepEqual([again.status, again.body], [200, first.body]);
  assert.equal(fs.readFileSync(fileOf(s, 'billing'), 'utf8'), before);
  const refused = await report(s, paid.code);
  assert.deepEqual([refused.status, refused.body.code], [409, 'bad-transition']);

  const lines = auditOf(s, 'pay.reported');
  assert.deepEqual(lines.map(e => [e.msg, e.tgt, e.uid]), [[inv.id, 'stud0001', undefined]]);
  for (const text of [JSON.stringify(lines), s.log()]) assert.ok(!text.includes(inv.code));
});

test('pay: another site cannot report a payment', async t => {
  const inv = invoice();
  const s = await start(t, { billing: { stud0001: withInvoices(inv) } });
  const r = await fetch(`${s.base}/api/pay/${inv.code}/reported`, { method: 'POST', headers: { Origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
  assert.equal((await pay(s, inv.code)).body.status, 'open');
  assert.ok(!s.log().includes(inv.code));
});

test('pay: with no Pix key there is nothing to report', async t => {
  const inv = invoice(), review = invoice({ status: 'review', reported: today });
  const s = await start(t, { pix: null, billing: { stud0001: withInvoices(inv, review) } });
  assert.equal((await pay(s, inv.code)).body.pix, null);
  const r = await report(s, inv.code);
  assert.deepEqual([r.status, r.body.code], [400, 'no-pix']);
  assert.equal((await pay(s, inv.code)).body.status, 'open');
  assert.equal((await report(s, review.code)).status, 200, 'reported before the key went: still a repeat');
});

test('student invoices: only the caller\'s own, without the cancelled ones', async t => {
  const inv = { ...late(), planId: 'p1', cycle: today }, other = invoice();
  const s = await start(t, { billing: { stud0001: blocked(inv, invoice({ status: 'cancelled' })), stud0002: withInvoices(other) } });
  assert.deepEqual((await mine(s, 'stud0001')).body, {
    invoices: [{ code: inv.code, amount: 7700, due: inv.due, description: 'Seeded', status: 'open', overdue: true, paid: null }],
    today, advanceDays: 5, paused: true
  });
  const b = (await mine(s, 'stud0002')).body;
  assert.deepEqual([b.invoices.map(x => x.code), b.paused], [[other.code], false]);
  for (const as of ['coachAAA', 'plain001', 'studLOOSE']) assert.deepEqual([(await mine(s, as)).status, (await mine(s, as)).body], [404, NOT_FOUND], as);
  assert.equal((await mine(s)).status, 401);
});

test('a student who deletes the account leaves the invoices, and their links, behind', async t => {
  const inv = invoice();
  const settings = { ...DEFAULT_SETTINGS(), pix: PIX, plans: [{ id: 'p1', name: 'Mensal', amount: 100, cycle: 'monthly' }] };
  const file = { ...withInvoices(inv), subscription: { planId: 'p1', day: 1, next: addDays(today, 40) } };
  const s = await start(t, { billing: { stud0001: file } });
  fs.writeFileSync(path.join(s.dir, 'trainers', 'coachAAA', 'billing-settings.json'), JSON.stringify(settings));
  const token = s.mint('stud0001').replace('gymsid=', '');
  const del = await fetch(`${s.base}/api/account/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ name: 'Student stud0001' }) });
  assert.equal(del.status, 200, await del.text());
  const left = (await send(s, 'GET', '/api/trainer/billing', undefined, 'coachAAA')).body.students.find(x => x.id === 'stud0001');
  assert.deepEqual([left.gone, left.subscription, left.invoices.map(x => x.id)], [true, null, [inv.id]]);
  assert.equal((await pay(s, inv.code)).status, 200);
});

test('block: the student keeps the version of that moment, and never goes back to it once newer was served', async t => {
  const inv = late();
  const s = await start(t, { billing: { stud0001: withInvoices(inv) }, rx: { stud0001: plan(1) } });
  assert.equal((await block(s, true)).body.student.block.paused, true);
  assert.equal((await publish(s)).body.v, 2);
  assert.deepEqual(await rev(s), { v: 1 });
  const rx = (await send(s, 'GET', '/api/student/rx', undefined, 'stud0001')).body;
  assert.deepEqual([rx.v, rx.program], [1, program('ex1')]);
  const view = await trainerRx(s);
  assert.deepEqual([view.current, view.versions.map(x => x.v)], [2, [1, 2]], 'the trainer sees the plan as it is');

  assert.equal((await report(s, inv.code)).status, 200);
  assert.deepEqual(await rev(s), { v: 2 });
  assert.equal((await act(s, inv, 'deny')).body.student.block.paused, true);
  assert.deepEqual(await rev(s), { v: 2 });
  await publish(s);
  assert.deepEqual(await rev(s), { v: 2 });
  await act(s, inv, 'pay', { method: 'cash' });
  assert.deepEqual(await rev(s), { v: 3 });
});

test('block: turned on for a student long overdue, it holds the current version', async t => {
  const s = await start(t, { billing: { stud0001: withInvoices(late()) }, rx: { stud0001: plan(3) } });
  await block(s, true);
  assert.deepEqual(await rev(s), { v: 3 });
});

test('block: a plan first published during it is not served', async t => {
  const s = await start(t, { billing: { stud0001: blocked(late()) }, rx: { stud0001: plan(0) } });
  assert.equal((await publish(s)).body.v, 1);
  assert.deepEqual(await rev(s), { v: null });
  assert.deepEqual((await send(s, 'GET', '/api/student/rx', undefined, 'stud0001')).body, { v: null });
});

test('block: publishing past the version limit keeps the one being served', async t => {
  const file = blocked(late());
  file.block.frozen = 1;
  const s = await start(t, { billing: { stud0001: file }, rx: { stud0001: plan(50) } });
  assert.equal((await publish(s)).body.v, 51);
  assert.deepEqual((await trainerRx(s)).versions.map(x => x.v).slice(0, 2), [1, 3]);
  assert.deepEqual((await send(s, 'GET', '/api/student/rx', undefined, 'stud0001')).body.program, program('ex1'));
});

test('block: a frozen version that is not on file is an error, never "no plan"', async t => {
  const file = blocked(late());
  file.block.frozen = 7;
  const s = await start(t, { billing: { stud0001: file }, rx: { stud0001: plan(2) } });
  const both = async () => [(await send(s, 'GET', '/api/student/rx/rev', undefined, 'stud0001')).status, (await send(s, 'GET', '/api/student/rx', undefined, 'stud0001')).status];
  assert.deepEqual(await both(), [500, 500]);
  fs.rmSync(fileOf(s, 'rx'));
  assert.deepEqual(await both(), [500, 500], 'nor is a plan file that is gone');
});

test('block: a billing file that cannot be read is an error, never "no block"', async t => {
  const s = await start(t, { billing: { stud0001: blocked(late()) }, rx: { stud0001: plan(1) } });
  const { _rev } = await trainerRx(s);
  const f = fileOf(s, 'billing'), before = fs.readFileSync(fileOf(s, 'rx'), 'utf8');
  // Damaged, then a read error carrying a system code (EISDIR), which is not one of rx.js's refusals.
  for (const breakIt of [() => fs.writeFileSync(f, '{broken'), () => { fs.rmSync(f); fs.mkdirSync(f); }]) {
    breakIt();
    for (const [method, url, body, as] of [
      ['GET', '/api/student/rx/rev', undefined, 'stud0001'], ['GET', '/api/student/rx', undefined, 'stud0001'], ['GET', '/api/student/invoices', undefined, 'stud0001'],
      ['POST', `${RX}/publish`, { _rev }, 'coachAAA'], ['POST', `${RX}/restore`, { _rev, v: 1 }, 'coachAAA']
    ]) assert.equal((await send(s, method, url, body, as)).status, 500, url);
  }
  assert.equal(fs.readFileSync(fileOf(s, 'rx'), 'utf8'), before);
});
