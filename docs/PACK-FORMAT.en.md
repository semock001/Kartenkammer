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
| `deck` | `{ "suits": ["C","S","H","D"], "ranks": ["7", …], "copies": 1, "jokers": 0 }`. If the ranks differ by suit, `"faces": ["C7", …, "HA"]` lists every face and replaces `suits` and `ranks`. `"tarock": true` adds the trumps `T1` to `T21` and the Fool `T0`; the knight has rank `N` |
| `difficulty` | 1 (play right away) to 5 (years of learning) |
| `minutes` | rough length of a match |
| `category` | `stich` tricks, `ablegen` shedding, `sammeln` melding, `casino`, `familie` family, `patience` solitaire |
| `summary` | one inviting sentence |
| `rules` | rules text per language: `{ "de": "regeln.de.md", "en": "rules.en.md" }` (paragraphs, `##`, lists, `**bold**`) |
| `rounds` | `{ "default": 3, "choices": [1, 3, 5] }`. If your match ends by its own rule (three lives, last one standing), allow plenty of rounds and end it with `matchOver: true` in the result. With `"perPlayer": true` the numbers count per seat: 1 means everyone deals once |
| `goal` | play to a score instead of a fixed number of rounds: the `id` of a `choice` option whose values are the target scores, e.g. `"goal": "target"` with 50, 100 and 200. Set `rounds` to a high number such as `{ "default": 99 }`. If each variant has its own target, give a list of ids, and the first option that applies counts |
| `options` | house rules: `{ id, type: "toggle", default, label, help }` or `{ id, type: "choice", default, label, choices: [{ value, label }] }` or `{ id, type: "number", min, max, default: 0, label }`, where 0 means empty. A choice may carry `players: [2]` if that variant only works with so many players: the start dialog then offers only fitting numbers and the server refuses others. `group` (a text) puts a heading above rules that belong together. `needs: { klopfen: true }` hides a rule and keeps its default unless the other rule applies, a list of such objects means one of them is enough. With `main: true` it is not a house rule but the main choice (such as which variant to play): it sits at the top of the setup dialog, never counts as “changed” and shows below the title at the table. With `once: true` a setting holds for one match only and never in rated games |
| `teams` | fixed teams per player count, e.g. `{ "4": 2 }`: seats 0 and 2 play against 1 and 3. `ctx.teams` names each seat's team, and partners score the same points. `"needs": { "option": "value" }` inside makes the teams depend on an option |
| `foul` | what a wrong move costs with the game help “Foul”: `{ text, points }`. The table subtracts `points` at the end of the round. Or export `foul(state, seat, ctx)` from the game to change the state (round lost, penalty card). `tempting(state, seat)` lists buttons that are not legal right now, each with a `why`; without game help they are shown like legal ones (give every button of the group an `order` so the wrong one keeps its usual place). Wrong cards are detected by the table |
| `goal` as a list | if every variant has its own targets: the first listed option whose `needs` are met counts, e.g. `"goal": ["target", "target4"]` |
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

If the number of rounds depends on house rules or the number of players, return it from `rounds({ players, options })`. It overrides the manifest, which then says `"rounds": { "default": 99 }`. The table shows “Round 3 of 13” and ends the game by itself. Example: `packs/games/oh-hell`.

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

A seat may also carry `coins: 12`, shown with a coin from the selected coin set, and a badge may have an `icon` (`C S H D G N`). `why: { 'HA.0': { de: '…', en: 'You just took this card' } }` explains why a card in your hand cannot be played when someone taps it. `counts: true` in the view always shows how many cards opponents hold. `idle: true` means this seat has nothing left to do this round; against the AI it then gets a fast-forward button. `idle: 'turn'` does the same until it is this seat’s turn again, and `idle: 'over'` (done for the whole match) adds a button straight to the final score. `lastTrick` may carry a `label` and a `note` per card (such as the value compared); with `quiet: true` the cards only fly to the `winner` and there is no “Trick” button, and `big: true` on your own hand zone shows one or two cards large. `sweep: true` on your own hand zone lets the player swipe across several cards to select them all at once, or to deselect them again. It applies to cards whose action has `selected`, and your game simply receives one ordinary tap per card. The app labels the dealer by itself. If someone else deals in your game, name the seat in `dealer`, or hide the label with `dealer: null`. `phase`, `prompt`, `seats` and `zones` are required, the rest is optional. Your game does not know player names: write `{s2}` in any text and the app inserts the name of seat 2. Likewise, `{ label, seat: 2 }` in `facts` shows the name of that seat. `on: true` highlights a seat although somebody else plays for it (the dummy in bridge). `down: 7` in the view makes the standings count down from 7 to zero. Points in the result stay positive.

