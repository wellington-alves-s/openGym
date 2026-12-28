/* The diet plan document a trainer keeps for one student: a draft plus numbered published versions.
 *
 *   { _rev, draft: { plan, updated }, versions: [ { v, at, note, plan } ], current: v | null }
 *
 * `plan` is { until, note, menus: [ { id, name, goal?, meals: [ { id, name, time, note, items } ] } ] }; an item is
 * a food copy or a free text, with `subs` of the same two shapes (frontend/src/lib/diet.js builds them).
 * The draft starts as `plan: null`: the first menu's name is the client's language. Also checks the
 * trainer's own foods document. Only the fields checked here matter; in a plan an unknown key is bounded by
 * checkPlan's byte ceiling, while checkFoods has none (the route caps the body). Every function returns a new
 * document and never mutates its argument. Errors carry a `.code`. No I/O here. */
import { isDate } from './rx.js';

export const DIET_LIMITS = { menus: 7, meals: 12, items: 30, subs: 5, name: 40, text: 120, mealNote: 500, planNote: 2000, amount: 5000, bytes: 262144, versions: 50 };
export const FOODS_LIMITS = { foods: 1000, measures: 10, name: 80, measureName: 40 };   // as in lib/foods.js
export const GOAL_LIMITS = { kcal: 20000, p: 2000, c: 2000, f: 2000, water: 20000 };   // as in lib/diet.js

export const emptyDiet = () => ({ _rev: 0, draft: { plan: null, updated: 0 }, versions: [], current: null });

const ID = /^[\w-]{1,64}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MACROS = ['kcal', 'p', 'c', 'f'];
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isName = (v, max) => typeof v === 'string' && v.length <= max && v.trim() !== '';
const isTitle = v => typeof v === 'string' && isName(v.trim(), DIET_LIMITS.name);   // menu and meal names: the limit is after trimming
const isNote = (v, max) => typeof v === 'string' && v.length <= max;
const isUnit = v => v === 'g' || v === 'ml';
const from0 = (n, max) => Number.isFinite(n) && n >= 0 && n <= max;
const above0 = (n, max) => Number.isFinite(n) && n > 0 && n <= max;
const isPer100 = v => isObj(v) && [...MACROS, 'fib'].every(k => from0(v[k], 10000));
const isMeasure = v => isObj(v) && isName(v.name, FOODS_LIMITS.measureName) && above0(v.grams, 5000);
// Also what the diary takes as the student's adjusted goal.
export const isGoal = v => isObj(v) && Object.entries(v).every(([k, n]) => Object.hasOwn(GOAL_LIMITS, k) && from0(n, GOAL_LIMITS[k]));

// A main item or a substitution, without looking at `subs`.
function isItem(it) {
  if (!isObj(it)) return false;
  if (it.food === undefined) return isName(it.text, DIET_LIMITS.text) && MACROS.every(k => it[k] === undefined || from0(it[k], 100000));
  return it.text === undefined && isName(it.food, 64) && isName(it.name, FOODS_LIMITS.name) && isUnit(it.unit) && isPer100(it.per100)
    && above0(it.amount, DIET_LIMITS.amount) && (it.measure === undefined || (isMeasure(it.measure) && above0(it.measure.count, 1000)));
}

// The stringified size; -1 for what cannot be stringified (a cycle, nesting too deep).
const sizeOf = o => { try { return Buffer.byteLength(JSON.stringify(o)); } catch { return -1; } };

// A well-formed id not seen yet.
const newIn = (seen, id) => typeof id === 'string' && ID.test(id) && !seen.has(id) && !!seen.add(id);

