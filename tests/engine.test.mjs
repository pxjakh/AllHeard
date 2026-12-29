import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as engine from '../src/engine.js';

const {
  ALLERGENS, isToken, tokenLabel, listLabels, getIngredient, getDish, getPerson, getSwap, currentIngredients,
  dishAllergens, recipeAllergens, dishesUsing, previewSwap, logSwap, canUndo, undoSwap, needsConfirmation,
  pendingFor, personStatus, shiftStatus, guestScript, readBack, answerReadBack, guestCheck, saveIngredient,
  saveDish, savePerson, removeIngredient, removeDish, removePerson, setOnShift, reconcile, newShift,
} = engine;

// ---------------------------------------------------------------- fixture

const NOW = '2025-06-01T09:00:00.000Z';
const LATER = '2025-06-01T10:00:00.000Z';

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const item = (id, name, allergens = [], checked = true) => ({ id, name, allergens, checked });
const dish = (id, name, ...ingredientIds) => ({ id, name, section: 'Mains', ingredientIds });
const person = (id, name, onShift = true) => ({ id, name, role: 'Server', onShift });

/** Always deeply frozen, so any mutation of input throws. */
function fixture() {
  return deepFreeze({
    version: 1,
    restaurant: { name: 'Test Cafe' },
    ingredients: [
      item('basil', 'Basil pesto', ['milk']),
      item('cashew', 'Cashew pesto', ['milk', 'tree-nuts:cashew']),
      item('vegan', 'Vegan pesto', ['soy']),
      item('walnuts', 'Candied walnuts', ['tree-nuts:walnut']),
      item('cashews', 'Candied cashews', ['tree-nuts:cashew']),
      item('soy-sauce', 'Soy sauce', ['wheat', 'soy']),
      item('tamari', 'Tamari', ['soy']),
      item('brioche', 'Brioche bun', ['milk', 'eggs', 'wheat']),
      item('backup', 'Backup bun', [], false),
      item('canola', 'Canola oil'),
      item('sunflower', 'Sunflower oil'),
      item('cod', 'Cod', ['fish:cod']),
      item('salmon', 'Salmon', ['fish:salmon']),
      item('pasta', 'Pasta', ['wheat']),
      item('feta', 'Feta', ['milk']),
      item('lettuce', 'Lettuce'),
      item('spare', 'Spare sauce', ['sesame']),
    ],
    dishes: [
      dish('pesto-pasta', 'Pesto Pasta', 'basil', 'pasta'),
      dish('green-bowl', 'The Green Bowl', 'basil', 'lettuce'),
      dish('beet-salad', 'Beet Salad', 'walnuts', 'lettuce'),
      dish('stir-fry', 'Stir Fry', 'soy-sauce', 'canola'),
      dish('noodles', 'Noodles', 'soy-sauce', 'pasta'),
      dish('burger', 'Burger', 'brioche', 'lettuce'),
      dish('fish-tacos', 'Fish Tacos', 'cod', 'lettuce'),
      dish('plain-salad', 'Plain Salad', 'lettuce'),
    ],
    people: [person('maya', 'Maya'), person('theo', 'Theo'), person('jonah', 'Jonah', false)],
    shift: { startedAt: NOW, nextId: 1, swaps: [], confirmations: [], log: [] },
  });
}

const swap = (state, outId, inId, dishIds) =>
  deepFreeze(logSwap(state, { outId, inId, dishIds, by: 'Maya' }, NOW));
const undo = (state, id) => deepFreeze(undoSwap(state, id, LATER));
const answer = (state, personId, swapId, kind, correct = true) => {
  const { answerIndex } = readBack(state, swapId, kind);
  const optionIndex = correct ? answerIndex : (answerIndex + 1) % 3;
  return deepFreeze(answerReadBack(state, { personId, swapId, kind, optionIndex }, LATER));
};
const confirm = (state, personId, swapId, kind = 'swap') => answer(state, personId, swapId, kind).state;
const edit = (state, id, changes) =>
  deepFreeze(saveIngredient(state, { ...getIngredient(state, id), ...changes }, LATER));
const lastLog = (state) => state.shift.log.at(-1);

const PESTO = 'Heads up: today the Pesto Pasta is made with cashew pesto instead of basil pesto, so it now contains cashew (tree nut).';

// ---------------------------------------------------------------- tests

describe('tokens and labels', () => {
  test('lists the nine allergens in US label order', () => {
    assert.deepEqual(ALLERGENS.map((a) => a.id),
      ['milk', 'eggs', 'fish', 'shellfish', 'tree-nuts', 'peanuts', 'wheat', 'soy', 'sesame']);
    assert.deepEqual(ALLERGENS.filter((a) => a.needsKind).map((a) => a.id), ['fish', 'shellfish', 'tree-nuts']);
  });

  test('accepts plain tokens and specific kinds', () => {
    for (const token of ['milk', 'sesame', 'tree-nuts:cashew', 'fish:cod', 'shellfish:shrimp', 'tree-nuts:brazil nut']) {
      assert.equal(isToken(token), true, token);
    }
  });

  test('rejects bare groups, unknown words and malformed values', () => {
    for (const token of ['tree-nuts', 'fish', 'shellfish:', 'fish: cod', 'fish:cod:x', 'milk:goat', 'gluten', '', null, 7, 'Milk']) {
      assert.equal(isToken(token), false, String(token));
    }
  });

  test('labels tokens and joins lists', () => {
    assert.equal(tokenLabel('tree-nuts:cashew'), 'cashew (tree nut)');
    assert.equal(tokenLabel('fish:cod'), 'cod (fish)');
    assert.equal(tokenLabel('shellfish:shrimp'), 'shrimp (shellfish)');
    assert.equal(listLabels([]), '');
    assert.equal(listLabels(['milk', 'soy']), 'milk and soy');
    assert.equal(listLabels(['milk', 'soy', 'tree-nuts:cashew']), 'milk, soy and cashew (tree nut)');
  });

  test('lookups return null for unknown ids', () => {
    const state = fixture();
    assert.equal(getDish(state, 'burger').name, 'Burger');
    for (const get of [getIngredient, getDish, getPerson, getSwap]) assert.equal(get(state, 'nope'), null);
  });
});

