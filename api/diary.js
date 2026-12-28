/* The student's food diary: one document per month and one for their own foods.
 *
 *   month { days: { 'YYYY-MM-DD': { plan?: { at, ref, goal? }, water?: { at, ml }, meals: { [slot]: entry } } }, plans: { [ref]: menu } }
 *   entry { at, gone: true } | { at, name, time, skipped, asPlanned, items, note }
 *   foods { foods: { [id]: { at, gone: true } | { at, food } }, measures: { [foodId]: { at, list } },
 *           goals?: { [menuId or '*']: { at, gone: true } | { at, name, goal, base } } }
 *   goal  { kcal?, p?, c?, f?, water? }
 *
 * A change writes one meal, one day's menu or water, one food, one food's measures or one adjusted goal,
 * and the newest `at` of each wins. A removed meal, food or goal leaves a `gone` mark so it does not come
 * back. Items, menus and goals follow the diet plan's rules (diet.js). Keys come from outside: only
 * Object.hasOwn reads them. Nothing here mutates its argument, and errors carry a `.code`. No I/O here. */
import { DIET_LIMITS, GOAL_LIMITS, checkFoods, checkPlan, isGoal } from './diet.js';
import { isDate } from './rx.js';
import { keys, list, map, record } from './student-projection.js';

// futureDays 2 is "tomorrow" in any time zone, counted from the server's UTC date.
export const DIARY_LIMITS = { changes: 100, bytes: 1048576, monthBytes: 4194304, mealsPerDay: 20, slotsPerDay: 60, slot: 64, foods: 200, foodKeys: 1000, measureKeys: 400, goals: 50, goalKeys: 200, pastDays: 731, futureDays: 2, clockSkew: 300000 };

export const emptyMonth = () => ({ days: {}, plans: {} });
export const emptyDiaryFoods = () => ({ foods: {}, measures: {} });

const REF = /^\d{1,16}:\d{1,16}:[\w-]{1,64}$/;   // version:publishedAt:menuId
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isKey = k => typeof k === 'string' && k.length > 0 && k.length <= DIARY_LIMITS.slot && k !== '__proto__';
const dayOf = ms => new Date(ms).toISOString().slice(0, 10);
const inRange = (date, now) => isDate(date) && date >= dayOf(now - DIARY_LIMITS.pastDays * 86400000) && date <= dayOf(now + DIARY_LIMITS.futureDays * 86400000);
const planOf = menu => ({ until: null, note: '', menus: [menu] });

const isEntry = e => isObj(e) && (e.gone === true || (
  typeof e.skipped === 'boolean' && typeof e.asPlanned === 'boolean'
  && !checkPlan(planOf({ id: 'm', name: 'm', meals: [{ id: 'r', name: e.name, time: e.time, note: e.note, items: e.items }] }))
  && e.items.every(item => item.subs === undefined)));
// The trainer's meal notes are not copied into the diary.
const isMenu = menu => !checkPlan(planOf(menu)) && menu.meals.every(meal => meal.note === '');

// → null when the change is fine, else the reason.
export function checkChange(change, now) {
  if (!isObj(change) || !Number.isSafeInteger(change.at) || change.at <= 0) return 'bad-change';
  const { kind, date, slot, entry, ref, menu, id, food, ml, name, goal, base } = change;
  if (kind === 'meal') {
    if (!inRange(date, now)) return 'bad-date';
    if (!isKey(slot)) return 'bad-slot';
    return isEntry(entry) ? null : 'bad-meal';
  }
  if (kind === 'day') {
    if (!inRange(date, now)) return 'bad-date';
    if (ref !== null && !(typeof ref === 'string' && REF.test(ref) && isMenu(menu))) return 'bad-menu';
    return goal === undefined || isGoal(goal) ? null : 'bad-goal';
  }
  if (kind === 'water') {
    if (!inRange(date, now)) return 'bad-date';
    return Number.isInteger(ml) && ml >= 0 && ml <= GOAL_LIMITS.water ? null : 'bad-water';
  }
  if (kind === 'goal') {
    const ok = isKey(id) && (goal === null || (typeof name === 'string' && name.length <= DIET_LIMITS.name && isGoal(goal) && isGoal(base)));
    return ok ? null : 'bad-goal';
  }
  if (kind === 'food') return isKey(id) && (food === null || (food?.id === id && !checkFoods({ foods: [food], measures: {} }))) ? null : 'bad-food';
  if (kind === 'measures') return isKey(food) && !checkFoods({ foods: [], measures: { list: change.list } }) ? null : 'bad-measures';
  return 'bad-change';
}

const fail = c => Object.assign(new Error(c), { code: c });
const own = (obj, key) => (Object.hasOwn(obj, key) ? obj[key] : undefined);
const stamp = (change, now) => Math.min(change.at, now + DIARY_LIMITS.clockSkew);

