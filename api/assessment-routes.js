/* The physical assessments' routes: what a trainer records about one student, and the student's own side. Spread
 * into trainer-routes.js's table, so they exist only with TRAINER_MODE on. Every change reads the file, checks and
 * writes with no await between. Health data: no value or note goes to the log, the audit or a notice. The trainer
 * needs an active link and the student's consent, and reaches only their own records: anything else is the 404 of
 * an unknown student. Tests and posture need the newer consent text: without it they are refused, and no record
 * sent to the trainer carries them. The student reads the concluded ones and deletes them with or without a link. */
import crypto from 'node:crypto';
import { ASSESSMENT_LIMITS, contentOf, statusOf, newAssessment, saveAssessment, concludeAssessment, forTrainer, forStudent } from './assessments.js';
import { readAssessment, writeAssessment, removeAssessment, listAssessments } from './assessments-store.js';
import { sharesOf } from './student-projection.js';
import { assessmentPush } from './push-messages.js';

const STUDENT_PATH = /^\/api\/trainer\/students\/([^/]*)\/assessments(?:\/([^/]+)(\/conclude)?)?$/;
const MINE_PATH = /^\/api\/student\/assessments\/([^/]+)$/;
const NOT_FOUND = { error: 'not found' };
const newId = () => crypto.randomBytes(12).toString('base64url');

// The route key for an assessment path with a parameter, or null; the segments as sent go on `req`.
export function assessmentKey(req, pathname) {
  let m = STUDENT_PATH.exec(pathname);
  if (m) {
    req.studentId = m[1];
    req.assessmentId = m[2];
    return `${req.method} /api/trainer/students/{id}/assessments${m[2] ? '/{aid}' : ''}${m[3] || ''}`;
  }
  m = MINE_PATH.exec(pathname);
  if (m) { req.assessmentId = m[1]; return `${req.method} /api/student/assessments/{aid}`; }
  return null;
}

