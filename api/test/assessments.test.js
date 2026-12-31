/* The rules of a physical assessment: what may be recorded, and how a record moves. Pure, no I/O. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASSESSMENT_LIMITS, HEIGHT_RANGE, CIRCUMFERENCES, VALUE_RANGES, TEST_LIMITS, TEST_RANGES, FORMULA_IDS, POSTURE,
  POSTURE_CONFLICTS, contentOf, hasContent, statusOf, newAssessment, saveAssessment, concludeAssessment, forTrainer,
  forStudent } from '../assessments.js';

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

test('a value, a test or a posture region is content; the date, the goal, the note and the profile are not', () => {
  assert.equal(hasContent(FULL), true);
  assert.equal(hasContent(EMPTY), false);
  assert.equal(hasContent({ ...EMPTY, tests: {}, posture: {}, nextDate: '2027-01-01', fatGoal: 15 }), false);
  assert.equal(hasContent({ ...EMPTY, tests: { situps: { reps: 0 } } }), true);
  assert.equal(hasContent({ ...EMPTY, posture: { head: { devs: {} } } }), true);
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
  const bare = { nextDate: null, fatGoal: null };
  assert.deepEqual(forTrainer(done, false), { id: 'a1', ...FULL, createdAt: 100, updatedAt: 200, concludedAt: 200, _rev: 2, ...bare });
  assert.deepEqual(forTrainer(done, true), { id: 'a1', ...FULL, createdAt: 100, updatedAt: 200, concludedAt: 200, _rev: 2, tests: {}, posture: {}, ...bare });
  assert.deepEqual(forStudent(done), { id: 'a1', ...FULL, concludedAt: 200, updatedAt: 200, tests: {}, posture: {}, ...bare });
});

/* ---------- physical tests, posture, next assessment and fat goal ---------- */
const tests = t => run({ tests: t });
const posture = p => run({ posture: p });
const badTest = (t, field) => assert.deepEqual(tests(t), { code: 'bad-test', field }, `${JSON.stringify(t)} ${field}`);
const badPosture = (p, field) => assert.deepEqual(posture(p), { code: 'bad-posture', field }, JSON.stringify(p));
const RM = { exId: 'bench', name: 'Bench', kg: 80, reps: 5 };
const OWN = { name: 'Plank', unit: 's', value: 60 };
const ROWS = { wells: { cm: 30, zero: 26 }, situps: { reps: 30 }, pushups: { reps: 20, knees: false }, hjump: { cm: 200 }, vjump: { cm: 40 } };

test('the limits and lists of the tests and posture', () => {
  assert.deepEqual(TEST_LIMITS, { note: 300, postureNote: 500, rows: 10, name: 60, unit: 12, exId: 64, exName: 120 });
  assert.deepEqual(TEST_RANGES, { wells: [0, 100], situps: [0, 200], pushups: [0, 300], hjump: [0, 400], vjump: [0, 150],
    kg: [0.5, 1000], reps: [1, 30], est: [0.5, 3000], custom: [-100000, 100000], fatGoal: [2, 60] });
  assert.deepEqual(FORMULA_IDS, ['epley', 'brzycki', 'lombardi', 'oconner', 'mayhew', 'wathan', 'lander', 'weighted']);
  // `*` asks for a side.
  assert.deepEqual(Object.entries(POSTURE).map(([region, devs]) => [region, Object.entries(devs).map(([d, sided]) => d + (sided ? '*' : '')).join(' ')]), [
    ['head', 'forward tilted* rotated*'],
    ['shoulders', 'protracted elevated* winged*'],
    ['spine', 'lordosisCervical straightCervical kyphosisThoracic straightThoracic lordosisLumbar straightLumbar lateral*'],
    ['hip', 'anteversion retroversion lateralTilt* rotation*'],
    ['knees', 'valgus* varus* hyperextended* flexed*'],
    ['feet', 'flat* cavus* pronated* supinated* abducted* adducted*'],
  ]);
  assert.deepEqual(POSTURE_CONFLICTS.map(p => p.join('/')), ['lordosisCervical/straightCervical', 'kyphosisThoracic/straightThoracic',
    'lordosisLumbar/straightLumbar', 'anteversion/retroversion', 'valgus/varus', 'hyperextended/flexed', 'flat/cavus', 'pronated/supinated',
    'abducted/adducted']);
});

