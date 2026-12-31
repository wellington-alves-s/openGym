import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENDA_LIMITS, emptyAgenda, addDays, localNow, occurrences, listRange, paused, saveEntry, markDay, removeEntry, pauseStudent, resumeStudent, cutStudent, dropStudent, hasUpcoming, studentItems, dueReminders, dueHint } from '../agenda.js';

const today = '2027-03-10';   // a Wednesday
const ID = 'entry001', NEW = 'entry002';
const S = { kind: 'session', studentId: 'stud0001', date: '2027-03-09', time: '07:00', minutes: 60 };
const WEEKLY = { ...S, days: [2, 4] };   // Tuesday and Thursday
const P = { kind: 'personal', title: 'Dentist', date: '2027-03-10', time: '12:00', minutes: 30 };

// Everything handed over is frozen, so a function that changes its argument throws.
const freeze = v => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
const save = (a, id, body, now = today) => freeze(saveEntry(freeze(a), id, freeze(body), now));
const mark = (a, id, on, body, now = today) => freeze(markDay(freeze(a), id, on, freeze(body), now));
const remove = (a, id, from, now = today) => freeze(removeEntry(freeze(a), id, from, now));
const ok = r => { assert.equal(r.code, null); return r.agenda; };
const refused = (r, code, a) => { assert.equal(r.code, code); assert.equal(r.notify, null); if (a) assert.equal(r.agenda, a); };
const agendaOf = (...entries) => entries.reduce((a, [id, body]) => ok(save(a, id, body)), emptyAgenda());
const dates = list => list.map(o => o.date);
const MARCH = ['2027-03-01', '2027-03-31'];

test('expansion: the days of the week, from the start to the end', () => {
  const a = agendaOf([ID, WEEKLY]);
  assert.deepEqual(dates(listRange(a, '2027-03-08', '2027-03-21')), ['2027-03-09', '2027-03-11', '2027-03-16', '2027-03-18']);
  assert.deepEqual(listRange(a, '2027-02-01', '2027-03-08'), []);
  assert.deepEqual(listRange(a, '2027-03-09', '2027-03-09'), [
    { id: ID, on: '2027-03-09', date: '2027-03-09', time: '07:00', minutes: 60, kind: 'session', studentId: 'stud0001', st: null, repeats: true, days: [2, 4], clash: false }
  ]);
  const ended = agendaOf([ID, { ...WEEKLY, until: '2027-03-11' }]);
  assert.deepEqual(dates(listRange(ended, ...MARCH)), ['2027-03-09', '2027-03-11']);
  assert.deepEqual(dates(occurrences({ ...ended.entries[0], cut: '2027-03-10' }, ...MARCH)), ['2027-03-09']);
  assert.deepEqual(listRange(agendaOf([ID, P]), today, today), [
    { id: ID, on: today, date: today, time: '12:00', minutes: 30, kind: 'personal', title: 'Dentist', st: null, repeats: false, clash: false }
  ]);
});

test('expansion: sorted by date, time and id; a paused student is left out, both ends included', () => {
  const a = agendaOf(['entry00c', { ...S, time: '09:00' }], ['entry00b', S], ['entry00a', { ...S, studentId: 'stud0002' }], [ID, { ...WEEKLY, studentId: 'stud0003' }]);
  assert.deepEqual(listRange(a, '2027-03-09', '2027-03-09').map(o => o.id), ['entry001', 'entry00a', 'entry00b', 'entry00c']);
  const p = { ...a, pauses: { stud0003: [['2027-03-11', '2027-03-16'], ['2027-03-25', null]] } };
  assert.deepEqual(dates(listRange(p, '2027-03-10', '2027-04-30')), ['2027-03-18', '2027-03-23']);
  assert.equal(paused(p, 'stud0003', '2027-03-16'), true);
  assert.equal(paused(p, 'stud0003', '2027-03-17'), false);
  assert.equal(paused(p, 'constructor', '2027-03-16'), false);
});

test('one day: moved out of its week and into another', () => {
  const a = ok(mark(agendaOf([ID, WEEKLY]), ID, '2027-03-16', { date: '2027-03-30', time: '08:00' }));
  assert.deepEqual(dates(listRange(a, '2027-03-15', '2027-03-21')), ['2027-03-18']);
  const moved = listRange(a, '2027-03-29', '2027-04-04').filter(o => o.on === '2027-03-16');
  assert.deepEqual(moved.map(o => [o.date, o.time, o.minutes]), [['2027-03-30', '08:00', 60]]);
  // Moved back, nothing is left of it.
  assert.deepEqual(ok(mark(a, ID, '2027-03-16', { date: '2027-03-16', time: '07:00' })).entries[0].ex, {});
  // Moved within the range, it is listed once.
  const near = ok(mark(a, ID, '2027-03-16', { date: '2027-03-17' }));
  assert.equal(listRange(near, ...MARCH).filter(o => o.on === '2027-03-16').length, 1);
});

test('one day: cancelled stays listed, null clears it', () => {
  const a = ok(mark(agendaOf([ID, WEEKLY]), ID, '2027-03-16', { st: 'cancelled' }));
  assert.equal(listRange(a, '2027-03-16', '2027-03-16')[0].st, 'cancelled');
  const b = ok(mark(a, ID, '2027-03-16', { time: '08:00' }));
  assert.equal(listRange(b, '2027-03-16', '2027-03-16')[0].st, 'cancelled');
  assert.equal(listRange(ok(mark(b, ID, '2027-03-16', { st: null })), '2027-03-16', '2027-03-16')[0].st, null);
});

