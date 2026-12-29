// Sample restaurant. Ids are relied on by the interface, the tests and the demo.

const STARTED_AT = '2026-03-14T15:00:00.000Z';

// [id, name, allergens, checked = true]
const INGREDIENTS = [
  // Used on the menu
  ['basil-pesto', 'basil pesto', ['milk']], // made with sunflower seeds, no nuts
  ['candied-walnuts', 'candied walnuts', ['tree-nuts:walnut']],
  ['soy-sauce', 'soy sauce', ['soy', 'wheat']],
  ['brioche-bun', 'brioche bun', ['wheat', 'milk', 'eggs']],
  ['canola-oil', 'canola oil', []],
  ['olive-oil', 'olive oil', []],
  ['toasted-sesame-oil', 'toasted sesame oil', ['sesame']],
  ['eggs', 'eggs', ['eggs']],
  ['butter', 'butter', ['milk']],
  ['whole-milk', 'whole milk', ['milk']],
  ['cheddar', 'cheddar', ['milk']],
  ['fresh-mozzarella', 'fresh mozzarella', ['milk']],
  ['goat-cheese', 'goat cheese', ['milk']],
  ['parmesan', 'parmesan', ['milk']],
  ['mayonnaise', 'mayonnaise', ['eggs']],
  ['hummus', 'hummus', ['sesame']],
  ['peanut-butter', 'peanut butter', ['peanuts']],
  ['worcestershire', 'worcestershire sauce', ['fish:anchovy']],
  ['wheat-flour', 'all-purpose flour', ['wheat']],
  ['almond-flour', 'almond flour', ['tree-nuts:almond']],
  ['ciabatta', 'ciabatta', ['wheat']],
  ['flatbread', 'flatbread', ['wheat']],
  ['flour-tortilla', 'flour tortilla', ['wheat']],
  ['penne', 'penne', ['wheat']],
  ['rice-noodles', 'rice noodles', []],
  ['jasmine-rice', 'jasmine rice', []],
  ['quinoa', 'quinoa', []],
  ['rolled-oats', 'rolled oats', []],
  ['cod', 'cod', ['fish:cod']],
  ['shrimp', 'shrimp', ['shellfish:shrimp']],
  ['chicken-breast', 'chicken breast', []],
  ['ground-beef', 'ground beef', []],
  ['chocolate-chips', 'chocolate chips', ['milk', 'soy']],
  ['sugar', 'sugar', []],
  ['maple-syrup', 'maple syrup', []],
  ['potatoes', 'potatoes', []],
  ['tomatoes', 'tomatoes', []],
  ['mixed-greens', 'mixed greens', []],
  ['kale', 'kale', []],
  ['cucumber', 'cucumber', []],
  ['cabbage', 'red cabbage', []],
  ['avocado', 'avocado', []],
  ['beets', 'roasted beets', []],
  ['chickpeas', 'chickpeas', []],
  ['pickles', 'dill pickles', []],
  ['lemon', 'lemon', []],

  // Stand-ins kept in the stockroom
  ['cashew-pesto', 'cashew pesto', ['tree-nuts:cashew', 'milk']],
  ['candied-cashews', 'candied cashews', ['tree-nuts:cashew']],
  ['tamari', 'tamari', ['soy']], // brewed without wheat
  ['backup-bun', 'backup bun', [], false], // nobody has read the label yet
  ['sunflower-oil', 'sunflower oil', []],
  ['oat-milk', 'oat milk', []],
  ['soy-milk', 'soy milk', ['soy']],
  ['haddock', 'haddock', ['fish:haddock']],
  ['sunflower-butter', 'sunflower seed butter', []],
  ['corn-tortilla', 'corn tortilla', []],
];

// [id, name, section, ingredientIds]
const DISHES = [
  ['egg-sandwich', 'Egg and Cheddar Sandwich', 'Breakfast',
    ['brioche-bun', 'eggs', 'cheddar', 'butter']],
  ['maple-oatmeal', 'Maple Oatmeal', 'Breakfast',
    ['rolled-oats', 'whole-milk', 'maple-syrup', 'candied-walnuts']],

  ['caprese-sandwich', 'Caprese Sandwich', 'Sandwiches',
    ['ciabatta', 'fresh-mozzarella', 'tomatoes', 'basil-pesto', 'olive-oil']],
  ['cafe-burger', 'Cafe Burger', 'Sandwiches',
    ['brioche-bun', 'ground-beef', 'cheddar', 'worcestershire', 'mayonnaise', 'pickles', 'mixed-greens', 'tomatoes']],
  ['hummus-wrap', 'Hummus Wrap', 'Sandwiches',
    ['flour-tortilla', 'hummus', 'cucumber', 'mixed-greens', 'tomatoes']],

  ['green-bowl', 'Green Bowl', 'Bowls and salads',
    ['quinoa', 'kale', 'avocado', 'chickpeas', 'basil-pesto', 'lemon']],
  ['beet-salad', 'Beet Salad', 'Bowls and salads',
    ['beets', 'mixed-greens', 'goat-cheese', 'candied-walnuts', 'olive-oil', 'lemon']],
  ['peanut-noodles', 'Peanut Noodle Salad', 'Bowls and salads',
    ['rice-noodles', 'peanut-butter', 'soy-sauce', 'toasted-sesame-oil', 'cabbage', 'cucumber']],
  ['shrimp-rice-bowl', 'Shrimp Rice Bowl', 'Bowls and salads',
    ['jasmine-rice', 'shrimp', 'soy-sauce', 'canola-oil', 'avocado', 'cabbage']],

  ['pesto-pasta', 'Pesto Pasta', 'Mains',
    ['penne', 'basil-pesto', 'parmesan', 'tomatoes']],
  ['chicken-flatbread', 'Chicken Flatbread', 'Mains',
    ['flatbread', 'chicken-breast', 'basil-pesto', 'fresh-mozzarella']],
  ['fish-and-chips', 'Fish and Chips', 'Mains',
    ['cod', 'wheat-flour', 'potatoes', 'canola-oil', 'mayonnaise', 'pickles', 'lemon']],

  ['chocolate-chip-cookie', 'Chocolate Chip Cookie', 'Sweets',
    ['wheat-flour', 'butter', 'eggs', 'sugar', 'chocolate-chips']],
  ['lemon-almond-cake', 'Lemon Almond Cake', 'Sweets',
    ['almond-flour', 'eggs', 'butter', 'sugar', 'lemon']],
];

// [id, name, role, onShift]
const PEOPLE = [
  ['maya', 'Maya', 'Kitchen lead', true],
  ['theo', 'Theo', 'Server', true],
  ['priya', 'Priya', 'Server', true],
  ['sam', 'Sam', 'Server', true],
  ['jonah', 'Jonah', 'Server', false],
];

/** A new copy every call, so callers can never disturb each other. */
export function sampleState() {
  return {
    version: 1,
    restaurant: { name: 'Marigold Cafe' },
    ingredients: INGREDIENTS.map(([id, name, allergens, checked = true]) => (
      { id, name, allergens: [...allergens], checked })),
    dishes: DISHES.map(([id, name, section, ingredientIds]) => (
      { id, name, section, ingredientIds: [...ingredientIds] })),
    people: PEOPLE.map(([id, name, role, onShift]) => ({ id, name, role, onShift })),
    shift: { startedAt: STARTED_AT, nextId: 1, swaps: [], confirmations: [], log: [] },
  };
}
