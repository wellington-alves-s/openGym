/* The billing routes: what a trainer charges their students, the public payment link and the student's own
 * invoices. Spread into trainer-routes.js's table, so they
 * exist only with TRAINER_MODE on. A student's file changes only through billing.update (billing-engine.js),
 * and no code, amount or description goes to the log or the audit. */
import crypto from 'node:crypto';
import { METHODS, checkInvoice, checkPlan, checkSettings, clockIn, isOverdue, newInvoice, transition } from './billing.js';
import { billedStudents } from './billing-store.js';
import { isDate } from './rx.js';
import { isApprovedTrainer } from './trainer-access.js';
import { listStudents, readStudent } from './trainer-store.js';

const PLAN_PATH = /^\/api\/trainer\/billing\/plans\/([^/]+)$/;
const STUDENT_PATH = /^\/api\/trainer\/students\/([^/]*)\/billing\/(subscription|block|invoices(?:\/([^/]+)(\/confirm|\/deny|\/pay|\/undo|\/cancel)?)?)$/;
const PAY_PATH = /^\/api\/pay\/([^/]+)(\/reported)?$/;

// The route key for a billing path with a parameter, or null; the segments as sent go on `req`. The key,
// never the path, is what the dispatcher logs, so a payment code stays out of the API's own log.
export function billingKey(req, pathname) {
  let m = STUDENT_PATH.exec(pathname);
  if (m) {
    req.studentId = m[1];
    req.invoiceId = m[3];
    return `${req.method} /api/trainer/students/{id}/billing/${m[3] === undefined ? m[2] : 'invoices/{inv}' + (m[4] || '')}`;
  }
  m = PLAN_PATH.exec(pathname);
  if (m) { req.planId = m[1]; return `${req.method} /api/trainer/billing/plans/{id}`; }
  m = PAY_PATH.exec(pathname);
  if (m) { req.payCode = m[1]; return `${req.method} /api/pay/{code}${m[2] || ''}`; }
  return null;
}

const NOT_FOUND = { error: 'not found' };
const MAX_PLANS = 50, MAX_INVOICES = 1000;
const EVENTS = { confirm: 'invoice.paid', pay: 'invoice.paid', deny: 'invoice.reopen', undo: 'invoice.reopen', cancel: 'invoice.cancel' };
// → [status, body], for json() or as what a change refuses with.
const refusal = (status, code) => [status, { error: code.replace(/-/g, ' '), code }];
const isZone = tz => {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
};