test('one-off: create, edit, mark follows the new date, days given is fixed', () => {
  let a = ok(mark(agendaOf([ID, S]), ID, '2027-03-09', { st: 'done' }));
  a = ok(save(a, ID, { ...S, date: '2027-03-08', time: '10:00', minutes: 45 }));
  assert.deepEqual(a.entries, [{ id: ID, ...S, date: '2027-03-08', time: '10:00', minutes: 45, ex: { '2027-03-08': { st: 'done' } } }]);
  refused(save(a, ID, WEEKLY), 'fixed', a);
  refused(save(a, ID, { ...S, studentId: 'stud0002' }), 'fixed', a);
  refused(save(a, ID, { ...S, kind: 'assessment' }), 'fixed', a);
  const p = agendaOf([ID, { ...P, title: '  Dentist ', studentId: 'stud0001' }]);
  assert.deepEqual(p.entries, [{ id: ID, ...P, ex: {} }]);
  assert.equal(ok(save(p, ID, { ...P, title: 'Bank' })).entries[0].title, 'Bank');
});

test('series: a PUT without from is refused, the same create twice is a no-op', () => {
  const a = agendaOf([ID, WEEKLY]);
  const again = save(a, ID, { ...WEEKLY, days: [4, 2] });
  assert.equal(again.code, null);
  assert.equal(again.notify, null);
  assert.deepEqual(again.agenda, a);
  refused(save(a, ID, { ...WEEKLY, time: '08:00' }), 'series', a);
  refused(save(a, ID, S), 'series', a);
});

test('this and following: splits at from, carries marks, drops single-day moves', () => {
  let a = agendaOf([ID, WEEKLY]);
  a = ok(mark(a, ID, '2027-03-09', { st: 'done' }));
  a = ok(mark(a, ID, '2027-03-11', { date: '2027-03-19' }));
  a = ok(mark(a, ID, '2027-03-16', { st: 'cancelled', time: '09:00' }));
  a = ok(mark(a, ID, '2027-03-18', { st: 'cancelled' }));
  a = ok(mark(a, ID, '2027-03-23', { date: '2027-03-24' }));
  a = ok(save(a, ID, { from: '2027-03-16', newId: NEW, date: '2020-01-01', time: '08:00', minutes: 45, days: [2, 5] }));
  const [old, next] = a.entries;
  assert.equal(old.until, '2027-03-15');
  assert.deepEqual(old.ex, { '2027-03-09': { st: 'done' }, '2027-03-11': { date: '2027-03-19' } });
  assert.deepEqual(next, { id: NEW, kind: 'session', studentId: 'stud0001', date: '2027-03-16', time: '08:00', minutes: 45, days: [2, 5], ex: { '2027-03-16': { st: 'cancelled' } } });
  // The day moved past the end of the old series is still there.
  assert.deepEqual(listRange(a, '2027-03-09', '2027-03-23').map(o => [o.id, o.date]), [
    [ID, '2027-03-09'], [NEW, '2027-03-16'], [ID, '2027-03-19'], [NEW, '2027-03-19'], [NEW, '2027-03-23']]);
});

test('this and following: the same request twice gives one new series', () => {
  const body = { ...WEEKLY, from: '2027-03-16', newId: NEW, time: '08:00' };
  const a = ok(save(agendaOf([ID, WEEKLY]), ID, body));
  // Also when the retry comes after the day has passed.
  for (const day of [today, '2027-03-17']) {
    const again = save(a, ID, body, day);
    assert.equal(again.code, null);
    assert.equal(again.notify, null);
    assert.deepEqual(again.agenda, a);
  }
});

test('this and following on the first date rewrites in place', () => {
  const body = { ...WEEKLY, from: '2027-03-11', newId: NEW, days: [4], time: '08:00' };
  const a = ok(save(agendaOf([ID, { ...WEEKLY, date: '2027-03-11' }]), ID, body));
  assert.equal(a.entries.length, 1);
  assert.deepEqual(a.entries[0], { id: ID, ...S, date: '2027-03-11', time: '08:00', days: [4], ex: {} });
  assert.deepEqual(save(a, ID, body), { agenda: a, code: null, notify: null });
});

test('an edit of a one-off that is gone does not create it again', () => {
  refused(save(emptyAgenda(), ID, { ...S, edit: true }), 'not-found');
  const a = agendaOf([ID, S]);
  const body = { ...S, time: '08:00', edit: true };
  const b = ok(save(a, ID, body));
  assert.deepEqual(b.entries, [{ id: ID, ...S, time: '08:00', ex: {} }]);
  assert.deepEqual(save(b, ID, body), { agenda: b, code: null, notify: null });
});

test('this and following: what is refused', () => {
  const a = agendaOf([ID, WEEKLY], ['entry003', S]);
  const body = { ...WEEKLY, from: '2027-03-16', newId: NEW };
  refused(save(a, 'entry009', body), 'not-found', a);
  refused(save(a, 'entry003', body), 'bad-from', a);
  refused(save(a, ID, { ...body, from: 'x' }), 'bad-from', a);
  refused(save(a, ID, { ...body, newId: '../x' }), 'bad-id', a);
  // The entry's own id would read as a retry and lose the edit.
  refused(save(a, ID, { ...body, newId: ID }), 'bad-id', a);
  refused(save(a, ID, { ...body, kind: 'assessment' }), 'fixed', a);
  refused(save(a, ID, { ...body, studentId: 'stud0002' }), 'fixed', a);
  refused(save(a, ID, { ...S, from: '2027-03-16', newId: NEW }), 'bad-days', a);
  refused(save(a, ID, { ...body, until: '2027-03-15' }), 'bad-until', a);
});

