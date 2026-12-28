/* The questionnaires' routes: the trainer's templates, the requests made to one student, and the student's own
 * side of them. Spread into trainer-routes.js's table, so they exist only with TRAINER_MODE on. Every change reads
 * the file, checks and writes with no await between. Health data: no name, question or answer goes to the log, the
 * audit or a notice. A cancelled request does not exist for the trainer, so nothing says whether the student had
 * written in it. The student reads and deletes theirs with or without a link; writing needs the one who asked. */
import crypto from 'node:crypto';
import { FORM_LIMITS, modelOf, newRequest, saveDraft, sendAnswers, withdrawAnswers, cancelRequest, countsOf, statusOf, summaryOf } from './forms.js';
import { readFormModels, writeFormModels, readForm, writeForm, removeForm, listForms } from './forms-store.js';
import { formPush } from './push-messages.js';
import { validId } from './trainer-store.js';
import { isApprovedTrainer } from './trainer-access.js';

const MODEL_PATH = /^\/api\/trainer\/form-models\/([^/]+)$/;
const STUDENT_PATH = /^\/api\/trainer\/students\/([^/]*)\/forms(?:\/([^/]+))?$/;
// `export` is no id: the list and the export are plain keys.
const MINE_PATH = /^\/api\/student\/forms\/(?!export(?:\/|$))([^/]+)(\/send|\/withdraw)?$/;
const NOT_FOUND = { error: 'not found' };
const newId = () => crypto.randomBytes(12).toString('base64url');

// The route key for a questionnaire path with a parameter, or null; the segments as sent go on `req`.
export function formKey(req, pathname) {
  let m = STUDENT_PATH.exec(pathname);
  if (m) {
    req.studentId = m[1];
    req.formId = m[2];
    return `${req.method} /api/trainer/students/{id}/forms${m[2] ? '/{fid}' : ''}`;
  }
  m = MODEL_PATH.exec(pathname);
  if (m) { req.formModelId = m[1]; return `${req.method} /api/trainer/form-models/{id}`; }
  m = MINE_PATH.exec(pathname);
  if (m) { req.formId = m[1]; return `${req.method} /api/student/forms/{id}${m[2] || ''}`; }
  return null;
}

