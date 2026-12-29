// Pieces shared by several views: tape, tickets, impact rows, people status.
import {
  currentIngredients, dishAllergens, getDish, getIngredient, getPerson, listLabels, needsConfirmation, pendingFor, tokenLabel,
} from '../engine.js';
import { h, icon, time } from './dom.js';

export function nameOf(found, fallback) {
  return found ? found.name : fallback;
}

export function ingredientName(state, id) {
  return nameOf(getIngredient(state, id), 'removed ingredient');
}

export function byLabel(state, by) {
  return nameOf(getPerson(state, by), by);
}

/** The strip of blue tape that heads every change. */
export function tape(outName, inName, { undone = false, tag = 'p', id } = {}) {
  const part = (word, name, lead) => h('span', { class: 'tape-part' }, lead, h('b', null, word), ' ', h('span', null, name));
  return h(tag, { class: `tape${undone ? ' tape-undone' : ''}`, id, tabindex: id ? '-1' : null },
    undone
      ? [part('UNDONE', `back to ${outName}`)]
      : [part('OUT', outName), ' ', h('span', { class: 'sr-only' }, 'replaced by '), part('IN', inName, icon('arrow'))]);
}

export function allergenLine(state, { tokens, unverified }) {
  const unread = unverified.length ? `label not read: ${unverified.map((id) => ingredientName(state, id)).join(', ')}` : '';
  if (!tokens.length) return unread ? `Can't confirm, ${unread}` : 'None of the 9 listed';
  const text = tokens.map(tokenLabel).join(', ');
  return unread ? `${text} (${unread})` : text;
}

export function change(kind, text) {
  const names = { gained: 'plus', lost: 'minus', unread: 'question', same: 'equals' };
  return h('li', { class: `change change-${kind}` }, icon(names[kind]), h('span', null, text));
}

export function changeLines(state, impact, { undone = false } = {}) {
  let { gained, lost } = impact;
  if (undone) {
    // Another swap may still hold in this dish, so only say what is true of it now.
    const listed = dishAllergens(state, impact.dishId).tokens;
    gained = impact.lost.filter((token) => listed.includes(token));
    lost = impact.gained.filter((token) => !listed.includes(token));
  }
  const lines = [];
  if (gained.length) lines.push(change('gained', `${undone ? 'Has' : 'Now has'} ${listLabels(gained)}${undone ? ' again' : ''}`));
  if (impact.unverified.length && !undone) {
    lines.push(change('unread', `Can't confirm: ${impact.unverified.map((id) => ingredientName(state, id)).join(', ')} label not read`));
  }
  // With an unread label nobody can say what went away.
  if (lost.length && (undone || !impact.unverified.length)) lines.push(change('lost', `No longer lists ${listLabels(lost)}`));
  if (!lines.length) lines.push(change('same', undone ? undoneLine(state, impact.dishId) : 'No allergen change'));
  return h('ul', { class: 'changes' }, lines);
}

function undoneLine(state, dishId) {
  const recipe = getDish(state, dishId)?.ingredientIds ?? [];
  const current = currentIngredients(state, dishId);
  const same = recipe.length === current.length && recipe.every((id) => current.includes(id));
  return same ? 'Back to the recipe' : 'Another swap still changes this dish';
}

/** The impacts worth reading. After a correction that includes dishes that no longer change. */
export function impactsToHear(swap) {
  return swap.rev > 1 ? swap.impacts : swap.impacts.filter((impact) => impact.severity !== 'same');
}

/** How many dishes use each ingredient right now. One pass, so long menus stay quick. */
export function usage(state) {
  const counts = new Map();
  for (const dish of state.dishes) {
    for (const id of currentIngredients(state, dish.id)) counts.set(id, (counts.get(id) || 0) + 1);
  }
  return counts;
}

/** Dish by dish list of what a swap did. `extra(impact)` can add content per dish. */
export function impactList(state, impacts, { undone, extra } = {}) {
  return h('ul', { class: 'impacts' }, impacts.map((impact) => h('li', { class: 'impact' },
    h('strong', { class: 'impact-dish' }, nameOf(getDish(state, impact.dishId), 'Removed dish')),
    changeLines(state, impact, { undone }),
    extra && extra(impact))));
}

export function beforeAfter(state, before, after) {
  const known = new Set(before.tokens);
  return h('p', { class: 'before-after' },
    h('span', null, allergenLine(state, before)),
    icon('arrow'), h('span', { class: 'sr-only' }, 'becomes'),
    h('span', null,
      after.tokens.length
        ? after.tokens.map((t, i) => [i ? ', ' : '', known.has(t) ? tokenLabel(t) : h('b', null, tokenLabel(t))])
        : (after.unverified.length ? "Can't confirm" : 'None of the 9 listed'),
      after.tokens.length && after.unverified.length ? ', label not read' : ''));
}

export function status(kind, text) {
  const icons = { heard: 'check', waiting: 'clock', off: 'minus', alert: 'alert', unread: 'question' };
  return h('span', { class: `status status-${kind}` }, icon(icons[kind]), h('span', null, text));
}

/** Swaps that belong on the rail: active ones, plus undone ones someone still has to hear about. */
export function railSwaps(state) {
  const owedUndo = new Set();
  for (const person of state.people) {
    if (!person.onShift) continue;
    for (const item of pendingFor(state, person.id)) if (item.kind === 'undo') owedUndo.add(item.swapId);
  }
  return state.shift.swaps.filter((s) => !s.undoneAt || owedUndo.has(s.id)).slice().reverse();
}

export function hearing(state, swap) {
  const kind = swap.undoneAt ? 'undo' : 'swap';
  const heard = [];
  const waiting = [];
  if (kind === 'swap' && !needsConfirmation(swap)) return { heard, waiting, needed: false };
  for (const person of state.people) {
    if (!person.onShift) continue;
    const owes = pendingFor(state, person.id).some((p) => p.swapId === swap.id && p.kind === kind);
    if (owes) waiting.push(person);
    else if (kind === 'swap' || state.shift.confirmations.some((c) => c.personId === person.id && c.swapId === swap.id)) heard.push(person);
  }
  return { heard, waiting, needed: true };
}

export function ticketMeta(state, swap) {
  const when = time(swap.undoneAt || swap.at);
  return h('p', { class: 'ticket-meta' },
    swap.undoneAt ? `Undone at ${when}` : `Logged by ${byLabel(state, swap.by)} at ${when}`,
    swap.rev > 1 && !swap.undoneAt ? '. Updated since, so everyone reads it back again' : '');
}

/** Dish ids that an active swap has changed, for "Changed today" marks. */
export function changedDishes(state) {
  const ids = new Set();
  for (const swap of state.shift.swaps) {
    if (swap.undoneAt) continue;
    for (const impact of swap.impacts) if (impact.severity !== 'same') ids.add(impact.dishId);
  }
  return ids;
}

export function currentLine(state, dishId) {
  return allergenLine(state, dishAllergens(state, dishId));
}

export function pageTitle(text, ...after) {
  return h('div', { class: 'page-head' }, h('h1', { tabindex: '-1' }, text), after);
}
