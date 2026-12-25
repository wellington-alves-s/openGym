/* The trainer is often the server's owner and admin, so the dashboard must not hand over a
   student's training or body data: that would skip the student's consent. Real server.js in a child. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { boundPort } from './helpers.mjs';

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = crypto.randomBytes(32).toString('hex');
const ADMIN = 'u_adm_1', TRAINER = 'u_tr_1', LINKED = 'u_stu_1', ALONE = 'u_stu_2', PLAIN = 'u_pln_1';
const CREATED = '2026-09-01T00:00:00.000Z';

// Same construction as server.js makeSession(): payload `uid:exp:sv`, HMAC-SHA256 over SECRET.
function cookie(uid) {
  const payload = `${uid}:${Date.now() + 86400000}:0`;
  return { Cookie: `gymsid=${payload}.${crypto.createHmac('sha256', SECRET).update(payload).digest('base64url')}`, 'Content-Type': 'application/json' };
}

// The same document for everyone, with a mark of its owner in every field that holds training data.
const workoutOf = mark => ({ id: 'w1', name: `${mark}-workout`, note: `${mark}-note`, d: '2026-09-18', start: 1, end: 2, entries: [{ id: '0001', sets: [{ w: 10, r: 5, done: true }] }] });
const weighInOf = mark => ({ d: '2026-09-01', w: 83.457, note: `${mark}-weight` });
const stateOf = mark => ({
  _ts: 1700000000000, unit: 'kg',
  workouts: [workoutOf(mark)],
  routines: [{ id: 'r1', name: `${mark}-routine`, emoji: '💪', ex: [{ id: '0001', sets: 3, reps: 10 }] }],
  bodyweight: [weighInOf(mark)],
  measurements: [{ d: '2026-09-01', waist: 80, note: `${mark}-measure` }]
});

async function startServer(t, env = {}, coachLog) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-private-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  const user = (id, extra) => ({ id, name: id, created: CREATED, ...extra });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({
    users: [
      user(ADMIN, { admin: true, owner: true }),
      user(TRAINER, { role: 'trainer', trainerStatus: 'approved' }),
      user(LINKED, { role: 'student', trainerId: TRAINER }),
      user(ALONE, { role: 'student' }),
      user(PLAIN)
    ], creds: [], subs: [], invites: []
  }));
  for (const [uid, mark] of [[LINKED, 'LINKED'], [ALONE, 'ALONE'], [PLAIN, 'PLAIN']])
    fs.writeFileSync(path.join(dataDir, `state-${uid}.json`), JSON.stringify(stateOf(mark)));
  if (coachLog) fs.writeFileSync(path.join(dataDir, 'coach.json'), JSON.stringify({ log: coachLog }));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'http://localhost:8080', RP_ID: 'localhost', TRAINER_MODE: '', PASSWORD_LOGIN: '', ...env }
  });
  let log = '';
  child.stdout.on('data', d => log += d);
  child.stderr.on('data', d => log += d);
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${await boundPort(child, () => log)}`;
  const get = async p => {
    const r = await fetch(base + p, { headers: cookie(ADMIN) });
    const text = await r.text();
    assert.equal(r.status, 200, `${p}: ${text}`);
    return { text, body: JSON.parse(text) };
  };
  // A workout under way, so `live: null` below says something.
  const train = async uid => {
    const r = await fetch(`${base}/api/activity`, { method: 'POST', headers: cookie(uid), body: JSON.stringify({ active: true, name: `${uid}-live`, setsTotal: 3 }) });
    assert.equal(r.status, 200);
  };
  for (const uid of [LINKED, ALONE, PLAIN]) await train(uid);
  return { get };
}

const account = id => ({ id, name: id, created: CREATED, disabled: false, admin: false, owner: false, invitedBy: null });

for (const mode of ['1', '']) {
  test(`the admin list and detail keep a student's data back (TRAINER_MODE=${mode || 'off'})`, async t => {
    const { get } = await startServer(t, { TRAINER_MODE: mode });

    const list = await get('/api/admin/users');
    const row = id => list.body.users.find(u => u.id === id);
    for (const id of [LINKED, ALONE])
      assert.deepEqual(row(id), { ...account(id), private: true, workouts: null, lastWorkout: null, lastSync: 1700000000000, hasPush: false, live: null }, id);
    const { live, ...plain } = row(PLAIN);
    assert.equal(live.name, `${PLAIN}-live`);
    assert.deepEqual(plain, { ...account(PLAIN), workouts: 1, lastWorkout: '2026-09-18', lastSync: 1700000000000, hasPush: false });

    for (const id of [LINKED, ALONE]) {
      const d = await get(`/api/admin/user?id=${id}`);
      assert.deepEqual(d.body, {
        user: { ...account(id), recoveryUntil: null }, private: true,
        unit: 'kg', lastSync: 1700000000000, routines: [], bodyweight: [], workouts: []
      }, id);
    }
    assert.deepEqual((await get(`/api/admin/user?id=${PLAIN}`)).body, {
      user: { ...account(PLAIN), recoveryUntil: null },
      unit: 'kg', lastSync: 1700000000000,
      routines: [{ id: 'r1', name: 'PLAIN-routine', emoji: '💪', count: 1 }],
      bodyweight: [weighInOf('PLAIN')],
      workouts: [workoutOf('PLAIN')]
    });
  });
}

test('no admin GET carries anything a student wrote', async t => {
  const failed = uid => ({ at: CREATED, uid, kind: 'review', trigger: 'manual', outcome: 'failed', errorClass: 'invalid', ms: 1, detail: `${uid}-detail` });
  // A debrief runs after a workout, so whose it was and when would say when they last trained.
  const ready = { at: CREATED, uid: LINKED, kind: 'debrief', trigger: 'auto', outcome: 'ready', errorClass: null, ms: 1, detail: null };
  const { get } = await startServer(t, { TRAINER_MODE: '1' }, [ready, failed(LINKED)]);
  const paths = ['/api/admin/users', `/api/admin/user?id=${LINKED}`, `/api/admin/user?id=${ALONE}`,
    '/api/admin/invites', '/api/admin/audit', '/api/admin/trainers', '/api/admin/coach'];
  for (const p of paths) assert.doesNotMatch((await get(p)).text, /LINKED|ALONE|u_stu_\d-(live|detail)/, p);
  // The failure itself still shows: only its free text, which can quote the plan, is held back.
  const { lastSuccess, lastError } = (await get('/api/admin/coach')).body;
  assert.equal(lastSuccess.uid, null);
  assert.equal(lastError.uid, null);
  assert.equal(lastError.errorClass, 'invalid');
  assert.equal(lastError.detail, null);
});

test("the Coach card keeps another account's failure text", async t => {
  const { get } = await startServer(t, {}, [{ at: CREATED, uid: PLAIN, kind: 'review', outcome: 'failed', errorClass: 'invalid', detail: 'why it failed' }]);
  assert.equal((await get('/api/admin/coach')).body.lastError.detail, 'why it failed');
});