test('every test number at both edges and one step past them', () => {
  const cases = [
    // where, min, max, step, the tests with v in it, the value read back
    ['wells.cm', 0, 100, 0.001, v => ({ wells: { cm: v, zero: 23 } }), t => t.wells.cm],
    ['situps.reps', 0, 200, 1, v => ({ situps: { reps: v } }), t => t.situps.reps],
    ['pushups.reps', 0, 300, 1, v => ({ pushups: { reps: v, knees: true } }), t => t.pushups.reps],
    ['hjump.cm', 0, 400, 0.001, v => ({ hjump: { cm: v } }), t => t.hjump.cm],
    ['vjump.cm', 0, 150, 0.001, v => ({ vjump: { cm: v } }), t => t.vjump.cm],
    ['oneRm.0.kg', 0.5, 1000, 0.001, v => ({ oneRm: [{ ...RM, kg: v }] }), t => t.oneRm[0].kg],
    ['oneRm.0.reps', 1, 30, 1, v => ({ oneRm: [{ ...RM, reps: v }] }), t => t.oneRm[0].reps],
    ['oneRm.0.est', 0.5, 3000, 0.001, v => ({ oneRm: [{ ...RM, formula: 'epley', est: v }] }), t => t.oneRm[0].est],
    ['custom.0.value', -100000, 100000, 0.001, v => ({ custom: [{ ...OWN, value: v }] }), t => t.custom[0].value],
  ];
  for (const [field, min, max, step, of, read] of cases) {
    for (const v of [min, max]) assert.equal(read(tests(of(v)).tests), v, `${field} ${v}`);
    for (const v of [min - step, max + step, '10', null, NaN]) badTest(of(v), field);
  }
  for (const v of [2, 60]) assert.equal(run({ fatGoal: v }).fatGoal, v);
  for (const v of [1.999, 60.001, '15', true]) assert.deepEqual(run({ fatGoal: v }), { code: 'bad-fat-goal' }, String(v));
});

test('reps are whole, everything else keeps three decimals', () => {
  for (const [t, field] of [[{ situps: { reps: 10.0004 } }, 'situps.reps'], [{ pushups: { reps: 1.5, knees: false } }, 'pushups.reps'],
    [{ oneRm: [{ ...RM, reps: 5.5 }] }, 'oneRm.0.reps']]) badTest(t, field);
  assert.equal(tests({ wells: { cm: 30.12349, zero: 26 } }).tests.wells.cm, 30.123);
  assert.equal(run({ fatGoal: 15.55559 }).fatGoal, 15.556);
});

test('a row without its result, or with something it does not have, is named', () => {
  badTest({ wells: { zero: 26 } }, 'wells.cm');
  for (const zero of [undefined, 25, '26']) badTest({ wells: { cm: 30, zero } }, 'wells.zero');
  badTest({ situps: {} }, 'situps.reps');
  for (const knees of [undefined, 'no', 0]) badTest({ pushups: { reps: 20, knees } }, 'pushups.knees');
  badTest({ hjump: { note: 'x' } }, 'hjump.cm');
  badTest({ oneRm: [RM, { ...RM, exId: 'b', kg: undefined }] }, 'oneRm.1.kg');
  for (const exId of ['', 'x'.repeat(65), 5, undefined]) badTest({ oneRm: [{ ...RM, exId }] }, 'oneRm.0.exId');
  for (const name of [' ', 'x'.repeat(121), undefined]) badTest({ oneRm: [{ ...RM, name }] }, 'oneRm.0.name');
  badTest({ oneRm: [{ ...RM, formula: 'epley' }] }, 'oneRm.0.est');
  badTest({ oneRm: [{ ...RM, est: 90 }] }, 'oneRm.0.formula');
  badTest({ oneRm: [{ ...RM, formula: 'x', est: 90 }] }, 'oneRm.0.formula');
  for (const name of ['', '  ', 'x'.repeat(61), 5]) badTest({ custom: [{ ...OWN, name }] }, 'custom.0.name');
  for (const unit of ['x'.repeat(13), 5, undefined]) badTest({ custom: [{ ...OWN, unit }] }, 'custom.0.unit');
  for (const note of ['x'.repeat(301), 5, null]) {
    badTest({ situps: { reps: 1, note } }, 'situps.note');
    badTest({ custom: [{ ...OWN, note }] }, 'custom.0.note');
  }
  badTest({ situps: { reps: 1, sets: 2 } }, 'situps.sets');
  badTest({ oneRm: [{ ...RM, sets: 2 }] }, 'oneRm.0.sets');
  for (const row of [null, 5, []]) { badTest({ wells: row }, 'wells'); badTest({ oneRm: [row] }, 'oneRm.0'); }
  for (const list of [{}, null, 'x']) badTest({ custom: list }, 'custom');
  for (const t of [null, 'x', 5, []]) assert.deepEqual(tests(t), { code: 'bad-test' });
});

