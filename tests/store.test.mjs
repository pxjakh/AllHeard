import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
  STORAGE_KEY, validateState, loadState, saveState, exportState, importState, shiftLogCsv, newId,
} from '../src/store.js';
import { sampleState } from '../src/sample.js';
import * as engine from '../src/engine.js';

const AT = '2026-03-14T16:00:00.000Z';
const LATER = '2026-03-14T17:00:00.000Z';

function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
  };
}

/** A valid state in mid-shift: one active swap, one undone, confirmations and a log. */
function busyState() {
  const state = sampleState();
  state.shift.nextId = 3;
  state.shift.swaps = [
    {
      id: 's1', outId: 'basil-pesto', inId: 'cashew-pesto', dishIds: ['pesto-pasta'], by: 'Maya', at: AT, rev: 2,
      impacts: [{ dishId: 'pesto-pasta', gained: ['tree-nuts:cashew'], lost: [], unverified: [], severity: 'alert' }],
      undoneAt: null,
    },
    {
      id: 's2', outId: 'brioche-bun', inId: 'backup-bun', dishIds: ['cafe-burger'], by: 'Maya', at: AT, rev: 1,
      impacts: [{ dishId: 'cafe-burger', gained: [], lost: ['wheat', 'eggs'], unverified: ['backup-bun'], severity: 'unverified' }],
      undoneAt: LATER,
    },
  ];
  state.shift.confirmations = [
    { personId: 'theo', swapId: 's1', kind: 'swap', rev: 2, at: AT, tries: 1 },
    { personId: 'priya', swapId: 's2', kind: 'undo', rev: 1, at: LATER, tries: 2 },
  ];
  state.shift.log = [{ at: AT, type: 'swap', text: 'Maya replaced basil pesto with cashew pesto.' }];
  return state;
}

/** Applies one change to a valid state and expects a matching complaint. */
function rejects(change, pattern) {
  const state = busyState();
  change(state);
  const { ok, errors } = validateState(state);
  assert.equal(ok, false);
  assert.ok(errors.length >= 1 && errors.length <= 5);
  assert.ok(errors.some((error) => pattern.test(error)), `${pattern} not in ${JSON.stringify(errors)}`);
}

test('a busy shift is valid and validation does not change it', () => {
  const state = busyState();
  assert.deepEqual(validateState(state), { ok: true, errors: [] });
  assert.deepEqual(state, busyState());
});

test('values that are not a state are refused without throwing', () => {
  const circular = { version: 1 };
  circular.self = circular;
  const trap = { get version() { throw new Error('no'); } };
  for (const value of [undefined, null, 0, 1, NaN, '', 'text', true, [], [1], {}, () => {}, Symbol('x'), 5n, circular, trap]) {
    const result = validateState(value);
    assert.equal(result.ok, false);
    assert.ok(result.errors.length >= 1);
  }
});

test('every field, replaced by every wrong type, is refused without throwing', () => {
  const junk = [undefined, null, -1, 1.5, NaN, Infinity, {}, [null], [[]], [{}], [5], () => {}];
  const paths = [];
  (function walk(value, path) {
    if (path.length) paths.push(path);
    // The first two items of a list are enough to reach every kind of field.
    if (Array.isArray(value)) value.slice(0, 2).forEach((item, index) => walk(item, [...path, index]));
    else if (value && typeof value === 'object') Object.keys(value).forEach((key) => walk(value[key], [...path, key]));
  }(busyState(), []));
  assert.ok(paths.length > 60);
  for (const path of paths) {
    for (const bad of junk) {
      if (path.at(-1) === 'undoneAt' && bad === null) continue; // null means "not undone"
      const state = busyState();
      const parent = path.slice(0, -1).reduce((node, key) => node[key], state);
      parent[path.at(-1)] = bad;
      assert.equal(validateState(state).ok, false, `${path.join('.')} = ${String(JSON.stringify(bad))}`);
    }
  }
});

test('every missing field is refused', () => {
  const targets = [
    (s) => s, (s) => s.restaurant, (s) => s.ingredients[0], (s) => s.dishes[0], (s) => s.people[0], (s) => s.shift,
    (s) => s.shift.swaps[0], (s) => s.shift.swaps[0].impacts[0], (s) => s.shift.confirmations[0], (s) => s.shift.log[0],
  ];
  for (const target of targets) {
    for (const key of Object.keys(target(busyState()))) {
      const state = busyState();
      delete target(state)[key];
      assert.equal(validateState(state).ok, false, key);
    }
  }
});

