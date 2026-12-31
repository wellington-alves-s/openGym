/* HTTP surface for trainer mode: a trainer's students. Spread into server.js's route table only
 * when TRAINER_MODE is on, so with it off these paths answer 404 like any other unknown one.
 *
 * A factory taking server.js's own helpers, the way coach/routes.js does: they are closures over
 * the db and the session secret, and passing them in keeps this module free of a cycle.
 *
 * The `{id}` in the keys is filled in by the dispatcher (trainerStudentKey below), which leaves
 * the raw path segment on req.studentId. Every route goes through trainerGuard, and every route on
 * one student through studentGuard, so another trainer's student, a hostile id and an unknown one
 * all get the same 404. */
import crypto from 'node:crypto';
import { isApprovedTrainer, isPendingTrainer, isStudent, canAccessStudent, detachStudentsOf } from './trainer-access.js';
import { validId, readStudent, listStudents, writeStudent, removeStudent, readRx, writeRx, readProfile, writeProfile, readNotes, writeNotes } from './trainer-store.js';
import { billingRoutes } from './billing-routes.js';
import { cashbookRoutes } from './cashbook-routes.js';
import { agendaRoutes, tellChange } from './agenda-routes.js';
import { changeAgenda } from './agenda-store.js';
import { cutStudent, dropStudent, hasUpcoming, localNow, pauseStudent, resumeStudent } from './agenda.js';
import { dietRoutes } from './diet-routes.js';
import { diaryRoutes } from './diary-routes.js';
import { formRoutes } from './form-routes.js';
import { listForms } from './forms-store.js';
import { statusOf } from './forms.js';
import { assessmentRoutes } from './assessment-routes.js';
import { removeDrafts } from './assessments-store.js';
import { readBillingFile, removeBillingFile } from './billing-store.js';
import { emptyRx, checkBundle, programOf, saveDraft, publishDraft, restoreVersion, rxView, versionOf, currentOf } from './rx.js';
import { createStudentInvite, dropStudentInvites, findStudentInvite, burnStudentInvite } from './student-invite.js';
import { CONSENT_TEXT, sharesOf, projectState, projectionHashes, trainingDigest, messagesOf } from './student-projection.js';

const STUDENT_PATH = /^\/api\/trainer\/students\/([^/]*)(\/invite|\/unlink|\/data|\/notes|\/media\/([0-9a-f]{64})|\/rx(?:\/draft|\/publish|\/restore|\/versions\/(\d{1,9}))?)?$/;
const MODEL_PATH = /^\/api\/trainer\/models\/([^/]+)$/;
const MAX_MODELS = 100;
const MAX_NOTES = 4000;
const JOIN_PATH = /^\/api\/join\/([^/]+)(\/password|\/options|\/verify)?$/;

// The route key for a per-student path, or null. Sets req.studentId to the segment as sent.
export function trainerStudentKey(req, pathname) {
  const m = STUDENT_PATH.exec(pathname);
  if (!m) return null;
  req.studentId = m[1];
  // .../rx/versions/<n>: the number goes on req.rxVersion, the key stays one for every n.
  if (m[4] !== undefined) { req.rxVersion = +m[4]; return `${req.method} /api/trainer/students/{id}/rx/versions/{v}`; }
  // .../media/<hash>: the same, the hash on req.mediaHash.
  if (m[3] !== undefined) { req.mediaHash = m[3]; return `${req.method} /api/trainer/students/{id}/media/{hash}`; }
  return `${req.method} /api/trainer/students/{id}${m[2] || ''}`;
}

// The same for /api/trainer/models/{id}, the id as sent left on req.modelId (validId is the handler's).
export function trainerModelKey(req, pathname) {
  const m = MODEL_PATH.exec(pathname);
  if (!m) return null;
  req.modelId = m[1];
  return `${req.method} /api/trainer/models/{id}`;
}

// The same for /api/join/{code}, the code left on req.joinCode. The key, never the path, is what
// the dispatcher logs, so the code stays out of the logs.
export function joinKey(req, pathname) {
  const m = JOIN_PATH.exec(pathname);
  if (!m) return null;
  req.joinCode = m[1];
  return `${req.method} /api/join/{code}${m[2] || ''}`;
}

// The agenda following what happens to a student: `fn` is one of agenda.js's, given the trainer's "today".
// A damaged agenda never stops the change that called this. → false when it failed.
function followAgenda(DATA, trainerId, studentId, fn) {
  try {
    changeAgenda(DATA, trainerId, agenda => fn(agenda, studentId, localNow(agenda.tz).date));
    return true;
  } catch (e) {   // ids and the code only: the message of a damaged file names its path
    console.error('agenda: could not follow', studentId, 'of', trainerId, e.code || 'damaged file');
    return false;
  }
}

