// Random shifts, checked against a second, deliberately naive version of the rules
// in docs/ARCHITECTURE.md. The model below shares no code with the engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  answerReadBack, canUndo, currentIngredients, dishAllergens, guestCheck, guestScript, logSwap, newShift, pendingFor,
  readBack, removeDish, removeIngredient, removePerson, saveDish, saveIngredient, setOnShift, shiftStatus, undoSwap,
} from '../src/engine.js';
import { importState, exportState, validateState } from '../src/store.js';

const NOW = '2026-01-01T12:00:00.000Z';
const TOKENS = ['milk', 'eggs', 'peanuts', 'wheat', 'soy', 'sesame', 'tree-nuts:cashew', 'tree-nuts:walnut', 'fish:cod', 'fish:anchovy', 'shellfish:shrimp'];
const WANTED = [...TOKENS, 'tree-nuts', 'fish', 'shellfish'];
const PROMISE = /\bsafe\b|allergen[- ]free|free of/i;

/** mulberry32: small, seeded, the same on every machine. */
function random(seed) {
  let a = seed;
  const next = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const upTo = (n) => Math.floor(next() * n);
  return {
    upTo,
    chance: (p) => next() < p,
    pick: (list) => list[upTo(list.length)],
    some: (list, max) => {
      const left = [...list];
      const out = [];
      for (let n = upTo(max + 1); n > 0 && left.length; n -= 1) out.push(left.splice(upTo(left.length), 1)[0]);
      return out;
    },
  };
}

// ---------------------------------------------------------------- the naive model

/** Ingredients of one dish after the given swaps, one plain loop at a time. */
function contents(state, dishId, swaps) {
  let have = [];
  for (const dish of state.dishes) if (dish.id === dishId) have = dish.ingredientIds.slice();
  for (const swap of swaps) {
    if (swap.undoneAt || !swap.dishIds.includes(dishId) || !have.includes(swap.outId)) continue;
    const already = have.includes(swap.inId);
    have = have.filter((id) => id !== swap.outId);
    if (!already) have.push(swap.inId);
  }
  return new Set(have);
}

function facts(state, ids) {
  const tokens = new Set();
  const unread = new Set();
  for (const item of state.ingredients) {
    if (!ids.has(item.id)) continue;
    for (const token of item.allergens) tokens.add(token);
    if (!item.checked) unread.add(item.id);
  }
  return { tokens, unread };
}

const minus = (a, b) => [...a].filter((x) => !b.has(x)).sort();

function expectedImpact(state, swap, dishId) {
  const earlier = state.shift.swaps.slice(0, state.shift.swaps.findIndex((s) => s.id === swap.id));
  const before = facts(state, contents(state, dishId, earlier));
  const after = facts(state, contents(state, dishId, [...earlier, swap]));
  const gained = minus(after.tokens, before.tokens);
  const lost = minus(before.tokens, after.tokens);
  const unverified = minus(after.unread, before.unread);
  const severity = gained.length ? 'alert' : unverified.length ? 'unverified' : lost.length ? 'removed' : 'same';
  return { dishId, gained, lost, unverified, severity };
}

const tidy = (impact) => ({ ...impact, gained: [...impact.gained].sort(), lost: [...impact.lost].sort(), unverified: [...impact.unverified].sort() });

/** Rules 3, 4, 5 and 7, from what each person has been told: `told` maps "person/swap" to { swap: rev, undo: rev }. */
function expectedPending(state, told, personId) {
  const owed = [];
  for (const swap of state.shift.swaps) {
    const mine = told.get(`${personId}/${swap.id}`) || {};
    if (swap.undoneAt) {
      if (mine.swap && !mine.undo) owed.push(`${swap.id} undo`);
    } else if ((swap.rev > 1 || swap.impacts.some((i) => i.severity !== 'same')) && mine.swap !== swap.rev) owed.push(`${swap.id} swap`);
  }
  return owed;
}

