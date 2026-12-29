// Validation, persistence, import and export. Anything read from storage or a
// file is treated as untrusted: it is checked in full, then copied field by field.
import { isToken, ALLERGENS } from './engine.js';
import { sampleState } from './sample.js';

export const STORAGE_KEY = 'allheard.v1';

const MAX_BYTES = 1024 * 1024;
const MAX_ERRORS = 5;
const MAX_ITEMS = 10_000;
const MAX_ID = 100;
const MAX_NAME = 300;
const MAX_TEXT = 10_000;

const LOG_TYPES = ['swap', 'undo', 'heard', 'missed', 'shift', 'recipe'];
const FORBIDDEN_KEYS = ['__proto__', 'constructor', 'prototype'];
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,9})?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isCount = (value, min) => Number.isSafeInteger(value) && value >= min;

function isDate(value) {
  const match = typeof value === 'string' && ISO_DATE.exec(value);
  if (!match || Number.isNaN(Date.parse(value))) return false;
  // Date.parse rolls 30 February into March, so check the day exists.
  const [year, month, day] = match.slice(1, 4).map(Number);
  return month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID
    && /^[\w.:-]+$/.test(value) && !(value in Object.prototype);
}

function isText(value, max, { blank = false } = {}) {
  return typeof value === 'string' && value.length <= max && (blank || value.trim() !== '');
}

/** Looks for keys that could tamper with JavaScript objects, at any depth. */
function hasForbiddenKey(root) {
  const seen = new Set([root]);
  for (const item of seen) { // a Set also visits what is added during the loop
    for (const key of Object.keys(item)) {
      if (!Array.isArray(item) && FORBIDDEN_KEYS.includes(key)) return true;
      const child = item[key];
      if (child !== null && typeof child === 'object') seen.add(child);
    }
  }
  return false;
}

/** Shows a name in a message: short, and on one line. */
function quote(value) {
  const text = String(value).replace(/\s+/g, ' ').trim();
  return `"${text.length > 40 ? `${text.slice(0, 40)}...` : text}"`;
}

function severityOf({ gained, lost, unverified }) {
  if (gained.length) return 'alert';
  if (unverified.length) return 'unverified';
  return lost.length ? 'removed' : 'same';
}

/** Checks an array of { id, name } records and returns them by id. */
function checkRecords(list, label, plural, add, checkOne) {
  const byId = new Map();
  if (!Array.isArray(list)) {
    add(`The list of ${plural} is missing.`);
    return byId;
  }
  if (list.length > MAX_ITEMS) {
    add(`There are too many ${plural}. The limit is ${MAX_ITEMS}.`);
    return byId;
  }
  list.forEach((record, index) => {
    const where = `${label} number ${index + 1}`;
    if (!isObject(record)) return add(`${where} is not readable.`);
    const named = isText(record.name, MAX_NAME);
    if (!named) add(`${where} needs a name of up to ${MAX_NAME} characters.`);
    const title = named ? quote(record.name) : where;
    if (!isId(record.id)) return add(`${title} has a missing or unusable id.`);
    if (byId.has(record.id)) return add(`Two ${plural} share the id ${quote(record.id)}.`);
    byId.set(record.id, record);
    checkOne(record, title);
  });
  return byId;
}

/** Tokens must be specific. A bare group such as "fish" is not enough. */
function checkTokens(tokens, title, add) {
  if (!Array.isArray(tokens) || tokens.length > MAX_ITEMS) return add(`${title} has no readable allergen list.`);
  for (const token of tokens) {
    if (isToken(token)) continue;
    const group = ALLERGENS.find(({ id, needsKind }) => needsKind && id === token);
    add(group
      ? `${title} lists ${group.label.toLowerCase()} without saying which kind.`
      : `${title} lists an allergen this app does not know: ${quote(token)}.`);
  }
  if (new Set(tokens).size !== tokens.length) add(`${title} lists the same allergen twice.`);
}

