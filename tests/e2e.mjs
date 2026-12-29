// Browser suite: `make e2e`. Needs Playwright and Chrome, which the app itself does not.
// Any console error, page error or failed request fails the test it happened in.
//   E2E_URL    test a server that is already running instead of starting one
//   E2E_ONLY   run only tests whose name contains this text
//   E2E_SHOTS  folder for screenshots of the main screens
//   CHROME     browser to use, if not /usr/bin/google-chrome
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { pendingFor, readBack, saveIngredient } from '../src/engine.js';
import { sampleState } from '../src/sample.js';
import { validateState } from '../src/store.js';

const require = createRequire(import.meta.url);
function optional(name) {
  try { return require(name); } catch { return null; }
}

const playwright = optional('playwright');
if (!playwright) {
  console.log('Skipped the browser tests: Playwright is not installed. Run "npm install -g playwright" to use them.');
  process.exit(0);
}
let axeSource = null;
try { axeSource = readFileSync(require.resolve(process.env.AXE_PATH || 'axe-core'), 'utf8'); } catch { /* optional */ }

const PORT = 4180;
const ROOT = process.env.E2E_URL || `http://127.0.0.1:${PORT}/`;
const SUBPATH = `http://127.0.0.1:${PORT + 1}/AllHeard/`;
const KEY = 'allheard.v1';
const WIDTHS = [320, 390, 768, 1024, 1440, 1920];
const HOSTILE = [
  '<img src=x onerror=window.hacked=1>',
  'W'.repeat(80),
  '\u{1F95C}\u{1F468}\u200D\u{1F373} pesto \u{1F33F}',
  '\u0635\u0644\u0635\u0629 \u0627\u0644\u0637\u062D\u064A\u0646\u0629',
  '"><script>window.hacked=1</script>',
];

// ---------------------------------------------------------------- servers

let server;
async function startServer() {
  if (process.env.E2E_URL) return;
  server = spawn(process.execPath, [fileURLToPath(new URL('../scripts/serve.mjs', import.meta.url))], {
    env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    server.stdout.once('data', resolve);
    server.once('exit', () => reject(new Error(`The server did not start on port ${PORT}.`)));
  });
}

/** Serves the same files under /AllHeard/, as GitHub Pages does. Closing it simulates losing the network. */
async function startSubpath() {
  const proxy = http.createServer((req, res) => {
    if (!req.url.startsWith('/AllHeard/')) {
      res.writeHead(404);
      res.end();
      return;
    }
    http.get(new URL(req.url.slice('/AllHeard/'.length) || './', ROOT), (from) => {
      res.writeHead(from.statusCode, from.headers);
      from.pipe(res);
    }).on('error', () => res.destroy());
  });
  await new Promise((resolve, reject) => {
    proxy.once('error', reject);
    proxy.listen(PORT + 1, '127.0.0.1', resolve);
  });
  return () => new Promise((resolve) => { proxy.close(resolve); proxy.closeAllConnections(); });
}

// ---------------------------------------------------------------- helpers

const tests = [];
const test = (name, run, options = {}) => tests.push({ name, run, options });

const saved = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), KEY);
const title = (page) => page.locator('#main h1').innerText();
const text = (page) => page.locator('body').innerText();
const id = (page, testid) => page.getByTestId(testid);
const go = async (page, hash) => {
  await page.evaluate((value) => { window.location.hash = value; }, hash);
  await page.waitForTimeout(30);
};
/** Opens the app with a given state already saved. */
async function seed(page, state, hash = '#/kitchen') {
  const check = validateState(state);
  assert.ok(check.ok, `seed is invalid: ${check.errors}`);
  await page.goto(ROOT);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify(state)]);
  await page.goto(ROOT + hash);
  await page.reload();
}
async function logScenario(page, name) {
  await go(page, '#/kitchen');
  await id(page, `scenario-${name}`).click();
  await id(page, 'log-swap').click();
}
/** Answers everything a person owes, optionally picking every wrong statement first. */
async function hear(page, person, { missFirst = false } = {}) {
  await go(page, '#/floor');
  await id(page, `person-${person}`).click();
  for (;;) {
    const state = await saved(page);
    const [next] = pendingFor(state, person);
    if (!next) return;
    const { answerIndex, options } = readBack(state, next.swapId, next.kind);
    assert.equal(new Set(options).size, 3, 'three different statements');
    if (missFirst) {
      for (const wrong of [0, 1, 2].filter((i) => i !== answerIndex)) {
        await id(page, `readback-option-${wrong}`).click();
        assert.ok(await id(page, `readback-option-${wrong}`).isDisabled());
        assert.equal(pendingFor(await saved(page), person).length, pendingFor(state, person).length, 'a wrong answer never confirms');
      }
    }
    await id(page, `readback-option-${answerIndex}`).click();
    await id(page, 'next-change').click();
  }
}
const importText = (page, body) => id(page, 'import-file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(body) });

async function noOverflow(page, where) {
  const wide = await page.evaluate(() => {
    const limit = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= limit) return null;
    return [...document.querySelectorAll('body *')].filter((n) => n.getBoundingClientRect().right > limit + 1)
      .slice(0, 4).map((n) => `${n.tagName}.${n.className} "${n.textContent.slice(0, 30)}"`);
  });
  assert.equal(wide, null, `${where} scrolls sideways: ${wide}`);
}

