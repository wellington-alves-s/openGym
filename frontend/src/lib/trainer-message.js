// The message a student leaves the personal trainer on one workout (`w.toTrainer = { text, at }`).
// Apart from the session note, which stays the student's own.
export const MESSAGE_MAX = 500

export const messageOf = w => {
  const text = w?.toTrainer?.text
  return typeof text === 'string' && text.trim() ? text : ''
}

// Changes `rec` in place. `at` moves only when the text does.
export function withMessage(rec, text, now = Date.now()) {
  const value = String(text ?? '').trim().slice(0, MESSAGE_MAX)
  if (!value) delete rec.toTrainer
  else if (value !== messageOf(rec)) rec.toTrainer = { text: value, at: now }
  return rec
}
