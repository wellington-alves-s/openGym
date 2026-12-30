/* The physical assessments' files, one each in the student's folder, `DATA_DIR/assessments/<studentId>/<id>.json`,
 * stamped with the trainerId. Health data. Strict: only a missing file reads as empty, so a damaged one is never
 * written over. A bad id never touches the disk. */
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './durable.js';
import { validId, readStrict } from './trainer-store.js';
import { statusOf } from './assessments.js';

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const folderOf = (dir, studentId) => path.join(dir, 'assessments', studentId);
const fileOf = (dir, studentId, id) => path.join(folderOf(dir, studentId), id + '.json');
// concludedAt too: a record without it would pass for a draft, which is thrown away when the link ends.
const shaped = r => isObj(r) && typeof r.trainerId === 'string' && typeof r.date === 'string' && isObj(r.profile) && isObj(r.values)
  && (r.concludedAt === null || Number.isFinite(r.concludedAt)) && Number.isInteger(r._rev);

export const readAssessment = (dir, studentId, id) => (validId(studentId) && validId(id)
  ? readStrict(fileOf(dir, studentId, id), () => null, r => shaped(r) && r.id === id)
  : null);

export function writeAssessment(dir, studentId, record) {
  if (!validId(studentId) || !validId(record?.id)) throw new Error('bad-id');
  fs.mkdirSync(folderOf(dir, studentId), { recursive: true });
  atomicWrite(fileOf(dir, studentId, record.id), JSON.stringify(record), 0o600);
  return record;
}

const unlinked = file => {
  try { fs.unlinkSync(file); return true; }
  catch (e) { if (e.code === 'ENOENT') return false; throw e; }
};

// The file and the `.tmp` an interrupted atomicWrite leaves beside it: the same health data. True if either went.
export function removeAssessment(dir, studentId, id) {
  if (!validId(studentId) || !validId(id)) return false;
  const file = fileOf(dir, studentId, id);
  let main = false, tmp = false;
  try { main = unlinked(file); }
  finally { tmp = unlinked(file + '.tmp'); }
  return main || tmp;
}

// The ids with a file ending in `ext`.
const idsIn = (dir, studentId, ext = '.json') => {
  if (!validId(studentId)) return [];
  let names;
  try { names = fs.readdirSync(folderOf(dir, studentId)); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  return names.filter(n => n.endsWith(ext)).map(n => n.slice(0, -ext.length)).filter(validId);
};

// Newest date first, then the last concluded. A damaged file throws.
export const listAssessments = (dir, studentId) => idsIn(dir, studentId)
  .map(id => readAssessment(dir, studentId, id))
  .sort((a, b) => b.date.localeCompare(a.date) || (b.concludedAt || 0) - (a.concludedAt || 0));

// The whole folder, `.tmp` files included; only when the account goes.
export function removeAssessments(dir, studentId) {
  if (validId(studentId)) fs.rmSync(folderOf(dir, studentId), { recursive: true, force: true });
}

// The drafts of one trainer, when their link ends. Never throws: ending the link must not fail on a file. A damaged
// one stays, for the student to delete. The id only in the log: an error quotes the path. A `.tmp` with no record
// beside it goes too: writes are synchronous, so it is what a crash left of a first one, and nobody can read it.
export function removeDrafts(dir, studentId, trainerId) {
  const failed = () => console.error('assessments: could not remove a draft of', studentId);
  let ids = [], leftover = [];
  try {
    ids = idsIn(dir, studentId);
    leftover = idsIn(dir, studentId, '.json.tmp').filter(id => !ids.includes(id));
  } catch { failed(); }
  for (const id of ids) {
    try {
      const rec = readAssessment(dir, studentId, id);
      if (rec && rec.trainerId === trainerId && statusOf(rec) === 'draft') removeAssessment(dir, studentId, id);
    } catch { failed(); }
  }
  for (const id of leftover) {
    try { unlinked(fileOf(dir, studentId, id) + '.tmp'); } catch { failed(); }
  }
}