/** No text may promise a dish is fine to eat. */
async function noPromise(page, where) {
  const words = await text(page);
  assert.doesNotMatch(words, /\bsafe(ly)?\b|allergen[- ]free|(nut|dairy|gluten)[- ]free|free of|guaranteed?\b/i, `wording at ${where}`);
  assert.doesNotMatch(words, /undefined|\[object|NaN/, `broken text at ${where}`);
}

/** Checks that do not need axe: names, labels, ids, heading order. */
async function basicAudit(page, where) {
  const problems = await page.evaluate(() => {
    const found = [];
    const shown = (n) => n.checkVisibility();
    for (const n of document.querySelectorAll('button, a[href]')) if (shown(n) && !(n.getAttribute('aria-label') || n.textContent).trim()) found.push(`no name: ${n.outerHTML.slice(0, 80)}`);
    for (const n of document.querySelectorAll('input, select')) if (shown(n) && !n.labels.length && !n.getAttribute('aria-label')) found.push(`no label: ${n.id}`);
    const seen = new Set();
    for (const n of document.querySelectorAll('[id]')) { if (seen.has(n.id)) found.push(`duplicate id ${n.id}`); seen.add(n.id); }
    const levels = [...document.querySelectorAll('h1,h2,h3,h4')].filter((n) => shown(n) && !n.closest('dialog')).map((n) => Number(n.tagName[1]));
    if (levels.filter((l) => l === 1).length !== 1) found.push('needs exactly one h1');
    levels.forEach((l, i) => { if (i && l > levels[i - 1] + 1) found.push(`heading jumps to h${l}`); });
    return found;
  });
  assert.deepEqual(problems, [], `accessibility at ${where}`);
}

async function axeAudit(page, where) {
  if (!axeSource) return;
  await page.evaluate(axeSource);
  const problems = await page.evaluate(async () => (await window.axe.run(document)).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`));
  assert.deepEqual(problems, [], `axe at ${where}`);
}

const SCREENS = ['#/', '#/kitchen', '#/floor', '#/floor/sam', '#/guest', '#/menu', '#/menu/ingredients', '#/menu/staff', '#/menu/setup', '#/log'];

/** A busy shift: a gained allergen, an unread label, a chain, an undo some people heard. */
async function busyShift(page) {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'pesto');
  await hear(page, 'theo');
  await go(page, '#/kitchen');
  await id(page, 'undo-s1').click();
  for (const name of ['pesto', 'nut', 'bun', 'tamari']) await logScenario(page, name);
  await hear(page, 'priya', { missFirst: true });
}

// ---------------------------------------------------------------- the main path

test('every example runs from log to all heard', async (page) => {
  await page.goto(ROOT);
  await noPromise(page, 'landing');
  await id(page, 'cta-demo').click();
  for (const name of ['pesto', 'nut', 'bun', 'tamari']) await logScenario(page, name);
  assert.match(await id(page, 'shift-status').innerText(), /0 of 4 heard/);
  for (const person of ['theo', 'maya', 'priya', 'sam']) await hear(page, person, { missFirst: person === 'theo' });
  assert.equal(await id(page, 'shift-status').innerText(), 'All heard');
  const state = await saved(page);
  assert.ok(validateState(state).ok);
  assert.equal(state.shift.confirmations.filter((c) => c.personId === 'theo').every((c) => c.tries === 3), true);
  await go(page, '#/log');
  assert.match(await text(page), /try 3/);
});

test('double-clicking Log records one swap', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await id(page, 'scenario-pesto').click();
  await id(page, 'log-swap').dblclick();
  assert.equal((await saved(page)).shift.swaps.length, 1);
});

test('double-clicking never answers a read-back by accident', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'pesto');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const person of ['theo', 'maya', 'priya', 'sam']) {
      await go(page, '#/floor');
      await id(page, `person-${person}`).dblclick();
      const { log } = (await saved(page)).shift;
      assert.equal(log.filter((e) => e.type === 'heard' || e.type === 'missed').length, 0, `${person} at ${width}`);
    }
  }
  // The panel that appears after a wrong answer moves the options under the pointer.
  const { answerIndex } = readBack(await saved(page), 's1', 'swap');
  await id(page, `readback-option-${[0, 1, 2].find((i) => i !== answerIndex)}`).dblclick();
  const { log } = (await saved(page)).shift;
  assert.equal(log.filter((e) => e.type === 'missed').length, 1);
  assert.equal(log.filter((e) => e.type === 'heard').length, 0);
});

test('undo is blocked while a later swap builds on it', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'pesto');
  await id(page, 'out-select').selectOption('cashew-pesto');
  await id(page, 'in-select').selectOption('hummus');
  await id(page, 'log-swap').click();
  assert.ok(await id(page, 'undo-s1').isDisabled());
  assert.match(await id(page, 'ticket-s1').innerText(), /Undo that swap first/);
  await id(page, 'undo-s2').click();
  await id(page, 'undo-s1').click();
  assert.match(await id(page, 'shift-status').innerText(), /No changes today/);
});

test('undo is only owed by people who heard the swap', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'pesto');
  await hear(page, 'theo');
  await go(page, '#/kitchen');
  await id(page, 'undo-s1').click();
  assert.match(await id(page, 'ticket-s1').innerText(), /UNDONE[\s\S]*Waiting on Theo/);
  assert.match(await text(page), /3 of 4 heard/);
  await hear(page, 'theo', { missFirst: true });
  await go(page, '#/kitchen');
  assert.equal(await id(page, 'ticket-s1').count(), 0);
});

test('an undone ticket does not claim the recipe is back while another swap holds', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'bun');
  await hear(page, 'theo');
  await go(page, '#/kitchen');
  await id(page, 'out-select').selectOption('cheddar');
  await id(page, 'in-select').selectOption('cashew-pesto');
  await id(page, 'log-swap').click();
  // Backup bun is read as wheat, milk and eggs: undoing it then changes nothing.
  await id(page, 'read-label-s1').click();
  for (const name of ['wheat', 'milk', 'eggs']) await id(page, `label-${name}`).check();
  await page.getByRole('button', { name: 'Save label' }).click();
  await id(page, 'undo-s1').click();
  const ticket = await id(page, 'ticket-s1').innerText();
  assert.doesNotMatch(ticket, /Back to the recipe/);
});

test('people joining, leaving and an empty floor', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'pesto');
  await go(page, '#/floor');
  await id(page, 'toggle-jonah').click();
  assert.match(await id(page, 'shift-status').innerText(), /0 of 5/);
  await hear(page, 'jonah');
  await go(page, '#/floor');
  for (const person of ['maya', 'theo', 'priya', 'sam', 'jonah']) await id(page, `toggle-${person}`).click();
  assert.equal(await id(page, 'shift-status').innerText(), 'Nobody on shift');
  await go(page, '#/floor/theo');
  assert.match(await title(page), /on the floor/);
  await id(page, 'toggle-jonah').click();
  assert.equal(await id(page, 'shift-status').innerText(), 'All heard');
});

test('a correction is heard again, and every screen says what it is', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'tamari');
  for (const person of ['maya', 'theo', 'priya', 'sam']) await hear(page, person);
  await go(page, '#/menu/ingredients');
  await page.locator('#edit-ingredient-tamari').click();
  await id(page, 'label-wheat').check();
  await page.getByRole('button', { name: 'Save ingredient' }).click();
  const swap = (await saved(page)).shift.swaps[0];
  assert.equal(swap.rev, 2);
  assert.ok(swap.impacts.every((i) => i.severity === 'same'));
  assert.match(await id(page, 'shift-status').innerText(), /0 of 4 heard/);
  await go(page, '#/kitchen');
  assert.match(await id(page, 'ticket-s1').innerText(), /Updated since/);
  await go(page, '#/floor/theo');
  const words = await page.locator('#main').innerText();
  for (const dish of ['Peanut Noodle Salad', 'Shrimp Rice Bowl']) assert.ok(words.includes(dish), `the ticket names ${dish}`);
  assert.match(words, /Correction/);
  assert.match(words, /wheat/);
  await page.screenshot(shot('correction'));
  await axeAudit(page, 'correction');
  for (const person of ['maya', 'theo', 'priya', 'sam']) await hear(page, person);
  assert.equal(await id(page, 'shift-status').innerText(), 'All heard');
  await go(page, '#/');
  await noPromise(page, 'landing');
});

test('a partial correction shows the dishes that no longer change', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'pesto');
  await hear(page, 'theo');
  // Green Bowl's written recipe turns out to contain cashew already.
  await go(page, '#/menu');
  await page.locator('#edit-dish-green-bowl').click();
  await page.locator('#pick-candied-cashews').check();
  await page.getByRole('button', { name: 'Save dish' }).click();
  assert.equal((await saved(page)).shift.swaps[0].rev, 2);
  await go(page, '#/floor/theo');
  assert.match(await page.locator('.read-ticket').innerText(), /Green Bowl/);
});

test('an edit under an active swap, and deleting things in use', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'pesto');
  await hear(page, 'theo');
  await go(page, '#/menu');
  await page.locator('#edit-dish-pesto-pasta').click();
  await page.locator('#pick-basil-pesto').uncheck();
  await page.getByRole('button', { name: 'Save dish' }).click();
  await go(page, '#/floor/theo');
  await noPromise(page, 'edited dish');
  await go(page, '#/menu');
  for (const [hash, button, label, expected] of [
    ['#/menu', '#edit-dish-green-bowl', 'Delete dish', /Undo the swap first/],
    ['#/menu/ingredients', '#edit-ingredient-cashew-pesto', 'Delete ingredient', /Undo the swap first/],
    ['#/menu/ingredients', '#edit-ingredient-kale', 'Delete ingredient', /Change the recipe first/],
  ]) {
    await go(page, hash);
    await page.locator(button).click();
    await page.getByRole('button', { name: label }).click();
    await page.getByRole('button', { name: /Tap again/ }).click();
    assert.match(await page.locator('dialog').innerText(), expected);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => `#${document.activeElement.id}`), button, 'focus goes back to the opener');
  }
  await go(page, '#/menu/staff');
  await page.locator('#edit-person-theo').click();
  await page.getByRole('button', { name: 'Delete person' }).click();
  await page.getByRole('button', { name: /Tap again/ }).click();
  const state = await saved(page);
  assert.ok(validateState(state).ok);
  assert.ok(!state.people.some((p) => p.id === 'theo'));
});

