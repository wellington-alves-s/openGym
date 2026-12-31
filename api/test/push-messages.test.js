import test from 'node:test';
import assert from 'node:assert/strict';
import { agendaPush, dayReminderPush, filePush, invoicePush, restTimerPush, routineEmoji, testPush } from '../push-messages.js';

test('localizes every server-generated notification in pt-BR', () => {
  assert.deepEqual(restTimerPush('pt-BR'), {
    title: 'Descanso terminado 💪',
    body: 'Hora da próxima série.',
    tag: 'rest-timer',
  });
  assert.deepEqual(testPush('pt-BR'), {
    title: 'openGym',
    body: 'Notificação de teste ✅ É assim que os alertas aparecem.',
    tag: 'test',
  });
  assert.deepEqual(dayReminderPush('pt-BR', { name: 'Treino A', emoji: '💪' }), {
    title: '💪 Treino A hoje',
    body: 'Está no seu plano. Bora treinar 💪',
    tag: 'day-reminder',
  });
});

test('keeps the existing English copy as the fallback', () => {
  assert.deepEqual(restTimerPush('fr'), restTimerPush('en'));
  assert.equal(dayReminderPush('unknown', null).title, 'Workout planned today');
  assert.equal(testPush(undefined).body, 'Test notification ✅ This is what alerts look like.');
});

// Routines stopped storing a literal emoji when the glyph picker landed: `emoji` now holds an
// icon key the app renders as an SVG. A notification has no SVG, so before this the reminder
// read "dumbbell Push today" — the key's own name, on the lock screen.
test('renders a routine glyph key as an emoji, never as its name', () => {
  assert.equal(routineEmoji('dumbbell'), '🏋️');
  assert.equal(routineEmoji('figureRun'), '🏃');
  assert.equal(routineEmoji('legs'), '🦵');
  assert.equal(
    dayReminderPush('pt-BR', { name: 'Costas e Bíceps', emoji: 'dumbbell' }).title,
    '🏋️ Costas e Bíceps hoje',
  );
});

test('leaves a literal emoji alone and falls back for anything else', () => {
  assert.equal(routineEmoji('💪'), '💪');
  assert.equal(routineEmoji('🏋️‍♀️'), '🏋️‍♀️');
  // An icon key the picker no longer offers is still ASCII, so it falls back to the default
  // rather than reaching the phone as a word.
  assert.equal(routineEmoji('trophy'), '🏋️');
  assert.equal(routineEmoji(''), '🏋️');
  assert.equal(routineEmoji(undefined), '🏋️');
});

test('invoice notices, in English and pt-BR', () => {
  assert.deepEqual(invoicePush('en', 'new', 'i1'), { title: 'New invoice', body: 'Your trainer sent you an invoice.', tag: 'invoice-new-i1' });
  assert.deepEqual(invoicePush('pt-BR', 'new', 'i1'), { title: 'Nova fatura', body: 'Seu personal enviou uma fatura.', tag: 'invoice-new-i1' });
  assert.deepEqual(invoicePush('en', 'due', 'i1'), { title: 'Invoice due today', body: 'Open openGym to pay with Pix.', tag: 'invoice-due-i1' });
  assert.deepEqual(invoicePush('pt-BR', 'due', 'i1'), { title: 'Fatura vence hoje', body: 'Abra o openGym para pagar com Pix.', tag: 'invoice-due-i1' });
  assert.deepEqual(invoicePush('en', 'reported', 'i1', 'Ana'), { title: 'Payment to confirm', body: 'Ana says they paid.', tag: 'invoice-reported-i1' });
  assert.deepEqual(invoicePush('pt-BR', 'reported', 'i1', 'Ana'), { title: 'Pagamento a confirmar', body: 'Ana disse que pagou.', tag: 'invoice-reported-i1' });
  assert.equal(invoicePush('fr', 'reported', 'i1', 'A$&').body, 'A$& says they paid.');
});

test('filePush says who sent, never what, and names the screen to open', () => {
  assert.deepEqual(filePush('en', 'trainer', 'stud0001'), { title: 'New file', body: 'Your trainer sent you a file.', tag: 'file-stud0001', open: '#/files' });
  assert.deepEqual(filePush('pt', 'student', 'stud0001', 'Ana'), { title: 'Novo arquivo', body: 'Novo arquivo de Ana.', tag: 'file-stud0001', open: '#/students/stud0001/files' });
  assert.equal(filePush('pt-BR', 'trainer', 'stud0001').body, 'Seu personal enviou um arquivo.');
});

test('agendaPush names the trainer and the hour, and keeps a name as written', () => {
  const notice = (body, tag) => ({ title: 'openGym', body, tag, open: '#/agenda' });
  assert.deepEqual(agendaPush('en', 'changed', 'Ana'), notice('Ana changed your schedule', 'agenda'));
  assert.deepEqual(agendaPush('en', 'reminder', 'Ana', '07:00'), notice('Tomorrow at 07:00: you have an appointment with Ana', 'agenda-reminder'));
  assert.deepEqual(agendaPush('pt', 'changed', 'Ana'), notice('Ana alterou a sua agenda', 'agenda'));
  assert.deepEqual(agendaPush('pt-BR', 'reminder', 'Ana', '07:00'), notice('Amanhã às 07:00: você tem um horário com Ana', 'agenda-reminder'));
  assert.equal(agendaPush('fr', 'changed', 'A$& {1}').body, 'A$& {1} changed your schedule');
  assert.equal(agendaPush('en', 'reminder', '{1}$&', '07:00').body, 'Tomorrow at 07:00: you have an appointment with {1}$&');
});
