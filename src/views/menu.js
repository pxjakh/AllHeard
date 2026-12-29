import {
  ALLERGENS, currentIngredients, dishAllergens, recipeAllergens, removeDish, removeIngredient, removePerson, saveDish, saveIngredient, savePerson, tokenLabel,
} from '../engine.js';
import { sampleState } from '../sample.js';
import { exportState, importState, newId } from '../store.js';
import { openDialog } from './dialog.js';
import { button, byName, day, download, field, h, icon, plural, time } from './dom.js';
import { labelDialog } from './kitchen.js';
import { allergenLine, changedDishes, currentLine, ingredientName, pageTitle, usage } from './parts.js';
import { emptyLabel, labelFrom, labelPicker, readLabel } from './picker.js';

const TABS = [['', 'Dishes'], ['ingredients', 'Ingredients'], ['staff', 'Staff'], ['setup', 'Setup']];

export function menuView(ctx) {
  const tab = TABS.some(([id]) => id === ctx.route.param) ? ctx.route.param : '';
  const body = { '': dishes, ingredients, staff, setup }[tab](ctx);
  return h('div', { class: 'view' },
    pageTitle('Menu', h('div', { class: 'head-actions' },
      button('Print allergen sheet', { id: 'print-sheet', testid: 'print-sheet', onclick: () => { printSheet(ctx.state); window.print(); } }, 'print'))),
    h('nav', { class: 'subnav', 'aria-label': 'Menu sections' }, TABS.map(([id, label]) => h('a', {
      href: id ? `#/menu/${id}` : '#/menu', 'aria-current': id === tab ? 'page' : null, testid: `menu-tab-${id || 'dishes'}`,
    }, label))),
    body);
}

export function sections(state) {
  const map = new Map();
  for (const dish of state.dishes) {
    const key = dish.section || 'Other';
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(dish);
  }
  return [...map];
}

function dishes(ctx) {
  const { state } = ctx;
  const changed = changedDishes(state);
  return h('div', null,
    h('div', { class: 'list-head' },
      h('p', { class: 'view-lead' }, `${plural(state.dishes.length, 'dish', 'dishes')}, with allergens as they are made right now.`),
      button('Add dish', { id: 'add-dish', testid: 'add-dish', onclick: () => dishDialog(ctx) }, 'plus')),
    state.dishes.length ? null : h('p', { class: 'empty' }, state.ingredients.length ? 'No dishes yet. Add your first one.' : 'No dishes yet. Add ingredients first, then build dishes from them.'),
    sections(state).map(([name, list]) => h('section', { class: 'menu-section' },
      h('h2', null, name),
      h('ul', { class: 'rows' }, list.map((dish) => h('li', { class: 'row' },
        h('div', { class: 'row-text' },
          h('div', { class: 'row-title' }, h('strong', null, dish.name), changed.has(dish.id) && h('span', { class: 'changed' }, 'Changed today')),
          h('p', null, currentLine(state, dish.id)),
          changed.has(dish.id) && h('p', { class: 'row-was' }, `Recipe: ${allergenLine(state, recipeAllergens(state, dish.id))}`)),
        button('Edit', { class: 'btn-small', id: `edit-dish-${dish.id}`, 'aria-label': `Edit ${dish.name}`, onclick: () => dishDialog(ctx, dish) })))))));
}

function ingredients(ctx) {
  const { state } = ctx;
  const uses = usage(state);
  return h('div', null,
    h('div', { class: 'list-head' },
      h('p', { class: 'view-lead' }, 'What each packet label says. Editing one updates every dish that uses it.'),
      button('Add ingredient', { id: 'add-ingredient', testid: 'add-ingredient', onclick: () => ingredientDialog(ctx) }, 'plus')),
    state.ingredients.length ? null : h('p', { class: 'empty' }, 'No ingredients yet. Add the ones your dishes use.'),
    h('ul', { class: 'rows rows-two' }, state.ingredients.slice().sort(byName).map((item) => {
      const used = uses.get(item.id) || 0;
      return h('li', { class: 'row' },
        h('div', { class: 'row-text' },
          h('div', { class: 'row-title' }, h('strong', null, item.name), !item.checked && h('span', { class: 'unread' }, icon('question'), 'Label not read')),
          h('p', null, item.checked ? allergenLine(state, { tokens: item.allergens, unverified: [] }) : "Can't confirm any allergen"),
          h('p', { class: 'row-was' }, used ? `In ${plural(used, 'dish', 'dishes')}` : 'Not in a dish now')),
        item.checked
          ? button('Edit', { class: 'btn-small', id: `edit-ingredient-${item.id}`, 'aria-label': `Edit ${item.name}`, onclick: () => ingredientDialog(ctx, item) })
          : button('Read label', { class: 'btn-small', id: `edit-ingredient-${item.id}`, 'aria-label': `Read label of ${item.name}`, onclick: () => labelDialog(ctx, item) }));
    })));
}