test('past is refused', () => {
  const a = agendaOf([ID, WEEKLY]);
  refused(save(a, ID, { ...WEEKLY, from: '2027-03-09', newId: NEW }), 'past', a);
  refused(remove(a, ID, '2027-03-09'), 'past', a);
});

test('split bounds: a series already ended is never extended', () => {
  const a = agendaOf([ID, { ...WEEKLY, until: '2027-03-18' }]);
  refused(save(a, ID, { ...WEEKLY, from: '2027-03-23', newId: NEW }), 'bad-from', a);
  assert.deepEqual(remove(a, ID, '2027-03-23'), { agenda: a, code: null, notify: null });
});

test('a series that starts on a day it does not repeat on leaves no empty series behind', () => {
  const a = agendaOf([ID, { ...WEEKLY, date: '2027-03-15' }]);
  const b = ok(save(a, ID, { ...WEEKLY, from: '2027-03-16', newId: NEW, time: '08:00' }));
  assert.deepEqual(b.entries.map(e => [e.id, e.date]), [[ID, '2027-03-16']]);
  assert.deepEqual(ok(remove(a, ID, '2027-03-16')).entries, []);
});

test('a mark does not travel into the future: done on the 10th, moved to the 17th, is unmarked; cancelled stays', () => {
  const one = agendaOf([ID, { ...S, date: today }]);
  const series = agendaOf([ID, { ...WEEKLY, days: [3], date: today }]);
  for (const [st, kept] of [['done', null], ['missed', null], ['cancelled', 'cancelled']]) {
    const moved = ok(save(ok(mark(one, ID, today, { st })), ID, { ...S, date: '2027-03-17' }));
    assert.equal(listRange(moved, ...MARCH)[0].st, kept);
    const day = ok(mark(ok(mark(series, ID, today, { st })), ID, today, { date: '2027-03-18' }));
    assert.equal(listRange(day, '2027-03-18', '2027-03-18')[0].st, kept);
  }
});

test('end a series: until is the day before, twice is fine', () => {
  let a = ok(mark(agendaOf([ID, WEEKLY]), ID, '2027-03-18', { date: '2027-03-12' }));
  a = ok(remove(a, ID, '2027-03-16'));
  assert.equal(a.entries[0].until, '2027-03-15');
  assert.deepEqual(a.entries[0].ex, {});
  assert.deepEqual(dates(listRange(a, ...MARCH)), ['2027-03-09', '2027-03-11']);
  assert.deepEqual(remove(a, ID, '2027-03-16'), { agenda: a, code: null, notify: null });
});

// The 18th brought forward to the 9th and attended.
const attended = (body, day = '2027-03-09') => ok(mark(agendaOf([ID, body]), ID, '2027-03-18', { date: day, st: 'done' }));
const brief = a => listRange(a, ...MARCH).map(o => [o.id, o.on, o.date, o.time, o.st]);

test('history: a session brought forward survives a split, once', () => {
  const body = { ...WEEKLY, from: '2027-03-16', newId: NEW, time: '08:00', until: '2027-03-23' };
  let a = attended(WEEKLY);
  a = ok(save(a, ID, body));
  assert.deepEqual(a.entries[0].ex, { '2027-03-18': { st: 'done', date: '2027-03-09', kept: true } });
  assert.deepEqual(a.entries[1].ex, { '2027-03-18': { gone: true } });
  const listed = [[ID, '2027-03-09', '2027-03-09', '07:00', null], [ID, '2027-03-18', '2027-03-09', '07:00', 'done'], [ID, '2027-03-11', '2027-03-11', '07:00', null],
    [NEW, '2027-03-16', '2027-03-16', '08:00', null], [NEW, '2027-03-23', '2027-03-23', '08:00', null]];
  assert.deepEqual(brief(a), listed.toSorted((x, y) => (x[2] + x[0] + x[1] < y[2] + y[0] + y[1] ? -1 : 1)));
  // The retry, and a later split and end, leave both halves of it standing.
  assert.deepEqual(save(a, ID, body), { agenda: a, code: null, notify: null });
  refused(mark(a, NEW, '2027-03-18', { st: 'cancelled' }), 'not-found', a);
  const b = ok(save(a, NEW, { ...body, newId: 'entry003', from: '2027-03-17', time: '09:00' }));
  assert.deepEqual(b.entries[2].ex, { '2027-03-18': { gone: true } });
  assert.equal(brief(b).filter(o => o[1] === '2027-03-18').length, 1);
  assert.deepEqual(brief(ok(remove(b, ID, today))).filter(o => o[1] === '2027-03-18'), [listed[1]]);
  // It can still be marked, on the old entry.
  const c = ok(mark(ok(mark(a, ID, '2027-03-18', { st: null })), ID, '2027-03-18', { st: 'missed' }));
  assert.deepEqual(c.entries[0].ex['2027-03-18'], { kept: true, st: 'missed', date: '2027-03-09' });
  assert.equal(ok(mark(a, ID, '2027-03-18', { date: '2027-03-18', st: null })).entries[0].ex['2027-03-18'].kept, true);
});