describe('rule 1: current ingredients', () => {
  test('replays an active swap and leaves the recipe alone', () => {
    const state = swap(fixture(), 'basil', 'cashew');
    assert.deepEqual(currentIngredients(state, 'pesto-pasta'), ['cashew', 'pasta']);
    assert.deepEqual(getDish(state, 'pesto-pasta').ingredientIds, ['basil', 'pasta']);
    assert.deepEqual(recipeAllergens(state, 'pesto-pasta').tokens, ['milk', 'wheat']);
    assert.deepEqual(dishAllergens(state, 'pesto-pasta').tokens, ['milk', 'tree-nuts:cashew', 'wheat']);
  });

  test('touches only the chosen dishes', () => {
    const state = swap(fixture(), 'basil', 'cashew', ['green-bowl']);
    assert.deepEqual(dishesUsing(state, 'basil'), ['pesto-pasta']);
    assert.deepEqual(dishesUsing(state, 'cashew'), ['green-bowl']);
  });

  test('chains swaps in logged order', () => {
    const state = swap(swap(fixture(), 'basil', 'cashew'), 'cashew', 'vegan', ['green-bowl']);
    assert.deepEqual(currentIngredients(state, 'green-bowl'), ['vegan', 'lettuce']);
    assert.deepEqual(currentIngredients(state, 'pesto-pasta'), ['cashew', 'pasta']);
  });

  test('removes duplicates when the replacement is already in the dish', () => {
    const state = swap(fixture(), 'basil', 'lettuce', ['green-bowl']);
    assert.deepEqual(currentIngredients(state, 'green-bowl'), ['lettuce']);
  });

  test('ignores undone swaps', () => {
    const state = undo(swap(fixture(), 'basil', 'cashew'), 's1');
    assert.deepEqual(currentIngredients(state, 'pesto-pasta'), ['basil', 'pasta']);
  });

  test('reports unchecked ingredients', () => {
    const state = swap(fixture(), 'brioche', 'backup');
    assert.deepEqual(dishAllergens(state, 'burger'), { tokens: [], unverified: ['backup'] });
  });
});

describe('rule 2: impacts', () => {
  const only = (outId, inId) => previewSwap(fixture(), { outId, inId });

  test('a new allergen is an alert, for every dish that uses the ingredient', () => {
    const preview = only('basil', 'cashew');
    assert.equal(preview.ok, true);
    assert.equal(preview.error, null);
    assert.equal(preview.severity, 'alert');
    assert.deepEqual(preview.impacts[0],
      { dishId: 'pesto-pasta', gained: ['tree-nuts:cashew'], lost: [], unverified: [], severity: 'alert' });
    assert.deepEqual(preview.impacts.map((i) => i.dishId), ['pesto-pasta', 'green-bowl']);
  });

  test('a different nut is a change even though the group stays', () => {
    const [impact] = only('walnuts', 'cashews').impacts;
    assert.deepEqual([impact.gained, impact.lost], [['tree-nuts:cashew'], ['tree-nuts:walnut']]);
    assert.equal(impact.severity, 'alert');
  });

  test('wheat goes only where nothing else brings it, and the worst severity wins', () => {
    const preview = only('soy-sauce', 'tamari');
    assert.deepEqual(preview.impacts.map((i) => i.severity), ['removed', 'same']);
    assert.equal(preview.severity, 'removed');
  });

  test('an unchecked replacement is unverified, never clear', () => {
    const [impact] = only('brioche', 'backup').impacts;
    assert.equal(impact.severity, 'unverified');
    assert.deepEqual(impact.unverified, ['backup']);
    assert.deepEqual(impact.lost, ['milk', 'eggs', 'wheat']);
  });

  test('an unchecked replacement with a known allergen is an alert and still unverified', () => {
    const state = edit(fixture(), 'backup', { allergens: ['sesame'] });
    const [impact] = previewSwap(state, { outId: 'brioche', inId: 'backup' }).impacts;
    assert.equal(impact.severity, 'alert');
    assert.deepEqual(impact.unverified, ['backup']);
  });

  test('a swap with no allergen change is the same', () => {
    assert.equal(only('canola', 'sunflower').severity, 'same');
  });

  test('a second swap is compared with the dish after the first', () => {
    const state = swap(swap(fixture(), 'basil', 'cashew'), 'cashew', 'vegan');
    const [impact] = getSwap(state, 's2').impacts;
    assert.deepEqual([impact.gained, impact.lost], [['soy'], ['milk', 'tree-nuts:cashew']]);
  });
});

