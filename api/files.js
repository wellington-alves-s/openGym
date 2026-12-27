/* The files a trainer and a student exchange (PDFs and photos), one folder per student:
 *
 *   DATA_DIR/files/<studentId>/index.json    { files: [entry] }, 0700 directories, 0600 files
 *   DATA_DIR/files/<studentId>/<fileId>      the bytes, named by id, never by what a person typed
 *   DATA_DIR/files/<studentId>/.tmp/<random> uploads in flight
 *
 * A file is announced (id, name, category) and then sent. An entry without `type` is still waiting for
 * its bytes: it is not listed, and expires. Nothing else removes a file but remove() and removeStudent().
 * Only a missing index reads as empty, and it is read and written back with no `await` in between.
 * A file name never goes into an error message: errors reach the log. No routes here. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite, syncDir, syncFile } from './durable.js';
import { MediaError, contentLength, drain, freeBytes, sniffMedia, streamToFile } from './media.js';
import { readStrict, validId } from './trainer-store.js';

const MB = 1024 * 1024;
export const FILE_CATEGORIES = ['diet', 'exam', 'planner', 'other'];
export const LIMITS = { fileBytes: 10 * MB, totalBytes: 200 * MB, count: 300, pendingMs: 3600000, inflight: 2 };

/** 'pdf', 'jpg', 'png', 'webp' or null, from the first bytes alone. */
export function sniffFile(head) {
  if (head.toString('latin1', 0, 5) === '%PDF-') return 'pdf';
  const ext = sniffMedia(head)?.ext;
  return ['jpg', 'png', 'webp'].includes(ext) ? ext : null;
}

const refusal = (status, code, error) => new MediaError(status, code, error ? { error } : {});
const notFound = () => refusal(404, 'not-found', 'no such file');
const overQuota = () => refusal(413, 'files-quota', 'there is no space left for files');
// Lone surrogates do not survive UTF-8, and a bidi control can make a name read as another one.
const goodName = n => typeof n === 'string' && n.trim() !== '' && [...n].length <= 120 && !/[\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069/\\]/u.test(n);
const bytesOf = files => files.reduce((sum, f) => sum + (f.type ? f.size : 0), 0);
function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(p, 0o700); } catch { /* a host filesystem that refuses chmod */ }
}
const namesIn = p => { try { return fs.readdirSync(p); } catch { return []; } };

