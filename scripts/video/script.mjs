// The demo video as data: chapters, subtitles and what happens on screen.
// Times are in seconds. stage.js draws it, record.mjs films it.

export const DURATION = 142;

export const CHAPTERS = [
  [0, 'The problem'],
  [25, 'How it works'],
  [50, 'Live product'],
  [105, 'The business'],
  [130, 'AllHeard'],
];

export const CUES = [
  [0.6, 6.0, 'A cafe runs out of basil pesto. The cook uses cashew pesto instead.'],
  [6.4, 12.4, 'Four dishes now contain a tree nut. The allergen sheet and the servers still say they don\'t.'],
  [12.8, 19.4, 'In a US registry study, 53.9% of restaurant reactions happened even though staff had been told about the allergy.'],
  [19.8, 24.8, 'AllHeard is for small, independent kitchens with nobody whose job is compliance.'],
  [25.4, 30.6, 'AllHeard closes the gap between the kitchen and the floor in three steps.'],
  [31.0, 36.8, 'One: the kitchen logs what ran out and what is going in instead.'],
  [37.2, 43.0, 'Two: AllHeard finds every dish that changed, down to the exact nut.'],
  [43.4, 49.6, 'Three: each server reads the change back. Only a correct answer counts as heard.'],
  [50.4, 54.6, 'This is the live product. It opens on a short explanation, then the demo.'],
  [55.0, 59.0, 'The pesto ran out, so Maya in the kitchen picks the swap.'],
  [59.4, 63.6, 'Before she logs it, she sees all four dishes that gain cashew.'],
  [64.0, 67.6, 'One tap, and the whole shift owes a read-back.'],
  [68.0, 73.4, 'Theo gets the change and the exact words to tell a guest.'],
  [73.8, 78.4, 'A wrong answer doesn\'t count. Theo is asked to look again.'],
  [78.8, 82.4, 'The right answer does. Theo has heard it.'],
  [82.8, 90.6, 'Priya, Sam and Maya read it back too, and the shift is all heard.'],
  [91.0, 97.8, 'Now a harder case. Walnut to cashew is still "tree nuts" on a chart, but AllHeard flags the different nut.'],
  [98.2, 104.8, 'When a guest mentions a cashew allergy, the list already includes today\'s swaps.'],
  [105.4, 113.0, 'Other tools update allergen data. On the pages we reviewed, none describes a read-back from each server.'],
  [113.4, 121.4, 'The plan: free for one small location, then $19 a month per location. Ten paying locations cover fixed costs.'],
  [121.8, 129.6, 'Next 90 days: owner interviews and three pilots, then phone sync, then ten paying locations.'],
  [130.6, 140.6, 'Try it at pxjakh.github.io/AllHeard. There is nothing to sign up for or install.'],
];

// Actions on the real app, in order. Clicks land on real buttons.
const read = (id, at) => [
  { at, click: `[data-testid="person-${id}"]`, quick: true },
  { at: at + 0.85, scroll: '.options', align: 0.9, over: 0.3 },
  { at: at + 1.3, click: '.option', text: 'brings in', quick: true },
];

export const ACTIONS = [
  { at: 52.2, scroll: 210, over: 0.9 },
  { at: 53.3, scroll: 0, over: 0.6 },
  { at: 54.7, click: '[data-testid="cta-demo"]' },
  { at: 57.0, click: '[data-testid="scenario-pesto"]' },
  { at: 59.4, scroll: '#preview-title', align: 0.08, over: 0.9 },
  { at: 64.6, click: '[data-testid="log-swap"]' },
  { at: 65.1, scroll: '.rail-section', align: 0.05, over: 0.7 },
  { at: 67.0, scroll: 0, over: 0.5 },
  { at: 68.4, click: '[data-testid="nav-floor"]' },
  { at: 69.6, click: '[data-testid="person-theo"]' },
  { at: 71.0, scroll: 90, over: 0.8 },
  { at: 74.6, click: '.option', text: 'Nothing new' },
  { at: 75.4, scroll: '.options', align: 0.92, over: 0.6 },
  { at: 79.4, click: '.option', text: 'brings in' },
  { at: 82.3, click: '[data-testid="next-change"]' },
  ...read('priya', 83.1),
  { at: 85.1, click: '[data-testid="next-change"]', quick: true },
  ...read('sam', 85.7),
  { at: 87.6, click: '[data-testid="next-change"]', quick: true },
  ...read('maya', 88.2),
  { at: 91.3, click: '[data-testid="nav-kitchen"]' },
  { at: 92.5, click: '[data-testid="scenario-nut"]' },
  { at: 93.3, scroll: '#preview-title', align: 0.08, over: 0.8 },
  { at: 97.3, click: '[data-testid="log-swap"]' },
  { at: 97.6, scroll: 0, over: 0.4 },
  { at: 98.9, click: '[data-testid="nav-guest"]' },
  { at: 99.8, click: '.chip', text: 'cashew' },
  { at: 101.0, scroll: 250, over: 1.0 },
];