test('a list takes ten rows, each exercise and each name with unit once', () => {
  const rm = n => Array.from({ length: n }, (_, i) => ({ ...RM, exId: `e${i}` }));
  const own = n => Array.from({ length: n }, (_, i) => ({ ...OWN, name: `t${i}` }));
  assert.equal(tests({ oneRm: rm(10), custom: own(10) }).tests.custom.length, 10);
  badTest({ oneRm: rm(11) }, 'oneRm');
  badTest({ custom: own(11) }, 'custom');
  badTest({ oneRm: [RM, { ...RM, kg: 90 }] }, 'oneRm.1.exId');
  badTest({ custom: [OWN, { ...OWN, name: ' Plank ', unit: 's ', value: 1 }] }, 'custom.1.name');
  assert.equal(tests({ custom: [OWN, { ...OWN, unit: '' }] }).tests.custom.length, 2);
});

test('a 1RM row may say it was lifted with one of a pair of bells', () => {
  const [row] = tests({ oneRm: [{ note: 'n', est: 93.3, formula: 'epley', bell: true, ...RM }] }).tests.oneRm;
  assert.equal(JSON.stringify(row), '{"exId":"bench","name":"Bench","kg":80,"reps":5,"bell":true,"formula":"epley","est":93.3,"note":"n"}');
  assert.equal('bell' in tests({ oneRm: [RM] }).tests.oneRm[0], false);
  for (const bell of [false, 1, 'true', null]) badTest({ oneRm: [{ ...RM, bell }] }, 'oneRm.0.bell');
  badTest({ custom: [{ ...OWN, bell: true }] }, 'custom.0.bell');
});

test('unknown names are refused, inherited ones too', () => {
  for (const k of ['nope', 'constructor']) {
    badTest({ [k]: { reps: 1 } }, k);
    badPosture({ [k]: { devs: {} } }, k);
    badPosture({ knees: { devs: { [k]: true } } }, 'knees');
    badPosture({ knees: { devs: {}, [k]: 1 } }, 'knees');
    badTest({ situps: { reps: 1, [k]: 1 } }, `situps.${k}`);
  }
  assert.deepEqual(tests(JSON.parse('{"__proto__":{"reps":1}}')), { code: 'bad-test', field: '__proto__' });
  badPosture(JSON.parse('{"__proto__":{"devs":{}}}'), '__proto__');
  badPosture({ knees: { devs: JSON.parse('{"__proto__":"l"}') } }, 'knees');
});

test('the four new keys are not made up, and come out in the stored order', () => {
  assert.deepEqual(Object.keys(run()), ['date', 'profile', 'values', 'note']);
  assert.deepEqual(tests({}).tests, {});
  assert.deepEqual(posture({}).posture, {});
  assert.deepEqual(tests({ oneRm: [], custom: [] }).tests, {});
  const out = run({
    fatGoal: 15, nextDate: '2027-03-01',
    posture: { feet: { note: 'n', devs: { cavus: 'l', abducted: 'b' } }, head: { devs: {}, note: '' } },
    tests: {
      custom: [{ note: 'c', value: -1.5, unit: ' s ', name: ' Plank ' }],
      oneRm: [{ note: '', est: 93.3, formula: 'epley', reps: 5, kg: 80, name: ' Bench ', exId: 'bench' }],
      vjump: { cm: 40 }, hjump: { cm: 200 }, pushups: { knees: true, reps: 20 }, situps: { reps: 30 }, wells: { note: 'w', zero: 23, cm: 30 },
    },
  });
  assert.equal(JSON.stringify(Object.keys(out)), '["date","profile","values","note","tests","posture","nextDate","fatGoal"]');
  assert.equal(JSON.stringify(out.tests), '{"wells":{"cm":30,"zero":23,"note":"w"},"situps":{"reps":30},"pushups":{"reps":20,"knees":true},'
    + '"hjump":{"cm":200},"vjump":{"cm":40},"oneRm":[{"exId":"bench","name":"Bench","kg":80,"reps":5,"formula":"epley","est":93.3}],'
    + '"custom":[{"name":"Plank","unit":"s","value":-1.5,"note":"c"}]}');
  assert.equal(JSON.stringify(out.posture), '{"head":{"devs":{}},"feet":{"devs":{"cavus":"l","abducted":"b"},"note":"n"}}');
});

test('a side goes where one is asked for, and only there', () => {
  for (const side of ['l', 'r', 'b']) assert.deepEqual(posture({ knees: { devs: { valgus: side } } }).posture.knees.devs, { valgus: side });
  for (const side of [true, 'x', '', null, false]) badPosture({ knees: { devs: { valgus: side } } }, 'knees');
  assert.deepEqual(posture({ head: { devs: { forward: true } } }).posture.head.devs, { forward: true });
  for (const side of ['l', 'b', 1, false]) badPosture({ head: { devs: { forward: side } } }, 'head');
  for (const region of [null, 5, [], {}, { devs: null }, { devs: [] }, { note: 'x' }]) badPosture({ hip: region }, 'hip');
  assert.equal(posture({ spine: { devs: {}, note: 'x'.repeat(500) } }).posture.spine.note.length, 500);
  for (const note of ['x'.repeat(501), 5, null]) badPosture({ spine: { devs: {}, note } }, 'spine');
  for (const p of [null, 'x', 5, []]) assert.deepEqual(posture(p), { code: 'bad-posture' });
});

