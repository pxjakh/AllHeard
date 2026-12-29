import {
  answerReadBack, getPerson, getSwap, guestScript, pendingFor, personStatus, readBack, setOnShift, shiftStatus,
} from '../engine.js';
import { button, h, icon, names, plural } from './dom.js';
import { impactList, impactsToHear, ingredientName, pageTitle, status, tape, ticketMeta } from './parts.js';

export function floorView(ctx) {
  const personId = ctx.route.param;
  if (personId) {
    const person = getPerson(ctx.state, personId);
    if (person && person.onShift) return personView(ctx, person);
  }
  return listView(ctx);
}

function listView(ctx) {
  const { state } = ctx;
  const on = state.people.filter((p) => p.onShift);
  const off = state.people.filter((p) => !p.onShift);
  const shift = shiftStatus(state);
  const owes = on.some((p) => personStatus(state, p.id) === 'waiting');

  let lead = 'No changes to hear right now. When the kitchen logs a swap, each person reads it back here.';
  if (owes) lead = 'Tap your name, read the change, then answer one question to confirm it.';
  else if (shift.changes) lead = 'Everyone on shift has read back every change.';

  return h('div', { class: 'view' },
    pageTitle("Who's on the floor"),
    h('p', { class: 'view-lead' }, lead),
    on.length
      ? h('ul', { class: 'people' }, on.map((p) => personRow(ctx, p)))
      : h('p', { class: 'empty' }, state.people.length ? 'Nobody is on shift. Switch someone on below.' : 'No staff yet. Add people under Menu, Staff.'),
    off.length > 0 && h('section', { class: 'off-shift', 'aria-labelledby': 'off-title' },
      h('h2', { id: 'off-title' }, 'Not on shift'),
      h('ul', { class: 'people' }, off.map((p) => personRow(ctx, p)))));
}

function personRow(ctx, person) {
  const { state } = ctx;
  const count = person.onShift ? pendingFor(state, person.id).length : 0;
  const what = personStatus(state, person.id);
  const label = {
    waiting: `${plural(count, 'change')} to hear`,
    heard: shiftStatus(state).changes ? 'Heard' : 'Up to date',
    off: 'Off shift',
  }[what];
  const inside = [
    h('span', { class: 'person-name' }, person.name),
    h('span', { class: 'person-role' }, person.role),
    status(what, label),
    count > 0 && icon('arrow', 'person-go'),
  ];
  const toggle = h('button', {
    type: 'button', class: 'switch', role: 'switch', id: `toggle-${person.id}`, testid: `toggle-${person.id}`,
    'aria-checked': String(person.onShift), 'aria-label': `${person.name} on shift`,
    onclick: () => {
      if (ctx.mutate((s, now) => setOnShift(s, person.id, !person.onShift, now))) {
        const owed = person.onShift ? 0 : pendingFor(ctx.state, person.id).length;
        ctx.say(person.onShift ? `${person.name} is off shift.` : `${person.name} is on shift with ${plural(owed, 'change')} to hear.`);
        ctx.focus(`toggle-${person.id}`);
      }
    },
  }, h('span', { class: 'switch-track' }, h('span', { class: 'switch-knob' })), h('span', { class: 'switch-text' }, person.onShift ? 'On shift' : 'Off'));

  return h('li', { class: `person person-${what}` },
    person.onShift
      ? h('button', { type: 'button', class: 'person-main', id: `person-${person.id}`, testid: `person-${person.id}`, onclick: () => ctx.go(`#/floor/${encodeURIComponent(person.id)}`) }, inside)
      : h('div', { class: 'person-main', testid: `person-${person.id}` }, inside),
    toggle);
}