export function billingRoutes({ json, readBody, audit, db, DATA, billing, trainerGuard, trainerAndStudent, studentAndTrainer, addressPaused, strikeAddress }) {
  // The zone the app sent is stored before anything works out "today".
  const keepZone = (trainerId, tz) => { if (isZone(tz)) billing.saveSettings(trainerId, { tz }); };
  const view = (rec, file) => ({
    id: rec.id, name: rec.name, status: rec.status, inactive: rec.inactive === true, phone: rec.phone || null,
    ...(rec.linkedAt && !db.users.some(u => u.id === rec.id) ? { gone: true } : {}),
    subscription: file.subscription,
    block: { on: file.block.on === true, paused: 'frozen' in file.block },
    invoices: file.invoices
  });
  const saveSettings = (req, res, trainer, patch) => {
    const settings = billing.saveSettings(trainer.id, patch);
    audit(req, 'billing.settings', { user: trainer });
    json(res, 200, { settings });
  };
  // Throws on a file that cannot be read: a plan nobody can be shown to have left stays.
  const subscribed = (trainerId, planId) => billedStudents(DATA, trainerId)
    .some(id => billing.update(trainerId, id).file?.subscription?.planId === planId);

  // A write on one student. Any record of the trainer's own folder will do, so what a disabled or deleted
  // account owes can still be confirmed or cancelled. → { trainer, rec, body }, or null after the answer.
  const open = async (req, res) => {
    const body = await readBody(req);
    const g = trainerAndStudent(req, res, true); if (!g) return null;
    keepZone(g.trainer.id, body.tz);
    return { ...g, body };
  };
  // The change, then what to answer: what `fn` refused with, else the student as they are now.
  const change = ({ trainer, rec }, fn) => {
    const { file, result } = billing.update(trainer.id, rec.id, fn);
    return !file ? [404, NOT_FOUND] : result || [200, { student: view(rec, file) }];
  };
  const note = (req, { trainer, rec }, ev, invoiceId) => audit(req, ev, { user: trainer, target: rec, msg: invoiceId });
  const indexOf = (file, req) => file.invoices.findIndex(x => x.id === req.invoiceId);

  const move = action => async (req, res) => {
    const g = await open(req, res); if (!g) return;
    // Only 'pay' takes one from the app: a confirmed report was a Pix (billing.js).
    const method = action === 'pay' ? g.body.method : undefined;
    if (action === 'pay' && !METHODS.includes(method)) return json(res, ...refusal(400, 'bad-method'));
    let moved;
    const answer = change(g, (file, { today }) => {
      const i = indexOf(file, req);
      if (i < 0) return [404, NOT_FOUND];
      const done = transition(file.invoices[i], action, today, method);
      if (!done) return [409, { ...refusal(409, 'bad-transition')[1], invoice: file.invoices[i] }];
      file.invoices[i] = done.invoice;
      if (done.changed) moved = done.invoice.id;
    });
    if (moved) note(req, g, EVENTS[action], moved);
    json(res, ...answer);
  };

  // What whoever pays gets to see of an invoice.
  const payable = (x, today) => ({ description: x.description, amount: x.amount, due: x.due, status: x.status, overdue: isOverdue(x, today), paid: x.paid ?? null });

  /* The payment link (public). A wrong code, a cancelled invoice and a trainer who is not approved all look
   * the same: one 404, one strike against the address. `fn(invoices, i, ctx)` may change the invoice or
   * return a refusal. → { hit, invoice }, or null after the answer. */
  const openPay = (req, res, fn) => {
    if (addressPaused(req, res, 'pay')) return null;
    const hit = billing.find(req.payCode);
    const trainer = hit && db.users.find(u => u.id === hit.trainerId);
    let context, refused;
    const file = isApprovedTrainer(trainer) ? billing.update(hit.trainerId, hit.studentId, (f, ctx) => {
      context = ctx;
      const i = f.invoices.findIndex(x => x.id === hit.invoiceId);
      if (f.invoices[i].status !== 'cancelled') refused = fn?.(f.invoices, i, ctx);
    }).file : null;
    const invoice = file?.invoices.find(x => x.id === hit.invoiceId);
    if (!invoice || invoice.status === 'cancelled') { strikeAddress(req, 'pay'); json(res, 404, NOT_FOUND); return null; }
    if (refused) { json(res, ...refused); return null; }
    const { pix } = context.settings;
    json(res, 200, {
      trainerName: trainer.name, ...payable(invoice, context.today), txid: invoice.id,
      pix: pix && { key: pix.key, name: pix.name, city: pix.city }
    });
    return { hit, invoice };
  };

  return {
    'GET /api/pay/{code}': async (req, res) => { openPay(req, res); },

    'POST /api/pay/{code}/reported': async (req, res) => {
      let changed = false;
      const done = openPay(req, res, (invoices, i, { settings, today }) => {
        const moved = transition(invoices[i], 'report', today);
        if (!moved) return refusal(409, 'bad-transition');
        if (moved.changed && !settings.pix) return refusal(400, 'no-pix');
        invoices[i] = moved.invoice;
        changed = moved.changed;
      });
      if (!done || !changed) return;
      const { trainerId, studentId, invoiceId } = done.hit;
      const rec = readStudent(DATA, trainerId, studentId);
      audit(req, 'pay.reported', { target: rec, msg: invoiceId });   // no `user`: anyone with the link can say so
      billing.reported(trainerId, invoiceId, rec.name);
    },

    'GET /api/student/invoices': async (req, res) => {
      const g = studentAndTrainer(req, res); if (!g) return;
      const { file, result } = billing.update(g.trainer.id, g.me.id, (f, ctx) => ctx);
      if (!file) return json(res, 404, NOT_FOUND);
      const { settings, today } = result;
      json(res, 200, {
        invoices: file.invoices.filter(x => x.status !== 'cancelled').map(x => ({ code: x.code, ...payable(x, today) })),
        today, advanceDays: settings.advanceDays, paused: 'frozen' in file.block
      });
    },

    'GET /api/trainer/billing': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const settings = billing.settings(trainer.id);   // damaged: a 500, not every student unreadable
      const students = listStudents(DATA, trainer.id).map(rec => {
        try {
          const { file } = billing.update(trainer.id, rec.id);
          if (file) return view(rec, file);
        } catch (e) { console.error('billing unreadable', trainer.id, rec.id, e.message); }
        return { id: rec.id, name: rec.name, status: rec.status, unreadable: true };
      });
      // A record that cannot be read drops out of listStudents, and its paid invoices would go unnoticed.
      const listed = new Set(students.map(s => s.id));
      for (const id of billedStudents(DATA, trainer.id)) if (!listed.has(id)) students.push({ id, name: '', unreadable: true });
      json(res, 200, { settings, today: clockIn(settings.tz).date, students });
    },

    'PUT /api/trainer/billing/settings': async (req, res) => {
      const body = await readBody(req);
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const { value, code } = checkSettings(body);
      if (code) return json(res, ...refusal(400, code));
      saveSettings(req, res, trainer, { ...(isZone(body.tz) ? { tz: body.tz } : {}), ...value });
    },

    'POST /api/trainer/billing/plans': async (req, res) => {
      const body = await readBody(req);
      const trainer = trainerGuard(req, res); if (!trainer) return;
      keepZone(trainer.id, body.tz);
      const { value, code } = checkPlan(body);
      if (code) return json(res, ...refusal(400, code));
      const { plans } = billing.settings(trainer.id);
      if (plans.length >= MAX_PLANS) return json(res, ...refusal(400, 'too-many-plans'));
      saveSettings(req, res, trainer, { plans: [...plans, { id: crypto.randomBytes(10).toString('hex'), ...value }] });
    },

    'PUT /api/trainer/billing/plans/{id}': async (req, res) => {
      const body = await readBody(req);
      const trainer = trainerGuard(req, res); if (!trainer) return;
      keepZone(trainer.id, body.tz);
      const { plans } = billing.settings(trainer.id);
      if (!plans.some(p => p.id === req.planId)) return json(res, 404, NOT_FOUND);
      const { value, code } = checkPlan(body);
      if (code) return json(res, ...refusal(400, code));
      // A one-off plan has no next date: settling would end every subscription on it.
      if (value.cycle === 'once' && subscribed(trainer.id, req.planId)) return json(res, ...refusal(400, 'plan-in-use'));
      saveSettings(req, res, trainer, { plans: plans.map(p => (p.id === req.planId ? { id: p.id, ...value } : p)) });
    },

    'DELETE /api/trainer/billing/plans/{id}': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const { plans } = billing.settings(trainer.id);
      if (!plans.some(p => p.id === req.planId)) return json(res, 404, NOT_FOUND);
      if (subscribed(trainer.id, req.planId)) return json(res, ...refusal(400, 'plan-in-use'));
      saveSettings(req, res, trainer, { plans: plans.filter(p => p.id !== req.planId) });
    },

    'PUT /api/trainer/students/{id}/billing/subscription': async (req, res) => {
      const g = await open(req, res); if (!g) return;
      const { planId, firstDue } = g.body;
      json(res, ...change(g, (file, { settings, today }) => {
        if (planId === null) { file.subscription = null; return; }
        const plan = settings.plans.find(p => p.id === planId);
        if (!plan || plan.cycle === 'once') return refusal(400, 'bad-plan');
        if (!isDate(firstDue) || firstDue < today) return refusal(400, 'bad-date');
        file.subscription = { planId, day: Number(firstDue.slice(8)), next: firstDue };
      }));
    },

    'PUT /api/trainer/students/{id}/billing/block': async (req, res) => {
      const g = await open(req, res); if (!g) return;
      if (typeof g.body.on !== 'boolean') return json(res, ...refusal(400, 'bad-block'));
      // Only `on`: the version a block in force has frozen stays.
      json(res, ...change(g, file => { file.block.on = g.body.on; }));
    },

    'POST /api/trainer/students/{id}/billing/invoices': async (req, res) => {
      const g = await open(req, res); if (!g) return;
      const planId = g.body.planId ?? null;
      const { value, code } = checkInvoice(g.body);
      if (code) return json(res, ...refusal(400, code));
      let created;
      const answer = change(g, (file, { settings, today }) => {
        if (planId !== null && !settings.plans.some(p => p.id === planId)) return refusal(400, 'bad-plan');
        if (file.invoices.length >= MAX_INVOICES) return refusal(400, 'too-many-invoices');
        const invoice = newInvoice({ ...value, planId }, today);
        file.invoices.push(invoice);
        created = invoice.id;
      });
      if (created) note(req, g, 'invoice.create', created);
      json(res, ...answer);
    },

    'PUT /api/trainer/students/{id}/billing/invoices/{inv}': async (req, res) => {
      const g = await open(req, res); if (!g) return;
      let edited;
      const answer = change(g, file => {
        const i = indexOf(file, req);
        if (i < 0) return [404, NOT_FOUND];
        const old = file.invoices[i];
        if (old.status !== 'open') return refusal(409, 'not-open');
        const { value, code } = checkInvoice(g.body);
        if (code) return refusal(400, code);
        const notified = { ...old.notified };
        if (value.due !== old.due) delete notified.due;   // the new day gets its own notice
        // Files from before the stamp have none: the date it had until now is the cycle it stands for.
        file.invoices[i] = { ...old, ...value, notified, ...(old.planId && { cycle: old.cycle ?? old.due }) };
        edited = old.id;
      });
      if (edited) note(req, g, 'invoice.edit', edited);
      json(res, ...answer);
    },

    'POST /api/trainer/students/{id}/billing/invoices/{inv}/confirm': move('confirm'),
    'POST /api/trainer/students/{id}/billing/invoices/{inv}/deny': move('deny'),
    'POST /api/trainer/students/{id}/billing/invoices/{inv}/pay': move('pay'),
    'POST /api/trainer/students/{id}/billing/invoices/{inv}/undo': move('undo'),
    'POST /api/trainer/students/{id}/billing/invoices/{inv}/cancel': move('cancel')
  };
}