test('ids must be unique and usable', () => {
  rejects((s) => { s.ingredients[1].id = s.ingredients[0].id; }, /Two ingredients share the id/);
  rejects((s) => { s.dishes[1].id = s.dishes[0].id; }, /Two dishes share the id/);
  rejects((s) => { s.people[1].id = s.people[0].id; }, /Two people share the id/);
  rejects((s) => { s.shift.swaps[1].id = 's1'; }, /Two swaps share the id/);
  for (const id of ['', ' ', 'a b', '<b>', '__proto__', 'constructor', 'toString', 'x'.repeat(101)]) {
    rejects((s) => { s.people[4].id = id; }, /"Jonah" has a missing or unusable id/);
  }
  rejects((s) => { s.shift.swaps[0].id = 'swap-1'; }, /Swap number 1 has a missing or unusable id/);
  rejects((s) => { s.shift.nextId = 2; }, /number for the next swap/);
});

test('references must exist', () => {
  rejects((s) => { s.dishes[0].ingredientIds.push('ghost'); }, /uses an ingredient that is not in the list/);
  rejects((s) => { s.dishes[0].ingredientIds.push('eggs'); }, /lists the same ingredient twice/);
  rejects((s) => { s.shift.swaps[0].outId = 'ghost'; }, /uses an ingredient that is not in the list/);
  rejects((s) => { s.shift.swaps[0].inId = 'ghost'; }, /uses an ingredient that is not in the list/);
  rejects((s) => { s.shift.swaps[0].inId = 'basil-pesto'; }, /with itself/);
  rejects((s) => { s.shift.swaps[0].dishIds = ['ghost']; }, /changes a dish that is not on the menu/);
  rejects((s) => { s.shift.swaps[0].impacts[0].dishId = 'ghost'; }, /result for a dish that is not on the menu/);
  rejects((s) => { s.shift.swaps[0].impacts[0].unverified = ['ghost']; }, /unchecked ingredient that is not in the list/);
  rejects((s) => { s.shift.confirmations[0].personId = 'ghost'; }, /not on the team list/);
  rejects((s) => { s.shift.confirmations[0].swapId = 's9'; }, /swap that does not exist/);
});

test('impacts must cover each dish once and carry the right severity', () => {
  rejects((s) => { s.shift.swaps[0].impacts = []; }, /exactly one allergen result/);
  rejects((s) => { s.shift.swaps[0].impacts.push(s.shift.swaps[0].impacts[0]); }, /exactly one allergen result/);
  rejects((s) => { s.shift.swaps[0].impacts[0].dishId = 'green-bowl'; }, /exactly one allergen result/);
  for (const severity of ['same', 'removed', 'unverified', 'ALERT']) {
    rejects((s) => { s.shift.swaps[0].impacts[0].severity = severity; }, /warning level/);
  }
});

test('an undone swap may name things deleted since, an active one may not', () => {
  const state = busyState();
  state.ingredients = state.ingredients.filter(({ id }) => id !== 'backup-bun');
  state.dishes = state.dishes.filter(({ id }) => id !== 'cafe-burger');
  assert.deepEqual(validateState(state).errors, []);
  state.shift.swaps[1].undoneAt = null;
  assert.equal(validateState(state).ok, false);
});

test('allergens must be known and specific', () => {
  rejects((s) => { s.ingredients[0].allergens = ['gluten']; }, /"basil pesto" lists an allergen this app does not know: "gluten"/);
  for (const bare of ['tree-nuts', 'fish', 'shellfish']) {
    rejects((s) => { s.ingredients[0].allergens = [bare]; }, /without saying which kind/);
  }
  rejects((s) => { s.ingredients[0].allergens = ['milk', 'milk']; }, /same allergen twice/);
  rejects((s) => { s.shift.swaps[0].impacts[0].gained = ['nuts']; }, /does not know/);
});

test('dates must be real ISO dates', () => {
  for (const bad of ['', 'yesterday', '2026-03-14', '14/03/2026', '2026-02-30T10:00:00.000Z', '2026-13-01T10:00:00Z', '2026-03-14T25:00:00Z', '2026-03-14T10:00:00', 1773500000000]) {
    rejects((s) => { s.shift.startedAt = bad; }, /shift start time/);
    rejects((s) => { s.shift.log[0].at = bad; }, /date that cannot be read/);
    rejects((s) => { s.shift.swaps[1].undoneAt = bad; }, /undo date/);
  }
  const state = busyState();
  state.shift.startedAt = '2028-02-29T10:00:00+05:30';
  assert.equal(validateState(state).ok, true);
});

