/* The diet plan's routes: one student's draft and versions, reusable models and the trainer's own foods, and what
 * the student reads. Spread into trainer-routes.js's table, so they exist only with TRAINER_MODE on, and they answer
 * to the same guards as the prescription. Every change reads the file, checks and writes with no await between.
 * Health data: nothing of a plan goes to the log or the audit. */
import crypto from 'node:crypto';
import { checkFoods, checkPlan, dietVersionOf, dietView, emptyDiet, publishDiet, restoreDiet, saveDietDraft } from './diet.js';
import { validId, readDiet, writeDiet, readDietModels, writeDietModels, readFoods, writeFoods } from './trainer-store.js';

const STUDENT_PATH = /^\/api\/trainer\/students\/([^/]*)\/diet(\/draft|\/publish|\/restore|\/versions\/(\d{1,9}))?$/;
const MODEL_PATH = /^\/api\/trainer\/diet-models\/([^/]+)$/;
const MAX_MODELS = 100;
// checkFoods has no ceiling of its own: the whole document, and the measures of own and table foods together.
const MAX_FOODS_BYTES = 1048576, MAX_MEASURE_KEYS = 1600;
const NOT_FOUND = { error: 'not found' };

// The route key for a diet path with a parameter, or null; the segments as sent go on `req`.
export function dietKey(req, pathname) {
  let m = STUDENT_PATH.exec(pathname);
  if (m) {
    req.studentId = m[1];
    if (m[3] !== undefined) { req.dietVersion = +m[3]; return `${req.method} /api/trainer/students/{id}/diet/versions/{v}`; }
    return `${req.method} /api/trainer/students/{id}/diet${m[2] || ''}`;
  }
  m = MODEL_PATH.exec(pathname);
  if (m) { req.dietModelId = m[1]; return `${req.method} /api/trainer/diet-models/{id}`; }
  return null;
}