function checkSwap(swap, title, { ingredients, dishes }, add) {
  // An undone swap is history: what it names may have been deleted since.
  const active = swap.undoneAt === null;
  const missing = (id, map) => !isId(id) || (active && !map.has(id));

  if (missing(swap.outId, ingredients) || missing(swap.inId, ingredients)) {
    add(`${title} uses an ingredient that is not in the list.`);
  } else if (swap.outId === swap.inId) {
    add(`${title} replaces an ingredient with itself.`);
  }
  if (!isText(swap.by, MAX_NAME, { blank: true })) add(`${title} does not say who logged it.`);
  if (!isDate(swap.at)) add(`${title} has a date that cannot be read.`);
  if (!active && !isDate(swap.undoneAt)) add(`${title} has an undo date that cannot be read.`);
  if (!isCount(swap.rev, 1)) add(`${title} has an unusable revision number.`);

  const { dishIds, impacts } = swap;
  if (!Array.isArray(dishIds) || dishIds.length === 0 || dishIds.length > MAX_ITEMS) {
    add(`${title} does not say which dishes it changes.`);
    return;
  }
  if (dishIds.some((id) => missing(id, dishes))) add(`${title} changes a dish that is not on the menu.`);
  if (new Set(dishIds).size !== dishIds.length) add(`${title} lists the same dish twice.`);

  if (!Array.isArray(impacts) || impacts.length > MAX_ITEMS || !impacts.every(isObject)) {
    add(`${title} has no readable list of allergen changes.`);
    return;
  }
  const covered = new Set(impacts.map((impact) => impact.dishId));
  if (covered.size !== impacts.length || covered.size !== new Set(dishIds).size
    || dishIds.some((id) => !covered.has(id))) {
    add(`${title} does not have exactly one allergen result for each dish it changes.`);
  }
  for (const impact of impacts) {
    if (missing(impact.dishId, dishes)) add(`${title} has an allergen result for a dish that is not on the menu.`);
    checkTokens(impact.gained, title, add);
    checkTokens(impact.lost, title, add);
    if (!Array.isArray(impact.unverified) || impact.unverified.length > MAX_ITEMS
      || impact.unverified.some((id) => missing(id, ingredients))) {
      add(`${title} has an unchecked ingredient that is not in the list.`);
    } else if (Array.isArray(impact.gained) && Array.isArray(impact.lost)
      && impact.severity !== severityOf(impact)) {
      // A wrong severity could hide a new allergen from the team.
      add(`${title} has a warning level that does not match its allergen changes.`);
    }
  }
}

function checkShift(shift, known, add) {
  if (!isObject(shift)) return add('The shift record is missing.');
  if (!isDate(shift.startedAt)) add('The shift start time cannot be read.');

  const swaps = new Map();
  let highest = 0;
  if (!Array.isArray(shift.swaps) || shift.swaps.length > MAX_ITEMS) {
    add('The list of swaps is missing or too long.');
  } else {
    shift.swaps.forEach((swap, index) => {
      const title = `Swap number ${index + 1}`;
      if (!isObject(swap)) return add(`${title} is not readable.`);
      if (typeof swap.id !== 'string' || !/^s[1-9]\d{0,14}$/.test(swap.id)) {
        add(`${title} has a missing or unusable id.`);
      } else if (swaps.has(swap.id)) {
        add(`Two swaps share the id ${quote(swap.id)}.`);
      } else {
        swaps.set(swap.id, swap);
        highest = Math.max(highest, Number(swap.id.slice(1)));
      }
      checkSwap(swap, title, known, add);
    });
  }
  if (!isCount(shift.nextId, 1) || shift.nextId <= highest) add('The number for the next swap is missing or already used.');

  if (!Array.isArray(shift.confirmations) || shift.confirmations.length > MAX_ITEMS) {
    add('The list of confirmations is missing or too long.');
  } else {
    shift.confirmations.forEach((item, index) => {
      const title = `Confirmation number ${index + 1}`;
      if (!isObject(item)) return add(`${title} is not readable.`);
      if (!isId(item.personId) || !known.people.has(item.personId)) add(`${title} is from someone who is not on the team list.`);
      const swap = swaps.get(item.swapId);
      if (!swap) add(`${title} is for a swap that does not exist.`);
      if (item.kind !== 'swap' && item.kind !== 'undo') add(`${title} does not say whether it is for a swap or an undo.`);
      else if (swap && item.kind === 'undo' && swap.undoneAt === null) add(`${title} is for an undo that did not happen.`);
      if (!isCount(item.rev, 1) || (swap && item.rev > swap.rev)) add(`${title} has an unusable revision number.`);
      if (!isDate(item.at)) add(`${title} has a date that cannot be read.`);
      if (!isCount(item.tries, 1)) add(`${title} has an unusable number of tries.`);
    });
  }

  // The log runs from shift to shift, so it has no line limit here.
  if (!Array.isArray(shift.log)) {
    add('The shift log is missing.');
  } else {
    shift.log.forEach((entry, index) => {
      const title = `Shift log line ${index + 1}`;
      if (!isObject(entry)) return add(`${title} is not readable.`);
      if (!isDate(entry.at)) add(`${title} has a date that cannot be read.`);
      if (!LOG_TYPES.includes(entry.type)) add(`${title} is of a kind this app does not know.`);
      if (!isText(entry.text, MAX_TEXT)) add(`${title} has no text, or too much.`);
    });
  }
}