describe('previewSwap errors', () => {
  const cases = {
    'same ingredient': { outId: 'basil', inId: 'basil' },
    'unknown outgoing ingredient': { outId: 'nope', inId: 'basil' },
    'unknown replacement': { outId: 'basil', inId: 'nope' },
    'ingredient no dish uses': { outId: 'spare', inId: 'basil' },
    'no dishes chosen': { outId: 'basil', inId: 'cashew', dishIds: [] },
    'unknown dish': { outId: 'basil', inId: 'cashew', dishIds: ['nope'] },
    'dish without the ingredient': { outId: 'basil', inId: 'cashew', dishIds: ['pesto-pasta', 'burger'] },
  };
  for (const [name, input] of Object.entries(cases)) {
    test(name, () => {
      const preview = previewSwap(fixture(), input);
      assert.equal(preview.ok, false);
      assert.match(preview.error, /^\p{Lu}.*\.$/u);
      assert.deepEqual(preview.impacts, []);
      assert.throws(() => logSwap(fixture(), { ...input, by: 'Maya' }, NOW), { message: preview.error });
    });
  }

  test('the same swap cannot be logged twice for the same dishes', () => {
    const state = swap(fixture(), 'basil', 'cashew');
    assert.match(previewSwap(state, { outId: 'basil', inId: 'cashew' }).error, /No dish uses basil pesto/);
  });
});

describe('logSwap', () => {
  test('records the swap, the next id and a readable log line', () => {
    const state = swap(fixture(), 'basil', 'cashew');
    const [logged] = state.shift.swaps;
    assert.equal(state.shift.nextId, 2);
    assert.deepEqual({ ...logged, impacts: logged.impacts.length }, {
      id: 's1', outId: 'basil', inId: 'cashew', dishIds: ['pesto-pasta', 'green-bowl'],
      by: 'Maya', at: NOW, rev: 1, impacts: 2, undoneAt: null,
    });
    assert.deepEqual(lastLog(state), {
      at: NOW, type: 'swap', text: 'Maya replaced basil pesto with cashew pesto in 2 dishes. Added: cashew (tree nut).',
    });
  });

  test('log lines cover one dish, unread labels, removals and no change', () => {
    const text = (outId, inId) => lastLog(swap(fixture(), outId, inId)).text;
    assert.equal(text('brioche', 'backup'), 'Maya replaced brioche bun with backup bun in 1 dish. Label not read yet: backup bun.');
    assert.match(text('soy-sauce', 'tamari'), /No longer listed: wheat\.$/);
    assert.match(text('canola', 'sunflower'), /No change to the listed allergens\.$/);
  });

  test('accepts a person id as the author and logs their name', () => {
    const state = logSwap(fixture(), { outId: 'canola', inId: 'sunflower', by: 'theo' }, NOW);
    assert.match(lastLog(state).text, /^Theo replaced/);
  });

  test('needs an author and a valid time', () => {
    const input = { outId: 'canola', inId: 'sunflower' };
    assert.throws(() => logSwap(fixture(), { ...input, by: ' ' }, NOW), /Enter a name/);
    assert.throws(() => logSwap(fixture(), { ...input, by: 'Maya' }, 'soon'), /valid time/);
  });
});

describe('rules 3 and 4: who must confirm', () => {
  test('a swap without allergen changes needs no confirmation', () => {
    const state = swap(fixture(), 'canola', 'sunflower');
    assert.equal(needsConfirmation(getSwap(state, 's1')), false);
    assert.deepEqual(pendingFor(state, 'maya'), []);
    assert.deepEqual(shiftStatus(state), { changes: 0, heard: 2, total: 2, waiting: [], allHeard: true });
  });

  test('everyone on shift owes each changed swap, including the person who logged it', () => {
    const state = swap(swap(fixture(), 'basil', 'cashew'), 'soy-sauce', 'tamari');
    const both = [{ swapId: 's1', kind: 'swap' }, { swapId: 's2', kind: 'swap' }];
    assert.deepEqual(pendingFor(state, 'maya'), both);
    assert.deepEqual(pendingFor(state, 'theo'), both);
    assert.deepEqual(pendingFor(state, 'jonah'), []);
    assert.deepEqual(pendingFor(state, 'nobody'), []);
  });

  test('statuses move from waiting to heard', () => {
    let state = confirm(swap(fixture(), 'basil', 'cashew'), 'maya', 's1');
    assert.equal(personStatus(state, 'maya'), 'heard');
    assert.equal(personStatus(state, 'theo'), 'waiting');
    assert.equal(personStatus(state, 'jonah'), 'off');
    assert.deepEqual(shiftStatus(state), { changes: 1, heard: 1, total: 2, waiting: ['theo'], allHeard: false });
    state = confirm(state, 'theo', 's1');
    assert.equal(shiftStatus(state).allHeard, true);
  });
});

