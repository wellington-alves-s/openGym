import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, EMPTY_FILE, clockIn, addDays, nextDue, checkPlan, checkInvoice, checkSettings, pixKey, newInvoice, transition, isOverdue, settleFile } from '../billing.js';

test('empty shapes', () => {
  assert.deepEqual(DEFAULT_SETTINGS(), { pix: null, tz: null, advanceDays: 5, blockDays: 7, plans: [] });
  assert.deepEqual(EMPTY_FILE(), { subscription: null, block: { on: false }, invoices: [] });
});

test('the clock is the zone\'s, UTC without one, and midnight is hour 0', () => {
  assert.deepEqual(clockIn('America/Sao_Paulo', Date.parse('2027-01-06T02:00:00Z')), { date: '2027-01-05', hour: 23 });
  assert.deepEqual(clockIn('America/Sao_Paulo', Date.parse('2027-01-05T03:30:00Z')), { date: '2027-01-05', hour: 0 });
  for (const tz of ['Not/AZone', undefined, null, '']) assert.deepEqual(clockIn(tz, Date.parse('2027-01-06T02:00:00Z')), { date: '2027-01-06', hour: 2 });
});

test('overdue is open and past due', () => {
  assert.equal(isOverdue({ status: 'open', due: '2027-01-05' }, '2027-01-05'), false);
  assert.equal(isOverdue({ status: 'open', due: '2027-01-04' }, '2027-01-05'), true);
  assert.equal(isOverdue({ status: 'review', due: '2027-01-01' }, '2027-01-05'), false);
});

test('dates: a short month takes its last day, the chosen day comes back', () => {
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(nextDue('2027-01-31', 1, 31), '2027-02-28');
  assert.equal(nextDue('2027-02-28', 1, 31), '2027-03-31');
  assert.equal(nextDue('2027-11-30', 3, 30), '2028-02-29');
});

test('pix keys are stored in the format Pix uses', () => {
  assert.equal(pixKey('cpf', '123.456.789-00'), '12345678900');
  assert.equal(pixKey('cnpj', '12.abc.345/01de-35'), '12ABC34501DE35');
  assert.equal(pixKey('email', ' Fulano@Example.COM '), 'fulano@example.com');
  assert.equal(pixKey('phone', '(61) 91234-5678'), '+5561912345678');
  assert.equal(pixKey('phone', '+55 61 91234-5678'), '+5561912345678');
  assert.equal(pixKey('phone', '(55) 91234-5678'), '+5555912345678');
  assert.equal(pixKey('phone', '55 61 91234-5678'), '+5561912345678');
  assert.equal(pixKey('random', '123E4567-E12B-12D1-A456-426655440000'), '123e4567-e12b-12d1-a456-426655440000');
  const bad = [['cpf', '123'], ['cpf', '123abc45678900'], ['cpf', 12345678900], ['phone', '91234-5678'], ['phone', '+55 91234-5678'], ['phone', '+1 202 555 0123'],
    ['random', 'abc'], ['email', 'a@b'], ['email', 'joão@example.com'], ['email', 'a'.repeat(70) + '@mail.com'], ['nope', 'x'], ['toString', 'x']];
  for (const [k, v] of bad) assert.equal(pixKey(k, v), null, `${k} ${v}`);
});

test('checkPlan', () => {
  const ok = { name: ' Monthly ', amount: 10000, cycle: 'monthly' };
  assert.deepEqual(checkPlan(ok), { value: { name: 'Monthly', amount: 10000, cycle: 'monthly' } });
  for (const amount of [0, 100000000, 10.5, '100']) assert.deepEqual(checkPlan({ ...ok, amount }), { code: 'bad-amount' });
  for (const name of ['', '  ', 'a'.repeat(41), 5]) assert.deepEqual(checkPlan({ ...ok, name }), { code: 'bad-name' });
  assert.deepEqual(checkPlan({ ...ok, cycle: 'weekly' }), { code: 'bad-cycle' });
  assert.deepEqual(checkPlan(null), { code: 'bad-name' });
});

test('checkInvoice', () => {
  const ok = { amount: 99999999, due: '2027-02-28', description: ' January ' };
  assert.deepEqual(checkInvoice(ok), { value: { amount: 99999999, due: '2027-02-28', description: 'January' } });
  assert.equal(checkInvoice({ amount: 1, due: '2027-02-28' }).value.description, '');
  for (const amount of [0, 100000000, 10.5, '100']) assert.deepEqual(checkInvoice({ ...ok, amount }), { code: 'bad-amount' });
  for (const due of ['2027-02-30', '2027-13-01', '05/01/2027', undefined]) assert.deepEqual(checkInvoice({ ...ok, due }), { code: 'bad-date' });
  for (const description of ['a'.repeat(101), 5]) assert.deepEqual(checkInvoice({ ...ok, description }), { code: 'bad-description' });
  assert.deepEqual(checkInvoice(null), { code: 'bad-amount' });
});

