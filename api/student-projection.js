/* What a trainer may read of a student. The copy is built field by field: what is not listed here
   does not leave. Never add note, notePin, hr or restHr. A listed key with no shape of its own
   passes only as a primitive or an array of primitives. */
import { HASH_RE, referencedHashes } from './media.js';

export const CONSENT_TEXT = 6;

/** Each share has its own minimum text version, so a new text takes nothing away: `extras` (sex,
 *  birth date, height, workout media) needs 2, the food diary needs 3 and `diet` on, and `tracking`
 *  (the diary's water and the student's own goals) needs 4 and `diet` on, `assessments` (physical
 *  assessments) needs 5, and `physical` (their physical tests and posture) needs 6 and `assessments` on. */
export function sharesOf(consent) {
  const text = typeof consent?.text === 'number' ? consent.text : 0;
  return {
    measures: consent?.measures === true,
    photos: consent?.photos === true,
    extras: text >= 2,
    diet: consent?.diet === true && text >= 3,
    tracking: consent?.diet === true && text >= 4,
    assessments: consent?.assessments === true && text >= 5,
    physical: consent?.assessments === true && text >= 6,
  };
}

/* ---- shapes: value -> what of it may leave, or undefined to leave it behind ---- */

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isPrim = v => v === null || typeof v !== 'object';
const value = v => (isPrim(v) ? v : Array.isArray(v) && v.every(isPrim) ? [...v] : undefined);
// Only the keys the source has: the app's readers tell an absent field from a null one.
const pick = (src, shape) => Object.fromEntries(Object.entries(shape)
  .filter(([k]) => Object.hasOwn(src, k))
  .map(([k, f]) => [k, f(src[k])])
  .filter(([, v]) => v !== undefined));
const record = shape => v => (v === null ? null : isObj(v) ? pick(v, shape) : undefined);
const list = f => v => (v === null ? null : Array.isArray(v) ? v.map(f).filter(x => x != null) : undefined);
const map = (f, keyOk = () => true) => v => (!isObj(v) ? undefined : Object.fromEntries(
  Object.entries(v).filter(([k]) => keyOk(k)).map(([k, x]) => [k, f(x)]).filter(([, x]) => x !== undefined)));
const keys = names => Object.fromEntries(names.split(' ').map(k => [k, value]));
export { keys, list, map, record };   // diary.js projects the same way

/* ---- one constant per level ---- */

const UNIT = 'unit u weightUnit weight_unit loadUnit';
// What a reader infers a mode from when nothing states it (lib/workout-model.js inferredMode).
const MODE = 'mode r reps actualReps sec seconds durationSec min speed';

// Muscle metadata, wherever lib/muscles.js may look for it, under every name it accepts.
const MUSCLE = {
  ...keys('bp eq tg mg sm primaries secondaries muscleGroups muscles targetMuscles primaryMuscles primary secondaryMuscles secondary'),
  muscleWeights: v => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'number')) : undefined),
};

// A routine exercise, and the target and plan a logged entry carries of it.
const CONFIG = {
  ...keys(`id sg sets setsMax repsMin repsMax weight incline side bodyweight assisted dbLoad pyramid pyramidRest pyramidWeight prog inc backoff lastToFailure deloadFactor restSec restOff warmupSets warmupRestSec warmupRestOff sideRestSec sideRestOff sgName sgRest ${MODE} ${UNIT}`),
  intensifier: record(keys('type count pct totalReps restSec')),
};

const DROP = keys(`w r rir rpe failure ${UNIT}`);
const CLUSTER = keys('r restSec');
const EXTRAS = { drops: list(record(DROP)), clusters: list(record(CLUSTER)) };
const SIDE = { ...keys(`done w r sec rir rpe failure type ${UNIT}`), ...EXTRAS };
const SET = {
  ...keys(`done w incline side rir rpe failure phase warmup type max tPrep tWork tRest at ${MODE} ${UNIT}`),
  ...EXTRAS,
  sides: record({ L: record(SIDE), R: record(SIDE) }),
};

const ENTRY = {
  ...keys(`id n topW rid noProg sg bodyweight assisted ${MODE} ${UNIT}`),
  ...MUSCLE,
  sets: list(record(SET)),
  target: record(CONFIG),
  planned: record(CONFIG),
  exercise: record(MUSCLE),
  muscleSnapshot: record({ n: value, ...MUSCLE }),
};

const POSTER = keys('hash mime size width height');
// A file is named by its content hash; a ref without one points at nothing.
const hashed = shape => v => (isObj(v) && typeof v.hash === 'string' && HASH_RE.test(v.hash) ? pick(v, shape) : undefined);
const MEDIA = hashed({ ...keys('kind hash mime size width height dur codec at'), poster: hashed(POSTER) });

const WORKOUT = {
  ...keys(`id d start end name routineId routineIds bw bodyweight bwUnit bodyweightUnit vol prs excludeFromProgression _ts ${UNIT}`),
  entries: list(record(ENTRY)),
};
const MESSAGE = keys('text at');

const ROUTINE = { ...keys('id name emoji'), ex: list(record(CONFIG)), rx: record(keys('v p')) };
const CUSTOM = { ...keys('id n desc custom assisted aliases'), ...MUSCLE };

export const MEASUREMENT_KEYS = ('neck shoulders chest waist hips abdomen upperArmLeft upperArmRight forearmLeft forearmRight '
  + 'wristLeft wristRight thighLeft thighRight calfLeft calfRight ankleLeft ankleRight bodyFat '
  + 'skChest skMidaxillary skTriceps skSubscapular skAbdominal skSuprailiac skThigh skBiceps skCalf '
  + 'bnHumerus bnWrist bnFemur bnAnkle').split(' '); // hand-copied from frontend lib/measurements.js