test('history: moved to today counts once attended, moved ahead does not', () => {
  const end = a => brief(ok(remove(a, ID, '2027-03-16'))).filter(o => o[1] === '2027-03-18').length;
  assert.equal(end(attended(WEEKLY, today)), 1);
  assert.equal(end(ok(mark(attended(WEEKLY, today), ID, '2027-03-18', { st: null }))), 0);
  assert.equal(end(ok(mark(agendaOf([ID, WEEKLY]), ID, '2027-03-18', { date: '2027-03-12' }))), 0);
});

test('history: a session brought forward survives a rewrite in place as it was', () => {
  const start = attended({ ...WEEKLY, date: '2027-03-16' });
  const body = { ...WEEKLY, from: '2027-03-16', newId: NEW, time: '08:00' };
  for (const days of [[2, 4], [2]]) {
    const a = ok(save(start, ID, { ...body, days }));
    assert.equal(a.entries.length, 1);
    assert.deepEqual(brief(a).filter(o => o[1] === '2027-03-18'), [[ID, '2027-03-18', '2027-03-09', '07:00', 'done']]);
    assert.deepEqual(save(a, ID, { ...body, days }), { agenda: a, code: null, notify: null });
    // Rewritten again, from a later first date.
    const b = ok(save(a, ID, { ...body, days: [1], from: '2027-03-16' }));
    const c = ok(save(b, ID, { ...body, days: [3], from: '2027-03-22' }));
    assert.deepEqual(brief(c).map(o => o[2]), ['2027-03-09', '2027-03-24', '2027-03-31']);
  }
});

test('history: a session brought forward survives the end of the series', () => {
  const a = ok(remove(attended(WEEKLY), ID, '2027-03-16'));
  assert.deepEqual(brief(a).map(o => [o[1], o[2], o[4]]), [['2027-03-09', '2027-03-09', null], ['2027-03-18', '2027-03-09', 'done'], ['2027-03-11', '2027-03-11', null]]);
  assert.deepEqual(remove(a, ID, '2027-03-16'), { agenda: a, code: null, notify: null });
  // Also when nothing else of the series is left.
  const b = ok(remove(attended({ ...WEEKLY, date: '2027-03-16' }), ID, '2027-03-16'));
  assert.deepEqual(brief(b).map(o => o[2]), ['2027-03-09']);
  assert.deepEqual(remove(b, ID, '2027-03-16'), { agenda: b, code: null, notify: null });
});

test('a series with no day before its end is refused', () => {
  const none = { ...WEEKLY, date: '2027-03-12', until: '2027-03-15' };   // Friday to Monday
  refused(save(emptyAgenda(), ID, none), 'bad-until');
  assert.equal(save(emptyAgenda(), ID, { ...none, until: '2027-03-16' }).code, null);
  const a = agendaOf([ID, WEEKLY]);
  refused(save(a, ID, { ...none, from: '2027-03-12', newId: NEW }), 'bad-until', a);
});

test('history: today, attended and not moved', () => {
  const W = { ...WEEKLY, days: [2, 3, 4] };
  const todays = a => listRange(a, today, today).map(o => [o.id, o.time, o.st]);
  const body = { ...W, from: today, newId: NEW, time: '08:00' };
  // From the day before, so there is an old series; and from today, so there is none.
  for (const date of ['2027-03-09', today]) {
    const start = agendaOf([ID, { ...W, date }]);
    const last = date === today ? ID : NEW;
    for (const st of ['done', 'missed']) {
      const a = ok(mark(start, ID, today, { st }));
      const ended = ok(remove(a, ID, today));
      assert.deepEqual(todays(ended), [[ID, '07:00', st]]);
      assert.deepEqual(listRange(ended, '2027-03-11', '2027-04-30'), []);
      assert.deepEqual(remove(ended, ID, today), { agenda: ended, code: null, notify: null });
      const without = ok(save(a, ID, { ...body, days: [4] }));
      assert.deepEqual(todays(without), [[ID, '07:00', st]]);
      assert.deepEqual(save(without, ID, { ...body, days: [4] }), { agenda: without, code: null, notify: null });
      const same = ok(save(a, ID, body));
      assert.deepEqual(todays(same), [[last, '08:00', st]]);
      assert.deepEqual(same.entries.at(-1).ex, { [today]: { st } });
      assert.equal(same.entries.some(e => Object.values(e.ex).some(x => x.kept || x.gone)), false);
    }
    // Not marked, or cancelled, it goes with the series.
    assert.deepEqual(todays(ok(remove(start, ID, today))), []);
    assert.deepEqual(todays(ok(remove(ok(mark(start, ID, today, { st: 'cancelled' })), ID, today))), []);
  }
});

test('remove: a one-off goes, a series needs from, an unknown one is already gone', () => {
  const a = agendaOf([ID, S], [NEW, WEEKLY]);
  assert.deepEqual(ok(remove(a, ID)).entries.map(e => e.id), [NEW]);
  refused(remove(a, NEW), 'series', a);
  refused(remove(a, ID, '2027-03-16'), 'bad-from', a);
  refused(remove(a, NEW, 'x'), 'bad-from', a);
  refused(remove(a, 'x'), 'bad-id', a);
  assert.deepEqual(remove(a, 'entry009'), { agenda: a, code: null, notify: null });
});