describe('rules 5 and 6: undo', () => {
  test('only people who confirmed the swap must confirm the undo', () => {
    let state = undo(confirm(swap(fixture(), 'basil', 'cashew'), 'maya', 's1'), 's1');
    assert.deepEqual(pendingFor(state, 'maya'), [{ swapId: 's1', kind: 'undo' }]);
    assert.deepEqual(pendingFor(state, 'theo'), []);
    assert.equal(shiftStatus(state).changes, 0);
    assert.equal(shiftStatus(state).allHeard, false);
    state = confirm(state, 'maya', 's1', 'undo');
    assert.deepEqual(pendingFor(state, 'maya'), []);
  });

  test('someone who only heard an earlier revision still hears about the undo', () => {
    let state = confirm(swap(fixture(), 'basil', 'cashew'), 'maya', 's1');
    state = undo(edit(state, 'cashew', { allergens: ['milk', 'tree-nuts:cashew', 'soy'] }), 's1');
    assert.deepEqual(pendingFor(state, 'maya'), [{ swapId: 's1', kind: 'undo' }]);
  });

  test('is blocked while a later swap replaces the replacement', () => {
    let state = swap(swap(fixture(), 'basil', 'cashew'), 'cashew', 'vegan', ['green-bowl']);
    const blocked = canUndo(state, 's1');
    assert.equal(blocked.ok, false);
    assert.equal(blocked.reason, 'A later swap replaced cashew pesto with vegan pesto. Undo that swap first.');
    assert.throws(() => undoSwap(state, 's1', LATER), { message: blocked.reason });
    state = undo(state, 's2');
    assert.deepEqual(canUndo(state, 's1'), { ok: true, reason: null });
    state = undo(state, 's1');
    assert.deepEqual(currentIngredients(state, 'green-bowl'), ['basil', 'lettuce']);
  });

  test('is not blocked by a later swap in other dishes', () => {
    let state = swap(fixture(), 'basil', 'cashew', ['green-bowl']);
    state = swap(state, 'basil', 'cashew', ['pesto-pasta']);
    state = swap(state, 'cashew', 'vegan', ['pesto-pasta']);
    assert.equal(canUndo(state, 's1').ok, true);
    assert.equal(canUndo(state, 's2').ok, false);
  });

  test('cannot happen twice or for an unknown swap', () => {
    const state = undo(swap(fixture(), 'basil', 'cashew'), 's1');
    assert.throws(() => undoSwap(state, 's1', LATER), /already been undone/);
    assert.equal(canUndo(state, 's9').ok, false);
  });

  test('re-checks later swaps that now carry the allergen alone', () => {
    let state = swap(fixture(), 'lettuce', 'cashews', ['green-bowl']);
    state = swap(state, 'basil', 'cashew', ['green-bowl']);
    assert.equal(needsConfirmation(getSwap(state, 's2')), false);
    state = undo(state, 's1');
    assert.deepEqual(getSwap(state, 's2').impacts[0].gained, ['tree-nuts:cashew']);
    assert.equal(getSwap(state, 's2').rev, 2);
    assert.deepEqual(pendingFor(state, 'theo'), [{ swapId: 's2', kind: 'swap' }]);
  });
});

describe('rule 7: joining and leaving', () => {
  test('a late joiner owes active swaps, never undone ones', () => {
    let state = swap(swap(fixture(), 'basil', 'cashew'), 'soy-sauce', 'tamari');
    state = undo(confirm(state, 'maya', 's1'), 's1');
    state = setOnShift(state, 'jonah', true, LATER);
    assert.deepEqual(pendingFor(state, 'jonah'), [{ swapId: 's2', kind: 'swap' }]);
    assert.deepEqual(lastLog(state), { at: LATER, type: 'shift', text: 'Jonah joined the shift with 1 change to confirm.' });
  });

  test('leaving removes someone from the count and returning keeps what they heard', () => {
    let state = confirm(swap(fixture(), 'basil', 'cashew'), 'theo', 's1');
    state = setOnShift(state, 'theo', false, LATER);
    assert.equal(shiftStatus(state).total, 1);
    assert.equal(lastLog(state).text, 'Theo left the shift.');
    assert.equal(personStatus(setOnShift(state, 'theo', true, LATER), 'theo'), 'heard');
  });

  test('setting the same status changes nothing and unknown people are refused', () => {
    const state = fixture();
    assert.deepEqual(setOnShift(state, 'maya', true, NOW), state);
    assert.throws(() => setOnShift(state, 'nobody', true, NOW), /could not be found/);
  });
});

describe('rule 8: reconcile', () => {
  test('a changed impact raises rev and everyone confirms again', () => {
    let state = confirm(confirm(swap(fixture(), 'brioche', 'backup'), 'maya', 's1'), 'theo', 's1');
    assert.equal(shiftStatus(state).allHeard, true);
    state = edit(state, 'backup', { allergens: ['wheat', 'sesame'], checked: true });
    const revised = getSwap(state, 's1');
    assert.equal(revised.rev, 2);
    assert.equal(revised.impacts[0].severity, 'alert');
    assert.deepEqual(revised.impacts[0].gained, ['sesame']);
    assert.deepEqual(shiftStatus(state).waiting, ['maya', 'theo']);
    assert.match(lastLog(state).text, /Everyone on shift must confirm it again\.$/);
    state = confirm(state, 'maya', 's1');
    assert.equal(state.shift.confirmations.find((c) => c.personId === 'maya').rev, 2);
    assert.equal(state.shift.confirmations.length, 2);
  });

  test('an edit that leaves impacts alone keeps confirmations', () => {
    let state = confirm(swap(fixture(), 'basil', 'cashew'), 'maya', 's1');
    state = edit(state, 'cashew', { name: 'House cashew pesto' });
    assert.equal(getSwap(state, 's1').rev, 1);
    assert.equal(personStatus(state, 'maya'), 'heard');
  });

  test('a recipe edit is reconciled too', () => {
    let state = swap(fixture(), 'soy-sauce', 'tamari', ['stir-fry']);
    state = saveDish(state, { ...getDish(state, 'stir-fry'), ingredientIds: ['soy-sauce', 'pasta'] }, LATER);
    assert.equal(getSwap(state, 's1').rev, 2);
    assert.equal(needsConfirmation(getSwap(state, 's1')), true);
  });

  test('leaves undone swaps alone and is stable when nothing changed', () => {
    let state = undo(swap(fixture(), 'basil', 'cashew'), 's1');
    state = edit(state, 'cashew', { allergens: ['soy'] });
    assert.equal(getSwap(state, 's1').rev, 1);
    assert.deepEqual(reconcile(state, LATER), state);
  });

  test('stored impacts in another order count as equal', () => {
    const state = structuredClone(swap(fixture(), 'brioche', 'backup'));
    state.shift.swaps[0].impacts[0].lost.reverse();
    assert.equal(reconcile(deepFreeze(state), LATER).shift.swaps[0].rev, 1);
  });
});