test('a new ingredient, with a label read later', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await id(page, 'out-select').selectOption('olive-oil');
  await id(page, 'in-select').selectOption('__new');
  await page.locator('#new-name').fill('kale');
  assert.match(await id(page, 'preview').innerText(), /already in the list/);
  await page.locator('#new-name').fill('mystery oil');
  await page.keyboard.press('Enter');
  assert.equal((await saved(page))?.shift.swaps.length ?? 0, 0, 'Enter in the name does not log the swap');
  await id(page, 'log-swap').click();
  await id(page, 'read-label-s1').click();
  await id(page, 'label-tree-nuts').check();
  await page.getByRole('button', { name: 'Save label' }).click();
  assert.match(await page.locator('dialog').innerText(), /Say which tree nuts/);
  await id(page, 'label-tree-nuts-kind').fill('Walnuts, Brazil-nut');
  await page.getByRole('button', { name: 'Save label' }).click();
  const { ingredients } = await saved(page);
  assert.deepEqual(ingredients.at(-1).allergens, ['tree-nuts:brazil nut', 'tree-nuts:walnut'], 'spelling variants become one kind');
});

test('starting a new shift keeps the log, as the dialog says', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'pesto');
  await hear(page, 'theo');
  for (const [choice, swaps] of [['true', 1], ['false', 0]]) {
    await go(page, '#/log');
    await id(page, 'new-shift').click();
    assert.doesNotMatch(await page.locator('dialog').innerText(), /log starts again/);
    await page.locator(`#carry-${choice}`).check();
    await page.locator('dialog button[type=submit]').click();
    const { shift } = await saved(page);
    assert.equal(shift.swaps.length, swaps);
    assert.equal(shift.confirmations.length, 0);
    assert.ok(shift.log.some((e) => e.type === 'heard'));
  }
});