test('marks: future done is refused, personal takes only cancelled, a date that is not an occurrence is not-found', () => {
  const a = agendaOf([ID, WEEKLY], [NEW, P]);
  refused(mark(a, ID, '2027-03-11', { st: 'done' }), 'future', a);
  refused(mark(a, ID, '2027-03-09', { st: 'missed', date: '2027-03-11' }), 'future', a);
  assert.equal(mark(a, ID, '2027-03-11', { st: 'done', date: today }).code, null);
  refused(mark(a, NEW, today, { st: 'done' }), 'bad-status', a);
  assert.equal(mark(a, NEW, today, { st: 'cancelled' }).code, null);
  refused(mark(a, ID, '2027-03-09', { st: 'x' }), 'bad-status', a);
  refused(mark(a, NEW, today, { time: '13:00' }), 'fixed', a);
  for (const on of ['2027-03-10', '2027-03-04', 'constructor']) refused(mark(a, ID, on, { st: 'cancelled' }), 'not-found', a);
  refused(mark(a, 'entry009', '2027-03-09', { st: 'done' }), 'not-found', a);
  refused(mark(a, 'x', '2027-03-09', { st: 'done' }), 'bad-id', a);
  refused(mark(a, ID, '2027-03-09', { date: '2027-02-30' }), 'bad-date', a);
  refused(mark(a, ID, '2027-03-09', { time: '7:00' }), 'bad-time', a);
  refused(mark(a, ID, '2027-03-09', { time: '23:30' }), 'bad-minutes', a);
  refused(mark(a, ID, '2027-03-09', { st: 'done', tz: 'Mars/Base' }), 'bad-tz', a);
});

test('marks: at most 1000 days changed, and one already changed can still be', () => {
  const [entry] = agendaOf([ID, { ...WEEKLY, date: '2000-01-01', days: [0, 1, 2, 3, 4, 5, 6] }]).entries;
  const ex = Object.fromEntries(Array.from({ length: AGENDA_LIMITS.exceptions }, (_, i) => [addDays('2000-01-01', i), { st: 'done' }]));
  const a = { ...emptyAgenda(), entries: [{ ...entry, ex }] };
  refused(mark(a, ID, today, { st: 'done' }), 'too-many', a);
  assert.equal(mark(a, ID, '2000-01-01', { st: 'missed' }).code, null);
});

test('values refused', () => {
  const a = emptyAgenda();
  for (const [body, code] of [
    [{ kind: 'x' }, 'bad-kind'], [{ studentId: '../x' }, 'bad-student'], [{ studentId: undefined }, 'bad-student'],
    [{ time: '24:00' }, 'bad-time'], [{ time: 700 }, 'bad-time'],
    [{ minutes: 14 }, 'bad-minutes'], [{ minutes: 481 }, 'bad-minutes'], [{ minutes: 60.5 }, 'bad-minutes'], [{ minutes: undefined }, 'bad-minutes'], [{ time: '23:30' }, 'bad-minutes'],
    [{ days: [] }, 'bad-days'], [{ days: [7] }, 'bad-days'], [{ days: [1, 1] }, 'bad-days'], [{ days: 2 }, 'bad-days'],
    [{ days: [2], until: '2027-03-08' }, 'bad-until'], [{ days: [2], until: 'x' }, 'bad-until'],
    [{ date: '2027-02-30' }, 'bad-date'], [{ date: '1999-12-31' }, 'bad-date'],
    [{ kind: 'personal', title: 'x'.repeat(81) }, 'bad-title'], [{ kind: 'personal', title: ' ' }, 'bad-title'],
    [{ tz: 'Mars/Base' }, 'bad-tz']
  ]) refused(save(a, ID, { ...S, ...body }), code, a);
  refused(save(a, 'x', S), 'bad-id', a);
  refused(save(a, ID, null), 'bad-kind', a);
  assert.equal(save(a, ID, { ...S, time: '23:00', days: null, until: null }).code, null);

  const [entry] = agendaOf([ID, WEEKLY]).entries;
  const full = { ...a, entries: Array.from({ length: AGENDA_LIMITS.entries }, (_, i) => ({ ...entry, id: `entry-num-${i}` })) };
  refused(save(full, ID, S), 'too-many', full);
  refused(save(full, 'entry-num-0', { ...WEEKLY, from: '2027-03-16', newId: NEW, time: '08:00' }), 'too-many', full);
});

test('the zone sent is stored, and kept when absent', () => {
  let a = ok(save(emptyAgenda(), ID, { ...S, tz: 'America/Sao_Paulo' }));
  assert.equal(a.tz, 'America/Sao_Paulo');
  assert.equal('tz' in a.entries[0], false);
  a = ok(mark(a, ID, '2027-03-09', { st: 'done' }));
  assert.equal(a.tz, 'America/Sao_Paulo');
  assert.equal(ok(mark(a, ID, '2027-03-09', { st: 'done', tz: 'UTC' })).tz, 'UTC');
});

test('clash: overlap flags both, touching does not, a cancelled one does not', () => {
  const clashes = a => listRange(a, '2027-03-09', '2027-03-09').map(o => o.clash);
  const a = agendaOf([ID, S], [NEW, { ...S, time: '07:30' }], ['entry003', { ...S, time: '08:30' }]);
  assert.deepEqual(clashes(a), [true, true, false]);
  assert.deepEqual(clashes(ok(mark(a, NEW, '2027-03-09', { st: 'cancelled' }))), [false, false, false]);
  // A long one reaches past the one right after it.
  assert.deepEqual(clashes(agendaOf([ID, { ...S, minutes: 180 }], [NEW, { ...S, time: '07:30', minutes: 15 }], ['entry003', { ...S, time: '09:00' }])), [true, true, true]);
});

