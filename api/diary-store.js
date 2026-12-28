/* The food diary's files, in the student's own folder, never under a trainer: `DATA_DIR/diary/<studentId>/`
 * with one `<YYYY-MM>.json` per month and `foods.json`. Health data. Strict: only a missing file reads as
 * empty, so a damaged one is never written over. An id or month that is not one never touches the disk. */
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './durable.js';
import { emptyMonth, emptyDiaryFoods } from './diary.js';
import { validId, readStrict } from './trainer-store.js';

const MONTH = /^\d{4}-\d{2}$/;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const folderOf = (dir, studentId) => path.join(dir, 'diary', studentId);

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  atomicWrite(file, JSON.stringify(value), 0o600);
  return value;
}

export const readDiaryMonth = (dir, studentId, month) => (validId(studentId) && MONTH.test(month)
  ? readStrict(path.join(folderOf(dir, studentId), month + '.json'), emptyMonth, d => isObj(d) && isObj(d.days) && isObj(d.plans))
  : emptyMonth());

export function writeDiaryMonth(dir, studentId, month, doc) {
  if (!validId(studentId) || !MONTH.test(month)) throw new Error('bad-id');
  return writeJson(path.join(folderOf(dir, studentId), month + '.json'), doc);
}

export const readDiaryFoods = (dir, studentId) => (validId(studentId)
  ? readStrict(path.join(folderOf(dir, studentId), 'foods.json'), emptyDiaryFoods, d => isObj(d) && isObj(d.foods) && isObj(d.measures) && (d.goals === undefined || isObj(d.goals)))
  : emptyDiaryFoods());

export function writeDiaryFoods(dir, studentId, doc) {
  if (!validId(studentId)) throw new Error('bad-id');
  return writeJson(path.join(folderOf(dir, studentId), 'foods.json'), doc);
}

// The months that have a file, oldest first.
export function listDiaryMonths(dir, studentId) {
  if (!validId(studentId)) return [];
  let names;
  try { names = fs.readdirSync(folderOf(dir, studentId)); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  return names.filter(n => /^\d{4}-\d{2}\.json$/.test(n)).map(n => n.slice(0, -5)).sort();
}

// The whole folder, `.tmp` files included; only when the account goes.
export function removeDiary(dir, studentId) {
  if (validId(studentId)) fs.rmSync(folderOf(dir, studentId), { recursive: true, force: true });
}
