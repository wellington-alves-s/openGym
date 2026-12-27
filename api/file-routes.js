/* The routes of the files a trainer and a student exchange (files.js). Spread into server.js's table
 * only with TRAINER_MODE on, and not tied to MEDIA_UPLOADS. They sit under /api/media/ because that is
 * the prefix the web container already lets large, unbuffered bodies through on.
 *
 * Whoever may not see a file gets the 404 of a path that does not exist. A file name never reaches the
 * log, the audit or a notification. */
import { MediaError } from './media.js';
import { filePush } from './push-messages.js';
import { canAccessStudent, isApprovedTrainer, isStudent } from './trainer-access.js';
import { validId } from './trainer-store.js';

const FILE_PATH = /^\/api\/media\/files\/([^/]+)(?:\/([^/]+))?$/;
const MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// The route key for a path under files/, or null. Sets req.fileStudent and req.fileId as sent.
export function fileKey(req, pathname) {
  const m = FILE_PATH.exec(pathname);
  if (!m) return null;
  req.fileStudent = m[1];
  req.fileId = m[2];
  return `${req.method} /api/media/files/{student}${m[2] ? '/{id}' : ''}`;
}

// What leaves the server: never `trainerId`.
const view = ({ id, name, category, by, type, size, at }) => ({ id, name, category, by, type, size, at });

export function fileRoutes({ json, readBody, readSession, db, audit, files, sendFile, sendPush, langOf, budget }) {
  const userOf = id => db.users.find(u => u.id === id);
  const notFound = res => json(res, 404, { error: 'not found' });

  // Who is asking, as things are now: { me, role, trainerId }, or null. `trainerId` is the trainer a
  // file sent by this caller is exchanged with; null for a student who has none.
  function accessOf(req) {
    const me = readSession(req);
    if (!me) return null;
    if (me.id === req.fileStudent && isStudent(me)) {
      return { me, role: 'student', trainerId: isApprovedTrainer(userOf(me.trainerId)) ? me.trainerId : null };
    }
    return canAccessStudent(db, me, req.fileStudent) ? { me, role: 'trainer', trainerId: me.id } : null;
  }

  // The access, or null after the answer. A body nobody will read is discarded, so the answer arrives.
  function guard(req, res) {
    const access = validId(req.fileStudent) ? accessOf(req) : null;
    if (access) return access;
    if (req.method === 'PUT') files.discard(req);
    if (!readSession(req)) json(res, 401, { error: 'not signed in' });
    else notFound(res);
    return null;
  }

  // The student sees everything; a trainer only what was exchanged with them.
  const sees = (access, entry) => access.role === 'student' || entry.trainerId === access.trainerId;
  const sent = (access, entry) => entry.by === access.role && entry.trainerId === access.trainerId;
  const notLinked = () => new MediaError(400, 'not-linked', { error: 'there is no trainer to send files to' });

  // The other side hears that a file came, never which.
  async function notify(access, studentId, entry) {
    const to = access.role === 'trainer' ? studentId : entry.trainerId;
    await sendPush(to, filePush(langOf(to), access.role, studentId, access.me.name));
  }

  return {
    'GET /api/media/files/{student}': async (req, res) => {
      const access = guard(req, res); if (!access) return;
      const seen = files.list(req.fileStudent).filter(f => sees(access, f));
      // Totals of what the caller sees, so a trainer learns nothing about files exchanged with another.
      json(res, 200, { files: seen.map(view), bytes: seen.reduce((sum, f) => sum + f.size, 0), count: seen.length });
    },

    'POST /api/media/files/{student}': async (req, res) => {
      const { id, name, category } = await readBody(req);
      const access = guard(req, res); if (!access) return;
      if (!access.trainerId) throw notLinked();
      const { entry } = files.announce(req.fileStudent, { id, name, category, by: access.role, trainerId: access.trainerId });
      json(res, 200, { file: view(entry) });
    },

    'PUT /api/media/files/{student}/{id}': async (req, res) => {
      const access = guard(req, res); if (!access) return;
      const refuse = err => { files.discard(req); throw err; };
      if (!access.trainerId) refuse(notLinked());
      const entry = files.get(req.fileStudent, req.fileId);
      if (!entry || !sent(access, entry)) { files.discard(req); return notFound(res); }
      const wait = budget.take(access.me.id);
      if (wait) refuse(new MediaError(429, 'locked', { retryAfter: wait }, { 'Retry-After': String(wait) }));
      req.allowSlowBody?.();   // a permitted upload within its budget may take the half hour
      // Not just the guard again: a student who unlinked midway still reaches their own folder.
      const still = () => { const now = accessOf(req); return !!now && now.role === access.role && now.trainerId === entry.trainerId; };
      const got = await files.receive(req.fileStudent, req.fileId, req, { still });
      if (got.existed) return json(res, 200, { file: view(got.entry), existed: true });
      audit(req, 'file.add', { user: access.me, target: userOf(req.fileStudent) });
      notify(access, req.fileStudent, got.entry).catch(e => console.error('files: could not notify', e.message));
      json(res, 201, { file: view(got.entry) });
    },

    'GET /api/media/files/{student}/{id}': async (req, res) => {
      const access = guard(req, res); if (!access) return;
      const entry = files.get(req.fileStudent, req.fileId);
      if (!entry?.type || !sees(access, entry)) return notFound(res);
      if (access.role === 'trainer') audit(req, 'file.read', { user: access.me, target: userOf(req.fileStudent) });
      await sendFile(res, { path: files.pathOf(req.fileStudent, entry.id), mime: MIME[entry.type], ext: entry.type }, entry.id, {
        'Content-Disposition': `attachment; filename="${entry.id}.${entry.type}"`, 'Cache-Control': 'no-store'
      });
    },

    // The student deletes anything, a trainer only what they sent. Already gone is a success.
    'DELETE /api/media/files/{student}/{id}': async (req, res) => {
      const access = guard(req, res); if (!access) return;
      const entry = files.get(req.fileStudent, req.fileId);
      if (entry && access.role === 'trainer' && !sent(access, entry)) return notFound(res);
      // An announcement whose bytes never came was not a file, so it is not recorded as one.
      if (entry && files.remove(req.fileStudent, entry.id) && entry.type) {
        audit(req, 'file.delete', { user: access.me, target: userOf(req.fileStudent) });
      }
      json(res, 200, { ok: true });
    }
  };
}