test('confirmations and log lines are checked', () => {
  rejects((s) => { s.shift.confirmations[0].kind = 'maybe'; }, /swap or an undo/);
  rejects((s) => { s.shift.confirmations[0].kind = 'undo'; }, /undo that did not happen/);
  rejects((s) => { s.shift.confirmations[0].rev = 3; }, /revision number/);
  rejects((s) => { s.shift.confirmations[0].tries = 0; }, /number of tries/);
  rejects((s) => { s.shift.log[0].type = 'note'; }, /kind this app does not know/);
});

test('very long text is refused and never echoed in full', () => {
  const huge = 'x'.repeat(200_000);
  rejects((s) => { s.dishes[0].name = huge; }, /needs a name/);
  rejects((s) => { s.restaurant.name = huge; }, /restaurant needs a name/);
  rejects((s) => { s.shift.log[0].text = huge; }, /too much/);
  const state = busyState();
  state.ingredients[0].allergens = [huge];
  assert.ok(validateState(state).errors.join('').length < 400);
});

test('at most five different problems are reported, as sentences', () => {
  const state = busyState();
  for (const dish of state.dishes) { dish.name = ''; dish.ingredientIds = null; }
  const { errors } = validateState(state);
  assert.equal(errors.length, 5);
  assert.equal(new Set(errors).size, 5);
  for (const error of errors) assert.match(error, /^["A-Z].*\.$/);
});

test('prototype-pollution keys are refused at any depth', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const text = exportState(busyState());
    for (const [from, to] of [
      ['"version": 1', `"version": 1, "${key}": {"polluted": true}`],
      ['"id": "basil-pesto"', `"id": "basil-pesto", "extra": [{"${key}": {"polluted": true}}]`],
    ]) {
      const dirty = text.replace(from, to);
      assert.notEqual(dirty, text);
      const result = importState(dirty);
      assert.equal(result.ok, false);
      assert.match(result.errors[0], /not allowed/);
    }
  }
  assert.equal({}.polluted, undefined);
});

test('export then import gives the same state', () => {
  const state = busyState();
  assert.match(exportState(state), /\n {2}"restaurant"/);
  assert.deepEqual(importState(exportState(state)), { ok: true, state, errors: [] });
  assert.equal(importState(`\uFEFF${exportState(state)}`).ok, true);
});

test('import drops fields it does not know', () => {
  const state = busyState();
  state.extra = 1;
  state.dishes[0].html = '<img>';
  state.shift.swaps[0].extra = {};
  assert.deepEqual(importState(JSON.stringify(state)).state, busyState());
});

test('import refuses unusable text without throwing', () => {
  for (const text of ['', '  ', '{', 'null', '[]', '"hello"', '{}', undefined, null, 7, {}, '['.repeat(100_000)]) {
    const result = importState(text);
    assert.equal(result.ok, false);
    assert.equal(result.state, null);
    assert.ok(result.errors.length >= 1);
  }
  const deep = `{"version":1,"extra":${'['.repeat(4000)}${']'.repeat(4000)}}`;
  assert.equal(importState(deep).ok, false);
  assert.match(importState('{"version":2}').errors[0], /version/);
});

test('import is capped at 1 MB, counted in bytes', () => {
  const text = exportState(busyState());
  assert.equal(importState(text.padEnd(1024 * 1024)).ok, true);
  assert.match(importState(text.padEnd(1024 * 1024 + 1)).errors[0], /1 MB/);
  assert.match(importState(text + '\u2003'.repeat(400_000)).errors[0], /1 MB/);
});

test('save then load gives the same state', () => {
  const storage = memory();
  const state = busyState();
  assert.equal(saveState(storage, state), true);
  assert.deepEqual(loadState(storage), { state, recovered: false });
});

test('a first visit loads the sample and is not a recovery', () => {
  assert.deepEqual(loadState(memory()), { state: sampleState(), recovered: false });
});

test('corrupt or blocked storage falls back to the sample', () => {
  for (const text of ['', '{', 'null', '{"version":1}', JSON.stringify({ ...sampleState(), version: 9 })]) {
    assert.deepEqual(loadState(memory({ [STORAGE_KEY]: text })), { state: sampleState(), recovered: true });
  }
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };
  for (const storage of [blocked, null, undefined, {}]) {
    assert.deepEqual(loadState(storage), { state: sampleState(), recovered: true });
    assert.equal(saveState(storage, sampleState()), false);
  }
  const circular = {};
  circular.self = circular;
  assert.equal(saveState(memory(), circular), false);
  assert.equal(saveState(memory(), undefined), false);
});