export function formRoutes({ json, readBody, audit, DATA, db, trainerGuard, trainerAndStudent, studentSession, sendPush, langOf }) {
  const refuse = (res, code, status = 400) => json(res, status, { error: code.replace(/-/g, ' '), code });
  const denied = (req, res, trainer) => { audit(req, 'trainer.denied', { ok: false, user: trainer }); json(res, 404, NOT_FOUND); };

  // The template with that id, or null after a 404: a trainer only ever reads their own file.
  const ownModel = (req, res, trainer, models, id) => {
    const m = validId(id) ? models.find(x => x.id === id) : null;
    if (!m) denied(req, res, trainer);
    return m || null;
  };

  // The trainer and a student who has joined. Not rxGuard: an ended link is a 404 here.
  const linked = (req, res) => {
    const g = trainerAndStudent(req, res); if (!g) return null;
    if (g.rec.status === 'unlinked') { json(res, 404, NOT_FOUND); return null; }
    if (g.rec.status !== 'active') { refuse(res, 'not-linked'); return null; }
    return g;
  };

  // The request the path names if this trainer made it and did not cancel it, else null after a 404.
  const requestOf = (req, res, g) => {
    const rec = readForm(DATA, g.rec.id, req.formId);
    if (rec && rec.trainerId === g.trainer.id && statusOf(rec) !== 'cancelled') return rec;
    denied(req, res, g.trainer);
    return null;
  };

  // Not awaited: a notice that fails never fails what is already saved.
  const notify = (to, from, studentId, name) =>
    (async () => sendPush(to, formPush(langOf(to), from, studentId, name)))()
      .catch(e => console.error('forms: could not notify', e.message));

  // The trainer who made this request, while still the student's and approved; else null.
  const askerOf = (me, rec) => (rec.trainerId === me.trainerId
    ? db.users.find(u => u.id === me.trainerId && isApprovedTrainer(u)) || null
    : null);

  // The signed-in student and their own request, else null after the answer. A record that is gone is a 404:
  // nothing below ever creates it again.
  const own = (req, res) => {
    const me = studentSession(req, res); if (!me) return null;
    const rec = readForm(DATA, me.id, req.formId);
    if (!rec) { json(res, 404, NOT_FOUND); return null; }
    return { me, rec };
  };
  const full = rec => ({ ...summaryOf(rec), questions: rec.questions, answers: rec.answers });

  // Writes what `apply`, one of forms.js's pure functions, makes of the request. null after the answer.
  const change = (req, res, apply) => {
    const g = own(req, res); if (!g) return null;
    if (!askerOf(g.me, g.rec)) { refuse(res, 'not-linked'); return null; }
    let next;
    try { next = apply(g.rec); }
    catch (e) {
      if (!e.code) throw e;
      refuse(res, e.code);
      return null;
    }
    return { me: g.me, form: writeForm(DATA, g.me.id, next) };
  };

  return {
    'GET /api/trainer/form-models': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      json(res, 200, { models: readFormModels(DATA, trainer.id).models.map(({ id, name, updated, questions }) => ({
        id, name, updated, questions: questions.length
      })) });
    },

    'POST /api/trainer/form-models': async (req, res) => {
      const body = await readBody(req);
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const checked = modelOf(body);
      if (checked.code) return refuse(res, checked.code);
      const { models } = readFormModels(DATA, trainer.id);
      if (models.length >= FORM_LIMITS.models) return refuse(res, 'too-many-models');
      const model = { id: newId(), name: checked.name, updated: Date.now(), _rev: 1, questions: checked.questions };
      writeFormModels(DATA, trainer.id, { models: [...models, model] });
      audit(req, 'form-model.create', { user: trainer });
      json(res, 200, { model });
    },

    'GET /api/trainer/form-models/{id}': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const model = ownModel(req, res, trainer, readFormModels(DATA, trainer.id).models, req.formModelId); if (!model) return;
      json(res, 200, { model });
    },

    'PUT /api/trainer/form-models/{id}': async (req, res) => {
      const body = await readBody(req);
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const { models } = readFormModels(DATA, trainer.id);
      const old = ownModel(req, res, trainer, models, req.formModelId); if (!old) return;
      if (!Number.isInteger(body._rev)) return refuse(res, 'bad-rev');
      if (body._rev !== old._rev) return json(res, 409, { error: 'the model changed elsewhere', code: 'conflict', model: old });
      if (body.name === undefined && body.questions === undefined) return refuse(res, 'bad-model');
      const checked = modelOf({
        name: body.name === undefined ? old.name : body.name,
        questions: body.questions === undefined ? old.questions : body.questions
      });
      if (checked.code) return refuse(res, checked.code);
      const model = { ...old, ...checked, _rev: old._rev + 1, updated: Date.now() };
      writeFormModels(DATA, trainer.id, { models: models.map(x => (x === old ? model : x)) });
      audit(req, 'form-model.update', { user: trainer });
      json(res, 200, { model });
    },

    'DELETE /api/trainer/form-models/{id}': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const { models } = readFormModels(DATA, trainer.id);
      const old = ownModel(req, res, trainer, models, req.formModelId); if (!old) return;
      writeFormModels(DATA, trainer.id, { models: models.filter(x => x !== old) });
      audit(req, 'form-model.delete', { user: trainer });
      json(res, 200, { ok: true });
    },

    /* ---------- one student's requests ---------- */
    'GET /api/trainer/students/{id}/forms': async (req, res) => {
      const g = linked(req, res); if (!g) return;
      const mine = listForms(DATA, g.rec.id).filter(r => r.trainerId === g.trainer.id && statusOf(r) !== 'cancelled');
      json(res, 200, { forms: mine.map(summaryOf) });
    },

    'POST /api/trainer/students/{id}/forms': async (req, res) => {
      const body = await readBody(req);
      const g = linked(req, res); if (!g) return;
      const model = ownModel(req, res, g.trainer, readFormModels(DATA, g.trainer.id).models, body.model); if (!model) return;
      const { pending, total } = countsOf(listForms(DATA, g.rec.id), g.trainer.id);
      if (pending >= FORM_LIMITS.pending) return refuse(res, 'too-many-pending');
      if (total >= FORM_LIMITS.records) return refuse(res, 'too-many-forms');
      const form = writeForm(DATA, g.rec.id, newRequest({ id: newId(), trainerId: g.trainer.id, name: model.name, questions: model.questions }, Date.now()));
      audit(req, 'form.ask', { user: g.trainer, target: g.rec });
      notify(g.rec.id, 'trainer', g.rec.id);
      json(res, 200, { form: summaryOf(form) });
    },

    // Answers leave only once sent: a draft, withdrawn answers included, is the student's alone.
    'GET /api/trainer/students/{id}/forms/{fid}': async (req, res) => {
      const g = linked(req, res); if (!g) return;
      const rec = requestOf(req, res, g); if (!rec) return;
      if (statusOf(rec) !== 'sent') return json(res, 404, NOT_FOUND);
      audit(req, 'form.read', { user: g.trainer, target: g.rec });
      json(res, 200, { form: full(rec) });
    },

    'DELETE /api/trainer/students/{id}/forms/{fid}': async (req, res) => {
      const g = linked(req, res); if (!g) return;
      const rec = requestOf(req, res, g); if (!rec) return;
      if (statusOf(rec) === 'sent') return refuse(res, 'already-sent');
      const kept = cancelRequest(rec, Date.now());
      if (kept) writeForm(DATA, g.rec.id, kept);
      else removeForm(DATA, g.rec.id, rec.id);
      audit(req, 'form.cancel', { user: g.trainer, target: g.rec });
      json(res, 200, { ok: true });
    },

    /* ---------- the student's own ---------- */
    'GET /api/student/forms': async (req, res) => {
      const me = studentSession(req, res); if (!me) return;
      json(res, 200, { forms: listForms(DATA, me.id).map(r => ({ ...summaryOf(r), linked: !!askerOf(me, r) })) });
    },

    'GET /api/student/forms/export': async (req, res) => {
      const me = studentSession(req, res); if (!me) return;
      json(res, 200, { forms: listForms(DATA, me.id).map(full) });
    },

    'GET /api/student/forms/{id}': async (req, res) => {
      const g = own(req, res); if (!g) return;
      json(res, 200, { form: full(g.rec), trainerName: askerOf(g.me, g.rec)?.name ?? null });
    },

    'PUT /api/student/forms/{id}': async (req, res) => {
      const body = await readBody(req);
      if (!change(req, res, rec => saveDraft(rec, body.answers))) return;
      json(res, 200, { ok: true });
    },

    // Never read first, so a damaged file can be deleted too.
    'DELETE /api/student/forms/{id}': async (req, res) => {
      const me = studentSession(req, res); if (!me) return;
      if (removeForm(DATA, me.id, req.formId)) audit(req, 'form.delete', { user: me, target: me });
      json(res, 200, { ok: true });
    },

    'POST /api/student/forms/{id}/send': async (req, res) => {
      const body = await readBody(req);
      const done = change(req, res, rec => sendAnswers(rec, body.answers, body.consent, Date.now())); if (!done) return;
      audit(req, 'form.send', { user: done.me, target: done.me });
      notify(done.form.trainerId, 'student', done.me.id, done.me.name);
      json(res, 200, { form: summaryOf(done.form) });
    },

    'POST /api/student/forms/{id}/withdraw': async (req, res) => {
      const done = change(req, res, rec => withdrawAnswers(rec, Date.now())); if (!done) return;
      audit(req, 'form.withdraw', { user: done.me, target: done.me });
      json(res, 200, { form: summaryOf(done.form) });
    }
  };
}