**Clock:** an entry in `facts` with `clock: true` instead of `value` shows how long the round has been going. Use `ctx.time` in `apply` (milliseconds without pauses) for scoring. Offline the clock stops while the menu is open, online it keeps running. Example: `packs/games/solitaer`. If what you count depends on the house rules, the result may name its own `unit`.

**Betting fields:** `fields: { label, rows: [[{ id, label, note, tone, stake, hit }]] }` puts fixed fields on the cloth. An action with `field: 'punto'` belongs to the field with that `id`; one tap counts at once, also several in quick succession. Fields without an action stay readable but locked. `stake` shows the player's own coins, `hit: true` marks what has won. The first row is large, all others are side bets. `coin: 20` on an action paints a coin on its button; such buttons (picking a chip, with `selected`) stand above the fields, the others below. Example: `packs/games/baccarat`.

**Latest results:** `beads: { label, row: 'PBBG', kinds: { P: { text, tone, name } }, note }` shows them as a row of beads, the newest on the right. `row` holds one character per result, `kinds` explains each. A tap opens all of them with counts and the sentence from `note`.

**Grid and record:** `box: { label, rows: [{ label }], cols: [{ label, icon, short }] }` lays out actions with `cell`. Fields without an action stay readable but locked; report wrong fields for the help level “Off” through `tempting()`, also with `cell`. `log: { title, first, live, cells: [{ seat, text, icon, name, tone, short, info }] }` shows who said what, one column per seat. With `live: true` it lies on the table, and a tap opens the list with all explanations. A fact with `log: true` leads there later. `round: { de, en }` replaces “Round 2 of 99” if your game decides itself how long a match is. `open: true` on another player's hand zone lays it open across the full width (the dummy); any seat may have `card` actions on those cards. Example: `packs/games/bridge`.

**Overview instead of a record:** if it matters who holds what rather than who spoke when, add `log.grid: { rows: [{ label, cells: [{ text, icon, tone }, …] }] }`. The table then shows one row per topic and one column per seat (`cells` in seat order), and moves everything else in the middle below it. The record from `cells` stays behind the tap. `tone` is `gold`, `blue`, `red`, `muted` or nothing. See `packs/games/piquet`.

**Score board:** `track: { goal: 121, pegs: [{ seat: 0, at: 57, back: 49, tone: 'red' }, …], marks: [{ at: 91, text }] }` shows the score as a race on a wooden board with holes, two pegs per player or team (five entries at most). `at` is the front peg, `back` the score before the last points. When `at` grows and `back` is where the front peg was, the back peg hops over it hole by hole. The name comes from `seat`, or from `label` for teams. `tone` is `red`, `blue`, `green`, `gold` or `muted`. `marks` draws lines before the holes named. The app places the board above the table on phones and in the side column in landscape, makes the holes as large as possible, and reads out names and points. Example: `packs/games/cribbage`.

