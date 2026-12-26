// How engaged a trainer's student is. Pure: `today` is always a parameter and every day is a
// 'YYYY-MM-DD' of the local calendar. The server sends only days and calendars; the level is worked out here.
import { isoOf, weekDayOffset } from './format.js'
import { addDays, phaseAt } from './program.js'

export const ENGAGEMENT = { windowDays: 28, blockDays: 7, lapsedDays: 30, riskDays: 14, returnedDays: 14, newLinkDays: 14, newPlanDays: 7, engaged: 0.8, atRisk: 0.4 }
export const LEVELS = ['lapsed', 'risk', 'returned', 'wavering', 'engaged', 'new', 'noplan']

const utcNoon = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d, 12) }
const daysBetween = (from, to) => Math.round((utcNoon(to) - utcNoon(from)) / 86400000)
const weekday = iso => new Date(utcNoon(iso)).getUTCDay()
const later = (a, b) => (a > b ? a : b)

/** The server's versions by the local day each was published, the later one of a day last. */
export function calendarOf(versions) {
  return [...(versions || [])]
    .sort((a, b) => a.at - b.at)
    .map(({ at, start, phases }) => ({ day: isoOf(new Date(at)), start, phases }))
}

/** Whether the version in force on `iso` trains that day. The link date is for the caller to apply. */
export function isPlanned(versions, iso) {
  const version = versions.filter(v => v.day <= iso).at(-1)
  const at = version && phaseAt(version, iso)
  return at?.state === 'running' && at.phase.days.includes(weekday(iso))
}

// The first day ever planned since the link, past or still ahead; null when there is none.
function firstPlanned(versions, linkedDay, today) {
  if (!versions.length) return null
  const last = versions.at(-1)
  const weeks = last.phases.reduce((n, p) => n + Math.max(1, p.weeks | 0), 0)
  // Past the latest start, one run of the latest program shows every day it will ever plan.
  const to = addDays(later(today, last.start || today), 7 * weeks + 7)
  for (let d = later(linkedDay, versions[0].day); d <= to; d = addDays(d, 1)) if (isPlanned(versions, d)) return d
  return null
}

export function engagementOf({ today, linkedDay, trained, versions }) {
  const days = [...new Set(trained)].sort()
  const last = days.at(-1)
  const age = iso => daysBetween(iso, today)
  const linkAge = age(linkedDay)
  // A student a time zone ahead can have trained "tomorrow".
  const sinceLast = last ? Math.max(0, age(last)) : null
  const stopped = Math.max(0, age(last ? later(last, linkedDay) : linkedDay))

  let done = 0
  let planned = 0
  for (let start = ENGAGEMENT.windowDays; start > 0; start -= ENGAGEMENT.blockDays) {
    const block = Array.from({ length: ENGAGEMENT.blockDays }, (_, i) => addDays(today, i - start))
    const due = block.filter(d => d >= linkedDay && isPlanned(versions, d)).length
    done += Math.min(due, block.filter(d => d >= linkedDay && days.includes(d)).length)
    planned += due
  }
  const adherence = planned ? done / planned : null

  const recent = days.filter(d => d >= linkedDay && age(d) < ENGAGEMENT.windowDays).length
  const weeks = Math.min(ENGAGEMENT.windowDays / 7, Math.max(1, linkAge / 7))
  const perWeek = Math.round((recent / weeks) * 10) / 10

  const returned = () => days.some((d, i) => i > 0 && d >= linkedDay && age(d) < ENGAGEMENT.returnedDays && daysBetween(days[i - 1], d) >= ENGAGEMENT.returnedDays)
  const isNew = () => {
    if (linkAge < ENGAGEMENT.newLinkDays) return true
    const first = firstPlanned(versions, linkedDay, today)
    return first !== null && age(first) < ENGAGEMENT.newPlanDays
  }

  const level = stopped >= ENGAGEMENT.lapsedDays ? 'lapsed'
    : stopped >= ENGAGEMENT.riskDays ? 'risk'
      : returned() ? 'returned'
        : isNew() ? 'new'
          : adherence === null ? 'noplan'
            : adherence < ENGAGEMENT.atRisk ? 'risk'
              : adherence >= ENGAGEMENT.engaged ? 'engaged'
                : 'wavering'

  // `stopped`: days since the last workout or the link, the later one.
  return { level, adherence, sinceLast, stopped, perWeek }
}

/** The seven days of the week `today` falls in, from the student's first weekday. */
export function weekOf({ today, weekStart, linkedDay, trained, versions }) {
  const first = addDays(today, -weekDayOffset(weekday(today), weekStart))
  return Array.from({ length: 7 }, (_, i) => {
    const iso = addDays(first, i)
    if (trained.includes(iso)) return { iso, state: 'trained' }
    if (iso < linkedDay || !isPlanned(versions, iso)) return { iso, state: 'rest' }
    return { iso, state: iso < today ? 'missed' : 'planned' }
  })
}