export function assessmentRoutes({ json, readBody, audit, DATA, db, trainerGuard, trainerAndStudent, studentSession, sendPush, langOf }) {
  const refuse = (res, code, field) => json(res, 400, { error: code.replace(/-/g, ' '), code, ...(field ? { field } : {}) });
  const denied = (req, res, trainer) => { audit(req, 'trainer.denied', { ok: false, user: trainer }); json(res, 404, NOT_FOUND); };
  const sharesFor = studentId => sharesOf(db.users.find(u => u.id === studentId)?.consent);
  // Sent at all, even empty or null, is refused without consent: an empty one would erase what is stored.
  const unconsented = (body, physical) => !physical && (body?.tests !== undefined || body?.posture !== undefined);

  // The trainer and a student who has joined (the guard has checked that an active one is still theirs).
  const joined = (req, res) => {
    const g = trainerAndStudent(req, res); if (!g) return null;
    if (g.rec.status === 'active') return g;
    denied(req, res, g.trainer);
    return null;
  };
  // The same, and the student allows it. `physical`: tests and posture too, by the consent of this request.
  const allowed = (req, res) => {
    const g = joined(req, res); if (!g) return null;
    const { assessments, physical } = sharesFor(g.rec.id);
    if (assessments) return { ...g, physical };
    denied(req, res, g.trainer);
    return null;
  };
  // The record the path names if this trainer made it, else null after a 404.
  const recordOf = (req, res, g) => {
    const rec = readAssessment(DATA, g.rec.id, req.assessmentId);
    if (rec && rec.trainerId === g.trainer.id) return rec;
    denied(req, res, g.trainer);
    return null;
  };
  const mineOf = g => listAssessments(DATA, g.rec.id).filter(r => r.trainerId === g.trainer.id);

  // A save or the conclusion: `apply` is one of assessments.js's. The body is read before the guards, so nothing
  // awaits between the read and the write and two of these cannot both pass. null after the answer.
  const change = async (req, res, apply) => {
    const body = await readBody(req);
    const g = allowed(req, res); if (!g) return null;
    const rec = recordOf(req, res, g); if (!rec) return null;
    if (unconsented(body, g.physical)) { refuse(res, 'consent-tests'); return null; }
    if (!Number.isInteger(body?._rev)) { refuse(res, 'bad-rev'); return null; }
    if (body._rev !== rec._rev) { json(res, 409, { error: 'the assessment changed elsewhere', code: 'conflict', assessment: forTrainer(rec, g.physical) }); return null; }
    const content = contentOf(body, Date.now());
    if (content.code) { refuse(res, content.code, content.field); return null; }
    // The others are read only for a new date, so a damaged one does not stop a plain save.
    if (content.date !== rec.date && mineOf(g).some(r => r.date === content.date)) { refuse(res, 'date-taken'); return null; }
    let next;
    try { next = apply(rec, content, Date.now()); }
    catch (e) {
      if (!e.code) throw e;
      refuse(res, e.code);
      return null;
    }
    return { g, rec: writeAssessment(DATA, g.rec.id, next) };
  };

  // Not awaited: a notice that fails never fails what is already saved.
  const notify = studentId =>
    (async () => sendPush(studentId, assessmentPush(langOf(studentId))))()
      .catch(e => console.error('assessments: could not notify', e.message));

  return {
    'GET /api/trainer/students/{id}/assessments': async (req, res) => {
      const g = joined(req, res); if (!g) return;
      const { assessments, physical } = sharesFor(g.rec.id);
      if (!assessments) return json(res, 200, { shared: false });
      const mine = mineOf(g);
      audit(req, 'assessment.read', { user: g.trainer, target: g.rec });
      json(res, 200, { shared: true, assessments: mine.map(r => forTrainer(r, physical)) });
    },

    // One per date: a second one for it opens the first, and writes nothing.
    'POST /api/trainer/students/{id}/assessments': async (req, res) => {
      const body = await readBody(req);
      const g = allowed(req, res); if (!g) return;
      if (unconsented(body, g.physical)) return refuse(res, 'consent-tests');
      const content = contentOf(body, Date.now());
      if (content.code) return refuse(res, content.code, content.field);
      const mine = mineOf(g);
      const same = mine.find(r => r.date === content.date);
      if (same) return json(res, 200, { assessment: forTrainer(same, g.physical), existed: true });
      if (mine.length >= ASSESSMENT_LIMITS.records) return refuse(res, 'too-many-assessments');
      const rec = writeAssessment(DATA, g.rec.id, newAssessment({ id: newId(), trainerId: g.trainer.id }, content, Date.now()));
      audit(req, 'assessment.create', { user: g.trainer, target: g.rec });
      json(res, 200, { assessment: forTrainer(rec, g.physical) });
    },

    'PUT /api/trainer/students/{id}/assessments/{aid}': async (req, res) => {
      const done = await change(req, res, saveAssessment); if (!done) return;
      // A draft saves itself as it is typed; only a correction changes what the student reads.
      if (statusOf(done.rec) === 'done') audit(req, 'assessment.update', { user: done.g.trainer, target: done.g.rec });
      json(res, 200, { assessment: forTrainer(done.rec, done.g.physical) });
    },

    'POST /api/trainer/students/{id}/assessments/{aid}/conclude': async (req, res) => {
      const done = await change(req, res, concludeAssessment); if (!done) return;
      audit(req, 'assessment.conclude', { user: done.g.trainer, target: done.g.rec });
      notify(done.g.rec.id);
      json(res, 200, { assessment: forTrainer(done.rec, done.g.physical) });
    },

    'DELETE /api/trainer/students/{id}/assessments/{aid}': async (req, res) => {
      const g = allowed(req, res); if (!g) return;
      const rec = recordOf(req, res, g); if (!rec) return;
      removeAssessment(DATA, g.rec.id, rec.id);
      audit(req, 'assessment.delete', { user: g.trainer, target: g.rec });
      json(res, 200, { ok: true });
    },

    /* ---------- the student's own ---------- */
    'GET /api/student/assessments': async (req, res) => {
      const me = studentSession(req, res); if (!me) return;
      json(res, 200, { assessments: listAssessments(DATA, me.id).filter(r => statusOf(r) === 'done').map(forStudent) });
    },

    // A draft is not the student's yet. A damaged file cannot be told apart, so it goes unread.
    'DELETE /api/student/assessments/{aid}': async (req, res) => {
      const me = studentSession(req, res); if (!me) return;
      let rec = null;
      try { rec = readAssessment(DATA, me.id, req.assessmentId); }
      catch (e) { if (e.code) throw e; }   // a read error has a code and may pass; a damaged file has none
      if (rec && statusOf(rec) === 'draft') return json(res, 404, NOT_FOUND);
      if (removeAssessment(DATA, me.id, req.assessmentId)) audit(req, 'assessment.delete', { user: me, target: me });
      json(res, 200, { ok: true });
    }
  };
}
