/* The food diary's rules: what a change may say, how it joins a month or the foods, what a trainer reads. Pure, no I/O. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIARY_LIMITS, emptyMonth, emptyDiaryFoods, checkChange, applyToMonth, applyToFoods, projectDiary } from '../diary.js';

const NOW = Date.parse('2026-12-27T12:00:00Z');
const item = { food: 'taco:1', name: 'Rice', unit: 'g', per100: { kcal: 100, p: 1, c: 2, f: 3, fib: 0 }, amount: 100 };
const meal = (at, slot, over = {}) => ({ kind: 'meal', date: '2026-12-27', slot, at,
  entry: { name: 'Lunch', time: null, skipped: false, asPlanned: false, items: [item], note: '', ...over } });
const gone = (at, slot) => ({ kind: 'meal', date: '2026-12-27', slot, at, entry: { gone: true } });
const menu = (items = [item], over = {}) => ({ id: 'm1', name: 'Training', meals: [{ id: 'r1', name: 'Lunch', time: '12:00', note: '', items }], ...over });
const day = (at, ref, date = '2026-12-27', m = menu()) => ({ kind: 'day', date, at, ref, ...(ref !== null && { menu: m }) });
const food = (at, id, over = {}) => ({ kind: 'food', id, at, food: { id, name: 'Bread', unit: 'g', per100: item.per100, ...over } });
const measures = (at, id, list = [{ name: 'slice', grams: 25 }]) => ({ kind: 'measures', food: id, at, list });

// Every document and change goes in frozen: a rule that writes on its argument throws.
const freeze = o => { if (o && typeof o === 'object') Object.values(o).forEach(freeze); return Object.freeze(o); };
const month = (changes, from = emptyMonth()) => changes.reduce((m, c) => applyToMonth(freeze(m), freeze(c), NOW).month, from);
const foods = (changes, from = emptyDiaryFoods()) => changes.reduce((d, c) => applyToFoods(freeze(d), freeze(c), NOW).doc, from);
const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

test('limits and empty values', () => {
  assert.deepEqual(DIARY_LIMITS, { changes: 100, bytes: 1048576, monthBytes: 4194304, mealsPerDay: 20, slotsPerDay: 60, slot: 64, foods: 200, foodKeys: 1000, measureKeys: 400, pastDays: 731, futureDays: 2, clockSkew: 300000 });
  assert.deepEqual(emptyMonth(), { days: {}, plans: {} });
  assert.deepEqual(emptyDiaryFoods(), { foods: {}, measures: {} });
  assert.notEqual(emptyMonth().days, emptyMonth().days);
});

test('two meals of one day both survive; the newer edit of one meal wins', () => {
  let m = applyToMonth(emptyMonth(), meal(10, 'lunch'), NOW).month;
  m = applyToMonth(m, meal(11, 'dinner'), NOW).month;
  const old = applyToMonth(m, meal(5, 'lunch', { skipped: true, items: [] }), NOW);
  assert.equal(old.stale, true);
  assert.equal(old.at, 10);
  assert.equal(old.month.days['2026-12-27'].meals.lunch.skipped, false);
  assert.deepEqual(Object.keys(old.month.days['2026-12-27'].meals).sort(), ['dinner', 'lunch']);
});

test('the same edit sent twice applies, and what an entry says about its own time is ignored', () => {
  const m = month([meal(10, 'lunch')]);
  assert.equal(applyToMonth(m, meal(10, 'lunch'), NOW).stale, false);
  const out = month([meal(10, 'lunch', { at: 999, extra: 'x' }), meal(10, 'constructor')]);
  assert.deepEqual(out.days['2026-12-27'].meals.lunch, { at: 10, name: 'Lunch', time: null, skipped: false, asPlanned: false, items: [item], note: '' });
  assert.equal(out.days['2026-12-27'].meals.constructor.name, 'Lunch');
});

test('a removed meal does not come back from an older edit', () => {
  let m = applyToMonth(emptyMonth(), { kind: 'meal', date: '2026-12-27', slot: 'lunch', at: 20, entry: { gone: true } }, NOW).month;
  m = applyToMonth(m, meal(10, 'lunch'), NOW).month;
  assert.deepEqual(m.days['2026-12-27'].meals.lunch, { at: 20, gone: true });
});

test('a clock ahead is held to five minutes', () => {
  assert.equal(applyToMonth(emptyMonth(), meal(NOW + 3600000, 'lunch'), NOW).at, NOW + 300000);
});

test('refusals', () => {
  assert.equal(checkChange(meal(1, '__proto__'), NOW), 'bad-slot');
  assert.equal(checkChange({ ...meal(1, 'a'), date: '2024-12-01' }, NOW), 'bad-date');
  assert.equal(checkChange({ ...meal(1, 'a'), date: '2026-12-30' }, NOW), 'bad-date');
  assert.equal(checkChange(meal(1, 'a', { items: [{ ...item, subs: [] }] }), NOW), 'bad-meal');
  assert.equal(checkChange(meal(1, 'a', { items: Array(31).fill(item) }), NOW), 'bad-meal');
  assert.equal(checkChange(meal(1, 'a', { note: 'x'.repeat(501) }), NOW), 'bad-meal');
  assert.equal(checkChange({ kind: 'day', date: '2026-12-27', at: 1, ref: '1:2:m1' }, NOW), 'bad-menu');
});

test('hostile changes get a code, never a throw', () => {
  for (const c of [undefined, null, 5, 'x', [], {}, { kind: 'meal' }, { kind: 'other', at: 1 }]) assert.equal(checkChange(c, NOW), 'bad-change');
  for (const at of [0, -1, 1.5, '1', NaN, Infinity]) assert.equal(checkChange(meal(at, 'a'), NOW), 'bad-change');
  for (const date of [undefined, 5, '2026-02-30', '2024-12-25', '__proto__']) assert.equal(checkChange({ ...meal(1, 'a'), date }, NOW), 'bad-date');
  for (const slot of [undefined, 5, '', 'x'.repeat(65), ['a']]) assert.equal(checkChange(meal(1, slot), NOW), 'bad-slot');
  for (const entry of [undefined, null, 'x', [], {}, { gone: 'yes' }]) assert.equal(checkChange({ ...meal(1, 'a'), entry }, NOW), 'bad-meal');
  for (const over of [{ skipped: 1 }, { asPlanned: undefined }, { name: ' ' }, { time: '25:00' }, { items: null }, { items: [null] }, { note: null }])
    assert.equal(checkChange(meal(1, 'a', over), NOW), 'bad-meal');
  const noted = menu([item], { meals: [{ id: 'r1', name: 'Lunch', time: null, note: 'from the trainer', items: [] }] });
  for (const c of [day(1, undefined), day(1, ['1:2:m1']), day(1, '1:2:__ proto'), day(1, '1:2:m1', '2026-12-27', noted), day(1, '1:2:m1', '2026-12-27', null)])
    assert.equal(checkChange(c, NOW), 'bad-menu');
  for (const c of [food(1, '__proto__'), food(1, 'f1', { id: 'f2' }), food(1, 'f1', { unit: 'kg' }), { ...food(1, 'f1'), food: undefined }, { ...food(1, 'f1'), food: 'x' }])
    assert.equal(checkChange(c, NOW), 'bad-food');
  for (const c of [measures(1, '__proto__'), measures(1, ''), measures(1, 'f1', null), measures(1, 'f1', [{ name: 'x', grams: 0 }]), measures(1, 'f1', Array(11).fill({ name: 'x', grams: 1 }))])
    assert.equal(checkChange(c, NOW), 'bad-measures');
});

test('what is accepted: both ends of the dates, any slot, removals', () => {
  for (const date of ['2024-12-26', '2026-12-29']) assert.equal(checkChange({ ...meal(1, 'a'), date }, NOW), null);
  for (const slot of ['café da manhã #2', '🍳', ' ', 'constructor', 'x'.repeat(64)]) assert.equal(checkChange(meal(1, slot), NOW), null);
  for (const c of [gone(1, 'a'), day(1, null), day(1, '1:2:m1'), food(1, 'f1'), { ...food(1, 'f1'), food: null }, measures(1, 'taco:1'), measures(1, 'taco:1', [])])
    assert.equal(checkChange(c, NOW), null);
});

test('a menu of 250 KB passes', () => {
  const big = { ...item, name: 'x'.repeat(75) };
  const full = { id: 'm1', name: 'Training', meals: many(12, i => ({ id: 'r' + i, name: 'Meal', time: null, note: '', items: many(30, () => ({ ...big, subs: [big, big, big] })) })) };
  const size = Buffer.byteLength(JSON.stringify(full));
  assert.ok(size > 250000 && size < 262000, String(size));
  assert.equal(checkChange(day(1, '1:2:m1', '2026-12-27', full), NOW), null);
});

test('a menu is kept once and dropped when no day uses it', () => {
  let m = month([day(1, '1:2:m1', '2026-12-26'), day(1, '1:2:m1', '2026-12-27', menu([], { name: 'Second copy' }))]);
  assert.deepEqual(Object.keys(m.plans), ['1:2:m1']);
  assert.equal(m.plans['1:2:m1'].name, 'Training');
  m = month([day(2, '2:3:m1', '2026-12-26')], m);
  assert.deepEqual(Object.keys(m.plans).sort(), ['1:2:m1', '2:3:m1']);
  const stale = applyToMonth(m, day(1, '3:4:m1', '2026-12-26'), NOW);
  assert.deepEqual([stale.stale, stale.at, stale.month], [true, 2, m]);
  m = month([day(2, '2:3:m1', '2026-12-27')], m);
  assert.deepEqual(Object.keys(m.plans), ['2:3:m1']);
  m = month([day(3, null, '2026-12-26'), day(3, null, '2026-12-27')], m);
  assert.deepEqual(m.plans, {});
  assert.deepEqual(m.days['2026-12-27'].plan, { at: 3, ref: null });
});

test('a day holds 20 live meals, and 60 names counting the removed ones', () => {
  const full = month(many(20, i => meal(1, 's' + i)));
  assert.throws(() => applyToMonth(full, meal(1, 'one more'), NOW), { code: 'too-many-meals' });
  assert.equal(month([meal(2, 's0'), gone(2, 's1'), meal(2, 'one more')], full).days['2026-12-27'].meals['one more'].at, 2);
  const marks = month(many(60, i => gone(1, 's' + i)));
  assert.throws(() => applyToMonth(marks, gone(1, 'one more'), NOW), { code: 'too-many-meals' });
  assert.equal(month([meal(2, 's0')], marks).days['2026-12-27'].meals.s0.at, 2);
});

test('own foods and measures: the newer edit wins and a removal stays', () => {
  let d = foods([food(10, 'constructor', { extra: 'x', per100: { ...item.per100, extra: 1 } }), measures(10, 'taco:1', [{ name: 'spoon', grams: 25, extra: 1 }])]);
  assert.deepEqual(d.foods.constructor, { at: 10, food: { id: 'constructor', name: 'Bread', unit: 'g', per100: item.per100 } });
  assert.deepEqual(d.measures['taco:1'], { at: 10, list: [{ name: 'spoon', grams: 25 }] });
  d = foods([{ ...food(20, 'constructor'), food: null }, food(15, 'constructor'), measures(5, 'taco:1', [])], d);
  assert.deepEqual(d.foods.constructor, { at: 20, gone: true });
  assert.equal(d.measures['taco:1'].list.length, 1);
  assert.deepEqual([applyToFoods(d, food(1, 'constructor'), NOW).stale, applyToFoods(d, food(1, 'constructor'), NOW).at], [true, 20]);
  assert.equal(applyToFoods(d, food(NOW + 3600000, 'f1'), NOW).at, NOW + 300000);
});

test('200 live own foods, and measures for 400 foods', () => {
  const full = foods(many(200, i => food(1, 'f' + i)));
  assert.throws(() => applyToFoods(full, food(1, 'one-more'), NOW), { code: 'too-many-diary-foods' });
  assert.ok(foods([food(2, 'f0'), { ...food(2, 'f1'), food: null }, food(2, 'one-more')], full).foods['one-more'].food);
  const all = foods(many(400, i => measures(1, 'f' + i)));
  assert.throws(() => applyToFoods(all, measures(1, 'one-more'), NOW), { code: 'too-many-diary-foods' });
  assert.equal(foods([measures(2, 'f0', [])], all).measures.f0.at, 2);
});

test('own food ids, removed ones included, stop at 1000', () => {
  const marks = freeze({ foods: Object.fromEntries(many(1000, i => ['f' + i, { at: 1, gone: true }])), measures: {} });
  for (const c of [{ ...food(1, 'one-more'), food: null }, food(1, 'one-more')])
    assert.throws(() => applyToFoods(marks, c, NOW), { code: 'too-many-diary-foods' });
  assert.ok(foods([food(2, 'f0')], marks).foods.f0.food);
  assert.equal(foods([{ ...food(2, 'f1'), food: null }], marks).foods.f1.at, 2);
});

test('a ref has at most 16 digits in each number', () => {
  const [most, over] = ['9'.repeat(16), '9'.repeat(17)];
  assert.equal(checkChange(day(1, `${most}:${most}:m1`), NOW), null);
  for (const ref of [`${over}:1:m1`, `1:${over}:m1`]) assert.equal(checkChange(day(1, ref), NOW), 'bad-menu');
});

test('a trainer reads from the link day, field by field, without notes', () => {
  const s = { secret: 'secret' };
  const dirty = { ...item, ...s, per100: { ...item.per100, ...s }, measure: { name: 'cup', grams: 100, count: 1, ...s } };
  const planItem = { ...dirty, subs: [{ ...dirty }, { text: 'fruit', kcal: 50, ...s }] };
  const dirtyMenu = { id: 'm1', name: 'Training', ...s, meals: [{ id: 'r1', name: 'Lunch', time: null, note: 'secret', ...s, items: [planItem] }] };
  const entry = { at: 1, name: 'Lunch', time: null, skipped: false, asPlanned: true, items: [dirty], note: 'secret', ...s };
  const m = freeze({ ...s, days: {
    '2026-12-26': { plan: { at: 1, ref: '1:1:old' }, meals: { lunch: entry } },
    '2026-12-27': { plan: { at: 2, ref: '1:2:m1', ...s }, meals: { lunch: entry, dinner: { at: 3, gone: true } }, ...s },
    '2026-12-28': { meals: { lunch: entry } },
  }, plans: { '1:1:old': dirtyMenu, '1:2:m1': dirtyMenu } });
  const out = projectDiary(m, '2026-12-27');
  const clean = { ...item, measure: { name: 'cup', grams: 100, count: 1 } };
  const sent = { at: 1, name: 'Lunch', time: null, skipped: false, asPlanned: true, items: [clean] };
  assert.ok(!JSON.stringify(out).includes('secret'));
  assert.deepEqual(out, {
    days: { '2026-12-27': { plan: { at: 2, ref: '1:2:m1' }, meals: { lunch: sent } }, '2026-12-28': { meals: { lunch: sent } } },
    // the menu only the earlier day used stays behind
    plans: { '1:2:m1': { id: 'm1', name: 'Training', meals: [{ id: 'r1', name: 'Lunch', time: null, items: [{ ...clean, subs: [clean, { text: 'fruit', kcal: 50 }] }] }] } },
  });
  assert.deepEqual(projectDiary(m, null), { days: {}, plans: {} });
});