test('checkSettings', () => {
  const pix = { keyType: 'cpf', key: '123.456.789-00', name: ' Fulano ', city: ' Brasilia ' };
  const ok = { pix, advanceDays: 0, blockDays: 90 };
  assert.deepEqual(checkSettings(ok), { value: { pix: { keyType: 'cpf', key: '12345678900', name: 'Fulano', city: 'Brasilia' }, advanceDays: 0, blockDays: 90 } });
  assert.deepEqual(checkSettings({ ...ok, pix: null }), { value: { pix: null, advanceDays: 0, blockDays: 90 } });
  assert.deepEqual(checkSettings({ ...ok, pix: undefined }), { code: 'bad-key' });
  assert.deepEqual(checkSettings({ ...ok, pix: { ...pix, key: '1' } }), { code: 'bad-key' });
  for (const name of ['', 'a'.repeat(26)]) assert.deepEqual(checkSettings({ ...ok, pix: { ...pix, name } }), { code: 'bad-name' });
  for (const city of ['', 'a'.repeat(16)]) assert.deepEqual(checkSettings({ ...ok, pix: { ...pix, city } }), { code: 'bad-city' });
  // the Pix code keeps only visible ASCII, so something of it must be left
  for (const none of ['😀', '李', 'Иван', '李 明']) {
    assert.deepEqual(checkSettings({ ...ok, pix: { ...pix, name: none } }), { code: 'bad-name' }, none);
    assert.deepEqual(checkSettings({ ...ok, pix: { ...pix, city: none } }), { code: 'bad-city' }, none);
  }
  for (const some of ['João', 'São Paulo', 'É']) assert.equal(checkSettings({ ...ok, pix: { ...pix, name: some, city: some } }).value.pix.city, some);
  for (const advanceDays of [-1, 31, 1.5, '5', undefined]) assert.deepEqual(checkSettings({ ...ok, advanceDays }), { code: 'bad-days' });
  for (const blockDays of [0, 91, undefined]) assert.deepEqual(checkSettings({ ...ok, blockDays }), { code: 'bad-days' });
  assert.deepEqual(checkSettings(null), { code: 'bad-key' });
});

test('newInvoice', () => {
  const a = newInvoice({ amount: 100, due: '2027-01-10', description: 'x' }, '2027-01-05');
  const b = newInvoice({ amount: 100, due: '2027-01-10', description: 'x', planId: 'p1' }, '2027-01-05');
  assert.match(a.id, /^[A-Za-z0-9]{20}$/);
  assert.match(a.code, /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.code, b.code);
  assert.deepEqual(a, { id: a.id, code: a.code, amount: 100, due: '2027-01-10', description: 'x', planId: null, status: 'open', created: '2027-01-05', notified: {} });
  assert.equal(b.planId, 'p1');
});

test('transition: the table of states', () => {
  const day = '2027-01-05';
  const at = status => ({ id: 'i', status, ...(status === 'paid' ? { paid: '2027-01-01', method: 'cash' } : {}) });
  const run = (from, action, method) => transition(at(from), action, day, method);

  assert.deepEqual(run('open', 'report'), { invoice: { id: 'i', status: 'review', reported: day }, changed: true });
  assert.deepEqual(run('review', 'confirm'), { invoice: { id: 'i', status: 'paid', paid: day, method: 'pix' }, changed: true });
  assert.deepEqual(run('review', 'deny'), { invoice: { id: 'i', status: 'open' }, changed: true });
  assert.deepEqual(run('open', 'pay', 'cash'), { invoice: { id: 'i', status: 'paid', paid: day, method: 'cash' }, changed: true });
  assert.deepEqual(run('paid', 'undo'), { invoice: { id: 'i', status: 'open' }, changed: true });
  for (const from of ['open', 'review']) assert.deepEqual(run(from, 'cancel'), { invoice: { id: 'i', status: 'cancelled', cancelled: day }, changed: true });

  for (const [from, action] of [['review', 'report'], ['paid', 'confirm'], ['cancelled', 'cancel'], ['open', 'deny'], ['open', 'undo'], ['paid', 'pay']]) {
    assert.deepEqual(run(from, action, 'cash'), { invoice: at(from), changed: false }, `${action} on ${from}`);
  }
  for (const [from, action] of [['cancelled', 'pay'], ['cancelled', 'confirm'], ['open', 'confirm'], ['review', 'pay'], ['paid', 'report'], ['paid', 'cancel'], ['open', 'delete'], ['open', 'toString']]) {
    assert.equal(run(from, action, 'cash'), null, `${action} on ${from}`);
  }
  for (const method of [undefined, 'card']) assert.equal(run('open', 'pay', method), null);

  const open = at('open');
  transition(open, 'report', day);
  assert.deepEqual(open, { id: 'i', status: 'open' });
});

