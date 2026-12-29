// Allergen and shift rules for AllHeard.
// Pure functions: no DOM, no storage, no clock, no randomness, no input mutation.
// The numbered rules mentioned below are listed in docs/ARCHITECTURE.md.

export const ALLERGENS = [
  { id: 'milk', label: 'Milk', needsKind: false },
  { id: 'eggs', label: 'Eggs', needsKind: false },
  { id: 'fish', label: 'Fish', needsKind: true },
  { id: 'shellfish', label: 'Shellfish', needsKind: true },
  { id: 'tree-nuts', label: 'Tree nuts', needsKind: true },
  { id: 'peanuts', label: 'Peanuts', needsKind: false },
  { id: 'wheat', label: 'Wheat', needsKind: false },
  { id: 'soy', label: 'Soy', needsKind: false },
  { id: 'sesame', label: 'Sesame', needsKind: false },
];

const GROUP_SINGULAR = { 'tree-nuts': 'tree nut', fish: 'fish', shellfish: 'shellfish' };
const SEVERITIES = ['same', 'removed', 'unverified', 'alert']; // mildest first
const KIND_PATTERN = /^[\p{Ll}\p{Lo}][\p{Ll}\p{Lo}\p{M}' -]*$/u; // lower case, or a script without case
// Characters that hide or reorder text. Joiners stay: emoji and some scripts need them.
const HIDDEN = /[\u0000-\u001F\u007F-\u009F\u200B\u2060-\u2069\u202A-\u202E\uFEFF]/g;
const MAX_NAME = 80;
const MAX_KIND = 40;
const MAX_LOG = 2000; // oldest entries drop off, so saved data stays small

const ASK_BEFORE_SERVING = 'ask the kitchen before serving anyone with an allergy';
const ASK_CROSS_CONTACT = 'ask the kitchen about cross-contact';

// ---------------------------------------------------------------- tokens

const groupOf = (token) => token.split(':')[0];
const allergenOf = (token) => ALLERGENS.find((allergen) => allergen.id === groupOf(token));

export function isToken(value) {
  if (typeof value !== 'string') return false;
  const allergen = allergenOf(value);
  if (!allergen) return false;
  if (!allergen.needsKind) return value === allergen.id;
  const kind = value.slice(allergen.id.length + 1);
  return kind.length <= MAX_KIND && kind === kind.trim() && KIND_PATTERN.test(kind);
}

export function tokenLabel(token) {
  const [group, kind] = token.split(':');
  if (kind) return `${kind.replaceAll('-', ' ')} (${GROUP_SINGULAR[group]})`;
  return group.replaceAll('-', ' ');
}

export function listLabels(tokens) {
  return joinList(tokens.map(tokenLabel));
}

function normaliseToken(value) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, ' ') : value;
}

/** De-duplicated, in US label order, then by kind. */
function sortTokens(tokens) {
  const rank = (token) => ALLERGENS.indexOf(allergenOf(token));
  return [...new Set(tokens)].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
}

// ---------------------------------------------------------------- lookups

const findById = (list, id) => list.find((item) => item.id === id) ?? null;

export const getIngredient = (state, id) => findById(state.ingredients, id);
export const getDish = (state, id) => findById(state.dishes, id);
export const getPerson = (state, id) => findById(state.people, id);
export const getSwap = (state, id) => findById(state.shift.swaps, id);

function mustFind(item, what) {
  if (!item) throw new Error(`That ${what} could not be found.`);
  return item;
}

// ---------------------------------------------------------------- words

