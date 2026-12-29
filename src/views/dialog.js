import { h, button, icon } from './dom.js';

let count = 0;

/**
 * Opens a modal <dialog>. `body` is a node or list of nodes. `onsubmit` returns
 * a message to show inside the dialog and keep it open, or nothing to close it.
 */
export function openDialog({ title, body, confirm, danger, cancel = 'Cancel', onsubmit, extra }) {
  const root = document.getElementById('dialogs');
  const id = `dialog-${++count}`;
  const error = h('div', { class: 'form-error', role: 'alert' });
  const opener = document.activeElement;
  const openerId = opener && opener.id;

  const form = h('form', {
    class: 'dialog-form',
    novalidate: true,
    onsubmit: (event) => {
      event.preventDefault();
      const problem = onsubmit ? onsubmit() : null;
      if (problem) {
        error.replaceChildren(icon('alert'), h('p', null, problem));
        error.scrollIntoView({ block: 'nearest' });
      } else dialog.close('done');
    },
  },
  h('h2', { id }, title),
  h('div', { class: 'dialog-body' }, body),
  error,
  h('div', { class: 'dialog-actions' },
    h('button', { type: 'submit', class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, id: `${id}-confirm` }, confirm),
    button(cancel, { onclick: () => dialog.close() }),
    extra && h('div', { class: 'dialog-extra' }, extra)));

  const dialog = h('dialog', { 'aria-labelledby': id }, form);
  dialog.addEventListener('close', () => {
    dialog.remove();
    // A save can move focus itself. Only step in if nothing else holds it.
    if (document.activeElement && document.activeElement !== document.body) return;
    const back = (openerId && document.getElementById(openerId)) || document.querySelector('#main h1');
    if (back) back.focus();
  });
  root.append(dialog);
  dialog.showModal();
  return dialog;
}
