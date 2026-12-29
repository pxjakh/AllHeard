// Boot, routing, the persistent header and the single place state is changed and saved.
import { getPerson, shiftStatus } from './engine.js';
import { STORAGE_KEY, loadState, saveState } from './store.js';
import { h, icon, names } from './views/dom.js';
import { floorView } from './views/floor.js';
import { guestView } from './views/guest.js';
import { cleanSwap, emptySwap, kitchenView } from './views/kitchen.js';
import { footer, landingView } from './views/landing.js';
import { logView } from './views/log.js';
import { freshSample, menuView, printSheet } from './views/menu.js';

const HINT_KEY = 'allheard.hint-closed';
const ROUTES = {
  kitchen: { label: 'Kitchen', icon: 'kitchen', view: kitchenView },
  floor: { label: 'Floor', icon: 'floor', view: floorView },
  guest: { label: 'Guest check', icon: 'guest', view: guestView },
  menu: { label: 'Menu', icon: 'menu', view: menuView },
  log: { label: 'Log', icon: 'log', view: logView },
};

const $ = (id) => document.getElementById(id);
const storage = (() => {
  try { return window.localStorage; } catch { return null; }
})();

const now = () => new Date().toISOString();

function stored(key) {
  try { return storage.getItem(key); } catch { return null; }
}

function load() {
  const fresh = stored(STORAGE_KEY) === null;
  const loaded = storage ? loadState(storage) : { state: freshSample(now()), recovered: false };
  // The sample carries a fixed start time, so a first visit starts its shift now.
  if (fresh || loaded.recovered) loaded.state = freshSample(now());
  return loaded;
}

const first = load();
let state = first.state;
let route = parse();
let noticeTimer;

const ui = {
  swap: emptySwap(),
  hintClosed: stored(HINT_KEY) === '1',
  dropped: null, // ticket that should animate in on the next render
  justHeard: null,
  missed: null,
  wanted: [],
  restaurantName: null,
  importErrors: [],
};