// → null when the plan is fine, else the reason.
export function checkPlan(plan) {
  if (!isObj(plan)) return 'bad-plan';
  const size = sizeOf(plan);
  if (size < 0) return 'bad-plan';
  if (size > DIET_LIMITS.bytes) return 'too-big';
  if ((plan.until !== null && !isDate(plan.until)) || !isNote(plan.note, DIET_LIMITS.planNote)) return 'bad-plan';
  if (!Array.isArray(plan.menus) || !plan.menus.length) return 'bad-plan';
  if (plan.menus.length > DIET_LIMITS.menus) return 'too-many-menus';
  const menuIds = new Set(), mealIds = new Set();
  for (const menu of plan.menus) {
    if (!isObj(menu) || !newIn(menuIds, menu.id) || !Array.isArray(menu.meals)) return 'bad-plan';
    if (!isTitle(menu.name)) return 'bad-name';
    if (menu.goal !== undefined && !isGoal(menu.goal)) return 'bad-goal';
    if (menu.meals.length > DIET_LIMITS.meals) return 'too-many-meals';
    for (const meal of menu.meals) {
      if (!isObj(meal) || !newIn(mealIds, meal.id) || !Array.isArray(meal.items) || !isNote(meal.note, DIET_LIMITS.mealNote)) return 'bad-plan';
      if (meal.time !== null && !(typeof meal.time === 'string' && TIME.test(meal.time))) return 'bad-plan';
      if (!isTitle(meal.name)) return 'bad-name';
      if (meal.items.length > DIET_LIMITS.items) return 'too-many-items';
      for (const item of meal.items) {
        if (!isItem(item)) return 'bad-item';
        if (item.subs === undefined) continue;
        if (!Array.isArray(item.subs)) return 'bad-item';
        if (item.subs.length > DIET_LIMITS.subs) return 'too-many-subs';
        if (!item.subs.every(sub => isItem(sub) && sub.subs === undefined)) return 'bad-item';
      }
    }
  }
  return null;
}

const fail = c => Object.assign(new Error(c), { code: c });
const clone = o => JSON.parse(JSON.stringify(o));

export function saveDietDraft(doc, plan, now) {
  const bad = checkPlan(plan);
  if (bad) throw fail(bad);
  return { ...clone(doc), draft: { plan: clone(plan), updated: now } };
}

// `keep`: a version the pruning must leave, the one a billing block serves.
export function publishDiet(doc, note, now, keep) {
  const { plan } = doc.draft;
  if (plan === null) throw fail('empty-draft');
  const bad = checkPlan(plan);
  if (bad) throw fail(bad);
  if (!plan.menus.some(menu => Object.keys(menu.goal || {}).length || menu.meals.some(meal => meal.items.length))) throw fail('empty-draft');
  const next = clone(doc);
  const v = (next.versions.at(-1)?.v || 0) + 1;
  next.versions.push({ v, at: now, note: typeof note === 'string' ? note.trim().slice(0, 200) : '', plan: clone(plan) });
  next.current = v;
  while (next.versions.length > DIET_LIMITS.versions) next.versions.splice(next.versions.findIndex(x => x.v !== next.current && x.v !== keep), 1);
  return next;
}

export const dietVersionOf = (doc, v) => { const x = doc.versions.find(y => y.v === v); return x ? clone({ v: x.v, at: x.at, note: x.note, plan: x.plan }) : null; };
export const currentDiet = doc => (doc.current == null ? null : dietVersionOf(doc, doc.current));

export function restoreDiet(doc, v, now) {
  const version = dietVersionOf(doc, v);
  if (!version) throw fail('no-such-version');
  return { ...clone(doc), draft: { plan: version.plan, updated: now } };
}

// What the routes send: the draft and only the list of versions, no plans.
export const dietView = doc => ({ _rev: doc._rev, draft: clone(doc.draft), current: doc.current, versions: doc.versions.map(({ v, at, note }) => ({ v, at, note })) });

// → null when the trainer's own foods document is fine, else the reason.
export function checkFoods(doc) {
  if (!isObj(doc) || sizeOf(doc) < 0 || !Array.isArray(doc.foods) || !isObj(doc.measures)) return 'bad-foods';
  if (doc.foods.length > FOODS_LIMITS.foods) return 'too-many-foods';
  const ids = new Set();
  for (const food of doc.foods) {
    if (!isObj(food) || !isName(food.id, 64) || ids.has(food.id) || !isName(food.name, FOODS_LIMITS.name) || !isUnit(food.unit) || !isPer100(food.per100)) return 'bad-foods';
    ids.add(food.id);
  }
  // Object.values sees an own "__proto__" key too
  for (const list of Object.values(doc.measures)) {
    if (!Array.isArray(list) || list.length > FOODS_LIMITS.measures || !list.every(isMeasure)) return 'bad-foods';
  }
  return null;
}