// The one place a link ends: the account loses its trainer, the trainer's invites for it go, and
// the trainer's record says `unlinked`. Used by both sides' unlink routes and by the effects of
// deleting or disabling an account. { db, DATA, saveDb } is server.js's own. The account is only
// touched while it is this trainer's student, and an already unlinked record is left as it is.
// → true when anything changed, so a caller audits only a real unlink.
export function unlinkStudent({ db, DATA, saveDb }, trainerId, studentId) {
  const account = db.users.find(u => u.id === studentId && isStudent(u) && u.trainerId === trainerId);
  if (account) delete account.trainerId;
  const dropped = dropStudentInvites(db, { trainerId, studentId });
  if (account || dropped) saveDb();   // the link is cut first: that is the part that guards the student's data
  followAgenda(DATA, trainerId, studentId, cutStudent);
  // Nobody could read or delete a draft once the link is gone.
  removeDrafts(DATA, studentId, trainerId);
  const rec = readStudent(DATA, trainerId, studentId);
  if (!rec || rec.status === 'unlinked') return !!account || dropped;
  writeStudent(DATA, trainerId, { ...rec, status: 'unlinked', unlinkedAt: Date.now() });
  return true;
}

// A trainer who is deleted or disabled: every student loses the link, every record is closed.
export function detachTrainer(ctx, trainerId) {
  // The detached accounts too: listStudents skips a damaged record, and that student's drafts must go as well.
  const ids = new Set([...detachStudentsOf(ctx.db, trainerId), ...listStudents(ctx.DATA, trainerId).map(r => r.id)]);
  for (const id of ids) unlinkStudent(ctx, trainerId, id);
  dropStudentInvites(ctx.db, { trainerId });
  ctx.saveDb();
}

const NOT_FOUND = { error: 'not found' };   // the dispatcher's own, so a refusal looks like no route

// What a trainer lets a student share; workouts always, the rest by the student's consent.
const SHARES = ['workouts', 'measures', 'photos', 'diet', 'assessments'];
// Only a real `true` is a yes: anything else, a missing consent included, is a no.
const consentOf = c => ({ measures: c?.measures === true, photos: c?.photos === true, diet: c?.diet === true, assessments: c?.assessments === true });
// The version of the consent text that was accepted: from 1 on, never past the current one (which
// would accept every future text). Anything else was not sent.
const textOf = v => (Number.isInteger(v) && v >= 1 ? { text: Math.min(v, CONSENT_TEXT) } : {});

const DAY = 86400000;
const TRAINED_DAYS = 90, MESSAGE_DAYS = 7;
// The UTC date of the link less 12 h: never later than the student's own date of joining.
const linkedDayOf = at => (Number.isFinite(at) ? new Date(at - DAY / 2).toISOString().slice(0, 10) : null);