const plans = [{ id: 'p1', name: 'Gold', amount: 10000, cycle: 'monthly' }, { id: 'p3', name: 'Season', amount: 27000, cycle: 'quarterly' }, { id: 'o', name: 'Single', amount: 5000, cycle: 'once' }];
const settings = { ...DEFAULT_SETTINGS(), plans };
const ctx = (today, extra) => ({ settings, status: 'active', inactive: false, currentVersion: 2, today, hour: 12, ...extra });
const subscribed = (next, planId = 'p1') => ({ ...EMPTY_FILE(), subscription: { planId, day: Number(next.slice(8)), next } });
const inv = (due, extra) => ({ ...newInvoice({ amount: 100, due, description: '' }, '2027-01-01'), ...extra });
const dues = file => file.invoices.map(i => i.due);

test('settleFile generates when the day comes, once', () => {
  const file = subscribed('2027-01-10');
  const before = structuredClone(file);
  assert.deepEqual(settleFile(file, ctx('2027-01-04')).file.invoices, []);

  const first = settleFile(file, ctx('2027-01-05')).file;
  assert.deepEqual(dues(first), ['2027-01-10']);
  assert.equal(first.invoices[0].amount, 10000);
  assert.equal(first.invoices[0].description, 'Gold');
  assert.equal(first.invoices[0].planId, 'p1');
  assert.equal(first.invoices[0].created, '2027-01-05');
  assert.equal(first.subscription.next, '2027-02-10');
  assert.deepEqual(settleFile(first, ctx('2027-01-05')), { file: first, notices: [] });
  assert.deepEqual(file, before);

  const late = settleFile(file, ctx('2027-04-12')).file;
  assert.deepEqual(dues(late), ['2027-01-10', '2027-02-10', '2027-03-10', '2027-04-10']);
  assert.equal(late.subscription.next, '2027-05-10');

  const quarter = settleFile(subscribed('2027-01-10', 'p3'), ctx('2027-01-05')).file;
  assert.equal(quarter.subscription.next, '2027-04-10');
});

test('settleFile does not invoice the same plan and due date twice, unless the first was cancelled', () => {
  const file = subscribed('2027-01-10');
  file.invoices = [inv('2027-01-10', { planId: 'p1' })];
  const out = settleFile(file, ctx('2027-01-05')).file;
  assert.equal(out.invoices.length, 1);
  assert.equal(out.subscription.next, '2027-02-10');

  file.invoices[0].status = 'cancelled';
  assert.equal(settleFile(file, ctx('2027-01-05')).file.invoices.length, 2);
});

test('settleFile: an invoice moved to another day still stands for its own cycle', () => {
  const january = settleFile(subscribed('2027-01-10'), ctx('2027-01-05')).file;
  const handMade = { ...subscribed('2027-01-10'), invoices: [newInvoice({ amount: 100, due: '2027-01-10', description: '', planId: 'p1' }, '2027-01-01')] };
  for (const file of [january, settleFile(handMade, ctx('2027-01-05')).file]) {
    assert.deepEqual(file.invoices.map(x => x.cycle), ['2027-01-10']);
    file.invoices[0].due = '2027-02-10';
    const out = settleFile(file, ctx('2027-02-20')).file;
    assert.deepEqual(out.invoices.map(x => [x.due, x.cycle]), [['2027-02-10', '2027-01-10'], ['2027-02-10', '2027-02-10']]);
    // The same plan and first date again: both cycles are already billed.
    const again = settleFile({ ...out, subscription: { planId: 'p1', day: 10, next: '2027-01-10' } }, ctx('2027-02-20')).file;
    assert.deepEqual(again.invoices, out.invoices);
  }
  assert.equal('cycle' in inv('2027-01-10'), false, 'only an invoice of a plan has one');
});

test('settleFile: an inactive student is not billed for the time away', () => {
  const out = settleFile(subscribed('2027-01-10'), ctx('2027-03-20', { inactive: true })).file;
  assert.deepEqual(out.invoices, []);
  assert.equal(out.subscription.next, '2027-04-10');
  for (const today of ['2027-01-07', '2027-01-10']) {
    assert.equal(settleFile(subscribed('2027-01-10'), ctx(today, { inactive: true })).file.subscription.next, '2027-01-10');
  }
});

