/* The rules of a trainer's agenda: in-person appointments, one-off or weekly. The shapes:
 *
 *   agenda  { entries: [ entry ], pauses: { [studentId]: [ [from, to | null] ] }, tz, reminded: { [studentId]: date } }
 *   entry   { id, kind: 'session' | 'assessment' | 'personal', studentId?, title?, date, time, minutes,
 *             days?: [0 = Sunday], until?, cut?, ex: { [originalDate]: { st?, date?, time?, minutes?, kept?, gone? } } }
 *
 * With `days` it is a weekly series, and `ex` keeps what differs on single days, by the date the series gives them.
 * After a split or an end, `kept` marks a day that had already been held when its series stopped having
 * it, and `gone` the same day in the series that took over, so that it does not show twice.
 * `cut` hides whatever falls after it. Dates and times are the trainer's wall clock, never an instant.
 * Pure: no I/O, and no function changes its argument. The edits answer `{ agenda, code, notify }`: why it was
 * refused, or null, and the student whose coming appointments changed, or null. The ones that follow a student's link
 * (pause, resume, cut, drop) answer the agenda, the same object when nothing changed. */
import { isDeepStrictEqual } from 'node:util';
import { addDays } from './billing.js';
import { isDate } from './rx.js';
import { validId } from './trainer-store.js';

export { addDays };
export const AGENDA_LIMITS = { entries: 2000, exceptions: 1000, range: 62, title: 80, minMinutes: 15, maxMinutes: 480 };
export const emptyAgenda = () => ({ entries: [], pauses: {}, tz: null, reminded: {} });

const DAY = 86400000;
const msOf = date => Date.parse(date + 'T00:00:00Z');
const weekday = date => new Date(msOf(date)).getUTCDay();
const minutesOf = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const earlier = (a, b) => (a && a < b ? a : b);

function isZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}

export function localNow(tz, at = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: isZone(tz) ? tz : 'UTC', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  }).formatToParts(at);
  const g = t => parts.find(p => p.type === t).value;
  return { date: `${g('year')}-${g('month')}-${g('day')}`, hhmm: `${g('hour')}:${g('minute')}` };
}

// The seconds left of the day on that clock.
export const secondsLeft = (tz, at) => 86400 - minutesOf(localNow(tz, at).hhmm) * 60 - Math.floor(at / 1000) % 60;

// Whether the entry itself, before any change to single days, falls on `on`.
const isOriginal = (entry, on) => (entry.days
  ? isDate(on) && on >= entry.date && !(entry.until && on > entry.until) && entry.days.includes(weekday(on))
  : on === entry.date);
// It may start on a weekday it does not repeat on, but a week has every one of them.
const firstDay = entry => [0, 1, 2, 3, 4, 5, 6].map(n => addDays(entry.date, n)).find(d => isOriginal(entry, d));
const startsBefore = (entry, from) => { const first = firstDay(entry); return !!first && first < from; };
// Whether the entry answers for the day `on`, single days included.
const hasDay = (entry, on) => !entry.ex[on]?.gone && (isOriginal(entry, on) || !!entry.ex[on]?.kept);

export function occurrences(entry, from, to) {
  // Days moved into the range come from outside it, so every exception is a candidate too.
  const candidates = new Set(Object.keys(entry.ex));
  if (entry.days) {
    const last = msOf(earlier(entry.until, to));
    for (let t = msOf(from > entry.date ? from : entry.date); t <= last; t += DAY) {
      const d = new Date(t);
      if (entry.days.includes(d.getUTCDay())) candidates.add(d.toISOString().slice(0, 10));
    }
  } else candidates.add(entry.date);
  const { id, kind, studentId, title, days, until } = entry;
  const out = [];
  for (const on of candidates) {
    if (!hasDay(entry, on)) continue;
    const { st = null, date = on, time = entry.time, minutes = entry.minutes } = entry.ex[on] ?? {};
    if (date < from || date > to || (entry.cut && date > entry.cut)) continue;
    out.push({ id, on, date, time, minutes, kind, ...(studentId && { studentId }), ...(title && { title }), st, repeats: !!days, ...(days && { days }), ...(until && { until }) });
  }
  return out;
}

