/* The privacy boundary of the trainer's follow-up: what student-projection.js lets out is all a
   trainer's browser ever gets. The fixture holds every allowed field at every level; `plant` adds
   strings that must never leave next to them. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_TEXT, sharesOf, projectState, projectionHashes, trainingDigest, messagesOf,
} from '../student-projection.js';

const HASH = c => c.repeat(64);
const LINKED = '2026-03-01';
const ALL = { measures: true, photos: true, extras: true };

const UNIT = 'unit u weightUnit weight_unit loadUnit';
const MUSCLE = 'bp eq tg mg sm primaries secondaries muscleGroups muscles targetMuscles primaryMuscles primary secondaryMuscles secondary';
const MODE = 'mode r reps actualReps sec seconds durationSec min speed';
const CONFIG = `id sg sets setsMax repsMin repsMax weight incline side bodyweight assisted dbLoad pyramid pyramidRest pyramidWeight prog inc backoff lastToFailure deloadFactor restSec restOff warmupSets warmupRestSec warmupRestOff sideRestSec sideRestOff sgName sgRest ${MODE} ${UNIT}`;
const BODY_KEYS = 'neck shoulders chest waist hips abdomen upperArmLeft upperArmRight forearmLeft forearmRight wristLeft wristRight thighLeft thighRight calfLeft calfRight ankleLeft ankleRight bodyFat skChest skMidaxillary skTriceps skSubscapular skAbdominal skSuprailiac skThigh skBiceps skCalf bnHumerus bnWrist bnFemur bnAnkle';

const fields = names => Object.fromEntries(names.split(' ').map(k => [k, `v-${k}`]));

// `add(object)` decorates every object of the fixture: identity gives the expected output.
function fixture(add = o => o) {
  const rec = (names, extra = {}) => add({ ...fields(names), ...extra });
  const media = c => add({
    kind: 'video', hash: HASH(c), mime: 'video/mp4', size: 10, width: 2, height: 3, dur: 1.5, codec: 'avc1', at: 7,
    poster: add({ hash: HASH(String(Number(c) + 1)), mime: 'image/webp', size: 4, width: 2, height: 3 }),
  });
  const drop = () => rec(`w r rir rpe failure ${UNIT}`);
  const cluster = () => rec('r restSec');
  const side = () => rec(`done w r sec rir rpe failure type ${UNIT}`, { drops: [drop()], clusters: [cluster()] });
  const set = () => rec(`done w r reps actualReps sec seconds durationSec min speed incline side mode rir rpe failure phase warmup type max tPrep tWork tRest at ${UNIT}`,
    { drops: [drop()], clusters: [cluster()], sides: add({ L: side(), R: side() }) });
  const config = () => rec(CONFIG, {
    pyramid: [12, 8, 'max'], pyramidRest: [60, 90], pyramidWeight: [20, 30],
    intensifier: rec('type count pct totalReps restSec'),
  });
  const muscles = () => rec(MUSCLE, { muscleWeights: add({ chest: 1, triceps: 0.4 }), primaries: ['chest'] });
  const entry = () => rec(`id n topW rid noProg ${MODE} sg bodyweight assisted ${MUSCLE} ${UNIT}`, {
    sets: [set()], target: config(), planned: config(), exercise: muscles(),
    muscleSnapshot: add({ ...muscles(), n: 'v-n' }), muscleWeights: add({ chest: 1 }),
  });
  const state = add({
    ...fields('unit speedUnit oneRmFormula volumeWarmups effort showRir weekStart wdec body targetW scheduleMode sex birthDate heightCm'),
    rateGoal: rec('dir by lo hi'),
    bodyweight: [rec(`d w t ${UNIT}`)],
    routines: [rec('id name emoji', { ex: [config()], rx: rec('v p') })],
    week: { 0: 'r1', 1: ['r1', 'r2'] },
    dayPlan: { '2026-03-02': 'rest' },
    queue: rec('since startsOn label strict rotationId', { ids: ['r1'] }),
    rotation: rec('id label at', { sequence: ['r1', 'r1'] }),
    exWeights: { x1: rec(`w d ${UNIT}`) },
    dbLoad: { x1: 'each', x2: rec('mode') },
    loadKind: { x1: 'plates', x2: rec('kind') },
    customEx: [rec(`id n bp desc custom assisted ${MUSCLE}`, { aliases: ['a'], muscleWeights: add({ chest: 1 }), media: media('1') })],
    workouts: [rec(`id d start end name routineId bw bodyweight bwUnit bodyweightUnit vol excludeFromProgression _ts ${UNIT}`, {
      d: '2026-03-05', routineIds: ['r1'], prs: ['x1'], entries: [entry()], media: [media('3')],
      toTrainer: rec('text at', { at: 100 }),
    })],
    measurements: [rec(`d t ${BODY_KEYS}`, { other: [rec('id name value unit')] })],
    customMeasurements: [rec('id name enabled unit')],
    measurementEnabled: ['neck'],
    dayPhotos: { [HASH('5')]: add({ d: '2026-03-06', m: media('5') }) },
  });
  return state;
}

let n = 0;
const plant = o => ({
  ...o,
  ...Object.fromEntries('note notePin hr restHr url secretThing'.split(' ').map(k => [k, `SENTINEL-${k}-${n++}`])),
});

function dirtyState() {
  return {
    ...fixture(plant),
    dayNotes: { '2026-03-05': { text: 'SENTINEL-day' } },
    bodyNotes: { '2026-03-05': { text: 'SENTINEL-body' } },
    exNotes: { x1: 'SENTINEL-ex' },
    gymCards: [{ name: 'SENTINEL-card' }],
    reminder: { time: 'SENTINEL-reminder' },
    coach: { text: 'SENTINEL-coach' },
    favEx: ['SENTINEL-fav'],
    active: { name: 'SENTINEL-active' },
  };
}

const freeze = o => {
  if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o); }
  return o;
};

test('only a real yes counts as consent', () => {
  assert.equal(CONSENT_TEXT, 6);
  assert.deepEqual(sharesOf({ measures: true, photos: true, text: 2 }), { ...ALL, diet: false, tracking: false, assessments: false, physical: false });
  assert.deepEqual(sharesOf({ measures: 'true', photos: 1, text: '2' }), { measures: false, photos: false, extras: false, diet: false, tracking: false, assessments: false, physical: false });
  assert.deepEqual(sharesOf(undefined), { measures: false, photos: false, extras: false, diet: false, tracking: false, assessments: false, physical: false });
  assert.equal(sharesOf({ text: 1 }).extras, false);
});

test('each share has its own minimum text version', () => {
  const at2 = sharesOf({ measures: true, photos: true, diet: true, text: 2 });
  assert.deepEqual(at2, { measures: true, photos: true, extras: true, diet: false, tracking: false, assessments: false, physical: false });
  assert.equal(sharesOf({ diet: true, text: 3 }).diet, true);
  assert.equal(sharesOf({ diet: false, text: 3 }).diet, false);
  assert.equal(sharesOf({ diet: 'yes', text: 3 }).diet, false);
  // water and the student's own goals came with text 4; meals keep going with 3
  assert.equal(sharesOf({ diet: true, text: 3 }).tracking, false);
  assert.deepEqual([sharesOf({ diet: true, text: 4 }).diet, sharesOf({ diet: true, text: 4 }).tracking], [true, true]);
  assert.equal(sharesOf({ diet: false, text: 4 }).tracking, false);
  assert.equal(sharesOf({ diet: 'yes', text: 4 }).tracking, false);
  // the physical assessment came with text 5 and takes nothing from the others
  const all = { measures: true, diet: true, assessments: true };
  assert.equal(sharesOf({ ...all, text: 5 }).assessments, true);
  assert.deepEqual(sharesOf({ ...all, text: 4 }), { ...sharesOf({ ...all, text: 5 }), assessments: false, physical: false });
  assert.equal(sharesOf({ assessments: 'yes', text: 5 }).assessments, false);
  assert.equal(sharesOf({ text: 5 }).assessments, false);
  // tests and posture came with text 6, under the same switch
  assert.deepEqual([sharesOf({ ...all, text: 6 }).assessments, sharesOf({ ...all, text: 6 }).physical], [true, true]);
  assert.deepEqual(sharesOf({ ...all, text: 5 }), { ...sharesOf({ ...all, text: 6 }), physical: false });
  assert.equal(sharesOf({ assessments: false, text: 6 }).physical, false);
  assert.equal(sharesOf({ assessments: 'yes', text: 6 }).physical, false);
});

test('every allowed field arrives', () => {
  assert.deepEqual(projectState(fixture(), ALL, LINKED), fixture());
});

test('no note, heart rate or unknown field leaves', () => {
  const out = projectState(dirtyState(), ALL, LINKED);
  assert.doesNotMatch(JSON.stringify(out), /SENTINEL/);
  assert.deepEqual(out, fixture());
});

test('an object where a primitive is expected is dropped', () => {
  const out = projectState({
    body: { note: 'SENTINEL' }, unit: ['kg', { note: 'SENTINEL' }], targetW: null,
    week: { 1: { note: 'SENTINEL' }, 2: ['r1', { note: 'SENTINEL' }], 'SENTINEL-key': 'r1' },
    dayPlan: { 'SENTINEL-key': 'r1' },
    workouts: [{ name: { note: 'SENTINEL' }, entries: [{ target: 'SENTINEL', sets: [{ w: { hr: 'SENTINEL' } }] }] }],
  }, ALL, LINKED);
  assert.doesNotMatch(JSON.stringify(out), /SENTINEL/);
  assert.deepEqual(out, { targetW: null, week: {}, dayPlan: {}, workouts: [{ entries: [{ sets: [{}] }] }] });
});

test('each group leaves only with its consent', () => {
  for (const measures of [false, true]) for (const photos of [false, true]) for (const extras of [false, true]) {
    const out = projectState(fixture(), { measures, photos, extras }, LINKED);
    const why = JSON.stringify({ measures, photos, extras });
    for (const k of ['measurements', 'customMeasurements', 'measurementEnabled']) assert.equal(k in out, measures, `${k} ${why}`);
    for (const k of ['sex', 'birthDate', 'heightCm', 'body']) assert.equal(k in out, measures && extras, `${k} ${why}`);
    assert.equal('dayPhotos' in out, photos, why);
    assert.equal('media' in out.workouts[0], photos && extras, why);
    assert.equal('media' in out.customEx[0], photos && extras, why);
    for (const k of ['workouts', 'bodyweight', 'routines', 'customEx', 'targetW']) assert.ok(k in out, `${k} ${why}`);
  }
});

test('a message before the link stays home', () => {
  const msg = { text: 'hi', at: 5 };
  const state = {
    workouts: [
      { id: 'before', d: '2026-02-28', toTrainer: msg },
      { id: 'day-of', d: LINKED, toTrainer: msg },
      { id: 'by-start', start: Date.UTC(2026, 2, 2, 12), toTrainer: msg },
      { id: 'old-start', d: 'x', start: Date.UTC(2026, 1, 2, 12), toTrainer: msg },
      { id: 'no-day', toTrainer: msg },
      { id: 'bad-start', start: 'soon', toTrainer: msg },
    ],
  };
  const sent = linked => projectState(state, ALL, linked).workouts.filter(w => w.toTrainer).map(w => w.id);
  assert.deepEqual(sent(LINKED), ['day-of', 'by-start']);
  for (const nothing of [undefined, null, '', 'yesterday']) {
    assert.deepEqual(sent(nothing), []);
    assert.deepEqual(messagesOf(state, nothing, 0), []);
  }
  assert.deepEqual(messagesOf(state, LINKED, 0).map(m => m.workoutId), ['day-of', 'by-start']);
});

test('messages are the recent ones, newest first', () => {
  const state = {
    workouts: [null, 3,
      { id: 'a', d: '2026-03-02', start: 9, name: 'Push', note: 'SENTINEL', toTrainer: { text: 'one', at: 100, note: 'SENTINEL' } },
      { id: 'b', d: '2026-03-03', toTrainer: { text: 'two', at: 300 } },
      { id: 'c', d: '2026-03-04', toTrainer: { text: 'old', at: 10 } },
      { id: 'd', d: '2026-03-04', toTrainer: { text: '  ', at: 400 } },
      { id: 'e', d: '2026-03-04', toTrainer: { text: { hr: 1 }, at: 400 } },
    ],
  };
  assert.deepEqual(messagesOf(state, LINKED, 50), [
    { workoutId: 'b', d: '2026-03-03', start: null, name: null, text: 'two', at: 300 },
    { workoutId: 'a', d: '2026-03-02', start: 9, name: 'Push', text: 'one', at: 100 },
  ]);
  assert.deepEqual(messagesOf(null, LINKED, 0), []);
});

test('odd shapes are skipped', () => {
  for (const nothing of [null, undefined, 3, 'x', []]) assert.deepEqual(projectState(nothing, ALL, LINKED), {});
  assert.deepEqual(projectState({}, ALL, LINKED), {});
  const out = projectState({
    workouts: [null, 3, { entries: null }, { d: 'x', entries: [null, { sets: [null] }] }],
    customEx: 'x', routines: [null, { ex: [7] }], measurements: [null, { other: [null] }],
    dayPhotos: { a: null, [HASH('a')]: { _ts: 1 }, [HASH('b')]: { d: '2026-03-01', m: { hash: HASH('c') } }, SENTINEL: { d: 'd', m: { hash: 'SENTINEL' } } },
  }, ALL, LINKED);
  assert.deepEqual(out, {
    workouts: [{ entries: null }, { d: 'x', entries: [{ sets: [] }] }],
    routines: [{ ex: [] }], measurements: [{ other: [] }], dayPhotos: {},
  });
});

test('projectionHashes holds posters and only what the projection has', () => {
  const state = fixture();
  state.workouts[0].media.push({ hash: 'nope', poster: { hash: HASH('e') } });
  assert.deepEqual([...projectionHashes(projectState(state, ALL, LINKED))].sort(), ['1', '2', '3', '4', '5', '6'].map(HASH));
  const noExtras = projectState(state, { ...ALL, extras: false }, LINKED);
  assert.deepEqual([...projectionHashes(noExtras)].sort(), ['5', '6'].map(HASH));
  assert.equal(projectionHashes(projectState(state, { ...ALL, photos: false }, LINKED)).size, 0);
});

test('trainingDigest keeps the latest workout before the window', () => {
  const w = (d, start) => ({ d, start, end: start + 1, name: 'SENTINEL', entries: [] });
  const state = { workouts: [w('2026-03-10', 4), w('2026-01-05', 2), null, w('2026-01-01', 1), w('2026-03-01', 3), { name: 'no day' }] };
  const row = (d, start) => ({ d, start, end: start + 1 });
  assert.deepEqual(trainingDigest(state, '2026-03-01'), [row('2026-01-05', 2), row('2026-03-01', 3), row('2026-03-10', 4)]);
  assert.deepEqual(trainingDigest(state, '2026-04-01'), [row('2026-03-10', 4)]);
  assert.equal(trainingDigest(state, '2025-01-01').length, 4);
  assert.deepEqual(trainingDigest(null, '2026-03-01'), []);
  assert.deepEqual(trainingDigest({ workouts: [{ d: '2026-03-02', start: { hr: 1 } }] }, '2026-03-01'), [{ d: '2026-03-02', start: null, end: null }]);
});

test('a workout with no real date is sent without one, for the app to take the local day of its start', () => {
  const late = Date.parse('2026-03-10T23:30:00-03:00');   // the 11th in UTC
  const toTrainer = { text: 'hi', at: 5 };
  for (const d of [undefined, null, 'x', '2026-02-31', '2026-13-01']) {
    const state = { workouts: [{ id: 'a', d: '2026-03-12', start: late + 1, toTrainer }, { id: 'b', d, start: late, toTrainer }] };
    assert.deepEqual(trainingDigest(state, '2026-03-11'), [{ d: null, start: late, end: null }, { d: '2026-03-12', start: late + 1, end: null }], String(d));
    assert.deepEqual(messagesOf(state, '2026-03-11', 0).map(m => [m.workoutId, m.d]), [['a', '2026-03-12'], ['b', null]], String(d));
    assert.deepEqual(messagesOf(state, '2026-03-12', 0).map(m => m.workoutId), ['a'], String(d));
  }
  assert.deepEqual(trainingDigest({ workouts: [{ d: '2026-02-31' }] }, '2026-01-01'), []);
});

test('the input is not mutated', () => {
  const state = freeze(dirtyState());
  const out = projectState(state, ALL, LINKED);
  assert.notEqual(out.week[1], state.week[1]);
  projectionHashes(out);
  trainingDigest(state, LINKED);
  messagesOf(state, LINKED, 0);
});