test('guest check follows the swaps', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'pesto');
  await logScenario(page, 'bun');
  await go(page, '#/guest');
  await id(page, 'allergen-tree-nuts').click();
  assert.match(await page.locator('.result-contains').innerText(), /Pesto Pasta/);
  assert.match(await page.locator('.result-unverified').innerText(), /Cafe Burger/);
  await noPromise(page, 'guest');
  await id(page, 'allergen-tree-nuts').click();
  await id(page, 'allergen-tree-nuts:walnut').click();
  assert.doesNotMatch(await page.locator('.result-contains').innerText(), /Pesto Pasta/);
  assert.match(await page.locator('.result-contains').innerText(), /Beet Salad/);
});

// ---------------------------------------------------------------- hostile data

test('nothing on the menu, nobody on the team', async (page) => {
  const state = { ...sampleState(), ingredients: [], dishes: [], people: [] };
  for (const hash of SCREENS) {
    await seed(page, state, hash);
    await noPromise(page, `empty ${hash}`);
    await basicAudit(page, `empty ${hash}`);
  }
  await go(page, '#/guest');
  await id(page, 'allergen-milk').click();
  await go(page, '#/menu/setup');
  await id(page, 'reset-sample').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset to sample' }).click();
  assert.equal((await saved(page)).dishes.length, 14);
});