function parse() {
  const [name = '', param = ''] = window.location.hash.replace(/^#\/?/, '').split('/');
  let decoded = '';
  try { decoded = decodeURIComponent(param); } catch { /* malformed link: ignore the extra part */ }
  return { name: Object.hasOwn(ROUTES, name) ? name : 'home', param: decoded };
}

/** Runs a change, saves it and redraws. Returns an error message, or null. */
function attempt(change) {
  let next;
  try {
    next = change(state, now());
  } catch (error) {
    return error.message;
  }
  state = next;
  save();
  render();
  return null;
}

function save() {
  let ok = false;
  try { ok = !!storage && saveState(storage, state); } catch { ok = false; }
  if (!ok) notice("This browser isn't saving changes. They will be lost when you close the page. Export a backup from Menu to keep them.", 'save');
  else if ($('notice').dataset.kind === 'save') clearNotice();
}

const ctx = {
  get state() { return state; },
  get route() { return route; },
  ui,
  now,
  attempt,
  mutate(change) {
    const error = attempt(change);
    if (error) notice(error);
    return !error;
  },
  replace(next) {
    state = next;
    Object.assign(ui, { swap: emptySwap(), dropped: null, justHeard: null, missed: null, wanted: [], restaurantName: null, importErrors: [] });
    save();
    render();
  },
  refresh(focusId) {
    render();
    if (focusId) ctx.focus(focusId);
  },
  /** Moves focus. With `topId`, that element is scrolled to the top of the window. */
  focus(id, topId) {
    const node = $(id);
    if (!node) return;
    node.focus({ preventScroll: true });
    if (topId) {
      $(topId).scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
      return;
    }
    const box = node.getBoundingClientRect();
    if (box.top < 140 || box.bottom > window.innerHeight - 120) node.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
  },
  focusTitle() {
    document.querySelector('#main h1')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  },
  go(hash) { window.location.hash = hash; },
  say(text) {
    $('live').textContent = '';
    setTimeout(() => { $('live').textContent = text; }, 50);
  },
  notice,
  closeHint() {
    ui.hintClosed = true;
    try { storage.setItem(HINT_KEY, '1'); } catch { /* only affects this visit */ }
    ctx.refresh();
    ctx.focusTitle();
  },
};

function calm() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function notice(text, kind = 'error') {
  clearTimeout(noticeTimer);
  $('notice').dataset.kind = kind;
  $('notice').replaceChildren(h('div', { class: 'notice' }, icon('alert'), h('p', null, text),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Dismiss', onclick: clearNotice }, icon('cross'))));
  if (kind === 'error') noticeTimer = setTimeout(clearNotice, 9000);
}

function clearNotice() {
  clearTimeout(noticeTimer);
  delete $('notice').dataset.kind;
  $('notice').replaceChildren();
}

function shiftBanner() {
  const s = shiftStatus(state);
  const waiting = s.waiting.map((id) => getPerson(state, id)?.name).filter(Boolean);
  let kind = 'quiet';
  let text = 'No changes today';
  let more = 'Dishes match their recipes.';
  if (waiting.length) {
    kind = 'waiting';
    text = `${s.heard} of ${s.total} heard`;
    more = `Waiting on ${names(waiting)}`;
  } else if (s.changes && !s.total) {
    kind = 'waiting';
    text = 'Nobody on shift';
    more = 'Switch people on under Floor so they can hear the change.';
  } else if (s.changes) {
    kind = 'heard';
    text = 'All heard';
    more = `${names(state.people.filter((p) => p.onShift).map((p) => p.name))} read back every change.`;
  } else if (state.shift.swaps.some((w) => !w.undoneAt)) more = 'A swap is logged, but no allergens changed.';
  return h('section', { class: `banner banner-${kind}`, 'aria-label': 'Shift status' }, h('div', { class: 'wrap' },
    icon({ quiet: 'equals', waiting: 'clock', heard: 'check' }[kind]),
    h('strong', { testid: 'shift-status' }, text),
    h('span', { class: 'banner-more' }, more),
    waiting.length > 0 && route.name !== 'floor' && h('a', { href: '#/floor', testid: 'banner-floor' }, 'Go to the floor')));
}

function brand() {
  return h('a', { class: 'brand', href: '#/', 'aria-label': 'AllHeard, home' }, 'AllHeard');
}

function drawFrame() {
  const home = route.name === 'home';
  document.body.className = home ? 'is-home' : 'is-app';
  if (home) {
    $('top').replaceChildren(h('header', { class: 'topbar' }, h('div', { class: 'wrap' }, brand(),
      h('a', { class: 'top-link', href: '#/kitchen' }, 'Skip to app'))));
    $('bottom').replaceChildren(footer());
    return;
  }
  const nav = h('nav', { class: 'nav', 'aria-label': 'Main' }, Object.entries(ROUTES).map(([name, r]) => h('a', {
    href: `#/${name}`, id: `nav-${name}`, testid: `nav-${name}`, 'aria-current': route.name === name ? 'page' : null,
  }, icon(r.icon), h('span', null, r.label))));
  $('top').replaceChildren(
    h('header', { class: 'topbar' }, h('div', { class: 'wrap' }, brand(),
      h('span', { class: 'restaurant' }, state.restaurant.name), nav,
      h('a', { class: 'top-link', href: '#/' }, 'How it works'))),
    shiftBanner());
  $('bottom').replaceChildren(footer());
}

function render() {
  const active = document.activeElement;
  const keep = active && active.id && !active.closest('dialog') ? {
    id: active.id,
    start: /^(text|search)$/.test(active.type) ? active.selectionStart : null,
    end: /^(text|search)$/.test(active.type) ? active.selectionEnd : null,
  } : null;
  const scroll = window.scrollY;
  cleanSwap(state, ui.swap);
  drawFrame();
  $('main').replaceChildren(route.name === 'home' ? landingView() : ROUTES[route.name].view(ctx));
  ui.dropped = null;
  document.title = route.name === 'home'
    ? 'AllHeard: allergen changes, heard by the whole shift'
    : `${ROUTES[route.name].label}, ${state.restaurant.name} | AllHeard`;
  window.scrollTo(0, scroll);
  if (!keep) return;
  const again = $(keep.id);
  if (!again) return;
  again.focus({ preventScroll: true });
  if (keep.start !== null && again.setSelectionRange) again.setSelectionRange(keep.start, keep.end);
}

window.addEventListener('hashchange', () => {
  const next = parse();
  if (next.name !== route.name || next.param !== route.param) {
    ui.justHeard = null;
    ui.missed = null;
    ui.importErrors = [];
  }
  route = next;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  render();
  ctx.focusTitle();
});

window.addEventListener('storage', (event) => {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  state = load().state;
  render();
  ctx.say('Updated from another tab.');
});

window.addEventListener('beforeprint', () => printSheet(state));

$('skip-link').addEventListener('click', (event) => {
  event.preventDefault(); // the hash belongs to the router
  $('main').focus();
});

render();
if (first.recovered) notice("The saved data couldn't be read, so AllHeard opened the sample restaurant. If you have a backup, import it from Menu.");

if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