test('notify: create, move, cancel, end yes; done, past edit, no-op no', () => {
  const told = r => { assert.equal(r.code, null); return r.notify; };
  const who = S.studentId;
  const future = { ...S, date: '2027-03-12' };
  assert.equal(told(save(emptyAgenda(), ID, future)), who);
  assert.equal(told(save(emptyAgenda(), ID, S)), null);
  assert.equal(told(save(emptyAgenda(), ID, P)), null);
  const one = agendaOf([ID, future]), past = agendaOf([ID, S]);
  assert.equal(told(save(one, ID, future)), null);
  assert.equal(told(save(one, ID, { ...future, time: '08:00' })), who);
  assert.equal(told(save(one, ID, S)), who);
  assert.equal(told(save(past, ID, future)), who);
  assert.equal(told(save(past, ID, { ...S, time: '08:00' })), null);
  assert.equal(told(remove(one, ID)), who);
  assert.equal(told(remove(past, ID)), null);

  const a = agendaOf([ID, { ...WEEKLY, days: [2, 3, 4] }]);
  assert.equal(told(mark(a, ID, today, { st: 'done' })), null);
  assert.equal(told(mark(a, ID, '2027-03-09', { time: '08:00' })), null);
  assert.equal(told(mark(a, ID, '2027-03-11', { minutes: 30 })), who);
  const cancelled = mark(a, ID, today, { st: 'cancelled' });
  assert.equal(told(cancelled), who);
  assert.equal(told(mark(cancelled.agenda, ID, today, { st: 'cancelled' })), null);
  assert.equal(told(mark(cancelled.agenda, ID, today, { st: null })), who);
  assert.equal(told(mark(cancelled.agenda, ID, today, { st: 'done' })), null);
  assert.equal(told(remove(a, ID, '2027-03-16')), who);
  const split = { ...WEEKLY, days: [2, 3, 4], from: '2027-03-16', newId: NEW };
  assert.equal(told(save(a, ID, split)), null);
  assert.equal(told(save(a, ID, { ...split, time: '08:00' })), who);
});

test('localNow: UTC for a bad tz, and the zone\'s own day', () => {
  const at = Date.parse('2027-03-10T01:00:00Z');
  assert.deepEqual(localNow('America/Sao_Paulo', at), { date: '2027-03-09', hhmm: '22:00' });
  for (const tz of ['Mars/Base', null, undefined, 5]) assert.deepEqual(localNow(tz, at), { date: '2027-03-10', hhmm: '01:00' });
  assert.equal(localNow('UTC', Date.parse('2027-03-10T00:05:00Z')).hhmm, '00:05');
});

const who = S.studentId;
const freely = fn => (a, ...args) => freeze(fn(freeze(a), ...args));
const [pause, resume, cut, drop] = [pauseStudent, resumeStudent, cutStudent, dropStudent].map(freely);

test('pause: days between are never listed, the series comes back on reactivation', () => {
  const a = pause(agendaOf([ID, WEEKLY]), who, today);
  assert.deepEqual(a.pauses, { [who]: [['2027-03-11', null]] });
  assert.equal(pause(a, who, '2027-03-12'), a);
  const b = resume(a, who, '2027-03-30');
  assert.deepEqual(dates(listRange(b, '2027-03-01', '2027-04-10')), ['2027-03-09', '2027-03-30', '2027-04-01', '2027-04-06', '2027-04-08']);
  assert.equal(resume(b, who, '2027-03-31'), b);
  // Paused again, the first time stays hidden.
  assert.deepEqual(pause(b, who, '2027-04-01').pauses[who], [['2027-03-11', '2027-03-29'], ['2027-04-02', null]]);
  assert.deepEqual(resume(pause(b, who, '2027-04-01'), who, '2027-04-02'), b);
});

test('pause: today stays; a one-off inside the pause never returns; pausing and resuming the same day changes nothing', () => {
  const a = agendaOf([ID, { ...S, date: today }], [NEW, { ...S, date: '2027-03-12' }]);
  const p = pause(a, who, today);
  assert.deepEqual(dates(listRange(p, ...MARCH)), [today]);
  assert.deepEqual(dates(listRange(resume(p, who, '2027-03-13'), ...MARCH)), [today]);
  for (const day of [today, '2027-03-11']) assert.deepEqual(resume(p, who, day), a);
  assert.equal(pause(a, 'stud0002', today), a);
  assert.equal(resume(a, who, today), a);
});

test('cut: today and the past stay, later ones go, a day moved past today is hidden; a second cut a week later returns the same reference', () => {
  let a = agendaOf([ID, { ...WEEKLY, days: [2, 3, 4], until: '2027-04-30' }], [NEW, { ...S, date: '2027-03-12' }], ['entry003', P], ['entry004', { ...S, studentId: 'stud0002', date: '2027-03-12' }]);
  a = ok(mark(a, ID, '2027-03-09', { date: '2027-03-15' }));
  const b = cut(a, who, today);
  assert.deepEqual(b.entries.map(e => [e.id, e.cut, e.until]), [[ID, today, '2027-04-30'], ['entry003', undefined, undefined], ['entry004', undefined, undefined]]);
  assert.deepEqual(dates(occurrences(b.entries[0], '2027-01-01', '2027-12-31')), [today]);
  assert.equal(cut(b, who, '2027-03-17'), b);
  assert.equal(cut(b, 'stud0009', today), b);
  // Its only past day was moved ahead: nothing is left.
  const moved = ok(mark(agendaOf([ID, { ...WEEKLY, until: '2027-03-09' }]), ID, '2027-03-09', { date: '2027-03-12' }));
  assert.deepEqual(cut(moved, who, today).entries, []);
});