// `change` has passed checkChange. An equal `at` applies, so a resend is harmless.
export function applyToMonth(month, change, now) {
  const { kind, date } = change;
  const at = stamp(change, now);
  const day = own(month.days, date) || { meals: {} };
  const old = kind === 'day' ? day.plan : kind === 'water' ? day.water : own(day.meals, change.slot);
  if (old?.at > at) return { month, at: old.at, stale: true };
  const withDay = next => ({ ...month.days, [date]: next });

  if (kind === 'water') return { month: { ...month, days: withDay({ ...day, water: { at, ml: change.ml } }) }, at, stale: false };

  if (kind === 'day') {
    const { ref, menu, goal } = change;
    const days = withDay({ ...day, plan: { at, ref, ...(goal && Object.keys(goal).length ? { goal } : {}) } });
    const plans = ref === null || Object.hasOwn(month.plans, ref) ? month.plans : { ...month.plans, [ref]: menu };
    const used = new Set(Object.values(days).map(d => d.plan?.ref));
    return { month: { days, plans: Object.fromEntries(Object.entries(plans).filter(([k]) => used.has(k))) }, at, stale: false };
  }

  const { slot, entry: { gone, name, time, skipped, asPlanned, items, note } } = change;
  const others = Object.entries(day.meals).filter(([k]) => k !== slot);
  if ((!old && others.length >= DIARY_LIMITS.slotsPerDay)
    || (!gone && others.filter(([, e]) => !e.gone).length >= DIARY_LIMITS.mealsPerDay)) throw fail('too-many-meals');
  const entry = gone ? { at, gone: true } : { at, name, time, skipped, asPlanned, items, note };
  return { month: { ...month, days: withDay({ ...day, meals: { ...day.meals, [slot]: entry } }) }, at, stale: false };
}

export function applyToFoods(doc, change, now) {
  const measures = change.kind === 'measures', goals = change.kind === 'goal';
  const part = measures ? 'measures' : goals ? 'goals' : 'foods';
  const key = measures ? change.food : change.id;
  const had = doc[part] || {};   // a file from before adjustments has no goals
  const at = stamp(change, now);
  const old = own(had, key);
  if (old?.at > at) return { doc, at: old.at, stale: true };
  const otherLive = () => Object.entries(had).filter(([k, e]) => k !== key && !e.gone).length;

  let next;
  if (goals) {
    const { name, goal, base } = change;
    if ((!old && Object.keys(had).length >= DIARY_LIMITS.goalKeys) || (goal !== null && otherLive() >= DIARY_LIMITS.goals)) throw fail('too-many-goals');
    next = goal === null ? { at, gone: true } : { at, name, goal, base };
  } else if (measures) {
    if (!old && Object.keys(doc.measures).length >= DIARY_LIMITS.measureKeys) throw fail('too-many-diary-foods');
    next = { at, list: change.list.map(({ name, grams }) => ({ name, grams })) };
  } else if (!old && Object.keys(doc.foods).length >= DIARY_LIMITS.foodKeys) {   // removed foods stay as keys
    throw fail('too-many-diary-foods');
  } else if (change.food === null) {
    next = { at, gone: true };
  } else {
    if (otherLive() >= DIARY_LIMITS.foods) throw fail('too-many-diary-foods');
    const { id, name, unit, per100: { kcal, p, c, f, fib } } = change.food;
    next = { at, food: { id, name, unit, per100: { kcal, p, c, f, fib } } };
  }
  return { doc: { ...doc, [part]: { ...had, [key]: next } }, at, stale: false };
}

/* ---- what the trainer reads: field by field, as student-projection.js does. No note leaves. ---- */

const ITEM = {
  ...keys('food name unit amount text kcal p c f'),
  per100: record(keys('kcal p c f fib')),
  measure: record(keys('name grams count')),
};
const ENTRY = record({ ...keys('at name time skipped asPlanned'), items: list(record(ITEM)) });
const GOAL = record(keys('kcal p c f water'));
const MENU = record({
  ...keys('id name'),
  goal: GOAL,   // the trainer's own
  meals: list(record({ ...keys('id name time'), items: list(record({ ...ITEM, subs: list(record(ITEM)) })) })),
});
const MEALS = map(e => (e.gone ? undefined : ENTRY(e)));
const DAY = record({ plan: record(keys('at ref')), meals: MEALS });
// Water and the student's own goal too, which wait for consent 4.
const TRACKED_DAY = record({ plan: record({ ...keys('at ref'), goal: GOAL }), water: record(keys('at ml')), meals: MEALS });
// Without tracking, a day with water and no meal is left out: being there would say there is water.
const untrackedDay = d => (d?.water && Object.values(d.meals).every(e => e.gone) ? undefined : DAY(d));

// `from` is the link day; without one nothing leaves. A menu goes only with a day that goes.
export function projectDiary(month, from, { tracking = false } = {}) {
  if (typeof from !== 'string') return emptyMonth();
  const days = map(tracking ? TRACKED_DAY : untrackedDay, date => date >= from)(month.days);
  const used = new Set(Object.values(days).map(d => d.plan?.ref));
  return { days, plans: map(MENU, ref => used.has(ref))(month.plans) };
}
