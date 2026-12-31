/* The agenda's file (agenda.js has the shape), one per trainer: `<dir>/trainers/<trainerId>/agenda.json`.
 * Strict: only a missing file reads as empty, so a damaged one is never written over. A bad id never
 * touches the disk. */
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './durable.js';
import { validId, readStrict } from './trainer-store.js';
import { dropStudent, emptyAgenda } from './agenda.js';

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const shaped = a => isObj(a) && Array.isArray(a.entries) && a.entries.every(isObj) && isObj(a.pauses) && isObj(a.reminded);
const fileOf = (dir, trainerId) => path.join(dir, 'trainers', trainerId, 'agenda.json');
const read = (dir, trainerId, empty) => (validId(trainerId) ? readStrict(fileOf(dir, trainerId), empty, shaped) : empty());
const trainersIn = dir => {
  try { return fs.readdirSync(path.join(dir, 'trainers')).filter(validId); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
};

export const readAgenda = (dir, trainerId) => read(dir, trainerId, emptyAgenda);

export function writeAgenda(dir, trainerId, agenda) {
  if (!validId(trainerId)) throw new Error('bad-id');
  fs.mkdirSync(path.join(dir, 'trainers', trainerId), { recursive: true });
  atomicWrite(fileOf(dir, trainerId), JSON.stringify(agenda), 0o600);
  return agenda;
}

export const agendaTrainers = dir => trainersIn(dir).filter(id => fs.existsSync(fileOf(dir, id)));

// For what follows an account or a link: `fn` answers the same object to leave the file as it is.
export function changeAgenda(dir, trainerId, fn) {
  const agenda = read(dir, trainerId, () => null);
  if (!agenda) return;
  const next = fn(agenda);
  if (next !== agenda) writeAgenda(dir, trainerId, next);
}

// A deleted account. A file that fails does not stop the others; the first error is thrown after them.
export function removeAgendaEverywhere(dir, studentId) {
  if (!validId(studentId)) return;
  let failed;
  for (const trainerId of trainersIn(dir)) {
    try { changeAgenda(dir, trainerId, agenda => dropStudent(agenda, studentId)); }
    catch (e) { failed ||= e; }
  }
  if (failed) throw failed;
}