export function createFileStore({ dir, limits = LIMITS, now = Date.now, minFreeMB = 512, idleMs = 60000 }) {
  const running = new Map();   // studentId -> uploads in flight

  const folder = studentId => {
    if (!validId(studentId)) throw refusal(400, 'bad-id', 'bad id');
    return path.join(dir, studentId);
  };
  const pathOf = (studentId, id) => {
    if (!validId(id)) throw refusal(400, 'bad-id', 'bad id');
    return path.join(folder(studentId), id);
  };
  const live = f => !!f.type || now() - f.at < limits.pendingMs;
  const read = studentId => (validId(studentId)
    ? readStrict(path.join(dir, studentId, 'index.json'), () => ({ files: [] }), v => Array.isArray(v?.files)).files
    : []);
  const write = (studentId, files) => atomicWrite(path.join(folder(studentId), 'index.json'), JSON.stringify({ files: files.filter(live) }), 0o600);

  const list = studentId => read(studentId).filter(f => f.type);
  const get = (studentId, id) => read(studentId).find(f => f.id === id && live(f)) || null;
  // For a request refused with its body unread, so that the answer still arrives (media.js drain).
  const discard = req => drain(req, 2 * limits.fileBytes);

  function announce(studentId, { id, name, category, by, trainerId }) {
    pathOf(studentId, id);
    if (!goodName(name)) throw refusal(400, 'bad-name', 'bad file name');
    if (!FILE_CATEGORIES.includes(category)) throw refusal(400, 'bad-category', 'unknown category');
    const files = read(studentId).filter(live);
    // Without case: on NTFS, macOS or a bind mount from them, ids that differ only in case are one file.
    const have = files.find(f => f.id.toLowerCase() === id.toLowerCase());
    if (have) {
      if (have.id !== id || have.by !== by || have.trainerId !== trainerId || have.name !== name || have.category !== category) {
        throw refusal(409, 'file-taken', 'that id is already in use');
      }
      return { entry: have, existed: true };
    }
    if (files.length >= limits.count) throw refusal(400, 'too-many-files', 'there are too many files');
    const entry = { id, name, category, by, trainerId, at: now() };
    ensureDir(dir);
    ensureDir(folder(studentId));
    write(studentId, [...files, entry]);
    return { entry, existed: false };
  }

  async function receive(studentId, id, req, { still }) {
    let tmp = null, counted = false;
    try {
      const announced = get(studentId, id);
      if (!announced) throw notFound();
      if (announced.type) { discard(req); return { entry: announced, existed: true }; }
      const inflight = running.get(studentId) || 0;
      if (inflight >= limits.inflight) {
        throw new MediaError(429, 'busy', { retryAfter: 5 }, { 'Retry-After': '5' });
      }
      running.set(studentId, inflight + 1);
      counted = true;

      const maxMB = limits.fileBytes / MB;
      const declared = contentLength(req);
      if (declared != null && declared > limits.fileBytes) throw new MediaError(413, 'media-too-large', { maxMB });
      if (declared != null && bytesOf(read(studentId)) + declared > limits.totalBytes) throw overQuota();
      ensureDir(path.join(folder(studentId), '.tmp'));
      if (minFreeMB > 0) {
        const free = freeBytes(folder(studentId));
        if (free != null && free - (declared ?? limits.fileBytes) < minFreeMB * MB) throw refusal(507, 'storage-full');
      }

      tmp = path.join(folder(studentId), '.tmp', crypto.randomBytes(12).toString('hex'));
      const got = await streamToFile(req, tmp, { max: limits.fileBytes, maxMB, idleMs });
      const type = sniffFile(got.head);
      if (!type) throw refusal(415, 'media-type');

      // No await from here on: the permission, the index and the total are judged as they are written.
      if (!still()) throw notFound();
      const files = read(studentId);
      const entry = files.find(f => f.id === id);
      // Removed meanwhile, or removed and announced again by someone else: not the entry these bytes are for.
      if (!entry || entry.by !== announced.by || entry.trainerId !== announced.trainerId) throw notFound();
      if (entry.type) return { entry, existed: true };
      if (bytesOf(files) + got.size > limits.totalBytes) throw overQuota();
      syncFile(tmp);
      const target = pathOf(studentId, id);
      fs.renameSync(tmp, target);
      tmp = target;              // still this request's to delete until the index names it
      syncDir(folder(studentId));
      Object.assign(entry, { type, size: got.size, at: now() });
      write(studentId, files);
      tmp = null;
      return { entry, existed: false };
    } catch (err) {
      if (!err?.clientGone) discard(req);
      throw err;
    } finally {
      if (tmp) { try { fs.unlinkSync(tmp); } catch { /* never created, or already gone */ } }
      if (counted) {
        const left = running.get(studentId) - 1;
        if (left) running.set(studentId, left); else running.delete(studentId);
      }
    }
  }

  return {
    list,
    usage(studentId) {
      const files = list(studentId);
      return { bytes: bytesOf(files), count: files.length };
    },
    get,
    announce,
    receive,
    pathOf,
    remove(studentId, id) {
      const files = read(studentId);
      const rest = files.filter(f => f.id !== id);
      if (rest.length === files.length) return false;
      // The index first: a crash in between leaves unnamed bytes, never an entry without them.
      write(studentId, rest);
      fs.rmSync(pathOf(studentId, id), { force: true });
      return true;
    },
    removeStudent(studentId) {
      if (validId(studentId)) fs.rmSync(path.join(dir, studentId), { recursive: true, force: true });
    },
    /** Boot: nothing is in flight yet, so every temp file is a leftover. */
    cleanTmp() {
      let n = 0;
      for (const studentId of namesIn(dir)) {
        const tmpDir = path.join(dir, studentId, '.tmp');
        for (const name of namesIn(tmpDir)) {
          try { fs.rmSync(path.join(tmpDir, name), { recursive: true, force: true }); n++; }
          catch { /* gone already */ }
        }
      }
      return n;
    },
    discard
  };
}