test('opposite deviations do not go together on the same side', () => {
  for (const [a, b] of POSTURE_CONFLICTS) {
    const [region, devs] = Object.entries(POSTURE).find(([, d]) => Object.hasOwn(d, a));
    const sides = devs[a] ? [['l', 'l'], ['r', 'r'], ['b', 'l'], ['r', 'b'], ['b', 'b']] : [[true, true]];
    for (const [x, y] of sides) badPosture({ [region]: { devs: { [a]: x, [b]: y } } }, region);
    if (devs[a]) assert.deepEqual(posture({ [region]: { devs: { [a]: 'l', [b]: 'r' } } }).posture[region].devs, { [a]: 'l', [b]: 'r' });
  }
});

test('the next assessment is a real date from the assessment on; blank is none', () => {
  for (const v of [null, '']) assert.deepEqual([run({ nextDate: v }).nextDate, run({ fatGoal: v }).fatGoal], [null, null]);
  for (const d of ['2026-12-29', '2030-01-01']) assert.equal(run({ nextDate: d }).nextDate, d);
  for (const d of ['2026-12-28', '2027-02-30', 'x', 2027]) assert.deepEqual(run({ nextDate: d }), { code: 'bad-next-date' }, String(d));
});

const EXTRA = freeze(run({ values: { weightKg: 60 }, tests: ROWS, posture: { head: { devs: {} } }, nextDate: '2027-01-10', fatGoal: 15 }));
const draftOf = content => freeze(newAssessment({ id: 'a1', trainerId: 'tr' }, content, 100));
const doneOf = content => freeze(concludeAssessment(draftOf(content), content, 200));

test('a part left out of a save is kept, an empty one is erased', () => {
  const kept = saveAssessment(draftOf(EXTRA), run({ values: { weightKg: 61 } }), 200);
  for (const k of ['tests', 'posture', 'nextDate', 'fatGoal']) assert.deepEqual(kept[k], EXTRA[k], k);
  const erased = saveAssessment(draftOf(EXTRA), run({ tests: {}, posture: {}, nextDate: null, fatGoal: '' }), 200);
  assert.deepEqual([erased.tests, erased.posture, erased.nextDate, erased.fatGoal], [{}, {}, null, null]);
});

test('a date moved past the stored next assessment clears it', () => {
  const moved = date => saveAssessment(draftOf({ ...EXTRA, date: '2026-12-01' }), contentOf({ date }, Date.parse('2027-02-01T00:00:00Z')), 200);
  assert.equal(moved('2027-01-11').nextDate, null);
  assert.equal(moved('2027-01-10').nextDate, '2027-01-10');
  assert.equal('nextDate' in saveAssessment(draftOf(FULL), FULL, 200), false);
});

test('a test or a posture region alone concludes, counted on the record as it will be kept', () => {
  for (const part of [{ tests: { situps: { reps: 0 } } }, { posture: { head: { devs: {} } } }]) {
    const only = freeze(run(part));
    assert.equal(statusOf(doneOf(only)), 'done');
    // An older app corrects it without sending the part: what is kept still counts.
    const fixed = saveAssessment(doneOf(only), run({ note: 'fixed' }), 300);
    assert.deepEqual([fixed.note, fixed.tests, fixed.posture], ['fixed', only.tests, only.posture]);
    assert.equal(statusOf(concludeAssessment(draftOf(only), run(), 200)), 'done');
    throwsCode(() => saveAssessment(doneOf(only), run({ tests: {}, posture: {} }), 300), 'no-values');
  }
  throwsCode(() => concludeAssessment(draftOf(EXTRA), run({ tests: {}, posture: {}, nextDate: '2027-01-01', fatGoal: 15 }), 200), 'no-values');
});

test('tests and posture leave for the trainer only when they are consented', () => {
  const done = doneOf(EXTRA);
  for (const out of [forTrainer(done), forTrainer(done, false), ...[done, done].map(forTrainer)]) {
    assert.deepEqual(['tests' in out, 'posture' in out, out.nextDate, out.fatGoal], [false, false, '2027-01-10', 15]);
  }
  for (const out of [forTrainer(done, true), forStudent(done)]) {
    assert.deepEqual([out.tests, out.posture, out.nextDate, out.fatGoal], [EXTRA.tests, EXTRA.posture, '2027-01-10', 15]);
  }
});
