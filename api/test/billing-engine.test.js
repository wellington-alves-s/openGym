import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempData } from './helpers.mjs';
import { DEFAULT_SETTINGS, EMPTY_FILE, newInvoice } from '../billing.js';
import { writeStudent, writeRx, writeDiet } from '../trainer-store.js';
import { emptyDiet } from '../diet.js';
import { emptyRx } from '../rx.js';
import { invoicePush } from '../push-messages.js';
import { readSettings, writeSettings, readBillingFile, writeBillingFile, removeBillingFile, billedStudents, billingTrainers } from '../billing-store.js';
import { createBilling } from '../billing-engine.js';

const T = 'trainer-0001', S = 'student-0001', S2 = 'student-0002';
const NOW = Date.parse('2027-01-05T12:00:00Z');   // UTC: today is 2027-01-05, after 9h
const PLAN = { id: 'plan-1', name: 'Mensal', amount: 10000, cycle: 'monthly' };
const SUB = () => ({ ...EMPTY_FILE(), subscription: { planId: 'plan-1', day: 8, next: '2027-01-08' } });
const invoice = (due, over) => ({ ...newInvoice({ amount: 5000, due, description: '' }, '2027-01-01'), ...over });

function setup({ active = () => true, send, students = [S] } = {}) {
  const dir = tempData();
  for (const id of students) writeStudent(dir, T, { id, name: 'Ana', status: 'active' });
  writeSettings(dir, T, { ...DEFAULT_SETTINGS(), plans: [PLAN] });
  const sent = [];
  const billing = createBilling({
    DATA: dir, trainerActive: active, now: () => NOW, langOf: () => 'en',
    sendPush: send || ((userId, payload) => { sent.push([userId, payload]); })
  });
  return { dir, billing, sent };
}
const fileOf = (dir, id = S) => path.join(dir, 'trainers', T, 'billing', id + '.json');
const put = (dir, text, id = S) => { fs.mkdirSync(path.dirname(fileOf(dir, id)), { recursive: true }); fs.writeFileSync(fileOf(dir, id), text); };
const quiet = t => t.mock.method(console, 'error', () => {});

test('store: a missing file is the default shape, and files can be listed and removed', () => {
  const { dir } = setup();
  assert.deepEqual(readBillingFile(dir, T, S), EMPTY_FILE());
  assert.deepEqual(readSettings(dir, 'trainer-none'), DEFAULT_SETTINGS());
  assert.deepEqual([billingTrainers(dir), billedStudents(dir, T)], [[], []]);
  writeBillingFile(dir, T, S, SUB());
  assert.deepEqual(readBillingFile(dir, T, S), SUB());
  assert.deepEqual([billingTrainers(dir), billedStudents(dir, T)], [[T], [S]]);
  removeBillingFile(dir, T, S);
  removeBillingFile(dir, T, S);
  assert.deepEqual(billedStudents(dir, T), []);
  assert.throws(() => writeBillingFile(dir, T, '../x', EMPTY_FILE()), /bad-id/);
  assert.throws(() => writeSettings(dir, '../x', DEFAULT_SETTINGS()), /bad-id/);
});

test('a damaged billing file throws, without quoting it, and is left as it is', () => {
  const { dir, billing } = setup();
  for (const bad of ['{oops', '{"invoices":[{"code":"SECRETCODE"', 'null', '[]', '{}', '{"subscription":null,"block":{"on":false},"invoices":[null]}']) {
    put(dir, bad);
    for (const call of [() => readBillingFile(dir, T, S), () => billing.update(T, S, f => { f.block.on = true; })]) {
      assert.throws(call, e => !e.message.includes('SECRETCODE') && !e.message.includes('oops'), bad);
    }
    assert.equal(fs.readFileSync(fileOf(dir), 'utf8'), bad);
  }
});

test('damaged settings are not written over', () => {
  const { dir, billing } = setup();
  const file = path.join(dir, 'trainers', T, 'billing-settings.json');
  for (const bad of ['{oops', 'null', '{}']) {
    fs.writeFileSync(file, bad);
    assert.throws(() => billing.settings(T), bad);
    assert.throws(() => billing.saveSettings(T, { blockDays: 3 }), bad);
    assert.equal(fs.readFileSync(file, 'utf8'), bad);
  }
});

test('saveSettings merges over what is stored', () => {
  const { billing } = setup();
  const s = billing.saveSettings(T, { blockDays: 3 });
  assert.deepEqual(s, { ...DEFAULT_SETTINGS(), blockDays: 3, plans: [PLAN] });
  assert.deepEqual(billing.settings(T), s);
});

