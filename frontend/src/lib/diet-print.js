// The student's diet plan on paper: every menu, with the substitutions and the totals.
import { FOOD_SOURCE, describeAmount, hasGoal, mealTotals, menuTotals } from './diet.js'
import { esc, paperDate, printShell } from './print-doc.js'
import { isoOf, todayISO } from './format.js'
import { dateLocale, t } from './i18n-core.js'

const whole = n => Math.round(n).toLocaleString(dateLocale())

/** The day's line, shared with the screen: kcal, then the macros and the fibre. */
export const dayLine = tot => [
  `${whole(tot.kcal)} kcal`,
  t('Protein {0} g', whole(tot.p)),
  t('Carbohydrate {0} g', whole(tot.c)),
  t('Fat {0} g', whole(tot.f)),
  t('Fibre {0} g', whole(tot.fib)),
].join(' · ')

const GOAL_PARTS = {
  kcal: n => `${n} kcal`,
  p: n => t('Protein {0} g', n),
  c: n => t('Carbohydrate {0} g', n),
  f: n => t('Fat {0} g', n),
  water: n => t('Water {0} ml', n),
}
/** A goal in one line, the fields it has only, shared with the screen. */
export const goalLine = goal => Object.entries(GOAL_PARTS)
  .filter(([k]) => goal[k] !== undefined)
  .map(([k, part]) => part(whole(goal[k])))
  .join(' · ')

/** A menu with a goal and no item has no sum to show: it would read as a goal of 0. */
export const goalOnly = menu => hasGoal(menu) && !menu.meals.some(meal => meal.items.length)

const partial = tot => tot.partial ? `<div class="small muted">${esc(t('Does not include items without values.'))}</div>` : ''
const row = (item, sub) => {
  const name = item.food === undefined ? item.text : item.name
  return `<tr${sub ? ' class="muted"' : ''}><td>${esc(sub ? t('or {0}', name) : name)}</td><td class="num">${esc(describeAmount(item))}</td></tr>`
}

function mealHTML(meal, heading, noSum) {
  const tot = mealTotals(meal)
  return `<div class="keep">${heading}
    <table><thead><tr><th>${esc(meal.name)}${meal.time ? ' · ' + esc(meal.time) : ''}</th><th class="num">${noSum ? '' : `${whole(tot.kcal)} kcal`}</th></tr></thead>
    <tbody>${meal.items.map(it => row(it) + (it.subs || []).map(s => row(s, true)).join('')).join('')}</tbody></table>
    ${meal.note ? `<div class="small muted diet-note">${esc(t('Note'))}: ${esc(meal.note)}</div>` : ''}${partial(tot)}
  </div>`
}

function menuHTML(menu) {
  const tot = menuTotals(menu)
  const noSum = goalOnly(menu)
  const goal = hasGoal(menu) ? `<div class="diet-day">${esc(t('Goal: {0}', goalLine(menu.goal)))}</div>` : ''
  // beside a goal the sum is named, or it reads as part of it
  const sum = noSum ? '' : `${goal ? `<div class="small muted">${esc(t('Plan: {0}', dayLine(tot)))}</div>` : `<div class="diet-day">${esc(dayLine(tot))}</div>`}${partial(tot)}`
  const heading = `<h2 class="sec-h">${esc(menu.name)}</h2>${goal}${sum}`
  return menu.meals.length ? menu.meals.map((meal, i) => mealHTML(meal, i ? '' : heading, noSum)).join('') : `<div class="keep">${heading}</div>`
}

/** One printable page for a kept plan ({ at, plan }). */
export function dietPrintHTML(rec, { owner = '' } = {}) {
  const { plan } = rec
  return printShell({
    title: t('Meal plan'),
    owner,
    date: todayISO(),
    facts: [
      Number.isFinite(rec.at) ? t('Published {0}', paperDate(isoOf(new Date(rec.at)))) : '',
      plan.until ? t('Valid until {0}', paperDate(plan.until)) : '',
    ],
    // The shared `th` is a faint uppercase column label; here it carries the meal's name as typed.
    css: `.diet-day { font-weight: 650; margin-bottom: 4pt; }
  .diet-note { white-space: pre-wrap; overflow-wrap: anywhere; }
  .keep table { margin-top: 8pt; } .keep td, .keep th { overflow-wrap: anywhere; }
  .keep thead th { font-size: 10pt; letter-spacing: 0; text-transform: none; color: var(--ink); }`,
    body: `${plan.note ? `<p class="diet-note">${esc(plan.note)}</p>` : ''}${plan.menus.map(menuHTML).join('')}
      <p class="small muted">${esc(t('Food composition table: {0}', FOOD_SOURCE))}</p>`,
  })
}