function check(state, told) {
  const { ok, errors } = validateState(state);
  assert.ok(ok, errors.join(' '));

  for (const dish of state.dishes) {
    const now = contents(state, dish.id, state.shift.swaps);
    const { tokens, unread } = facts(state, now);
    assert.deepEqual([...currentIngredients(state, dish.id)].sort(), [...now].sort());
    const got = dishAllergens(state, dish.id);
    assert.deepEqual([...got.tokens].sort(), [...tokens].sort());
    assert.deepEqual([...got.unverified].sort(), [...unread].sort());
  }

  for (const swap of state.shift.swaps) {
    if (!swap.undoneAt) {
      for (const impact of swap.impacts) assert.deepEqual(tidy(impact), expectedImpact(state, swap, impact.dishId));
      const later = state.shift.swaps.slice(state.shift.swaps.indexOf(swap) + 1);
      const blocked = later.some((s) => !s.undoneAt && s.outId === swap.inId && s.dishIds.some((d) => swap.dishIds.includes(d)));
      assert.equal(canUndo(state, swap.id).ok, !blocked);
    }
    const question = readBack(state, swap.id, swap.undoneAt ? 'undo' : 'swap');
    assert.equal(new Set(question.options).size, 3, question.options.join(' | '));
    const words = [question.prompt, ...question.options, ...swap.dishIds.map((id) => guestScript(state, swap.id, id))].join(' ');
    assert.doesNotMatch(words, PROMISE);
    assert.doesNotMatch(words, /undefined|null|NaN|\.\.| {2}/);
  }

  const waiting = [];
  for (const person of state.people) {
    const owed = person.onShift ? expectedPending(state, told, person.id) : [];
    assert.deepEqual(pendingFor(state, person.id).map((p) => `${p.swapId} ${p.kind}`), owed);
    if (owed.length) waiting.push(person.id);
  }
  const status = shiftStatus(state);
  assert.deepEqual(status.waiting, waiting);
  assert.equal(status.allHeard, waiting.length === 0);
}

function checkGuest(state, wanted) {
  const rows = guestCheck(state, wanted);
  assert.equal(rows.length, state.dishes.length);
  for (const row of rows) {
    const { tokens, unread } = facts(state, contents(state, row.dishId, state.shift.swaps));
    const hits = [...tokens].filter((t) => wanted.some((w) => t === w || t.startsWith(`${w}:`)));
    assert.equal(row.status, hits.length ? 'contains' : unread.size ? 'unverified' : 'not-listed');
    assert.deepEqual([...row.matches].sort(), hits.sort());
  }
}

// ---------------------------------------------------------------- random shifts

function start(r) {
  const label = () => (r.chance(0.2) ? { allergens: r.some(TOKENS, 1), checked: false } : { allergens: r.some(TOKENS, 3), checked: true });
  const ingredients = Array.from({ length: 7 }, (_, i) => ({ id: `i${i}`, name: `item ${i}`, ...label() }));
  const ids = ingredients.map((i) => i.id);
  return {
    version: 1,
    restaurant: { name: 'Random Cafe' },
    ingredients,
    dishes: Array.from({ length: 4 }, (_, i) => ({ id: `d${i}`, name: `Dish ${i}`, section: '', ingredientIds: [r.pick(ids), ...r.some(ids, 3)].filter((v, n, all) => all.indexOf(v) === n) })),
    people: ['ana', 'ben', 'cy'].map((id) => ({ id, name: id, role: 'Server', onShift: r.chance(0.7) })),
    shift: { startedAt: NOW, nextId: 1, swaps: [], confirmations: [], log: [] },
  };
}