function staff(ctx) {
  const { state } = ctx;
  return h('div', null,
    h('div', { class: 'list-head' },
      h('p', { class: 'view-lead' }, 'Everyone who needs to hear about changes. Switch people on and off shift from the Floor.'),
      button('Add person', { id: 'add-person', testid: 'add-person', onclick: () => personDialog(ctx) }, 'plus')),
    state.people.length ? null : h('p', { class: 'empty' }, 'No staff yet. Add the first person.'),
    h('ul', { class: 'rows rows-two' }, state.people.map((p) => h('li', { class: 'row' },
      h('div', { class: 'row-text' }, h('div', { class: 'row-title' }, h('strong', null, p.name)), h('p', null, `${p.role || 'No role'}, ${p.onShift ? 'on shift' : 'off shift'}`)),
      button('Edit', { class: 'btn-small', id: `edit-person-${p.id}`, 'aria-label': `Edit ${p.name}`, onclick: () => personDialog(ctx, p) })))));
}

function setup(ctx) {
  const { state, ui } = ctx;
  if (ui.restaurantName === null) ui.restaurantName = state.restaurant.name;
  const file = h('input', { type: 'file', id: 'import-file', accept: '.json,application/json', testid: 'import-file', onchange: (e) => readBackup(ctx, e.target) });
  return h('div', { class: 'setup' },
    h('form', {
      class: 'setup-block',
      onsubmit: (e) => {
        e.preventDefault();
        const name = ui.restaurantName.trim();
        if (!name) return ctx.notice('Give the restaurant a name.');
        if (ctx.mutate((s) => ({ ...s, restaurant: { ...s.restaurant, name } }))) {
          ui.restaurantName = null;
          ctx.refresh();
          ctx.say('Restaurant name saved.');
        }
        return undefined;
      },
    },
    h('h2', null, 'Restaurant'),
    field('restaurant-name', 'Name', h('input', { type: 'text', id: 'restaurant-name', value: ui.restaurantName, maxlength: 80, autocomplete: 'organization', oninput: (e) => { ui.restaurantName = e.target.value; } })),
    h('button', { type: 'submit', class: 'btn', id: 'save-restaurant' }, 'Save name')),
    h('section', { class: 'setup-block' },
      h('h2', null, 'Backup'),
      h('p', null, 'Everything is stored in this browser only. Save a file to move it to another device.'),
      button('Export backup', { id: 'export', testid: 'export', onclick: () => download(`allheard-backup-${ctx.now().slice(0, 10)}.json`, exportState(state), 'application/json') }, 'download'),
      field('import-file', 'Import a backup file', file),
      ui.importErrors.length > 0 && h('div', { class: 'form-error', role: 'alert', testid: 'import-errors' }, icon('alert'),
        h('div', null, h('p', null, h('b', null, "That file wasn't imported. Nothing was changed.")), h('ul', null, ui.importErrors.slice(0, 8).map((text) => h('li', null, text)),
          ui.importErrors.length > 8 && h('li', null, `And ${plural(ui.importErrors.length - 8, 'more problem')}.`))))),
    h('section', { class: 'setup-block' },
      h('h2', null, 'Sample restaurant'),
      h('p', null, 'Go back to Marigold Cafe with its full menu and no swaps. This replaces what is stored here.'),
      button('Reset to sample', { id: 'reset-sample', testid: 'reset-sample', onclick: () => openDialog({
        title: 'Reset to the sample restaurant?',
        body: h('p', null, 'Your menu, staff and shift log in this browser will be replaced. Export a backup first if you want to keep them.'),
        confirm: 'Reset to sample',
        danger: true,
        onsubmit: () => {
          ctx.replace(freshSample(ctx.now()));
          ctx.say('Reset to Marigold Cafe.');
        },
      }) }, 'undo')));
}

export function freshSample(now) {
  const state = sampleState();
  state.shift.startedAt = now;
  return state;
}