test('cut: a day brought forward to today or earlier stays', () => {
  const a = cut(ok(mark(agendaOf([ID, WEEKLY]), ID, '2027-03-11', { date: today, st: 'done' })), who, today);
  assert.deepEqual(listRange(a, today, '2027-04-30').map(o => [o.on, o.date, o.st]), [['2027-03-11', today, 'done']]);
  // Also when the series itself starts later, ended or not.
  const later = attended({ ...WEEKLY, date: '2027-03-16' });
  for (const b of [later, ok(remove(later, ID, '2027-03-16'))]) assert.deepEqual(dates(listRange(cut(b, who, today), ...MARCH)), ['2027-03-09']);
});

test('cut: inside a pause, then resumed, only the days before the pause are left', () => {
  const b = resume(cut(pause(agendaOf([ID, WEEKLY]), who, today), who, '2027-03-16'), who, '2027-03-18');
  assert.deepEqual(dates(listRange(b, '2027-03-01', '2027-04-30')), ['2027-03-09']);
});

test('cut: after a split, the past of the old series stays and the new one goes', () => {
  const a = ok(save(agendaOf([ID, WEEKLY]), ID, { ...WEEKLY, from: '2027-03-16', newId: NEW, time: '08:00' }));
  const b = cut(a, who, today);
  assert.deepEqual(b.entries.map(e => [e.id, e.cut]), [[ID, today]]);
  assert.deepEqual(dates(listRange(b, '2027-03-01', '2027-04-30')), ['2027-03-09']);
  // Once the new one has begun, both keep what is behind.
  assert.deepEqual(listRange(cut(a, who, '2027-03-16'), '2027-03-01', '2027-04-30').map(o => [o.id, o.date]), [[ID, '2027-03-09'], [ID, '2027-03-11'], [NEW, '2027-03-16']]);
});

test('drop removes entries, pauses and reminded of that student only', () => {
  const other = { ...S, studentId: 'stud0002' };
  const a = { ...agendaOf([ID, WEEKLY], [NEW, other], ['entry003', P]), pauses: { [who]: [['2027-03-11', null]], stud0002: [['2027-03-12', null]] }, reminded: { [who]: today, stud0002: today } };
  const b = drop(a, who);
  assert.deepEqual(b, { ...agendaOf([NEW, other], ['entry003', P]), pauses: { stud0002: [['2027-03-12', null]] }, reminded: { stud0002: today } });
  assert.equal(drop(b, who), b);
  assert.deepEqual(drop({ ...emptyAgenda(), reminded: { [who]: today } }, who), emptyAgenda());
});

test('a student id that is also a property of every object', () => {
  const a = agendaOf([ID, { ...WEEKLY, studentId: '__proto__' }]);
  const p = pause(a, '__proto__', today);
  assert.equal(paused(JSON.parse(JSON.stringify(p)), '__proto__', '2027-03-11'), true);
  assert.deepEqual(resume(p, '__proto__', today), a);
  assert.deepEqual(drop(p, '__proto__'), emptyAgenda());
  assert.equal(drop(emptyAgenda(), '__proto__').entries.length, 0);
  assert.equal(resume(a, '__proto__', today), a);
});

test('upcoming: false when everything left is cancelled or paused', () => {
  const a = agendaOf([ID, { ...WEEKLY, until: '2027-03-11' }], [NEW, { ...S, studentId: 'stud0002', date: '2027-03-12' }]);
  assert.equal(hasUpcoming(a, who, today), true);
  assert.equal(hasUpcoming(a, who, '2027-03-11'), false);
  assert.equal(hasUpcoming(ok(mark(a, ID, '2027-03-11', { st: 'cancelled' })), who, today), false);
  assert.equal(hasUpcoming(pause(a, who, today), who, today), false);
  assert.equal(hasUpcoming(a, 'stud0009', today), false);
  const far = agendaOf([ID, { ...S, date: addDays(today, 366) }]);
  assert.equal(hasUpcoming(far, who, today), true);
  assert.equal(hasUpcoming(far, who, '2027-03-09'), false);
});

test('student items: only theirs, only the five fields', () => {
  let a = agendaOf([ID, { ...WEEKLY, days: [3], date: today }], [NEW, P], ['entry003', { ...S, studentId: 'stud0002', date: today }], ['entry004', { ...S, kind: 'assessment', date: today, time: '06:00' }], ['entry005', S]);
  a = ok(mark(ok(mark(a, ID, today, { st: 'done' })), ID, '2027-03-17', { st: 'cancelled' }));
  const items = studentItems(a, who, today);
  for (const item of items) assert.deepEqual(Object.keys(item), ['date', 'time', 'minutes', 'kind', 'cancelled']);
  assert.deepEqual(items.slice(0, 3), [
    { date: today, time: '06:00', minutes: 60, kind: 'assessment', cancelled: false },
    { date: today, time: '07:00', minutes: 60, kind: 'session', cancelled: false },
    { date: '2027-03-17', time: '07:00', minutes: 60, kind: 'session', cancelled: true }
  ]);
  assert.equal(items.at(-1).date, '2027-05-05');
  const at = n => studentItems(agendaOf([ID, { ...S, date: addDays(today, n) }]), who, today).length;
  assert.deepEqual([at(60), at(61)], [1, 0]);
  assert.deepEqual(studentItems(pause(a, who, today), who, today).map(o => o.date), [today, today]);
});

