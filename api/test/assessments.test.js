/* The rules of a physical assessment: what may be recorded, and how a record moves. Pure, no I/O. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASSESSMENT_LIMITS, HEIGHT_RANGE, CIRCUMFERENCES, VALUE_RANGES, contentOf, hasMeasure, statusOf, newAssessment,
  saveAssessment, concludeAssessment, forTrainer, forStudent } from '../assessments.js';

// Every input goes in frozen: a rule that writes on its argument throws.
const freeze = o => { if (o && typeof o === 'object') Object.values(o).forEach(freeze); return Object.freeze(o); };

const NOW = Date.parse('2026-12-29T12:00:00Z');
const run = (over = {}, now = NOW) => contentOf(freeze({ date: '2026-12-29', ...over }), now);
const value = (k, v) => run({ values: { [k]: v } });
const prof = profile => run({ profile });
const throwsCode = (fn, c) => assert.throws(fn, e => e.code === c, c);

const skinfolds = ['skChest', 'skMidaxillary', 'skTriceps', 'skSubscapular', 'skAbdominal', 'skSuprailiac', 'skThigh', 'skBiceps', 'skCalf'];
const circumferences = ['neck', 'shoulders', 'chest', 'waist', 'hips', 'abdomen', 'upperArmLeft', 'upperArmRight', 'forearmLeft', 'forearmRight',
  'wristLeft', 'wristRight', 'thighLeft', 'thighRight', 'calfLeft', 'calfRight', 'ankleLeft', 'ankleRight'];
// Written out, not derived from the module: these are the numbers of the spec, in the order values come out.
const RANGES = [
  ['weightKg', 20, 400],
  ...skinfolds.map(k => [k, 1, 80]),
  ...circumferences.map(k => [k, 1, 300]),
  ...['bnHumerus', 'bnWrist', 'bnFemur', 'bnAnkle'].map(k => [k, 2, 20]),
  ['bioFat', 2, 70], ['bioMuscle', 5, 150], ['bioWater', 20, 80], ['bioVisceral', 1, 60], ['bioBmr', 500, 5000], ['bioBone', 0.5, 10],
  ['hrRest', 25, 150], ['hrMax', 100, 230], ['vo2max', 5, 100],
];

test('limits, keys and ranges', () => {
  assert.deepEqual(ASSESSMENT_LIMITS, { records: 100, note: 2000 });
  assert.deepEqual(HEIGHT_RANGE, [50, 260]);
  assert.deepEqual(CIRCUMFERENCES, circumferences);
  assert.deepEqual(Object.entries(VALUE_RANGES), RANGES.map(([k, min, max]) => [k, [min, max]]));
});

test('every value at both edges and one step past them', () => {
  for (const [k, min, max] of RANGES) {
    for (const v of [min, max]) assert.deepEqual(value(k, v).values, { [k]: v }, `${k} ${v}`);
    for (const v of [min - 0.001, max + 0.001]) assert.deepEqual(value(k, v), { code: 'bad-value', field: k }, `${k} ${v}`);
  }
});

test('values are numbers: text, other types and unknown keys are refused by name', () => {
  for (const v of ['80', ' ', NaN, Infinity, -Infinity, true, {}, [80]]) assert.deepEqual(value('weightKg', v), { code: 'bad-value', field: 'weightKg' }, String(v));
  for (const k of ['nope', 'constructor', 'bodyFat']) assert.deepEqual(value(k, 1), { code: 'bad-value', field: k }, k);
  assert.deepEqual(contentOf(JSON.parse('{"date":"2026-12-29","values":{"__proto__":1}}'), NOW), { code: 'bad-value', field: '__proto__' });
  for (const values of ['x', 5, [1]]) assert.deepEqual(run({ values }), { code: 'bad-value' });
});

test('blank values are left out, three decimals are kept and the keys come out in one order', () => {
  assert.deepEqual(run({ values: { weightKg: null, waist: '', hips: undefined } }).values, {});
  for (const values of [null, undefined]) assert.deepEqual(run({ values }).values, {});
  assert.equal(value('weightKg', 82.23749).values.weightKg, 82.237);
  assert.equal(value('weightKg', 400.0004).values.weightKg, 400);
  assert.equal(value('weightKg', 19.9999).values.weightKg, 20);
  const out = run({ values: { vo2max: 40, neck: 38, skChest: 12, weightKg: 80 } }).values;
  assert.equal(JSON.stringify(out), '{"weightKg":80,"skChest":12,"neck":38,"vo2max":40}');
});

test('the date is real, not before 1900 and at most a day ahead of UTC', () => {
  const date = (d, now) => run({ date: d }, now);
  for (const d of ['2026-12-29', '2026-12-30', '1900-01-01', '2024-02-29']) assert.equal(date(d).date, d);
  for (const d of ['2026-12-31', '2026-02-30', '1899-12-31', '0019-05-01', '2026-13-01', '2026-1-1', '', 5, null, undefined]) {
    assert.deepEqual(date(d), { code: 'bad-date' }, String(d));
  }
  assert.deepEqual(date('2026-12-30', Date.parse('2026-12-29T09:00:00Z')), { code: 'bad-date' });
  assert.equal(date('2026-12-30', Date.parse('2026-12-29T10:00:00Z')).date, '2026-12-30');
  for (const body of [null, undefined, 'x']) assert.deepEqual(contentOf(body, NOW), { code: 'bad-date' });
});

test('the profile keeps what was filled in, in one order, and drops unknown keys', () => {
  const out = prof({ heightCm: 180.00049, name: 'x', birthDate: '1990-01-01', sex: 'm' }).profile;
  assert.equal(JSON.stringify(out), '{"sex":"m","birthDate":"1990-01-01","heightCm":180}');
  for (const blank of [null, '', undefined]) assert.deepEqual(prof({ sex: blank, birthDate: blank, heightCm: blank }).profile, {}, String(blank));
  for (const profile of [null, undefined, {}]) assert.deepEqual(prof(profile).profile, {});
  assert.equal(prof({ sex: 'f' }).profile.sex, 'f');
});

test('a wrong profile field is named', () => {
  const bad = (field, v) => assert.deepEqual(prof({ [field]: v }), { code: 'bad-profile', field }, `${field} ${v}`);
  for (const v of ['x', 'M', 1, true]) bad('sex', v);
  for (const v of ['2026-12-30', '1899-12-31', '1990-02-30', 'x', 1990]) bad('birthDate', v);
  for (const v of [49.999, 260.001, '180', NaN, true]) bad('heightCm', v);
  for (const v of [50, 260]) assert.equal(prof({ heightCm: v }).profile.heightCm, v);
  for (const v of ['1900-01-01', '2026-12-29']) assert.equal(prof({ birthDate: v }).profile.birthDate, v);
  for (const profile of ['x', 5, []]) assert.deepEqual(prof(profile), { code: 'bad-profile' });
});

test('the note is text up to the limit, absent is empty', () => {
  assert.equal(run().note, '');
  assert.equal(run({ note: ' ok ' }).note, ' ok ');
  assert.equal(run({ note: 'x'.repeat(2000) }).note.length, 2000);
  for (const note of ['x'.repeat(2001), null, 5, ['x']]) assert.deepEqual(run({ note }), { code: 'bad-note' });
  assert.deepEqual(Object.keys(run()), ['date', 'profile', 'values', 'note']);
});

const FULL = freeze(run({ profile: { sex: 'f' }, values: { weightKg: 60 }, note: 'n' }));
const EMPTY = freeze(run({ profile: { sex: 'f', birthDate: '1990-01-01', heightCm: 170 }, note: 'n' }));

test('only a value counts as a measure', () => {
  assert.equal(hasMeasure(FULL), true);
  assert.equal(hasMeasure(EMPTY), false);
});

test('a record starts as a draft and each save raises the revision', () => {
  const draft = freeze(newAssessment({ id: 'a1', trainerId: 'tr' }, EMPTY, 100));
  assert.deepEqual(draft, { id: 'a1', trainerId: 'tr', ...EMPTY, createdAt: 100, updatedAt: 100, concludedAt: null, _rev: 1 });
  assert.equal(statusOf(draft), 'draft');
  assert.deepEqual(saveAssessment(draft, FULL, 200), { ...draft, ...FULL, updatedAt: 200, _rev: 2 });
  assert.deepEqual(saveAssessment(draft, EMPTY, 200), { ...draft, updatedAt: 200, _rev: 2 });
});

test('concluding needs a value and happens once', () => {
  const draft = freeze(newAssessment({ id: 'a1', trainerId: 'tr' }, FULL, 100));
  throwsCode(() => concludeAssessment(draft, EMPTY, 200), 'no-values');
  const done = freeze(concludeAssessment(draft, FULL, 200));
  assert.deepEqual(done, { ...draft, updatedAt: 200, concludedAt: 200, _rev: 2 });
  assert.equal(statusOf(done), 'done');
  throwsCode(() => concludeAssessment(done, FULL, 300), 'already-concluded');
  throwsCode(() => concludeAssessment(done, EMPTY, 300), 'already-concluded');
  throwsCode(() => saveAssessment(done, EMPTY, 300), 'no-values');
  assert.deepEqual(saveAssessment(done, FULL, 300), { ...done, updatedAt: 300, _rev: 3 });
});

test('who sees what', () => {
  const done = freeze(concludeAssessment(freeze(newAssessment({ id: 'a1', trainerId: 'tr' }, FULL, 100)), FULL, 200));
  assert.deepEqual(forTrainer(done), { id: 'a1', ...FULL, createdAt: 100, updatedAt: 200, concludedAt: 200, _rev: 2 });
  assert.deepEqual(forStudent(done), { id: 'a1', ...FULL, concludedAt: 200, updatedAt: 200 });
});
