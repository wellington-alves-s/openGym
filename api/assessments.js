/* The rules of a physical assessment: what a trainer records about a student, and how the record moves.
 *
 *   content  { date, profile: { sex?, birthDate?, heightCm? }, values: { [key]: number }, note,
 *              tests?, posture?, nextDate?, fatGoal? }   (the last four: left out keeps what is stored)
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

export const TEST_LIMITS = { note: 300, postureNote: 500, rows: 10, name: 60, unit: 12, exId: 64, exName: 120 };
export const TEST_RANGES = { wells: [0, 100], situps: [0, 200], pushups: [0, 300], hjump: [0, 400], vjump: [0, 150],
  kg: [0.5, 1000], reps: [1, 30], est: [0.5, 3000], custom: [-100000, 100000], fatGoal: [2, 60] };
export const FORMULA_IDS = ['epley', 'brzycki', 'lombardi', 'oconner', 'mayhew', 'wathan', 'lander', 'weighted'];
// Region, then deviation: true asks for a side ('l', 'r' or 'b' for both). The order here is the order they are kept in.
export const POSTURE = {
  head: { forward: false, tilted: true, rotated: true },
  shoulders: { protracted: false, elevated: true, winged: true },
  spine: { lordosisCervical: false, straightCervical: false, kyphosisThoracic: false, straightThoracic: false, lordosisLumbar: false, straightLumbar: false, lateral: true },
  hip: { anteversion: false, retroversion: false, lateralTilt: true, rotation: true },
  knees: { valgus: true, varus: true, hyperextended: true, flexed: true },
  feet: { flat: true, cavus: true, pronated: true, supinated: true, abducted: true, adducted: true },
};
export const POSTURE_CONFLICTS = [['lordosisCervical', 'straightCervical'], ['kyphosisThoracic', 'straightThoracic'],
  ['lordosisLumbar', 'straightLumbar'], ['anteversion', 'retroversion'], ['valgus', 'varus'], ['hyperextended', 'flexed'],
  ['flat', 'cavus'], ['pronated', 'supinated'], ['abducted', 'adducted']];

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const fail = c => Object.assign(new Error(c), { code: c });
const isDate = s => { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };   // as in rx.js
const isPast = (s, last) => isDate(s) && s >= '1900-01-01' && s <= last;
const isBlank = v => v === undefined || v === null || v === '';
// The number as it is kept (three decimals), or undefined when it is not a number inside the range.
const numberIn = (v, [min, max]) => { if (!Number.isFinite(v)) return undefined; const n = Math.round(v * 1000) / 1000; return n >= min && n <= max ? n : undefined; };

// How each field of a result is kept; undefined refuses it.
const num = range => v => numberIn(v, range);
const whole = range => v => (Number.isInteger(v) ? numberIn(v, range) : undefined);
const oneOf = list => v => (list.includes(v) ? v : undefined);
const trimmed = (min, max) => v => { const s = typeof v === 'string' ? v.trim() : null; return s !== null && s.length >= min && s.length <= max ? s : undefined; };
const noteOf = (v, max) => (v === undefined ? '' : typeof v === 'string' && v.length <= max ? v : undefined);
// The order of the tests and of their fields is the order they are kept in.
const TEST_FIELDS = {
  wells: { cm: num(TEST_RANGES.wells), zero: oneOf([23, 26]) },
  situps: { reps: whole(TEST_RANGES.situps) },
  pushups: { reps: whole(TEST_RANGES.pushups), knees: oneOf([true, false]) },
  hjump: { cm: num(TEST_RANGES.hjump) },
  vjump: { cm: num(TEST_RANGES.vjump) },
  oneRm: {
    exId: v => (typeof v === 'string' && v !== '' && v.length <= TEST_LIMITS.exId ? v : undefined),
    name: trimmed(1, TEST_LIMITS.exName),
    kg: num(TEST_RANGES.kg), reps: whole(TEST_RANGES.reps), bell: oneOf([true]), formula: oneOf(FORMULA_IDS), est: num(TEST_RANGES.est),
  },
  custom: { name: trimmed(1, TEST_LIMITS.name), unit: trimmed(0, TEST_LIMITS.unit), value: num(TEST_RANGES.custom) },
};
// The tests that are lists: the field named when a row repeats, and what makes it the same row.
const LISTS = { oneRm: ['exId', r => r.exId], custom: ['name', r => JSON.stringify([r.name, r.unit])] };

// One result, or `bad`: the first field that is wrong ('' for the row itself).
function rowOf(sent, fields) {
  if (!isObj(sent)) return { bad: '' };
  const unknown = Object.keys(sent).find(k => k !== 'note' && !Object.hasOwn(fields, k));
  if (unknown !== undefined) return { bad: unknown };
  const row = {};
  for (const [key, keep] of Object.entries(fields)) {
    // Said only of a weight that is one of a pair, which the reader may not be able to tell from the exercise.
    if (key === 'bell' && sent.bell === undefined) continue;
    // The estimate is optional, but it and the formula that made it come together.
    if ((key === 'formula' || key === 'est') && sent.formula === undefined && sent.est === undefined) continue;
    const kept = keep(sent[key]);
    if (kept === undefined) return { bad: key };
    row[key] = kept;
  }
  const note = noteOf(sent.note, TEST_LIMITS.note);
  if (note === undefined) return { bad: 'note' };
  return { row: note ? { ...row, note } : row };
}

function testsOf(sent) {
  if (!isObj(sent)) return { code: 'bad-test' };
  const bad = field => ({ code: 'bad-test', field });
  const unknown = Object.keys(sent).find(k => !Object.hasOwn(TEST_FIELDS, k));
  if (unknown !== undefined) return bad(unknown);
  const tests = {};
  for (const [test, fields] of Object.entries(TEST_FIELDS)) {
    const given = sent[test];
    if (given === undefined) continue;
    const list = LISTS[test];
    if (list && (!Array.isArray(given) || given.length > TEST_LIMITS.rows)) return bad(test);
    const rows = [], seen = new Set();
    for (const [i, one] of (list ? given : [given]).entries()) {
      const at = list ? `${test}.${i}` : test;
      const { row, bad: key } = rowOf(one, fields);
      if (!row) return bad(key ? `${at}.${key}` : at);
      if (list) {
        const [field, idOf] = list;
        if (seen.has(idOf(row))) return bad(`${at}.${field}`);
        seen.add(idOf(row));
      }
      rows.push(row);
    }
    if (rows.length) tests[test] = list ? rows : rows[0];
  }
  return { tests };
}

// A region left out was not looked at; one with no deviations was, and had none.
function postureOf(sent) {
  if (!isObj(sent)) return { code: 'bad-posture' };
  const bad = field => ({ code: 'bad-posture', field });
  const unknown = Object.keys(sent).find(k => !Object.hasOwn(POSTURE, k));
  if (unknown !== undefined) return bad(unknown);
  const posture = {};
  for (const [region, known] of Object.entries(POSTURE)) {
    const given = sent[region];
    if (given === undefined) continue;
    if (!isObj(given) || !isObj(given.devs) || Object.keys(given).some(k => k !== 'devs' && k !== 'note')
      || Object.keys(given.devs).some(k => !Object.hasOwn(known, k))) return bad(region);
    const devs = {};
    for (const [dev, sided] of Object.entries(known)) {
      const side = given.devs[dev];
      if (side === undefined) continue;
      if (sided ? !['l', 'r', 'b'].includes(side) : side !== true) return bad(region);
      devs[dev] = side;
    }
    const clash = POSTURE_CONFLICTS.some(([x, y]) => devs[x] && devs[y] && (devs[x] === devs[y] || devs[x] === 'b' || devs[y] === 'b'));
    const note = noteOf(given.note, TEST_LIMITS.postureNote);
    if (clash || note === undefined) return bad(region);
    posture[region] = note ? { devs, note } : { devs };
  }
  return { posture };
}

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

  const note = noteOf(body.note, ASSESSMENT_LIMITS.note);
  if (note === undefined) return { code: 'bad-note' };
  const content = { date, profile, values, note };

  // Only what was sent: a key left out keeps what the record has.
  for (const [key, read] of [['tests', testsOf], ['posture', postureOf]]) {
    if (body[key] === undefined) continue;
    const out = read(body[key]);
    if (out.code) return out;
    content[key] = out[key];
  }
  if (body.nextDate !== undefined) {
    const next = isBlank(body.nextDate) ? null : body.nextDate;
    if (next !== null && !(isDate(next) && next >= date)) return { code: 'bad-next-date' };
    content.nextDate = next;
  }
  if (body.fatGoal !== undefined) {
    const goal = isBlank(body.fatGoal) ? null : numberIn(body.fatGoal, TEST_RANGES.fatGoal);
    if (goal === undefined) return { code: 'bad-fat-goal' };
    content.fatGoal = goal;
  }
  return content;
}

export const hasContent = rec => [rec.values, rec.tests, rec.posture].some(part => Object.keys(part ?? {}).length > 0);
export const statusOf = rec => (rec.concludedAt != null ? 'done' : 'draft');

export const newAssessment = ({ id, trainerId }, content, now) =>
  ({ id, trainerId, ...content, createdAt: now, updatedAt: now, concludedAt: null, _rev: 1 });

// What is kept: the parts the content does not have stay as they are.
function merged(rec, content, now) {
  const next = { ...rec, ...content, updatedAt: now, _rev: rec._rev + 1 };
  // The date can move past a next assessment kept from before.
  if (next.nextDate && next.nextDate < next.date) next.nextDate = null;
  return next;
}

// A draft may be empty; a concluded one is what the student reads, so it keeps at least one result.
export function saveAssessment(rec, content, now) {
  const next = merged(rec, content, now);
  if (statusOf(rec) === 'done' && !hasContent(next)) throw fail('no-values');
  return next;
}

export function concludeAssessment(rec, content, now) {
  if (statusOf(rec) === 'done') throw fail('already-concluded');
  const next = merged(rec, content, now);
  if (!hasContent(next)) throw fail('no-values');
  return { ...next, concludedAt: now };
}

// `physical`: the student has agreed to tests and posture. Strictly true, so that map's index is not a yes.
export const forTrainer = ({ trainerId, tests, posture, nextDate = null, fatGoal = null, ...rest }, physical) =>
  ({ ...rest, ...(physical === true ? { tests: tests ?? {}, posture: posture ?? {} } : {}), nextDate, fatGoal });
export const forStudent = ({ id, date, profile, values, note, concludedAt, updatedAt, tests = {}, posture = {}, nextDate = null, fatGoal = null }) =>
  ({ id, date, profile, values, note, concludedAt, updatedAt, tests, posture, nextDate, fatGoal });
