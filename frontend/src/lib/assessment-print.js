// A physical assessment on paper: what was measured and what the app works out from it. No verdicts.
import { assessmentGroups, fieldLabel, resultSections, sexLabel, showValue, validContent } from './assessments.js'
import { esc, paperDate, printShell } from './print-doc.js'
import { todayISO } from './format.js'
import { t } from './i18n-core.js'

const table = rows => `<table><tbody>${rows.map(([label, value]) => `<tr><td>${esc(label)}</td><td class="num">${esc(value)}</td></tr>`).join('')}</tbody></table>`
// A section with no row is left out, heading and all.
const section = (title, ...tables) => {
  const filled = tables.filter(rows => rows.length)
  return filled.length ? `<div class="keep"><h2 class="sec-h">${esc(title)}</h2>${filled.map(table).join('')}</div>` : ''
}

/** One printable page for a record, its masses and lengths in the reader's `unit` ('kg' or 'lb'). */
export function assessmentPrintHTML(record, { owner = '', unit = 'kg' } = {}) {
  const { date, profile, values, note } = validContent(record)
  const show = (key, v) => showValue(key, v, unit)
  const rowsOf = keys => keys.filter(k => k in values).map(k => [fieldLabel(k), show(k, values[k])])

  const data = [
    profile.sex && [fieldLabel('sex'), sexLabel(profile.sex)],
    profile.birthDate && [fieldLabel('birthDate'), paperDate(profile.birthDate)],
    profile.heightCm !== undefined && [fieldLabel('heightCm'), show('heightCm', profile.heightCm)],
    ...rowsOf(['weightKg']),
  ].filter(Boolean)

  return printShell({
    title: t('Physical assessment'),
    owner,
    date: todayISO(),
    facts: [t('Assessed on {0}', paperDate(date))],
    css: `.keep table + table { margin-top: 8pt; } .as-note { white-space: pre-wrap; overflow-wrap: anywhere; }`,
    body: section(t('Data'), data)
      + assessmentGroups().map(g => section(g.title, rowsOf(g.keys))).join('')
      + resultSections(record, unit).map(s => section(s.title, ...s.tables)).join('')
      + (note ? `<div class="keep"><h2 class="sec-h">${esc(t('Note'))}</h2><p class="as-note">${esc(note)}</p></div>` : ''),
  })
}