export function trainerRoutes({
  json, readBody, readSession, db, saveDb, audit, DATA, text,
  PASSWORD_LOGIN, addressPaused, strikeAddress, passwordProblem, policyError, hashPassword, nameTaken,
  putChallenge, takeChallenge, newPasskeyOptions, verifyNewPasskey, openAccount,
  requireAdmin, requireOwner, isAdmin, removeAccount,
  readStateCached, readStateStrict, UNREADABLE, mediaFile, sendMediaFile, billing, sendPush, langOf
}) {
  const ctx = { db, DATA, saveDb };
  // Joined once, and the account has been deleted since: the notes went with it and none are taken.
  const accountGone = r => !!r.linkedAt && !db.users.some(u => u.id === r.id);
  const view = r => ({ id: r.id, name: r.name, status: r.status, phone: r.phone || null, created: r.created, linkedAt: r.linkedAt || null, inactive: r.inactive === true, ...(accountGone(r) ? { gone: true } : {}) });
  // readSession hands back the live db.users record, so the role checks see the current one.
  const trainerGuard = (req, res) => {
    const user = readSession(req);
    if (!user) { json(res, 401, { error: 'not signed in' }); return null; }
    if (isPendingTrainer(user)) { json(res, 403, { error: 'waiting for approval', code: 'trainer-pending' }); return null; }
    if (!isApprovedTrainer(user)) { audit(req, 'trainer.denied', { ok: false, user }); json(res, 404, NOT_FOUND); return null; }
    return user;
  };
  // The record, or null after a 404. validId first: a hostile id never reaches a path.
  // `ownFolder`: the record is enough (unlink, which must work when the account is gone or moved).
  const studentGuard = (req, res, trainer, id, ownFolder) => {
    const rec = validId(id) ? readStudent(DATA, trainer.id, id) : null;
    // Once active, the account has to still be this trainer's too.
    if (rec && rec.id === id && (ownFolder || rec.status !== 'active' || canAccessStudent(db, trainer, id))) return rec;
    audit(req, 'trainer.denied', { ok: false, user: trainer });
    json(res, 404, NOT_FOUND);
    return null;
  };
  // The signed-in student, else 401 or the 404 of a route that is not theirs.
  const studentSession = (req, res) => {
    const user = readSession(req);
    if (!user) { json(res, 401, { error: 'not signed in' }); return null; }
    if (!isStudent(user)) { json(res, 404, NOT_FOUND); return null; }
    return user;
  };
  // The signed-in student and the approved trainer on their record, else null after the answer.
  const studentAndTrainer = (req, res) => {
    const me = studentSession(req, res); if (!me) return null;
    const trainer = db.users.find(u => u.id === me.trainerId);
    if (!isApprovedTrainer(trainer)) { json(res, 404, NOT_FOUND); return null; }
    return { me, trainer };
  };
  // The version of their own plan the student gets ({ v: null } when none), else null after the answer:
  // the published one, or while a billing block is in force the one it froze. An unreadable file throws.
  const studentRx = (req, res) => {
    const g = studentAndTrainer(req, res); if (!g) return null;
    const frozen = billing.frozen(g.trainer.id, g.me.id);
    const rx = readRx(DATA, g.trainer.id, g.me.id);
    const ver = rx && (frozen === undefined ? currentOf(rx) : versionOf(rx, frozen));
    // The app reads { v: null } as "plan withdrawn" and removes it; an error leaves the plan alone.
    if (!ver && typeof frozen === 'number') throw new Error('the frozen plan version is not on file');
    return ver || { v: null };
  };
  // The models routes: the trainer's profile and the model the path names (null after a 404 for an
  // unknown, foreign or hostile id: a trainer only ever reads their own file). Each model has its own
  // _rev; a change reads the file, checks, changes one model and writes it all back with no await between.
  const modelOf = (req, res, trainer, profile) => {
    const m = validId(req.modelId) ? profile.models.find(x => x.id === req.modelId) : null;
    if (!m) { audit(req, 'trainer.denied', { ok: false, user: trainer }); json(res, 404, NOT_FOUND); }
    return m || null;
  };
  // → the trimmed name, else null after the 400.
  const modelName = (res, v) => {
    const name = typeof v === 'string' ? v.trim() : '';
    if (name && name.length <= 40) return name;
    json(res, 400, { error: 'name must be 1 to 40 characters', code: 'bad-name' });
    return null;
  };
  const badBundle = (res, bundle) => {
    const code = checkBundle(bundle);
    if (code) json(res, 400, { error: code.replace(/-/g, ' '), code });
    return !!code;
  };
  // The pending trainer an owner's body names, else null after a 404 or a 400 (approved, not a
  // trainer at all, or an admin: an admin is never rejected or approved from here).
  const pendingTrainer = (body, res) => {
    const u = typeof body.id === 'string' ? db.users.find(x => x.id === body.id) : null;
    if (!u) { json(res, 404, { error: 'no such user' }); return null; }
    if (!isPendingTrainer(u) || isAdmin(u)) { json(res, 400, { error: 'not a pending trainer', code: 'not-pending' }); return null; }
    return u;
  };
  const trainerAndStudent = (req, res, ownFolder) => {
    const trainer = trainerGuard(req, res); if (!trainer) return null;
    const rec = studentGuard(req, res, trainer, req.studentId, ownFolder); if (!rec) return null;
    return { trainer, rec };
  };
  // The notes work on any record, unless its account was deleted.
  const notesGuard = (req, res) => {
    const g = trainerAndStudent(req, res); if (!g) return null;
    if (accountGone(g.rec)) { json(res, 404, NOT_FOUND); return null; }
    return g;
  };
  // The prescription routes work on a student who has joined, and on nobody else.
  const rxGuard = (req, res) => {
    const g = trainerAndStudent(req, res); if (!g) return null;
    if (g.rec.status !== 'active') { json(res, 400, { error: 'this student has not joined', code: 'not-linked' }); return null; }
    return g;
  };
  const rxOf = g => readRx(DATA, g.trainer.id, g.rec.id) || emptyRx();
  // The dates of every published version, and on which weekdays each of its phases trains.
  const calendarOf = (trainerId, studentId) => (readRx(DATA, trainerId, studentId)?.versions || []).map(ver => {
    const { start, phases } = programOf(ver);
    return { at: ver.at, start, phases: phases.map(({ weeks, bundle }) => ({
      weeks, days: Object.entries(bundle?.week || {}).filter(([, ids]) => ids?.length).map(([d]) => +d)
    })) };
  });
  // Questionnaires the student sent this trainer since then. A damaged file empties that student's list only.
  // shortcut: reads every questionnaire file of the student on each load of the trainer's Home; keep an index of
  // what was sent if Home gets slow.
  const sentFormsOf = (trainerId, studentId, since) => {
    try {
      return listForms(DATA, studentId)
        .filter(r => r.trainerId === trainerId && statusOf(r) === 'sent' && r.sentAt >= since)
        .map(({ id, name, sentAt }) => ({ id, name, sentAt }));
    } catch {   // the id only: nothing of the file may reach the log
      console.error('forms: could not read the questionnaires of', studentId);
      return [];
    }
  };
  // The one way a student's document leaves: the projection, under the consent of this very call.
  // null after the 500 for a file that cannot be read, which must never pass for an empty one.
  // shortcut: parses the whole file for each media request; cache by mtime if galleries get slow.
  const copyOf = (res, rec) => {
    const state = readStateStrict(rec.id);
    if (state === UNREADABLE) { console.error('state file unreadable for', rec.id); json(res, 500, { error: 'state unreadable' }); return null; }
    const shares = sharesOf(db.users.find(u => u.id === rec.id)?.consent);
    return { shares, data: projectState(state, shares, linkedDayOf(rec.linkedAt)) };
  };
  // A change to the stored plan: `apply(rx, body, g)` ends in one of rx.js's pure functions. The guard, the
  // read, the _rev check and the write follow each other with no await, so two saves cannot both pass.
  // → { g, body, rx } with what was written, or null after the answer (a stale _rev is a 409 with the current plan).
  const rxChange = async (req, res, apply) => {
    const body = await readBody(req);
    const g = rxGuard(req, res); if (!g) return null;
    const rx = rxOf(g);
    if (!Number.isInteger(body._rev)) { json(res, 400, { error: '_rev must be a whole number', code: 'bad-rev' }); return null; }
    if (body._rev !== rx._rev) { json(res, 409, { error: 'the plan changed elsewhere', code: 'conflict', rx: rxView(rx) }); return null; }
    let next;
    try { next = apply(rx, body, g); }
    catch (e) {
      if (!e.code || e.syscall) throw e;   // a file error (billing.frozen) has a code too
      json(res, e.code === 'no-such-version' ? 404 : 400, { error: e.code.replace(/-/g, ' '), code: e.code });
      return null;
    }
    return { g, body, rx: writeRx(DATA, g.trainer.id, g.rec.id, next) };
  };
  // The code goes back in this one answer and nowhere else (not db.json, not the audit).
  const invite = (req, trainer, rec) => {
    const { code } = createStudentInvite(db, trainer.id, rec.id);
    saveDb();
    audit(req, 'student.invite', { user: trainer, target: rec });
    return code;
  };

  /* ---------- redeeming an invite (public) ----------
     A wrong, used or expired code, a trainer who can no longer take students and a student who
     already has an account all look the same: one 404, one strike against the address. */
  // { inv, trainer, rec } while the code can still make this account, else null. No await inside,
  // so a route asks it again after its own awaits and writes straight after. An `active` record
  // with no account is a join that died between writing the record and saving the account.
  const liveJoin = code => {
    const inv = findStudentInvite(db, code);
    const trainer = inv && db.users.find(u => u.id === inv.trainerId);
    if (!isApprovedTrainer(trainer) || db.users.some(u => u.id === inv.studentId)) return null;
    const rec = readStudent(DATA, trainer.id, inv.studentId);
    return rec && (rec.status === 'invited' || rec.status === 'active') ? { inv, trainer, rec } : null;
  };
  const refuse = (req, res) => { strikeAddress(req, 'join'); json(res, 404, NOT_FOUND); };
  // The first look of every join route: null after a 429 or the 404.
  const openJoin = (req, res) => {
    if (addressPaused(req, res, 'join')) return null;
    const live = liveJoin(req.joinCode);
    if (!live) refuse(req, res);
    return live;
  };
  // A taken name counts against the address too: it also answers for sign-in e-mails (nameTaken).
  const nameRefused = (req, res, name) => {
    if (!nameTaken(name)) return false;
    strikeAddress(req, 'join');
    json(res, 409, { error: 'another profile already signs in with this name', code: 'name-taken' });
    return true;
  };
  const joinName = (body, rec) => text(body.name).trim().slice(0, 40) || rec.name;
  // The student's account, from a live invite checked with no await since. The record goes first:
  // if it cannot be written nothing else has changed and the code still works.
  const join = (req, res, { inv, trainer, rec }, name, consent, { h, passkey } = {}) => {
    const created = new Date().toISOString();
    const user = {
      id: inv.studentId, name, created, ...(h ? { pw: { h, set: created } } : {}),
      role: 'student', trainerId: trainer.id, consent: { ...consentOf(consent), ...textOf(consent?.text), at: created }
    };
    writeStudent(DATA, trainer.id, { ...rec, status: 'active', linkedAt: Date.now() });
    burnStudentInvite(db, inv);
    openAccount(req, res, user, passkey, 'student.join', { target: trainer, msg: passkey ? 'passkey' : 'password' });
  };
  const joinRoutes = {
    'GET /api/join/{code}': async (req, res) => {
      const live = openJoin(req, res); if (!live) return;
      json(res, 200, { trainerName: live.trainer.name, studentName: live.rec.name, shares: SHARES });
    },

    'POST /api/join/{code}/options': async (req, res) => {
      const body = await readBody(req);
      const live = openJoin(req, res); if (!live) return;
      const name = joinName(body, live.rec);
      if (nameRefused(req, res, name)) return;
      const options = await newPasskeyOptions(live.inv.studentId, name);
      // The invite's hash, never the code, ties the challenge to it.
      const cid = putChallenge({ kind: 'join', challenge: options.challenge, name, uid: live.inv.studentId, h: live.inv.h });
      json(res, 200, { cid, options });
    },

    'POST /api/join/{code}/verify': async (req, res) => {
      const body = await readBody(req);
      if (addressPaused(req, res, 'join')) return;
      const c = takeChallenge(text(body.cid));
      if (!c || c.kind !== 'join') return json(res, 400, { error: 'challenge expired, try again', code: 'challenge-expired' });
      const passkey = await verifyNewPasskey(req, res, c, body);
      if (!passkey) return;
      const live = liveJoin(req.joinCode);
      if (!live || live.inv.h !== c.h) return refuse(req, res);
      if (nameRefused(req, res, c.name)) return;
      join(req, res, live, c.name, body.consent, { passkey });
    },

    // Absent, like every password route, while PASSWORD_LOGIN is off.
    ...(PASSWORD_LOGIN ? {
      'POST /api/join/{code}/password': async (req, res) => {
        const body = await readBody(req);
        const first = openJoin(req, res); if (!first) return;
        const name = joinName(body, first.rec);
        const problem = passwordProblem(body.password, name);
        if (problem) return policyError(res, problem);
        if (nameRefused(req, res, name)) return;
        const h = await hashPassword(body.password);
        // The hash took a while: the code may be spent and the name taken by now.
        const live = liveJoin(req.joinCode);
        if (!live || live.inv !== first.inv) return refuse(req, res);
        if (nameRefused(req, res, name)) return;
        join(req, res, live, name, body.consent, { h });
      }
    } : {})
  };

  return {
    ...joinRoutes,
    ...billingRoutes({ json, readBody, audit, db, DATA, billing, trainerGuard, trainerAndStudent, studentAndTrainer, addressPaused, strikeAddress }),
    ...cashbookRoutes({ json, readBody, DATA, trainerGuard }),
    ...agendaRoutes({ json, readBody, DATA, db, trainerGuard, studentAndTrainer, sendPush, langOf }),
    ...dietRoutes({ json, readBody, audit, DATA, trainerGuard, rxGuard, studentAndTrainer, billing }),
    ...diaryRoutes({ json, readBody, audit, DATA, db, studentSession, rxGuard, linkedDayOf }),
    ...formRoutes({ json, readBody, audit, DATA, db, trainerGuard, trainerAndStudent, studentSession, sendPush, langOf }),
    ...assessmentRoutes({ json, readBody, audit, DATA, db, trainerGuard, trainerAndStudent, studentSession, sendPush, langOf }),

    'GET /api/trainer/students': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      json(res, 200, { students: listStudents(DATA, trainer.id).map(view) });
    },

    'POST /api/trainer/students': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const body = await readBody(req);
      const name = text(body.name).trim();
      if (!name || name.length > 40) return json(res, 400, { error: 'name must be 1 to 40 characters', code: 'bad-name' });
      const phone = text(body.phone).trim().slice(0, 30);
      const email = text(body.email).trim().slice(0, 254);
      const rec = writeStudent(DATA, trainer.id, {
        id: crypto.randomBytes(12).toString('base64url'), name, status: 'invited', created: Date.now(),
        ...(phone ? { phone } : {}), ...(email ? { email } : {})
      });
      json(res, 200, { student: view(rec), code: invite(req, trainer, rec) });
    },

    'POST /api/trainer/students/{id}/invite': async (req, res) => {
      const g = trainerAndStudent(req, res); if (!g) return;
      if (g.rec.status !== 'invited') return json(res, 400, { error: 'this student is not waiting for an invite', code: 'not-invited' });
      json(res, 200, { code: invite(req, g.trainer, g.rec) });
    },

    'DELETE /api/trainer/students/{id}': async (req, res) => {
      const g = trainerAndStudent(req, res); if (!g) return;
      // Only a record that never went live is thrown away; one that did is history, unlinked instead.
      if (g.rec.status !== 'invited' && !(g.rec.status === 'unlinked' && !g.rec.linkedAt)) return json(res, 400, { error: 'unlink this student instead', code: 'use-unlink' });
      // Money first: a record with an invoice not cancelled stays, and so does one whose file cannot be read (a throw).
      if (readBillingFile(DATA, g.trainer.id, g.rec.id).invoices.some(x => x.status !== 'cancelled')) return json(res, 400, { error: 'cancel the invoices or mark this student inactive', code: 'has-invoices' });
      removeBillingFile(DATA, g.trainer.id, g.rec.id);
      followAgenda(DATA, g.trainer.id, g.rec.id, dropStudent);
      removeStudent(DATA, g.trainer.id, g.rec.id);
      if (dropStudentInvites(db, { studentId: g.rec.id })) saveDb();
      json(res, 200, { ok: true });
    },

    'POST /api/trainer/students/{id}/unlink': async (req, res) => {
      const g = trainerAndStudent(req, res, true); if (!g) return;
      // Both asked before the link goes: afterwards nothing is ahead and the account is nobody's.
      let ahead = false;
      if (canAccessStudent(db, g.trainer, g.rec.id)) {
        followAgenda(DATA, g.trainer.id, g.rec.id, (agenda, id, today) => { ahead = hasUpcoming(agenda, id, today); return agenda; });
      }
      if (unlinkStudent(ctx, g.trainer.id, g.rec.id)) {
        audit(req, 'student.unlink', { user: g.trainer, target: g.rec });
        if (ahead) tellChange(sendPush, langOf, g.rec.id, g.trainer.name);
      }
      json(res, 200, { ok: true });
    },

    /* ---------- the trainer's own bookkeeping: any record, joined or not ---------- */
    'PUT /api/trainer/students/{id}': async (req, res) => {
      const body = await readBody(req);
      const g = trainerAndStudent(req, res); if (!g) return;
      const { phone, inactive } = body;
      if (phone !== undefined && typeof phone !== 'string') return json(res, 400, { error: 'phone must be text', code: 'bad-phone' });
      if (inactive !== undefined && typeof inactive !== 'boolean') return json(res, 400, { error: 'inactive must be true or false', code: 'bad-inactive' });
      const next = { ...g.rec };
      if (phone !== undefined) next.phone = phone.trim().slice(0, 30) || undefined;   // empty: the key goes
      if (inactive !== undefined) next.inactive = inactive;
      // Billing is settled under the old mark and again under the new one: what fell due while active is
      // billed, a pause is never charged afterwards. A billing file in trouble does not block the record.
      const settle = () => {
        if (inactive === undefined) return;
        try { billing.update(g.trainer.id, g.rec.id); }
        catch (e) { console.error('billing check failed', g.trainer.id, g.rec.id, e.message); }
      };
      settle();
      const saved = writeStudent(DATA, g.trainer.id, next);
      settle();
      // An edit that leaves the mark out, or repeats that they are inactive, moves no pause. "Active" is always
      // followed: it ends a pause that a damaged agenda kept from ending before.
      if (inactive === false || (inactive && !g.rec.inactive)) {
        let ahead = false;
        const followed = followAgenda(DATA, g.trainer.id, g.rec.id, inactive
          ? (agenda, id, today) => { ahead = hasUpcoming(agenda, id, today); return pauseStudent(agenda, id, today); }
          : resumeStudent);
        if (followed && ahead && g.rec.status === 'active' && canAccessStudent(db, g.trainer, g.rec.id)) tellChange(sendPush, langOf, g.rec.id, g.trainer.name);
      }
      json(res, 200, { student: view(saved) });
    },

    // Private to the trainer: no student, admin or export route reads these.
    'GET /api/trainer/students/{id}/notes': async (req, res) => {
      const g = notesGuard(req, res); if (!g) return;
      const { text: notes, _rev } = readNotes(DATA, g.trainer.id, g.rec.id);
      json(res, 200, { text: notes, _rev });
    },

    'PUT /api/trainer/students/{id}/notes': async (req, res) => {
      const body = await readBody(req);
      const g = notesGuard(req, res); if (!g) return;
      if (!Number.isInteger(body._rev)) return json(res, 400, { error: '_rev must be a whole number', code: 'bad-rev' });
      if (typeof body.text !== 'string') return json(res, 400, { error: 'text must be text', code: 'bad-notes' });
      const cur = readNotes(DATA, g.trainer.id, g.rec.id);
      if (body._rev !== cur._rev) return json(res, 409, { error: 'the notes changed elsewhere', code: 'conflict', notes: { text: cur.text, _rev: cur._rev } });
      const { text: notes, _rev } = writeNotes(DATA, g.trainer.id, g.rec.id, body.text.slice(0, MAX_NOTES));
      json(res, 200, { text: notes, _rev });
    },

    // The number the trainer publishes to their students; `phone`, from sign-up, is never sent to one.
    'GET /api/trainer/me': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      json(res, 200, { whatsapp: trainer.whatsapp || null });
    },

    'PUT /api/trainer/me': async (req, res) => {
      const body = await readBody(req);
      const trainer = trainerGuard(req, res); if (!trainer) return;
      if (typeof body.whatsapp !== 'string') return json(res, 400, { error: 'whatsapp must be text', code: 'bad-phone' });
      const whatsapp = body.whatsapp.trim().slice(0, 30);
      if (whatsapp) trainer.whatsapp = whatsapp; else delete trainer.whatsapp;
      saveDb();
      json(res, 200, { whatsapp: whatsapp || null });
    },

    /* ---------- the prescription ----------
       Answers carry rxView, never the version bundles: the stored document can reach several MB. */
    'GET /api/trainer/students/{id}/rx': async (req, res) => {
      const g = rxGuard(req, res); if (!g) return;
      json(res, 200, { rx: rxView(rxOf(g)) });
    },

    'PUT /api/trainer/students/{id}/rx/draft': async (req, res) => {
      // `program` wins; the stage 2a app still sends a bare `bundle`: it replaces the bundle of a one-phase
      // draft (its id, name, weeks and the start stay) and otherwise becomes the one phase p1.
      const fromBundle = (rx, bundle) => {
        const cur = programOf(rx.draft);
        return cur.phases?.length === 1 ? { ...cur, phases: [{ ...cur.phases[0], bundle }] } : programOf({ bundle });
      };
      const done = await rxChange(req, res, (rx, body) => saveDraft(rx, body.program !== undefined ? body.program : body.bundle !== undefined ? fromBundle(rx, body.bundle) : undefined, Date.now())); if (!done) return;
      json(res, 200, { rx: rxView(done.rx) });
    },

    'POST /api/trainer/students/{id}/rx/publish': async (req, res) => {
      const done = await rxChange(req, res, (rx, body, g) => {
        // Settled before the current version changes, so a block that is due freezes the one the student has.
        const keep = billing.frozen(g.trainer.id, g.rec.id);
        return publishDraft(rx, body.note, Date.now(), keep);
      }); if (!done) return;
      audit(req, 'rx.publish', { user: done.g.trainer, target: done.g.rec, msg: `v${done.rx.current}` });
      json(res, 200, { rx: rxView(done.rx), v: done.rx.current });
    },

    'POST /api/trainer/students/{id}/rx/restore': async (req, res) => {
      const done = await rxChange(req, res, (rx, body, g) => {
        if (!Number.isInteger(body.v)) throw Object.assign(new Error('bad-version'), { code: 'bad-version' });
        billing.update(g.trainer.id, g.rec.id);   // as on publish; a restore drops no version
        return restoreVersion(rx, body.v, Date.now());
      }); if (!done) return;
      audit(req, 'rx.restore', { user: done.g.trainer, target: done.g.rec, msg: `v${done.body.v}` });
      json(res, 200, { rx: rxView(done.rx) });
    },

    'GET /api/trainer/students/{id}/rx/versions/{v}': async (req, res) => {
      const g = rxGuard(req, res); if (!g) return;
      const ver = versionOf(rxOf(g), req.rxVersion);
      if (!ver) return json(res, 404, { error: 'no such version', code: 'no-such-version' });
      json(res, 200, { version: ver });
    },

    /* ---------- following a student: read only ---------- */
    'GET /api/trainer/students/{id}/data': async (req, res) => {
      const g = rxGuard(req, res); if (!g) return;
      const copy = copyOf(res, g.rec); if (!copy) return;
      audit(req, 'student.data', { user: g.trainer, target: g.rec });
      json(res, 200, { data: copy.data, shares: copy.shares, linkedAt: g.rec.linkedAt || null, versions: calendarOf(g.trainer.id, g.rec.id) });
    },

    // Only a file the student's projection names, so no consent means no file.
    'GET /api/trainer/students/{id}/media/{hash}': async (req, res) => {
      const g = rxGuard(req, res); if (!g) return;
      const copy = copyOf(res, g.rec); if (!copy) return;
      const f = projectionHashes(copy.data).has(req.mediaHash) && mediaFile(g.rec.id, req.mediaHash);
      if (!f) return json(res, 404, NOT_FOUND);
      await sendMediaFile(res, f, req.mediaHash, { 'Cache-Control': 'no-store' });
    },

    // Days, calendars and recent messages of every active student; the app works out the levels.
    'GET /api/trainer/engagement': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const now = Date.now();
      const since = new Date(now - TRAINED_DAYS * DAY).toISOString().slice(0, 10);
      const active = listStudents(DATA, trainer.id).filter(r => r.status === 'active' && canAccessStudent(db, trainer, r.id));
      json(res, 200, { students: active.map(rec => {
        const state = readStateCached(rec.id);
        // The cache answers null for no file and for a broken one alike.
        const unreadable = !state && readStateStrict(rec.id) === UNREADABLE;
        return {
          id: rec.id, linkedAt: rec.linkedAt || null, ...(unreadable ? { unreadable: true } : {}),
          trained: trainingDigest(state, since),
          versions: calendarOf(trainer.id, rec.id),
          messages: messagesOf(state, linkedDayOf(rec.linkedAt), now - MESSAGE_DAYS * DAY),
          forms: sentFormsOf(trainer.id, rec.id, now - MESSAGE_DAYS * DAY)
        };
      }) });
    },

    /* ---------- models: reusable plans in the trainer's profile ---------- */
    'GET /api/trainer/models': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      json(res, 200, { models: readProfile(DATA, trainer.id).models.map(({ id, name, updated, bundle }) => ({
        id, name, updated, routines: bundle.routines.length, exercises: bundle.routines.reduce((n, r) => n + r.ex.length, 0)
      })) });
    },

    'GET /api/trainer/models/{id}': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const model = modelOf(req, res, trainer, readProfile(DATA, trainer.id)); if (!model) return;
      json(res, 200, { model });
    },

    'POST /api/trainer/models': async (req, res) => {
      const body = await readBody(req);
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const name = modelName(res, body.name); if (!name) return;
      if (badBundle(res, body.bundle)) return;
      const profile = readProfile(DATA, trainer.id);
      if (profile.models.length >= MAX_MODELS) return json(res, 400, { error: 'a trainer keeps up to 100 models', code: 'too-many-models' });
      const model = { id: crypto.randomBytes(12).toString('base64url'), name, updated: Date.now(), _rev: 1, bundle: body.bundle };
      writeProfile(DATA, trainer.id, { ...profile, models: [...profile.models, model] });
      audit(req, 'model.create', { user: trainer, msg: name });
      json(res, 200, { model });
    },

    'PUT /api/trainer/models/{id}': async (req, res) => {
      const body = await readBody(req);
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const profile = readProfile(DATA, trainer.id);
      const old = modelOf(req, res, trainer, profile); if (!old) return;
      if (!Number.isInteger(body._rev)) return json(res, 400, { error: '_rev must be a whole number', code: 'bad-rev' });
      if (body._rev !== old._rev) return json(res, 409, { error: 'the model changed elsewhere', code: 'conflict', model: old });
      if (body.name === undefined && body.bundle === undefined) return json(res, 400, { error: 'send a name, a bundle or both', code: 'bad-model' });
      const model = { ...old, _rev: old._rev + 1, updated: Date.now() };
      if (body.name !== undefined) { model.name = modelName(res, body.name); if (!model.name) return; }
      if (body.bundle !== undefined) { if (badBundle(res, body.bundle)) return; model.bundle = body.bundle; }
      writeProfile(DATA, trainer.id, { ...profile, models: profile.models.map(x => (x === old ? model : x)) });
      audit(req, 'model.update', { user: trainer, msg: model.name });
      json(res, 200, { model });
    },

    'DELETE /api/trainer/models/{id}': async (req, res) => {
      const trainer = trainerGuard(req, res); if (!trainer) return;
      const profile = readProfile(DATA, trainer.id);
      const old = modelOf(req, res, trainer, profile); if (!old) return;
      writeProfile(DATA, trainer.id, { ...profile, models: profile.models.filter(x => x !== old) });
      audit(req, 'model.delete', { user: trainer, msg: old.name });
      json(res, 200, { ok: true });
    },

    /* ---------- the student's side ---------- */
    'GET /api/student/trainer': async (req, res) => {
      const me = studentSession(req, res); if (!me) return;
      const trainer = db.users.find(u => u.id === me.trainerId);
      const ok = isApprovedTrainer(trainer);
      json(res, 200, {
        trainer: ok ? { name: trainer.name, ...(trainer.whatsapp ? { whatsapp: trainer.whatsapp } : {}) } : null,
        since: ok ? readStudent(DATA, trainer.id, me.id)?.linkedAt || null : null,
        consent: { ...consentOf(me.consent), text: me.consent?.text || 0, at: me.consent?.at || null }
      });
    },

    'GET /api/student/rx/rev': async (req, res) => {
      const cur = studentRx(req, res); if (!cur) return;
      json(res, 200, { v: cur.v });
    },

    'GET /api/student/rx': async (req, res) => {
      const cur = studentRx(req, res); if (!cur) return;
      if (cur.v == null) return json(res, 200, { v: null });
      const { v, at, note, program } = cur;
      // The stage 2a app reads `bundle`: a single-phase program still carries it.
      json(res, 200, { v, at, note, program, ...(program.phases.length === 1 ? { bundle: program.phases[0].bundle } : {}) });
    },

    'PUT /api/student/consent': async (req, res) => {
      const me = studentSession(req, res); if (!me) return;
      const body = await readBody(req);
      // An app from before assessments sends no `assessments`: the stored answer stays.
      if (['measures', 'photos', 'diet'].some(k => typeof body[k] !== 'boolean') || (body.assessments !== undefined && typeof body.assessments !== 'boolean')) {
        return json(res, 400, { error: 'measures, photos and diet must each be true or false, and so must assessments when sent', code: 'bad-consent' });
      }
      if (readSession(req) !== me) return json(res, 401, { error: 'not signed in' });
      // An app from before the text had a version sends none: what was accepted stays.
      me.consent = { ...consentOf({ assessments: me.consent?.assessments, ...body }), ...textOf(me.consent?.text), ...textOf(body.text), at: new Date().toISOString() };
      saveDb();
      json(res, 200, { consent: me.consent });
    },

    'POST /api/student/unlink': async (req, res) => {
      const me = studentSession(req, res); if (!me) return;
      const trainerId = me.trainerId;
      if (trainerId && unlinkStudent(ctx, trainerId, me.id)) audit(req, 'student.unlink', { user: me, msg: 'by the student' });
      json(res, 200, { ok: true });
    },

    /* ---------- the owner's side ---------- */
    // Any admin may look; approving, rejecting and switching the mode are the owner's. No e-mail or phone.
    'GET /api/admin/trainers': async (req, res) => {
      if (!requireAdmin(req, res)) return;
      const trainers = db.users.filter(u => u.role === 'trainer').map(u => ({
        id: u.id, name: u.name, status: u.trainerStatus, created: u.created,
        students: listStudents(DATA, u.id).filter(r => r.status !== 'unlinked').length
      }));
      json(res, 200, { trainers });
    },

    'POST /api/admin/trainer/approve': async (req, res) => {
      const owner = requireOwner(req, res); if (!owner) return;
      const u = pendingTrainer(await readBody(req), res); if (!u) return;
      u.trainerStatus = 'approved';
      saveDb();
      audit(req, 'trainer.approve', { user: owner, target: u });
      json(res, 200, { ok: true });
    },

    // The pending account goes the way an admin's delete takes any account, data and all.
    'POST /api/admin/trainer/reject': async (req, res) => {
      const owner = requireOwner(req, res); if (!owner) return;
      const u = pendingTrainer(await readBody(req), res); if (!u) return;
      audit(req, 'trainer.reject', { user: owner, msg: u.name });   // by name: the id means nothing once it is gone
      removeAccount(u);
      json(res, 200, { ok: true });
    },

    // On: any account but a student's becomes an approved trainer, the owner's own included. Off: the
    // role goes and the trainer's students lose the link, as when a trainer is deleted.
    'POST /api/admin/user/trainer': async (req, res) => {
      const owner = requireOwner(req, res); if (!owner) return;
      const body = await readBody(req);
      const u = typeof body.id === 'string' ? db.users.find(x => x.id === body.id) : null;
      if (!u) return json(res, 404, { error: 'no such user' });
      if (typeof body.on !== 'boolean') return json(res, 400, { error: 'on must be true or false' });
      if (body.on && isStudent(u)) return json(res, 400, { error: 'a student cannot be a trainer', code: 'student' });
      if (!body.on && u.role !== 'trainer') return json(res, 400, { error: 'this account is not a trainer', code: 'not-trainer' });
      if (body.on) { u.role = 'trainer'; u.trainerStatus = 'approved'; }
      else { delete u.role; delete u.trainerStatus; delete u.phone; delete u.whatsapp; detachTrainer(ctx, u.id); }
      saveDb();
      audit(req, 'trainer.mode', { user: owner, target: u, msg: body.on ? 'on' : 'off' });
      json(res, 200, { ok: true, id: u.id, role: u.role || null });
    }
  };
}
