import {
  canUndo, dishAllergens, dishesUsing, getDish, getIngredient, logSwap, needsConfirmation, previewSwap, saveIngredient, undoSwap,
} from '../engine.js';
import { newId } from '../store.js';
import { openDialog } from './dialog.js';
import { button, byName, field, h, icon, names, plural, select } from './dom.js';
import {
  beforeAfter, changeLines, hearing, impactList, ingredientName, pageTitle, railSwaps, status, tape, ticketMeta, usage,
} from './parts.js';
import { emptyLabel, labelFrom, labelPicker, readLabel } from './picker.js';

const NEW = '__new';
const SCENARIOS = [
  { id: 'pesto', label: 'Pesto ran out', out: 'basil-pesto', in: 'cashew-pesto' },
  { id: 'nut', label: 'Different nut, same group', out: 'candied-walnuts', in: 'candied-cashews' },
  { id: 'bun', label: 'Unlabelled bun', out: 'brioche-bun', in: 'backup-bun' },
  { id: 'tamari', label: 'Soy sauce to tamari', out: 'soy-sauce', in: 'tamari' },
];

export function emptySwap() {
  return { outId: '', inId: '', skipped: [], by: '', newName: '', label: emptyLabel() };
}

/** Drops choices that no longer exist after an edit, a reset or a change in another tab. */
export function cleanSwap(state, draft) {
  const users = draft.outId ? dishesUsing(state, draft.outId) : [];
  if (draft.outId && !users.length) {
    draft.outId = '';
    draft.skipped = [];
  }
  if (draft.inId && draft.inId !== NEW && (!getIngredient(state, draft.inId) || draft.inId === draft.outId)) draft.inId = '';
  draft.skipped = draft.skipped.filter((id) => users.includes(id));
  if (!state.people.some((p) => p.name === draft.by)) {
    const onShift = state.people.filter((p) => p.onShift);
    const lead = onShift.find((p) => /kitchen|chef|cook/i.test(p.role)) || onShift[0] || state.people[0];
    draft.by = lead ? lead.name : '';
  }
}

/** Works out what the draft would do. Returns the state to log against, so a new ingredient is included. */
function plan(state, draft, now) {
  if (!draft.outId || !draft.inId) return { ready: false };
  const dishIds = dishesUsing(state, draft.outId).filter((id) => !draft.skipped.includes(id));
  let base = state;
  let inId = draft.inId;
  if (inId === NEW) {
    const name = draft.newName.trim();
    if (!name) return { ready: false, problem: 'Name the new ingredient to see what changes.' };
    if (state.ingredients.some((i) => i.name.toLowerCase() === name.toLowerCase())) return { ready: false, problem: `${name} is already in the list. Choose it under "Using instead".` };
    const label = readLabel(draft.label);
    if (label.error) return { ready: false, problem: label.error };
    inId = newId('ingredient', state);
    try {
      base = saveIngredient(state, { id: inId, name, allergens: label.allergens, checked: label.checked }, now);
    } catch (error) {
      return { ready: false, problem: error.message };
    }
  }
  if (!dishIds.length) return { ready: false, problem: 'Tick at least one dish that gets the swap.' };
  const swap = { outId: draft.outId, inId, dishIds };
  const preview = previewSwap(base, swap);
  if (!preview.ok) return { ready: false, problem: preview.error };
  return { ready: true, base, swap, preview };
}

function summary(preview) {
  const count = preview.impacts.filter((i) => i.severity !== 'same').length;
  if (!count) return status('heard', 'No allergen change. It will be logged, with nothing to read back.');
  const text = `${plural(count, 'dish changes', 'dishes change')} allergens`;
  if (preview.severity === 'alert') return status('alert', text);
  if (preview.severity === 'unverified') return status('unread', `${plural(count, 'dish', 'dishes')} can't be confirmed until someone reads the label`);
  return status('waiting', text);
}

