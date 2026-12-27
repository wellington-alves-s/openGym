/* The trainer's billing routes, against the real server. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './trainer-harness.mjs';
import { DEFAULT_SETTINGS, EMPTY_FILE, addDays, clockIn, newInvoice } from '../billing.js';

const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
const coach = id => user(id, 'Coach ' + id, { role: 'trainer', trainerStatus: 'approved' });
const student = (id, extra = {}) => user(id, 'Student ' + id, { role: 'student', trainerId: 'coachAAA', ...extra });
const USERS = [
  user('owner001', 'Owner', { admin: true, owner: true }),
  coach('coachAAA'), coach('coachBBB'),
  student('stud0001'), student('dis00001', { disabled: true }),
  user('plain001', 'Plain')
];
const record = (id, status, extra = {}) => ({ [`trainers/coachAAA/students/${id}.json`]: JSON.stringify({ id, name: 'Name ' + id, status, created: 1, _rev: 1, ...extra }) });
const FILES = {
  ...record('stud0001', 'active', { phone: '+55 11 91234-5678' }),
  ...record('invited01', 'invited'),
  ...record('dis00001', 'active'),
  ...record('gone0001', 'unlinked', { linkedAt: 5 })
};
const ON = { env: { TRAINER_MODE: '1' }, users: USERS, files: FILES };

const B = '/api/trainer/billing';
const of = (id = 'stud0001') => `/api/trainer/students/${id}/billing`;
const today = clockIn('UTC').date;
const PLAN = { name: 'Mensal', amount: 10000, cycle: 'monthly' };
const EXTRA = { amount: 4200, due: addDays(today, 3), description: 'Extra session' };
const PIX = { keyType: 'email', key: 'Ana@Example.com', name: 'Ana', city: 'Recife' };

// Every billing answer is no-store, so every call checks it.
async function send(s, method, url, body, as = 'coachAAA') {
  const r = await s.call(url, { method, body, as });
  assert.equal(r.headers.get('cache-control'), 'no-store', `${method} ${url}`);
  return r;
}
const get = (s, as) => send(s, 'GET', B, undefined, as);
const post = (s, url, body = {}, as) => send(s, 'POST', url, body, as);
const put = (s, url, body = {}, as) => send(s, 'PUT', url, body, as);
const entry = async (s, id = 'stud0001') => (await get(s)).body.students.find(x => x.id === id);
const add = async (s, id = 'stud0001', over = {}) => (await post(s, `${of(id)}/invoices`, { ...EXTRA, ...over })).body.student.invoices.at(-1);
const act = (s, inv, action, body = {}, id = 'stud0001') => post(s, `${of(id)}/invoices/${inv}/${action}`, body);
const plan = async (s, over = {}) => (await post(s, `${B}/plans`, { ...PLAN, ...over })).body.settings.plans.at(-1).id;
const subscribe = (s, planId, firstDue = today, id = 'stud0001') => put(s, `${of(id)}/subscription`, { planId, firstDue });

const billingPath = (s, id = 'stud0001') => path.join(s.dir, 'trainers', 'coachAAA', 'billing', id + '.json');
const onDisk = (s, id) => JSON.parse(fs.readFileSync(billingPath(s, id), 'utf8'));
function seed(s, file, id) {
  fs.mkdirSync(path.dirname(billingPath(s, id)), { recursive: true });
  fs.writeFileSync(billingPath(s, id), typeof file === 'string' ? file : JSON.stringify(file));
}
const invoice = (over = {}) => ({ ...newInvoice({ amount: 7700, due: today, description: 'Seeded' }, today), ...over });
const withInvoices = (...invoices) => ({ ...EMPTY_FILE(), invoices });
const auditLog = s => fs.readFileSync(path.join(s.dir, 'audit.log'), 'utf8').trim().split('\n').map(JSON.parse);

test('billing: without TRAINER_MODE no route exists', async t => {
  const s = await startServer(t, { ...ON, env: {} });
  for (const [method, url] of [['GET', B], ['GET', '/api/pay/x'], ['PUT', `${B}/settings`], ['POST', `${of()}/invoices`]]) {
    assert.equal((await s.call(url, { method, as: 'coachAAA', body: method === 'GET' ? undefined : {} })).status, 404, url);
  }
});

test('billing: only an approved trainer, and only on their own students', async t => {
  const s = await startServer(t, ON);
  assert.deepEqual([(await get(s, 'stud0001')).status, (await get(s, 'plain001')).status, (await get(s, null)).status], [404, 404, 401]);
  const inv = '0123456789abcdef0123';
  for (const [method, url] of [
    ['PUT', `${of()}/subscription`], ['PUT', `${of()}/block`], ['POST', `${of()}/invoices`], ['PUT', `${of()}/invoices/${inv}`],
    ...['confirm', 'deny', 'pay', 'undo', 'cancel'].map(a => ['POST', `${of()}/invoices/${inv}/${a}`])
  ]) {
    const r = await send(s, method, url, { planId: null, on: true, method: 'pix', ...EXTRA }, 'coachBBB');
    assert.deepEqual([r.status, r.body], [404, { error: 'not found' }], url);
  }
  assert.equal(fs.existsSync(path.join(s.dir, 'trainers', 'coachBBB', 'billing')), false);
});

test('billing: settings are checked, and the zone is stored only when Intl knows it', async t => {
  const s = await startServer(t, ON);
  const first = (await get(s)).body;
  assert.deepEqual([first.settings, first.today], [DEFAULT_SETTINGS(), today]);
  const saved = await put(s, `${B}/settings`, { pix: PIX, advanceDays: 3, blockDays: 10, tz: 'Pacific/Kiritimati' });
  assert.deepEqual(saved.body.settings, { pix: { ...PIX, key: 'ana@example.com' }, tz: 'Pacific/Kiritimati', advanceDays: 3, blockDays: 10, plans: [] });
  assert.equal((await get(s)).body.today, clockIn('Pacific/Kiritimati').date);
  for (const tz of ['Not/AZone', 'x'.repeat(65), 7]) {
    assert.equal((await put(s, `${B}/settings`, { pix: null, advanceDays: 3, blockDays: 10, tz })).body.settings.tz, 'Pacific/Kiritimati', String(tz));
  }
  assert.equal((await put(s, `${B}/settings`, { pix: null, advanceDays: 3, blockDays: 10, tz: 'Etc/GMT+12' })).status, 200);
  assert.equal((await get(s)).body.today, clockIn('Etc/GMT+12').date);
  const bad = await put(s, `${B}/settings`, { pix: { ...PIX, key: 'nope' }, advanceDays: 3, blockDays: 10 });
  assert.deepEqual([bad.status, bad.body.code], [400, 'bad-key']);
  assert.equal((await put(s, `${B}/settings`, { pix: null, advanceDays: 31, blockDays: 10 })).body.code, 'bad-days');
});

test('billing: the zone sent with a write decides what today is', async t => {
  const s = await startServer(t, ON);
  const id = await plan(s);
  const tz = 'America/Sao_Paulo';
  const r = await put(s, `${of()}/subscription`, { planId: id, firstDue: clockIn(tz).date, tz });
  assert.equal(r.status, 200);
  assert.equal((await get(s)).body.settings.tz, tz);
  // Whatever the hour: a zone still on yesterday takes its own today, one already on tomorrow refuses UTC's.
  const [zone, firstDue, want] = new Date().getUTCHours() < 12 ? ['Etc/GMT+12', clockIn('Etc/GMT+12').date, 200] : ['Etc/GMT-14', today, 400];
  assert.equal((await put(s, `${of('invited01')}/subscription`, { planId: id, firstDue, tz: zone })).status, want, zone);
});

test('billing: plans are kept, checked, limited, and not taken from a subscriber', async t => {
  const s = await startServer(t, ON);
  const id = await plan(s);
  assert.equal((await post(s, `${B}/plans`, { ...PLAN, amount: 10.5 })).body.code, 'bad-amount');
  const edited = await put(s, `${B}/plans/${id}`, { ...PLAN, name: 'Novo', amount: 12000 });
  assert.deepEqual(edited.body.settings.plans, [{ id, name: 'Novo', amount: 12000, cycle: 'monthly' }]);
  assert.equal((await put(s, `${B}/plans/nothing`, PLAN)).status, 404);
  assert.equal((await send(s, 'DELETE', `${B}/plans/nothing`)).status, 404);

  assert.equal((await subscribe(s, id)).status, 200);
  const used = await send(s, 'DELETE', `${B}/plans/${id}`);
  assert.deepEqual([used.status, used.body.code], [400, 'plan-in-use']);
  // A one-off plan has no next date: the change would end the subscription without saying so.
  assert.equal((await put(s, `${B}/plans/${id}`, { ...PLAN, cycle: 'once' })).body.code, 'plan-in-use');
  assert.equal((await put(s, `${of()}/subscription`, { planId: null })).body.student.subscription, null);
  assert.deepEqual((await send(s, 'DELETE', `${B}/plans/${id}`)).body.settings.plans, []);

  const plans = Array.from({ length: 50 }, (_, i) => ({ id: 'p' + i, ...PLAN }));
  fs.writeFileSync(path.join(s.dir, 'trainers', 'coachAAA', 'billing-settings.json'), JSON.stringify({ ...DEFAULT_SETTINGS(), plans }));
  assert.equal((await post(s, `${B}/plans`, PLAN)).body.code, 'too-many-plans');
});

test('billing: a subscription bills once, from today on', async t => {
  const s = await startServer(t, ON);
  const id = await plan(s);
  const once = await plan(s, { cycle: 'once' });
  assert.equal((await subscribe(s, id, addDays(today, -1))).body.code, 'bad-date');
  assert.equal((await subscribe(s, id, '2027-02-30')).body.code, 'bad-date');
  assert.equal((await subscribe(s, once)).body.code, 'bad-plan');
  assert.equal((await subscribe(s, 'nothing')).body.code, 'bad-plan');
  assert.equal(fs.existsSync(billingPath(s)), false, 'a refused write leaves no file');

  const r = await subscribe(s, id);
  assert.equal(r.status, 200);
  const { student } = r.body;
  assert.deepEqual(student.invoices.map(x => [x.status, x.amount, x.due, x.planId]), [['open', 10000, today, id]]);
  assert.equal(student.subscription.planId, id);
  assert.deepEqual({ ...student, subscription: 0, invoices: 0 }, { id: 'stud0001', name: 'Name stud0001', status: 'active', inactive: false, phone: '+55 11 91234-5678', subscription: 0, block: { on: false, paused: false }, invoices: 0 });
  assert.equal((await entry(s)).invoices.length, 1);
  assert.equal((await subscribe(s, id)).body.student.invoices.length, 1);
  assert.equal((await entry(s, 'gone0001')).gone, true);
});

test('billing: an invoice through its states, and the audit of them', async t => {
  const s = await startServer(t, ON);
  const inv = await add(s);
  assert.deepEqual([inv.status, inv.amount, inv.due, inv.description, inv.planId], ['open', 4200, EXTRA.due, 'Extra session', null]);
  assert.equal((await act(s, inv.id, 'pay')).body.code, 'bad-method');
  assert.equal((await act(s, inv.id, 'pay', { method: 'card' })).body.code, 'bad-method');
  const paid = await act(s, inv.id, 'pay', { method: 'cash' });
  assert.deepEqual([paid.status, paid.body.student.invoices[0].status, paid.body.student.invoices[0].method], [200, 'paid', 'cash']);
  const again = await act(s, inv.id, 'pay', { method: 'pix' });
  assert.deepEqual([again.status, again.body.student.invoices], [200, paid.body.student.invoices]);
  const edit = await put(s, `${of()}/invoices/${inv.id}`, EXTRA);
  assert.deepEqual([edit.status, edit.body.code], [409, 'not-open']);
  assert.equal((await act(s, inv.id, 'undo')).body.student.invoices[0].status, 'open');
  assert.equal((await act(s, inv.id, 'cancel')).body.student.invoices[0].status, 'cancelled');
  const refused = await act(s, inv.id, 'confirm');
  assert.deepEqual([refused.status, refused.body.code, refused.body.invoice.id, refused.body.invoice.status], [409, 'bad-transition', inv.id, 'cancelled']);
  assert.equal((await act(s, 'nothing', 'cancel')).status, 404);
  assert.equal((await put(s, `${of()}/invoices/nothing`, EXTRA)).status, 404);

  const events = auditLog(s).filter(e => /^(invoice|billing)\./.test(e.ev));
  assert.deepEqual(events.map(e => [e.ev, e.msg, e.uid, e.tgt]), ['invoice.create', 'invoice.paid', 'invoice.reopen', 'invoice.cancel'].map(ev => [ev, inv.id, 'coachAAA', 'stud0001']));
  for (const e of events) assert.doesNotMatch(JSON.stringify({ ...e, ts: 0, id: 0 }), /4200|Extra session/);
});

test('billing: creating and editing an invoice are checked', async t => {
  const s = await startServer(t, ON);
  for (const [body, code] of [[{ amount: 1.5 }, 'bad-amount'], [{ due: 'soon' }, 'bad-date'], [{ description: 'x'.repeat(101) }, 'bad-description'], [{ planId: { a: 1 } }, 'bad-plan']]) {
    const r = await post(s, `${of()}/invoices`, { ...EXTRA, ...body });
    assert.deepEqual([r.status, r.body.code], [400, code]);
  }
  const inv = invoice({ due: addDays(today, 3), notified: { new: true, due: true } });
  seed(s, withInvoices(inv));
  const url = `${of()}/invoices/${inv.id}`;
  const same = await put(s, url, { amount: 100, due: inv.due, description: '' });
  assert.deepEqual([same.body.student.invoices[0].amount, same.body.student.invoices[0].notified], [100, { new: true, due: true }]);
  const moved = await put(s, url, { amount: 100, due: addDays(today, 5), description: '' });
  assert.deepEqual([moved.body.student.invoices[0].notified, moved.body.student.invoices[0].code], [{ new: true }, inv.code]);
  assert.equal((await put(s, url, { amount: 0, due: today })).body.code, 'bad-amount');
  assert.equal(auditLog(s).filter(e => e.ev === 'invoice.edit').length, 2);

  seed(s, withInvoices(...Array.from({ length: 1000 }, () => invoice({ status: 'cancelled' }))));
  assert.equal((await post(s, `${of()}/invoices`, EXTRA)).body.code, 'too-many-invoices');
});

test('billing: moving a plan invoice keeps the cycle it stands for', async t => {
  const s = await startServer(t, ON);
  const id = await plan(s);
  const made = (await post(s, `${of()}/invoices`, { ...EXTRA, planId: id })).body.student.invoices[0];
  assert.equal(made.cycle, EXTRA.due);
  const { cycle, ...old } = invoice({ planId: id });   // written before the stamp
  const loose = invoice();
  seed(s, withInvoices(made, old, loose));
  const later = addDays(today, 40);
  for (const x of [made, old, loose]) {
    const r = await put(s, `${of()}/invoices/${x.id}`, { ...EXTRA, due: later, cycle: later });
    const now = r.body.student.invoices.find(y => y.id === x.id);
    assert.deepEqual([now.due, now.cycle], [later, x === loose ? undefined : x.due]);
  }
});

test('billing: the block is set per student, and says when it is in force', async t => {
  const s = await startServer(t, ON);
  assert.equal((await put(s, `${of()}/block`, { on: 'yes' })).status, 400);
  assert.deepEqual((await put(s, `${of()}/block`, { on: true })).body.student.block, { on: true, paused: false });
  assert.deepEqual((await post(s, `${of()}/invoices`, { ...EXTRA, due: addDays(today, -30) })).body.student.block, { on: true, paused: true });
  assert.deepEqual((await put(s, `${of()}/block`, { on: false })).body.student.block, { on: false, paused: false });
});

test('billing: what a disabled or deleted account owes can still be confirmed and cancelled', async t => {
  const s = await startServer(t, ON);
  for (const id of ['dis00001', 'gone0001']) {
    const inv = invoice({ status: 'review', reported: today });
    seed(s, withInvoices(inv), id);
    const r = await act(s, inv.id, 'confirm', {}, id);
    assert.deepEqual([r.status, r.body.student.invoices[0].status, r.body.student.invoices[0].method], [200, 'paid', 'pix'], id);
    const extra = await add(s, id);
    assert.equal((await act(s, extra.id, 'cancel', {}, id)).status, 200, id);
  }
  const inv = invoice({ status: 'review', reported: today });
  seed(s, withInvoices(inv));
  assert.equal((await act(s, inv.id, 'deny')).body.student.invoices[0].status, 'open');
});

test('billing: a damaged file is one unreadable student, never written over', async t => {
  const s = await startServer(t, ON);
  const id = await plan(s);
  const code = 'SECRETCODE0123456789ab';
  const bad = `{"invoices":[{"code":"${code}"`;
  seed(s, bad);
  const r = await get(s);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.students.find(x => x.id === 'stud0001'), { id: 'stud0001', name: 'Name stud0001', status: 'active', unreadable: true });
  assert.ok(r.body.students.filter(x => x.id !== 'stud0001').every(x => Array.isArray(x.invoices)));
  assert.equal(r.body.students.length, 4);
  assert.equal((await post(s, `${of()}/invoices`, EXTRA)).status, 500);
  assert.equal((await subscribe(s, id)).status, 500);
  assert.equal((await send(s, 'DELETE', `${B}/plans/${id}`)).status, 500);
  // The record's own bookkeeping goes on.
  assert.equal((await s.call('/api/trainer/students/stud0001', { method: 'PUT', as: 'coachAAA', body: { phone: '123' } })).status, 200);
  assert.equal((await s.call('/api/trainer/students/stud0001', { method: 'PUT', as: 'coachAAA', body: { inactive: true } })).status, 200);
  assert.equal(fs.readFileSync(billingPath(s), 'utf8'), bad);
  assert.doesNotMatch(s.log(), /SECRETCODE/);
});

test('billing: a record that cannot be read is still listed when it has billing, so no invoice goes missing', async t => {
  const s = await startServer(t, ON);
  const inv = await add(s);
  assert.equal((await act(s, inv.id, 'pay', { method: 'pix' })).status, 200);
  await add(s, 'invited01');
  fs.writeFileSync(path.join(s.dir, 'trainers', 'coachAAA', 'students', 'stud0001.json'), '{ nope');
  const { students } = (await get(s)).body;
  assert.deepEqual(students.filter(x => x.id === 'stud0001'), [{ id: 'stud0001', name: '', unreadable: true }]);
  // A readable student with billing is not listed twice.
  assert.equal(students.filter(x => x.id === 'invited01').length, 1);
});

test('billing: a subscription due today is billed at boot', async t => {
  const s = await startServer(t, {
    ...ON,
    files: {
      ...FILES,
      'trainers/coachAAA/billing-settings.json': JSON.stringify({ ...DEFAULT_SETTINGS(), plans: [{ id: 'p1', ...PLAN }] }),
      'trainers/coachAAA/billing/stud0001.json': JSON.stringify({ ...EMPTY_FILE(), subscription: { planId: 'p1', day: +today.slice(8), next: today } })
    }
  });
  // Read before any request: GET settles too.
  assert.deepEqual(onDisk(s).invoices.map(x => x.due), [today]);
});

test('billing: a student with an invoice is not removed', async t => {
  const s = await startServer(t, ON);
  const remove = () => s.call('/api/trainer/students/invited01', { method: 'DELETE', as: 'coachAAA' });
  const inv = await add(s, 'invited01');
  const refused = await remove();
  assert.deepEqual([refused.status, refused.body.code], [400, 'has-invoices']);
  const before = fs.readFileSync(billingPath(s, 'invited01'), 'utf8');
  seed(s, '{broken', 'invited01');
  assert.equal((await remove()).status, 500);
  seed(s, before, 'invited01');
  assert.equal((await act(s, inv.id, 'cancel', {}, 'invited01')).status, 200);
  assert.equal((await remove()).status, 200);
  assert.equal(fs.existsSync(billingPath(s, 'invited01')), false);
});

test('billing: a pause is not charged when the student is active again', async t => {
  const s = await startServer(t, ON);
  const id = await plan(s);
  const mark = inactive => s.call('/api/trainer/students/stud0001', { method: 'PUT', as: 'coachAAA', body: { inactive } });
  assert.equal((await mark(true)).status, 200);
  const past = addDays(today, -90);
  seed(s, { ...EMPTY_FILE(), subscription: { planId: id, day: +past.slice(8), next: past } });
  assert.equal((await mark(false)).status, 200);
  const file = onDisk(s);
  assert.ok(file.subscription.next >= today);
  assert.deepEqual(file.invoices.filter(x => x.due < today), []);
});

test('billing: invoice codes stay out of db.json, the audit and the log, and admins see nothing', async t => {
  const s = await startServer(t, ON);
  const inv = await add(s);
  await act(s, inv.id, 'pay', { method: 'pix' });
  await act(s, inv.id, 'confirm');
  await act(s, inv.id, 'cancel');
  for (const [where, text] of [['db.json', JSON.stringify(s.db())], ['audit.log', JSON.stringify(auditLog(s))], ['output', s.log()]]) {
    assert.ok(!text.includes(inv.code), where);
  }
  for (const url of ['/api/admin/user?id=stud0001', '/api/admin/users']) {
    const r = await s.call(url, { as: 'owner001' });
    assert.equal(r.status, 200, url);
    assert.doesNotMatch(JSON.stringify(r.body), /invoices|amount|Extra session/, url);
  }
});
