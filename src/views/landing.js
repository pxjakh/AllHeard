import {
  answerReadBack, dishAllergens, getDish, listLabels, logSwap, readBack, shiftStatus,
} from '../engine.js';
import { sampleState } from '../sample.js';
import { h, icon } from './dom.js';
import { ingredientName, tape } from './parts.js';

const SOURCE = 'https://www.foodallergy.org/resources/characteristics-food-allergic-reactions-united-states-restaurants';

/** Runs the sample swap through the real engine so the pictures can't drift from the product. */
function story() {
  const before = sampleState();
  const now = '2026-01-01T12:00:00.000Z';
  let state = logSwap(before, { outId: 'basil-pesto', inId: 'cashew-pesto', by: 'Maya' }, now);
  const swap = state.shift.swaps[0];
  const question = readBack(state, swap.id, 'swap');
  for (const personId of ['maya', 'theo']) {
    state = answerReadBack(state, { personId, swapId: swap.id, kind: 'swap', optionIndex: question.answerIndex }, now).state;
  }
  return { before, state, swap, question, shift: shiftStatus(state) };
}

function step(number, title, text, picture) {
  return h('li', { class: 'step' },
    h('div', { class: 'ticket step-ticket' },
      h('h3', null, h('span', { class: 'step-number' }, number), h('span', null, title)),
      h('p', { class: 'step-text' }, text),
      picture));
}

export function landingView() {
  const { before, state, swap, question, shift } = story();
  const out = ingredientName(state, swap.outId);
  const into = ingredientName(state, swap.inId);
  const line = (label, value) => h('div', { class: 'mini-line' }, h('span', null, label), h('b', null, value));

  return h('div', { class: 'landing' },
    h('section', { class: 'hero' },
      h('h1', { tabindex: '-1' }, h('span', null, 'Swap an ingredient.'), ' ', h('span', null, 'Everyone hears what changed.')),
      h('div', { class: 'hero-row' },
        h('p', { class: 'lede' }, 'For independent restaurants and cafes: when a delivery comes up short and the cook uses something else, the allergen sheet is wrong and so is what your servers tell guests. AllHeard updates both on the spot.'),
        h('a', { class: 'btn btn-primary btn-large', href: '#/kitchen', testid: 'cta-demo' }, h('span', null, 'Try the live demo'), icon('arrow')))),

    h('section', { class: 'steps-section', 'aria-labelledby': 'steps-title' },
      h('h2', { class: 'sr-only', id: 'steps-title' }, 'How it works'),
      h('div', { class: 'rail' }),
      h('ol', { class: 'steps' },
        step('1', 'The kitchen logs the swap', 'Pick what ran out and what is going in instead. It takes a few seconds.', [
          tape(out, into),
          h('div', { class: 'mini' },
            line("We're out of", out),
            line('Using instead', into),
            line('Logged by', 'Maya, kitchen lead')),
        ]),
        step('2', 'AllHeard finds every dish that changed', `One swap, ${swap.impacts.length} dishes. Each shows exactly which allergen came in or went out.`, [
          h('ul', { class: 'mini mini-dishes' }, swap.impacts.map((impact) => h('li', null,
            h('b', null, getDish(state, impact.dishId).name),
            h('span', { class: 'mini-was' }, `was ${listLabels(dishAllergens(before, impact.dishId).tokens)}`),
            h('span', { class: 'change change-gained' }, icon('plus'), h('span', null, listLabels(impact.gained)))))),
        ]),
        step('3', 'Each server reads it back', 'They get the words for guests, then pick the right statement. Only a correct answer counts as heard.', [
          h('div', { class: 'mini' },
            h('p', { class: 'mini-prompt' }, question.prompt),
            h('ul', { class: 'mini-options' }, question.options.map((text, i) => h('li', { class: i === question.answerIndex ? 'mini-right' : null },
              i === question.answerIndex && icon('check'), h('span', null, text)))),
            h('p', { class: 'mini-count' }, h('b', null, `${shift.heard} of ${shift.total} heard`))),
        ]))),

    h('section', { class: 'evidence', 'aria-label': 'Why it matters' },
      h('p', null, 'In a registry study of 597 restaurant reactions, 53.9% happened after staff had been told about the allergy.'),
      h('a', { href: SOURCE, target: '_blank', rel: 'noopener noreferrer' }, 'Read the study summary at FARE', h('span', { class: 'sr-only' }, ' (opens in a new tab)'))));
}

export function footer() {
  return h('footer', { class: 'footer' },
    h('p', null, 'Supports staff communication. It does not certify that a dish is suitable for anyone and does not track cross-contact.'),
    h('p', null, 'Built by Palash Jakhotia'));
}