export function kitchenView(ctx) {
  const { state, ui } = ctx;
  const draft = ui.swap;
  cleanSwap(state, draft);
  const preview = h('section', { class: 'preview', testid: 'preview', 'aria-labelledby': 'preview-title' });

  function log() {
    const now = ctx.now();
    const result = plan(state, draft, now);
    if (!result.ready) {
      ctx.notice(result.problem || 'Choose what ran out and what you are using instead.');
      return;
    }
    let id;
    const done = ctx.mutate(() => {
      const next = logSwap(result.base, { ...result.swap, by: draft.by || 'Kitchen' }, now);
      id = next.shift.swaps[next.shift.swaps.length - 1].id;
      ui.dropped = id;
      ui.swap = { ...emptySwap(), by: draft.by };
      return next;
    });
    if (!done) return;
    ctx.say('Swap logged. The ticket is on the rail.');
    ctx.focus(`ticket-title-${id}`, 'rail-title');
  }

  function drawPreview() {
    const result = plan(state, draft, ctx.now());
    const title = h('h2', { id: 'preview-title' }, 'What this changes');
    if (!result.ready) {
      preview.replaceChildren(title, h('p', { class: 'preview-empty' }, result.problem || 'Choose what ran out and what you are using instead. The dishes that change show up here before you log anything.'));
      return;
    }
    const { base, swap } = result;
    // Simulated only, to read the allergens each dish would end up with.
    const after = logSwap(base, { ...swap, by: draft.by || 'Kitchen' }, ctx.now());
    preview.replaceChildren(title,
      tape(ingredientName(base, swap.outId), ingredientName(base, swap.inId)),
      h('div', { class: 'preview-summary' }, summary(result.preview)),
      h('ul', { class: 'impacts' }, result.preview.impacts.map((impact) => h('li', { class: 'impact' },
        h('strong', { class: 'impact-dish' }, getDish(state, impact.dishId).name),
        changeLines(base, impact),
        impact.severity !== 'same' && beforeAfter(base, dishAllergens(base, impact.dishId), dishAllergens(after, impact.dishId))))),
      h('div', { class: 'preview-action' },
        button('Log this swap', { class: 'btn-primary btn-large', id: 'log-swap', testid: 'log-swap', onclick: log })));
  }

  const used = usage(state);
  const inUse = state.ingredients.filter((i) => used.has(i.id)).sort(byName);
  const others = state.ingredients.filter((i) => i.id !== draft.outId).sort(byName);
  const users = draft.outId ? dishesUsing(state, draft.outId) : [];

  const form = h('form', { class: 'swap-form', onsubmit: (e) => { e.preventDefault(); ctx.focus('log-swap'); } },
    h('h2', { class: 'sr-only' }, 'Log a swap'),
    field('out-select', "We're out of",
      select('out-select', [{ value: '', label: 'Choose an ingredient' }, ...inUse.map((i) => ({ value: i.id, label: i.name }))], draft.outId, (value) => {
        draft.outId = value;
        draft.skipped = [];
        ctx.refresh();
      }, { 'data-testid': 'out-select' })),
    field('in-select', 'Using instead',
      select('in-select', [
        { value: '', label: 'Choose a replacement' },
        { value: NEW, label: 'Add a new ingredient' },
        ...others.map((i) => ({ value: i.id, label: i.checked ? i.name : `${i.name} (label not read)` })),
      ], draft.inId, (value) => { draft.inId = value; ctx.refresh(value === NEW ? 'new-name' : null); }, { 'data-testid': 'in-select' })),
    draft.inId === NEW && h('div', { class: 'new-ingredient' },
      field('new-name', 'Name on the packet', h('input', {
        type: 'text', id: 'new-name', value: draft.newName, maxlength: 80, autocomplete: 'off',
        oninput: (e) => { draft.newName = e.target.value; drawPreview(); },
      })),
      labelPicker(draft.label, 'new', drawPreview)),
    users.length > 0 && h('fieldset', { class: 'plain' },
      h('legend', null, 'Which dishes get the swap?'),
      h('div', { class: 'checks' }, users.map((id) => h('label', { class: 'check', for: `dish-${id}` },
        h('input', {
          type: 'checkbox', id: `dish-${id}`, checked: !draft.skipped.includes(id),
          onchange: (e) => {
            draft.skipped = e.target.checked ? draft.skipped.filter((d) => d !== id) : [...draft.skipped, id];
            drawPreview();
          },
        }),
        h('span', null, getDish(state, id).name))))),
    field('by-select', 'Logged by',
      select('by-select', state.people.length ? state.people.map((p) => ({ value: p.name, label: `${p.name}, ${p.role}` })) : [{ value: '', label: 'Kitchen' }], draft.by, (value) => { draft.by = value; })));
  drawPreview();

  const rail = railSwaps(state);
  return h('div', { class: 'view' },
    pageTitle('Out of something?'),
    hint(ctx),
    h('div', { class: 'kitchen-grid' }, form, preview),
    h('section', { class: 'rail-section', 'aria-labelledby': 'rail-title' },
      h('h2', { id: 'rail-title' }, rail.length ? `On the rail: ${plural(rail.length, 'change')}` : 'On the rail'),
      h('div', { class: 'rail' }),
      rail.length
        ? h('ul', { class: 'tickets' }, rail.map((swap) => h('li', null, ticket(ctx, swap))))
        : h('p', { class: 'rail-empty' }, 'No swaps this shift. Log one above and its ticket hangs here until the shift ends or you undo it.')));
}

