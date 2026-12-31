// A physical assessment on paper: what was measured and what the app works out from it. No verdicts.
import { measuredSections, resultSections, validContent } from './assessments.js'
import { partSections } from './assessment-tests.js'
import { esc, paperDate, printShell } from './print-doc.js'
import { todayISO } from './format.js'
import { t } from './i18n-core.js'

const line = ([label, value, note]) => `<tr${note ? ' class="as-has"' : ''}><td class="as-k">${esc(label)}</td><td class="num">${esc(value)}</td></tr>`
  + (note ? `<tr><td colspan="2" class="as-note">${esc(note)}</td></tr>` : '')
const section = ({ title, hint, rows }, cls = '') => `<div class="keep"><h2 class="sec-h">${esc(title)}</h2>${hint ? `<p class="as-hint">${esc(hint)}</p>` : ''}<table${cls}><tbody>${rows.map(line).join('')}</tbody></table></div>`

/** One printable page for a record, its masses and lengths in the reader's `unit` ('kg' or 'lb'). */
export function assessmentPrintHTML(record, { owner = '', unit = 'kg' } = {}) {
  const { date, note } = validContent(record)

  return printShell({
    title: t('Physical assessment'),
    owner,
    date: todayISO(),
    facts: [t('Assessed on {0}', paperDate(date))],
    // The tests and the posture hold long text, which the number column would not break.
    css: `.as-note { white-space: pre-wrap; overflow-wrap: anywhere; }
      .as-hint { font-size: 8pt; color: var(--muted); margin: 0; }
      .as-parts td { overflow-wrap: anywhere; }
      .as-parts td.as-k { width: 40%; }
      .as-parts td.num { white-space: normal; }
      .as-parts tr.as-has td { border-bottom: 0; }
      .as-parts td.as-note { font-size: 8pt; color: var(--muted); }`,
    body: [...measuredSections(record, unit, paperDate), ...resultSections(record, unit)].map(s => section(s)).join('')
      + (note ? `<div class="keep"><h2 class="sec-h">${esc(t('Note'))}</h2><p class="as-note">${esc(note)}</p></div>` : '')
      + partSections(record, unit, paperDate).map(s => section(s, ' class="as-parts"')).join(''),
  })
}
