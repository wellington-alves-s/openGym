/* The food diary's routes: what the student writes and reads back, linked to a trainer or not, and what their
 * trainer reads under consent. Spread into trainer-routes.js's table, so they exist only with TRAINER_MODE on.
 * Health data: nothing of a diary goes to the log or the audit, only that a trainer was served one. */
import { DIARY_LIMITS, checkChange, applyToMonth, applyToFoods, projectDiary } from './diary.js';
import { readDiaryMonth, writeDiaryMonth, readDiaryFoods, writeDiaryFoods, listDiaryMonths } from './diary-store.js';
import { sharesOf } from './student-projection.js';

const STUDENT_PATH = /^\/api\/student\/diary\/(\d{4}-\d{2})$/;
const TRAINER_PATH = /^\/api\/trainer\/students\/([^/]*)\/diary\/(\d{4}-\d{2})$/;

// The route key for a diary path with a parameter, or null; the segments as sent go on `req`.
export function diaryKey(req, pathname) {
  let m = STUDENT_PATH.exec(pathname);
  if (m) { req.diaryMonth = m[1]; return `${req.method} /api/student/diary/{month}`; }
  m = TRAINER_PATH.exec(pathname);
  if (m) { [, req.studentId, req.diaryMonth] = m; return `${req.method} /api/trainer/students/{id}/diary/{month}`; }
  return null;
}

export function diaryRoutes({ json, readBody, audit, DATA, db, studentSession, rxGuard, linkedDayOf }) {
  const refuse = (res, code, status = 400) => json(res, status, { error: code.replace(/-/g, ' '), code });
  const sizeOf = o => Buffer.byteLength(JSON.stringify(o));

  /* One answer per change, in order. Every file the send touches is read before any is written, so a damaged
     one leaves them all alone. No await from the first read to the last write. */
  const applyAll = (studentId, changes) => {
    const now = Date.now(), files = new Map();   // key: the month, or null for the foods
    const results = [];
    for (const change of changes) {
      const bad = checkChange(change, now);
      if (bad) { results.push({ ok: false, code: bad }); continue; }
      const month = ['meal', 'day', 'water'].includes(change.kind) ? change.date.slice(0, 7) : null;
      let file = files.get(month);
      if (!file) {
        const was = month ? readDiaryMonth(DATA, studentId, month) : readDiaryFoods(DATA, studentId);
        files.set(month, file = { was, doc: was, applied: [] });
      }
      try {
        const done = month ? applyToMonth(file.doc, change, now) : applyToFoods(file.doc, change, now);
        file.doc = month ? done.month : done.doc;
        if (!done.stale) file.applied.push(results.length);
        results.push({ ok: true, at: done.at, ...(done.stale ? { stale: true } : {}) });
      } catch (e) {
        if (!e.code || e.syscall) throw e;
        results.push({ ok: false, code: e.code });
      }
    }
    for (const [month, file] of files) {
      if (file.doc === file.was) continue;
      if (!month) writeDiaryFoods(DATA, studentId, file.doc);
      else if (sizeOf(file.doc) <= DIARY_LIMITS.monthBytes) writeDiaryMonth(DATA, studentId, month, file.doc);
      else for (const i of file.applied) results[i] = { ok: false, code: 'month-full' };
    }
    return results;
  };

  return {
    'GET /api/student/diary': async (req, res) => {
      const me = studentSession(req, res); if (!me) return;
      json(res, 200, { months: listDiaryMonths(DATA, me.id), foods: readDiaryFoods(DATA, me.id) });
    },

    'GET /api/student/diary/{month}': async (req, res) => {
      const me = studentSession(req, res); if (!me) return;
      json(res, 200, readDiaryMonth(DATA, me.id, req.diaryMonth));
    },

    'PUT /api/student/diary': async (req, res) => {
      const body = await readBody(req);
      const me = studentSession(req, res); if (!me) return;
      if (sizeOf(body) > DIARY_LIMITS.bytes) return refuse(res, 'too-big', 413);
      const { changes } = body;
      if (!Array.isArray(changes) || changes.length > DIARY_LIMITS.changes) return refuse(res, 'too-many-changes');
      json(res, 200, { results: applyAll(me.id, changes) });
    },

    'GET /api/trainer/students/{id}/diary/{month}': async (req, res) => {
      const g = rxGuard(req, res); if (!g) return;
      const { diet, tracking } = sharesOf(db.users.find(u => u.id === g.rec.id)?.consent);
      if (!diet) return json(res, 200, { shared: false });
      const from = linkedDayOf(g.rec.linkedAt);
      const month = projectDiary(readDiaryMonth(DATA, g.rec.id, req.diaryMonth), from, { tracking });
      audit(req, 'student.diary', { user: g.trainer, target: g.rec });
      json(res, 200, { shared: true, tracking, from, ...month });
    }
  };
}
