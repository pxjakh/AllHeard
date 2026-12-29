# AllHeard architecture

AllHeard is a static web app. Plain ES modules, no build step, no runtime dependencies, no accounts, no API keys, no network calls after load. All URLs are relative, so it runs at a domain root or under a subpath such as `/AllHeard/`.

## Files

| Path | Responsibility |
|---|---|
| `index.html`, `styles.css`, `src/ui.js` (and `src/views/*.js`) | Landing walkthrough and app interface. Renders state, holds no allergen rules. |
| `src/engine.js` | All allergen and shift rules. Pure functions: no DOM, no storage, no clock, no randomness. |
| `src/sample.js` | Sample restaurant: `export function sampleState()` returns a fresh state. |
| `src/store.js` | Validation, persistence, import and export. |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline use. |
| `tests/*.test.mjs` | `node --test` suites, including a check of the engine against a naive model over random shifts. |
| `tests/e2e.mjs` | Browser tests, `make e2e`. Needs Playwright and Chrome. |
| `scripts/video/`, `scripts/brief.mjs` | Rebuild the demo video and the one-page brief. |
| `scripts/serve.mjs`, `Makefile`, `package.json` | `make start`, `make test`. |

## State (version 1)

```
State {
  version: 1,
  restaurant: { name },
  ingredients: [{ id, name, allergens: Token[], checked: boolean }],
  dishes:      [{ id, name, section, ingredientIds: string[] }],
  people:      [{ id, name, role, onShift: boolean }],
  shift: {
    startedAt: ISO,
    nextId: number,                 // swap ids are "s1", "s2", ...
    swaps: [Swap],                  // in the order logged
    confirmations: [{ personId, swapId, kind: 'swap'|'undo', rev, at, tries }],
    log: [{ at, type, text }]       // type: 'swap'|'undo'|'heard'|'missed'|'shift'|'recipe'
  }
}
Swap { id, outId, inId, dishIds: string[], by: string, at, rev: 1.., impacts: Impact[], undoneAt: ISO|null }
Impact { dishId, gained: Token[], lost: Token[], unverified: string[] /* ingredient ids */, severity }
severity: 'alert' (gained something) | 'unverified' (an unchecked ingredient came in, nothing known gained) | 'removed' (only lost) | 'same'
```

**Token** is `milk eggs peanuts wheat soy sesame`, or a specific kind for the three groups where the kind matters: `tree-nuts:cashew`, `fish:cod`, `shellfish:shrimp`. Replacing walnut with cashew is therefore a change, even though both are tree nuts. A bare `tree-nuts`, `fish` or `shellfish` is invalid on a checked ingredient.

`checked: false` means nobody has read the label. It is never treated as allergen-free.

## Rules

1. A dish's current ingredients are its recipe with every active swap replayed in logged order, de-duplicated. A swap touches only its `dishIds`.
2. An impact compares the dish just before and just after that swap.
3. A swap whose impacts are all `same` is logged but needs no confirmation, unless a later correction is what made them `same` (`rev` above 1).
4. Everyone on shift must confirm every active swap that needs confirmation, at its current `rev`.
5. When a swap is undone, only people who had confirmed it must confirm the undo.
6. A swap cannot be undone while a later active swap replaces its `inId` in an overlapping dish.
7. Someone who joins mid-shift owes the active swaps only, never undone ones.
8. Any recipe or ingredient edit goes through `reconcile`: impacts of active swaps are recomputed and, where they differ, `rev` rises, so everyone must confirm again.
9. A confirmation is a read-back: the server picks the correct statement from three. A wrong pick is logged as `missed` and does not confirm.

## `src/engine.js` exports

All functions take state and return new values without mutating their input. `now` is an ISO string supplied by the caller. Mutating functions throw `Error` with a plain-language message on invalid input.