test('hostile, long, emoji and right-to-left names', async (page) => {
  await page.goto(`${ROOT}#/menu/ingredients`);
  for (const name of HOSTILE) {
    await id(page, 'add-ingredient').click();
    await page.locator('#ingredient-name').fill(name);
    await page.locator('#edit-read-true').check();
    await id(page, 'label-tree-nuts').check();
    await id(page, 'label-tree-nuts-kind').fill('x'.repeat(40));
    await page.getByRole('dialog').getByRole('button', { name: 'Add ingredient' }).click();
  }
  await id(page, 'add-ingredient').click();
  await page.locator('#ingredient-name').fill('  KALE ');
  await page.locator('dialog button[type=submit]').click();
  assert.match(await page.locator('dialog').innerText(), /already used/);
  await page.locator('#ingredient-name').fill('\u200B\u200B');
  await page.locator('dialog button[type=submit]').click();
  assert.match(await page.locator('dialog').innerText(), /name/, 'an invisible name is refused');
  assert.equal(await page.locator('dialog').count(), 1);
  await page.keyboard.press('Escape');

  const state = await saved(page);
  const ids = state.ingredients.slice(-HOSTILE.length).map((i) => i.id);
  state.restaurant.name = HOSTILE[1];
  state.dishes = state.dishes.map((d, i) => (i < 5 ? { ...d, name: HOSTILE[i], section: HOSTILE[i], ingredientIds: [ids[i], ...d.ingredientIds] } : d));
  state.people = state.people.map((p, i) => ({ ...p, name: HOSTILE[i], role: HOSTILE[i] }));
  await seed(page, state);
  await id(page, 'out-select').selectOption(ids[1]);
  await id(page, 'in-select').selectOption(ids[0]);
  await id(page, 'log-swap').click();
  await id(page, 'out-select').selectOption(ids[2]);
  await id(page, 'in-select').selectOption('backup-bun');
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    for (const hash of SCREENS) {
      await go(page, hash);
      if (hash === '#/guest') await id(page, 'allergen-tree-nuts').click();
      await noOverflow(page, `hostile ${hash} at ${width}`);
    }
    await page.screenshot(shot(`hostile-log-${width}`));
  }
  await page.setViewportSize({ width: 390, height: 800 });
  await go(page, '#/floor/sam');
  await page.screenshot(shot('hostile-floor-390'));
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  assert.equal(await page.locator('img, #main script').count(), 0);
});

test('unusable backups change nothing', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'pesto');
  const before = await saved(page);
  const good = JSON.stringify(before);
  const bad = {
    empty: '',
    'not json': '{"version":1,',
    array: '[]',
    'null': 'null',
    'wrong version': JSON.stringify({ ...before, version: 2 }),
    'proto key': good.replace('{', '{"__proto__":{"polluted":1},'),
    'nested proto': good.replace('"shift":{', '"shift":{"__proto__":{"polluted":1},'),
    'constructor id': good.replaceAll('"kale"', '"constructor"'),
    'bare group': good.replaceAll('tree-nuts:cashew', 'tree-nuts'),
    'missing dish': good.replace('"id":"pesto-pasta"', '"id":"gone"'),
    'hidden warning': good.replaceAll('"severity":"alert"', '"severity":"same"'),
    'too large': `${good}${' '.repeat(1024 * 1024)}`,
  };
  await go(page, '#/menu/setup');
  for (const [name, body] of Object.entries(bad)) {
    await importText(page, body);
    await id(page, 'import-errors').waitFor();
    assert.equal(await page.locator('dialog').count(), 0, name);
    assert.deepEqual(await saved(page), before, name);
  }
  assert.equal(await page.evaluate(() => ({}).polluted), undefined);
  await importText(page, JSON.stringify({ ...before, restaurant: { name: 'Second Cafe' } }));
  await page.getByRole('button', { name: 'Replace with this backup' }).click();
  assert.equal((await saved(page)).restaurant.name, 'Second Cafe');
});