describe('rule 9: read-back', () => {
  test('a wrong pick is logged as missed and does not confirm', () => {
    const { state, correct } = answer(swap(fixture(), 'basil', 'cashew'), 'theo', 's1', 'swap', false);
    assert.equal(correct, false);
    assert.deepEqual(state.shift.confirmations, []);
    assert.equal(lastLog(state).type, 'missed');
    assert.equal(personStatus(state, 'theo'), 'waiting');
  });

  test('the confirmation counts the tries it took', () => {
    let state = swap(fixture(), 'basil', 'cashew');
    state = answer(state, 'theo', 's1', 'swap', false).state;
    state = answer(state, 'maya', 's1', 'swap', false).state;
    state = answer(state, 'theo', 's1', 'swap', false).state;
    const result = answer(state, 'theo', 's1', 'swap');
    assert.equal(result.correct, true);
    assert.deepEqual(result.state.shift.confirmations,
      [{ personId: 'theo', swapId: 's1', kind: 'swap', rev: 1, at: LATER, tries: 3 }]);
    assert.equal(lastLog(result.state).text, 'Theo confirmed swap s1 (basil pesto to cashew pesto) on try 3.');
    const revised = edit(result.state, 'cashew', { allergens: ['soy'] });
    assert.equal(confirm(revised, 'theo', 's1').shift.confirmations[0].tries, 1);
  });

  test('refuses answers that are not owed or not possible', () => {
    const state = swap(fixture(), 'basil', 'cashew');
    const reply = (changes, from = state) => () =>
      answerReadBack(from, { personId: 'maya', swapId: 's1', kind: 'swap', optionIndex: 0, ...changes }, LATER);
    assert.throws(reply({ personId: 'jonah' }), /not on shift/);
    assert.throws(reply({ personId: 'nobody' }), /could not be found/);
    assert.throws(reply({ swapId: 's9' }), /could not be found/);
    assert.throws(reply({ kind: 'undo' }), /nothing to confirm/);
    assert.throws(reply({ kind: 'other' }), /swap or an undo/);
    assert.throws(reply({ optionIndex: 3 }), /three statements/);
    assert.throws(reply({}, confirm(state, 'maya', 's1')), /nothing to confirm/);
  });

  test('names the affected dishes only', () => {
    assert.equal(readBack(swap(fixture(), 'basil', 'cashew'), 's1', 'swap').prompt,
      'We are using cashew pesto instead of basil pesto in 2 dishes: Pesto Pasta and Green Bowl. What should you tell guests?');
    assert.equal(readBack(swap(fixture(), 'soy-sauce', 'tamari'), 's1', 'swap').prompt,
      'We are using tamari instead of soy sauce in the Stir Fry. What should you tell guests?');
  });

  const right = (state, kind = 'swap', id = 's1') => {
    const { options, answerIndex } = readBack(state, id, kind);
    return options[answerIndex];
  };

  test('the right statement fits each severity', () => {
    const say = (outId, inId) => right(swap(fixture(), outId, inId));
    assert.equal(say('basil', 'cashew'), 'The switch to cashew pesto brings in cashew (tree nut).');
    assert.equal(say('walnuts', 'cashews'), 'There is still a tree nut, but a different one: cashew instead of walnut.');
    assert.equal(say('soy-sauce', 'tamari'), 'Wheat is no longer listed in the recipe, but ask the kitchen about cross-contact.');
    assert.equal(say('brioche', 'backup'), 'Nobody has read the label on backup bun yet; ask the kitchen before serving anyone with an allergy.');
    assert.match(say('canola', 'sunflower'), /^Nothing new to tell guests/);
    assert.equal(say('basil', 'vegan'),
      'The switch to vegan pesto brings in soy. Milk is no longer listed in the recipe, but ask the kitchen about cross-contact.');
  });

  test('an undo reverses the statement', () => {
    const say = (outId, inId) => right(undo(swap(fixture(), outId, inId), 's1'), 'undo');
    assert.equal(say('basil', 'cashew'), 'Cashew (tree nut) is no longer listed in the recipe, but ask the kitchen about cross-contact.');
    assert.equal(say('walnuts', 'cashews'), 'There is still a tree nut, but a different one: walnut instead of cashew.');
    assert.equal(say('brioche', 'backup'), 'The switch back to brioche bun brings back milk, eggs and wheat.');
  });

  test('never says an allergen is gone while another ingredient brings it', () => {
    let state = swap(fixture(), 'lettuce', 'cashews', ['green-bowl']);
    state = undo(swap(state, 'basil', 'cashew', ['green-bowl']), 's1');
    const { options, answerIndex } = readBack(state, 's1', 'undo');
    assert.equal(options[answerIndex], 'Cashew (tree nut) is still listed in the recipe, from another ingredient.');
    assert.equal(new Set(options).size, 3);
  });

  test('is repeatable, and the position varies by swap and kind', () => {
    let state = fixture();
    for (const [outId, inId] of [['basil', 'cashew'], ['walnuts', 'cashews'], ['soy-sauce', 'tamari']]) state = swap(state, outId, inId);
    assert.deepEqual(readBack(state, 's1', 'swap'), readBack(state, 's1', 'swap'));
    assert.equal(new Set(['s1', 's2', 's3'].map((id) => readBack(state, id, 'swap').answerIndex)).size, 3);
    assert.notEqual(readBack(state, 's1', 'swap').answerIndex, readBack(state, 's1', 'undo').answerIndex);
  });
});

