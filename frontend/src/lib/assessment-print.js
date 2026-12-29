// A physical assessment on paper: what was measured and what the app works out from it. No verdicts.
import { assessmentGroups, fieldLabel, fieldUnit, resultsOf, sexLabel, toShown, validContent } from './assessments.js'
import { esc, paperDate, printShell } from './print-doc.js'
import { todayISO } from './format.js'
import { dateLocale, t } from './i18n-core.js'

// Not fmtNum: it rounds to one decimal by default, and the record shows what was measured.
const num = n => n.toLocaleString(dateLocale(), { maximumFractionDigits: 2 })
const suffix = unit => !unit ? '' : unit === '%' ? unit : ' ' + unit

const table = rows => `<table><tbody>${rows.map(([label, value]) => `<tr><td>${esc(label)}</td><td class="num">${esc(value)}</td></tr>`).join('')}</tbody></table>`
// A section with no row is left out, heading and all.
const section = (title, ...tables) => {
  const filled = tables.filter(rows => rows.length)
  return filled.length ? `<div class="keep"><h2 class="sec-h">${esc(title)}</h2>${filled.map(table).join('')}</div>` : ''
}

/** One printable page for a record, its masses and lengths in the reader's `unit` ('kg' or 'lb'). */
export function assessmentPrintHTML(record, { owner = '', unit = 'kg' } = {}) {
  const { date, profile, values, note } = validContent(record)
  const r = resultsOf(record)
  const show = (key, v) => num(toShown(key, v, unit)) + suffix(fieldUnit(key, unit))
  const rowsOf = keys => keys.filter(k => k in values).map(k => [fieldLabel(k), show(k, values[k])])
  const mass = (label, kg) => [label, show('weightKg', kg)]

  const data = [
    profile.sex && [fieldLabel('sex'), sexLabel(profile.sex)],
    profile.birthDate && [fieldLabel('birthDate'), paperDate(profile.birthDate)],
    profile.heightCm !== undefined && [fieldLabel('heightCm'), show('heightCm', profile.heightCm)],
    ...rowsOf(['weightKg']),
  ].filter(Boolean)

  const results = [
    r.foldSum !== null && [t('Sum of skinfolds ({0})', r.foldCount), num(r.foldSum) + ' mm'],
    r.fat.jp7 !== null && [t('Jackson and Pollock 7 skinfolds'), num(r.fat.jp7) + '%'],
    r.fat.jp3 !== null && [t('Jackson and Pollock 3 skinfolds'), num(r.fat.jp3) + '%'],
    r.bmi !== null && [t('BMI'), num(r.bmi)],
    r.ideal && [t('Ideal weight'), `${num(toShown('weightKg', r.ideal.minKg, unit))} – ${show('weightKg', r.ideal.maxKg)}`],
    ...(r.heart ? [
      r.heart.estimated && [t('Estimated maximum heart rate'), r.heart.max + ' bpm'],
      [t('Ideal heart rate range'), `${r.heart.low} – ${r.heart.high} bpm`],
      [t('Heart rate limit'), r.heart.limit + ' bpm'],
    ] : []),
  ].filter(Boolean)

  const simple = r.simple ? [mass(t('Fat mass'), r.simple.fat), mass(t('Lean mass'), r.simple.lean)] : []
  const advanced = r.advanced ? [
    mass(t('Fat mass'), r.advanced.fat), mass(t('Bone mass'), r.advanced.bone),
    mass(t('Residual mass'), r.advanced.residual), mass(t('Muscle mass'), r.advanced.muscle),
  ] : []

  return printShell({
    title: t('Physical assessment'),
    owner,
    date: todayISO(),
    facts: [t('Assessed on {0}', paperDate(date))],
    css: `.keep table + table { margin-top: 8pt; } .as-note { white-space: pre-wrap; overflow-wrap: anywhere; }`,
    body: section(t('Data'), data)
      + assessmentGroups().map(g => section(g.title, rowsOf(g.keys))).join('')
      + section(t('Results'), results)
      + section(t('Body composition'), simple, advanced)
      + (note ? `<div class="keep"><h2 class="sec-h">${esc(t('Note'))}</h2><p class="as-note">${esc(note)}</p></div>` : ''),
  })
}
