import { NUDGE_COPY } from './nudge-copy.js';
import { lineIndex } from './nudge.js';

const COPY = {
  en: {
    restTitle: 'Rest over 💪',
    restBody: 'Time for your next set.',
    testBody: 'Test notification ✅ This is what alerts look like.',
    dayFallbackTitle: 'Workout planned today',
    dayRoutineSuffix: 'today',
    dayBody: "It's on your plan. Let's go 💪",
    invoice: {
      new: ['New invoice', 'Your trainer sent you an invoice.'],
      due: ['Invoice due today', 'Open openGym to pay with Pix.'],
      reported: ['Payment to confirm', '{0} says they paid.'],
    },
    file: {
      trainer: ['New file', 'Your trainer sent you a file.'],
      student: ['New file', 'New file from {0}.'],
    },
    form: {
      trainer: 'Your trainer asked you to answer a questionnaire',
      student: '{0} answered a questionnaire',
    },
    assessment: 'Your trainer recorded an assessment',
    agenda: {
      changed: '{0} changed your schedule',
      reminder: 'Tomorrow at {1}: you have an appointment with {0}',
    },
  },
  'pt-BR': {
    restTitle: 'Descanso terminado 💪',
    restBody: 'Hora da próxima série.',
    testBody: 'Notificação de teste ✅ É assim que os alertas aparecem.',
    dayFallbackTitle: 'Treino planejado para hoje',
    dayRoutineSuffix: 'hoje',
    dayBody: 'Está no seu plano. Bora treinar 💪',
    invoice: {
      new: ['Nova fatura', 'Seu personal enviou uma fatura.'],
      due: ['Fatura vence hoje', 'Abra o openGym para pagar com Pix.'],
      reported: ['Pagamento a confirmar', '{0} disse que pagou.'],
    },
    file: {
      trainer: ['Novo arquivo', 'Seu personal enviou um arquivo.'],
      student: ['Novo arquivo', 'Novo arquivo de {0}.'],
    },
    form: {
      trainer: 'Seu personal pediu que você responda um questionário',
      student: '{0} respondeu um questionário',
    },
    assessment: 'Seu personal registrou uma avaliação',
    agenda: {
      changed: '{0} alterou a sua agenda',
      reminder: 'Amanhã às {1}: você tem um horário com {0}',
    },
  },
};

const copyFor = lang => COPY[lang] || COPY.en;

// A routine's `emoji` field held a literal emoji until the glyph redesign; since then it holds
// an icon key ('dumbbell', 'figureRun') that the app renders as an SVG. A push notification has
// no SVG to render, so an unmapped key reaches the phone as its own name — "dumbbell Push
// today". Keys are ASCII and emoji are not, so anything ASCII is looked up here (falling back
// rather than printing a word), and anything else is already an emoji and passes through.
// Mirrors frontend/src/lib/glyphs.js: GLYPHS is the full set the picker offers.
const DEFAULT_EMOJI = '🏋️';
const GLYPH_EMOJI = {
  figureStrength: '🏋️', arm: '💪', abs: '💥', legs: '🦵', pullup: '🧗',
  dumbbell: '🏋️', barbell: '🏋️', kettlebell: '🏋️', plate: '🏋️', machine: '🏋️',
  figureRun: '🏃', bike: '🚴', swim: '🏊', boxing: '🥊', timer: '⏱️',
  stretch: '🤸', moon: '🌙', heart: '❤️', flame: '🔥', bolt: '⚡',
};

export function routineEmoji(value) {
  if (!value) return DEFAULT_EMOJI;
  if (!/^[A-Za-z]+$/.test(value)) return value;
  return GLYPH_EMOJI[value] || DEFAULT_EMOJI;
}

export function restTimerPush(lang) {
  const copy = copyFor(lang);
  return { title: copy.restTitle, body: copy.restBody, tag: 'rest-timer' };
}

export function testPush(lang) {
  return { title: 'openGym', body: copyFor(lang).testBody, tag: 'test' };
}

export function dayReminderPush(lang, routine) {
  const copy = copyFor(lang);
  return {
    title: routine
      ? `${routineEmoji(routine.emoji)} ${routine.name} ${copy.dayRoutineSuffix}`
      : copy.dayFallbackTitle,
    body: copy.dayBody,
    tag: 'day-reminder',
  };
}

// Billing (billing-engine.js): 'new' and 'due' go to the student, 'reported' to the trainer, with the student's name.
// One tag per notice: a push replaces the one shown with the same tag (sw.js).
export function invoicePush(lang, kind, invoiceId, name = '') {
  const [title, body] = copyFor(lang).invoice[kind];
  return { title, body: body.replace('{0}', () => name), tag: `invoice-${kind}-${invoiceId}` };
}

// A file exchanged between trainer and student (file-routes.js). `from` is the side that sent it, `name` the
// student's. Never the file's name: this is shown on a lock screen. European Portuguese reads pt-BR here.
export function filePush(lang, from, studentId, name = '') {
  const [title, body] = copyFor(lang === 'pt' ? 'pt-BR' : lang).file[from];
  return {
    title, body: body.replace('{0}', () => name), tag: `file-${studentId}`,
    open: from === 'trainer' ? '#/files' : `#/students/${studentId}/files`,
  };
}

// A questionnaire asked for or answered (form-routes.js), as filePush above: never the questionnaire's name.
export function formPush(lang, from, studentId, name = '') {
  const body = copyFor(lang === 'pt' ? 'pt-BR' : lang).form[from];
  return {
    title: 'openGym', body: body.replace('{0}', () => name), tag: `form-${studentId}`,
    open: from === 'trainer' ? '#/forms' : `#/students/${studentId}`,
  };
}

// A physical assessment concluded (assessment-routes.js), to the student: nothing of what is in it.
export function assessmentPush(lang) {
  return { title: 'openGym', body: copyFor(lang === 'pt' ? 'pt-BR' : lang).assessment, tag: 'assessment', open: '#/forms' };
}

// The agenda (agenda-routes.js), to the student. `name` is the trainer's; never another student's or a title.
// Both are filled in one pass, so what a name holds stays as written.
export function agendaPush(lang, kind, name, time = '') {
  const body = copyFor(lang === 'pt' ? 'pt-BR' : lang).agenda[kind];
  return {
    title: 'openGym', body: body.replace(/\{([01])\}/g, (_, i) => [name, time][i]),
    tag: kind === 'reminder' ? 'agenda-reminder' : 'agenda', open: '#/agenda',
  };
}

// The missed-workout nudge (nudge.js). Its copy is translated in the frontend packs and generated
// into nudge-copy.js, so every language the app speaks has it — unlike the strings above, which
// predate that and fall back to English. de-CH is de with ß written ss, as in the frontend
// (lib/i18n-core.js DERIVED_LOCALES).
const nudgeCopyFor = lang => {
  if (lang === 'de-CH') {
    const ch = s => s.replace(/ß/g, 'ss');
    return Object.fromEntries(Object.entries(NUDGE_COPY.de).map(([k, c]) => [k, { title: ch(c.title), lines: c.lines.map(ch) }]));
  }
  return NUDGE_COPY[lang] || NUDGE_COPY.en;
};
export function nudgePush(lang, tone, routine, iso) {
  const copy = nudgeCopyFor(lang)[NUDGE_COPY.en[tone] ? tone : 'friendly'];
  const line = copy.lines[lineIndex(iso, copy.lines.length)];
  const name = routine?.name || 'openGym';
  return { title: copy.title, body: line.replace('{0}', () => name), tag: 'nudge' };
}