async function readBackup(ctx, input) {
  const file = input.files && input.files[0];
  if (!file) return;
  let result;
  try {
    result = file.size > 1024 * 1024
      ? { ok: false, errors: ['The file is larger than 1 MB, so it is not an AllHeard backup.'] }
      : importState(await file.text());
  } catch {
    result = { ok: false, errors: ['The file could not be read.'] };
  }
  ctx.ui.importErrors = result.ok ? [] : result.errors;
  ctx.refresh();
  if (!result.ok) return;
  const next = result.state;
  openDialog({
    title: `Import ${next.restaurant.name}?`,
    body: h('p', null, `The file has ${plural(next.dishes.length, 'dish', 'dishes')}, ${plural(next.ingredients.length, 'ingredient')} and ${plural(next.people.length, 'person', 'people')}. It replaces what is stored in this browser.`),
    confirm: 'Replace with this backup',
    onsubmit: () => {
      ctx.replace(next);
      ctx.say('Backup imported.');
    },
  });
}

/** Two-step delete that lives inside an edit dialog. */
function deleteButton(ctx, label, run) {
  let armed = false;
  const problem = h('p', { class: 'hint', role: 'alert' });
  const node = button(label, {
    class: 'btn-quiet-danger',
    onclick: () => {
      if (!armed) {
        armed = true;
        node.lastChild.textContent = `${label}? Tap again to confirm`;
        return;
      }
      const error = ctx.attempt(run);
      if (error) problem.textContent = error;
      else {
        node.closest('dialog').close();
        ctx.say('Deleted.');
        ctx.focusTitle();
      }
    },
  });
  return [node, problem];
}

function dishDialog(ctx, dish) {
  const { state } = ctx;
  const chosen = new Set(dish ? dish.ingredientIds : []);
  const name = h('input', { type: 'text', id: 'dish-name', value: dish ? dish.name : '', maxlength: 80, autocomplete: 'off' });
  const section = h('input', { type: 'text', id: 'dish-section', value: dish ? dish.section : '', maxlength: 60, autocomplete: 'off', list: 'dish-sections' });
  const count = h('p', { class: 'hint', 'aria-live': 'polite' });
  const list = h('div', { class: 'scroll-list' });
  const tally = () => { count.textContent = chosen.size ? `${plural(chosen.size, 'ingredient')} in this dish` : 'Tick everything in the recipe.'; };
  const rows = state.ingredients.slice().sort((a, b) => (chosen.has(b.id) - chosen.has(a.id)) || byName(a, b)).map((item) => {
    const row = h('label', { class: 'check', for: `pick-${item.id}` },
      h('input', { type: 'checkbox', id: `pick-${item.id}`, checked: chosen.has(item.id), onchange: (e) => { if (e.target.checked) chosen.add(item.id); else chosen.delete(item.id); tally(); } }),
      h('span', null, item.name));
    return { row, text: item.name.toLowerCase() };
  });
  list.append(...rows.map((r) => r.row));
  tally();
  const search = h('input', { type: 'search', id: 'dish-search', autocomplete: 'off', onkeydown: (e) => { if (e.key === 'Enter') e.preventDefault(); }, oninput: (e) => { const q = e.target.value.trim().toLowerCase(); for (const r of rows) r.row.hidden = !r.text.includes(q); } });
  const swapped = dish && currentIngredients(state, dish.id).join() !== dish.ingredientIds.join();

  openDialog({
    title: dish ? `Edit ${dish.name}` : 'Add a dish',
    body: [
      field('dish-name', 'Dish name', name),
      field('dish-section', 'Menu section', section),
      h('datalist', { id: 'dish-sections' }, sections(state).map(([s]) => h('option', { value: s }))),
      swapped && h('p', { class: 'hint' }, 'This is the written recipe. Active swaps are applied on top of it.'),
      h('fieldset', { class: 'plain' }, h('legend', null, 'Ingredients'),
        field('dish-search', 'Find an ingredient', search), count, list),
    ],
    confirm: dish ? 'Save dish' : 'Add dish',
    extra: dish && deleteButton(ctx, 'Delete dish', (s, now) => removeDish(s, dish.id, now)),
    onsubmit: () => {
      if (!name.value.trim()) return 'Give the dish a name.';
      if (!chosen.size) return 'Tick at least one ingredient, or AllHeard has nothing to check.';
      const error = ctx.attempt((s, now) => saveDish(s, {
        id: dish ? dish.id : newId('dish', s), name: name.value.trim(), section: section.value.trim() || 'Other', ingredientIds: s.ingredients.map((i) => i.id).filter((id) => chosen.has(id)),
      }, now));
      if (!error) ctx.say('Dish saved.');
      return error;
    },
  });
}