```
ALLERGENS                       [{ id, label, needsKind }]  // 9, in US label order: milk, eggs, fish, shellfish, tree-nuts, peanuts, wheat, soy, sesame
isToken(value) -> boolean
tokenLabel(token) -> string     // 'milk', 'cashew (tree nut)', 'cod (fish)', 'shrimp (shellfish)'
listLabels(tokens) -> string    // 'milk, soy and cashew (tree nut)'
getIngredient(state, id), getDish(state, id), getPerson(state, id), getSwap(state, id)
currentIngredients(state, dishId) -> string[]
dishAllergens(state, dishId) -> { tokens: Token[], unverified: string[] }     // with active swaps
recipeAllergens(state, dishId) -> { tokens, unverified }                      // recipe as written
dishesUsing(state, ingredientId) -> string[]                                  // dish ids, current
previewSwap(state, { outId, inId, dishIds? }) -> { ok, error: string|null, impacts, severity }   // worst severity; dishIds defaults to all current users
logSwap(state, { outId, inId, dishIds?, by }, now) -> State
canUndo(state, swapId) -> { ok, reason: string|null }
undoSwap(state, swapId, now) -> State
needsConfirmation(swap) -> boolean
pendingFor(state, personId) -> [{ swapId, kind }]
personStatus(state, personId) -> 'heard'|'waiting'|'off'
shiftStatus(state) -> { changes, heard, total, waiting: personId[], allHeard }  // changes = active swaps needing confirmation; allHeard true when nobody waits
guestScript(state, swapId, dishId) -> string       // one or two sentences a server can say aloud
readBack(state, swapId, kind) -> { prompt, options: string[3], answerIndex }     // deterministic order
answerReadBack(state, { personId, swapId, kind, optionIndex }, now) -> { state, correct }
guestCheck(state, wanted) -> [{ dishId, status: 'contains'|'unverified'|'not-listed', matches: Token[], changed: boolean }]   // wanted: allergen ids or tokens; id 'tree-nuts' matches every kind; order: contains, unverified, not-listed
saveIngredient(state, ingredient, now), saveDish(state, dish, now), savePerson(state, person, now) -> State   // add or replace by id, then reconcile
removeIngredient(state, id, now), removeDish(state, id, now), removePerson(state, id, now) -> State            // throws if in use by a recipe or active swap
setOnShift(state, personId, onShift, now) -> State
reconcile(state, now) -> State
newShift(state, { carry: boolean }, now) -> State   // carry keeps active swaps and clears confirmations; otherwise both are cleared
```

Wording rule: no string may call a dish "safe" or "allergen-free". Use "not listed in the recipe". Cross-contact is outside the app and the interface says so.

## `src/store.js` exports

```
STORAGE_KEY = 'allheard.v1'
validateState(value) -> { ok, errors: string[] }        // shape, unique ids, references, tokens
loadState(storage) -> { state, recovered: boolean }     // falls back to sampleState() if missing or corrupt; never throws
saveState(storage, state) -> boolean                    // false if storage is blocked or full
exportState(state) -> string                            // pretty JSON
importState(text) -> { ok, state, errors }              // never throws; caps text at 1 MB
shiftLogCsv(state) -> string                            // header at,type,text; RFC 4180 quoting; neutralises leading = + - @
newId(prefix, state) -> string                          // unused id
```

## Sample restaurant contract

Marigold Cafe. Ids the interface, tests and demo rely on:

- `basil-pesto` (sunflower seeds, milk) replaced by `cashew-pesto` (cashew, milk) adds cashew to exactly four dishes: `pesto-pasta`, `caprese-sandwich`, `green-bowl`, `chicken-flatbread`.
- `candied-walnuts` replaced by `candied-cashews`: the group stays tree nuts but the nut differs (`beet-salad` and one more dish).
- `soy-sauce` (soy, wheat) replaced by `tamari` (soy): wheat is removed.
- `brioche-bun` (wheat, milk, eggs) replaced by `backup-bun` (`checked: false`).
- `canola-oil` replaced by `sunflower-oil`: no allergen change.
- People on shift: `maya` Maya (Kitchen lead), `theo` Theo, `priya` Priya, `sam` Sam (Servers). Off shift: `jonah` Jonah (Server).
