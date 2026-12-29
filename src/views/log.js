import { newShift } from '../engine.js';
import { shiftLogCsv } from '../store.js';
import { openDialog } from './dialog.js';
import { button, day, download, h, icon, time } from './dom.js';
import { pageTitle } from './parts.js';

const TYPES = {
  swap: ['arrow', 'Swap'], undo: ['undo', 'Undo'], heard: ['check', 'Heard'], missed: ['cross', 'Wrong answer'], shift: ['clock', 'Shift'], recipe: ['edit', 'Recipe'],
};

const shortDay = (iso) => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });

export function logView(ctx) {
  const { state } = ctx;
  const entries = state.shift.log.slice().reverse();
  const today = day(ctx.now());
  return h('div', { class: 'view' },
    pageTitle('Shift log',
      h('div', { class: 'head-actions' },
        button('Download CSV', { id: 'download-csv', testid: 'download-csv', onclick: () => download(`allheard-log-${ctx.now().slice(0, 10)}.csv`, shiftLogCsv(state), 'text/csv') }, 'download'),
        button('Start new shift', { id: 'new-shift', testid: 'new-shift', onclick: () => shiftDialog(ctx) }))),
    h('p', { class: 'view-lead' }, `Shift started ${day(state.shift.startedAt)} at ${time(state.shift.startedAt)}.`),
    entries.length
      ? h('ol', { class: 'timeline' }, entries.map((entry) => {
        const [mark, word] = TYPES[entry.type] || ['clock', 'Note'];
        return h('li', { class: `event event-${entry.type}` },
          h('time', { datetime: entry.at }, day(entry.at) !== today && h('span', { class: 'event-day' }, shortDay(entry.at)), time(entry.at)),
          h('span', { class: 'event-type' }, icon(mark), word),
          h('p', null, entry.text));
      }))
      : h('p', { class: 'empty' }, 'Nothing has happened yet. Swaps, read-backs and recipe edits are written here with the time.'));
}

function shiftDialog(ctx) {
  const active = ctx.state.shift.swaps.filter((s) => !s.undoneAt).length;
  let carry = active > 0;
  const choice = (value, title, text) => h('label', { class: 'choice', for: `carry-${value}` },
    h('input', { type: 'radio', name: 'carry', id: `carry-${value}`, checked: carry === value, onchange: () => { carry = value; } }),
    h('span', null, h('b', null, title), text));
  openDialog({
    title: 'Start a new shift?',
    body: [
      h('p', null, 'Everyone starts with no read-backs. The log carries on, with a line marking the new shift.'),
      active > 0 ? h('fieldset', { class: 'plain' },
        h('legend', null, 'Swaps still on the rail'),
        choice(true, 'Keep them', 'The kitchen is still out. Everyone reads each one back again.'),
        choice(false, 'Clear them', 'Deliveries arrived. Every dish goes back to its recipe.'))
        : null,
    ],
    confirm: 'Start new shift',
    onsubmit: () => {
      const error = ctx.attempt((s, now) => newShift(s, { carry }, now));
      if (!error) ctx.say('New shift started.');
      return error;
    },
  });
}
