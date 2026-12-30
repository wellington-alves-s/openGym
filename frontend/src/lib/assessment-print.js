// A physical assessment on paper: what was measured and what the app works out from it. No verdicts.
import { measuredSections, resultSections, validContent } from './assessments.js'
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
  const { date, note } = validContent(record)

  return printShell({
    title: t('Physical assessment'),
    owner,
    date: todayISO(),
    facts: [t('Assessed on {0}', paperDate(date))],
    css: `.keep table + table { margin-top: 8pt; } .as-note { white-space: pre-wrap; overflow-wrap: anywhere; }`,
    body: [...measuredSections(record, unit, paperDate), ...resultSections(record, unit)].map(s => section(s.title, ...s.tables)).join('')
      + (note ? `<div class="keep"><h2 class="sec-h">${esc(t('Note'))}</h2><p class="as-note">${esc(note)}</p></div>` : ''),
  })
}