test('settleFile ends the subscription on unlink or a plan that cannot recur', () => {
  const file = subscribed('2027-01-10');
  file.invoices = [inv('2026-12-10')];
  const out = settleFile(file, ctx('2027-01-05', { status: 'unlinked' })).file;
  assert.equal(out.subscription, null);
  assert.deepEqual(out.invoices.map(i => i.id), [file.invoices[0].id]);
  for (const planId of ['gone', 'o']) {
    const ended = settleFile(subscribed('2027-01-10', planId), ctx('2027-01-05')).file;
    assert.equal(ended.subscription, null);
    assert.deepEqual(ended.invoices, []);
  }
  assert.equal(settleFile(subscribed('2027-01-10'), ctx('2027-01-05', { status: 'invited' })).file.invoices.length, 1);
});

test('settleFile freezes the plan version while the block holds', () => {
  const today = '2027-01-20';
  const file = due => ({ ...EMPTY_FILE(), block: { on: true }, invoices: [inv(due)] });
  assert.equal('frozen' in settleFile(file(addDays(today, -7)), ctx(today)).file.block, false);

  const frozen = settleFile(file(addDays(today, -8)), ctx(today)).file;
  assert.equal(frozen.block.frozen, 2);
  assert.equal(settleFile(frozen, ctx(today, { currentVersion: 3 })).file.block.frozen, 2);

  const none = settleFile(file(addDays(today, -8)), ctx(today, { currentVersion: null })).file;
  assert.equal(none.block.frozen, null);
  assert.equal(settleFile(none, ctx(today, { currentVersion: 3 })).file.block.frozen, null);

  const paid = structuredClone(frozen);
  paid.invoices[0].status = 'review';
  const off = structuredClone(frozen);
  off.block.on = false;
  for (const [f, extra] of [[paid], [off], [frozen, { status: 'unlinked' }], [frozen, { status: 'invited' }]]) {
    assert.equal('frozen' in settleFile(f, ctx(today, extra)).file.block, false);
  }
  assert.equal(frozen.block.frozen, 2);

  // an invoice the same call generates counts
  const caughtUp = settleFile({ ...subscribed('2027-01-01'), block: { on: true } }, ctx(today)).file;
  assert.equal(caughtUp.block.frozen, 2);
});

test('settleFile freezes the diet version with the plan, asking for it only when a block starts', () => {
  const today = '2027-01-20';
  const late = { ...EMPTY_FILE(), block: { on: true }, invoices: [inv('2027-01-01')] };
  let asked = 0;
  const diet = v => ({ currentDiet: () => { asked++; return v; } });
  assert.deepEqual(settleFile(EMPTY_FILE(), ctx(today, diet(5))).file.block, { on: false });
  assert.equal(asked, 0);

  const frozen = settleFile(late, ctx(today, diet(5))).file;
  assert.deepEqual(frozen.block, { on: true, frozen: 2, frozenDiet: 5 });
  assert.deepEqual(settleFile(frozen, ctx(today, diet(6))).file.block, frozen.block);
  assert.equal(asked, 1);   // a block in force never asks again

  const off = structuredClone(frozen);
  off.block.on = false;
  assert.deepEqual(settleFile(off, ctx(today, diet(6))).file.block, { on: false });
  assert.deepEqual(settleFile(late, ctx(today, diet(null))).file.block, { on: true, frozen: 2 });
  // a block from before the diet plan never gains the field
  const old = { ...late, block: { on: true, frozen: 1 } };
  assert.deepEqual(settleFile(old, ctx(today, diet(6))).file.block, old.block);
});

test('settleFile notices: once each, only for an active student', () => {
  const file = { ...EMPTY_FILE(), invoices: [inv('2027-01-10'), inv('2027-01-05'), inv('2027-01-05', { status: 'review' })] };
  const kinds = r => r.notices.map(n => n.kind);

  const early = settleFile(file, ctx('2027-01-05', { hour: 8 }));
  assert.deepEqual(kinds(early), ['new', 'new']);
  const nine = settleFile(early.file, ctx('2027-01-05', { hour: 9 }));
  assert.deepEqual(kinds(nine), ['due']);
  assert.equal(nine.notices[0].invoice.id, file.invoices[1].id);

  const atNine = settleFile(file, ctx('2027-01-05', { hour: 9 }));
  assert.deepEqual(kinds(atNine), ['new', 'due']);
  assert.deepEqual(atNine.notices[1].invoice.notified, { new: true, due: true });
  assert.deepEqual(settleFile(atNine.file, ctx('2027-01-05', { hour: 10 })).notices, []);
  assert.deepEqual(file.invoices[0].notified, {});

  for (const status of ['invited', 'unlinked']) assert.deepEqual(settleFile(file, ctx('2027-01-05', { status })).notices, []);
});
