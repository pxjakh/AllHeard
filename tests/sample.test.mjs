import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleState } from '../src/sample.js';
import { validateState } from '../src/store.js';
import { ALLERGENS, isToken, previewSwap, recipeAllergens, shiftStatus } from '../src/engine.js';

const state = sampleState();
const ingredient = (id) => state.ingredients.find((item) => item.id === id);
const using = (id) => state.dishes.filter((dish) => dish.ingredientIds.includes(id)).map((dish) => dish.id).sort();
const PESTO_DISHES = ['caprese-sandwich', 'chicken-flatbread', 'green-bowl', 'pesto-pasta'];

test('the sample passes validation', () => {
  assert.deepEqual(validateState(state), { ok: true, errors: [] });
});

test('each call returns a separate, identical copy', () => {
  const first = sampleState();
  const second = sampleState();
  assert.deepEqual(first, second);
  first.ingredients[0].allergens.push('soy');
  first.dishes[0].ingredientIds.length = 0;
  first.people[0].onShift = false;
  first.shift.log.push({});
  first.restaurant.name = 'Changed';
  assert.deepEqual(sampleState(), second);
});

test('the shift starts clean', () => {
  assert.equal(state.restaurant.name, 'Marigold Cafe');
  assert.deepEqual(state.shift, {
    startedAt: '2026-03-14T15:00:00.000Z', nextId: 1, swaps: [], confirmations: [], log: [],
  });
  assert.equal(shiftStatus(state).changes, 0);
  assert.equal(shiftStatus(state).allHeard, true);
});

test('the menu covers the five sections in order', () => {
  assert.deepEqual([...new Set(state.dishes.map((dish) => dish.section))],
    ['Breakfast', 'Sandwiches', 'Bowls and salads', 'Mains', 'Sweets']);
  assert.equal(state.dishes.length, 14);
  assert.ok(state.ingredients.length >= 40);
});

test('all nine allergens are on the menu, always as specific tokens', () => {
  const tokens = state.dishes.flatMap((dish) => dish.ingredientIds).flatMap((id) => ingredient(id).allergens);
  assert.ok(state.ingredients.flatMap((item) => item.allergens).every(isToken));
  assert.deepEqual([...new Set(tokens.map((token) => token.split(':')[0]))].sort(),
    ALLERGENS.map(({ id }) => id).sort());
});

test('names are unique and ingredient names are lower case', () => {
  for (const list of [state.ingredients, state.dishes, state.people]) {
    assert.equal(new Set(list.map((item) => item.name.toLowerCase())).size, list.length);
  }
  for (const { name } of state.ingredients) assert.equal(name, name.toLowerCase());
});

test('stand-ins are not on the menu yet, and only the backup bun is unchecked', () => {
  for (const id of ['cashew-pesto', 'candied-cashews', 'tamari', 'backup-bun', 'sunflower-oil', 'oat-milk']) {
    assert.ok(ingredient(id), id);
    assert.deepEqual(using(id), [], id);
  }
  assert.deepEqual(state.ingredients.filter((item) => !item.checked).map((item) => item.id), ['backup-bun']);
});

test('the team matches the contract', () => {
  assert.deepEqual(state.people.map(({ id, name, role, onShift }) => [id, name, role, onShift]), [
    ['maya', 'Maya', 'Kitchen lead', true],
    ['theo', 'Theo', 'Server', true],
    ['priya', 'Priya', 'Server', true],
    ['sam', 'Sam', 'Server', true],
    ['jonah', 'Jonah', 'Server', false],
  ]);
});

test('basil pesto is in exactly four dishes, none with a tree nut', () => {
  assert.deepEqual(using('basil-pesto'), PESTO_DISHES);
  for (const id of PESTO_DISHES) {
    assert.ok(!recipeAllergens(state, id).tokens.some((token) => token.startsWith('tree-nuts')), id);
  }
});

// Each contract swap: the dishes it reaches and what changes in every one of them.
const SWAPS = [
  ['basil-pesto', 'cashew-pesto', PESTO_DISHES, 'alert', ['tree-nuts:cashew'], [], []],
  ['candied-walnuts', 'candied-cashews', ['beet-salad', 'maple-oatmeal'], 'alert', ['tree-nuts:cashew'], ['tree-nuts:walnut'], []],
  ['soy-sauce', 'tamari', ['peanut-noodles', 'shrimp-rice-bowl'], 'removed', [], ['wheat'], []],
  ['canola-oil', 'sunflower-oil', ['fish-and-chips', 'shrimp-rice-bowl'], 'same', [], [], []],
];

for (const [outId, inId, dishIds, severity, gained, lost, unverified] of SWAPS) {
  test(`${outId} replaced by ${inId}`, () => {
    const preview = previewSwap(state, { outId, inId });
    assert.equal(preview.ok, true, preview.error);
    assert.equal(preview.severity, severity);
    assert.deepEqual(preview.impacts.map((impact) => impact.dishId).sort(), dishIds);
    for (const impact of preview.impacts) {
      assert.deepEqual([impact.gained, impact.lost, impact.unverified, impact.severity],
        [gained, lost, unverified, severity], impact.dishId);
    }
  });
}

test('brioche-bun replaced by backup-bun is unverified, never clear', () => {
  const preview = previewSwap(state, { outId: 'brioche-bun', inId: 'backup-bun' });
  assert.equal(preview.severity, 'unverified');
  assert.deepEqual(preview.impacts.map((impact) => impact.dishId).sort(), ['cafe-burger', 'egg-sandwich']);
  for (const impact of preview.impacts) {
    assert.deepEqual(impact.gained, []);
    assert.deepEqual(impact.unverified, ['backup-bun']);
    assert.equal(impact.severity, 'unverified');
  }
});
