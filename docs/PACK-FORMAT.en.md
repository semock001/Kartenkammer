# Pack format

*Deutsche Fassung: [PAKETFORMAT.md](PAKETFORMAT.md) (authoritative if the two ever differ)*

Everything you play in Kartenkammer is a **pack**: every game, card set, coin set and computer opponent. The built-in games use exactly the same format as yours, so any pack under `packs/` can serve as a template.

A pack is a folder with a file `paket.json` and the files it names. Zip the folder to share it. Import it in the app under **Workshop → Import** (choose a ZIP or enter an address).

| `kind` | What it is | Needs code? |
|---|---|---|
| `game` | a card game | yes, one JavaScript file |
| `ai` | opponents with name, picture and, if you like, their own brain | only for an own brain |
| `cards` | a card set | no, just images |
| `coins` | a coin set | no, just images |

**Check it:** `node tools/pruefen.mjs path/to/pack` validates the description, plays hundreds of random rounds for games and reports problems in plain words (in German). Add `--ki` to let the playing strengths compete. This needs Node.js 22 or later and a copy of this project. Without them, the app checks the essentials on import: description, files and a few moves.

**Limits:** a ZIP may be up to 24 MB. Images are PNG, JPG, WebP or GIF.

**Security:** code from imported packs runs in isolation: no network, no access to the page, stored data or other packs. If it gets stuck in an endless loop, the app stops it. Imported games exist on your device only. A game can be played online once the server's operator puts it into the folder `packs/games` there.

## 1. Common fields

```json
{
  "format": "kartenkammer/paket@1",
  "kind": "game",
  "id": "mau-mau",
  "version": "1.0.0",
  "name": { "de": "Mau-Mau", "en": "Mau-Mau" },
  "author": "your name",
  "license": "CC0-1.0"
}
```

- `id`: 2–40 characters, lower-case letters, digits, hyphens. If your game already stands greyed out on the shelf, use its `id` from `catalog/games.json` and your pack fills that book.
- **Texts** are either a string or an object per language: `{ "de": "…", "en": "…" }`.
- **File names** are relative to the pack folder: letters, digits, `_ . - /`.

## 2. Cards

A card is a short text `face.copy`. Face = suit + rank. Suits: `C` clubs, `S` spades, `H` hearts, `D` diamonds. Ranks: `2 3 4 5 6 7 8 9 T J Q K A`. Jokers are `X1`, `X2`. The copy number tells identical cards apart: Doppelkopf has `CQ.0` and `CQ.1`.

Card sets provide images per **face**. German decks use the same codes: `C` acorns, `S` leaves, `H` hearts, `D` bells, `Q` Ober, `J` Unter.

## 3. Games (`kind: "game"`)

### 3.1 paket.json

Besides the common fields:

| Field | Meaning |
|---|---|
| `entry` | file with the rules, e.g. `game.js` |
| `ai` | own AI brain for this game (optional) |
| `players` | `{ "min": 2, "max": 5 }` or a list such as `[3, 4]` |
| `deck` | `{ "suits": ["C","S","H","D"], "ranks": ["7", …], "copies": 1, "jokers": 0 }` |
| `difficulty` | 1 (play right away) to 5 (years of learning) |
| `minutes` | rough length of a match |
| `category` | `stich` tricks, `ablegen` shedding, `sammeln` melding, `casino`, `familie` family, `patience` solitaire |
| `summary` | one inviting sentence |
| `rules` | rules text per language: `{ "de": "regeln.de.md", "en": "rules.en.md" }` (paragraphs, `##`, lists, `**bold**`) |
| `rounds` | `{ "default": 3, "choices": [1, 3, 5] }`. If your match ends by its own rule (three lives, last one standing), allow plenty of rounds and end it with `matchOver: true` in the result. With `"perPlayer": true` the numbers count per seat: 1 means everyone deals once |
| `goal` | play to a score instead of a fixed number of rounds: the `id` of a `choice` option whose values are the target scores, e.g. `"goal": "target"` with 50, 100 and 200. Set `rounds` to a high number such as `{ "default": 99 }` |
| `options` | house rules: `{ id, type: "toggle", default, label, help }` or `{ id, type: "choice", default, label, choices: [{ value, label }] }` or `{ id, type: "number", min, max, default: 0, label }`, where 0 means empty. `group` (a text) puts a heading above rules that belong together. `needs: { klopfen: true }` hides a rule and keeps its default unless the other rule applies, a list of such objects means one of them is enough. With `main: true` it is not a house rule but the main choice (such as which variant to play): it sits at the top of the setup dialog, never counts as “changed” and shows below the title at the table. With `once: true` a setting holds for one match only and never in rated games |
| `teams` | fixed teams per player count, e.g. `{ "4": 2 }`: seats 0 and 2 play against 1 and 3. `ctx.teams` names each seat's team, and partners score the same points |
| `foul` | what a wrong move costs with the game help “Foul”: `{ text, points }`. The table subtracts `points` at the end of the round. Or export `foul(state, seat, ctx)` from the game to change the state (round lost, penalty card). `tempting(state, seat)` lists buttons that are not legal right now, each with a `why`; without game help they are shown like legal ones (give every button of the group an `order` so the wrong one keeps its usual place). Wrong cards are detected by the table |
| `lessons` | file with guided lessons, see 3.8 |
| `feats` | special achievements that earn a seal, see 3.9 |
| `penalty` | `true` means penalty points, so the fewest win. Return `points` as negative numbers (−13, not 13). The table shows them without the minus, and with `goal` the game ends once somebody has that many. See `packs/games/hearts` |
| `unit` | what is counted (points, coins, lives), shown above the total in the scoring |
| `cards` | card set that belongs to this game, e.g. `{ "prefer": "deutsches-blatt", "names": { "S": { "de": "Gras", "en": "Leaves" } } }`; used until the player picks a set. `names` replaces single names while a German deck is on the table |
| `phrases` | extra ready-made chat phrases: `[{ id, text }]` |

