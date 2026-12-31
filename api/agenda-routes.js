/* The routes of the trainer's agenda (agenda.js), and the student's own view of it. Spread into
 * trainer-routes.js's table, so they exist only with TRAINER_MODE on. Nothing of it is audited. No
 * `await` between reading the file and writing it, so two writes cannot lose each other. */
import { AGENDA_LIMITS, addDays, dueHint, dueReminders, listRange, localNow, markDay, paused, removeEntry, saveEntry, secondsLeft, studentItems } from './agenda.js';
import { agendaTrainers, readAgenda, writeAgenda } from './agenda-store.js';
import { listAssessments } from './assessments-store.js';
import { agendaPush } from './push-messages.js';
import { isDate } from './rx.js';
import { sharesOf } from './student-projection.js';
import { canAccessStudent, isApprovedTrainer } from './trainer-access.js';
import { listStudents, readStudent, validId } from './trainer-store.js';

const ITEM_PATH = /^\/api\/trainer\/agenda\/([^/]+)(\/on\/([^/]+))?$/;

// The route key for a path with an id, or null. Sets req.itemId and req.onDate to the segments as sent.
export function agendaKey(req, pathname) {
  const m = ITEM_PATH.exec(pathname);
  if (!m) return null;
  req.itemId = m[1];
  if (!m[2]) return `${req.method} /api/trainer/agenda/{id}`;
  req.onDate = m[3];
  return `${req.method} /api/trainer/agenda/{id}/on/{date}`;
}

// Not awaited: a notice that fails never fails what is saved, nor holds the next one back.
function tell(sendPush, langOf, studentId, kind, trainerName, time, ttl) {
  (async () => sendPush(studentId, agendaPush(langOf(studentId), kind, trainerName, time), undefined, ttl))()
    .catch(e => console.error('agenda: could not notify', e.message));
}

// The one notice of a change.
export const tellChange = (sendPush, langOf, studentId, trainerName) => tell(sendPush, langOf, studentId, 'changed', trainerName);

// The day-before notice, run on a timer (server.js). `reminded` is written before anything is sent, so neither
// a restart nor a failed send repeats it. The record and the account are asked now: a damaged agenda can
// have missed the pause of a student marked inactive.
export function remindAgenda({ DATA, db, sendPush, langOf, now = Date.now() }) {
  for (const trainerId of agendaTrainers(DATA)) {
    const trainer = db.users.find(u => u.id === trainerId);
    if (!isApprovedTrainer(trainer)) continue;
    try {
      const agenda = readAgenda(DATA, trainerId);
      const due = dueReminders(agenda, localNow(agenda.tz, now)).filter(({ studentId }) => {
        const rec = readStudent(DATA, trainerId, studentId);
        return rec?.status === 'active' && rec.inactive !== true && canAccessStudent(db, trainer, studentId);
      });
      if (!due.length) continue;
      // fromEntries and spread keep an id like `__proto__` a key.
      writeAgenda(DATA, trainerId, { ...agenda, reminded: { ...agenda.reminded, ...Object.fromEntries(due.map(d => [d.studentId, d.date])) } });
      // Delivered after midnight, "tomorrow" would be the wrong day.
      for (const { studentId, time } of due) tell(sendPush, langOf, studentId, 'reminder', trainer.name, time, secondsLeft(agenda.tz, now));
    } catch (e) {   // the id and the kind only: the message of a damaged file names its path
      console.error('agenda: could not remind the students of', trainerId, e.code || e.name);
    }
  }
}

