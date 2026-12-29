import { ACTIONS, CHAPTERS, CUES, DURATION } from './script.mjs';

const SCALE = 1.5;
const VIEW_HEIGHT = 632;
const $ = (selector) => document.querySelector(selector);
const clamp = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => 1 - (1 - clamp(x)) ** 3;
const glide = (x) => { const p = clamp(x); return p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2; };

const app = $('#app');
const cards = [...document.querySelectorAll('.card')];
const cursor = { x: 1500, y: 700, from: null, to: null };
let lastClick = -10;
let clickAt = { x: 0, y: 0 };
const births = new Map(); // CSS animations inside the app, by the time they appeared

const plan = ACTIONS.map((action) => ({
  ...action,
  start: action.click ? action.at - (action.quick ? 0.35 : 0.8) : action.at,
  end: action.click ? action.at : action.at + action.over,
  state: 'waiting',
})).sort((a, b) => a.start - b.start);

function find({ click, scroll, text }) {
  const nodes = [...app.contentDocument.querySelectorAll(click ?? scroll)];
  const node = text ? nodes.find((el) => el.textContent.includes(text)) : nodes[0];
  if (!node) throw new Error(`Nothing on screen matches ${click ?? scroll} ${text ?? ''}`);
  return node;
}

function centre(node) {
  const box = node.getBoundingClientRect();
  const x = Math.min(box.left + box.width / 2, box.left + 230);
  return { x: x * SCALE, y: (box.top + box.height / 2) * SCALE };
}

function runApp(t) {
  const view = app.contentWindow;
  for (const action of plan) {
    if (action.state === 'done' || t < action.start) continue;
    const p = (t - action.start) / (action.end - action.start);
    if (action.click) {
      if (action.state === 'waiting') {
        action.state = 'moving';
        cursor.from = { x: cursor.x, y: cursor.y };
      }
      const target = centre(find(action));
      if (target.y < 0 || target.y > VIEW_HEIGHT * SCALE) throw new Error(`Off screen at ${t}: ${action.click}`);
      cursor.x = cursor.from.x + (target.x - cursor.from.x) * glide(p);
      cursor.y = cursor.from.y + (target.y - cursor.from.y) * glide(p);
      if (p >= 1) {
        lastClick = t;
        clickAt = target;
        find(action).click();
        action.state = 'done';
      }
    } else {
      if (action.state === 'waiting') {
        action.state = 'moving';
        action.top = view.scrollY;
        action.goal = typeof action.scroll === 'number'
          ? action.scroll
          : view.scrollY + find(action).getBoundingClientRect()[action.align > 0.5 ? 'bottom' : 'top'] - VIEW_HEIGHT * action.align;
        if (action.align > 0.5) action.goal = Math.max(action.goal, 0);
      }
      view.scrollTo({ top: action.top + (action.goal - action.top) * glide(p), behavior: 'instant' });
      if (p >= 1) action.state = 'done';
    }
  }
  for (const animation of app.contentDocument.getAnimations()) {
    if (!births.has(animation)) births.set(animation, t);
    animation.pause();
    animation.currentTime = (t - births.get(animation)) * 1000;
  }
  $('#cursor').style.transform = `translate(${cursor.x - 7}px, ${cursor.y - 4}px)`;
  const ring = clamp((t - lastClick) / 0.45);
  $('#ring').style.cssText = `left:${clickAt.x}px;top:${clickAt.y}px;opacity:${ring < 1 ? 0.9 * (1 - ring) : 0};transform:scale(${0.3 + ring * 0.8})`;
}

window.DURATION = DURATION;
window.seek = async (t) => {
  for (const card of cards) {
    const from = Number(card.dataset.from);
    const to = Number(card.dataset.to);
    const on = t >= from && t < to;
    card.style.visibility = on ? 'visible' : 'hidden';
    if (!on) continue;
    for (const node of card.querySelectorAll('[data-in]')) {
      const p = ease((t - from - Number(node.dataset.in)) / 0.55);
      node.style.opacity = p;
      node.style.transform = `translateY(${(1 - p) * (node.matches('.ticket, .hang') ? -46 : 22)}px)`;
      if (node.dataset.focus) {
        const [a, b] = node.dataset.focus.split(',').map(Number);
        const local = t - from;
        if (local > b && local < 17) node.style.opacity = 1 - 0.45 * ease((local - b) / 0.5);
        else if (local >= 17) node.style.opacity = 0.55 + 0.45 * ease((local - 17) / 0.6);
      }
    }
  }
  if (t >= 50 && t < 105) runApp(t);
  $('#chapter').textContent = CHAPTERS.findLast(([at]) => t >= at)[1];
  const cue = CUES.find(([a, b]) => t >= a && t < b);
  $('#cue').textContent = cue ? cue[2] : '';
  $('#fade').style.opacity = Math.max(1 - t / 0.5, (t - (DURATION - 1.2)) / 1.1, 0);
  await new Promise((resolve) => { setTimeout(resolve, 0); });
};