function hint(ctx) {
  const { state, ui } = ctx;
  const usable = SCENARIOS.filter((s) => getIngredient(state, s.out) && getIngredient(state, s.in));
  if (ui.hintClosed || !usable.length) return null;
  return h('section', { class: 'hint-bar', 'aria-label': 'Quick examples' },
    h('p', null, h('b', null, 'New here?'), ' Try one of these, then log it.'),
    h('div', { class: 'hint-buttons' }, usable.map((s) => {
      const gone = !dishesUsing(state, s.out).length;
      return button(s.label, {
        class: 'btn-small', id: `scenario-${s.id}`, testid: `scenario-${s.id}`, disabled: gone, title: gone ? 'Already swapped' : null,
        onclick: () => {
          ui.swap = { ...emptySwap(), by: ui.swap.by, outId: s.out, inId: s.in };
          ctx.refresh();
          ctx.say(`${s.label}: form filled in. Check the preview, then log the swap.`);
          const panel = document.querySelector('.preview');
          if (panel.getBoundingClientRect().bottom > window.innerHeight) panel.scrollIntoView({ block: 'nearest' });
        },
      }, gone && 'check');
    })),
    h('button', { type: 'button', class: 'icon-btn', id: 'hint-close', 'aria-label': 'Hide examples', onclick: () => { ctx.closeHint(); } }, icon('cross')));
}

function ticket(ctx, swap) {
  const { state, ui } = ctx;
  const { heard, waiting, needed } = hearing(state, swap);
  const undone = !!swap.undoneAt;
  const undo = undone ? null : canUndo(state, swap.id);
  const unread = getIngredient(state, swap.inId);
  const reasonId = `undo-reason-${swap.id}`;
  const dropped = ui.dropped === swap.id;

  return h('article', { class: `ticket${dropped ? ' ticket-drop' : ''}`, testid: `ticket-${swap.id}`, 'aria-labelledby': `ticket-title-${swap.id}` },
    tape(ingredientName(state, swap.outId), ingredientName(state, swap.inId), { undone, tag: 'h3', id: `ticket-title-${swap.id}` }),
    ticketMeta(state, swap),
    impactList(state, swap.impacts, { undone }),
    needed ? h('div', { class: 'heard-by' },
      h('p', { class: 'heard-count' }, waiting.length ? `${heard.length} of ${heard.length + waiting.length} heard` : 'All heard'),
      h('ul', { class: 'heard-list' },
        waiting.length > 0 && h('li', null, status('waiting', `Waiting on ${names(waiting.map((p) => p.name))}`)),
        heard.length > 0 && h('li', null, status('heard', `${names(heard.map((p) => p.name))} heard`))),
      waiting.length > 0 && h('a', { href: '#/floor', class: 'text-link' }, 'Go to the floor to read it back'))
      : h('div', { class: 'heard-by' }, status('off', 'Nothing to read back')),
    !undone && h('div', { class: 'ticket-actions' },
      unread && !unread.checked && button('Read the label', { class: 'btn-primary', id: `read-${swap.id}`, testid: `read-label-${swap.id}`, onclick: () => labelDialog(ctx, unread) }, 'label'),
      button('Undo', {
        id: `undo-${swap.id}`, testid: `undo-${swap.id}`, disabled: !undo.ok, 'aria-describedby': undo.ok ? null : reasonId,
        onclick: () => {
          const told = needsConfirmation(swap) && heard.length > 0;
          if (ctx.mutate((s, now) => undoSwap(s, swap.id, now))) {
            ctx.say(told ? 'Swap undone. Everyone who heard it now has to hear that it is off.' : 'Swap undone.');
            if (!document.getElementById(`ticket-title-${swap.id}`)) ctx.focus('rail-title');
            else ctx.focus(`ticket-title-${swap.id}`);
          }
        },
      }, 'undo'),
      !undo.ok && h('p', { class: 'hint', id: reasonId }, undo.reason)));
}

export function labelDialog(ctx, ingredient) {
  const draft = labelFrom(ingredient);
  openDialog({
    title: `Read the label: ${ingredient.name}`,
    body: [
      h('p', null, 'Copy the allergens from the packet. If a dish changes, everyone on shift reads it back again.'),
      labelPicker(draft, 'read', () => {}, { mustRead: true }),
    ],
    confirm: 'Save label',
    onsubmit: () => {
      const label = readLabel(draft);
      if (label.error) return label.error;
      const error = ctx.attempt((s, now) => saveIngredient(s, { id: ingredient.id, name: ingredient.name, allergens: label.allergens, checked: true }, now));
      if (!error) ctx.say(`Label saved for ${ingredient.name}. Dishes updated.`);
      return error;
    },
  });
}