describe('guest scripts', () => {
  const say = (outId, inId, dishId, state = fixture()) => guestScript(swap(state, outId, inId), 's1', dishId);

  test('a new allergen', () => assert.equal(say('basil', 'cashew', 'pesto-pasta'), PESTO));

  test('a different kind of the same group', () => {
    assert.equal(say('walnuts', 'cashews', 'beet-salad'),
      'Heads up: today the Beet Salad is made with candied cashews instead of candied walnuts, so it still contains a tree nut, but a different one: cashew instead of walnut.');
  });

  test('a plural dish name', () => {
    assert.equal(say('cod', 'salmon', 'fish-tacos'),
      'Heads up: today the Fish Tacos are made with salmon instead of cod, so they still contain a fish, but a different one: salmon instead of cod.');
  });

  test('an unread label', () => {
    assert.equal(say('brioche', 'backup', 'burger'),
      'Heads up: today the Burger is made with backup bun instead of brioche bun, and nobody has read the label yet; ask the kitchen before serving anyone with an allergy.');
  });

  test('a known allergen plus an unread label', () => {
    const state = edit(fixture(), 'backup', { allergens: ['sesame'] });
    assert.match(say('brioche', 'backup', 'burger', state), /so it now contains sesame\. Nobody has read the label on backup bun yet; ask/);
  });

  test('a removed allergen still sends people to the kitchen', () => {
    assert.equal(say('soy-sauce', 'tamari', 'stir-fry'),
      "Heads up: today the Stir Fry is made with tamari instead of soy sauce. The replacement's recipe does not list wheat, but ask the kitchen about cross-contact before serving anyone with an allergy.");
  });

  test('a removed allergen next to another unread ingredient does not sound clear', () => {
    const state = edit(fixture(), 'canola', { checked: false });
    assert.match(say('soy-sauce', 'tamari', 'stir-fry', state), /Nobody has read the label on canola oil yet/);
  });

  test('a removed nut mentions the nuts that stay', () => {
    const state = saveDish(fixture(), { ...getDish(fixture(), 'beet-salad'), ingredientIds: ['walnuts', 'cashews'] }, NOW);
    assert.match(say('walnuts', 'lettuce', 'beet-salad', state), /it still contains cashew \(tree nut\), so ask the kitchen/);
  });

  test('no change', () => {
    assert.equal(say('canola', 'sunflower', 'stir-fry'),
      'Heads up: today the Stir Fry is made with sunflower oil instead of canola oil. The allergens listed in its recipe have not changed.');
  });

  test('a dish that changed again describes what it is now', () => {
    const state = swap(swap(fixture(), 'basil', 'cashew'), 'cashew', 'vegan');
    assert.equal(guestScript(state, 's1', 'pesto-pasta'),
      'Heads up: the Pesto Pasta was changed from basil pesto to cashew pesto, and has changed again since. Right now the recipe lists wheat and soy.');
  });

  test('an undo', () => {
    const back = (outId, inId, dishId) => guestScript(undo(swap(fixture(), outId, inId), 's1'), 's1', dishId);
    assert.equal(back('brioche', 'backup', 'burger'),
      'Heads up: today the Burger is back to brioche bun instead of backup bun, so it contains milk, eggs and wheat again.');
    assert.equal(back('basil', 'cashew', 'pesto-pasta'),
      'Heads up: today the Pesto Pasta is back to basil pesto instead of cashew pesto. Cashew (tree nut) is no longer listed in the recipe, but ask the kitchen about cross-contact before serving anyone with an allergy.');
  });

  test('refuses a dish or swap it does not know', () => {
    const state = swap(fixture(), 'basil', 'cashew');
    assert.throws(() => guestScript(state, 's1', 'burger'), /does not touch/);
    assert.throws(() => guestScript(state, 's9', 'burger'), /could not be found/);
  });
});

describe('guestCheck', () => {
  test('a group matches every kind, sorted by status', () => {
    const result = guestCheck(swap(swap(fixture(), 'basil', 'cashew'), 'brioche', 'backup'), ['tree-nuts']);
    assert.deepEqual(result.map((r) => [r.dishId, r.status]), [
      ['pesto-pasta', 'contains'], ['green-bowl', 'contains'], ['beet-salad', 'contains'], ['burger', 'unverified'],
      ['stir-fry', 'not-listed'], ['noodles', 'not-listed'], ['fish-tacos', 'not-listed'], ['plain-salad', 'not-listed'],
    ]);
    assert.deepEqual(result[2].matches, ['tree-nuts:walnut']);
    assert.deepEqual(result.filter((r) => r.changed).map((r) => r.dishId), ['pesto-pasta', 'green-bowl', 'burger']);
  });

  test('a specific token matches only that kind', () => {
    const result = guestCheck(fixture(), ['tree-nuts:cashew']);
    assert.ok(result.every((r) => r.status === 'not-listed'));
  });

  test('refuses an unknown allergen instead of calling it not listed', () => {
    assert.throws(() => guestCheck(fixture(), ['cashew']), /from the list/);
  });
});