const MEASURES = {
  measurements: list(record({ ...keys(['d', 't', ...MEASUREMENT_KEYS].join(' ')), other: list(record(keys('id name value unit'))) })),
  customMeasurements: list(record(keys('id name enabled unit'))),
  measurementEnabled: value,
};
// body, the figure of the muscle map, says the sex too.
const PROFILE = keys('sex birthDate heightCm body');

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const day = v => (typeof v === 'string' || (Array.isArray(v) && v.every(x => typeof x === 'string')) ? value(v) : undefined);
const tagged = name => v => (typeof v === 'string' ? v : record(keys(name))(v));

// A day photo is filed under its own hash; a cleared or broken entry stays home.
const dayPhotos = v => (!isObj(v) ? undefined : Object.fromEntries(Object.entries(v).flatMap(([hash, e]) => {
  const m = isObj(e) ? MEDIA(e.m) : undefined;
  return m && m.hash === hash && typeof e.d === 'string' && ISO.test(e.d) ? [[hash, { d: e.d, m }]] : [];
})));

const STATE = {
  ...keys('unit speedUnit oneRmFormula volumeWarmups effort showRir weekStart wdec targetW scheduleMode'),
  rateGoal: record(keys('dir by lo hi')),
  bodyweight: list(record(keys(`d w t ${UNIT}`))),
  routines: list(record(ROUTINE)),
  week: map(day, k => /^[0-6]$/.test(k)),
  dayPlan: map(day, k => ISO.test(k)),
  queue: record(keys('ids since startsOn label strict rotationId')),
  rotation: record(keys('id sequence label at')),
  exWeights: map(record(keys(`w d ${UNIT}`))),
  dbLoad: map(tagged('mode')),
  loadKind: map(tagged('kind')),
};

/* ---- the days and the message ---- */

// A time as the app stores it (a number, or digits in old records), else null.
const ms = v => ((typeof v === 'number' || (typeof v === 'string' && v.trim())) && Number.isFinite(Number(v)) ? Number(v) : null);

// `d` when it is a real date (2026-02-31 rolls over, so it differs), else null.
function dateOf(w) {
  const d = typeof w.d === 'string' && ISO.test(w.d) ? new Date(w.d + 'T00:00:00Z') : null;
  return d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === w.d ? w.d : null;
}

// `d`, else the UTC date of `start`, else nothing. Only for choosing and sorting here: what is sent is
// dateOf, so that the app works out the local day of `start` itself.
function dayOf(w) {
  const d = dateOf(w);
  if (d) return d;
  const start = new Date(ms(w.start) ?? NaN);
  return Number.isNaN(start.getTime()) ? null : start.toISOString().slice(0, 10);
}

// Messages go from the day of the link on; without that day, none do.
const sinceLink = (w, linkedDay) => typeof linkedDay === 'string' && ISO.test(linkedDay) && dayOf(w) >= linkedDay;

const workoutsOf = state => (Array.isArray(state?.workouts) ? state.workouts.filter(isObj) : []);

/* ---- exports ---- */

/** A new object holding what `shares` lets out of `state`; `linkedDay` is 'YYYY-MM-DD'. */
export function projectState(state, shares, linkedDay) {
  if (!isObj(state)) return {};
  const measures = shares?.measures === true;
  const photos = shares?.photos === true;
  const extras = shares?.extras === true;
  const files = photos && extras;
  const workout = { ...WORKOUT, ...(files ? { media: list(MEDIA) } : {}) };
  return pick(state, {
    ...STATE,
    workouts: list(w => {
      if (!isObj(w)) return undefined;
      const out = pick(w, workout);
      if (sinceLink(w, linkedDay) && isObj(w.toTrainer)) out.toTrainer = pick(w.toTrainer, MESSAGE);
      return out;
    }),
    customEx: list(record({ ...CUSTOM, ...(files ? { media: MEDIA } : {}) })),
    ...(measures ? MEASURES : {}),
    ...(measures && extras ? PROFILE : {}),
    ...(photos ? { dayPhotos } : {}),
  });
}

/** Every media hash of a projection, posters included: the files the trainer may ask for. */
export const projectionHashes = data => referencedHashes(data);

/** `[{ d, start, end }]`: the workouts from `sinceDay` on, plus the latest one before it. `d` is null
    for one with no date of its own. */
export function trainingDigest(state, sinceDay) {
  const all = workoutsOf(state)
    .map(w => ({ day: dayOf(w), row: { d: dateOf(w), start: ms(w.start), end: ms(w.end) } }))
    .filter(w => w.day)
    .sort((a, b) => a.day.localeCompare(b.day) || a.row.start - b.row.start);
  const first = all.findIndex(w => w.day >= sinceDay);
  return all.slice(Math.max(0, (first < 0 ? all.length : first) - 1)).map(w => w.row);
}

/** The messages written since `sinceMs` on workouts since the link, newest first. */
export function messagesOf(state, linkedDay, sinceMs) {
  return workoutsOf(state).flatMap(w => {
    const { text, at } = isObj(w.toTrainer) ? w.toTrainer : {};
    if (!sinceLink(w, linkedDay) || typeof text !== 'string' || !text.trim() || typeof at !== 'number' || !(at >= sinceMs)) return [];
    const str = v => (typeof v === 'string' ? v : null);
    return [{ workoutId: str(w.id), d: dateOf(w), start: ms(w.start), name: str(w.name), text, at }];
  }).sort((a, b) => b.at - a.at);
}
