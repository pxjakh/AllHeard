import { ALLERGENS, isToken } from '../engine.js';
import { h } from './dom.js';

const KIND_HINT = {
  'tree-nuts': 'Which nut? For example cashew, almond',
  fish: 'Which fish? For example cod, anchovy',
  shellfish: 'Which shellfish? For example shrimp, crab',
};

export function emptyLabel() {
  return { read: false, none: false, picked: {}, kinds: {}, known: [] };
}

/** Turns a stored ingredient into the picker's draft. */
export function labelFrom(ingredient) {
  const draft = emptyLabel();
  draft.read = ingredient.checked;
  for (const token of ingredient.allergens) {
    const [group, kind] = token.split(':');
    draft.picked[group] = true;
    if (!kind) continue;
    draft.kinds[group] = [draft.kinds[group], kind].filter(Boolean).join(', ');
    draft.known.push(kind);
  }
  draft.none = ingredient.checked && ingredient.allergens.length === 0;
  return draft;
}

/** Turns the draft into { allergens, checked } or an error a person can act on. */
export function readLabel(draft) {
  if (!draft.read) return { allergens: [], checked: false, error: null };
  const allergens = [];
  for (const { id, label, needsKind } of ALLERGENS) {
    if (!draft.picked[id]) continue;
    if (!needsKind) {
      allergens.push(id);
      continue;
    }
    const kinds = (draft.kinds[id] || '').split(/[,;/]/).map((kind) => clean(kind, draft.known)).filter(Boolean);
    if (!kinds.length) return { allergens: [], checked: true, error: `Say which ${label.toLowerCase()} the label names. A different kind is a different allergen.` };
    for (const kind of kinds) {
      const token = `${id}:${kind}`;
      if (!isToken(token)) return { allergens: [], checked: true, error: `"${kind}" can't be used as a kind. Use letters only, such as cashew.` };
      if (!allergens.includes(token)) allergens.push(token);
    }
  }
  if (!allergens.length && !draft.none) return { allergens, checked: true, error: 'Tick each allergen on the label, or tick "None of these are on the label".' };
  return { allergens, checked: true, error: null };
}

/**
 * One spelling per kind, so "Walnuts" on one packet and "walnut" on another are
 * the same allergen. Kinds already stored keep the spelling they have.
 */
function clean(text, known) {
  const kind = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (known.includes(kind)) return kind;
  return kind.replaceAll('-', ' ').replace(/ies$/, 'y').replace(/(ch|sh|us|x)es$/, '$1').replace(/([^sui])s$/, '$1').trim();
}

/** Allergen checkboxes with kind inputs. Edits `draft` in place and calls onchange. */
export function labelPicker(draft, prefix, onchange, { mustRead = false } = {}) {
  if (mustRead) draft.read = true;
  const root = h('div', { class: 'picker' });

  function changed(focusId) {
    draw();
    if (focusId) document.getElementById(focusId)?.focus();
    onchange();
  }

  function draw() {
    const boxes = ALLERGENS.map(({ id, label, needsKind }) => {
      const boxId = `${prefix}-${id}`;
      return h('div', { class: 'pick' },
        h('label', { class: 'check', for: boxId },
          h('input', {
            type: 'checkbox', id: boxId, checked: !!draft.picked[id], testid: `label-${id}`,
            onchange: (e) => {
              draft.picked[id] = e.target.checked;
              if (e.target.checked) draft.none = false;
              changed(e.target.checked && needsKind ? `${boxId}-kind` : boxId);
            },
          }),
          h('span', null, label)),
        needsKind && draft.picked[id] && h('div', { class: 'kind' },
          h('label', { for: `${boxId}-kind` }, KIND_HINT[id] || 'Which kind?'),
          h('input', {
            type: 'text', id: `${boxId}-kind`, value: draft.kinds[id] || '', autocomplete: 'off', maxlength: 120, testid: `label-${id}-kind`,
            oninput: (e) => { draft.kinds[id] = e.target.value; onchange(); },
          })));
    });
    const none = h('div', { class: 'pick pick-none' },
      h('label', { class: 'check', for: `${prefix}-none` },
        h('input', {
          type: 'checkbox', id: `${prefix}-none`, checked: draft.none,
          onchange: (e) => {
            draft.none = e.target.checked;
            if (draft.none) draft.picked = {};
            changed(`${prefix}-none`);
          },
        }),
        h('span', null, 'None of these are on the label')));

    const radio = (value, label) => h('label', { class: 'check', for: `${prefix}-read-${value}` },
      h('input', {
        type: 'radio', name: `${prefix}-read`, id: `${prefix}-read-${value}`, checked: draft.read === value,
        onchange: () => { draft.read = value; changed(`${prefix}-read-${value}`); },
      }),
      h('span', null, label));

    root.replaceChildren(
      ...(mustRead ? [] : [h('fieldset', { class: 'plain' },
        h('legend', null, 'Has someone read the label?'),
        h('div', { class: 'checks' }, radio(false, 'Label not read yet'), radio(true, 'Yes, label read')))]),
      ...(draft.read ? [h('fieldset', { class: 'plain' },
        h('legend', null, 'Allergens on the label'),
        h('div', { class: 'pick-grid' }, boxes, none))] : [h('p', { class: 'hint' }, 'AllHeard will show these dishes as "can\'t confirm" until someone reads the label.')]));
  }
  draw();
  return root;
}