describe('editing', () => {
  const ingredient = { id: 'new', name: 'New', allergens: [], checked: true };

  test('saveIngredient trims, normalises, sorts and de-duplicates', () => {
    const state = saveIngredient(fixture(),
      { id: 'new', name: '  Miso   paste ', allergens: ['soy', 'Tree-Nuts:Cashew', 'soy', 'milk'], checked: true }, NOW);
    assert.deepEqual(getIngredient(state, 'new'),
      { id: 'new', name: 'Miso paste', allergens: ['milk', 'tree-nuts:cashew', 'soy'], checked: true });
    assert.equal(lastLog(state).text, 'Added Miso paste. Lists milk, cashew (tree nut) and soy.');
  });

  test('an ingredient is unchecked unless told otherwise', () => {
    const state = saveIngredient(fixture(), { id: 'new', name: 'Mystery' }, NOW);
    assert.equal(getIngredient(state, 'new').checked, false);
  });

  test('saveIngredient refuses bad allergens', () => {
    assert.throws(() => saveIngredient(fixture(), { ...ingredient, allergens: ['tree-nuts'] }, NOW), /Name the kind of tree nut/);
    assert.throws(() => saveIngredient(fixture(), { ...ingredient, allergens: ['gluten'] }, NOW), /not an allergen/);
  });

  test('names are required, short and unique in their own list', () => {
    const saves = [
      [saveIngredient, ingredient, 'basil PESTO'],
      [saveDish, dish('new', 'New', 'pasta'), 'burger '],
      [savePerson, person('new', 'New'), 'MAYA'],
    ];
    for (const [save, value, taken] of saves) {
      assert.throws(() => save(fixture(), { ...value, name: '  ' }, NOW), /Enter a name/);
      assert.throws(() => save(fixture(), { ...value, name: 'x'.repeat(81) }, NOW), /80 characters/);
      assert.throws(() => save(fixture(), { ...value, name: taken }, NOW), /already used/);
      assert.throws(() => save(fixture(), { ...value, id: '' }, NOW), /needs an id/);
      assert.doesNotThrow(() => save(fixture(), { ...value, name: 'x'.repeat(80) }, NOW));
    }
  });

  test('saveDish needs known ingredients', () => {
    assert.throws(() => saveDish(fixture(), dish('new', 'New'), NOW), /at least one ingredient/);
    assert.throws(() => saveDish(fixture(), dish('new', 'New', 'nope'), NOW), /could not be found/);
    assert.deepEqual(getDish(saveDish(fixture(), dish('new', 'New', 'pasta', 'pasta'), NOW), 'new').ingredientIds, ['pasta']);
  });

  test('replacing keeps the position in the list', () => {
    const state = saveDish(fixture(), dish('pesto-pasta', 'Green Pasta', 'pasta'), NOW);
    assert.equal(state.dishes[0].name, 'Green Pasta');
    assert.equal(state.dishes.length, fixture().dishes.length);
  });

  test('savePerson keeps the shift status when it is left out', () => {
    const state = savePerson(fixture(), { id: 'maya', name: 'Maya', role: ' Chef ' }, NOW);
    assert.deepEqual(getPerson(state, 'maya'), { id: 'maya', name: 'Maya', role: 'Chef', onShift: true });
  });

  test('ingredients and dishes in use cannot be removed', () => {
    const state = swap(fixture(), 'basil', 'cashew');
    assert.throws(() => removeIngredient(state, 'basil', NOW), /recipe for Pesto Pasta uses/);
    assert.throws(() => removeIngredient(state, 'cashew', NOW), /active swap uses/i);
    assert.throws(() => removeDish(state, 'pesto-pasta', NOW), /active swap changes/);
    assert.throws(() => removeIngredient(state, 'nope', NOW), /could not be found/);
    assert.equal(getIngredient(removeIngredient(state, 'spare', NOW), 'spare'), null);
    assert.equal(getDish(removeDish(state, 'burger', NOW), 'burger'), null);
  });

  test('an undo still works after its ingredient and dish are removed', () => {
    let state = undo(confirm(swap(fixture(), 'basil', 'cashew'), 'maya', 's1'), 's1');
    state = deepFreeze(removeDish(removeIngredient(state, 'cashew', LATER), 'green-bowl', LATER));
    assert.equal(new Set(readBack(state, 's1', 'undo').options).size, 3);
    assert.equal(typeof guestScript(state, 's1', 'green-bowl'), 'string');
    assert.equal(personStatus(confirm(state, 'maya', 's1', 'undo'), 'maya'), 'heard');
  });

  test('removing a person drops their confirmations', () => {
    let state = swap(fixture(), 'basil', 'cashew');
    state = removePerson(confirm(confirm(state, 'maya', 's1'), 'theo', 's1'), 'theo', LATER);
    assert.deepEqual(state.shift.confirmations.map((c) => c.personId), ['maya']);
    assert.equal(getPerson(state, 'theo'), null);
  });
});

describe('newShift', () => {
  const before = () => {
    let state = swap(swap(fixture(), 'basil', 'cashew'), 'soy-sauce', 'tamari');
    state = confirm(confirm(state, 'maya', 's1'), 'maya', 's2');
    return undo(state, 's2');
  };

  test('carry keeps active swaps and asks everyone again', () => {
    const state = newShift(before(), { carry: true }, LATER);
    assert.deepEqual(state.shift.swaps.map((s) => s.id), ['s1']);
    assert.deepEqual(state.shift.confirmations, []);
    assert.equal(state.shift.startedAt, LATER);
    assert.deepEqual(shiftStatus(state).waiting, ['maya', 'theo']);
    assert.equal(lastLog(state).text, 'New shift started. 1 swap carried over.');
  });

  test('a clean start clears swaps, never reuses an id and keeps the log', () => {
    const state = newShift(before(), { carry: false }, LATER);
    assert.deepEqual([state.shift.swaps, state.shift.confirmations], [[], []]);
    assert.deepEqual(currentIngredients(state, 'pesto-pasta'), ['basil', 'pasta']);
    assert.equal(state.shift.log.length, before().shift.log.length + 1);
    assert.equal(swap(state, 'basil', 'cashew').shift.swaps[0].id, 's3');
  });

  test('the log stays bounded', () => {
    const state = structuredClone(fixture());
    state.shift.log = Array.from({ length: 2000 }, (_, i) => ({ at: NOW, type: 'shift', text: `Line ${i}.` }));
    const { log } = newShift(deepFreeze(state), { carry: false }, LATER).shift;
    assert.equal(log.length, 2000);
    assert.equal(log[0].text, 'Line 1.');
  });
});