test('the largest backup that can be imported stays usable', async (page) => {
  const state = sampleState();
  const big = 2000;
  state.ingredients = Array.from({ length: big }, (_, i) => ({ id: `i${i}`, name: `item ${i}`, allergens: i % 7 ? [] : ['milk'], checked: true }));
  state.dishes = Array.from({ length: big }, (_, i) => ({ id: `d${i}`, name: `dish ${i}`, section: 'Mains', ingredientIds: [`i${i}`, `i${(i * 7) % big}`].filter((v, n, a) => a.indexOf(v) === n) }));
  await page.goto(`${ROOT}#/menu/setup`);
  await importText(page, JSON.stringify(state));
  const refused = id(page, 'import-errors');
  const accept = page.getByRole('button', { name: 'Replace with this backup' });
  await refused.or(accept).first().waitFor();
  if (await refused.count()) return;
  await accept.click();
  for (const hash of ['#/kitchen', '#/menu', '#/menu/ingredients', '#/guest', '#/floor']) {
    const took = await page.evaluate(async (value) => {
      const start = performance.now();
      const done = new Promise((resolve) => { window.addEventListener('hashchange', () => setTimeout(resolve), { once: true }); });
      window.location.hash = value;
      await done;
      return performance.now() - start;
    }, hash);
    assert.ok(took < 3000, `${hash} took ${Math.round(took)} ms`);
  }
});

test('corrupted saved data opens the sample and says so', async (page) => {
  await page.goto(ROOT);
  for (const body of ['{', 'null', '{"version":1}', '"x"']) {
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, body]);
    await page.reload();
    assert.match(await page.locator('#notice').innerText(), /couldn't be read/);
  }
});

test('blocked storage still works and warns', async (page) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('no', 'SecurityError'); } }));
  await page.goto(`${ROOT}#/kitchen`);
  await id(page, 'scenario-pesto').click();
  await id(page, 'log-swap').click();
  assert.equal(await id(page, 'ticket-s1').count(), 1);
  assert.match(await page.locator('#notice').innerText(), /isn't saving/);
});

test('full storage warns, then clears once saving works', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await page.evaluate(() => {
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function setItem(...args) { if (window.full) throw new DOMException('full', 'QuotaExceededError'); return real.apply(this, args); };
    window.full = true;
  });
  await id(page, 'scenario-pesto').click();
  await id(page, 'log-swap').click();
  assert.match(await page.locator('#notice').innerText(), /isn't saving/);
  await page.evaluate(() => { window.full = false; });
  await logScenario(page, 'nut');
  assert.equal(await page.locator('#notice').innerText(), '');
  assert.equal((await saved(page)).shift.swaps.length, 2);
});

test('two tabs stay in step', async (page, { context, watch }) => {
  await page.goto(`${ROOT}#/kitchen`);
  const other = watch(await context.newPage());
  await other.goto(`${ROOT}#/kitchen`);
  await id(other, 'out-select').selectOption('soy-sauce');
  await logScenario(page, 'pesto');
  await id(other, 'ticket-s1').waitFor();
  assert.equal(await id(other, 'out-select').inputValue(), 'soy-sauce', 'the half-filled form survives');
  await id(other, 'in-select').selectOption('tamari');
  await id(other, 'log-swap').click();
  await id(page, 'ticket-s2').waitFor();
  // Undone in one tab while the other is mid read-back.
  await go(page, '#/floor/theo');
  await other.locator('#undo-s1').click();
  await page.waitForFunction(() => /soy sauce/.test(document.querySelector('.read-ticket')?.textContent));
  assert.deepEqual((await saved(page)).shift.swaps.map((s) => Boolean(s.undoneAt)), [true, false]);
});

// ---------------------------------------------------------------- navigation