export const paused = (agenda, studentId, date) =>
  Object.hasOwn(agenda.pauses, studentId) && agenda.pauses[studentId].some(([from, to]) => date >= from && (to === null || date <= to));

const byWhen = (a, b) => {
  const key = ['date', 'time', 'id', 'on'].find(k => a[k] !== b[k]);
  return !key ? 0 : a[key] < b[key] ? -1 : 1;
};

export function listRange(agenda, from, to) {
  const list = agenda.entries.flatMap(e => occurrences(e, from, to))
    .filter(o => !(o.studentId && paused(agenda, o.studentId, o.date)))
    .map(o => ({ ...o, clash: false }))
    .sort(byWhen);
  // In order of start, one overlaps an earlier one when it starts before the latest end so far, and a later
  // one when the very next starts before its own end.
  const live = list.filter(o => o.st !== 'cancelled');
  let date, latest;
  live.forEach((o, i) => {
    if (o.date !== date) { date = o.date; latest = 0; }
    const start = minutesOf(o.time), end = start + o.minutes, next = live[i + 1];
    o.clash = start < latest || (next?.date === date && minutesOf(next.time) < end);
    latest = Math.max(latest, end);
  });
  return list;
}

// → the code of the first thing wrong with a date, a time and a length, or null.
function badSlot({ date, time, minutes }) {
  if (!isDate(date) || date < '2000-01-01') return 'bad-date';
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return 'bad-time';
  if (!Number.isInteger(minutes) || minutes < AGENDA_LIMITS.minMinutes || minutes > AGENDA_LIMITS.maxMinutes || minutesOf(time) + minutes > 1440) return 'bad-minutes';
  return null;
}

// → { value }, an entry without its id, exceptions and cut, or { code }.
function checkEntry(body) {
  const { kind, studentId, title, date, time, minutes, days, until } = body;
  if (!['session', 'assessment', 'personal'].includes(kind)) return { code: 'bad-kind' };
  const personal = kind === 'personal';
  const name = typeof title === 'string' ? title.trim() : '';
  if (personal && (!name || name.length > AGENDA_LIMITS.title)) return { code: 'bad-title' };
  if (!personal && !validId(studentId)) return { code: 'bad-student' };
  const code = badSlot(body);
  if (code) return { code };
  const value = { kind, ...(personal ? { title: name } : { studentId }), date, time, minutes };
  if (days == null) return { value };
  if (!Array.isArray(days) || !days.length || new Set(days).size !== days.length || !days.every(d => Number.isInteger(d) && d >= 0 && d <= 6)) return { code: 'bad-days' };
  value.days = [...days].sort();
  if (until == null) return { value };
  if (!isDate(until) || until < date) return { code: 'bad-until' };
  value.until = until;
  return firstDay(value) ? { value } : { code: 'bad-until' };
}

const refuse = (agenda, code) => ({ agenda, code, notify: null });

// What the student sees of these entries from today on, to compare before and after.
// shortcut: a change more than five years ahead goes untold, raise it if anyone books that far.
const seen = (entries, today) => entries.flatMap(e => occurrences(e, today, addDays(today, 1830)))
  .map(o => `${o.date} ${o.time} ${o.minutes} ${o.st === 'cancelled'}`).sort().join();

// `before` and `after` are the entry, or entries, that the edit takes out and puts in.
function done(agenda, tz, today, before = [], after = []) {
  const same = isDeepStrictEqual(before, after);
  if (same && (tz === undefined || tz === agenda.tz)) return { agenda, code: null, notify: null };
  const at = agenda.entries.indexOf(before[0]);
  const entries = same ? agenda.entries
    : at < 0 ? [...agenda.entries, ...after]
      : [...agenda.entries.slice(0, at), ...after, ...agenda.entries.slice(at + 1)];
  const { studentId = null } = before[0] ?? after[0] ?? {};
  return {
    agenda: { ...agenda, entries, tz: tz ?? agenda.tz }, code: null,
    notify: studentId && !same && seen(before, today) !== seen(after, today) ? studentId : null
  };
}