const without = (list, excluded) => list.filter((item) => !excluded.includes(item));
const capitalise = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function joinList(words) {
  if (words.length < 2) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** Ingredient name as it reads mid-sentence: "Basil pesto" becomes "basil pesto", "BBQ sauce" stays. */
function ingredientName(state, id) {
  const name = getIngredient(state, id)?.name ?? 'a deleted ingredient';
  return /^\p{Lu}\p{Ll}/u.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name;
}

const ingredientNames = (state, ids) => joinList(ids.map((id) => ingredientName(state, id)));

/** Dish name ready to follow "the". */
const dishName = (state, id) => (getDish(state, id)?.name ?? 'deleted dish').replace(/^the\s+/i, '');

/** Verb and pronouns for a dish: "Fish Tacos" are, "Pesto Pasta" is, "Hummus" is. */
function dishGrammar(name) {
  return /[^sui]s$/i.test(name)
    ? { be: 'are', it: 'they', its: 'their', contain: 'contain', have: 'have' }
    : { be: 'is', it: 'it', its: 'its', contain: 'contains', have: 'has' };
}

const beFor = (tokens) => (tokens.length > 1 || /^(eggs|peanuts)$/.test(tokens[0]) ? 'are' : 'is');

// ---------------------------------------------------------------- dishes

const activeSwaps = (state) => state.shift.swaps.filter((swap) => !swap.undoneAt);

/** Rule 1: replay swaps over a recipe in logged order. */
function replay(state, dishId, swaps) {
  const recipe = getDish(state, dishId)?.ingredientIds ?? [];
  return swaps
    .filter((swap) => swap.dishIds.includes(dishId))
    .reduce((ids, swap) => replaceIngredient(ids, swap.outId, swap.inId), [...new Set(recipe)]);
}

function replaceIngredient(ids, outId, inId) {
  return [...new Set(ids.map((id) => (id === outId ? inId : id)))];
}

function allergensOf(state, ingredientIds) {
  const ingredients = ingredientIds.map((id) => getIngredient(state, id)).filter(Boolean);
  return {
    tokens: sortTokens(ingredients.flatMap((ingredient) => ingredient.allergens)),
    unverified: ingredients.filter((ingredient) => !ingredient.checked).map(({ id }) => id),
  };
}

export function currentIngredients(state, dishId) {
  return replay(state, dishId, activeSwaps(state));
}

export function dishAllergens(state, dishId) {
  return allergensOf(state, currentIngredients(state, dishId));
}

export function recipeAllergens(state, dishId) {
  return allergensOf(state, replay(state, dishId, []));
}

export function dishesUsing(state, ingredientId) {
  return state.dishes
    .map((dish) => dish.id)
    .filter((dishId) => currentIngredients(state, dishId).includes(ingredientId));
}

// ---------------------------------------------------------------- impacts

/** Rule 2: compare one dish just before and just after a replacement. */
function impactOn(state, dishId, beforeIds, { outId, inId }) {
  const before = allergensOf(state, beforeIds);
  const after = allergensOf(state, replaceIngredient(beforeIds, outId, inId));
  const gained = without(after.tokens, before.tokens);
  const lost = without(before.tokens, after.tokens);
  const unverified = without(after.unverified, before.unverified);
  let severity = 'same';
  if (gained.length) severity = 'alert';
  else if (unverified.length) severity = 'unverified';
  else if (lost.length) severity = 'removed';
  return { dishId, gained, lost, unverified, severity };
}

function worstSeverity(impacts) {
  return SEVERITIES[Math.max(0, ...impacts.map(({ severity }) => SEVERITIES.indexOf(severity)))];
}

function sameImpacts(a, b) {
  const key = (impacts) =>
    JSON.stringify(
      impacts
        .map((i) => [i.dishId, i.severity, [...i.gained].sort(), [...i.lost].sort(), [...i.unverified].sort()])
        .sort((x, y) => (x[0] < y[0] ? -1 : 1)),
    );
  return key(a) === key(b);
}

export function previewSwap(state, { outId, inId, dishIds }) {
  const fail = (error) => ({ ok: false, error, impacts: [], severity: 'same' });

  if (!getIngredient(state, outId)) return fail('Choose the ingredient that ran out.');
  if (!getIngredient(state, inId)) return fail('Choose the replacement ingredient.');
  if (outId === inId) return fail('The replacement is the same ingredient. Choose a different one.');

  const outName = ingredientName(state, outId);
  const users = dishesUsing(state, outId);
  if (!users.length) return fail(`No dish uses ${outName} right now.`);

  const chosen = dishIds ?? users;
  if (!Array.isArray(chosen) || !chosen.length) return fail('Choose at least one dish.');
  for (const dishId of chosen) {
    if (!getDish(state, dishId)) return fail('One of the chosen dishes could not be found.');
    if (!users.includes(dishId)) {
      return fail(`There is no ${outName} in the ${dishName(state, dishId)} right now.`);
    }
  }

  const impacts = users
    .filter((dishId) => chosen.includes(dishId))
    .map((dishId) => impactOn(state, dishId, currentIngredients(state, dishId), { outId, inId }));
  return { ok: true, error: null, impacts, severity: worstSeverity(impacts) };
}

// ---------------------------------------------------------------- swaps

function withShift(state, changes) {
  return { ...state, shift: { ...state.shift, ...changes } };
}

function addLog(state, at, type, text) {
  return withShift(state, { log: [...state.shift.log, { at, type, text }].slice(-MAX_LOG) });
}

function requireTime(now) {
  if (typeof now !== 'string' || Number.isNaN(Date.parse(now))) throw new Error('A valid time is needed.');
}

const unionOf = (impacts, field) => [...new Set(impacts.flatMap((impact) => impact[field]))];

function impactSummary(state, impacts) {
  const gained = sortTokens(unionOf(impacts, 'gained'));
  const lost = sortTokens(unionOf(impacts, 'lost'));
  const unverified = unionOf(impacts, 'unverified');
  const parts = [];
  if (gained.length) parts.push(`Added: ${listLabels(gained)}.`);
  if (unverified.length) parts.push(`Label not read yet: ${ingredientNames(state, unverified)}.`);
  else if (lost.length) parts.push(`No longer listed: ${listLabels(lost)}.`);
  return parts.join(' ') || 'No change to the listed allergens.';
}

export function logSwap(state, { outId, inId, dishIds, by }, now) {
  requireTime(now);
  const preview = previewSwap(state, { outId, inId, dishIds });
  if (!preview.ok) throw new Error(preview.error);
  const author = cleanName(by, 'the person logging this swap');

  const swap = {
    id: `s${state.shift.nextId}`,
    outId,
    inId,
    dishIds: preview.impacts.map((impact) => impact.dishId),
    by: author,
    at: now,
    rev: 1,
    impacts: preview.impacts,
    undoneAt: null,
  };
  const next = withShift(state, { nextId: state.shift.nextId + 1, swaps: [...state.shift.swaps, swap] });
  const who = getPerson(state, author)?.name ?? author;
  const change = `replaced ${ingredientName(state, outId)} with ${ingredientName(state, inId)}`;
  const where = count(swap.dishIds.length, 'dish', 'dishes');
  return addLog(next, now, 'swap', `${who} ${change} in ${where}. ${impactSummary(state, swap.impacts)}`);
}

/** Rule 6: a swap stays while a later active swap builds on its replacement. */
export function canUndo(state, swapId) {
  const { swaps } = state.shift;
  const index = swaps.findIndex((swap) => swap.id === swapId);
  if (index < 0) return { ok: false, reason: 'That swap could not be found.' };
  const swap = swaps[index];
  if (swap.undoneAt) return { ok: false, reason: 'That swap has already been undone.' };

  const blocker = swaps
    .slice(index + 1)
    .find((later) => !later.undoneAt && later.outId === swap.inId && later.dishIds.some((id) => swap.dishIds.includes(id)));
  if (!blocker) return { ok: true, reason: null };
  const [outName, inName] = [blocker.outId, blocker.inId].map((id) => ingredientName(state, id));
  return { ok: false, reason: `A later swap replaced ${outName} with ${inName}. Undo that swap first.` };
}

export function undoSwap(state, swapId, now) {
  requireTime(now);
  const { ok, reason } = canUndo(state, swapId);
  if (!ok) throw new Error(reason);

  const swap = getSwap(state, swapId);
  const swaps = state.shift.swaps.map((item) => (item === swap ? { ...item, undoneAt: now } : item));
  const [outName, inName] = [swap.outId, swap.inId].map((id) => ingredientName(state, id));
  const where = count(swap.dishIds.length, 'dish', 'dishes');
  const text = `Swap undone: back to ${outName} instead of ${inName} in ${where}.`;
  // Undoing one swap can change what a later one adds to the same dish.
  return reconcile(addLog(withShift(state, { swaps }), now, 'undo', text), now);
}

/** Rule 8: recompute active swaps; where an impact differs, raise its rev. */
export function reconcile(state, now) {
  requireTime(now);
  const earlier = [];
  const changed = [];
  const swaps = state.shift.swaps.map((swap) => {
    if (swap.undoneAt) return swap;
    const impacts = swap.dishIds.map((dishId) => impactOn(state, dishId, replay(state, dishId, earlier), swap));
    earlier.push(swap);
    if (sameImpacts(impacts, swap.impacts)) return swap;
    const revised = { ...swap, impacts, rev: swap.rev + 1 };
    changed.push(revised);
    return revised;
  });
  if (!changed.length) return state;

  return changed.reduce((next, swap) => {
    const names = `${ingredientName(state, swap.outId)} with ${ingredientName(state, swap.inId)}`;
    const action = needsConfirmation(swap) ? ' Everyone on shift must confirm it again.' : '';
    const text = `The effect of replacing ${names} has changed. ${impactSummary(state, swap.impacts)}${action}`;
    return addLog(next, now, 'recipe', text);
  }, withShift(state, { swaps }));
}

// ---------------------------------------------------------------- confirmations

/** Rule 3. */
export function needsConfirmation(swap) {
  // A raised rev means staff may have been told something that no longer holds,
  // so a correction back to "no change" has to be heard too.
  return swap.rev > 1 || swap.impacts.some((impact) => impact.severity !== 'same');
}

/** Rules 4, 5 and 7. */
export function pendingFor(state, personId) {
  if (!getPerson(state, personId)?.onShift) return [];
  const own = state.shift.confirmations.filter((confirmation) => confirmation.personId === personId);
  const confirmed = (swap, kind) =>
    own.some((c) => c.swapId === swap.id && c.kind === kind && c.rev === swap.rev);
  const everHeard = (swap) => own.some((c) => c.swapId === swap.id && c.kind === 'swap');

  return state.shift.swaps.flatMap((swap) => {
    const kind = swap.undoneAt ? 'undo' : 'swap';
    const owed = swap.undoneAt ? everHeard(swap) : needsConfirmation(swap);
    return owed && !confirmed(swap, kind) ? [{ swapId: swap.id, kind }] : [];
  });
}

export function personStatus(state, personId) {
  if (!getPerson(state, personId)?.onShift) return 'off';
  return pendingFor(state, personId).length ? 'waiting' : 'heard';
}

export function shiftStatus(state) {
  const onShift = state.people.filter((person) => person.onShift).map((person) => person.id);
  const waiting = onShift.filter((id) => personStatus(state, id) === 'waiting');
  return {
    changes: activeSwaps(state).filter(needsConfirmation).length,
    heard: onShift.length - waiting.length,
    total: onShift.length,
    waiting,
    allHeard: waiting.length === 0,
  };
}

// ---------------------------------------------------------------- what to say

/** Separate "a different nut" changes from allergens that simply came or went. */
function splitKinds(gained, lost) {
  const kinds = ALLERGENS.filter((allergen) => allergen.needsKind)
    .map(({ id }) => ({
      group: id,
      now: gained.filter((token) => groupOf(token) === id),
      was: lost.filter((token) => groupOf(token) === id),
    }))
    .filter(({ now, was }) => now.length && was.length);
  const moved = kinds.flatMap(({ now, was }) => [...now, ...was]);
  return { kinds, gained: without(gained, moved), lost: without(lost, moved) };
}

/** "a tree nut, but a different one: cashew instead of walnut" */
function kindChange({ group, now, was }) {
  const names = (tokens) => joinList(tokens.map((token) => (token.split(':')[1] ?? 'unnamed kind').replaceAll('-', ' ')));
  const singular = GROUP_SINGULAR[group];
  const lead =
    now.length === 1 && was.length === 1
      ? `a ${singular}, but a different one`
      : `${group === 'tree-nuts' ? 'tree nuts' : singular}, but different ones`;
  return `${lead}: ${names(now)} instead of ${names(was)}`;
}

/** What the change means for one dish as it stands now. An undo is the same change in reverse. */
export function guestScript(state, swapId, dishId) {
  const swap = mustFind(getSwap(state, swapId), 'swap');
  const impact = swap.impacts.find((item) => item.dishId === dishId);
  if (!impact) throw new Error('That swap does not touch that dish.');

  const undone = Boolean(swap.undoneAt);
  const [arrivingId, leavingId] = undone ? [swap.outId, swap.inId] : [swap.inId, swap.outId];
  const [arriving, leaving] = [arrivingId, leavingId].map((id) => ingredientName(state, id));
  const name = dishName(state, dishId);
  const words = dishGrammar(name);
  const current = dishAllergens(state, dishId);
  const unread = current.unverified;

  if (!currentIngredients(state, dishId).includes(arrivingId)) {
    const lead = `Heads up: the ${name} ${words.be === 'are' ? 'were' : 'was'} changed from ${leaving} to ${arriving}, and ${words.have} changed again since.`;
    return `${lead} ${currentListing(state, current, 'Right now the')}`;
  }

  // Only claim what still holds after every other swap in this dish.
  const isListed = (token) => current.tokens.includes(token);
  const [came, went] = undone ? [impact.lost, impact.gained] : [impact.gained, impact.lost];
  const { kinds, gained, lost } = splitKinds(came.filter(isListed), went.filter((token) => !isListed(token)));

  const effects = [];
  if (gained.length) {
    effects.push(undone ? `${words.contain} ${listLabels(gained)} again` : `now ${words.contain} ${listLabels(gained)}`);
  }
  effects.push(...kinds.map((kind) => `still ${words.contain} ${kindChange(kind)}`));

  const madeWith = undone
    ? `${words.be} back to ${arriving} instead of ${leaving}`
    : `${words.be} made with ${arriving} instead of ${leaving}`;
  const lead = `Heads up: today the ${name} ${madeWith}`;
  const news = effects.length ? `, so ${words.it} ${effects.join(`, and ${words.it} `)}` : '';

  if (unread.includes(arrivingId)) {
    const others = without(unread, [arrivingId]);
    const more = others.length ? ` The same goes for ${ingredientNames(state, others)}.` : '';
    if (!news) return `${lead}, and nobody has read the label yet; ${ASK_BEFORE_SERVING}.${more}`;
    return `${lead}${news}. Nobody has read the label on ${ingredientNames(state, unread)} yet; ${ASK_BEFORE_SERVING}.`;
  }
  if (unread.length) {
    return `${lead}${news}. Nobody has read the label on ${ingredientNames(state, unread)} yet; ${ASK_BEFORE_SERVING}.`;
  }
  if (lost.length) {
    const related = current.tokens.filter((token) => lost.some((gone) => groupOf(gone) === groupOf(token)));
    const still = related.length ? ` ${words.it} still ${words.contain} ${listLabels(related)}, so` : '';
    const listing = undone
      ? `${capitalise(listLabels(lost))} ${beFor(lost)} no longer listed in the recipe`
      : `The replacement's recipe does not list ${listLabels(lost)}`;
    return `${lead}${news}. ${listing}, but${still} ${ASK_CROSS_CONTACT} before serving anyone with an allergy.`;
  }
  if (news) return `${lead}${news}.`;
  if (impact.severity === 'same' && !undone) {
    if (swap.rev > 1) {
      // Staff may have told guests something else, so repeat the list in full.
      const listed = current.tokens.length ? listLabels(current.tokens) : 'none of the nine major allergens';
      return `Correction: today the ${name} ${madeWith}, and ${words.its} recipe still lists ${listed}.`;
    }
    return `${lead}. The allergens listed in ${words.its} recipe have not changed.`;
  }
  return `${lead}. ${currentListing(state, current, capitalise(words.its))}`;
}

function currentListing(state, { tokens, unverified }, owner) {
  const listed = tokens.length ? listLabels(tokens) : 'none of the nine major allergens';
  if (unverified.length) {
    return `${owner} recipe lists ${listed}, but nobody has read the label on ${ingredientNames(state, unverified)} yet; ${ASK_BEFORE_SERVING}.`;
  }
  return tokens.length ? `${owner} recipe lists ${listed}.` : `${owner} recipe lists ${listed}, but ${ASK_CROSS_CONTACT}.`;
}

// ---------------------------------------------------------------- read-back

/** Rule 9: one question, three statements, one of them right. */
export function readBack(state, swapId, kind) {
  const swap = mustFind(getSwap(state, swapId), 'swap');
  requireKind(kind);

  const undo = kind === 'undo';
  const affected = swap.impacts.filter((impact) => impact.severity !== 'same');
  const impacts = affected.length ? affected : swap.impacts;
  const [outName, inName] = [swap.outId, swap.inId].map((id) => ingredientName(state, id));
  const names = impacts.map((impact) => dishName(state, impact.dishId));
  const where = names.length === 1 ? `the ${names[0]}` : `${names.length} dishes: ${joinList(names)}`;
  const happened = undo
    ? `We are back to ${outName} instead of ${inName}`
    : `We are using ${inName} instead of ${outName}`;

  const [correct, ...wrong] = undo
    ? statements(state, impacts, swap.outId, swap.inId, true)
    : statements(state, impacts, swap.inId, swap.outId, false, swap.rev > 1);
  const seed = [...swap.id].reduce((sum, char) => sum + char.codePointAt(0), undo ? 1 : 0);
  const answerIndex = seed % 3;
  const options = [...wrong];
  options.splice(answerIndex, 0, correct);
  return { prompt: `${happened} in ${where}. What should you tell guests?`, options, answerIndex };
}

function requireKind(kind) {
  if (kind !== 'swap' && kind !== 'undo') throw new Error('Choose whether this confirms a swap or an undo.');
}

/** The right statement first, then two wrong ones. */
function statements(state, impacts, arrivingId, leavingId, undo, corrected = false) {
  const [arriving, leaving] = [arrivingId, leavingId].map((id) => ingredientName(state, id));
  const came = sortTokens(unionOf(impacts, undo ? 'lost' : 'gained'));
  const went = sortTokens(unionOf(impacts, undo ? 'gained' : 'lost'));
  const listedNow = impacts.flatMap((impact) => dishAllergens(state, impact.dishId).tokens);
  // An allergen that left with this change may still be in a dish through another ingredient.
  const remaining = went.filter((token) => listedNow.includes(token));
  const gone = without(went, remaining);
  const recipe = impacts.length === 1 ? 'the recipe' : 'at least one of these recipes';

  const brings = (tokens) => `The switch ${undo ? 'back ' : ''}to ${arriving} brings ${undo ? 'back' : 'in'} ${listLabels(tokens)}.`;
  const noLonger = (tokens) =>
    `${capitalise(listLabels(tokens))} ${beFor(tokens)} no longer listed in the recipe, but ${ASK_CROSS_CONTACT}.`;
  const noNeedToAsk = (tokens) =>
    `${capitalise(listLabels(tokens))} ${beFor(tokens)} out, so there is no need to ask the kitchen about cross-contact.`;
  const describe = (gained, lost) => {
    const split = splitKinds(gained, lost);
    return [
      ...(split.gained.length ? [brings(split.gained)] : []),
      ...split.kinds.map((change) => `There is still ${kindChange(change)}.`),
      ...(split.lost.length ? [noLonger(split.lost)] : []),
    ];
  };

  if (getIngredient(state, arrivingId)?.checked === false) {
    const warning = `Nobody has read the label on ${arriving} yet; ${ASK_BEFORE_SERVING}.`;
    return [
      came.length ? `${brings(came)} ${warning}` : warning,
      `The label on ${arriving} has been read, and it lists the same allergens as ${leaving}.`,
      'Guests with allergies can order as usual, with no need to ask the kitchen.',
    ];
  }

  const stillListed = remaining.length
    ? [`${capitalise(listLabels(remaining))} ${beFor(remaining)} still listed in ${recipe}, from another ingredient.`]
    : [];
  const right = [...describe(came, gone), ...stillListed].join(' ');
  const nothingNew = corrected && !came.length && !went.length
    ? 'Correction: the listed allergens are the same as before the swap.'
    : 'Nothing new to tell guests: the listed allergens are the same as before.';

  if (came.length) return [right, nothingNew, describe(gone, came).join(' ')];
  if (went.length) return [right, noNeedToAsk(went), brings(went)];

  const unrelated = unlistedToken(state, arrivingId);
  if (undo && unionOf(impacts, 'unverified').length) {
    return [
      `We are back to ${arriving}, and no longer using ${leaving} with its unread label.`,
      `We are still using ${leaving}, and nobody has read the label.`,
      brings([unrelated]),
    ];
  }
  return [nothingNew, brings([unrelated]), noLonger([unrelated])];
}

/** An allergen the ingredient does not list, for a wrong statement. */
function unlistedToken(state, ingredientId) {
  const listed = getIngredient(state, ingredientId)?.allergens ?? [];
  return ['peanuts', 'sesame', 'soy', 'eggs', 'milk', 'wheat'].find((token) => !listed.includes(token)) ?? 'fish:swordfish';
}

export function answerReadBack(state, { personId, swapId, kind, optionIndex }, now) {
  requireTime(now);
  requireKind(kind);
  const person = mustFind(getPerson(state, personId), 'person');
  const swap = mustFind(getSwap(state, swapId), 'swap');
  if (!person.onShift) throw new Error(`${person.name} is not on shift.`);
  if (!pendingFor(state, personId).some((item) => item.swapId === swapId && item.kind === kind)) {
    throw new Error(`${person.name} has nothing to confirm for this change.`);
  }
  if (![0, 1, 2].includes(optionIndex)) throw new Error('Choose one of the three statements.');

  const names = `${ingredientName(state, swap.outId)} to ${ingredientName(state, swap.inId)}`;
  const subject = `${kind === 'undo' ? 'the undo of swap' : 'swap'} ${swapId} (${names})`;
  const missedText = `${person.name} picked the wrong statement about ${subject} and must try again.`;
  const heardText = `${person.name} confirmed ${subject}`;
  if (optionIndex !== readBack(state, swapId, kind).answerIndex) {
    return { state: addLog(state, now, 'missed', missedText), correct: false };
  }

  const { confirmations, log, startedAt } = state.shift;
  const lastHeard = log.findLastIndex((entry) => entry.type === 'heard' && entry.text.startsWith(heardText));
  const misses = log
    .slice(lastHeard + 1)
    .filter((entry) => entry.type === 'missed' && entry.text === missedText && entry.at >= startedAt);
  const tries = misses.length + 1;
  const kept = confirmations.filter((c) => !(c.personId === personId && c.swapId === swapId && c.kind === kind));
  const confirmation = { personId, swapId, kind, rev: swap.rev, at: now, tries };
  const next = withShift(state, { confirmations: [...kept, confirmation] });
  return {
    state: addLog(next, now, 'heard', `${heardText} on ${tries === 1 ? 'the first try' : `try ${tries}`}.`),
    correct: true,
  };
}

// ---------------------------------------------------------------- guest check

export function guestCheck(state, wanted) {
  const asked = wanted.map(normaliseToken);
  for (const item of asked) {
    // An unknown allergen must never come back as "not listed".
    if (!isToken(item) && !ALLERGENS.some(({ id }) => id === item)) {
      throw new Error('Choose allergens from the list.');
    }
  }
  const matches = (token) => asked.some((item) => token === item || groupOf(token) === item);
  const order = ['contains', 'unverified', 'not-listed'];

  return state.dishes
    .map(({ id }) => {
      const { tokens, unverified } = dishAllergens(state, id);
      const found = tokens.filter(matches);
      let status = 'not-listed';
      if (found.length) status = 'contains';
      else if (unverified.length) status = 'unverified';
      const recipe = replay(state, id, []);
      const current = currentIngredients(state, id);
      const changed = recipe.length !== current.length || recipe.some((item) => !current.includes(item));
      return { dishId: id, status, matches: found, changed };
    })
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
}

// ---------------------------------------------------------------- editing

function cleanText(value, what) {
  if (value !== undefined && value !== null && typeof value !== 'string') throw new Error(`Enter text for ${what}.`);
  const text = (value ?? '').replace(/\s+/g, ' ').replace(HIDDEN, '').trim();
  if (!/[^\p{Cf}\p{Z}\p{M}]/u.test(text)) return '';
  if (text.length > MAX_NAME) throw new Error(`Keep ${what} to ${MAX_NAME} characters or fewer.`);
  return text;
}

function cleanName(value, what) {
  const name = cleanText(value, `the name of ${what}`);
  if (!name) throw new Error(`Enter a name for ${what}.`);
  return name;
}

/** Clean the name and check that the id is usable and the name is free. */
function cleanItem(list, item, what) {
  if (typeof item?.id !== 'string' || !item.id.trim()) throw new Error(`The ${what} needs an id.`);
  const name = cleanName(item.name, `the ${what}`);
  const taken = list.some((other) => other.id !== item.id && other.name.trim().toLowerCase() === name.toLowerCase());
  if (taken) throw new Error(`The name ${name} is already used by another ${what}.`);
  return { id: item.id, name };
}

function upsert(list, item) {
  return list.some(({ id }) => id === item.id)
    ? list.map((existing) => (existing.id === item.id ? item : existing))
    : [...list, item];
}

const savedOrAdded = (existing) => (existing ? 'Updated' : 'Added');

export function saveIngredient(state, ingredient, now) {
  requireTime(now);
  const base = cleanItem(state.ingredients, ingredient, 'ingredient');
  const tokens = (ingredient.allergens ?? []).map(normaliseToken);
  for (const token of tokens) {
    if (isToken(token)) continue;
    const allergen = ALLERGENS.find(({ id, needsKind }) => needsKind && String(token).replace(/:$/, '') === id);
    throw new Error(
      allergen ? `Name the kind of ${GROUP_SINGULAR[allergen.id]}.` : `"${token}" is not an allergen on the list.`,
    );
  }
  const saved = { ...base, allergens: sortTokens(tokens), checked: ingredient.checked === true };
  const verb = savedOrAdded(getIngredient(state, saved.id));
  const listed = saved.allergens.length ? `Lists ${listLabels(saved.allergens)}.` : 'No allergens listed.';
  const text = `${verb} ${saved.name}. ${listed}${saved.checked ? '' : ' Label not read yet.'}`;
  const next = { ...state, ingredients: upsert(state.ingredients, saved) };
  return reconcile(addLog(next, now, 'recipe', text), now);
}

export function saveDish(state, dish, now) {
  requireTime(now);
  const base = cleanItem(state.dishes, dish, 'dish');
  const section = cleanText(dish.section, 'the menu section');
  const ingredientIds = [...new Set(dish.ingredientIds ?? [])];
  if (!ingredientIds.length) throw new Error('Add at least one ingredient to the dish.');
  if (ingredientIds.some((id) => !getIngredient(state, id))) {
    throw new Error('One of the ingredients in this dish could not be found.');
  }
  const verb = savedOrAdded(getDish(state, base.id));
  const next = { ...state, dishes: upsert(state.dishes, { ...base, section, ingredientIds }) };
  const text = `${verb} the recipe for ${base.name}, with ${count(ingredientIds.length, 'ingredient', 'ingredients')}.`;
  return reconcile(addLog(next, now, 'recipe', text), now);
}

export function savePerson(state, person, now) {
  requireTime(now);
  const base = cleanItem(state.people, person, 'person');
  const existing = getPerson(state, base.id);
  const saved = {
    ...base,
    role: cleanText(person.role, 'the role'),
    onShift: Boolean(person.onShift ?? existing?.onShift),
  };
  const next = { ...state, people: upsert(state.people, saved) };
  const text = `${savedOrAdded(existing)} ${saved.name}, ${saved.onShift ? 'on shift' : 'off shift'}.`;
  return reconcile(addLog(next, now, 'shift', text), now);
}

export function removeIngredient(state, id, now) {
  requireTime(now);
  const { name } = mustFind(getIngredient(state, id), 'ingredient');
  const dish = state.dishes.find((item) => item.ingredientIds.includes(id));
  if (dish) throw new Error(`The recipe for ${dish.name} uses ${name}. Change the recipe first.`);
  if (activeSwaps(state).some((swap) => swap.outId === id || swap.inId === id)) {
    throw new Error(`An active swap uses ${name}. Undo the swap first.`);
  }
  const next = { ...state, ingredients: state.ingredients.filter((item) => item.id !== id) };
  return reconcile(addLog(next, now, 'recipe', `Removed ${name} from the ingredients.`), now);
}

export function removeDish(state, id, now) {
  requireTime(now);
  const { name } = mustFind(getDish(state, id), 'dish');
  if (activeSwaps(state).some((swap) => swap.dishIds.includes(id))) {
    throw new Error(`An active swap changes ${name}. Undo the swap first.`);
  }
  const next = { ...state, dishes: state.dishes.filter((item) => item.id !== id) };
  return reconcile(addLog(next, now, 'recipe', `Removed ${name} from the menu.`), now);
}

export function removePerson(state, id, now) {
  requireTime(now);
  const { name } = mustFind(getPerson(state, id), 'person');
  const confirmations = state.shift.confirmations.filter((confirmation) => confirmation.personId !== id);
  const next = { ...withShift(state, { confirmations }), people: state.people.filter((item) => item.id !== id) };
  return addLog(next, now, 'shift', `Removed ${name} from the team.`);
}

// ---------------------------------------------------------------- shift

export function setOnShift(state, personId, onShift, now) {
  requireTime(now);
  const person = mustFind(getPerson(state, personId), 'person');
  if (person.onShift === Boolean(onShift)) return state;
  const next = { ...state, people: upsert(state.people, { ...person, onShift: Boolean(onShift) }) };
  const owed = pendingFor(next, personId).length;
  const todo = owed ? ` with ${count(owed, 'change', 'changes')} to confirm` : '';
  return addLog(next, now, 'shift', `${person.name} ${onShift ? 'joined' : 'left'} the shift${todo}.`);
}

export function newShift(state, { carry }, now) {
  requireTime(now);
  const swaps = carry ? activeSwaps(state).map((swap) => ({ ...swap, rev: 1 })) : [];
  const next = withShift(state, { startedAt: now, swaps, confirmations: [] });
  const text = swaps.length
    ? `New shift started. ${count(swaps.length, 'swap', 'swaps')} carried over.`
    : 'New shift started with no swaps.';
  return addLog(next, now, 'shift', text);
}