test('the CSV log is quoted and cannot run as a formula', () => {
  const state = sampleState();
  assert.equal(shiftLogCsv(state), 'at,type,text\r\n');
  const texts = ['Plain', 'One, two', 'Say "cashew"', 'Line\nbreak', '=1+1', '+1', '-1', '@SUM(A1)', ' =1', '=A1,"x"', 'a=b'];
  state.shift.log = texts.map((text) => ({ at: AT, type: 'swap', text }));
  assert.equal(shiftLogCsv(state), `at,type,text\r\n${[
    'Plain', '"One, two"', '"Say ""cashew"""', '"Line\nbreak"', "'=1+1", "'+1", "'-1", "'@SUM(A1)", "' =1", '"\'=A1,""x"""', 'a=b',
  ].map((text) => `${AT},swap,${text}\r\n`).join('')}`);
});

test('new ids are unused, valid, and never revive a deleted record', () => {
  const state = busyState();
  assert.equal(newId('dish', state), 'dish-1');
  state.dishes[0].id = 'dish-1';
  state.people[0].id = 'dish-2';
  state.shift.swaps[1].inId = 'dish-3';
  assert.equal(newId('dish', state), 'dish-4');
  for (const prefix of ['__proto__', '', 'Crème Brûlée!', 'x'.repeat(500), undefined]) {
    const fresh = sampleState();
    fresh.people.push({ id: newId(prefix, fresh), name: 'New', role: '', onShift: true });
    assert.deepEqual(validateState(fresh).errors, []);
  }
});

test('states made by the engine survive a save, a load and an import', () => {
  let state = sampleState();
  const check = () => {
    assert.deepEqual(validateState(state), { ok: true, errors: [] });
    const storage = memory();
    saveState(storage, state);
    assert.deepEqual(loadState(storage), { state, recovered: false });
    assert.deepEqual(importState(exportState(state)).state, state);
  };
  const answer = (personId, swapId, kind, right) => {
    const { answerIndex } = engine.readBack(state, swapId, kind);
    state = engine.answerReadBack(state, {
      personId, swapId, kind, optionIndex: right ? answerIndex : (answerIndex + 1) % 3,
    }, AT).state;
    check();
  };
  for (const [outId, inId] of [
    ['basil-pesto', 'cashew-pesto'], ['candied-walnuts', 'candied-cashews'], ['soy-sauce', 'tamari'],
    ['brioche-bun', 'backup-bun'], ['canola-oil', 'sunflower-oil'],
  ]) {
    state = engine.logSwap(state, { outId, inId, by: 'maya' }, AT);
    check();
  }
  answer('theo', 's1', 'swap', false);
  answer('theo', 's1', 'swap', true);
  answer('priya', 's4', 'swap', true);
  state = engine.saveIngredient(state, { ...engine.getIngredient(state, 'backup-bun'), checked: true, allergens: ['wheat', 'sesame'] }, LATER);
  check();
  state = engine.undoSwap(state, 's1', LATER);
  check();
  answer('theo', 's1', 'undo', false);
  answer('theo', 's1', 'undo', true);
  state = engine.setOnShift(state, 'jonah', true, LATER);
  check();
  state = engine.removePerson(state, 'theo', LATER);
  check();
  state = engine.removeIngredient(state, 'cashew-pesto', LATER);
  check();
  const carried = engine.newShift(state, { carry: true }, LATER);
  state = engine.newShift(state, { carry: false }, LATER);
  check();
  state = carried;
  check();
});

test('a log that has grown for years still loads', () => {
  const state = busyState();
  state.shift.log = Array.from({ length: 50_000 }, () => ({ at: AT, type: 'shift', text: 'New shift started with no swaps.' }));
  const storage = memory();
  saveState(storage, state);
  assert.equal(loadState(storage).recovered, false);
});

test('the offline copy covers every source file and lists nothing that is missing', () => {
  const root = new URL('../', import.meta.url);
  const list = readFileSync(new URL('sw.js', root), 'utf8').match(/const APP = \[([^\]]*)\]/)[1];
  const cached = [...list.matchAll(/'([^']+)'/g)].map((match) => match[1]);
  const sources = readdirSync(new URL('src/', root), { recursive: true })
    .filter((name) => name.endsWith('.js')).map((name) => `src/${name.replaceAll('\\', '/')}`);
  assert.deepEqual(cached.filter((name) => name.startsWith('src/')).sort(), sources.sort());
  for (const name of cached) assert.ok(existsSync(new URL(name, root)), name);
});