function personView(ctx, person) {
  const { state, ui } = ctx;
  const pending = pendingFor(state, person.id);
  const back = h('a', { href: '#/floor', class: 'text-link back-link' }, icon('back'), 'Everyone on shift');
  const just = ui.justHeard === person.id;

  if (just || !pending.length) {
    const shift = shiftStatus(state);
    const nextWaiting = shift.waiting.map((id) => getPerson(state, id)).filter((p) => p && p.id !== person.id);
    return h('div', { class: 'view person-view' }, back,
      h('div', { class: 'heard-panel' },
        icon('check', 'heard-mark'),
        h('h1', { tabindex: '-1' }, shift.allHeard && shift.changes ? 'All heard' : just ? 'Heard' : `${person.name} is up to date`),
        h('p', null, pending.length
          ? `${person.name} has ${plural(pending.length, 'more change')} to read back.`
          : shift.allHeard
            ? (shift.changes ? 'Everyone on shift has read back every change.' : 'There is nothing to read back right now.')
            : `${person.name} is done. Still waiting on ${names(nextWaiting.map((p) => p.name))}.`),
        pending.length
          ? button('Next change', { class: 'btn-on-green', id: 'next-change', testid: 'next-change', onclick: () => { ui.justHeard = null; ctx.refresh(); ctx.focusTitle(); } }, 'arrow')
          : h('a', { class: 'btn btn-on-green', href: '#/floor', id: 'next-change', testid: 'next-change' }, h('span', null, nextWaiting.length ? 'Hand to the next person' : 'Back to the floor'))));
  }

  const { swapId, kind } = pending[0];
  const swap = getSwap(state, swapId);
  const undone = kind === 'undo';
  const key = `${person.id}/${swapId}/${kind}/${swap.rev}`;
  if (!ui.missed || ui.missed.key !== key) ui.missed = { key, wrong: [] };
  const question = readBack(state, swapId, kind);

  function answer(index) {
    let correct = false;
    const ok = ctx.mutate((s, now) => {
      const result = answerReadBack(s, { personId: person.id, swapId, kind, optionIndex: index }, now);
      correct = result.correct;
      if (correct) ui.justHeard = person.id;
      else ui.missed = { key, wrong: [...ui.missed.wrong, index] };
      return result.state;
    });
    if (!ok) return;
    if (correct) {
      ctx.say(`Heard. ${person.name} confirmed the change.`);
      ctx.focusTitle();
    } else ctx.focus('try-again');
  }

  const wrong = ui.missed.wrong;
  return h('div', { class: 'view person-view' }, back,
    pageTitle(`${person.name}, ${pending.length === 1 ? 'one change to hear' : `${pending.length} changes to hear`}`),
    h('div', { class: 'read-grid' },
      h('div', { class: 'read-ticket' },
        h('div', { class: 'rail' }),
        h('article', { class: 'ticket', 'aria-label': 'The change' },
          tape(ingredientName(state, swap.outId), ingredientName(state, swap.inId), { undone }),
          ticketMeta(state, swap),
          impactList(state, impactsToHear(swap), {
            undone,
            extra: (impact) => h('div', { class: 'script' },
              h('span', { class: 'script-label' }, 'Tell the guest'),
              h('p', null, guestScript(state, swapId, impact.dishId))),
          }))),
      h('section', { class: 'readback', 'aria-labelledby': 'readback-title' },
        h('h2', { id: 'readback-title' }, 'Read it back'),
        h('p', { class: 'readback-prompt', id: 'readback-prompt' }, question.prompt),
        wrong.length > 0 && h('div', { class: 'try-again', id: 'try-again', tabindex: '-1' },
          icon('back'),
          h('p', null, h('b', null, 'Not quite, so this is not confirmed yet.'), ' Look at the ticket again, dish by dish, then pick the statement that matches it.')),
        h('div', { class: 'options', role: 'group', 'aria-labelledby': 'readback-prompt' }, question.options.map((text, i) => h('button', {
          type: 'button', class: `option${wrong.includes(i) ? ' option-wrong' : ''}`, id: `readback-option-${i}`, testid: `readback-option-${i}`,
          disabled: wrong.includes(i),
          // The second click of a double-click can land on an option it was not aimed at.
          onclick: (event) => { if (event.detail < 2) answer(i); },
        }, h('span', { class: 'option-mark' }, wrong.includes(i) ? icon('cross') : null), h('span', null, text, wrong.includes(i) && h('span', { class: 'option-note' }, 'Does not match the ticket'))))))));
}