| Zone `kind` | Display |
|---|---|
| `hand` | fan at the owner's place |
| `trick` | centre; each card lies in front of the seat in `by` |
| `row` | cards side by side. With `big: true` and no `owner` they become as large as the space allows; if the player has no hand zone, the centre then reaches down to the bottom. `keep: true` keeps the place of an empty zone |
| `stack` | pile; `cards` holds only the top card, `count` the number. On a solitaire board `badge: '5×'` replaces the number on the label |
| `grid` | fixed spots; each card has a `slot`, `cols` sets the columns, `under: true` lies below the other card of the same spot. Without an `owner` the grid fills the middle, as large as possible: `slots` is the number of spots, `lift: true` keeps room for cards with `up: true`, which stick out a little |
| `tray` | cards laid out in front of a seat (`owner`): `slots` fixed spots side by side, each card has a `slot`, `under: true` lies below and peeks out at the bottom. Small under the opponents' plates (tiny cards show just a large rank and suit), your own above your hand. Once your hand is empty it moves into its place at full size. With two players a trick lies next to the opponent's tray in landscape. Templates: `packs/games/palace`, with tricks `packs/games/offiziersskat` |
| `pairs` | centre only: cards with the same `slot` overlap with an offset, the one listed later on top, e.g. attack and defence. Other zones (the stock) stand to the left. With `drop: { card, zone: 'zone-id.2' }` on an action the card can be dragged onto spot 2. Template: `packs/games/durak` |

`owner` is the seat a zone belongs to; without it the zone lies in the centre. Cards: `{ id, face, by, slot, under, dim, mark, tone, set, turned, from }`, `face: null` is face down. `set: 1` (to 4) draws a coloured line over cards that belong together, `turned: true` lays a card crosswise under a stack, `from` names the zone a new card comes from. `mark` is a short note such as `'!'`; `mark: { rank: 'J' }` shows the letter the selected card set uses for that rank. **Never reveal the real id of a hidden card.** Use `kit.hide(count, prefix)`. In a centre `row`, `room: 13` reserves space for 13 cards, and cards with a `slot` keep that place so that gaps stay visible. A card whose `id` turns up in another zone flies there by itself. `tone` (`blue`, `green`, `gold`, `muted`) colours that note. Zones in the centre are arranged in lines and shrunk until everything fits. Optional hints: `line: 2` starts a new line in portrait if the zone before it has another number, `step: 0.6` is the distance between the cards of a `row` in card widths, `room: 4` keeps space for four cards so that nothing jumps.

### 3.5 Board for solitaire games

Solitaire games need fixed places instead of a table with opponents. `view` provides a `board`, and every zone says with `at` where it stands. See `packs/games/solitaer` and `packs/games/spider`.

```js
board: { cols: 7, wide: 10.5, dock: [8.5, 2], source: 'stock' },
zones: [
  { id: 'fC', kind: 'stack', home: true, at: [0, 0], wide: [8.5, 0], empty: { icon: 'C' }, cards: [/* top two */] },
  { id: 'waste', kind: 'row', at: [5, 0], wide: [0, 1.06, 'down'], cards: [kit.show('H7.0', { from: 'stock' })] },
  { id: 't0', kind: 'column', at: [0, 1.14], wide: [1.25, 0], empty: {}, label: { de: 'Reihe 1', en: 'Column 1' }, cards: [...] },
]
```

- `at: [x, y]`: place in card widths and heights from the top left, fractions allowed. `wide` is used in landscape.
- `board.cols` and `board.wide`: width of the board in cards, portrait and landscape. `dock: [x, width]` puts the buttons into a free corner in landscape. `source` is the zone all cards are dealt from.
- `kind: 'column'`: cards overlap downwards. Long columns are squeezed to fit.
- `row` fans to the left, or towards the third value, `'right'` or `'down'`.
- `empty`: how the empty place looks: `{}`, `{ icon: 'H' }` or `{ text: 'K' }`.
- `from` on a card: the zone it comes from when it first appears. `home: true` marks the target piles.
- `label` is not drawn, only read out.
- `level: 3`: layer of the zone. Higher layers lie on top of lower ones, like the rows of a pyramid.
- `board.pair: true`: find pairs. A tap selects a card and shows its partners, the second tap takes both. Each pair needs two actions, one from each card to the zone of the other. A card with an action without `zone` goes at once. Example: `packs/games/pyramide`.
- `board.why`: `{ 'H7.0': { de: '…', en: 'No column fits that right now' } }`, shown when someone taps a card that cannot move.
- `board.colors: true`: red and black matter. With card sets in other colours the table then explains which suits count as red.