test('odd addresses, back, forward and reload', async (page) => {
  for (const hash of ['#/nowhere', '#/constructor', '#/__proto__', '#/toString', '#/floor/%E0%A4%A', '#/floor/nobody', '#/menu/nothing', '#/log/x/y', '#kitchen', '#//']) {
    await page.goto('about:blank');
    await page.goto(ROOT + hash);
    assert.ok((await title(page)).length, hash);
  }
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'pesto');
  await go(page, '#/floor');
  await id(page, 'person-theo').click();
  await page.goBack();
  assert.match(await title(page), /on the floor/);
  await page.goForward();
  assert.match(await title(page), /Theo/);
  const { answerIndex } = readBack(await saved(page), 's1', 'swap');
  await id(page, `readback-option-${(answerIndex + 1) % 3}`).click();
  await page.reload();
  assert.match(await title(page), /Theo, one change/);
  await id(page, `readback-option-${answerIndex}`).click();
  assert.equal((await saved(page)).shift.confirmations[0].tries, 2, 'the earlier miss still counts');
});

test('runs under /AllHeard/ and reloads with the network gone', async (page, { quiet }) => {
  const stop = await startSubpath();
  let up = true;
  try {
    await page.goto(`${SUBPATH}#/kitchen`);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await id(page, 'scenario-pesto').click();
    await id(page, 'log-swap').click();
    await stop();
    up = false;
    quiet();
    await page.reload();
    assert.equal(await id(page, 'ticket-s1').count(), 1);
    assert.ok(await page.evaluate(() => document.fonts.ready.then(() => document.fonts.check('16px Archivo'))));
    await hear(page, 'theo');
    assert.match(await text(page), /1 of 4 heard/);
  } finally {
    if (up) await stop();
  }
});

// ---------------------------------------------------------------- layout and access

test('no sideways scrolling, clean wording and accessible at every width', async (page) => {
  await busyShift(page);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const hash of SCREENS) {
      await go(page, hash);
      if (hash === '#/guest' && !(await page.locator('.results').count())) await id(page, 'allergen-tree-nuts').click();
      const where = `${hash} at ${width}`;
      await noOverflow(page, where);
      await noPromise(page, where);
      await basicAudit(page, where);
      if (width === 390 || width === 1440) await axeAudit(page, where);
      await page.screenshot({ ...shot(`${hash.replace(/\W+/g, '-')}-${width}`), fullPage: true });
    }
  }
});

test('200% zoom on a laptop', async (browserPage, { newPage }) => {
  const page = await newPage({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 });
  await busyShift(page);
  for (const hash of SCREENS) {
    await go(page, hash);
    await noOverflow(page, `${hash} zoomed`);
  }
  await go(page, '#/menu');
  await id(page, 'add-dish').click();
  const submit = page.locator('dialog button[type=submit]');
  await submit.scrollIntoViewIfNeeded();
  assert.ok(await submit.isVisible());
});

test('the whole flow by keyboard', async (page) => {
  await page.goto(ROOT);
  const press = (...keys) => keys.reduce((p, key) => p.then(() => page.keyboard.press(key)), Promise.resolve());
  const focused = () => page.evaluate(() => document.activeElement.dataset.testid || document.activeElement.id || document.activeElement.tagName);
  const tabTo = async (target) => {
    for (let i = 0; i < 80; i += 1) {
      await press('Tab');
      if (await focused() === target) {
        const visible = await page.evaluate(() => {
          const s = getComputedStyle(document.activeElement);
          const r = document.activeElement.getBoundingClientRect();
          return s.outlineStyle !== 'none' && r.bottom > 0 && r.top < window.innerHeight;
        });
        assert.ok(visible, `focus is visible on ${target}`);
        return;
      }
    }
    assert.fail(`could not tab to ${target}`);
  };
  await tabTo('cta-demo');
  await press('Enter');
  await id(page, 'out-select').waitFor();
  await tabTo('scenario-pesto');
  await press('Enter');
  await tabTo('log-swap');
  await press('Enter');
  assert.equal(await focused(), 'ticket-title-s1');
  await tabTo('nav-floor');
  await press('Enter');
  await id(page, 'person-theo').waitFor();
  await tabTo('person-theo');
  await press('Enter');
  await id(page, 'readback-option-0').waitFor();
  const { answerIndex } = readBack(await saved(page), 's1', 'swap');
  await tabTo(`readback-option-${(answerIndex + 1) % 3}`);
  await press('Space');
  assert.equal(await focused(), 'try-again');
  await tabTo(`readback-option-${answerIndex}`);
  await press('Space');
  assert.match(await title(page), /Heard/);
  assert.equal(await focused(), 'H1');
  await tabTo('next-change');
});

