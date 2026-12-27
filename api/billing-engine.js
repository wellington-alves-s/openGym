/* The one way a billing file changes: every route and the hourly check go through `update`, so generation,
 * the plan freeze (billing.js, settleFile) and the notices cannot be forgotten by one of them.
 *
 * `update` is synchronous from the read to the write: two calls can never lose each other's change. */
import { clockIn, settleFile } from './billing.js';
import { readSettings, writeSettings, readBillingFile, writeBillingFile, billedStudents, billingTrainers } from './billing-store.js';
import { readStudentStrict, readRxStrict, readDiet } from './trainer-store.js';
import { invoicePush } from './push-messages.js';

export function createBilling({ DATA, trainerActive, sendPush, langOf, now = Date.now }) {
  // Best effort, and never awaited: the file is already written, and a failed send must not fail the request.
  async function push(userId, kind, invoiceId, name) {
    try { await sendPush(userId, invoicePush(langOf(userId), kind, invoiceId, name)); }
    catch (e) { console.error('billing push failed', userId, e.message); }
  }

  // → { file, result }, or { file: null } without a record. `fn` changes the file it is given, synchronously.
  function update(trainerId, studentId, fn) {
    const record = readStudentStrict(DATA, trainerId, studentId);
    if (!record) return { file: null };
    const settings = readSettings(DATA, trainerId);
    const stored = readBillingFile(DATA, trainerId, studentId);
    const { date: today, hour } = clockIn(settings.tz, now());
    const currentVersion = readRxStrict(DATA, trainerId, studentId)?.current ?? null;
    // A diet file that cannot be read fails only an update that leaves a new block in force: one that pays the
    // invoice or lifts the block still goes through.
    let dietError;
    const currentDiet = () => {
      try { return readDiet(DATA, trainerId, studentId)?.current ?? null; }
      catch (e) { dietError = e; return null; }
    };
    const settle = f => settleFile(f, { settings, status: record.status, inactive: record.inactive, currentVersion, currentDiet, today, hour });

    const before = settle(stored);
    const result = fn?.(before.file, { settings, today });
    const after = settle(before.file);
    if (dietError && 'frozen' in after.file.block) throw dietError;
    if (JSON.stringify(after.file) !== JSON.stringify(stored)) writeBillingFile(DATA, trainerId, studentId, after.file);

    for (const { kind, invoice } of [...before.notices, ...after.notices]) {
      // `fn` may have paid or cancelled what the first pass was about to announce.
      if (after.file.invoices.find(x => x.id === invoice.id)?.status === 'open') push(studentId, kind, invoice.id);
    }
    return { file: after.file, result };
  }

  return {
    update,
    reported: (trainerId, invoiceId, studentName) => { push(trainerId, 'reported', invoiceId, studentName); },
    settings: trainerId => readSettings(DATA, trainerId),
    saveSettings: (trainerId, patch) => writeSettings(DATA, trainerId, { ...readSettings(DATA, trainerId), ...patch }),
    // undefined: no block in force; else the plan version served (null: none). It throws when a file cannot be
    // read: that is not "no block", and a route must fail rather than serve the newest plan.
    frozen: (trainerId, studentId) => update(trainerId, studentId).file?.block.frozen,
    // The same for the diet plan. A block from before there was one serves none.
    frozenDiet: (trainerId, studentId) => {
      const block = update(trainerId, studentId).file?.block;
      return block && 'frozen' in block ? block.frozenDiet ?? null : undefined;
    },

    settleAll() {
      for (const trainerId of billingTrainers(DATA)) {
        try {
          if (!trainerActive(trainerId)) continue;
          for (const studentId of billedStudents(DATA, trainerId)) {
            try { update(trainerId, studentId); }
            catch (e) { console.error('billing check failed', trainerId, studentId, e.message); }
          }
        } catch (e) { console.error('billing check failed', trainerId, e.message); }
      }
    },

    // The invoice a payment link names, else null. The caller still checks that the trainer is active.
    find(code) {
      if (typeof code !== 'string' || !code) return null;
      // shortcut: scans every billing file per lookup; index by code if a server holds thousands
      for (const trainerId of billingTrainers(DATA)) {
        for (const studentId of billedStudents(DATA, trainerId)) {
          let file;
          try { file = readBillingFile(DATA, trainerId, studentId); }
          catch (e) { console.error('billing unreadable', trainerId, studentId, e.message); continue; }
          const invoice = file.invoices.find(x => x.code === code);
          if (invoice) return { trainerId, studentId, invoiceId: invoice.id };
        }
      }
      return null;
    }
  };
}