describe('every possible swap, and every pair in one dish', () => {
  /** All the text the engine can produce for a state. */
  function* wording(state) {
    for (const { text } of state.shift.log) yield text;
    for (const item of state.shift.swaps) {
      const kind = item.undoneAt ? 'undo' : 'swap';
      const { prompt, options, answerIndex } = readBack(state, item.id, kind);
      assert.equal(options.length, 3);
      assert.equal(new Set(options).size, 3, `Duplicate options: ${options.join(' | ')}`);
      assert.ok(options.every((option) => option.trim()), 'Empty option');
      assert.ok(options[answerIndex]);
      yield prompt;
      yield* options;
      for (const dishId of item.dishIds) {
        const script = guestScript(state, item.id, dishId);
        assert.ok(script.split(/[.](?:\s|$)/).filter(Boolean).length <= 2, `Too long to say: ${script}`);
        yield script;
      }
    }
  }

  const reachable = [];
  const base = fixture();
  for (const { id: outId } of base.ingredients) {
    for (const { id: inId } of base.ingredients) {
      if (!previewSwap(base, { outId, inId }).ok) continue;
      const one = swap(base, outId, inId);
      reachable.push(one, undo(one, 's1'));
      for (const next of base.ingredients) {
        if (!previewSwap(one, { outId: 'lettuce', inId: next.id }).ok) continue;
        const two = swap(one, 'lettuce', next.id);
        reachable.push(two);
        if (canUndo(two, 's1').ok) reachable.push(undo(two, 's1'));
      }
    }
  }

  test('three distinct options, short scripts and careful words', () => {
    assert.ok(reachable.length > 1000);
    for (const state of reachable) {
      for (const text of wording(state)) {
        assert.doesNotMatch(text, /\bsafe|allergen-free|tonight|undefined|null|\bNaN\b/i);
        assert.match(text, /^[\p{Lu}"].*[.?]$/u);
      }
    }
  });

  test('stored impacts are always up to date', () => {
    for (const state of reachable) assert.equal(reconcile(state, LATER), state);
  });
});

test('a correction that cancels an impact must still be heard', async () => {
  const { sampleState } = await import('../src/sample.js');
  const engine = await import('../src/engine.js');
  const now = '2026-12-29T12:00:00.000Z';
  let state = engine.logSwap(sampleState(), { outId: 'soy-sauce', inId: 'tamari', by: 'Maya' }, now);
  const [{ id: swapId }] = state.shift.swaps;
  const { answerIndex } = engine.readBack(state, swapId, 'swap');
  state = engine.answerReadBack(state, { personId: 'theo', swapId, kind: 'swap', optionIndex: answerIndex }, now).state;
  state = engine.saveIngredient(state, { ...engine.getIngredient(state, 'tamari'), allergens: ['soy', 'wheat'] }, now);
  assert.ok(engine.getSwap(state, swapId).impacts.every((impact) => impact.severity === 'same'));
  assert.deepEqual(engine.pendingFor(state, 'theo'), [{ swapId, kind: 'swap' }]);
  const question = engine.readBack(state, swapId, 'swap');
  assert.equal(new Set(question.options).size, 3);
  const answered = engine.answerReadBack(state, { personId: 'theo', swapId, kind: 'swap', optionIndex: question.answerIndex }, now);
  assert.equal(answered.correct, true);
  assert.equal(engine.pendingFor(answered.state, 'theo').length, 0);
  assert.equal(engine.pendingFor(engine.newShift(state, { carry: true }, now), 'theo').length, 0);
});

describe('corrections and unusual text', () => {
  const corrected = () => {
    const state = confirm(swap(fixture(), 'soy-sauce', 'tamari', ['stir-fry']), 'theo', 's1');
    return edit(state, 'tamari', { allergens: ['soy', 'wheat'] });
  };

  test('a correction back to no change is heard again, in words that say so', () => {
    const state = corrected();
    assert.deepEqual(pendingFor(state, 'theo'), [{ swapId: 's1', kind: 'swap' }]);
    assert.equal(guestScript(state, 's1', 'stir-fry'),
      'Correction: today the Stir Fry is made with tamari instead of soy sauce, and its recipe still lists wheat and soy.');
    const { options, answerIndex } = readBack(state, 's1', 'swap');
    assert.equal(options[answerIndex], 'Correction: the listed allergens are the same as before the swap.');
  });

  test('names lose characters that hide or reorder text, and cannot be invisible', () => {
    const named = (name) => getIngredient(saveIngredient(fixture(), { id: 'n', name, allergens: [], checked: true }, LATER), 'n').name;
    assert.equal(named('oat\u202E milk\u200B'), 'oat milk');
    assert.equal(named('\u{1F468}\u200D\u{1F373} mix'), '\u{1F468}\u200D\u{1F373} mix');
    for (const name of ['\u200B', '\u200D\u200D', '\u2067 \u2069']) assert.throws(() => named(name), /Enter a name/);
  });

  test('kinds can be written in scripts without capital letters', () => {
    assert.equal(isToken('fish:\u9BAD'), true);
    assert.equal(isToken('fish:Cod'), false);
  });
});