### 3.2 game.js

The file exports a function that receives the toolbox `kit` and returns the game. **No `import` lines.**

```js
export default (kit) => ({
  setup(ctx) { return { /* state */ }; },
  turn(state) { return 0; },
  auto(state) { return null; },
  legal(state, seat) { return []; },
  apply(state, seat, actionId, ctx) { /* change state */ },
  view(state, seat) { return { /* what this seat sees */ }; },
  result(state) { return null; },
  determinize(state, seat, rng) { return kit.clone(state); },
});
```

The **state** is a plain object that can be stored as JSON (no classes, functions, maps, `undefined`). Saving, resuming and online play then work by themselves. Seats are numbers from 0, clockwise.

| Function | Job |
|---|---|
| `setup(ctx)` | Deal a new round. `ctx`: `players`, `options`, `dealer`, `round`, `rounds`, `goal`, `totals` (points so far), `carry`, `rng`, `manifest`, `emit(event)`. |
| `turn(state)` | Seat to move, a list of seats (all may act at once, e.g. when passing cards), or `null` while only an `auto` step is running. |
| `auto(state)` | `null` or `{ id, delay }`: a step the table performs itself after `delay` milliseconds (collect a trick, turn up cards), scaled by the speed setting. Nobody can move while one is pending. |
| `legal(state, seat)` | **All** allowed actions of this seat. May also return something out of turn (e.g. announcements). |
| `apply(state, seat, actionId, ctx)` | Performs an action by changing `state`. `seat` is `null` for `auto` steps. Only actions from `legal` arrive here. `ctx` holds just `rng`, `emit`, `options` and `manifest`. Keep anything else you need from `setup` (number of players, dealer) in the state. |
| `view(state, seat)` | What the seat sees. `-1` is a spectator. **This decides what stays secret.** |
| `result(state)` | `null` while the round is running, then the result. |
| `determinize(state, seat, rng)` | Copy of the state in which everything `seat` cannot know is reshuffled. Optional, but needed for a strong AI. The checker verifies that `view(determinize(s, seat), seat)` equals `view(s, seat)`. |

Optionally add `explain(state, seat, actionId)`: half a sentence that justifies the hint button.

Always take randomness from `ctx.rng` (never `Math.random`): `rng()` 0 to 1, `rng.int(n)`, `rng.pick(list)`.

**`kit`:** `buildDeck(deck)`, `shuffle(cards, rng)`, `face(id)`, `suit(id)`, `rank(id)`, `eyes(id)` (German card points), `cardName(id)`, `show(id, extra)`, `hide(count, prefix)`, `trickWinner(cards, strength, laterWins)`, `clone(x)`, `sum(list, fn)`, `SUITS`, `RANKS`, `SUIT_NAMES`, `RANK_NAMES`, `makeRng(seed)`, `t(text, language)`.

### 3.3 Actions

```js
{ id: 'play:CQ.0', card: 'CQ.0' }                              // tap or drag a card
{ id: 'bid:18', label: '18', tone: 'gold' }                    // button
{ id: 'suit:H', label: kit.SUIT_NAMES.H, icon: 'H', group: { de: 'Trumpf wählen', en: 'Choose trumps' } }
```