test('update generates and notifies once', () => {
  const { dir, billing, sent } = setup();
  writeBillingFile(dir, T, S, SUB());
  const { file } = billing.update(T, S);
  billing.update(T, S);
  assert.equal(file.invoices.length, 1);
  assert.deepEqual(readBillingFile(dir, T, S), file);
  assert.deepEqual(sent, [[S, invoicePush('en', 'new', file.invoices[0].id)]]);
});

test('update: no record, nothing to write, and a throwing change', () => {
  const { dir, billing, sent } = setup();
  assert.deepEqual(billing.update(T, 'student-none', () => assert.fail('not called')), { file: null });
  billing.update(T, S);
  assert.equal(fs.existsSync(fileOf(dir)), false);
  assert.throws(() => billing.update(T, S, f => { f.invoices.push(invoice('2027-01-20')); throw new Error('no'); }), /^Error: no$/);
  assert.equal(fs.existsSync(fileOf(dir)), false);
  assert.deepEqual(sent, []);
});

test('a change is written, its value comes back, and it notifies', () => {
  const { dir, billing, sent } = setup();
  const { result } = billing.update(T, S, (f, ctx) => {
    assert.equal(ctx.today, '2027-01-05');
    assert.deepEqual(ctx.settings.plans, [PLAN]);
    f.invoices.push(invoice('2027-01-20'));
    return 'done';
  });
  assert.equal(result, 'done');
  const { invoices } = readBillingFile(dir, T, S);
  assert.equal(invoices.length, 1);
  assert.deepEqual(sent, [[S, invoicePush('en', 'new', invoices[0].id)]]);
  assert.ok(!JSON.stringify(sent).includes(invoices[0].code));
});

test('an invoice the change cancels is not announced', () => {
  const { dir, billing, sent } = setup();
  writeBillingFile(dir, T, S, SUB());
  billing.update(T, S, f => { f.invoices[0].status = 'cancelled'; });
  assert.deepEqual(sent, []);
});

test('a push that fails leaves the file written and nothing thrown', async t => {
  quiet(t);
  for (const send of [() => { throw new Error('boom'); }, async () => { throw new Error('boom'); }]) {
    const { dir, billing } = setup({ send });
    writeBillingFile(dir, T, S, SUB());
    assert.equal(billing.update(T, S).file.invoices.length, 1);
    billing.reported(T, 'inv-1', 'Ana');
    assert.equal(readBillingFile(dir, T, S).invoices.length, 1);
  }
  await new Promise(r => setImmediate(r));   // an unhandled rejection would fail the run here
});

test('reported tells the trainer', () => {
  const { billing, sent } = setup();
  billing.reported(T, 'inv-1', 'Ana');
  assert.deepEqual(sent, [[T, invoicePush('en', 'reported', 'inv-1', 'Ana')]]);
});

test('settleAll goes on past a damaged file', t => {
  const log = quiet(t);
  const { dir, billing } = setup({ students: [S, S2] });
  put(dir, '{oops');
  writeBillingFile(dir, T, S2, SUB());
  billing.settleAll();
  assert.equal(readBillingFile(dir, T, S2).invoices.length, 1);
  assert.equal(fs.readFileSync(fileOf(dir), 'utf8'), '{oops');
  assert.equal(log.mock.callCount(), 1);
});

test('settleAll skips a trainer who is not active', () => {
  const { dir, billing, sent } = setup({ active: () => false });
  writeBillingFile(dir, T, S, SUB());
  billing.settleAll();
  assert.deepEqual(readBillingFile(dir, T, S), SUB());
  assert.deepEqual(sent, []);
});

test('find names the invoice of a code, and logs a file it cannot read', t => {
  const log = quiet(t);
  const { dir, billing } = setup({ students: [S, S2] });
  const x = invoice('2027-01-20');
  put(dir, '{"invoices":[{"code":"SECRETCODE"');   // S sorts first: skipped, not fatal
  writeBillingFile(dir, T, S2, { ...EMPTY_FILE(), invoices: [x] });
  assert.deepEqual(billing.find(x.code), { trainerId: T, studentId: S2, invoiceId: x.id });
  const lines = log.mock.calls.map(c => c.arguments.join(' '));
  assert.equal(lines.length, 1);
  assert.ok(lines[0].includes(T) && lines[0].includes(S));
  assert.ok(!lines[0].includes(x.code) && !lines[0].includes('SECRETCODE'));
  for (const code of ['nope', '', undefined]) assert.equal(billing.find(code), null);
});