function checkState(state, add) {
  if (!isObject(state)) return add('This does not look like an AllHeard file.');
  if (hasForbiddenKey(state)) return add('This file contains entries that are not allowed.');
  if (state.version !== 1) return add('This was not made by this version of AllHeard.');
  if (!isObject(state.restaurant) || !isText(state.restaurant.name, MAX_NAME)) {
    add(`The restaurant needs a name of up to ${MAX_NAME} characters.`);
  }

  const ingredients = checkRecords(state.ingredients, 'Ingredient', 'ingredients', add, (item, title) => {
    checkTokens(item.allergens, title, add);
    if (typeof item.checked !== 'boolean') add(`${title} does not say whether its label was checked.`);
  });
  const dishes = checkRecords(state.dishes, 'Dish', 'dishes', add, (dish, title) => {
    if (!isText(dish.section, MAX_NAME, { blank: true })) add(`${title} has a menu section that cannot be read.`);
    if (!Array.isArray(dish.ingredientIds) || dish.ingredientIds.length > MAX_ITEMS) {
      return add(`${title} has no readable ingredient list.`);
    }
    if (dish.ingredientIds.some((id) => !ingredients.has(id))) add(`${title} uses an ingredient that is not in the list.`);
    if (new Set(dish.ingredientIds).size !== dish.ingredientIds.length) add(`${title} lists the same ingredient twice.`);
  });
  const people = checkRecords(state.people, 'Person', 'people', add, (person, title) => {
    if (!isText(person.role, MAX_NAME, { blank: true })) add(`${title} has a role that cannot be read.`);
    if (typeof person.onShift !== 'boolean') add(`${title} does not say whether they are on shift.`);
  });
  checkShift(state.shift, { ingredients, dishes, people }, add);
}

/** Never throws. Reports at most five problems, in plain sentences. */
export function validateState(value) {
  const errors = new Set();
  try {
    checkState(value, (message) => {
      if (errors.size < MAX_ERRORS) errors.add(message);
    });
  } catch {
    errors.clear();
    errors.add('This does not look like an AllHeard file.');
  }
  return { ok: errors.size === 0, errors: [...errors] };
}

/** Copies known fields only, so nothing unexpected gets past validation. */
function cleanCopy({ restaurant, ingredients, dishes, people, shift }) {
  return {
    version: 1,
    restaurant: { name: restaurant.name },
    ingredients: ingredients.map(({ id, name, allergens, checked }) => ({ id, name, allergens: [...allergens], checked })),
    dishes: dishes.map(({ id, name, section, ingredientIds }) => ({ id, name, section, ingredientIds: [...ingredientIds] })),
    people: people.map(({ id, name, role, onShift }) => ({ id, name, role, onShift })),
    shift: {
      startedAt: shift.startedAt,
      nextId: shift.nextId,
      swaps: shift.swaps.map(({ id, outId, inId, dishIds, by, at, rev, impacts, undoneAt }) => ({
        id, outId, inId, dishIds: [...dishIds], by, at, rev,
        impacts: impacts.map(({ dishId, gained, lost, unverified, severity }) => (
          { dishId, gained: [...gained], lost: [...lost], unverified: [...unverified], severity })),
        undoneAt,
      })),
      confirmations: shift.confirmations.map(({ personId, swapId, kind, rev, at, tries }) => (
        { personId, swapId, kind, rev, at, tries })),
      log: shift.log.map(({ at, type, text }) => ({ at, type, text })),
    },
  };
}

/**
 * `recovered` is true when something was saved but could not be used. A first
 * visit, with nothing saved, gives the sample with `recovered: false`.
 */
export function loadState(storage) {
  try {
    const text = storage.getItem(STORAGE_KEY);
    if (text === null || text === undefined) return { state: sampleState(), recovered: false };
    const value = JSON.parse(text);
    if (validateState(value).ok) return { state: cleanCopy(value), recovered: false };
  } catch {
    // Blocked storage or broken JSON: use the sample.
  }
  return { state: sampleState(), recovered: true };
}

export function saveState(storage, state) {
  try {
    const text = JSON.stringify(state);
    if (typeof text !== 'string') return false;
    storage.setItem(STORAGE_KEY, text);
    return true;
  } catch {
    return false;
  }
}

export function exportState(state) {
  return `${JSON.stringify(state, null, 2)}\n`;
}

export function importState(text) {
  const fail = (...errors) => ({ ok: false, state: null, errors });
  if (typeof text !== 'string' || text.trim() === '') return fail('This file is empty.');
  if (text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES) {
    return fail('This file is too large. The limit is 1 MB.');
  }
  let value;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return fail('This file could not be read. Choose a file that was saved from AllHeard.');
  }
  const { ok, errors } = validateState(value);
  return ok ? { ok, state: cleanCopy(value), errors: [] } : fail(...errors);
}

/** RFC 4180. Cells a spreadsheet could run as a formula get a leading apostrophe. */
export function shiftLogCsv(state) {
  const cell = (value) => {
    let text = String(value ?? '');
    if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const rows = state.shift.log.map(({ at, type, text }) => [at, type, text]);
  return [['at', 'type', 'text'], ...rows].map((row) => `${row.map(cell).join(',')}\r\n`).join('');
}

/** Also avoids ids that only survive in shift history, so old records keep their meaning. */
export function newId(prefix, state) {
  const base = String(prefix).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';
  const { swaps, confirmations } = state.shift;
  const used = new Set([
    ...[...state.ingredients, ...state.dishes, ...state.people, ...swaps].map(({ id }) => id),
    ...swaps.flatMap(({ outId, inId, dishIds, impacts }) => (
      [outId, inId, ...dishIds, ...impacts.flatMap(({ unverified }) => unverified)])),
    ...confirmations.map(({ personId }) => personId),
  ]);
  let number = 1;
  while (used.has(`${base}-${number}`)) number += 1;
  return `${base}-${number}`;
}
