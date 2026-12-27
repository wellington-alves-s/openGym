/* The rules of billing a trainer's students. The shapes:
 *
 *   settings  { pix: { keyType, key, name, city } | null, tz, advanceDays, blockDays, plans: [ { id, name, amount, cycle } ] }
 *   file      { subscription: { planId, day, next } | null, block: { on, frozen?, frozenDiet? }, invoices: [ invoice ] }
 *   invoice   { id, code, amount, due, description, planId, cycle?, status: 'open' | 'review' | 'paid' | 'cancelled',
 *               created, reported?, paid?, method?, cancelled?, notified: { new?, due? } }
 *
 * Money is integer centavos and dates are 'YYYY-MM-DD' in the trainer's zone (`settings.tz`). "Overdue" is never
 * stored. `block.frozen` present means the block is in force; its value is the plan version served (null: none).
 * `block.frozenDiet` is the same for the diet plan, absent when there was none.
 * `cycle` (only with a planId; missing in older files) is the due date the invoice was made with: the cycle of the
 * plan it stands for, however often `due` is moved.
 * Pure: no I/O, and no function changes its argument. */
import crypto from 'node:crypto';
import { isDate } from './rx.js';

export const DEFAULT_SETTINGS = () => ({ pix: null, tz: null, advanceDays: 5, blockDays: 7, plans: [] });
export const EMPTY_FILE = () => ({ subscription: null, block: { on: false }, invoices: [] });

const CYCLES = ['monthly', 'quarterly', 'once'];
const MONTHS = { monthly: 1, quarterly: 3 };   // the cycles that recur
export const METHODS = ['pix', 'cash', 'other'];

export function clockIn(tz, now = Date.now()) {
  try {
    // h23, not hour12: false, which can report midnight as 24
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(now);
    const g = t => parts.find(p => p.type === t).value;
    return { date: `${g('year')}-${g('month')}-${g('day')}`, hour: Number(g('hour')) };
  } catch (e) {
    if (!tz || tz === 'UTC') throw e;
    return clockIn('UTC', now);
  }
}

const isoOf = ms => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => isoOf(Date.parse(iso + 'T00:00:00Z') + n * 86400000);

// `months` after `iso`, on `day` or on the last day of a shorter month.
export function nextDue(iso, months, day) {
  const [y, m] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return isoOf(Date.UTC(y, m - 1 + months, Math.min(day, last)));
}

const intIn = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const isAmount = n => intIn(n, 1, 99999999);
// The trimmed string, or null when it is not one or is too long.
const text = (v, max) => (typeof v === 'string' && v.trim().length <= max ? v.trim() : null);

export function checkPlan(body) {
  const { name, amount, cycle } = body || {};
  if (!text(name, 40)) return { code: 'bad-name' };
  if (!isAmount(amount)) return { code: 'bad-amount' };
  if (!CYCLES.includes(cycle)) return { code: 'bad-cycle' };
  return { value: { name: name.trim(), amount, cycle } };
}

export function checkInvoice(body) {
  const { amount, due, description = '' } = body || {};
  if (!isAmount(amount)) return { code: 'bad-amount' };
  if (!isDate(due)) return { code: 'bad-date' };
  if (text(description, 100) === null) return { code: 'bad-description' };
  return { value: { amount, due, description: description.trim() } };
}

// The Pix code keeps only the visible ASCII of a name or city, so some must be left of it.
const pixText = (v, max) => {
  const s = text(v, max);
  return s && /[!-~]/.test(s.normalize('NFD')) ? s : null;
};

export function checkSettings(body) {
  const { pix, advanceDays, blockDays } = body || {};
  let value = null;
  if (pix !== null) {   // only an explicit null removes the key
    const key = pixKey(pix?.keyType, pix?.key);
    if (!key) return { code: 'bad-key' };
    const name = pixText(pix.name, 25);
    if (!name) return { code: 'bad-name' };
    const city = pixText(pix.city, 15);
    if (!city) return { code: 'bad-city' };
    value = { keyType: pix.keyType, key, name, city };
  }
  if (!intIn(advanceDays, 0, 30) || !intIn(blockDays, 1, 90)) return { code: 'bad-days' };
  return { value: { pix: value, advanceDays, blockDays } };
}