**Moves** are actions with `card` **and** `zone`: `{ id: '3.2>5', card: 'H7.0', zone: 't5' }`. The card can be dragged there, together with everything on top of it in a column. A tap performs the first move of that card, so name the best one first. `drag: true` limits a move to dragging. Give an action with `zone` but no `card` (tapping the stock) a `title` to be read out.

**Undo** is up to you: keep a short entry per move in the state and offer an action with `quiet: true` and `undo: true` (which adds Ctrl+Z). Also offer “Give up” with `confirm`, otherwise a stuck game can never end.

**Playing alone:** with `players: [1]` there are no opponents. `winners: [0]` means won, `[]` lost. `pay` in the result says how many talers the match earns. It may also be a list with one entry per seat. High scores use the best number of points. The hint button needs an `ai` file.

### 3.6 Events

Everybody sees them, so no secrets. Speech bubbles (`say`) have room for one to four words.

```js
ctx.emit({ type: 'say', seat: 1, text: { de: 'Achtzehn', en: 'Eighteen' } });   // speech bubble
ctx.emit({ type: 'trick', seat: 2, value: 21 });                               // trick won
ctx.emit({ type: 'bonus', seat: 2, text: { de: 'Fuchs gefangen', en: 'Fox caught' }, value: 1 });
ctx.emit({ type: 'bonus', seat: 2, text: 'Pişti!', value: 10, big: true });   // the same, and the table shakes for a moment
ctx.emit({ type: 'deal' });  ctx.emit({ type: 'flip' });
```

**Sounds of your own choice:** `say` and `bonus` take a `sound`, e.g. `{ type: 'say', seat, sound: 'knock', text: { de: 'Ich klopfe!', en: 'I knock!' } }`. A sound without a bubble is `{ type: 'sound', name: 'pass' }`. Available: `knock slide pass bid announce double redouble pair close swap last done fire lie truth bust stake peg` for calls and `card draw take meld home sweep undo deal flip trick big` for cards. Drawing, playing, melding and moving cards home make their sound by themselves. You can listen to all of them in the settings. Unknown names are ignored.

### 3.7 Result

```js
{
  points: [36, 0, 0],               // per seat, added to the match (may be negative)
  winners: [0],
  feats: [["grand"], [], []],   // optional: special achievements per seat, see 3.9
  aside: [3],   // optional: sat out, neither won nor lost
  heads: [{ de: 'Du bist Vize', en: 'You finish as Vice' }],   // optional: own headline per seat
  title: { de: 'Herz gewonnen', en: 'Hearts won' },
  lines: [{ label: { de: 'Grundwert', en: 'Base value' }, value: '10' }, { label: 'with 2, game 3', value: '× 3' }],
  total: '30', totalSeat: 0,        // optional
  notes: [{ de: '…', en: '…' }],    // optional sentences below the scoring
  carry: null,                      // optional: handed to setup() of the next round
  nextDealer: 1,                    // optional
  matchOver: false,                 // optional: true ends the match early, false lets it go on even though the goal is reached
  reset: false,                     // optional, with matchOver: false: only one game of the match is over, all totals restart at zero in the next round
}
```

### 3.8 Tutorials

`"lessons": "lektionen.json"` in the manifest: guided games with a fixed deal. The book then shows a “Tutorial” button. Example with three lessons: `packs/games/schwimmen/lektionen.json`.

```json
{ "lessons": [ {
  "id": "basics", "name": { "de": "…", "en": "…" }, "summary": { "de": "…", "en": "…" }, "minutes": 3,
  "players": 3, "dealer": 2, "options": { "geberwahl": false },
  "hands": [["HK", "H7", "C9"], ["SK", "S9", "D7"], []], "rest": ["HA", "S8", "DQ"],
  "steps": [
    { "say": { "de": "Du hast 17 Punkte.", "en": "You have 17 points." }, "mark": ["hand0"] },
    { "do": "klopfen", "say": { "de": "Klopf!", "en": "Knock!" }, "no": { "any": { "de": "Klopf lieber.", "en": "Better knock." } } },
    { "then": ["schieben", "schieben"] },
    { "end": { "de": "Geschafft!", "en": "Done!" } }
  ] } ] }
```

