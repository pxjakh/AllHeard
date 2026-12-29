import { ALLERGENS, currentIngredients, getDish, getIngredient, guestCheck, listLabels, tokenLabel } from '../engine.js';
import { button, h, icon } from './dom.js';
import { currentLine, ingredientName, pageTitle } from './parts.js';

/** Specific kinds in any dish as it is made today, such as cashew or cod. */
export function kindsPresent(state) {
  const kinds = new Set();
  for (const dish of state.dishes) {
    for (const id of currentIngredients(state, dish.id)) {
      for (const token of getIngredient(state, id)?.allergens || []) if (token.includes(':')) kinds.add(token);
    }
  }
  return [...kinds].sort();
}

const shortKind = (token) => tokenLabel(token).replace(/ \([^)]*\)$/, '');

export function guestView(ctx) {
  const { state, ui } = ctx;
  const kinds = kindsPresent(state);
  ui.wanted = ui.wanted.filter((id) => ALLERGENS.some((a) => a.id === id) || kinds.includes(id));

  const toggle = (id, label) => {
    const on = ui.wanted.includes(id);
    return h('button', {
      type: 'button', class: 'chip', id: `allergen-${id}`, testid: `allergen-${id}`, 'aria-pressed': String(on),
      onclick: () => {
        ui.wanted = on ? ui.wanted.filter((w) => w !== id) : [...ui.wanted, id];
        ctx.refresh();
      },
    }, icon(on ? 'check' : 'plus'), h('span', null, label));
  };

  const results = ui.wanted.length ? guestCheck(state, ui.wanted) : null;
  const group = (key, title, mark, note) => {
    const rows = results.filter((r) => r.status === key);
    return h('section', { class: `result result-${key}`, 'aria-labelledby': `result-${key}` },
      h('h2', { id: `result-${key}` }, icon(mark), h('span', null, title), h('span', { class: 'result-count' }, String(rows.length))),
      h('p', { class: 'result-note' }, note),
      rows.length
        ? h('ul', null, rows.map((r) => h('li', null,
          h('div', { class: 'result-dish' }, h('strong', null, getDish(state, r.dishId).name), r.changed && h('span', { class: 'changed' }, 'Changed today')),
          h('p', null, detail(state, r)))))
        : h('p', { class: 'empty' }, 'No dishes here.'));
  };

  return h('div', { class: 'view' },
    pageTitle('What can the guest not have?'),
    h('p', { class: 'view-lead' }, 'Tap everything they mention. The list uses today\'s swaps, not the printed menu.'),
    h('div', { class: 'chips', role: 'group', 'aria-label': 'Allergens' }, ALLERGENS.map((a) => toggle(a.id, a.label))),
    kinds.length > 0 && h('div', { class: 'kinds' },
      h('p', { id: 'kinds-label' }, 'Only one kind? Pick it here instead.'),
      h('div', { class: 'chips chips-small', role: 'group', 'aria-labelledby': 'kinds-label' }, kinds.map((k) => toggle(k, shortKind(k))))),
    h('div', { class: 'guest-note' }, icon('alert'),
      h('p', null, h('b', null, 'Always ask the kitchen about cross-contact.'), ' Shared fryers, boards and utensils are not in this list, so "not listed in the recipe" is never a promise to a guest.')),
    results
      ? h('div', { class: 'results-wrap' },
        h('div', { class: 'results-head' },
          h('p', { role: 'status' }, 'Checking for ', h('b', null, listLabels(ui.wanted.map((id) => ALLERGENS.find((a) => a.id === id)?.label.toLowerCase() || id)))),
          button('Clear', { class: 'btn-small', id: 'clear-wanted', onclick: () => { ui.wanted = []; ctx.refresh(); ctx.focusTitle(); } }, 'cross')),
        h('div', { class: 'results' },
          group('contains', 'Contains', 'alert', 'Do not serve these to this guest.'),
          group('unverified', "Can't confirm", 'question', 'An ingredient label has not been read.'),
          group('not-listed', 'Not listed in the recipe', 'minus', 'Check with the kitchen before you offer these.')))
      : h('p', { class: 'empty' }, 'Nothing picked yet. Tap an allergen above and every dish sorts itself.'));
}

function detail(state, row) {
  if (row.status === 'contains') return listLabels(row.matches);
  if (row.status === 'unverified') {
    const unread = currentIngredients(state, row.dishId).filter((id) => !getIngredient(state, id)?.checked);
    return `Label not read: ${unread.map((id) => ingredientName(state, id)).join(', ')}`;
  }
  return `Listed today: ${currentLine(state, row.dishId)}`;
}