test('frozen is the published version once an invoice is late enough', () => {
  const { dir, billing } = setup();
  assert.equal(billing.frozen(T, S), undefined);
  assert.equal(billing.frozen(T, 'student-none'), undefined);
  writeBillingFile(dir, T, S, { ...EMPTY_FILE(), block: { on: true }, invoices: [invoice('2026-12-01')] });
  writeRx(dir, T, S, { ...emptyRx(), current: 3 });
  assert.equal(billing.frozen(T, S), 3);
  assert.equal(readBillingFile(dir, T, S).block.frozen, 3);
});

test('frozen is null when nothing was published', () => {
  const { dir, billing } = setup();
  writeBillingFile(dir, T, S, { ...EMPTY_FILE(), block: { on: true }, invoices: [invoice('2026-12-01')] });
  assert.equal(billing.frozen(T, S), null);
});

const LATE = () => ({ ...EMPTY_FILE(), block: { on: true }, invoices: [invoice('2026-12-01')] });
const rxFile = dir => path.join(dir, 'trainers', T, 'rx', S + '.json');
const recordFile = dir => path.join(dir, 'trainers', T, 'students', S + '.json');

test('a damaged plan file stops the change, and the block takes the version once it reads again', () => {
  const { dir, billing } = setup();
  writeBillingFile(dir, T, S, LATE());
  writeRx(dir, T, S, { ...emptyRx(), current: 3 });
  const good = fs.readFileSync(rxFile(dir), 'utf8');
  const stored = fs.readFileSync(fileOf(dir), 'utf8');
  const refused = why => {
    assert.throws(() => billing.update(T, S), why);
    assert.throws(() => billing.frozen(T, S), why);
    assert.equal(fs.readFileSync(fileOf(dir), 'utf8'), stored);
  };
  for (const bad of ['{oops', 'null', '{}']) {
    fs.writeFileSync(rxFile(dir), bad);
    refused(/malformed/);
  }
  fs.rmSync(rxFile(dir));
  fs.mkdirSync(rxFile(dir));   // there, but it cannot be read
  refused(/EISDIR/);
  fs.rmdirSync(rxFile(dir));
  fs.writeFileSync(rxFile(dir), good);
  assert.equal(billing.frozen(T, S), 3);
});

test('a damaged diet file stops a block from starting, not the change that ends it', () => {
  const { dir, billing } = setup();
  const dietFile = path.join(dir, 'trainers', T, 'diet', S + '.json');
  writeDiet(dir, T, S, { ...emptyDiet(), current: 2 });
  const good = fs.readFileSync(dietFile, 'utf8');
  fs.writeFileSync(dietFile, '{oops');
  assert.equal(billing.frozenDiet(T, S), undefined);   // no block: the diet file is not even read
  writeBillingFile(dir, T, S, LATE());
  const stored = fs.readFileSync(fileOf(dir), 'utf8');
  for (const call of [() => billing.update(T, S), () => billing.frozen(T, S), () => billing.frozenDiet(T, S)]) assert.throws(call, /malformed/);
  assert.equal(fs.readFileSync(fileOf(dir), 'utf8'), stored);
  billing.update(T, S, f => { f.block.on = false; });
  assert.deepEqual(readBillingFile(dir, T, S).block, { on: false });
  put(dir, stored);
  billing.update(T, S, f => { f.invoices[0].status = 'paid'; });
  assert.deepEqual(readBillingFile(dir, T, S).block, { on: true });
  put(dir, stored);
  fs.writeFileSync(dietFile, good);
  assert.equal(billing.frozenDiet(T, S), 2);
});

test('a damaged record is an error, never "no block"', t => {
  const log = quiet(t);
  const { dir, billing } = setup({ students: [S, S2] });
  writeBillingFile(dir, T, S, LATE());
  writeBillingFile(dir, T, S2, SUB());
  const stored = fs.readFileSync(fileOf(dir), 'utf8');
  for (const bad of ['{oops', 'null', '{}']) {
    fs.writeFileSync(recordFile(dir), bad);
    assert.throws(() => billing.frozen(T, S), /malformed/, bad);
    assert.throws(() => billing.update(T, S), /malformed/, bad);
  }
  billing.settleAll();
  assert.equal(log.mock.callCount(), 1);
  assert.equal(fs.readFileSync(fileOf(dir), 'utf8'), stored);
  assert.equal(readBillingFile(dir, T, S2).invoices.length, 1);
});