// The key as Pix stores it, or null. Check digits are not verified.
export function pixKey(keyType, raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  const match = (v, re) => (re.test(v) ? v : null);
  switch (keyType) {
    case 'cpf': return match(s.replace(/[.\-\s]/g, ''), /^\d{11}$/);
    case 'cnpj': return match(s.replace(/[.\-/\s]/g, '').toUpperCase(), /^[\dA-Z]{12}\d{2}$/);
    case 'email': return s.length <= 77 ? match(s.toLowerCase(), /^[!-?A-~]+@[!-?A-~]+\.[!-?A-~]+$/) : null;   // visible ASCII, one @
    case 'phone': {
      const d = s.replace(/[()\-.\s]/g, '');
      // 55 is also an area code, so without a + it is the country only when the length says so
      const local = d.startsWith('+') ? (d.startsWith('+55') ? d.slice(3) : '') : /^55\d{10,11}$/.test(d) ? d.slice(2) : d;
      return /^[1-9]{2}\d{8,9}$/.test(local) ? '+55' + local : null;
    }
    case 'random': return match(s.toLowerCase(), /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/);
    default: return null;
  }
}

export function newInvoice({ amount, due, description, planId }, today) {
  return {
    id: crypto.randomBytes(10).toString('hex'), code: crypto.randomBytes(16).toString('base64url'),
    amount, due, description, planId: planId ?? null, ...(planId && { cycle: due }), status: 'open', created: today, notified: {}
  };
}

const MOVES = {
  report: { from: ['open'], to: 'review' },
  confirm: { from: ['review'], to: 'paid' },
  deny: { from: ['review'], to: 'open' },
  pay: { from: ['open'], to: 'paid' },
  undo: { from: ['paid'], to: 'open' },
  cancel: { from: ['open', 'review'], to: 'cancelled' }
};

// → { invoice, changed }, or null when the action does not apply. Repeating one is changed: false.
export function transition(invoice, action, today, method) {
  if (!Object.hasOwn(MOVES, action)) return null;
  const { from, to } = MOVES[action];
  if (invoice.status === to) return { invoice, changed: false };
  if (!from.includes(invoice.status)) return null;
  const next = { ...invoice, status: to };
  if (to === 'review') next.reported = today;
  if (to === 'cancelled') next.cancelled = today;
  if (to === 'paid') {
    next.method = method ?? (action === 'confirm' ? 'pix' : null);   // a reported payment was a Pix one
    if (!METHODS.includes(next.method)) return null;
    next.paid = today;
  }
  if (action === 'undo') { delete next.paid; delete next.method; }
  return { invoice: next, changed: true };
}

export const isOverdue = (invoice, today) => invoice.status === 'open' && invoice.due < today;

/* Brings one student's file up to date: invoices whose day has come, the plan freeze and the notices to send
 * (each marked on its invoice, so it is sent once). `status` is the student record's. `currentDiet` is asked only
 * as a block begins: its version goes in `block.frozenDiet`, the diet plan being numbered apart. */
export function settleFile(file, { settings, status, inactive, currentVersion, currentDiet, today, hour }) {
  const next = structuredClone(file);

  const sub = next.subscription;
  if (sub) {
    const plan = settings.plans.find(p => p.id === sub.planId);
    if (status === 'unlinked' || !MONTHS[plan?.cycle]) next.subscription = null;
    // Inactive: only dates already past go by, unbilled. 120 steps at most, a later call goes on.
    else for (let i = 0; i < 120 && (inactive ? sub.next < today : addDays(sub.next, -settings.advanceDays) <= today); i++) {
      if (!inactive && !next.invoices.some(x => x.planId === sub.planId && (x.cycle ?? x.due) === sub.next && x.status !== 'cancelled')) {
        next.invoices.push(newInvoice({ amount: plan.amount, due: sub.next, description: plan.name, planId: plan.id }, today));
      }
      sub.next = nextDue(sub.next, MONTHS[plan.cycle], sub.day);
    }
  }

  const late = addDays(today, -settings.blockDays);
  if (next.block.on && status === 'active' && next.invoices.some(x => isOverdue(x, late))) {
    if (!('frozen' in next.block)) {
      next.block.frozen = currentVersion ?? null;
      const diet = currentDiet?.();
      if (diet != null) next.block.frozenDiet = diet;
    }
  } else { delete next.block.frozen; delete next.block.frozenDiet; }

  const notices = [];
  if (status === 'active') for (const invoice of next.invoices) {
    if (invoice.status !== 'open') continue;
    const kind = invoice.due === today && hour >= 9 && !invoice.notified.due ? 'due' : invoice.notified.new ? null : 'new';
    if (!kind) continue;
    invoice.notified.new = true;   // the due notice stands for the new one too
    if (kind === 'due') invoice.notified.due = true;
    notices.push({ kind, invoice });
  }
  return { file: next, notices };
}