test('reminders: window 18:00 to 20:59, earliest non-cancelled, once', () => {
  const day = { ...S, date: '2027-03-11' };
  const a = agendaOf([ID, day], [NEW, { ...day, time: '09:00' }], ['entry003', { ...day, studentId: 'stud0002', time: '10:00' }], ['entry004', { ...P, date: '2027-03-11' }], ['entry005', { ...S, studentId: 'stud0003', date: today }]);
  const due = (x, hhmm = '18:00') => dueReminders(freeze(x), { date: today, hhmm });
  const [one, two] = [{ studentId: who, date: '2027-03-11', time: '07:00' }, { studentId: 'stud0002', date: '2027-03-11', time: '10:00' }];
  for (const t of ['18:00', '20:59']) assert.deepEqual(due(a, t), [one, two]);
  for (const t of ['17:59', '21:00']) assert.deepEqual(due(a, t), []);
  const b = ok(mark(a, ID, '2027-03-11', { st: 'cancelled' }));
  assert.deepEqual(due(b), [{ ...one, time: '09:00' }, two]);
  assert.deepEqual(due(ok(mark(b, NEW, '2027-03-11', { st: 'cancelled' }))), [two]);
  assert.deepEqual(due({ ...a, reminded: { [who]: '2027-03-11', stud0002: today } }), [two]);
  assert.deepEqual(due(pause(a, who, today)), [two]);
});

test('hint: shows until an assessment is booked after the record', () => {
  const record = { date: '2027-01-10', nextDate: '2027-03-12' };
  const hint = (a, r = record) => dueHint(freeze(a), who, r, ...MARCH);
  const booked = date => agendaOf([ID, { ...S, kind: 'assessment', date }]);
  const due = { studentId: who, date: '2027-03-12' };
  assert.deepEqual(hint(emptyAgenda()), due);
  for (const nextDate of [null, undefined, '2027-02-28', '2027-04-01']) assert.equal(hint(emptyAgenda(), { ...record, nextDate }), null);
  for (const nextDate of MARCH) assert.equal(hint(emptyAgenda(), { ...record, nextDate }).date, nextDate);
  // Any day after the record will do, not the day itself, nor a plain session or someone else's.
  for (const date of ['2027-01-11', '2027-03-20', addDays(record.date, 730)]) assert.equal(hint(booked(date)), null);
  for (const date of [record.date, addDays(record.date, 731)]) assert.deepEqual(hint(booked(date)), due);
  // Asked for more than two years on, a booking up to that day counts.
  const far = { date: '2025-01-10', nextDate: '2027-03-12' };
  for (const date of ['2027-02-01', far.nextDate]) assert.equal(hint(booked(date), far), null);
  assert.deepEqual(hint(booked('2027-03-13'), far), due);
  assert.deepEqual(hint(agendaOf([ID, WEEKLY], [NEW, { ...S, kind: 'assessment', studentId: 'stud0002' }])), due);
  assert.deepEqual(hint(ok(mark(booked('2027-03-20'), ID, '2027-03-20', { st: 'cancelled' }))), due);
  assert.deepEqual(hint(pause(booked('2027-03-20'), who, today)), due);
});

test('this and following: a second save after a lost answer corrects the series it made', () => {
  const body = { ...WEEKLY, from: '2027-03-16', newId: NEW, time: '08:00' };
  const a = ok(save(agendaOf([ID, WEEKLY]), ID, body));
  const r = save(a, ID, { ...body, time: '09:00' });
  assert.equal(r.code, null);
  assert.equal(r.notify, S.studentId);
  assert.deepEqual(r.agenda.entries, [a.entries[0], { ...a.entries[1], time: '09:00' }]);
  // Marks made in between are carried.
  const marked = ok(mark(a, NEW, '2027-03-18', { st: 'cancelled' }));
  assert.deepEqual(ok(save(marked, ID, { ...body, time: '09:00' })).entries[1].ex, { '2027-03-18': { st: 'cancelled' } });
  // The past does not change: once the day has gone by, only the same request still answers.
  refused(save(a, ID, { ...body, time: '09:00' }, '2027-03-17'), 'past', a);
});

test('this and following: a newId that is some other entry is refused', () => {
  const body = { ...WEEKLY, from: '2027-03-16', newId: NEW };
  const there = { ...WEEKLY, date: '2027-03-16' };
  for (const other of [{ ...there, studentId: 'stud0002' }, { ...there, kind: 'assessment' }, WEEKLY, { ...S, date: '2027-03-16' }, P]) {
    const a = agendaOf([ID, WEEKLY], [NEW, other]);
    refused(save(a, ID, body), 'bad-id', a);
  }
});

test('this and following: a corrected second save does not list twice a day the old series holds', () => {
  const body = { ...WEEKLY, from: '2027-03-16', newId: NEW, days: [2] };
  const a = ok(save(attended(WEEKLY), ID, body));
  assert.deepEqual(a.entries[1].ex, {});
  const b = ok(save(a, ID, { ...body, days: [2, 4] }));
  assert.deepEqual(b.entries[1].ex, { '2027-03-18': { gone: true } });
  assert.equal(brief(b).filter(o => o[1] === '2027-03-18').length, 1);
});