// The mark as it can stay on `date`: nothing is done or missed before its day.
const markOn = (st, date, today) => (st && (st === 'cancelled' || date <= today) ? { st } : null);
// A day held before today, or today and attended: the past, which no later edit takes away. One not moved that
// the series taking over (`next`) also has goes on there, with its mark.
const isPast = (on, { st, date = on }, today, next) => (date < today || (date === today && (st === 'done' || st === 'missed')))
  && !(date === on && next && isOriginal(next, on));
// What a series that stops at `from` keeps of its single days.
const exUntil = (entry, from, today, next) => Object.fromEntries(Object.entries(entry.ex)
  .filter(([on, x]) => on < from || x.gone || isPast(on, x, today, next))
  .map(([on, x]) => [on, on < from || x.gone ? x : { ...x, kept: true }]));

export function saveEntry(agenda, id, body, today) {
  body = body || {};
  const { from, tz } = body;
  if (!validId(id)) return refuse(agenda, 'bad-id');
  if (tz !== undefined && !isZone(tz)) return refuse(agenda, 'bad-tz');
  const entry = agenda.entries.find(e => e.id === id);
  if (from != null) return saveFrom(agenda, entry, body, today);

  const { value, code } = checkEntry(body);
  if (!entry) {
    if (body.edit) return refuse(agenda, 'not-found');   // deleted elsewhere: an edit does not bring it back
    if (code) return refuse(agenda, code);
    if (agenda.entries.length >= AGENDA_LIMITS.entries) return refuse(agenda, 'too-many');
    return done(agenda, tz, today, [], [{ id, ...value, ex: {} }]);
  }
  const { id: _id, ex, cut, ...stored } = entry;
  if (isDeepStrictEqual(stored, value)) return done(agenda, tz, today);
  if (entry.days) return refuse(agenda, 'series');
  if (code) return refuse(agenda, code);
  if (value.days || value.kind !== entry.kind || value.studentId !== entry.studentId) return refuse(agenda, 'fixed');
  const mark = markOn(ex[entry.date]?.st, value.date, today);
  return done(agenda, tz, today, [entry], [{ id, ...value, ...(cut && { cut }), ex: mark ? { [value.date]: mark } : {} }]);
}

// "This and following": the old series ends the day before `from` and a new one takes over.
function saveFrom(agenda, entry, body, today) {
  const { from, newId, tz } = body;
  if (!entry) return refuse(agenda, 'not-found');
  if (!entry.days || !isDate(from)) return refuse(agenda, 'bad-from');
  // Its own id would read as the retry below, and the edit would be lost.
  if (!validId(newId) || newId === entry.id) return refuse(agenda, 'bad-id');
  const { kind, studentId } = entry;
  // A second save after a lost answer finds the series the first one split off, and rewrites that one: the checks
  // the split has since made fail on `entry` are not asked again.
  const made = agenda.entries.find(e => e.id === newId);
  if (made && !(made.days && made.kind === kind && made.studentId === studentId && made.date === from)) return refuse(agenda, 'bad-id');
  if (!made && from < today) return refuse(agenda, 'past');
  if (!made && entry.until && from > entry.until) return refuse(agenda, 'bad-from');
  if ((body.kind ?? kind) !== kind || (studentId && (body.studentId ?? studentId) !== studentId)) return refuse(agenda, 'fixed');
  const { value, code } = checkEntry({ ...body, kind, studentId, date: from });
  if (code) return refuse(agenda, code);
  if (!value.days) return refuse(agenda, 'bad-days');
  if (made) {
    const { id: _id, ex: _ex, cut: _cut, ...stored } = made;
    if (isDeepStrictEqual(stored, value)) return done(agenda, tz, today);
    if (from < today) return refuse(agenda, 'past');
  }

  const base = made ?? entry;   // the series this edit writes over
  const split = !made && startsBefore(entry, from);
  if (split && agenda.entries.length >= AGENDA_LIMITS.entries) return refuse(agenda, 'too-many');
  const next = { id: split ? newId : base.id, ...value, ...(base.cut && { cut: base.cut }), ex: {} };
  for (const [on, x] of Object.entries(base.ex)) {
    const has = isOriginal(next, on);
    if (x.gone) next.ex[on] = x;
    else if (!split && (on < from || isPast(on, x, today, next))) {
      // The hour it was held at, not the new one.
      next.ex[on] = { time: base.time, minutes: base.minutes, ...x, ...(!has && { kept: true }) };
    } else if (has && isPast(on, x, today, next)) next.ex[on] = { gone: true };
    else if (has) {
      const mark = markOn(x.st, on, today);
      if (mark) next.ex[on] = mark;
    }
  }
  if (made) {
    // As the split does: a day the old series still holds does not show in the new one too.
    for (const [on, x] of Object.entries(entry.ex)) if (x.kept && isOriginal(next, on)) next.ex[on] = { gone: true };
    return done(agenda, tz, today, [made], [next]);
  }
  const old = { ...entry, until: addDays(from, -1), ex: exUntil(entry, from, today, next) };
  return done(agenda, tz, today, [entry], split ? [old, next] : [next]);
}