- **Deal:** the learner always sits in seat 0. `hands` lists the cards per seat (empty list: any), `rest` the others from the start of the stock, such as the skat or the table cards. If the game draws from the end with `pop()`, use `stock`: the open card first, then the first card drawn, and so on. With several identical cards, `"HK.1"` is the second one. Requirement: `setup()` shuffles exactly once with `kit.shuffle(cards, ctx.rng)` and keeps the hands in `state.hands`. Alternatively use `deck` with the full order, or `seed`.
- **Steps** run in order:

| Step | Meaning |
| --- | --- |
| `{ say }` | explanation with “Next” |
| `{ do, say, no }` | the learner should choose this action, a list allows several. Other legal actions do not happen, the sentence from `no` appears instead (per action or `any`) |
| `{ all, say, no }` | several actions in any order, such as selecting cards |
| `{ then, say }` | moves of the other players, `say` is optional |
| `{ ask, answers }` | question with `answers`: `[{ text, right: true, say }]`, exactly one is right |
| `{ free }` | from here the learner plays alone and the AI takes the others, until the round is over |
| `{ end }` | the finish, must come last. If the round was played out, its scoring is shown as well |

- `"allow": ["sortieren"]` next to `steps`: actions that always work on the side without moving the lesson on.
- `mark` highlights cards (`"HA"`), whole zones (`"tisch"`) or players (`"sitz1"`).
- `hold: true` on a `say` stops the table before it moves on by itself, so a trick stays until it is explained. With the `id` of an `auto` step (`hold: "urteil"`) earlier steps still run and only that one waits.
- `carry` next to `steps`: what an earlier round would have passed to `setup()`, such as the ranks in President.
- Keep it short: about 170 characters per step at most, otherwise the panel covers the table on a phone. `{s1}` becomes the name of seat 1.
- `node tools/lektionen.mjs <folder> --zeigen` plays everything and prints hands and legal actions after each step. `tools/pruefen.mjs` checks the lessons too.

### 3.9 Special achievements

`feats` in the manifest names things to be proud of: `"feats": [{ "id": "grand", "name": { "de": "…", "en": "Grand master" }, "text": { "de": "…", "en": "Win a grand as the declarer." } }]`. The result of a round says who did it: `feats: [["grand"], [], []]`, one list per seat. Leave the field out if nothing happened. The condition has to follow from the state, also after loading an older saved game. One to three per game work well: one for almost everybody, one that is rare. The achievements page only counts built-in games, otherwise anyone could unlock everything with a pack of their own.

### 3.10 Real time

Some games have no turn order: whoever is faster plays first. For these, `turn` returns every seat that can do something right now, and `live(state, seat, level)` says how fast an AI of strength 1 to 4 is on this seat. `null` means the usual flow. It applies to all seats or to none, but may depend on the house rules. Templates: `packs/games/schlafmuetze` and `packs/games/speed`.

```js
live(state, seat, level) {
  if (state.turnBased) return null;
  return { key: `play${state.played[seat]}`, wait: [2600, 1700, 1000, 800][level - 1], react: 400 };
}
```

- `key`: what this AI is currently busy with. While it stays the same, its clock keeps running no matter what the others do. When it changes, the clock is set again.
- `wait`: how many milliseconds that takes on average. The times vary by themselves, as they do with people. `null` means it has nothing in mind, for example because it failed to notice something.
- `react`: reaction time. The last change of its legal actions must be at least this long ago.

If one player at a time is on turn and the others may only cut in now and then (throwing in a card, catching a mistake), `turn` keeps naming just that player, and `aside(state)` returns the other seats that can do something right now. Their actions are listed in `legal`. The table does not highlight them, since that would give their cards away. Example: `packs/games/mau-mau`.

