/* The diet plan document: a draft plus numbered published versions, and the own foods. Pure, no I/O. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DIET_LIMITS, FOODS_LIMITS, GOAL_LIMITS, checkPlan, isGoal, emptyDiet, saveDietDraft, publishDiet, restoreDiet, dietVersionOf, currentDiet, dietView, checkFoods } from '../diet.js';

const per100 = (over = {}) => ({ kcal: 100, p: 1, c: 2, f: 3, fib: 4, ...over });
const food = (over = {}) => ({ food: 'taco:1', name: 'Arroz', unit: 'g', per100: per100(), amount: 100, ...over });
const text = (over = {}) => ({ text: 'café', ...over });
const measure = (over = {}) => ({ name: 'colher', grams: 25, count: 2, ...over });
const meal = (over = {}, id = 'r1') => ({ id, name: 'Café', time: '07:00', note: '', items: [food()], ...over });
const menu = (over = {}, id = 'm1') => ({ id, name: 'Treino', meals: [meal({}, id + '-r')], ...over });
const plan = (over = {}) => ({ until: null, note: '', menus: [menu()], ...over });
const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const inMenu = over => plan({ menus: [menu(over)] });
const inMeal = over => inMenu({ meals: [meal(over)] });
const withItem = it => inMeal({ items: [it] });
const bytes = o => Buffer.byteLength(JSON.stringify(o));
const code = fn => { try { fn(); } catch (e) { return e.code; } return null; };
// Node 22 cannot stringify this; newer versions can, and then it is 400 000 bytes
const deep = () => JSON.parse('['.repeat(200000) + ']'.repeat(200000));
const DEEP = /^(bad-plan|too-big)$/;
const HOSTILE = [undefined, null, [], {}, '5', '', true, NaN, Infinity, JSON.parse('1e999')];

describe('diet limits and empty values', () => {
  it('exposes the limits and empty shapes verbatim', () => {
    assert.deepEqual(DIET_LIMITS, { menus: 7, meals: 12, items: 30, subs: 5, name: 40, text: 120, mealNote: 500, planNote: 2000, amount: 5000, bytes: 262144, versions: 50 });
    assert.deepEqual(FOODS_LIMITS, { foods: 1000, measures: 10, name: 80, measureName: 40 });
    assert.deepEqual(emptyDiet(), { _rev: 0, draft: { plan: null, updated: 0 }, versions: [], current: null });
    assert.notEqual(emptyDiet().versions, emptyDiet().versions);
  });
});

describe('checkPlan', () => {
  it('accepts a valid plan, with and without the optional parts', () => {
    assert.equal(checkPlan(plan()), null);
    assert.equal(checkPlan(plan({ until: '2028-02-29' })), null);
    assert.equal(checkPlan(inMeal({ time: null, items: [] })), null);
    assert.equal(checkPlan(inMeal({ time: '23:59' })), null);
    assert.equal(checkPlan(inMenu({ meals: [] })), null);
    assert.equal(checkPlan(withItem(food({ unit: 'ml', measure: measure() }))), null);
    assert.equal(checkPlan(withItem(text({ kcal: 0, subs: [food(), text()] }))), null);
    assert.equal(checkPlan(plan({ extra: 'kept' })), null);
  });

  // one row per limit: the maximum passes, one more is refused with its code
  const limits = [
    ['menus', 'too-many-menus', n => plan({ menus: many(n, i => menu({}, 'm' + i)) }), 7],
    ['meals', 'too-many-meals', n => inMenu({ meals: many(n, i => meal({}, 'r' + i)) }), 12],
    ['items', 'too-many-items', n => inMeal({ items: many(n, () => food()) }), 30],
    ['subs', 'too-many-subs', n => withItem(food({ subs: many(n, () => text()) })), 5],
    ['menu name', 'bad-name', n => inMenu({ name: 'x'.repeat(n) }), 40],
    ['meal name', 'bad-name', n => inMeal({ name: 'x'.repeat(n) }), 40],
    ['text', 'bad-item', n => withItem(text({ text: 'x'.repeat(n) })), 120],
    ['meal note', 'bad-plan', n => inMeal({ note: 'x'.repeat(n) }), 500],
    ['plan note', 'bad-plan', n => plan({ note: 'x'.repeat(n) }), 2000],
    ['amount', 'bad-item', n => withItem(food({ amount: n })), 5000],
    ['food id', 'bad-item', n => withItem(food({ food: 'x'.repeat(n) })), 64],
    ['food name', 'bad-item', n => withItem(food({ name: 'x'.repeat(n) })), 80],
    ['per100', 'bad-item', n => withItem(food({ per100: per100({ fib: n }) })), 10000],
    ['text value', 'bad-item', n => withItem(text({ kcal: n })), 100000],
    ['measure name', 'bad-item', n => withItem(food({ measure: measure({ name: 'x'.repeat(n) }) })), 40],
    ['measure grams', 'bad-item', n => withItem(food({ measure: measure({ grams: n }) })), 5000],
    ['measure count', 'bad-item', n => withItem(food({ measure: measure({ count: n }) })), 1000],
    ['menu id', 'bad-plan', n => inMenu({ id: 'x'.repeat(n) }), 64],
  ];
  for (const [what, refused, make, max] of limits)
    it(`${what}: ${max} passes, ${max + 1} is ${refused}`, () => {
      assert.equal(checkPlan(make(max)), null);
      assert.equal(checkPlan(make(max + 1)), refused);
    });

  it('refuses a sub over its own limits and a sub with subs', () => {
    for (const sub of [food({ amount: 0 }), food({ name: '' }), text({ text: '' }), food({ subs: [] }), text({ subs: [text()] }), null, [], 'x', {}])
      assert.equal(checkPlan(withItem(food({ subs: [sub] }))), 'bad-item', JSON.stringify(sub));
    for (const subs of [null, {}, 'x', 0]) assert.equal(checkPlan(withItem(food({ subs }))), 'bad-item', String(subs));
  });

  it('refuses the size over 262144 bytes, counted in bytes', () => {
    const fat = n => plan({ pad: 'x'.repeat(n) });
    const free = DIET_LIMITS.bytes - bytes(fat(0));
    assert.equal(checkPlan(fat(free)), null);
    assert.equal(checkPlan(fat(free + 1)), 'too-big');
    assert.equal(checkPlan(plan({ pad: 'é'.repeat(free) })), 'too-big');
  });

  it('refuses bad values', () => {
    for (const p of [...HOSTILE, 'x', 3]) assert.equal(checkPlan(p), 'bad-plan', String(p));
    for (const until of ['2026-02-30', '2026-13-01', '', 20260101, undefined]) assert.equal(checkPlan(plan({ until })), 'bad-plan', String(until));
    for (const time of ['24:00', '12:60', '7:00', '', ['07:00'], 700, undefined]) assert.equal(checkPlan(inMeal({ time })), 'bad-plan', String(time));
    for (const note of [null, undefined, 5, []]) {
      assert.equal(checkPlan(plan({ note })), 'bad-plan');
      assert.equal(checkPlan(inMeal({ note })), 'bad-plan');
    }
    for (const menus of [...HOSTILE]) assert.equal(checkPlan(plan({ menus })), 'bad-plan', String(menus));
    for (const x of [null, [], 'x', 5]) {
      assert.equal(checkPlan(plan({ menus: [x] })), 'bad-plan');
      assert.equal(checkPlan(inMenu({ meals: [x] })), 'bad-plan');
      assert.equal(checkPlan(inMeal({ items: [x] })), 'bad-item');
    }
    for (const x of [null, {}, 'x', undefined]) {
      assert.equal(checkPlan(inMenu({ meals: x })), 'bad-plan');
      assert.equal(checkPlan(inMeal({ items: x })), 'bad-plan');
    }
    for (const id of ['', 'a b', 5, ['m1'], null, undefined]) {
      assert.equal(checkPlan(inMenu({ id })), 'bad-plan', String(id));
      assert.equal(checkPlan(inMeal({ id })), 'bad-plan', String(id));
    }
    for (const name of [...HOSTILE.filter(v => v !== '5'), '   ', ['a']]) {
      assert.equal(checkPlan(inMenu({ name })), 'bad-name', String(name));
      assert.equal(checkPlan(inMeal({ name })), 'bad-name', String(name));
    }
  });

  it('counts menu and meal names after trimming', () => {
    for (const make of [name => inMenu({ name }), name => inMeal({ name })]) {
      assert.equal(checkPlan(make('  ' + 'x'.repeat(40) + '  ')), null);
      assert.equal(checkPlan(make('  ' + 'x'.repeat(41) + '  ')), 'bad-name');
    }
  });

  it('refuses a repeated menu or meal id', () => {
    assert.equal(checkPlan(plan({ menus: [menu(), menu()] })), 'bad-plan');
    assert.equal(checkPlan(plan({ menus: [menu({ meals: [meal()] }, 'a'), menu({ meals: [meal()] }, 'b')] })), 'bad-plan');
  });

  it('refuses a bad item', () => {
    const bad = [
      food({ amount: 0 }), food({ amount: -1 }), food({ amount: '100' }), food({ amount: Infinity }), food({ amount: NaN }), food({ amount: undefined }),
      food({ food: '' }), food({ food: 5 }), food({ food: null }), food({ name: '  ' }), food({ name: ['a'] }),
      food({ unit: 'kg' }), food({ unit: ['g'] }), food({ unit: undefined }),
      food({ per100: undefined }), food({ per100: [] }), food({ per100: per100({ kcal: -1 }) }), food({ per100: per100({ p: '1' }) }),
      food({ per100: per100({ c: Infinity }) }), food({ per100: per100({ fib: undefined }) }),
      food({ measure: null }), food({ measure: [] }), food({ measure: measure({ grams: 0 }) }), food({ measure: measure({ count: 0 }) }),
      food({ measure: measure({ count: '2' }) }), food({ measure: measure({ name: '' }) }),
      text({ text: '' }), text({ text: '  ' }), text({ text: 5 }), text({ kcal: -1 }), text({ p: '1' }), text({ c: null }), text({ f: NaN }),
      { ...food(), text: 'both' }, { kcal: 1 }, {},
    ];
    for (const item of bad) assert.equal(checkPlan(withItem(item)), 'bad-item', JSON.stringify(item));
    assert.equal(checkPlan(JSON.parse(JSON.stringify(withItem(food())).replace('"per100":{', '"per100":{"__proto__":{"kcal":1},'))), null);
    const proto = JSON.parse(JSON.stringify(withItem(food({ per100: 0 }))).replace('"per100":0', '"per100":{"__proto__":{"kcal":1,"p":1,"c":1,"f":1,"fib":1}}'));
    assert.equal(checkPlan(proto), 'bad-item');
    assert.equal(checkPlan(withItem(JSON.parse('{"__proto__":{"text":"x"}}'))), 'bad-item');
  });

  it('huge nesting or a cycle is a code, never a throw', () => {
    assert.match(checkPlan(plan({ pad: deep() })), DEEP);
    assert.match(checkPlan(inMeal({ items: deep() })), /^(bad-plan|bad-item|too-big)$/);
    const loop = plan();
    loop.self = loop;
    assert.equal(checkPlan(loop), 'bad-plan');
  });
});

describe('goal of a menu', () => {
  const planWith = goal => inMenu({ goal });

  it('takes the five fields up to their limits, 0 and {} included', () => {
    assert.deepEqual(GOAL_LIMITS, { kcal: 20000, p: 2000, c: 2000, f: 2000, water: 20000 });
    assert.equal(checkPlan(planWith({ kcal: 2000, p: 140, c: 180, f: 55, water: 2500 })), null);
    for (const ok of [{ kcal: 0 }, {}, GOAL_LIMITS]) assert.equal(checkPlan(planWith(ok)), null, JSON.stringify(ok));
  });

  it('refuses anything else with bad-goal', () => {
    const bad = [{ kcal: 20001 }, { p: 2001 }, { p: -1 }, { x: 1 }, { fib: 1 }, { kcal: '2000' }, { kcal: NaN }, null, [], 5, JSON.parse('{"__proto__":1}')];
    for (const goal of bad) {
      assert.equal(checkPlan(planWith(goal)), 'bad-goal', JSON.stringify(goal));
      assert.equal(isGoal(goal), false, JSON.stringify(goal));
    }
  });

  it('is enough to publish without a single food, an empty one is not', () => {
    const only = goal => saveDietDraft(emptyDiet(), inMenu({ meals: [], goal }), 1);
    assert.equal(publishDiet(only({ kcal: 2000 }), '', 2).current, 1);
    assert.equal(code(() => publishDiet(only({}), '', 2)), 'empty-draft');
    assert.equal(code(() => publishDiet(only(undefined), '', 2)), 'empty-draft');
  });
});

const published = (n = 1, keep) => {
  let doc = emptyDiet();
  for (let i = 1; i <= n; i++) doc = publishDiet(saveDietDraft(doc, plan({ note: 'v' + i }), i), 'n' + i, i * 10, keep);
  return doc;
};

describe('saveDietDraft', () => {
  it('replaces the draft, stamps it, and leaves the arguments alone', () => {
    const doc = emptyDiet(), p = plan();
    const snap = JSON.stringify([doc, p]);
    const next = saveDietDraft(doc, p, 500);
    assert.equal(JSON.stringify([doc, p]), snap);
    assert.deepEqual(next.draft, { plan: p, updated: 500 });
    next.draft.plan.menus[0].name = 'changed';
    assert.equal(p.menus[0].name, 'Treino');
  });

  it('refuses with a code, null included', () => {
    assert.equal(code(() => saveDietDraft(emptyDiet(), null, 1)), 'bad-plan');
    assert.equal(code(() => saveDietDraft(emptyDiet(), inMenu({ name: '' }), 1)), 'bad-name');
    assert.match(code(() => saveDietDraft(emptyDiet(), plan({ pad: deep() }), 1)), DEEP);
  });
});

describe('publishDiet', () => {
  it('numbers the versions, sets current and copies the plan', () => {
    const doc = published(3);
    assert.deepEqual(doc.versions.map(v => [v.v, v.at, v.note]), [[1, 10, 'n1'], [2, 20, 'n2'], [3, 30, 'n3']]);
    assert.equal(doc.current, 3);
    assert.deepEqual(doc.versions[2].plan, doc.draft.plan);
    doc.versions[2].plan.menus[0].name = 'changed';
    assert.equal(doc.draft.plan.menus[0].name, 'Treino');
  });

  it('trims the note and cuts it at 200', () => {
    const doc = saveDietDraft(emptyDiet(), plan(), 1);
    assert.equal(publishDiet(doc, '  ' + 'a'.repeat(300), 2).versions[0].note, 'a'.repeat(200));
    for (const note of [undefined, null, 5, {}]) assert.equal(publishDiet(doc, note, 2).versions[0].note, '');
  });

  it('refuses a draft with no item, or none at all, as empty-draft', () => {
    assert.equal(code(() => publishDiet(emptyDiet(), '', 1)), 'empty-draft');
    for (const p of [inMeal({ items: [] }), inMenu({ meals: [] })])
      assert.equal(code(() => publishDiet(saveDietDraft(emptyDiet(), p, 1), '', 2)), 'empty-draft');
  });

  it('refuses a stored draft that no longer passes the check', () => {
    assert.equal(code(() => publishDiet({ ...emptyDiet(), draft: { plan: inMenu({ name: '' }), updated: 1 } }, '', 2)), 'bad-name');
  });

  it('the 51st version removes the oldest', () => {
    const doc = published(51);
    assert.equal(doc.versions.length, 50);
    assert.equal(doc.versions[0].v, 2);
    assert.equal(doc.current, 51);
  });

  it('pruning leaves the version it is told to keep', () => {
    const doc = published(60, 1);
    assert.equal(doc.versions.length, 50);
    assert.equal(doc.versions[0].v, 1);
    assert.equal(doc.versions[1].v, 12);
    assert.equal(doc.current, 60);
  });
});

describe('restoreDiet, dietVersionOf, currentDiet, dietView', () => {
  it('copies the version into the draft without a new version or current', () => {
    const doc = published(2);
    const snap = JSON.stringify(doc);
    const back = restoreDiet(doc, 1, 99);
    assert.equal(JSON.stringify(doc), snap);
    assert.equal(back.draft.plan.note, 'v1');
    assert.equal(back.draft.updated, 99);
    assert.equal(back.current, 2);
    assert.equal(back.versions.length, 2);
    back.draft.plan.menus[0].name = 'changed';
    assert.equal(back.versions[0].plan.menus[0].name, 'Treino');
  });

  it('an unknown version is no-such-version', () => {
    for (const v of [9, '1', null, undefined]) assert.equal(code(() => restoreDiet(published(), v, 1)), 'no-such-version');
  });

  it('dietVersionOf and currentDiet give copies or null', () => {
    const doc = published(2);
    assert.equal(dietVersionOf(doc, 1).note, 'n1');
    assert.equal(dietVersionOf(doc, 7), null);
    assert.equal(currentDiet(doc).v, 2);
    assert.equal(currentDiet(emptyDiet()), null);
    currentDiet(doc).plan.menus[0].name = 'changed';
    assert.equal(doc.versions[1].plan.menus[0].name, 'Treino');
  });

  it('dietView leaves out the plans of the versions', () => {
    const doc = { ...published(2), _rev: 4 };
    const snap = JSON.stringify(doc);
    const view = dietView(doc);
    assert.deepEqual(view, { _rev: 4, draft: doc.draft, current: 2, versions: [{ v: 1, at: 10, note: 'n1' }, { v: 2, at: 20, note: 'n2' }] });
    view.draft.plan.menus[0].name = 'changed';
    assert.equal(JSON.stringify(doc), snap);
    assert.deepEqual(dietView(emptyDiet()).draft, { plan: null, updated: 0 });
  });
});

describe('checkFoods', () => {
  const own = (over = {}, id = 'own:a') => ({ id, name: 'Leite', unit: 'ml', per100: per100(), ...over });
  const doc = (foods = [own()], measures = {}) => ({ _rev: 0, foods, measures });
  const m = (over = {}) => ({ name: 'copo', grams: 200, ...over });

  it('accepts an empty and a full document', () => {
    assert.equal(checkFoods(doc([])), null);
    assert.equal(checkFoods(doc([own()], { 'own:a': [m()], 'taco:1': [] })), null);
  });

  it('counts: 1000 foods and 10 measures pass, one more is refused', () => {
    const foods = n => doc(many(n, i => own({}, 'own:' + i)));
    assert.equal(checkFoods(foods(1000)), null);
    assert.equal(checkFoods(foods(1001)), 'too-many-foods');
    assert.equal(checkFoods(doc([], { 'taco:1': many(10, () => m()) })), null);
    assert.equal(checkFoods(doc([], { 'taco:1': many(11, () => m()) })), 'bad-foods');
  });

  it('text and number limits', () => {
    for (const [make, max] of [
      [n => doc([own({ name: 'x'.repeat(n) })]), 80], [n => doc([own({}, 'x'.repeat(n))]), 64],
      [n => doc([own({ per100: per100({ kcal: n }) })]), 10000],
      [n => doc([], { a: [m({ name: 'x'.repeat(n) })] }), 40], [n => doc([], { a: [m({ grams: n })] }), 5000],
    ]) {
      assert.equal(checkFoods(make(max)), null);
      assert.equal(checkFoods(make(max + 1)), 'bad-foods');
    }
  });

  it('refuses hostile values with a code', () => {
    for (const x of [...HOSTILE, 'x', 3]) assert.equal(checkFoods(x), 'bad-foods', String(x));
    for (const foods of [null, {}, 'x', undefined]) assert.equal(checkFoods({ foods, measures: {} }), 'bad-foods');
    for (const measures of [null, [], 'x', undefined]) assert.equal(checkFoods({ foods: [], measures }), 'bad-foods');
    for (const food of [null, [], 'x', own({ id: '' }), own({ id: 5 }), own({ name: '  ' }), own({ unit: 'kg' }), own({ per100: null }), own({ per100: per100({ p: -1 }) }), own({ per100: per100({ p: '1' }) })])
      assert.equal(checkFoods(doc([food])), 'bad-foods', JSON.stringify(food));
    assert.equal(checkFoods(doc([own(), own()])), 'bad-foods');
    for (const list of [null, {}, 'x', [null], [m({ grams: 0 })], [m({ grams: '5' })], [m({ grams: Infinity })], [m({ name: '' })]])
      assert.equal(checkFoods(doc([], { a: list })), 'bad-foods', JSON.stringify(list));
    assert.equal(checkFoods({ foods: deep(), measures: {} }), 'bad-foods');
    assert.equal(checkFoods(doc([], { a: deep() })), 'bad-foods');
    assert.doesNotThrow(() => checkFoods({ ...doc(), pad: deep() }));
  });

  it('is not fooled by __proto__ keys', () => {
    assert.equal(checkFoods(JSON.parse('{"foods":[],"measures":{"__proto__":"x"}}')), 'bad-foods');
    assert.equal(checkFoods(JSON.parse('{"foods":[],"measures":{"__proto__":[{"name":"a","grams":-1}]}}')), 'bad-foods');
    assert.equal(checkFoods(JSON.parse('{"__proto__":{"foods":[],"measures":{}}}')), 'bad-foods');
  });
});