export function agendaRoutes({ json, readBody, DATA, db, trainerGuard, studentAndTrainer, sendPush, langOf }) {
  const hidden = res => json(res, 404, { error: 'not found' });
  const refuse = (res, code) => (code === 'not-found' ? hidden(res) : json(res, 400, { error: code.replace(/-/g, ' '), code }));
  const queryOf = req => new URL(req.url, 'http://x').searchParams;

  // → { trainer, id, agenda }, or null after the answer. A hostile id is like an unknown one.
  const open = (req, res) => {
    const trainer = trainerGuard(req, res); if (!trainer) return null;
    if (!validId(req.itemId)) { hidden(res); return null; }
    return { trainer, id: req.itemId, agenda: readAgenda(DATA, trainer.id) };
  };

  // Whether a time may be booked for this student, on `date` when it is a single day: one inside a pause
  // would never be listed. False after the answer.
  const bookable = (res, trainer, agenda, studentId, date) => {
    const rec = readStudent(DATA, trainer.id, studentId);
    // As for the student's page: once active, the account has to still be this trainer's.
    // The id is compared too: a disk that ignores case finds the record under another spelling.
    if (!rec || rec.id !== studentId || (rec.status === 'active' && !canAccessStudent(db, trainer, studentId))) hidden(res);
    else if (rec.status === 'unlinked') refuse(res, 'unlinked');
    else if (rec.inactive === true) refuse(res, 'inactive');
    else if (date && paused(agenda, studentId, date)) refuse(res, 'paused');
    else return true;
    return false;
  };

  // Writes what an edit answered and tells the student.
  const commit = (trainer, agenda, out) => {
    if (out.agenda !== agenda) writeAgenda(DATA, trainer.id, out.agenda);
    const id = out.notify;
    const rec = id && readStudent(DATA, trainer.id, id);
    if (rec?.status !== 'active' || rec.inactive === true || !canAccessStudent(db, trainer, id)) return;
    tellChange(sendPush, langOf, id, trainer.name);
  };

  // The next assessment asked for by the latest one concluded of a student who shares them, in a list.
  // shortcut: reads every assessment file of each sharing student on each load; index nextDate if the agenda gets slow.
  const hintOf = (trainer, agenda, rec, from, to) => {
    if (rec.status !== 'active' || rec.inactive === true || !canAccessStudent(db, trainer, rec.id)) return [];
    if (!sharesOf(db.users.find(u => u.id === rec.id).consent).assessments) return [];
    let last;
    try { last = listAssessments(DATA, rec.id).find(a => a.trainerId === trainer.id && a.concludedAt != null); }
    catch {   // that student's hint only; the error would put the path, with the id, in the log
      console.error('agenda: could not read an assessment');
      return [];
    }
    const hint = last && dueHint(agenda, rec.id, last, from, to);
    return hint ? [hint] : [];
  };

  return {
    'GET /api/trainer/agenda': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const query = queryOf(req);
      const from = query.get('from'), to = query.get('to');
      if (!isDate(from) || !isDate(to)) return refuse(res, 'bad-date');
      if (to < from || to > addDays(from, AGENDA_LIMITS.range - 1)) return refuse(res, 'bad-range');
      const agenda = readAgenda(DATA, trainer.id);
      const students = new Map(listStudents(DATA, trainer.id).map(r => [r.id, r]));
      const named = o => ({ ...o, name: students.get(o.studentId)?.name ?? '' });
      const due = [...students.values()].flatMap(r => hintOf(trainer, agenda, r, from, to));
      json(res, 200, { items: listRange(agenda, from, to).map(named), due: due.map(named) });
    },

    'PUT /api/trainer/agenda/{id}': async (req, res) => {
      const body = await readBody(req);
      const g = open(req, res); if (!g) return;
      const { trainer, id, agenda } = g;
      const today = localNow(body.tz || agenda.tz).date;
      const out = saveEntry(agenda, id, body, today);
      if (out.code) return refuse(res, out.code);
      // After a split the saved one is the new series.
      const saved = (body.from != null && out.agenda.entries.find(e => e.id === body.newId)) || out.agenda.entries.find(e => e.id === id);
      // A change of when, not a retry nor the zone alone, needs a student who can still be booked.
      const { studentId } = agenda.entries.find(e => e.id === id) ?? saved;
      if (out.agenda.entries !== agenda.entries && studentId && !bookable(res, trainer, agenda, studentId, saved.days ? null : saved.date)) return;
      commit(trainer, agenda, out);
      const from = saved.days && saved.date < today ? today : saved.date;
      const clash = listRange(out.agenda, from, addDays(from, AGENDA_LIMITS.range - 1)).some(o => o.id === saved.id && o.clash);
      json(res, 200, { ok: true, clash });
    },

    'PUT /api/trainer/agenda/{id}/on/{date}': async (req, res) => {
      const body = await readBody(req);
      const g = open(req, res); if (!g) return;
      const { trainer, id, agenda } = g;
      const on = req.onDate;
      const out = markDay(agenda, id, on, body, localNow(body.tz || agenda.tz).date);
      if (out.code) return refuse(res, out.code);
      const dayOf = a => a.entries.find(e => e.id === id).ex[on] ?? {};
      const was = dayOf(agenda), is = dayOf(out.agenda), date = is.date ?? on;
      const { studentId } = out.agenda.entries.find(e => e.id === id);
      // `ex` keeps what differs from the series, so a mark that repeats the day as it was moves nothing.
      const moved = ['date', 'time', 'minutes'].some(k => was[k] !== is[k]);
      if (moved && studentId && !bookable(res, trainer, agenda, studentId, date)) return;
      commit(trainer, agenda, out);
      json(res, 200, { ok: true, clash: listRange(out.agenda, date, date).some(o => o.id === id && o.on === on && o.clash) });
    },

    'DELETE /api/trainer/agenda/{id}': async (req, res) => {
      const g = open(req, res); if (!g) return;
      const { trainer, id, agenda } = g;
      const out = removeEntry(agenda, id, queryOf(req).get('from'), localNow(agenda.tz).date);
      if (out.code) return refuse(res, out.code);
      commit(trainer, agenda, out);
      json(res, 200, { ok: true });
    },

    'GET /api/student/agenda': async (req, res) => {
      const g = studentAndTrainer(req, res); if (!g) return;
      const agenda = readAgenda(DATA, g.trainer.id);
      json(res, 200, { trainer: { name: g.trainer.name }, items: studentItems(agenda, g.me.id, localNow(agenda.tz).date) });
    }
  };
}
