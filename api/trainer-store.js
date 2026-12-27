/* A trainer's student records: one JSON file per student under
 * `<dir>/trainers/<trainerId>/students/<studentId>.json`.
 *
 * Both ids come from URLs, so every path is built only after validId passes: a hostile id reads as
 * "not there" (null, [], false) or throws on write, and never touches the disk. No routes here. */
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './durable.js';

export const ID_RE = /^[A-Za-z0-9_-]{8,40}$/;
export const validId = id => typeof id === 'string' && ID_RE.test(id);

const studentsDir = (dir, trainerId) => path.join(dir, 'trainers', trainerId, 'students');
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

// Only a missing file is `empty`; any other read error and a wrong shape throw. For what reading as absent
// would damage: billing, which would write over its own files or lift a plan freeze.
export function readStrict(file, empty, shaped) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (e) { if (e.code === 'ENOENT') return empty(); throw e; }
  let value;
  // The parser's own message quotes the file, payment codes included, and errors reach the log.
  try { value = JSON.parse(raw); } catch { value = undefined; }
  if (!shaped(value)) throw new Error('malformed ' + file);
  return value;
}

export function readStudent(dir, trainerId, studentId) {
  if (!validId(trainerId) || !validId(studentId)) return null;
  try { return JSON.parse(fs.readFileSync(path.join(studentsDir(dir, trainerId), studentId + '.json'), 'utf8')); }
  catch { return null; }   // missing or unreadable
}

// null only when there is no record; a damaged one throws.
export const readStudentStrict = (dir, trainerId, studentId) => (validId(trainerId) && validId(studentId)
  ? readStrict(path.join(studentsDir(dir, trainerId), studentId + '.json'), () => null, r => isObj(r) && typeof r.status === 'string')
  : null);

export function listStudents(dir, trainerId) {
  if (!validId(trainerId)) return [];
  let names;
  try { names = fs.readdirSync(studentsDir(dir, trainerId)); } catch { return []; }
  return names
    .filter(n => n.endsWith('.json'))
    .map(n => readStudent(dir, trainerId, n.slice(0, -5)))
    .filter(r => r && typeof r === 'object')
    .sort((a, b) => (b.created || 0) - (a.created || 0));
}

export function writeStudent(dir, trainerId, record) {
  if (!validId(trainerId) || !validId(record?.id)) throw new Error('bad-id');
  const folder = studentsDir(dir, trainerId);
  fs.mkdirSync(folder, { recursive: true });
  const next = { ...record, _rev: (readStudent(dir, trainerId, record.id)?._rev || 0) + 1 };
  atomicWrite(path.join(folder, record.id + '.json'), JSON.stringify(next), 0o600);
  return next;
}

// The trainer's whole folder, every record in it; only when the trainer account itself goes.
// → true when there was one to remove.
export function removeTrainerDir(dir, trainerId) {
  if (!validId(trainerId)) return false;
  const folder = path.join(dir, 'trainers', trainerId);
  if (!fs.existsSync(folder)) return false;
  fs.rmSync(folder, { recursive: true, force: true });
  return true;
}

// The prescription document, one file per student: `<dir>/trainers/<trainerId>/rx/<studentId>.json`.
const rxDir = (dir, trainerId) => path.join(dir, 'trainers', trainerId, 'rx');

export function readRx(dir, trainerId, studentId) {
  if (!validId(trainerId) || !validId(studentId)) return null;
  try { return JSON.parse(fs.readFileSync(path.join(rxDir(dir, trainerId), studentId + '.json'), 'utf8')); }
  catch { return null; }
}

// null only when there is no document; a damaged one throws.
export const readRxStrict = (dir, trainerId, studentId) => (validId(trainerId) && validId(studentId)
  ? readStrict(path.join(rxDir(dir, trainerId), studentId + '.json'), () => null, rx => isObj(rx) && (rx.current === null || Number.isInteger(rx.current)))
  : null);

export function writeRx(dir, trainerId, studentId, rx) {
  if (!validId(trainerId) || !validId(studentId)) throw new Error('bad-id');
  const folder = rxDir(dir, trainerId);
  fs.mkdirSync(folder, { recursive: true });
  const next = { ...rx, _rev: (readRx(dir, trainerId, studentId)?._rev || 0) + 1 };
  atomicWrite(path.join(folder, studentId + '.json'), JSON.stringify(next), 0o600);
  return next;
}

export function removeRx(dir, trainerId, studentId) {
  if (!validId(trainerId) || !validId(studentId)) return false;
  try { fs.unlinkSync(path.join(rxDir(dir, trainerId), studentId + '.json')); return true; }
  catch { return false; }
}

// The trainer's own profile, `<dir>/trainers/<trainerId>/profile.json`: { models: [{ id, name, updated, _rev, bundle }] }.
// Always the whole file in and out; a missing one is an empty profile. Any other read error or a malformed
// file throws (the route answers 500): reading it as empty would let the next write wipe the real models.
const profileFile = (dir, trainerId) => path.join(dir, 'trainers', trainerId, 'profile.json');

export function readProfile(dir, trainerId) {
  if (!validId(trainerId)) return { models: [] };
  let raw;
  try { raw = fs.readFileSync(profileFile(dir, trainerId), 'utf8'); }
  catch (e) { if (e.code === 'ENOENT') return { models: [] }; throw e; }
  const p = JSON.parse(raw);
  if (!p || typeof p !== 'object' || !Array.isArray(p.models)) throw new Error('malformed profile.json for ' + trainerId);
  return p;
}

