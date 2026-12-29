/* The rules of a physical assessment: what a trainer records about a student, and how the record moves.
 *
 *   content  { date, profile: { sex?, birthDate?, heightCm? }, values: { [key]: number }, note }
 *   record   { id, trainerId, ...content, createdAt, updatedAt, concludedAt, _rev }
 *
 * Values are kept in kg, cm, mm, %, kcal, bpm and ml/kg/min. Draft or done is read from concludedAt. Every
 * function returns a new value and never mutates its argument. Errors carry a `.code`. No I/O here, and no
 * imports: the app's tests load this file too. */

export const ASSESSMENT_LIMITS = { records: 100, note: 2000 };
export const HEIGHT_RANGE = [50, 260];
export const CIRCUMFERENCES = ['neck', 'shoulders', 'chest', 'waist', 'hips', 'abdomen', 'upperArmLeft', 'upperArmRight', 'forearmLeft', 'forearmRight', 'wristLeft', 'wristRight', 'thighLeft', 'thighRight', 'calfLeft', 'calfRight', 'ankleLeft', 'ankleRight'];

const ranged = (keys, min, max) => Object.fromEntries(keys.map(k => [k, [min, max]]));
// The order here is the order values are kept in.
export const VALUE_RANGES = {
  weightKg: [20, 400],
  ...ranged(['skChest', 'skMidaxillary', 'skTriceps', 'skSubscapular', 'skAbdominal', 'skSuprailiac', 'skThigh', 'skBiceps', 'skCalf'], 1, 80),
  ...ranged(CIRCUMFERENCES, 1, 300),
  ...ranged(['bnHumerus', 'bnWrist', 'bnFemur', 'bnAnkle'], 2, 20),
  bioFat: [2, 70], bioMuscle: [5, 150], bioWater: [20, 80], bioVisceral: [1, 60], bioBmr: [500, 5000], bioBone: [0.5, 10],
  hrRest: [25, 150], hrMax: [100, 230], vo2max: [5, 100],
};

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const fail = c => Object.assign(new Error(c), { code: c });
const isDate = s => { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };   // as in rx.js
const isPast = (s, last) => isDate(s) && s >= '1900-01-01' && s <= last;
const isBlank = v => v === undefined || v === null || v === '';
// The number as it is kept (three decimals), or undefined when it is not a number inside the range.
const numberIn = (v, [min, max]) => { if (!Number.isFinite(v)) return undefined; const n = Math.round(v * 1000) / 1000; return n >= min && n <= max ? n : undefined; };

export function contentOf(body, now) {
  const date = body?.date;
  // UTC+14 is the furthest a device's today can be ahead of the server's.
  if (!isPast(date, new Date(now + 14 * 3600e3).toISOString().slice(0, 10))) return { code: 'bad-date' };

  const given = body.profile ?? {};
  if (!isObj(given)) return { code: 'bad-profile' };
  const profile = {};
  if (!isBlank(given.sex)) {
    if (given.sex !== 'm' && given.sex !== 'f') return { code: 'bad-profile', field: 'sex' };
    profile.sex = given.sex;
  }
  if (!isBlank(given.birthDate)) {
    if (!isPast(given.birthDate, date)) return { code: 'bad-profile', field: 'birthDate' };
    profile.birthDate = given.birthDate;
  }
  if (!isBlank(given.heightCm)) {
    const heightCm = numberIn(given.heightCm, HEIGHT_RANGE);
    if (heightCm === undefined) return { code: 'bad-profile', field: 'heightCm' };
    profile.heightCm = heightCm;
  }

  const sent = body.values ?? {};
  if (!isObj(sent)) return { code: 'bad-value' };
  // hasOwn: "constructor" is not a measure, and every object inherits one.
  const unknown = Object.keys(sent).find(k => !Object.hasOwn(VALUE_RANGES, k));
  if (unknown !== undefined) return { code: 'bad-value', field: unknown };
  const values = {};
  for (const [key, range] of Object.entries(VALUE_RANGES)) {
    if (isBlank(sent[key])) continue;
    const kept = numberIn(sent[key], range);
    if (kept === undefined) return { code: 'bad-value', field: key };
    values[key] = kept;
  }

  const note = body.note === undefined ? '' : body.note;
  if (typeof note !== 'string' || note.length > ASSESSMENT_LIMITS.note) return { code: 'bad-note' };
  return { date, profile, values, note };
}

export const hasMeasure = content => Object.keys(content.values).length > 0;
export const statusOf = rec => (rec.concludedAt != null ? 'done' : 'draft');

export const newAssessment = ({ id, trainerId }, content, now) =>
  ({ id, trainerId, ...content, createdAt: now, updatedAt: now, concludedAt: null, _rev: 1 });

// A draft may be empty; a concluded one is what the student reads, so it keeps at least one value.
export function saveAssessment(rec, content, now) {
  if (statusOf(rec) === 'done' && !hasMeasure(content)) throw fail('no-values');
  return { ...rec, ...content, updatedAt: now, _rev: rec._rev + 1 };
}

export function concludeAssessment(rec, content, now) {
  if (statusOf(rec) === 'done') throw fail('already-concluded');
  if (!hasMeasure(content)) throw fail('no-values');
  return { ...saveAssessment(rec, content, now), concludedAt: now };
}

export const forTrainer = ({ trainerId, ...rest }) => rest;
export const forStudent = ({ id, date, profile, values, note, concludedAt, updatedAt }) =>
  ({ id, date, profile, values, note, concludedAt, updatedAt });