`id` unique, at most 60 characters. `card` makes that card clickable. Actions without `card` become buttons with `label`. `icon`: `C S H D`, `G` (grand), `N` (null). `tone`: `gold` main action, `red`, `blue`, `green`, `muted`. `group`: heading above related buttons. `selected`: `true` or `false` turns the action into a switch that reacts to the first tap. `quiet: true`: optional extra such as an announcement, shown as a small button at the side. `assist: true`: saves the player work (“Pick the finished ones”) and disappears without game help. `plain: true` is the opposite: only shown without game help. `confirm` asks before a drastic action such as giving up: `{ de: '…', en: 'The game then counts as lost.' }`. `zone: 'zone-id'` makes that zone in the centre tappable, e.g. to add chosen cards to a laid-out run. `pace` tells an AI how long to hesitate before this action: 1 is normal, 0.2 suits a mere “Continue”, 2 suits something everyone should read. `card` **and** `label` together give a tappable card plus a button. **Several equal cards at once** (pairs, triplets): next to `card`, give the action a list `cards` with everything that goes along and a `label` with `hidden: true`. The cards then rise together. If a card has several such actions, the first tap selects, the buttons appear, and a second tap performs the first action; see `packs/games/praesident`. To choose several cards freely, offer single actions that select and deselect, plus a confirm button. Swapping two cards works the same way: select your own card (`selected`), then tap the card in the centre. `cell: [row, column]` turns the action into a field of a grid (bidding box) described by `box` in the view. `info` is a text explaining what the action means: the first tap shows it, the second one confirms. Grid fields always take two taps.

### 3.4 View

```js
{
  phase: 'play',
  prompt: { de: '…', en: 'Your turn: follow hearts' },
  tip: { de: '…', en: 'You must follow suit.' },   // beginner help, can be switched off
  seats: [{ cards: 10, tricks: 2, points: 34, badges: [{ text: 'Solo', tone: 'gold' }] }, …],
  zones: [
    { id: 'hand0', kind: 'hand', owner: 0, cards: [kit.show('CQ.0'), …] },
    { id: 'hand1', kind: 'hand', owner: 1, cards: kit.hide(10, 'h1-') },
    { id: 'trick', kind: 'trick', cards: [kit.show('HA.0', { by: 2 })] },
  ],
  facts: [{ label: { de: 'Trumpf', en: 'Trumps' }, value: kit.SUIT_NAMES.H, icon: 'H' }],
  score: { left: 10, right: 3, op: '×', total: 30, leftLabel, rightLabel },
  meters: [{ label, value: 34, max: 120, goal: 61, seat: 0 }],
  lastTrick: { winner: 2, cards: [kit.show('HA.0', { by: 2 }), …] },
}
```

A seat may also carry `coins: 12`, shown with a coin from the selected coin set, and a badge may have an `icon` (`C S H D G N`). `why: { 'HA.0': { de: '…', en: 'You just took this card' } }` explains why a card in your hand cannot be played when someone taps it. `counts: true` in the view always shows how many cards opponents hold. `idle: true` means this seat has nothing left to do this round; against the AI it then gets a fast-forward button. `idle: 'turn'` does the same until it is this seat’s turn again, and `idle: 'over'` (done for the whole match) adds a button straight to the final score. `lastTrick` may carry a `label` and a `note` per card (such as the value compared), and `big: true` on your own hand zone shows one or two cards large. The app labels the dealer by itself. If someone else deals in your game, name the seat in `dealer`, or hide the label with `dealer: null`. `phase`, `prompt`, `seats` and `zones` are required, the rest is optional. Your game does not know player names: write `{s2}` in any text and the app inserts the name of seat 2. Likewise, `{ label, seat: 2 }` in `facts` shows the name of that seat. `on: true` highlights a seat although somebody else plays for it (the dummy in bridge).

**Grid and record:** `box: { label, rows: [{ label }], cols: [{ label, icon, short }] }` lays out actions with `cell`. Fields without an action stay readable but locked; report wrong fields for the help level “Off” through `tempting()`, also with `cell`. `log: { title, first, live, cells: [{ seat, text, icon, name, tone, short, info }] }` shows who said what, one column per seat. With `live: true` it lies on the table, and a tap opens the list with all explanations. A fact with `log: true` leads there later. `round: { de, en }` replaces “Round 2 of 99” if your game decides itself how long a match is. `open: true` on another player's hand zone lays it open across the full width (the dummy); any seat may have `card` actions on those cards. Example: `packs/games/bridge`.

| Zone `kind` | Display |
|---|---|
| `hand` | fan at the owner's place |
| `trick` | centre; each card lies in front of the seat in `by` |
| `row` | cards side by side |
| `stack` | pile; `cards` holds only the top card, `count` the number. On a solitaire board `badge: '5×'` replaces the number on the label |
| `grid` | fixed spots; each card has a `slot`, `cols` sets the columns, `under: true` lies below the other card of the same spot. Without an `owner` the grid fills the middle, as large as possible: `slots` is the number of spots, `lift: true` keeps room for cards with `up: true`, which stick out a little |
| `pairs` | centre only: cards with the same `slot` overlap with an offset, the one listed later on top, e.g. attack and defence. Other zones (the stock) stand to the left. With `drop: { card, zone: 'zone-id.2' }` on an action the card can be dragged onto spot 2. Template: `packs/games/durak` |