export function writeProfile(dir, trainerId, profile) {
  if (!validId(trainerId)) throw new Error('bad-id');
  fs.mkdirSync(path.join(dir, 'trainers', trainerId), { recursive: true });
  atomicWrite(profileFile(dir, trainerId), JSON.stringify(profile), 0o600);
  return profile;
}

// The trainer's private notes on a student, `<dir>/trainers/<trainerId>/notes/<studentId>.json`.
const notesFile = (dir, trainerId, studentId) => path.join(dir, 'trainers', trainerId, 'notes', studentId + '.json');

// Empty when there is none. Any other failure throws, as for the profile: read as empty, the next
// save would write over the notes.
export function readNotes(dir, trainerId, studentId) {
  const none = { text: '', updated: null, _rev: 0 };
  if (!validId(trainerId) || !validId(studentId)) return none;
  try { return JSON.parse(fs.readFileSync(notesFile(dir, trainerId, studentId), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return none; throw e; }
}

export function writeNotes(dir, trainerId, studentId, text) {
  if (!validId(trainerId) || !validId(studentId)) throw new Error('bad-id');
  const next = { text, updated: Date.now(), _rev: readNotes(dir, trainerId, studentId)._rev + 1 };
  const file = notesFile(dir, trainerId, studentId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  atomicWrite(file, JSON.stringify(next), 0o600);
  return next;
}

// The diet plans (diet.js), health data: `diet/<studentId>.json`, `diet-models.json` and `foods.json` in the
// trainer's folder. All strict: only a missing file reads as empty, so a damaged one is never written over.
const dietFile = (dir, trainerId, studentId) => path.join(dir, 'trainers', trainerId, 'diet', studentId + '.json');
const trainerFile = (dir, trainerId, name) => path.join(dir, 'trainers', trainerId, name);

// The file and the `.tmp` an interrupted atomicWrite leaves beside it: the same health data.
function removeWithTmp(file) {
  try { fs.rmSync(file, { force: true }); }
  finally { fs.rmSync(file + '.tmp', { force: true }); }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  atomicWrite(file, JSON.stringify(value), 0o600);
  return value;
}

export const readDiet = (dir, trainerId, studentId) => (validId(trainerId) && validId(studentId)
  ? readStrict(dietFile(dir, trainerId, studentId), () => null, d => isObj(d) && Number.isInteger(d._rev) && isObj(d.draft) && Array.isArray(d.versions) && (d.current === null || Number.isInteger(d.current)))
  : null);

export function writeDiet(dir, trainerId, studentId, doc) {
  if (!validId(trainerId) || !validId(studentId)) throw new Error('bad-id');
  return writeJson(dietFile(dir, trainerId, studentId), { ...doc, _rev: (readDiet(dir, trainerId, studentId)?._rev || 0) + 1 });
}

export function removeDiet(dir, trainerId, studentId) {
  if (!validId(trainerId) || !validId(studentId)) return;
  removeWithTmp(dietFile(dir, trainerId, studentId));
}

export function readDietModels(dir, trainerId) {
  const none = () => ({ models: [] });
  return validId(trainerId) ? readStrict(trainerFile(dir, trainerId, 'diet-models.json'), none, p => isObj(p) && Array.isArray(p.models)) : none();
}

export function writeDietModels(dir, trainerId, doc) {
  if (!validId(trainerId)) throw new Error('bad-id');
  return writeJson(trainerFile(dir, trainerId, 'diet-models.json'), doc);
}

export function readFoods(dir, trainerId) {
  const none = () => ({ _rev: 0, foods: [], measures: {} });
  return validId(trainerId) ? readStrict(trainerFile(dir, trainerId, 'foods.json'), none, d => isObj(d) && Number.isInteger(d._rev) && Array.isArray(d.foods) && isObj(d.measures)) : none();
}

export function writeFoods(dir, trainerId, doc) {
  if (!validId(trainerId)) throw new Error('bad-id');
  return writeJson(trainerFile(dir, trainerId, 'foods.json'), { ...doc, _rev: readFoods(dir, trainerId)._rev + 1 });
}

// One file about a student in every trainer's folder, for when that account is deleted. A folder that
// fails does not stop the others; the first error is thrown after them.
function removeEverywhere(dir, studentId, fileOf) {
  if (!validId(studentId)) return;
  let trainers;
  try { trainers = fs.readdirSync(path.join(dir, 'trainers')); }
  catch (e) { if (e.code === 'ENOENT') return; throw e; }
  let failed;
  for (const t of trainers) {
    if (!validId(t)) continue;
    try { removeWithTmp(fileOf(dir, t, studentId)); }
    catch (e) { failed ||= e; }
  }
  if (failed) throw failed;
}

export const removeNotesEverywhere = (dir, studentId) => removeEverywhere(dir, studentId, notesFile);
export const removeDietEverywhere = (dir, studentId) => removeEverywhere(dir, studentId, dietFile);

export function removeStudent(dir, trainerId, studentId) {
  if (!validId(trainerId) || !validId(studentId)) return false;
  removeRx(dir, trainerId, studentId);
  removeDiet(dir, trainerId, studentId);
  fs.rmSync(notesFile(dir, trainerId, studentId), { force: true });
  try { fs.unlinkSync(path.join(studentsDir(dir, trainerId), studentId + '.json')); return true; }
  catch { return false; }
}