export function dietRoutes({ json, readBody, audit, DATA, trainerGuard, rxGuard, studentAndTrainer, billing }) {
  const refuse = (res, code, status = 400) => json(res, status, { error: code.replace(/-/g, ' '), code });
  const dietOf = g => readDiet(DATA, g.trainer.id, g.rec.id) || emptyDiet();

  // As studentRx in trainer-routes.js: the published version, or the one a block froze, else { v: null }. The app
  // erases its copy on { v: null }, so a version that should be there and is not is an error.
  const studentDiet = (req, res) => {
    const g = studentAndTrainer(req, res); if (!g) return null;
    const frozen = billing.frozenDiet(g.trainer.id, g.me.id);
    const diet = readDiet(DATA, g.trainer.id, g.me.id);
    const v = frozen === undefined ? diet?.current ?? null : frozen;
    if (v === null) return { v: null };
    const version = diet && dietVersionOf(diet, v);
    if (!version) throw new Error('the diet version to serve is not on file');
    return version;
  };

  // As rxChange in trainer-routes.js. → { g, body, diet } with what was written, or null after the answer.
  const dietChange = async (req, res, apply) => {
    const body = await readBody(req);
    const g = rxGuard(req, res); if (!g) return null;
    const diet = dietOf(g);
    if (!Number.isInteger(body._rev)) { refuse(res, 'bad-rev'); return null; }
    if (body._rev !== diet._rev) { json(res, 409, { error: 'the plan changed elsewhere', code: 'conflict', diet: dietView(diet) }); return null; }
    let next;
    try { next = apply(diet, body, g); }
    catch (e) {
      if (!e.code || e.syscall) throw e;
      refuse(res, e.code, e.code === 'no-such-version' ? 404 : 400);
      return null;
    }
    return { g, body, diet: writeDiet(DATA, g.trainer.id, g.rec.id, next) };
  };

  // The model the path names, or null after a 404: a trainer only ever reads their own file.
  const modelOf = (req, res, trainer, models) => {
    const m = validId(req.dietModelId) ? models.find(x => x.id === req.dietModelId) : null;
    if (!m) { audit(req, 'trainer.denied', { ok: false, user: trainer }); json(res, 404, NOT_FOUND); }
    return m || null;
  };
  // → the trimmed name, else null after the 400.
  const modelName = (res, v) => {
    const name = typeof v === 'string' ? v.trim() : '';
    if (name && name.length <= 40) return name;
    refuse(res, 'bad-name');
    return null;
  };
  // → the plan as a model keeps it (no validity date), else null after the 400.
  const modelPlan = (res, plan) => {
    const bad = checkPlan(plan);
    if (!bad) return { ...plan, until: null };
    refuse(res, bad);
    return null;
  };

  return {
    'GET /api/trainer/students/{id}/diet': async (req, res) => {
      const g = rxGuard(req, res); if (!g) return;
      json(res, 200, { diet: dietView(dietOf(g)) });
    },

    'PUT /api/trainer/students/{id}/diet/draft': async (req, res) => {
      const done = await dietChange(req, res, (diet, body) => saveDietDraft(diet, body.plan, Date.now())); if (!done) return;
      json(res, 200, { diet: dietView(done.diet) });
    },

    'POST /api/trainer/students/{id}/diet/publish': async (req, res) => {
      const done = await dietChange(req, res, (diet, body, g) => {
        // Settled before the current version changes, so a block that is due freezes the one the student has.
        const keep = billing.frozenDiet(g.trainer.id, g.rec.id);
        return publishDiet(diet, body.note, Date.now(), keep);
      }); if (!done) return;
      audit(req, 'diet.publish', { user: done.g.trainer, target: done.g.rec, msg: `v${done.diet.current}` });
      json(res, 200, { diet: dietView(done.diet), v: done.diet.current });
    },

    'POST /api/trainer/students/{id}/diet/restore': async (req, res) => {
      const done = await dietChange(req, res, (diet, body, g) => {
        if (!Number.isInteger(body.v)) throw Object.assign(new Error('bad-version'), { code: 'bad-version' });
        billing.update(g.trainer.id, g.rec.id);   // as on publish; a restore drops no version
        return restoreDiet(diet, body.v, Date.now());
      }); if (!done) return;
      json(res, 200, { diet: dietView(done.diet) });
    },

    'GET /api/trainer/students/{id}/diet/versions/{v}': async (req, res) => {
      const g = rxGuard(req, res); if (!g) return;
      const version = dietVersionOf(dietOf(g), req.dietVersion);
      if (!version) return refuse(res, 'no-such-version', 404);
      json(res, 200, { version });
    },

    /* ---------- the student's side ---------- */
    'GET /api/student/diet/rev': async (req, res) => {
      const cur = studentDiet(req, res); if (!cur) return;
      json(res, 200, { v: cur.v });
    },

    'GET /api/student/diet': async (req, res) => {
      const cur = studentDiet(req, res); if (cur) json(res, 200, cur);
    },

    /* ---------- models: each with its own _rev ---------- */
    'GET /api/trainer/diet-models': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      json(res, 200, { models: readDietModels(DATA, trainer.id).models.map(({ id, name, updated, plan }) => ({
        id, name, updated, menus: plan.menus.length, meals: plan.menus.reduce((n, m) => n + m.meals.length, 0)
      })) });
    },

    'POST /api/trainer/diet-models': async (req, res) => {
      const body = await readBody(req);
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const name = modelName(res, body.name); if (!name) return;
      const plan = modelPlan(res, body.plan); if (!plan) return;
      const { models } = readDietModels(DATA, trainer.id);
      if (models.length >= MAX_MODELS) return refuse(res, 'too-many-models');
      const model = { id: crypto.randomBytes(12).toString('base64url'), name, updated: Date.now(), _rev: 1, plan };
      writeDietModels(DATA, trainer.id, { models: [...models, model] });
      json(res, 200, { model });
    },

    'GET /api/trainer/diet-models/{id}': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const model = modelOf(req, res, trainer, readDietModels(DATA, trainer.id).models); if (!model) return;
      json(res, 200, { model });
    },

    'PUT /api/trainer/diet-models/{id}': async (req, res) => {
      const body = await readBody(req);
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const { models } = readDietModels(DATA, trainer.id);
      const old = modelOf(req, res, trainer, models); if (!old) return;
      if (!Number.isInteger(body._rev)) return refuse(res, 'bad-rev');
      if (body._rev !== old._rev) return json(res, 409, { error: 'the model changed elsewhere', code: 'conflict', model: old });
      if (body.name === undefined && body.plan === undefined) return refuse(res, 'bad-model');
      const model = { ...old, _rev: old._rev + 1, updated: Date.now() };
      if (body.name !== undefined) { model.name = modelName(res, body.name); if (!model.name) return; }
      if (body.plan !== undefined) { model.plan = modelPlan(res, body.plan); if (!model.plan) return; }
      writeDietModels(DATA, trainer.id, { models: models.map(x => (x === old ? model : x)) });
      json(res, 200, { model });
    },

    'DELETE /api/trainer/diet-models/{id}': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const { models } = readDietModels(DATA, trainer.id);
      const old = modelOf(req, res, trainer, models); if (!old) return;
      writeDietModels(DATA, trainer.id, { models: models.filter(x => x !== old) });
      json(res, 200, { ok: true });
    },

    /* ---------- the trainer's own foods and household measures: one document ---------- */
    'GET /api/trainer/foods': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      json(res, 200, { doc: readFoods(DATA, trainer.id) });
    },

    'PUT /api/trainer/foods': async (req, res) => {
      const { doc } = await readBody(req);
      const trainer = trainerGuard(req, res); if (!trainer) return;
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return refuse(res, 'bad-foods');
      if (!Number.isInteger(doc._rev)) return refuse(res, 'bad-rev');
      const cur = readFoods(DATA, trainer.id);
      if (doc._rev !== cur._rev) return json(res, 409, { error: 'the foods changed elsewhere', code: 'conflict', doc: cur });
      const bad = checkFoods(doc);
      if (bad) return refuse(res, bad);
      if (Object.keys(doc.measures).length > MAX_MEASURE_KEYS) return refuse(res, 'too-many-measures');
      if (Buffer.byteLength(JSON.stringify(doc)) > MAX_FOODS_BYTES) return refuse(res, 'too-big');
      // Only what the document is made of. `measures` is kept as parsed: rebuilding it would lose a "__proto__" key.
      json(res, 200, { doc: writeFoods(DATA, trainer.id, { foods: doc.foods, measures: doc.measures }) });
    }
  };
}