/** One random action. Returns the next state, or the same one if the engine refused it. */
function act(r, state, told, seen) {
  const ids = state.ingredients.map((i) => i.id);
  const roll = r.upTo(100);
  const count = (name) => { seen[name] = (seen[name] || 0) + 1; };
  if (roll < 32) {
    const outId = r.pick(ids);
    const inId = r.pick(ids);
    const users = state.dishes.map((d) => d.id).filter((id) => contents(state, id, state.shift.swaps).has(outId));
    const dishIds = r.chance(0.5) ? undefined : r.some(state.dishes.map((d) => d.id), 3);
    const allowed = outId !== inId && users.length > 0 && (!dishIds || (dishIds.length > 0 && dishIds.every((id) => users.includes(id))));
    const run = () => logSwap(state, { outId, inId, dishIds, by: 'ana' }, NOW);
    if (!allowed) {
      assert.throws(run);
      return state;
    }
    count('swap');
    const next = run();
    assert.deepEqual([...next.shift.swaps.at(-1).dishIds].sort(), [...(dishIds || users)].sort());
    return next;
  }
  if (roll < 47) {
    const swap = r.pick(state.shift.swaps);
    if (!swap || !canUndo(state, swap.id).ok) return state;
    count('undo');
    return undoSwap(state, swap.id, NOW);
  }
  if (roll < 72) {
    const person = r.pick(state.people);
    const [owed] = person ? pendingFor(state, person.id) : [];
    if (!owed) return state;
    const optionIndex = r.upTo(3);
    const right = optionIndex === readBack(state, owed.swapId, owed.kind).answerIndex;
    const result = answerReadBack(state, { personId: person.id, ...owed, optionIndex }, NOW);
    assert.equal(result.correct, right);
    if (right) {
      count('heard');
      const key = `${person.id}/${owed.swapId}`;
      const swap = state.shift.swaps.find((s) => s.id === owed.swapId);
      told.set(key, { ...told.get(key), [owed.kind]: swap.rev });
    }
    return result.state;
  }
  if (roll < 82) {
    const item = r.pick(state.ingredients);
    count('label');
    return saveIngredient(state, { ...item, allergens: r.some(TOKENS, 3), checked: r.chance(0.8) }, NOW);
  }
  if (roll < 89) {
    const dish = r.pick(state.dishes);
    if (!dish) return state;
    count('recipe');
    return saveDish(state, { ...dish, ingredientIds: [r.pick(ids), ...r.some(ids, 3)] }, NOW);
  }
  if (roll < 96) {
    const person = r.pick(state.people);
    return person ? setOnShift(state, person.id, !person.onShift, NOW) : state;
  }
  if (roll < 98) {
    const carry = r.chance(0.5);
    told.clear();
    count('shift');
    const next = newShift(state, { carry }, NOW);
    assert.deepEqual(next.shift.swaps.map((s) => s.id), carry ? state.shift.swaps.filter((s) => !s.undoneAt).map((s) => s.id) : []);
    return next;
  }
  const [list, remove] = r.pick([['ingredients', removeIngredient], ['dishes', removeDish], ['people', removePerson]]);
  if (state[list].length < 3) return state;
  const { id } = r.pick(state[list]);
  try {
    const next = remove(state, id, NOW);
    count('delete');
    return next;
  } catch (error) {
    const used = state.dishes.some((d) => d.ingredientIds.includes(id))
      || state.shift.swaps.some((s) => !s.undoneAt && (s.outId === id || s.inId === id || s.dishIds.includes(id)));
    assert.ok(used, error.message);
    return state;
  }
}

/** Rule 8: a revision goes up exactly when what the swap does has changed. */
function checkRevisions(before, after, newShiftStarted) {
  if (newShiftStarted) return;
  for (const swap of after.shift.swaps) {
    const old = before.shift.swaps.find((s) => s.id === swap.id);
    if (!old || swap.undoneAt) continue;
    const same = JSON.stringify(old.impacts.map(tidy)) === JSON.stringify(swap.impacts.map(tidy));
    assert.equal(swap.rev, old.rev + (same ? 0 : 1), `${swap.id} revision`);
  }
}

test('random shifts match a naive version of the rules', () => {
  const seen = {};
  for (let seed = 1; seed <= 3000; seed += 1) {
    const r = random(seed);
    const told = new Map();
    let state = start(r);
    let step = 0;
    try {
      check(state, told);
      for (; step < 15; step += 1) {
        const before = state;
        const snapshot = JSON.stringify(before);
        const shifts = seen.shift || 0;
        state = act(r, before, told, seen);
        assert.equal(JSON.stringify(before), snapshot, 'input was not changed');
        checkRevisions(before, state, (seen.shift || 0) > shifts);
        check(state, told);
      }
      checkGuest(state, [r.pick(WANTED), r.pick(WANTED)]);
      assert.deepEqual(importState(exportState(state)).state, state);
    } catch (error) {
      error.message = `seed ${seed}, step ${step}: ${error.message}`;
      throw error;
    }
  }
  for (const action of ['swap', 'undo', 'heard', 'label', 'recipe', 'shift', 'delete']) assert.ok(seen[action] > 100, `${action} was exercised`);
});
