/* The questionnaires' files. A trainer's templates are one document in their folder; each request is its own file
 * in the student's, `DATA_DIR/forms/<studentId>/<formId>.json`, stamped with the trainerId. Health data. Strict:
 * only a missing file reads as empty, so a damaged one is never written over. A bad id never touches the disk. */
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './durable.js';
import { validId, readStrict } from './trainer-store.js';

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const modelsFile = (dir, trainerId) => path.join(dir, 'trainers', trainerId, 'form-models.json');
const folderOf = (dir, studentId) => path.join(dir, 'forms', studentId);
const fileOf = (dir, studentId, formId) => path.join(folderOf(dir, studentId), formId + '.json');

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  atomicWrite(file, JSON.stringify(value), 0o600);
  return value;
}

export const readFormModels = (dir, trainerId) => (validId(trainerId)
  ? readStrict(modelsFile(dir, trainerId), () => ({ models: [] }), d => isObj(d) && Array.isArray(d.models))
  : { models: [] });

export function writeFormModels(dir, trainerId, doc) {
  if (!validId(trainerId)) throw new Error('bad-id');
  return writeJson(modelsFile(dir, trainerId), doc);
}

export const readForm = (dir, studentId, formId) => (validId(studentId) && validId(formId)
  ? readStrict(fileOf(dir, studentId, formId), () => null, r => isObj(r) && typeof r.trainerId === 'string' && Array.isArray(r.questions) && isObj(r.answers))
  : null);

export function writeForm(dir, studentId, record) {
  if (!validId(studentId) || !validId(record?.id)) throw new Error('bad-id');
  return writeJson(fileOf(dir, studentId, record.id), record);
}

const unlinked = file => {
  try { fs.unlinkSync(file); return true; }
  catch (e) { if (e.code === 'ENOENT') return false; throw e; }
};

// The file and the `.tmp` an interrupted atomicWrite leaves beside it: the same health data. True if either went.
export function removeForm(dir, studentId, formId) {
  if (!validId(studentId) || !validId(formId)) return false;
  const file = fileOf(dir, studentId, formId);
  let main = false, tmp = false;
  try { main = unlinked(file); }
  finally { tmp = unlinked(file + '.tmp'); }
  return main || tmp;
}

// Newest request first. A damaged file throws.
export function listForms(dir, studentId) {
  if (!validId(studentId)) return [];
  let names;
  try { names = fs.readdirSync(folderOf(dir, studentId)); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  return names.filter(n => n.endsWith('.json') && validId(n.slice(0, -5)))
    .map(n => readForm(dir, studentId, n.slice(0, -5)))
    .sort((a, b) => b.askedAt - a.askedAt);
}

// The whole folder, `.tmp` files included; only when the account goes.
export function removeForms(dir, studentId) {
  if (validId(studentId)) fs.rmSync(folderOf(dir, studentId), { recursive: true, force: true });
}