test('dialogs hold focus, and give it back', async (page) => {
  await page.goto(`${ROOT}#/menu`);
  await page.locator('#edit-dish-pesto-pasta').click();
  await page.locator('#dish-search').fill('kale');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('dialog').count(), 1, 'Enter in the search box does not save the dish');
  await axeAudit(page, 'dish dialog');
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement.closest('dialog')));
    assert.ok(inside, 'focus stays in the dialog');
  }
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'edit-dish-pesto-pasta');
  await page.locator('#edit-dish-pesto-pasta').click();
  await page.locator('dialog button[type=submit]').click();
  assert.equal(await page.locator('dialog').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'edit-dish-pesto-pasta', 'after saving too');
  await page.locator('#edit-dish-pesto-pasta').click();
  await page.goBack().catch(() => {});
  assert.equal(await page.locator('dialog').count(), 0, 'back closes the dialog');
});

test('reduced motion turns the ticket animation off', async (page) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${ROOT}#/kitchen`);
  await id(page, 'scenario-pesto').click();
  await id(page, 'log-swap').click();
  assert.equal(await page.locator('.ticket-drop').evaluate((n) => getComputedStyle(n).animationName), 'none');
});

test('the printed sheet matches the kitchen right now', async (page) => {
  await page.addInitScript(() => { window.print = () => { window.printed = true; }; });
  await busyShift(page);
  await go(page, '#/menu');
  await id(page, 'print-sheet').click();
  assert.ok(await page.evaluate(() => window.printed));
  await page.emulateMedia({ media: 'print' });
  const row = (name) => page.locator('#print-root tr', { hasText: name }).first().innerText();
  assert.match(await row('Pesto Pasta'), /Changed today[\s\S]*cashew/);
  assert.match(await row('Cafe Burger'), /Label not read: backup bun[\s\S]*\?/);
  assert.ok(!(await page.locator('#main').isVisible()));
  await noPromise(page, 'print');
  await page.screenshot({ ...shot('print'), fullPage: true });
});

test('files download with the right contents', async (page) => {
  await page.goto(`${ROOT}#/kitchen`);
  await logScenario(page, 'pesto');
  const grab = async (button) => {
    const [file] = await Promise.all([page.waitForEvent('download'), id(page, button).click()]);
    return readFileSync(await file.path(), 'utf8');
  };
  await go(page, '#/log');
  assert.match(await grab('download-csv'), /^at,type,text\r\n/);
  await go(page, '#/menu/setup');
  assert.deepEqual(JSON.parse(await grab('export')), await saved(page));
});

// ---------------------------------------------------------------- runner

function shot(name) {
  const folder = process.env.E2E_SHOTS;
  if (!folder) return {};
  mkdirSync(folder, { recursive: true });
  return { path: `${folder}/${name}.png` };
}

async function runOne(browser, { name, run }) {
  const problems = [];
  let muted = false;
  const contexts = [];
  const watch = (page) => {
    page.setDefaultTimeout(8000);
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('console', (message) => { if (['error', 'warning'].includes(message.type()) && !muted) problems.push(`console: ${message.text()}`); });
    page.on('requestfailed', (request) => { if (!muted) problems.push(`failed request: ${request.url()}`); });
    page.on('response', (response) => { if (response.status() >= 400) problems.push(`${response.status()}: ${response.url()}`); });
    return page;
  };
  const open = async (options) => {
    const context = await browser.newContext(options);
    contexts.push(context);
    return context;
  };
  try {
    const context = await open({ viewport: { width: 1280, height: 800 } });
    const page = watch(await context.newPage());
    await run(page, {
      context, watch, quiet: () => { muted = true; }, newPage: async (options) => watch(await (await open(options)).newPage()),
    });
  } catch (error) {
    problems.push(error.message);
  }
  for (const context of contexts) await context.close();
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name}`);
  problems.slice(0, 6).forEach((problem) => console.log(`       ${problem.split('\n').slice(0, 12).join('\n       ')}`));
  return problems.length === 0;
}

const chrome = process.env.CHROME || '/usr/bin/google-chrome';
let failed = 0;
let browser;
try {
  await startServer();
  browser = await playwright.chromium.launch(existsSync(chrome) ? { executablePath: chrome } : {});
  if (!axeSource) console.log('axe-core is not installed, so only the built-in accessibility checks run.');
  const chosen = tests.filter(({ name }) => name.includes(process.env.E2E_ONLY || ''));
  for (const item of chosen) if (!(await runOne(browser, item))) failed += 1;
  console.log(`${chosen.length - failed} of ${chosen.length} browser tests passed`);
} finally {
  await browser?.close();
  server?.kill();
}
process.exitCode = failed ? 1 : 0;