When the clock rings, `choose()` is asked about the table as it is then. A slow game speed slows the AI down a little, a fast one never makes it faster than the game wants, so offer “speed of opponents” as a house rule. A tap on a card counts at once and means the card, not the state: build the action id from the card and look for the target in `apply`. `auto` steps stop everyone, so use them only when nobody can act. Online the server evens out differences between connections up to 250 ms; beyond that the line has a say, and your rules should admit it. Actions may carry `big: true` (large button) and `key: ' '` (shortcut on a computer). `ctx.now` and `ctx.lag` in `apply` are meant for showing reaction times.

Boards for several players: `board.plates` places the opponents' plates, zones take `size`, `deep` and `fixed`, and `choose: true` on an action makes a tap select the card first. Details are in the German version, sections 3.3 and 3.5.

### Time to think

If your game should not wait forever, `limit(state, seat)` returns the time for the move that is due, otherwise `null`: `{ ms: 30000, id: 'check', key: 'move12' }`. After `ms` milliseconds the action `id` happens by itself, so it has to be in `legal()` at that moment. As long as `key` stays the same, the same time keeps running, even while the player picks cards. It only applies to people, against the AI as well as online. Against the AI the clock rests while the menu is open. Template: `packs/games/texas-holdem`.

## 4. Opponents (`kind: "ai"`)

An opponent pack brings **characters**: name, picture, strength, lines. Without `entry` they play with the brain of the respective game. With `entry` they think for themselves. See `examples/ki-zocker/` for a complete example.

- `games`: list of game ids or `["*"]`
- `characters`: `[{ id, name, short, level: 1|2|3|4, portrait: "x.png", about, lines: { start: […], trick: […], win: […], lose: […] } }]`
- `portrait`: square PNG, 32 × 32 to 256 × 256 pixels

```js
export default (kit) => ({
  choose({ view, legal, seat, level, rng, options, game, sample }) {
    return legal[rng.int(legal.length)].id;   // must be the id of a legal action
  },
});
```

`view` and `legal` are exactly what a human in that seat sees. `sample()` returns a full state in which everything hidden is **randomly redistributed**; use `game.legal`, `game.apply` and `game.result` to look ahead. Take at most about 600 ms per move, even on an older phone: measure time with `performance.now()` instead of running a fixed number of simulations. `level: 4` (“pro”) is handled by the table: your brain suggests a move at level 3, then every possible move is played out to the end of the round in many imagined deals, with everybody continuing on your level 2. To do it yourself, add `top: 4` next to `choose`; `ms` says how long the move may take, and `kit.foresee(input, { base, ids, policy, value, ms })` gives you the same look-ahead. Errors or invalid answers are replaced by a fallback move. If your code stops answering altogether, the general AI takes over after a few seconds.

## 5. Card sets (`kind: "cards"`)

- `size`: `{ "w": 60, "h": 84 }`, size of **one** card in the image, recommended ratio 5 : 7
- `back`: image of the back
- `sheet`: `{ "image": "karten.png", "columns": 13, "order": ["C2", …, "X2"] }`, one image with all cards, no gaps, row by row; or `faces`: `{ "CA": "ace-of-clubs.png", … }`
- `pixelated: true`: enlarge without smoothing
- `large: true`: the corner values are already printed large; otherwise solitaire boards add their own larger corner value on small cards
- `corner: { "rank": [2, 3.6, 22.6, 21.6], "suit": [4.4, 27, 18, 12.8] }`: where rank and suit are printed in the top left corner, as x, y, width and height in percent of the card. Tight columns then show exactly these signs, enlarged and side by side, instead of adding their own
- if you have one set with B D K and the same with J Q K, call them `name` and `name-int`. The app switches between them with the language
- `colors: { "C": "#1f7a46", … }`: colour of those corner values if your set does not use red and black
- `names` (optional): other suit or rank names, e.g. for German decks
- `letters` (optional): letters in the corners of the images, `{ "J": "J", "Q": "Q", "K": "K" }`

If a set lacks a card a game needs, the app shows the standard one.

## 6. Coin sets (`kind: "coins"`)

- `coins`: `[{ "value": 1, "image": "1.png" }, { "value": 5, "image": "5.png" }]`; a coin worth 1 is required
- `currency`: name of the currency per language
- square PNGs with a transparent background, all the same size

Coins are pure play money. Packs that involve real money are not allowed.
