/* The billing files of a trainer: `<dir>/trainers/<trainerId>/billing-settings.json` and one
 * `billing/<studentId>.json` per student (shapes in billing.js).
 *
 * They hold money, so only a missing file reads as the default. Any other read error and a wrong shape
 * throw: read as empty, the next write would wipe the invoices. No routes here. */
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './durable.js';
import { validId } from './trainer-store.js';
import { DEFAULT_SETTINGS, EMPTY_FILE } from './billing.js';

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isSettings = s => isObj(s) && Array.isArray(s.plans) && Number.isInteger(s.advanceDays) && Number.isInteger(s.blockDays);
const isFile = f => isObj(f) && isObj(f.block) && (f.subscription === null || isObj(f.subscription)) && Array.isArray(f.invoices) && f.invoices.every(isObj);

const settingsFile = (dir, trainerId) => path.join(dir, 'trainers', trainerId, 'billing-settings.json');
const billingDir = (dir, trainerId) => path.join(dir, 'trainers', trainerId, 'billing');
const billingFile = (dir, trainerId, studentId) => path.join(billingDir(dir, trainerId), studentId + '.json');

function read(file, empty, shaped) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (e) { if (e.code === 'ENOENT') return empty(); throw e; }
  let value;
  // The parser's own message quotes the file, payment codes included, and errors reach the log.
  try { value = JSON.parse(raw); } catch { value = undefined; }
  if (!shaped(value)) throw new Error('malformed ' + file);
  return value;
}

function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  atomicWrite(file, JSON.stringify(value), 0o600);
  return value;
}

export const readSettings = (dir, trainerId) => (validId(trainerId) ? read(settingsFile(dir, trainerId), DEFAULT_SETTINGS, isSettings) : DEFAULT_SETTINGS());

export function writeSettings(dir, trainerId, settings) {
  if (!validId(trainerId)) throw new Error('bad-id');
  return write(settingsFile(dir, trainerId), settings);
}

export const readBillingFile = (dir, trainerId, studentId) => (validId(trainerId) && validId(studentId) ? read(billingFile(dir, trainerId, studentId), EMPTY_FILE, isFile) : EMPTY_FILE());

export function writeBillingFile(dir, trainerId, studentId, file) {
  if (!validId(trainerId) || !validId(studentId)) throw new Error('bad-id');
  return write(billingFile(dir, trainerId, studentId), file);
}

export function removeBillingFile(dir, trainerId, studentId) {
  if (validId(trainerId) && validId(studentId)) fs.rmSync(billingFile(dir, trainerId, studentId), { force: true });
}

// The folder's entries, none when there is no folder.
function entries(folder) {
  try { return fs.readdirSync(folder); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}

export const billedStudents = (dir, trainerId) => (validId(trainerId)
  ? entries(billingDir(dir, trainerId)).filter(n => n.endsWith('.json')).map(n => n.slice(0, -5)).filter(validId)
  : []);

export const billingTrainers = dir => entries(path.join(dir, 'trainers')).filter(t => validId(t) && fs.existsSync(billingDir(dir, t)));
