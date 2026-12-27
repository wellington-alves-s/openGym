/* The trainer's own income and expenses: `<dir>/trainers/<trainerId>/cashbook.json`, as
 * `{ categories, entries }` (own categories only). Money is whole centavos, the sign comes from `type`.
 *
 * As with billing, only a missing file reads as empty: any other read error and a wrong shape throw,
 * or the next write would wipe the book. No routes here. */
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './durable.js';
import { isDate } from './rx.js';
import { validId, readStrict } from './trainer-store.js';

export const BUILTIN = {
  in: ['classes', 'other-in'],
  out: ['rent', 'transport', 'equipment', 'taxes', 'marketing', 'courses', 'other-out']
};

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isType = t => t === 'in' || t === 'out';
// The trimmed string, or null when it is not one or is too long.
const text = (v, max) => (typeof v === 'string' && v.trim().length <= max ? v.trim() : null);

export function checkEntry(body, book) {
  const { type, amount, date, category, description = '' } = body || {};
  if (!isType(type)) return { code: 'bad-type' };
  if (!Number.isInteger(amount) || amount < 1 || amount > 99999999) return { code: 'bad-amount' };
  // A year like 0026 is a typo, and the entry could not be found again.
  if (!isDate(date) || date < '2000-01-01') return { code: 'bad-date' };
  if (!BUILTIN[type].includes(category) && !book.categories.some(c => c.id === category && c.type === type)) return { code: 'bad-category' };
  if (text(description, 100) === null) return { code: 'bad-description' };
  return { value: { type, amount, date, category, description: description.trim() } };
}

export function checkCategory(body) {
  const { type, name } = body || {};
  if (!isType(type)) return { code: 'bad-type' };
  if (!text(name, 40)) return { code: 'bad-name' };
  return { value: { type, name: name.trim() } };
}

const bookFile = (dir, trainerId) => path.join(dir, 'trainers', trainerId, 'cashbook.json');
const isBook = b => isObj(b) && [b.categories, b.entries].every(list => Array.isArray(list) && list.every(isObj));
const emptyBook = () => ({ categories: [], entries: [] });

export const readCashbook = (dir, trainerId) => (validId(trainerId) ? readStrict(bookFile(dir, trainerId), emptyBook, isBook) : emptyBook());

export function writeCashbook(dir, trainerId, book) {
  if (!validId(trainerId)) throw new Error('bad-id');
  const file = bookFile(dir, trainerId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  atomicWrite(file, JSON.stringify(book), 0o600);
  return book;
}