export function markDay(agenda, id, on, body, today) {
  const { st, date, time, minutes, tz } = body || {};
  if (!validId(id)) return refuse(agenda, 'bad-id');
  if (tz !== undefined && !isZone(tz)) return refuse(agenda, 'bad-tz');
  const entry = agenda.entries.find(e => e.id === id);
  if (!entry || !hasDay(entry, on)) return refuse(agenda, 'not-found');
  const attended = st === 'done' || st === 'missed';
  if (st != null && st !== 'cancelled' && (!attended || entry.kind === 'personal')) return refuse(agenda, 'bad-status');
  const moves = [date, time, minutes].some(v => v !== undefined);
  if (moves && !entry.days) return refuse(agenda, 'fixed');

  const plain = { date: on, time: entry.time, minutes: entry.minutes };
  const old = entry.ex[on] ?? {};
  const slot = {};
  for (const [key, sent] of Object.entries({ date, time, minutes })) slot[key] = sent !== undefined ? sent : old[key] ?? plain[key];
  const code = badSlot(slot);
  if (code) return refuse(agenda, code);
  if (attended && slot.date > today) return refuse(agenda, 'future');

  // Only what differs from the series is kept.
  const day = { ...(old.kept && { kept: true }), ...markOn(st === undefined ? old.st : st, slot.date, today) };
  for (const key of Object.keys(plain)) if (slot[key] !== plain[key]) day[key] = slot[key];
  const { [on]: _old, ...ex } = entry.ex;
  if (Object.keys(day).length) ex[on] = day;
  if (Object.keys(ex).length > Math.max(AGENDA_LIMITS.exceptions, Object.keys(entry.ex).length)) return refuse(agenda, 'too-many');
  const out = done(agenda, tz, today, [entry], [{ ...entry, ex }]);
  // Attendance is the trainer's record: it is never news to the student, not even over a cancelled day.
  return attended && !moves ? { ...out, notify: null } : out;
}

export function removeEntry(agenda, id, from, today) {
  if (!validId(id)) return refuse(agenda, 'bad-id');
  const entry = agenda.entries.find(e => e.id === id);
  if (!entry) return done(agenda, undefined, today);
  if (from == null) return entry.days ? refuse(agenda, 'series') : done(agenda, undefined, today, [entry]);
  if (!entry.days || !isDate(from)) return refuse(agenda, 'bad-from');
  if (from < today) return refuse(agenda, 'past');
  const ex = exUntil(entry, from, today);
  if (!startsBefore(entry, from) && !Object.values(ex).some(x => x.kept)) return done(agenda, undefined, today, [entry]);
  return done(agenda, undefined, today, [entry], [{ ...entry, until: earlier(entry.until, addDays(from, -1)), ex }]);
}