function ingredientDialog(ctx, item) {
  const name = h('input', { type: 'text', id: 'ingredient-name', value: item ? item.name : '', maxlength: 80, autocomplete: 'off' });
  const draft = item ? labelFrom(item) : emptyLabel();
  openDialog({
    title: item ? `Edit ${item.name}` : 'Add an ingredient',
    body: [
      field('ingredient-name', 'Name on the packet', name),
      labelPicker(draft, 'edit', () => {}),
      item && h('p', { class: 'hint' }, 'If this changes a swapped dish, everyone on shift reads that swap back again.'),
    ],
    confirm: item ? 'Save ingredient' : 'Add ingredient',
    extra: item && deleteButton(ctx, 'Delete ingredient', (s, now) => removeIngredient(s, item.id, now)),
    onsubmit: () => {
      if (!name.value.trim()) return 'Give the ingredient a name.';
      const label = readLabel(draft);
      if (label.error) return label.error;
      const error = ctx.attempt((s, now) => saveIngredient(s, { id: item ? item.id : newId('ingredient', s), name: name.value.trim(), allergens: label.allergens, checked: label.checked }, now));
      if (!error) ctx.say('Ingredient saved.');
      return error;
    },
  });
}

function personDialog(ctx, person) {
  const name = h('input', { type: 'text', id: 'person-name', value: person ? person.name : '', maxlength: 60, autocomplete: 'off' });
  const role = h('input', { type: 'text', id: 'person-role', value: person ? person.role : 'Server', maxlength: 60, autocomplete: 'off' });
  openDialog({
    title: person ? `Edit ${person.name}` : 'Add a person',
    body: [field('person-name', 'Name', name), field('person-role', 'Role', role)],
    confirm: person ? 'Save person' : 'Add person',
    extra: person && deleteButton(ctx, 'Delete person', (s, now) => removePerson(s, person.id, now)),
    onsubmit: () => {
      if (!name.value.trim()) return 'Give the person a name.';
      const error = ctx.attempt((s, now) => {
        const current = person && s.people.find((p) => p.id === person.id);
        return savePerson(s, { id: person ? person.id : newId('person', s), name: name.value.trim(), role: role.value.trim() || 'Server', onShift: current ? current.onShift : true }, now);
      });
      if (!error) ctx.say('Person saved.');
      return error;
    },
  });
}

/** Fills the print-only sheet: one table, dishes by allergens. */
export function printSheet(state) {
  const changed = changedDishes(state);
  const now = new Date().toISOString();
  const cell = (tokens, unread, { id, needsKind }) => {
    const found = tokens.filter((t) => t.split(':')[0] === id);
    if (found.length) return h('td', { class: 'yes' }, needsKind ? found.map((t) => tokenLabel(t).replace(/ \([^)]*\)$/, '')).join(', ') : 'Yes');
    return h('td', null, unread ? '?' : '');
  };
  document.getElementById('print-root').replaceChildren(
    h('h1', null, `${state.restaurant.name} allergen sheet`),
    h('p', null, `${day(now)}, printed ${time(now)}. Out of date as soon as the kitchen swaps an ingredient.`),
    h('table', null,
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Dish'), ALLERGENS.map((a) => h('th', { scope: 'col' }, a.label)))),
      h('tbody', null, sections(state).map(([name, list]) => [
        h('tr', { class: 'print-section' }, h('th', { colspan: String(ALLERGENS.length + 1), scope: 'colgroup' }, name)),
        list.map((dish) => {
          const { tokens, unverified } = dishAllergens(state, dish.id);
          return h('tr', null,
            h('th', { scope: 'row' }, dish.name,
              changed.has(dish.id) && h('span', { class: 'print-changed' }, 'Changed today'),
              unverified.length > 0 && h('span', { class: 'print-changed' }, `Label not read: ${unverified.map((id) => ingredientName(state, id)).join(', ')}`)),
            ALLERGENS.map((a) => cell(tokens, unverified.length > 0, a)));
        }),
      ]))),
    h('p', null, 'A blank box means not listed in the recipe. A question mark means a label has not been read. Neither covers cross-contact: ask the kitchen.'));
}
