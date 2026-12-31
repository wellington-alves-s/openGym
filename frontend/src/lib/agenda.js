// The trainer's agenda on the app: week maths and the words for it. The repetition of a series is
// worked out on the server; these take the occurrences it answers, and only the form looks ahead (firstDate).
import { isoOf, startOfWeek } from './format.js'
import { addDays } from './program.js'
import { t } from './i18n.js'

export function weekDays(date, weekStart) {
  const first = isoOf(startOfWeek(date, weekStart))
  return Array.from({ length: 7 }, (_, i) => addDays(first, i))
}

const two = n => String(n).padStart(2, '0')
// Zero-padded, and '24:00' at midnight, so that ends compare as strings.
export function endTime(time, minutes) {
  const total = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + minutes
  return two(Math.floor(total / 60)) + ':' + two(total % 60)
}

// For reading: midnight is 00:00.
export const timeSpan = (time, minutes) => `${time}–${endTime(time, minutes).replace('24:00', '00:00')}`

/** The first day a series from `start` on these weekdays has, as firstDay in api/agenda.js gives it, or null.
    shortcut: a day the server hides (a past pause of the student) is not known here; ask it if that misleads. */
export function firstDate(start, days, until) {
  if (start.length !== 10 || start < '2000-01-01') return null   // emptied, or a year half typed
  const first = [0, 1, 2, 3, 4, 5, 6].map(n => addDays(start, n)).find(d => days.includes(new Date(d).getUTCDay()))
  return first && !(until && first > until) ? first : null
}

export const byDay = (items, days) => days.map(date => ({
  date, items: items.filter(x => x.date === date).sort((a, b) => a.time.localeCompare(b.time)),
}))

export function nextUp(items, now) {
  const left = x => !x.cancelled && (x.date > now.date || (x.date === now.date && endTime(x.time, x.minutes) > now.hhmm))
  return items.filter(left).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0] || null
}

export const KINDS = { session: () => t('In-person session'), assessment: () => t('Assessment'), personal: () => t('Personal commitment') }
export const MARKS = { done: () => t('Attended'), missed: () => t('Missed'), cancelled: () => t('Called off') }
export const itemName = item => item.title || item.name || t('A student')

// Sent again it would only be refused again.
const stale = () => t('This appointment was already saved or changed. Open it again from the agenda.')
const REFUSALS = {
  'bad-title': () => t('Enter a title'),
  'bad-student': () => t('Choose a student'),
  'bad-date': () => t('Choose a valid date'),
  'bad-time': () => t('Choose a start time'),
  'bad-minutes': () => t('Choose 15 to 480 minutes, ending by midnight.'),
  'bad-days': () => t('Choose at least one weekday'),
  'bad-until': () => t('Choose an end date with at least one of these days before it.'),
  'too-many': () => t('The agenda is full.'),
  inactive: () => t('This student is inactive. Reactivate them to book or move a time.'),
  paused: () => t('This student was inactive on that day. Choose another date.'),
  unlinked: () => t('This student is no longer linked to you.'),
  past: () => t('The past cannot be changed this way.'),
  future: () => t('This day has not come yet.'),
  series: stale, fixed: stale, 'bad-from': stale, 'bad-id': stale,
}
// Never the server's English, which for these is only the code with spaces.
export const agendaError = e => REFUSALS[e?.data?.code]?.() || (e?.status === 404 && stale()) || t('Could not save. Try again.')