// → the agenda with this list of pauses for the student, or without their key when it is empty.
function withPauses(agenda, studentId, list) {
  const { [studentId]: _old, ...pauses } = agenda.pauses;
  return { ...agenda, pauses: list.length ? { ...pauses, [studentId]: list } : pauses };
}
const pausesOf = (agenda, studentId) => (Object.hasOwn(agenda.pauses, studentId) ? agenda.pauses[studentId] : []);

// Marked inactive: from tomorrow on, nothing of theirs is listed.
export function pauseStudent(agenda, studentId, today) {
  const list = pausesOf(agenda, studentId);
  if (list.some(([, to]) => to === null) || !agenda.entries.some(e => e.studentId === studentId)) return agenda;
  return withPauses(agenda, studentId, [...list, [addDays(today, 1), null]]);
}

// Active again: the days in between stay hidden for good.
export function resumeStudent(agenda, studentId, today) {
  const list = pausesOf(agenda, studentId);
  if (!list.some(([, to]) => to === null)) return agenda;
  const end = addDays(today, -1);
  return withPauses(agenda, studentId, list.map(([from, to]) => [from, to ?? end]).filter(([from, to]) => from <= to));
}

// The link ended: what is after today goes, the past stays with the trainer. Run again later, it changes nothing.
export function cutStudent(agenda, studentId, today) {
  const entries = agenda.entries.flatMap(e => {
    if (e.studentId !== studentId) return [e];
    const cut = earlier(e.cut, today);
    const next = cut === e.cut ? e : { ...e, cut };
    // From the first date there can be: a single day may be held before the entry starts.
    return occurrences(next, '2000-01-01', today).length ? [next] : [];
  });
  return entries.length === agenda.entries.length && entries.every((e, i) => e === agenda.entries[i]) ? agenda : { ...agenda, entries };
}

export function dropStudent(agenda, studentId) {
  const entries = agenda.entries.filter(e => e.studentId !== studentId);
  if (entries.length === agenda.entries.length && !Object.hasOwn(agenda.pauses, studentId) && !Object.hasOwn(agenda.reminded, studentId)) return agenda;
  const { [studentId]: _told, ...reminded } = agenda.reminded;
  return { ...withPauses(agenda, studentId, []), entries, reminded };
}

const listOf = (agenda, studentId, from, to) =>
  listRange({ ...agenda, entries: agenda.entries.filter(e => e.studentId === studentId) }, from, to);

// To be asked before pausing or cutting: afterwards nothing is ahead.
export const hasUpcoming = (agenda, studentId, today) =>
  listOf(agenda, studentId, addDays(today, 1), addDays(today, 366)).some(o => o.st !== 'cancelled');

// What the student gets, field by field.
export const studentItems = (agenda, studentId, today) => listOf(agenda, studentId, today, addDays(today, 60))
  .map(({ date, time, minutes, kind, st }) => ({ date, time, minutes, kind, cancelled: st === 'cancelled' }));

// The students to remind of tomorrow, at the first time of theirs that stands. `now` is what localNow answers.
export function dueReminders(agenda, now) {
  if (now.hhmm < '18:00' || now.hhmm >= '21:00') return [];
  const tomorrow = addDays(now.date, 1);
  const first = new Map();
  for (const o of listRange(agenda, tomorrow, tomorrow)) {
    if (o.studentId && o.st !== 'cancelled' && !first.has(o.studentId)) first.set(o.studentId, o.time);
  }
  return [...first].filter(([studentId]) => agenda.reminded[studentId] !== tomorrow)
    .map(([studentId, time]) => ({ studentId, date: tomorrow, time }));
}

// The next assessment a concluded record asks for, until one is booked after that record.
export function dueHint(agenda, studentId, { date, nextDate }, from, to) {
  if (!nextDate || nextDate < from || nextDate > to) return null;
  const last = addDays(date, 730);
  const booked = listOf(agenda, studentId, addDays(date, 1), last > nextDate ? last : nextDate).some(o => o.kind === 'assessment' && o.st !== 'cancelled');
  return booked ? null : { studentId, date: nextDate };
}
