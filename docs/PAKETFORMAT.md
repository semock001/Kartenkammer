# Paketformat

*English version: [PACK-FORMAT.en.md](PACK-FORMAT.en.md)*

Alles, was man in der Kartenkammer spielt, ist ein **Paket**: jedes Spiel, jedes Kartenset, jedes Münzset und jede Gegner-KI. Die mitgelieferten Spiele benutzen genau dasselbe Format wie deine eigenen. Du kannst also jedes Paket unter `packs/` als Vorlage nehmen.

Ein Paket ist ein Ordner mit einer Datei `paket.json` und den Dateien, die darin genannt werden. Zum Weitergeben packst du den Ordner als ZIP. Importiert wird in der App unter **Werkstatt → Importieren** (ZIP auswählen oder Adresse eingeben).

```
mein-spiel/
  paket.json        Beschreibung (Pflicht)
  game.js           Regeln
  regeln.de.md      Klappentext im Buch
  regeln.en.md
```

| Art (`kind`) | Was es ist | Braucht Programmcode? |
|---|---|---|
| `game` | ein Kartenspiel | ja, eine JavaScript-Datei |
| `ai` | Gegner mit Namen, Bild und auf Wunsch eigenem Kopf | nur für einen eigenen Kopf |
| `cards` | ein Kartenset | nein, nur Bilder |
| `coins` | ein Münzset | nein, nur Bilder |

**Prüfen:** `node tools/pruefen.mjs pfad/zum/paket` prüft die Beschreibung, spielt bei Spielen hunderte zufällige Runden durch und nennt Fehler im Klartext. Mit `--ki` treten zusätzlich die Spielstärken gegeneinander an. Dafür brauchst du Node.js ab Version 22 und eine Kopie dieses Projekts. Ohne beides prüft die App beim Import das Nötigste: Beschreibung, Dateien und ein paar Züge.

**Grenzen:** Ein ZIP darf 24 MB groß sein. Bilder sind PNG, JPG, WebP oder GIF.

**Sicherheit:** Code aus importierten Paketen läuft abgeschottet: ohne Netz, ohne Zugriff auf die Seite, auf gespeicherte Daten oder andere Pakete. Hängt er in einer Endlosschleife, beendet ihn die App. Importierte Spiele gibt es nur auf dem eigenen Gerät. Online spielbar wird ein Spiel, wenn der Betreiber des Servers es dort in den Ordner `packs/games` legt.

---

## 1. Gemeinsame Felder

```json
{
  "format": "kartenkammer/paket@1",
  "kind": "game",
  "id": "mau-mau",
  "version": "1.0.0",
  "name": { "de": "Mau-Mau", "en": "Mau-Mau" },
  "author": "dein Name",
  "license": "CC0-1.0"
}
```

- `id`: 2–40 Zeichen aus Kleinbuchstaben, Ziffern und Bindestrichen. Steht dein Spiel schon ausgegraut im Regal, nimm dessen `id` aus `catalog/games.json`. Dann füllt dein Paket dieses Buch.
- **Texte** sind überall entweder ein String oder ein Objekt je Sprache: `{ "de": "…", "en": "…" }`.
- **Dateinamen** sind relativ zum Paketordner: Buchstaben, Ziffern, `_ . - /`.

---

## 2. Karten

Eine Karte ist ein kurzer Text: `Blatt.Exemplar`.

- Blatt = Farbe + Rang. Farben: `C` Kreuz, `S` Pik, `H` Herz, `D` Karo. Ränge: `2 3 4 5 6 7 8 9 T J Q K A` (`T` ist die Zehn).
- Joker heißen `X1`, `X2`.
- **Tarockblatt:** Mit `"tarock": true` im `deck` kommen die Trümpfe `T1` bis `T21` und der Sküs (Excuse) `T0` dazu, der Reiter hat den Rang `N`. `kit.tarock(id)` nennt die Nummer. Dazu gehört ein Kartenset, das diese Blätter hat (`"only": "tarockblatt"`).
- **Blätter einzeln:** Sind die Ränge je Farbe verschieden, nennt `faces` im `deck` jedes Blatt und ersetzt `suits` und `ranks`: `"deck": { "faces": ["C7", "C8", …, "HA"], "tarock": true, "copies": 1, "jokers": 0 }`. Vorlage: `packs/games/tarock`.
- Exemplar zählt gleiche Karten durch: Im Doppelkopf gibt es `CQ.0` und `CQ.1`.

Kartensets liefern Bilder je **Blatt**. Ein deutsches Blatt benutzt dieselben Kürzel: `C` Eichel, `S` Grün, `H` Rot, `D` Schellen, `Q` Ober, `J` Unter.

---

## 3. Spiele (`kind: "game"`)

### 3.1 paket.json

```json
{
  "format": "kartenkammer/paket@1",
  "kind": "game",
  "id": "offiziersskat",
  "version": "1.0.0",
  "name": { "de": "Bauernskat", "en": "Officers' Skat" },
  "author": "semock001",
  "license": "AGPL-3.0-only",
  "entry": "game.js",
  "ai": "ai.js",
  "players": [2],
  "deck": { "suits": ["C","S","H","D"], "ranks": ["7","8","9","T","J","Q","K","A"], "copies": 1, "jokers": 0 },
  "difficulty": 2,
  "minutes": 8,
  "category": "stich",
  "summary": { "de": "Ein Satz, der Lust macht.", "en": "One inviting sentence." },
  "rules": { "de": "regeln.de.md", "en": "regeln.en.md" },
  "rounds": { "default": 2, "choices": [2, 4, 8] },
  "unit": { "de": "Punkte", "en": "points" },
  "options": [
    { "id": "kontra", "type": "toggle", "default": true, "label": { "de": "Kontra und Re", "en": "Double and redouble" }, "help": { "de": "…", "en": "…" } },
    { "id": "wertung", "type": "choice", "default": "skat", "label": { "de": "Abrechnung", "en": "Scoring" },
      "choices": [ { "value": "skat", "label": { "de": "Skatwerte", "en": "Skat values" } }, { "value": "einfach", "label": { "de": "Einfach", "en": "Simple" } } ] }
  ],
  "phrases": [ { "id": "stark", "text": { "de": "Starkes Blatt!", "en": "Strong hand!" } } ]
}
```

- `players`: `{ "min": 2, "max": 5 }` oder eine Liste erlaubter Zahlen. `"usual": 4` (in den Klammern oder bei einer Liste daneben) nennt die übliche Zahl, mit der der Startdialog beginnt.
- `difficulty`: 1 (sofort spielbar) bis 5 (jahrelanges Lernen).
- `category`: `stich`, `ablegen`, `sammeln`, `casino`, `familie` oder `patience`.
- `rounds`: Wie viele Runden eine Partie hat. Ohne Angabe eine. Endet deine Partie nach einer eigenen Regel (drei Leben, bis einer übrig ist), gib hier reichlich Runden an und beende sie im Ergebnis mit `matchOver: true`. Mit `"perPlayer": true` gelten die Zahlen je Sitz: 1 heißt, dass jeder einmal gibt.
- `options`: Hausregeln. `type` ist `toggle` (an oder aus), `choice` (eine von mehreren) oder `number` mit `min` und `max`, wobei 0 „nichts eingetragen“ heißt. `group` setzt eine Überschrift darüber (gleiche Texte hintereinander gehören zusammen). `needs` nennt die Voraussetzung: `"needs": { "klopfen": true }` oder mit mehreren erlaubten Werten `{ "wertung": ["seeger", "klassisch"] }`. Eine Liste solcher Angaben heißt: Eine davon genügt. Ohne sie ist die Regel ausgeblendet und steht auf der Vorgabe. Mit `"main": true` ist sie keine Hausregel, sondern die Hauptauswahl (z. B. die Spielart): Sie steht im Startdialog ganz oben, zählt nicht als „geändert“ und erscheint unter dem Namen am Tisch. Mit `"once": true` gilt die Einstellung nur für eine Partie und nie in gewerteten Partien, z. B. eine Spielnummer, die vorher jeder nachsehen könnte.
- Eine Auswahl in `choices` darf `"players": [2]` tragen: Diese Spielart geht nur mit so vielen Leuten. Der Startdialog bietet dann nur passende Spielerzahlen an, der Server lehnt andere ab. Kommt dein Spiel trotzdem mit einer anderen Zahl in `setup()` an (z. B. bei der Prüfung mit den Vorgaben), soll es auf eine passende Spielart ausweichen. Vorlage: `packs/games/whist`.
- `goal`: Gespielt wird bis zu einem Punktestand statt über feste Runden. Hier steht die `id` einer `choice`-Option, deren Werte die Punktziele sind, z. B. `"goal": "ziel"` mit 50, 100 und 200. Die Partie endet, sobald einer allein vorn liegt und das Ziel erreicht hat. Solange ein Ziel gilt, spielen feste Runden keine Rolle. Soll beides gehen, gib der Option den Wert 0 für „feste Rundenzahl“, sonst setz `rounds` auf `{ "default": 99 }`. Gilt die Ziel-Option in einer Spielart nicht (`needs`), entscheidet die Rundenzahl. Hat niemand Pluspunkte, endet die Partie, sobald jemand so weit im Minus ist. Vorlagen: `packs/games/schnapsen`, `packs/games/gin-rummy`.
- `teams`: feste Teams je Spielerzahl, z. B. `"teams": { "4": 2 }`: Zu viert spielen Sitz 0 und 2 gegen 1 und 3. `ctx.teams` nennt das Team je Sitz. Beide Partner bekommen dieselben Punkte. Vorlage: `packs/games/canasta`. Hängt es von einer Option ab, ob in Teams gespielt wird, steht dort eine Liste, und die erste passende Angabe gilt: `[{ "needs": { "partner": "einzeln" } }, { "4": 2 }]`. `needs` arbeitet wie bei den Optionen.
- `foul`: Was ein falscher Zug mit der Spielhilfe „Foul“ kostet, siehe 3.8. `{ "text": { "de": "…", "en": "…" }, "points": 25 }`, `points` ist optional.
- Hat jede Spielart eigene Punktziele, steht unter `goal` eine Liste, und die erste Option, die gerade gilt (`needs`), zählt: `"goal": ["ziel", "zielbauern"]`. Vorlage: `packs/games/schnapsen`.
- `lessons`: Datei mit geführten Lernpartien, siehe 3.9.
- `feats`: besondere Leistungen, für die es ein Siegel gibt, siehe 3.10.
- `penalty`: `true` heißt Strafpunkte, also gewinnt, wer am wenigsten hat. Gib `points` dann negativ an (−13 statt 13). Der Tisch zeigt sie ohne Minus, und mit `goal` ist Schluss, sobald jemand so viele Strafpunkte hat. Vorlage: `packs/games/hearts`.
- `unit`: was gezählt wird (Punkte, Münzen, Leben). Steht in der Abrechnung über dem Gesamtstand.
- `cards`: Kartenbild, das zu diesem Spiel gehört, z. B. `{ "prefer": "deutsches-blatt", "names": { "S": { "de": "Gras", "en": "Leaves" } } }`. Gilt, solange der Spieler selbst kein Kartenset gewählt hat. `names` ersetzt einzelne Namen, wenn ein deutsches Blatt auf dem Tisch liegt.
  Hat das Spiel ein ganz eigenes Blatt (Quartett), nenne es mit `"only": "paket-id"`. Dann gilt immer dieses Kartenset. Das Set selbst bekommt `"for": "spiel-id"` (oder eine Liste), damit es nicht in der Auswahl steht, und mit `titles` eigene Kartennamen: `{ "C7": { "de": "Kellergeist", "en": "Cellar ghost" } }`.
  Teilen sich mehrere Spiele ein Kartenset und nennen dieselben Karten verschieden, gibt ein Spiel in `cards.titles` seine eigenen Namen an: `{ "only": "tarockblatt", "titles": { "T0": { "de": "Excuse", "en": "Excuse" } } }`. Sie gehen den Namen des Kartensets vor, beim Vorlesen und in der Abrechnung. Vorlage: `packs/games/tarot`.
- `phrases`: zusätzliche fertige Sätze für den Chat (optional).
- `ai`: eigener KI-Kopf für dieses Spiel (optional, siehe Abschnitt 4). Ohne ihn spielt die allgemeine KI, wenn dein Spiel `determinize` anbietet.

### 3.2 game.js

Die Datei exportiert eine Funktion. Sie bekommt den Werkzeugkasten `kit` und gibt das Spiel zurück. **Keine `import`-Zeilen.**

```js
export default (kit) => ({
  setup(ctx) { return { /* Zustand */ }; },
  turn(state) { return 0; },
  auto(state) { return null; },
  legal(state, seat) { return []; },
  apply(state, seat, actionId, ctx) { /* Zustand ändern */ },
  view(state, seat) { return { /* was dieser Sitz sieht */ }; },
  result(state) { return null; },
  determinize(state, seat, rng) { return kit.clone(state); },
});
```

Der **Zustand** ist ein gewöhnliches Objekt, das sich als JSON speichern lässt (keine Klassen, Funktionen, Maps, `undefined`). Dadurch funktionieren Speichern, Fortsetzen und Online-Spiel von selbst. Sitze sind Zahlen ab 0, im Uhrzeigersinn.

| Funktion | Aufgabe |
|---|---|
| `setup(ctx)` | Neue Runde geben. `ctx`: `players`, `options`, `dealer`, `round`, `rounds`, `goal`, `totals` (Punkte bisher), `carry`, `rng`, `manifest`, `emit(event)`. |
| `turn(state)` | Sitz am Zug, eine Liste von Sitzen (alle dürfen gleichzeitig, z. B. beim Tauschen) oder `null`, wenn gerade nur ein `auto`-Schritt läuft. |
| `auto(state)` | `null` oder `{ id, delay }`: ein Schritt, den der Tisch nach `delay` Millisekunden selbst ausführt (Stich einsammeln, Karten aufdecken). Das Tempo aus den Einstellungen wird darauf angerechnet. Solange einer ansteht, kann niemand ziehen. |
| `legal(state, seat)` | **Alle** erlaubten Aktionen dieses Sitzes. Darf auch außerhalb des eigenen Zugs etwas liefern (z. B. Ansagen). |
| `apply(state, seat, actionId, ctx)` | Führt eine Aktion aus und ändert `state` direkt. Bei `auto`-Schritten ist `seat` gleich `null`. Nur Aktionen aus `legal` kommen hier an. `ctx` enthält hier nur `rng`, `emit`, `options`, `manifest` `time` (so lange läuft die Runde schon, in ms und ohne Pausen) und für die Anzeige von Reaktionszeiten `now` (Uhrzeit in ms) und `lag` (so viel davon hat online die Leitung gebraucht). Was du sonst aus `setup` brauchst (Spielerzahl, Geber), legst du im Zustand ab. |
| `view(state, seat)` | Was der Sitz sieht. `-1` ist ein Zuschauer. **Hier entscheidet sich, was geheim bleibt.** |
| `result(state)` | `null`, solange die Runde läuft, sonst das Ergebnis. |
| `determinize(state, seat, rng)` | Kopie des Zustands, in der alles, was `seat` nicht wissen kann, neu gemischt ist. Optional, aber nötig für starke KI. Die Prüfung kontrolliert: `view(determinize(s, seat), seat)` ist gleich `view(s, seat)`. |

Optional ist `live(state, seat, level)` für Spiele, in denen alle gleichzeitig handeln, dazu `aside(state)` für Zwischenrufe, siehe 3.11.

Optional ist auch `limit(state, seat)` für eine Bedenkzeit, siehe 3.12.

Hängt die Zahl der Runden von Hausregeln oder der Spielerzahl ab, nennt sie `rounds({ players, options })`. Sie geht vor die Angabe im Manifest, dort steht dann `"rounds": { "default": 99 }`. Der Tisch zeigt „Runde 3 von 13“ und beendet die Partie von selbst. Vorlage: `packs/games/oh-hell`.

Optional ist außerdem `explain(state, seat, actionId)`: ein halber Satz, der den Tipp-Knopf begründet, z. B. `{ de: 'damit holst du 21 Augen', en: 'this wins 21 card points' }`.

Zufall kommt immer aus `ctx.rng` (nie `Math.random`): `rng()` 0 bis 1, `rng.int(n)`, `rng.pick(liste)`.

**`kit`:** `buildDeck(deck)`, `shuffle(karten, rng)`, `face(id)`, `suit(id)`, `rank(id)`, `eyes(id)` (Augen nach deutscher Zählung), `tarock(id)`, `cardName(id)`, `show(id, extra)`, `hide(anzahl, prefix)`, `trickWinner(karten, stärke, späterGewinnt)`, `clone(x)`, `sum(liste, fn)`, `SUITS`, `RANKS`, `SUIT_NAMES`, `RANK_NAMES`, `makeRng(seed)`, `t(text, sprache)`.

### 3.3 Aktionen

```js
{ id: 'play:CQ.0', card: 'CQ.0' }                              // Karte antippen oder ziehen
{ id: 'bid:18', label: { de: '18', en: '18' }, tone: 'gold' }  // Knopf
{ id: 'suit:H', label: { de: 'Herz', en: 'Hearts' }, icon: 'H', group: { de: 'Trumpf wählen', en: 'Choose trumps' } }
```

- `id`: eindeutig, frei wählbar, höchstens 60 Zeichen.
- `card`: Die Karte wird anklickbar.
- `label`: Beschriftung. Aktionen ohne `card` erscheinen als Knopf.
- `icon`: Farbsymbol `C S H D`, `G` (Grand) oder `N` (Null). Beim deutschen Blatt wird der Farbname im `label` mit übersetzt. Eine Zahl dahinter („Herz 140“) bleibt stehen.
- `tone`: `gold` (Hauptaktion), `red`, `blue`, `green`, `muted` (Passen, Weiter).
- `group`: Überschrift über zusammengehörigen Knöpfen.
- `selected`: `true` oder `false` macht aus der Aktion einen Schalter (Knopf an/aus, Karte gewählt/nicht gewählt). Er reagiert auf den ersten Tipp.
- `quiet: true`: Nebensache, die man auch lassen kann (z. B. eine Ansage). Der Knopf erscheint kleiner am Rand.
- `confirm`: Rückfrage vor endgültigen Aktionen, z. B. `{ de: 'Die Partie zählt dann als verloren.', en: '…' }`.
- `zone: 'zonen-id'`: Diese Zone in der Mitte wird antippbar, z. B. um gewählte Karten an eine ausgelegte Reihe anzulegen. Ohne `label` gibt es dafür keinen Knopf.
- `scale: 'raise'` und `value: 40`: Viele Knöpfe derselben Art mit Zahlen (Erhöhen auf 20, 30, 40 …) werden zu einem Schieber mit − und +. Jede Stufe bleibt eine eigene Aktion mit eigenem `label`. `start: true` nennt die Stufe, auf der er anfängt, `mark: { de: 'Topf', en: 'Pot' }` gibt ihr einen Knopf zum Springen. Höchstens etwa 40 Stufen.
- `assist: true`: Der Knopf nimmt dem Spieler Arbeit ab („Fertige wählen“). Ohne Spielhilfe fehlt er.
- `plain: true`: das Gegenstück. Der Knopf steht nur ohne Spielhilfe da, z. B. damit bei einer Auswahl auch die erlaubten Antworten neben den falschen aus `tempting()` stehen.
- `cell: [zeile, spalte]`: Die Aktion ist ein Feld in einem Raster statt eines Knopfs, z. B. im Bietkasten beim Bridge. Dazu gehört `box` in der Ansicht (Abschnitt 3.4).
- `info`: Text, der erklärt, was die Aktion bedeutet. Der erste Tipp zeigt ihn, erst der zweite führt sie aus. Felder in einem Raster brauchen immer zwei Tipps, auch ohne `info`.
- `pace`: wie lange eine KI vor dieser Aktion zögert. 1 ist normal, 0.2 passt für ein bloßes „Weiter“, 2 für etwas, das alle lesen sollen. Für Menschen ändert sich nichts. Unsichtbare Zwischenschritte (Karten an- und abwählen) laufen von selbst schnell durch.
- `big: true`: ein besonders großer Knopf, den man blind trifft. Vorlage: `packs/games/schlafmuetze`. An einer Aktion mit `zone` leuchtet dafür die Zone auf dem Brett.
- `key: ' '`: Diese Taste löst die Aktion am Rechner aus, z. B. die Leertaste oder `'1'`.
- `tap: 'one'`: Ein Tipp auf die Karte genügt, auch wenn am Handy „zweimal tippen“ eingestellt ist. Für große Karten, bei denen man sich nicht vertippt, z. B. zum Umdrehen.
- `card` **und** `label` zusammen: Die Karte ist antippbar und es gibt einen Knopf (z. B. Ziehstapel: `card: '?stock0'`).

**Mehrere gleiche Karten auf einmal** (Paare, Drillinge): Gib der Aktion neben `card` die Liste `cards` mit allen Karten, die mitgehen, und einen `label` mit `hidden: true`. Die Karten heben sich dann gemeinsam. Gibt es zu einer Karte mehrere solche Aktionen, wählt der erste Tipp sie aus, die Knöpfe erscheinen, und ein zweiter Tipp führt die erste Aktion aus. Vorlage: `packs/games/praesident`.

Mehrere Karten auswählen löst man mit einzelnen Aktionen, die an- und abwählen, plus einem Knopf zum Bestätigen. Zwei Karten tauschen geht genauso: erst die eigene Karte wählen (`selected`), dann die Karte in der Mitte antippen.

### 3.4 Ansicht

```js
{
  phase: 'play',
  prompt: { de: 'Du bist dran: Herz bedienen', en: 'Your turn: follow hearts' },
  tip: { de: 'Bedienen heißt: dieselbe Farbe legen.', en: 'You must follow suit.' },   // Einsteigerhilfe, abschaltbar
  seats: [
    { cards: 10, tricks: 2, points: 34, badges: [{ text: { de: 'Solo', en: 'Solo' }, tone: 'gold' }] },
    …
  ],
  zones: [
    { id: 'hand0', kind: 'hand', owner: 0, cards: [kit.show('CQ.0'), …] },
    { id: 'hand1', kind: 'hand', owner: 1, cards: kit.hide(10, 'h1-') },
    { id: 'trick', kind: 'trick', cards: [kit.show('HA.0', { by: 2 })] },
  ],
  facts: [{ label: { de: 'Trumpf', en: 'Trumps' }, value: { de: 'Herz', en: 'Hearts' }, icon: 'H' }],
  score: { left: 10, right: 3, op: '×', total: 30, leftLabel: {…}, rightLabel: {…} },
  meters: [{ label: {…}, value: 34, max: 120, goal: 61, seat: 0 }],
  lastTrick: { winner: 2, cards: [kit.show('HA.0', { by: 2 }), …] },
}
```

`pot: 120` zeigt einen Topf mit Münzen in der Mitte, `seats[i].bet: 20` Münzen vor einem Sitz (Einsatz in dieser Runde).

In `seats` gibt es außerdem `coins: 12`: zeigt Einsatz oder Guthaben des Sitzes mit einer Münze aus dem gewählten Münzset. Ein Abzeichen in `badges` darf neben `text` und `tone` ein `icon` haben (`C S H D G N`).

**Uhr:** Ein Eintrag in `facts` mit `clock: true` statt `value` zeigt, wie lange die Runde schon dauert, und läuft von selbst weiter: `{ label: { de: 'Zeit', en: 'Time' }, clock: true }`. Beim Rechnen nimmst du `ctx.time` aus `apply` (Millisekunden) und merkst es dir im Zustand. Gegen die KI und allein steht die Uhr, solange das Menü offen ist oder das Handy schläft. Online läuft sie weiter. In Tutorials vergeht keine Zeit. Vorlage: `packs/games/solitaer`.

In `lastTrick` darf `label` stehen (Text über den Karten) und an jeder Karte `note` (Text darunter, z. B. der verglichene Wert). Mit `quiet: true` fliegen die Karten nur zu `winner`, der Knopf „Stich“ fehlt. `big: true` an der eigenen Handzone zeigt ein oder zwei Karten groß.

`sweep: true` an der eigenen Handzone: Wer mit dem Finger oder der Maus quer über mehrere Karten wischt, wählt sie alle auf einmal, und noch einmal gewischt wieder ab. Es gilt für Karten, deren Aktion `selected` hat. Dein Spiel merkt davon nichts, es bekommt jede Karte als gewöhnliches Antippen nacheinander. Vorlage: `packs/games/dou-dizhu`.

`why: { 'HA.0': { de: 'Gerade genommen …', en: '…' } }` erklärt, warum eine Handkarte gerade nicht geht, sobald jemand sie antippt.

**Raster:** `box` ordnet Aktionen mit `cell` in Zeilen und Spalten. Felder ohne Aktion bleiben lesbar, sind aber gesperrt. Zeilennamen bis zwei Zeichen stehen mit im Feld, längere links davor. Im flachen Querformat tauscht der Tisch Zeilen und Spalten. Falsche Felder für die Spielhilfe „Aus“ meldest du mit `tempting()`, ebenfalls mit `cell`. Vorlage: `packs/games/bridge`.

```js
box: { label: { de: 'Bietkasten', en: 'Bidding box' }, rows: [{ label: '1' }, { label: '2' }], cols: [{ label: { de: 'Treff', en: 'clubs' }, icon: 'C' }, { label: { de: 'Ohne Trumpf', en: 'no trump' }, short: { de: 'OT', en: 'NT' } }] }
```

**Setzfelder:** `fields` legt feste Felder auf das Tuch, auf die man Münzen setzt. Eine Aktion mit `field: 'punto'` gehört zu dem Feld mit dieser `id`: Ein Tipp gilt sofort, auch mehrmals schnell hintereinander. Felder ohne Aktion bleiben lesbar, sind aber gesperrt. `stake` zeigt die eigenen Münzen darauf, `hit: true` hebt hervor, was gewonnen hat. Die erste Zeile ist groß, alle weiteren sind Nebenwetten. `coin: 20` an einer Aktion malt eine Münze auf den Knopf. Solche Knöpfe (Jetons wählen, mit `selected`) stehen über den Feldern, die übrigen darunter. Vorlage: `packs/games/baccarat`.

```js
fields: { label: { de: 'Setzfelder', en: 'Betting layout' }, rows: [[{ id: 'punto', label: 'Punto', note: '1:1', tone: 'blue', stake: 40, hit: true }, { id: 'banco', label: 'Banco', note: '1:1', tone: 'red' }], [{ id: 'ppaar', label: { de: 'Punto-Paar', en: 'Punto pair' }, note: '11:1' }]] }
```

**Letzte Ergebnisse:** `beads` zeigt sie als Reihe von Perlen, das neueste rechts. `row` ist ein Text mit einem Zeichen je Ergebnis, `kinds` erklärt jedes Zeichen. Ein Tipp öffnet alle mit Anzahl und dem Satz aus `note`.

```js
beads: { label: { de: 'Letzte Ergebnisse', en: 'Latest results' }, row: 'PBBG', kinds: { P: { text: 'P', tone: 'blue', name: 'Punto' }, B: { text: 'B', tone: 'red', name: 'Banco' }, G: { text: { de: 'G', en: 'T' }, tone: 'green', name: { de: 'Gleichstand', en: 'Tie' } } }, note: { de: '…', en: '…' } }
```

**Verlauf:** `log` zeigt, wer der Reihe nach was gesagt hat, eine Spalte je Sitz. Mit `live: true` liegt die Tafel auf dem Tisch. Ein Tipp öffnet die Liste mit allen Erklärungen (`info`). Später kommt man über einen Eintrag in `facts` mit `log: true` wieder hin.

```js
log: { title: { de: 'Reizung', en: 'The bidding' }, first: 2, live: true, cells: [{ seat: 2, text: '1', icon: 'S', name: { de: '1 Pik', en: '1 spade' }, info: { de: '12 bis 21 Punkte …', en: '…' } }, { seat: 3, text: { de: 'Passe', en: 'Pass' }, short: 'P', tone: 'muted' }] }
```

**Übersicht statt Verlauf:** Ist nicht die Reihenfolge wichtig, sondern wer was hat, nenne zusätzlich `log.grid`. Dann liegt auf dem Tisch eine Tabelle mit einer Zeile je Sache und einer Spalte je Sitz, und was sonst in der Mitte liegt, rückt darunter. Der Verlauf aus `cells` steht weiter hinter dem Tipp. `cells` in einer Zeile gilt nach Sitznummern, `tone` ist `gold` (zählt), `blue`, `red` oder `muted`, ohne Angabe hell. Vorlage: `packs/games/piquet`.

```js
log: { …, grid: { rows: [{ label: { de: 'Punkt', en: 'Point' }, cells: [{ text: '5 (49)', icon: 'H', tone: 'gold' }, { text: { de: 'weniger', en: 'less' }, tone: 'muted' }] }] } }
```

`round: { de: 'Austeilung 2 von 4', en: 'Deal 2 of 4' }` ersetzt die Angabe „Runde 2 von 99“ oben am Tisch, wenn dein Spiel die Länge der Partie selbst bestimmt.

`seats[i].on: true` hebt ein Schild hervor, obwohl ein anderer für diesen Sitz spielt (der Dummy beim Bridge).

**Punktebrett:** `track` zeigt den Spielstand auf einem Holzbrett mit Löchern, auf dem jede Seite zwei Stifte hat (Cribbage). Es passt zu jedem Wettlauf bis zu einem festen Ziel.

```js
track: {
  goal: 121,                                                        // Loch, an dem Schluss ist
  pegs: [{ seat: 0, at: 57, back: 49, tone: 'red' }, { seat: 1, at: 63, back: 63, label: { de: 'Die anderen', en: 'The others' } }],
  marks: [{ at: 91, text: { de: 'Skunk-Linie', en: 'Skunk line' } }],
}
```

- `pegs`: ein Eintrag je Spieler oder Team, höchstens fünf. `at` ist der vordere Stift, `back` der hintere, also der Stand vor den letzten Punkten. Steigt `at` und steht `back` da, wo vorher `at` stand, springt der hintere Stift Loch für Loch über den vorderen. Ohne `back` stehen beide zusammen.
- Den Namen nimmt der Tisch von `seat`. `label` ersetzt ihn, z. B. für Teams. `tone` ist `red`, `blue`, `green`, `gold` oder `muted`.
- `marks` (optional): Striche vor dem genannten Loch.
- Die App legt das Brett am Handy über den Tisch, im Breitformat in die Seitenspalte, und verteilt die Löcher so auf Reihen, dass sie möglichst groß sind. Am besten geht `goal - 1` durch 30 teilbar auf. Vorgelesen werden Ziel, Namen und Punkte. Vorlage: `packs/games/cribbage`.

`counts: true` schreibt den Gegnern immer dazu, wie viele Karten sie noch haben. Sonst geschieht das nur an vollen Tischen.

`idle: true` heißt: Dieser Sitz hat in der laufenden Runde nichts mehr zu tun (ausgeschieden, setzt aus). Gegen die KI bekommt er dann einen Knopf zum Vorspulen. `idle: 'turn'` ist die kleine Form davon: Gerade spielen nur andere. Vorgespult wird, bis man wieder dran ist oder `idle` verschwindet, z. B. weil man etwas gefragt wird. `idle: 'over'` heißt: für die ganze Partie fertig, dann gibt es zusätzlich „Zur Abrechnung“.

Das Schild „Geber“ setzt die App selbst. Gibt in deinem Spiel jemand anders, nenne den Sitz in `dealer`, oder lass das Schild mit `dealer: null` weg.

`down: 7` zählt im Zwischenstand herunter: Alle beginnen bei 7, und wer null erreicht, hat gewonnen. Die Punkte im Ergebnis bleiben positiv, nur die Anzeige ändert sich. Vorlage: `packs/games/schnapsen`.

Pflicht sind `phase`, `prompt`, `seats` und `zones`. Der Rest ist optional. Dein Spiel kennt keine Spielernamen. Schreib in Texten `{s2}`, dann setzt die App den Namen von Sitz 2 ein (`"{s2} ist dran"`). Mit `{ label, seat: 2 }` zeigt ein Eintrag in `facts` den Namen des Sitzes statt eines Werts.

**Zonen**

| `kind` | Darstellung |
|---|---|
| `hand` | Fächer am Platz des Besitzers |
| `trick` | Mitte; jede Karte liegt vor dem Sitz in `by` |
| `row` | Karten nebeneinander (ausgelegte Reihen, offener Skat) |
| `stack` | Stapel; `cards` enthält nur die oberste Karte, `count` die Anzahl. Auf dem Patience-Brett ersetzt `badge: '5×'` die Zahl auf dem Schild |
| `grid` | feste Plätze; jede Karte hat `slot`, `cols` legt die Spalten fest, `under: true` heißt: liegt unter der anderen Karte desselben Platzes. Ohne `owner` füllt das Gitter die Mitte, siehe unten |
| `tray` | Auslage vor einem Sitz (`owner`): `slots` feste Plätze nebeneinander, jede Karte hat `slot`, `under: true` liegt darunter und schaut unten hervor. Beim Gegner klein unter Schild und Fächer (winzige Karten zeigen nur Wert und Farbe, groß), die eigene über der Hand. Ist die eigene Hand leer, rückt sie groß an deren Platz. Gibt es zu zweit auch einen Stich, liegt er im Breitformat neben der Auslage des Gegners. Vorlagen: `packs/games/palace`, neben einem Stich `packs/games/offiziersskat` und `packs/games/hearts` |
| `pairs` | nur in der Mitte: Karten mit demselben `slot` liegen versetzt übereinander, die später genannte oben, z. B. Angriff und Abwehr. Die übrigen Zonen (Stapel) stehen links daneben. Mit `drop: { card, zone: 'zonen-id.2' }` an einer Aktion lässt sich die Karte genau auf Platz 2 ziehen. Vorlage: `packs/games/durak` |

- `owner`: Sitz, dem die Zone gehört. Ohne `owner` liegt sie in der Mitte.
- `label`: kurzer Name.
- `step: 0.33` an der eigenen Hand: So viel muss von jeder Karte mindestens zu sehen sein, in Kartenbreiten. Passt das nicht, stehen die Karten in zwei oder drei Zeilen, umbrochen möglichst zwischen zwei Farben. Gut für sehr viele Handkarten und für Trümpfe mit zweistelligen Nummern. Ohne `step` gibt es ab etwa 14 Karten am Handy zwei gleich lange Zeilen. Vorlage: `packs/games/tarot`.
- `open: true` an der Hand eines Mitspielers: Sie liegt offen für alle da, etwa der Dummy beim Bridge. Der Tisch zeigt sie so breit wie möglich, und jeder Sitz darf Aktionen mit `card` auf diese Karten haben.
- `band: { id: 't0', mine: true, label: {…} }`: Auslagen je Team. Zonen mit derselben `id` stehen zusammen als Spalten, in denen die Karten nach unten überlappen, die eigenen unten, die der Gegner oben (im Breitformat links und rechts). Zonen ohne `band` (Stapel, Ablage) liegen dazwischen. Mehrere gegnerische Teams teilen sich deren Platz. Wird es eng, rücken die Karten zusammen, und die vorderste zeigt ihren Wert groß. Anzahl (`count`) und Schildchen (`mark`) wachsen mit. Vorlage: `packs/games/canasta`. Mit `fan: true` in `band` liegt jede Zone als kleiner Fächer da, ihr `label` steht darunter, z. B. „Familie 150“. Wird es sehr eng, fallen diese Namen weg. Vorlage: `packs/games/binokel`.
- Viele Zonen in der Mitte (ausgelegte Reihen) ordnet die App selbst zeilenweise an und verkleinert sie, bis alles passt. Drei Angaben an einer Zone helfen dabei, sie sind alle freiwillig: `line: 2` beginnt hochkant eine neue Zeile, wenn die Zone davor eine andere Zahl hat. `step: 0.6` ist der Abstand der Karten einer `row` in Kartenbreiten. `room: 4` hält Platz für vier Karten frei, damit beim Legen nichts springt. Hat jede Karte einer `row` einen `slot`, liegt sie auf diesem Platz der freigehaltenen Breite, und Lücken bleiben sichtbar (Vorlage: `packs/games/fan-tan`).
- `big: true` an einer `row` ohne `owner`: Um diese Karten geht es. Sie werden so groß, wie Platz ist. Hat der Spieler keine eigene Handzone, reicht die Mitte dann bis unten. `keep: true` hält auch einer leeren Zone ihren Platz frei. Vorlage: `packs/games/baccarat`.
- In der Phase `play` rücken Zonen ohne `owner` an den Rand, wenn es auch eine Stich-Zone gibt.
- Ein `grid` ohne `owner` legt seine Karten in die Mitte, so groß wie möglich (Paare suchen, verdeckte Karten eines Mitspielers). `slots` nennt die Zahl der Plätze, damit sich nichts verschiebt, wenn Karten verschwinden. Die Spalten wählt der Tisch, außer `cols` steht dabei. `lift: true` lässt oben Platz für Karten mit `up`. Andere Zonen stehen darüber. Hat der Spieler keine eigene Handzone, reicht das Gitter bis unten. Gibt es viele gleiche Rückseiten anzutippen, nennt `title` an der Aktion den Platz zum Vorlesen. Vorlagen: `packs/games/schwarzer-peter`, `packs/games/paare-finden`.
- Karten: `{ id, face, by, slot, under, dim, mark, tone, set, turned, up, from }`. `face: null` heißt verdeckt. `set: 1` (bis 4) zieht einen farbigen Strich über Karten, die zusammengehören, z. B. eine fertige Reihe in der Hand. `turned: true` legt eine Karte quer unter den Stapel, z. B. die offene Trumpfkarte. `from` nennt die Zone, aus der eine neue Karte kommt. `up: true` lässt die Karte ein Stück nach oben herausgucken. `dim` blendet ab, `mark` ist ein kurzer Hinweis (z. B. `'!'`). `tone` färbt das Schildchen (`blue`, `green`, `gold`, `muted`, sonst rot). Mit `mark: { rank: 'J' }` steht dort der Buchstabe, den das gewählte Kartenset für diesen Rang benutzt.
- **Verdeckte Karten nie mit echter ID ausgeben.** Nimm `kit.hide(anzahl, prefix)`.

Liegt eine Karte mit derselben `id` plötzlich in einer anderen Zone, fliegt sie dorthin. Um Animationen musst du dich nicht kümmern.

### 3.5 Brett für Patiencen

Patiencen brauchen feste Plätze statt eines Tischs mit Gegnern. Dafür nennt `view` ein `board`, und jede Zone sagt mit `at`, wo sie steht. Vorlagen: `packs/games/solitaer`, `packs/games/freecell` und `packs/games/spider`.

```js
board: { cols: 7, wide: 10.5, dock: [8.5, 2], source: 'stapel' },
zones: [
  { id: 'fC', kind: 'stack', home: true, at: [0, 0], wide: [8.5, 0], empty: { icon: 'C' }, cards: [/* die obersten zwei */] },
  { id: 'offen', kind: 'row', at: [5, 0], wide: [0, 1.06, 'down'], cards: [kit.show('H7.0', { from: 'stapel' })] },
  { id: 't0', kind: 'column', at: [0, 1.14], wide: [1.25, 0], empty: {}, label: { de: 'Reihe 1', en: 'Column 1' }, cards: [...] },
]
```

- `at: [x, y]`: Platz in Kartenbreiten und Kartenhöhen von links oben, Bruchteile sind erlaubt. `wide` gilt im Breitformat.
- `board.cols` und `board.wide`: Breite des Bretts in Karten, hochkant und im Breitformat. `dock: [x, breite]` stellt die Knöpfe im Breitformat in eine freie Ecke. `source` ist die Zone, aus der beim Geben alles kommt.
- `kind: 'column'`: Reihe, in der sich die Karten nach unten überlappen. Wird sie zu lang, rückt die App sie zusammen.
- `row` fächert nach links auf, mit `'right'` oder `'down'` als drittem Wert in die genannte Richtung.
- `empty`: So sieht der leere Platz aus: `{}`, `{ icon: 'H' }` oder `{ text: 'K' }`.
- `from` an einer Karte: Zone, aus der sie beim ersten Auftauchen kommt. `home: true` kennzeichnet die Zielstapel.
- `label` wird nicht gezeichnet, aber vorgelesen.
- `size: 0.6` (`wideSize`): kleinere Karten in dieser Zone, z. B. für die Stapel des Gegners. `at` bleibt die linke obere Ecke.
- `deep: 1.6` (`wideDeep`): So hoch darf eine `column` höchstens werden, in Kartenhöhen. Nötig, wenn darunter noch etwas liegt. An einer `row` nach unten hält `deep` diese Höhe frei.
- `fixed: true`: Diese Karten kann niemand bewegen. Ohne Spielhilfe zählt ein Tipp darauf nicht als Fehlversuch.
- `step: 1.07` an einer `row`: Abstand der Karten in Kartenbreiten, sonst 0,34. `glance: true`: Werden die Karten sehr klein, zeigen sie nur noch Wert und Farbe, dafür groß. Vorlage: der offene Stapel in `packs/games/solitaer`.
- `board.plates: [null, { at: [0, 0], width: 2, wide: [0, 0], wideWidth: 2 }]`: Bretter für mehrere Spieler. Je Sitz steht dort, wo sein Schild liegt und wie viele Kartenbreiten es hat, der eigene Eintrag ist `null`. Zonen mit `owner` gehören dann diesem Sitz. Vorlagen: `packs/games/katz-und-maus` und `packs/games/speed`.
- `level: 3`: Ebene der Zone. Höhere liegen über niedrigeren, z. B. die Reihen einer Pyramide.
- `board.pair: true`: Paare suchen. Antippen wählt eine Karte und zeigt ihre Partner, der zweite Tipp nimmt beide. Je Paar gibt es zwei Aktionen, eine von jeder Karte zur Zone der anderen. Eine Karte mit einer Aktion ohne `zone` geht sofort weg. Führt eine Aktion zu einem leeren Platz (freie Zelle), leuchtet er und lässt sich antippen. Vorlage: `packs/games/pyramide`.
- `board.why`: `{ 'H7.0': { de: 'Dafür passt gerade keine Reihe', en: '…' } }`. Diesen Satz zeigt der Tisch, wenn jemand eine Karte antippt, die gerade nicht geht.
- `board.colors: true`: Rot und Schwarz sind wichtig. Bei Kartensets mit anderen Farben erklärt der Tisch dann, was als rot zählt.

**Züge** sind Aktionen mit `card` **und** `zone`: `{ id: '3.2>5', card: 'H7.0', zone: 't5' }`. Die Karte lässt sich dorthin ziehen, in einer Reihe mit allem, was auf ihr liegt. Antippen führt den ersten Zug dieser Karte aus, also den besten zuerst nennen. Mit `drag: true` geht ein Zug nur durch Ziehen. Mit `choose: true` wählt das Antippen die Karte nur aus und zeigt ihre Ziele: Ein Tipp auf ein Ziel legt sie dorthin, ein zweiter auf die Karte selbst an das erste. Das passt für endgültige Züge, die man nicht zurücknehmen kann. Eine Aktion mit `zone` ohne `card` (Stapel antippen) bekommt mit `title` einen Namen zum Vorlesen.

**Zurücknehmen** baust du selbst ein: Merk dir im Zustand je Zug einen kurzen Eintrag und biete eine Aktion mit `quiet: true` und `undo: true` an. Mit `undo` geht sie auch über Strg+Z. Biete auch „Aufgeben“ mit `confirm` an, sonst kann eine festgefahrene Partie nie enden.

**Allein spielen:** Mit `players: [1]` gibt es keine Gegner. `winners: [0]` heißt gewonnen, `[]` verloren. `pay` im Ergebnis sagt, wie viele Taler es gibt. In der Bestenliste zählt die höchste Punktzahl. Der Tipp-Knopf braucht eine `ai`-Datei.

### 3.6 Ereignisse

Mit `ctx.emit(...)` gibst du dem Tisch Leben. Alle sehen dasselbe, also keine Geheimnisse hineinschreiben. Sprechblasen (`say`) haben Platz für ein bis vier Wörter.

```js
ctx.emit({ type: 'say', seat: 1, text: { de: 'Achtzehn', en: 'Eighteen' } });   // Sprechblase
ctx.emit({ type: 'trick', seat: 2, value: 21 });                               // Stich gewonnen, Augen fliegen hoch (halbe sind erlaubt: 4.5 steht als 4,5 da, auch in meters)
ctx.emit({ type: 'bonus', seat: 2, text: { de: 'Fuchs gefangen', en: 'Fox caught' }, value: 1 });
ctx.emit({ type: 'bonus', seat: 2, text: 'Pişti!', value: 10, big: true });    // dasselbe, und der Tisch bebt kurz
ctx.emit({ type: 'deal' });                                                    // Kartengeben
ctx.emit({ type: 'flip' });                                                    // Aufdecken
ctx.emit({ type: 'cheer', faces: ['CK', 'HK'] });                              // Patience gewonnen: Karten springen vom Brett
```

**Eigene Töne:** `say` und `bonus` klingen mit `sound` anders, z. B. `{ type: 'say', seat, sound: 'knock', text: { de: 'Ich klopfe!', en: 'I knock!' } }`. Nur ein Ton ohne Blase geht mit `{ type: 'sound', name: 'pass' }`. Es gibt:

- Ansagen: `knock` (Klopfen), `slide` (Schieben), `pass`, `bid` (Reizen), `announce` (Ansage), `double` (Kontra), `redouble` (Re), `pair` (Paar), `close` (Zudrehen), `swap` (Tauschen), `last` (letzte Karte), `done` (fertig), `fire` (Feuer), `lie` (gelogen), `truth` (stimmt), `bust` (überkauft), `stake` (Einsatz), `peg` (Stift ins Holzbrett)
- Karten: `card`, `draw`, `take`, `meld`, `home`, `sweep`, `undo`, `deal`, `flip`, `trick`, `big`. Ziehen, Legen, Auslegen und Ablegen klingen von selbst, sobald sich Karten bewegen.

Anhören kannst du alle in den Einstellungen unter „Töne anhören“. Unbekannte Namen werden überhört.

### 3.7 Ergebnis

```js
{
  points: [36, 0, 0],                 // je Sitz, wird zur Partie addiert (darf negativ sein)
  winners: [0],                       // Gewinner der Runde
  feats: [["grand"], [], []],          // optional: besondere Leistungen je Sitz, siehe 3.10
  aside: [3],                         // optional: hat ausgesetzt, weder gewonnen noch verloren
  heads: [{ de: 'Du bist Vize', en: 'You finish as Vice' }],   // optional: eigene Überschrift je Sitz statt „Gewonnen“ und „Verloren“
  title: { de: 'Herz gewonnen', en: 'Hearts won' },
  lines: [                            // Abrechnung, wird Zeile für Zeile hochgezählt
    { label: { de: 'Grundwert Herz', en: 'Base value hearts' }, value: '10' },
    { label: { de: 'mit 2, Spiel 3', en: 'with 2, game 3' }, value: '× 3' },
  ],
  total: '30',
  totalSeat: 0,                       // optional: wessen Ergebnis total ist
  notes: [{ de: '…', en: '…' }],      // optional: Sätze unter der Abrechnung
  carry: null,                        // optional: an setup() der nächsten Runde
  nextDealer: 1,                      // optional: sonst wandert der Geber weiter
  matchOver: false,                   // optional: true beendet die Partie vorzeitig, false lässt sie trotz erreichtem Punktziel weitergehen
  reset: false,                       // optional, mit matchOver: false: Nur ein Satz ist zu Ende, in der nächsten Runde beginnen alle wieder bei null
  unit: { de: 'Münzen', en: 'coins' },   // optional: was gezählt wird, wenn es von den Hausregeln abhängt, sonst gilt unit aus dem Manifest
  pay: 25,                            // optional: Taler für die Partie, sonst zählt der Abstand zu den Mitspielern. Auch eine Liste je Sitz
}
```

### 3.8 Spielhilfe

Jeder Spieler wählt eine von drei Stufen. `aktiv` hebt Mögliches hervor, und nur Erlaubtes geht. `aus` zeigt nichts an, falsche Versuche werden mit einem Ton geblockt und gezählt. Bei `faul` (im Spiel heißt die Stufe „Foul“) haben sie Folgen. Das meiste macht der Tisch:

- **Falsche Karten** erkennt er selbst: jede eigene Karte, die in `legal()` fehlt, während andere Handkarten gehen. Als Grund nennt er deinen Text aus `view().why`.
- **Falsche Knöpfe** meldest du mit `tempting(state, seat)`: eine Liste wie bei `legal()`, aber mit Aktionen, die gerade nicht erlaubt sind, und `why` dazu. Beispiel: „Auslegen“, obwohl die Auswahl nicht reicht. Die IDs dürfen nicht zugleich in `legal()` stehen, `apply()` bekommt sie nie. Mit `order` (Zahl) an allen Knöpfen einer Gruppe steht der falsche an seinem gewohnten Platz und verrät sich nicht.
- **Folgen eines Fouls**, eine von drei Möglichkeiten:
  - Das Spiel regelt es: `foul(state, seat, ctx)` ändert den Zustand, z. B. Runde verloren (`packs/games/hearts`) oder Strafkarte (`packs/games/mau-mau`).
  - Strafpunkte: `"foul": { "text": …, "points": 50 }` im Manifest. Der Tisch zieht sie am Ende der Runde ab und schreibt sie in die Abrechnung.
  - Keins von beidem: Dann sehen es nur alle.

---

### 3.9 Tutorials

`"lessons": "lektionen.json"` im Manifest: geführte Lernpartien mit festen Karten. Im Buch erscheint dann der Knopf „Tutorial“. Beispiel mit drei Lektionen: `packs/games/schwimmen/lektionen.json`.

```json
{ "lessons": [ {
  "id": "grundlagen", "name": { "de": "…", "en": "…" }, "summary": { "de": "…", "en": "…" }, "minutes": 3,
  "players": 3, "dealer": 2, "options": { "geberwahl": false },
  "hands": [["HK", "H7", "C9"], ["SK", "S9", "D7"], []], "rest": ["HA", "S8", "DQ"],
  "steps": [
    { "say": { "de": "Du hast 17 Punkte.", "en": "You have 17 points." }, "mark": ["hand0"] },
    { "do": "klopfen", "say": { "de": "Klopf!", "en": "Knock!" }, "no": { "any": { "de": "Klopf lieber.", "en": "Better knock." } } },
    { "then": ["schieben", "schieben"] },
    { "end": { "de": "Geschafft!", "en": "Done!" } }
  ] } ] }
```

- **Verteilung:** Der Lernende sitzt immer auf Platz 0. `hands` nennt je Platz die Karten (leere Liste: egal), `rest` die übrigen vom Anfang des Stapels an, zum Beispiel Skat oder Tischkarten. Zieht das Spiel mit `pop()` vom Ende, nimm `stock`: erst die offene Karte, dann die erste gezogene und so weiter. Bei mehreren gleichen Karten unterscheidet `"HK.1"` die zweite von der ersten. Voraussetzung: `setup()` mischt genau einmal mit `kit.shuffle(karten, ctx.rng)` und legt die Blätter in `state.hands` ab. Alternativ geht `deck` mit der ganzen Reihenfolge oder `seed`.
- **Schritte** laufen der Reihe nach:

| Schritt | Bedeutung |
| --- | --- |
| `{ say }` | Erklärung mit „Weiter“. |
| `{ do, say, no }` | Der Lernende soll diese Aktion wählen, eine Liste lässt mehrere zu. Andere erlaubte Aktionen passieren nicht, stattdessen steht dort der Satz aus `no` (je Aktion oder `any`). |
| `{ all, say, no }` | Mehrere Aktionen in beliebiger Reihenfolge, zum Beispiel Karten auswählen. |
| `{ then, say }` | Züge der Mitspieler, `say` ist optional. Können mehrere dasselbe tun, nennt `"2\|glauben"` den Sitz. |
| `{ ask, answers }` | Frage. `answers`: `[{ "text", "right": true, "say" }]`, genau eine ist richtig. |
| `{ free }` | Ab hier spielt er allein, die anderen übernimmt die KI, bis die Runde vorbei ist. |
| `{ end }` | Schluss, muss am Ende stehen. War die Runde zu Ende gespielt, erscheint die Abrechnung dazu. |

- `"allow": ["sortieren"]` neben `steps`: Aktionen, die immer nebenbei gehen, ohne dass die Lektion weiterläuft.
- `mark` hebt Karten (`"HA"`), ganze Zonen (`"tisch"`) oder Mitspieler (`"sitz1"`) hervor.
- `hold: true` an einem `say` hält den Tisch an, bevor er selbst weitermacht. So bleibt ein Stich liegen, bis er erklärt ist. Mit der `id` eines `auto`-Schritts (`hold: "urteil"`) laufen die Schritte davor noch, erst dieser wartet.
- `carry` neben `steps`: was eine Vorrunde an `setup()` weitergegeben hätte, z. B. die Ränge beim Präsidenten.
- Kurz fassen: höchstens etwa 170 Zeichen je Schritt, sonst verdeckt die Tafel am Handy den Tisch. `{s1}` wird zum Namen von Platz 1.
- `node tools/lektionen.mjs <ordner> --zeigen` spielt alles durch und druckt nach jedem Schritt Blätter und erlaubte Aktionen. `tools/pruefen.mjs` prüft die Lektionen mit.

### 3.10 Besondere Leistungen

`feats` im Manifest nennt Dinge, auf die man stolz sein darf:

```json
"feats": [
  { "id": "grand", "name": { "de": "Grandios", "en": "Grand master" }, "text": { "de": "Gewinne einen Grand als Alleinspieler.", "en": "Win a grand as the declarer." } }
]
```

Wer es geschafft hat, sagt das Ergebnis der Runde: `feats: [["grand"], [], []]`, eine Liste je Sitz. Fehlt das Feld, ist nichts passiert. Die Bedingung muss aus dem Zustand folgen, auch nach dem Laden eines älteren Spielstands. Gut sind drei bis fünf je Spiel: eines für fast jeden, eines, das selten gelingt, und der Rest dazwischen. Wie oft sie gelingen, zeigt `node tools/erfolge.mjs <spiel>`. Unter „Erfolge“ stehen nur die mitgelieferten Spiele, sonst könnte sich jeder mit einem eigenen Paket alles freischalten.

### 3.11 Echtzeit

Bei manchen Spielen gibt es keine Reihenfolge: Wer schneller ist, legt zuerst. Dafür liefert `turn` alle Sitze, die gerade etwas tun können, und `live(state, seat, level)` sagt, wie schnell eine KI der Stärke 1 bis 4 auf diesem Platz ist. `null` heißt: gewöhnlicher Ablauf. Es gilt immer für alle Sitze oder für keinen, darf sich aber mit den Hausregeln ändern. Vorlagen: `packs/games/schlafmuetze` und `packs/games/speed`.

```js
live(state, seat, level) {
  if (state.abwechselnd) return null;
  return { key: `zug${state.gelegt[seat]}`, wait: [2600, 1700, 1000, 800][level - 1], react: 400 };
}
```

- `key`: die Aufgabe dieser KI als Text. Solange er gleich bleibt, läuft ihr Wecker weiter, egal was die anderen tun. Ändert er sich, wird der Wecker neu gestellt.
- `wait`: so viele Millisekunden braucht sie dafür im Mittel. Die Zeiten streuen von selbst wie bei Menschen. `null` heißt: Sie hat gerade nichts vor, z. B. weil sie etwas nicht bemerkt hat.
- `react`: Reaktionszeit. So lange muss die letzte Änderung ihrer erlaubten Aktionen mindestens her sein.

**Der Reihe nach, aber mit Zwischenrufen:** Ist eigentlich immer nur einer dran, und die anderen dürfen nur manchmal dazwischengehen (eine Karte reinwerfen, einen Fehler melden), nennt `turn` weiter nur den einen, und `aside(state)` liefert die übrigen Sitze, die gerade etwas tun können. Ihre Aktionen stehen in `legal`. Der Tisch hebt sie nicht hervor, denn das verriete ihre Karten, aber die KI bekommt auch auf diesen Plätzen einen Wecker. Vorlage: `packs/games/mau-mau`.

Klingelt der Wecker, wird `choose()` mit dem Stand gefragt, der dann gilt. Ein langsames Spieltempo bremst die KI etwas, ein schnelles macht sie nicht schneller als vom Spiel gewollt. Biete deshalb ein „Tempo der Gegner“ als Hausregel an.

Was der Tisch dazu tut (`view.live` setzt er selbst):

- Ein Tipp auf eine Karte gilt sofort und meint die Karte, nicht den Stand: Gib der Aktion eine ID aus der Karte (`leg:H7.0`), und such das Ziel erst in `apply`. Passt die Karte erst einen Augenblick später, geht sie dann. Knöpfe reagieren schon auf das Aufsetzen des Fingers. Gewartet wird nie, weder auf Animationen noch auf die KI.
- `auto`-Schritte halten alle an. Nimm sie nur, wenn wirklich niemand etwas tun kann.
- Gegen die KI ruht das Spiel, solange das Menü offen ist oder das Handy schläft.
- Online misst der Server die Leitungen und hält Züge über schnelle Leitungen so lange zurück, wie die langsamste mehr braucht, höchstens 250 ms. So zählt, wer schneller reagiert. Darüber hinaus und bei schwankender Verbindung spielt die Leitung mit. Schreib das in die Regeln.
- `tools/pruefen.mjs --ki` lässt die Stärken nach dieser Uhr gegeneinander antreten.

### 3.12 Bedenkzeit

Will ein Spiel, dass niemand ewig überlegt, liefert `limit(state, seat)` die Zeit für den Zug, der gerade ansteht, sonst `null`:

```js
limit(state, seat) {
  if (!state.zeit || state.turn !== seat) return null;
  return { ms: state.zeit * 1000, id: 'schieben', key: `zug${state.nr}` };
}
```

- `ms`: so lange darf dieser Sitz überlegen. Der Tisch zeigt die Restzeit als Balken.
- `id`: was danach von selbst geschieht. Es muss gerade in `legal()` stehen.
- `key`: Solange er gleich bleibt, läuft dieselbe Zeit weiter, auch wenn der Spieler zwischendurch Karten an- und abwählt. Mit einem neuen `key` beginnt sie von vorn.

Das gilt nur für Menschen, gegen die KI genauso wie online. Gegen die KI ruht die Zeit, solange das Menü offen ist oder das Handy schläft. Online kommt sie zur üblichen Frist des Servers dazu, die kürzere zählt. Wer dreimal nacheinander die Zeit verstreichen lässt, für den spielt die KI weiter. Biete die Bedenkzeit als Hausregel an, voreingestellt ohne Grenze. Vorlage: `packs/games/texas-holdem`.

---

## 4. Gegner (`kind: "ai"`)

Ein Gegner-Paket bringt **Figuren** mit: Name, Bild, Spielstärke, Sprüche. Ohne `entry` spielen sie mit dem Kopf, den das jeweilige Spiel mitbringt. Mit `entry` denken sie selbst.

```json
{
  "format": "kartenkammer/paket@1",
  "kind": "ai",
  "id": "stammtisch",
  "version": "1.0.0",
  "name": { "de": "Der Stammtisch", "en": "The regulars" },
  "license": "CC0-1.0",
  "games": ["*"],
  "entry": "ai.js",
  "characters": [
    {
      "id": "erna", "name": "Oma Erna", "level": 3, "portrait": "erna.png",
      "about": { "de": "Spielt seit 1961 und vergisst keine Karte.", "en": "Playing since 1961, forgets no card." },
      "lines": {
        "start": [{ "de": "Na dann, zeigt mal her.", "en": "Go on then, show me." }],
        "trick": [{ "de": "Der ist meiner.", "en": "That one is mine." }],
        "win":   [{ "de": "Gelernt ist gelernt.", "en": "Practice pays." }],
        "lose":  [{ "de": "Glück gehabt, Kindchen.", "en": "Lucky you, dear." }]
      }
    }
  ]
}
```

- `level`: 1 leicht, 2 mittel, 3 stark, 4 Profi.
- `portrait`: quadratisches PNG, 32 × 32 bis 256 × 256 Pixel.
- `short` (optional): kurzer Name für enge Schilder am Tisch, z. B. `"Erna"`.
- `games`: für welche Spiele, `["*"]` heißt alle.

**ai.js** (genauso aufgebaut wie die `ai`-Datei eines Spiels):

```js
export default (kit) => ({
  choose({ view, legal, seat, level, rng, options, game, sample }) {
    return legal[rng.int(legal.length)].id;   // muss die id einer erlaubten Aktion sein
  },
});
```

- `view` und `legal`: genau das, was ein Mensch auf diesem Platz sieht. Mehr gibt es nicht.
- `sample()`: ein vollständiger Zustand, in dem alles Verdeckte **zufällig neu verteilt** ist. Mit `game.legal`, `game.apply` und `game.result` kannst du darauf vorausrechnen. `null`, wenn das Spiel das nicht anbietet.
- Rechenzeit: auf Stufe 1 bis 3 höchstens etwa 600 ms je Zug, auch auf einem älteren Handy. Rechne auf Zeit (`performance.now()`) statt mit fester Anzahl Durchläufe.
- `level: 4` („Profi“) übernimmt der Tisch: Er lässt dein Gehirn auf Stufe 3 einen Zug vorschlagen und spielt dann jeden möglichen Zug in vielen gedachten Verteilungen bis zum Ende der Runde durch, wobei alle auf Stufe 2 deines Gehirns weiterspielen. Der beste Zug gewinnt. Je schneller und besser Stufe 2 ist, desto stärker wird „Profi“. Wer es selbst machen will, schreibt `top: 4` neben `choose` und bekommt dann auch `level: 4`. In `ms` steht, wie lange der Zug dauern darf (etwa 1200, auf dem Server weniger). Mit `kit.foresee({ …alles, was choose bekommt }, { base, ids, policy, value, ms })` lässt sich das Vorausdenken auch dort benutzen, siehe `core/runtime.js`.
- Bei Fehlern oder ungültigen Antworten springt ein Ersatzzug ein. Antwortet dein Code gar nicht mehr, übernimmt nach einigen Sekunden die allgemeine KI.

---

## 5. Kartensets (`kind: "cards"`)

```json
{
  "format": "kartenkammer/paket@1",
  "kind": "cards",
  "id": "kammer-franzoesisch",
  "version": "1.0.0",
  "name": { "de": "Kammerblatt", "en": "Chamber deck" },
  "license": "CC0-1.0",
  "size": { "w": 60, "h": 84 },
  "pixelated": true,
  "back": "back.png",
  "sheet": { "image": "karten.png", "columns": 13, "order": ["C2", "C3", "…", "DA", "X1", "X2"] },
  "names": { "C": { "de": "Eichel", "en": "Acorns" }, "Q": { "de": "Ober", "en": "Ober" } }
}
```

- `size`: Größe **einer** Karte im Bild. Empfohlenes Seitenverhältnis 5 : 7. Alle Karten sind gleich groß.
- `sheet`: ein Bild mit allen Karten ohne Zwischenraum, zeilenweise in der Reihenfolge `order`. Alternativ einzelne Dateien: `"faces": { "CA": "kreuz-ass.png", … }`.
- `pixelated: true` vergrößert ohne Weichzeichnen (für Pixelgrafik).
- `large: true` heißt: Die Eckwerte sind schon groß gedruckt. Sonst legt der Tisch bei Patiencen über kleine Karten einen eigenen, größeren Eckwert.
- `corner: { "rank": [2, 3.6, 22.6, 21.6], "suit": [4.4, 27, 18, 12.8] }`: wo Wert und Farbe oben links auf der Karte stehen, als x, y, Breite und Höhe in Prozent der Karte. In eng liegenden Reihen zeigt der Tisch dann genau diese Zeichen vergrößert nebeneinander, statt eigene darüberzulegen.
  Benutzt dein Set eigene Farbzeichen (Schilten, Kelche), gib `corner` immer an: Sonst legt der Tisch in engen Reihen die Zeichen des deutschen Blatts darüber.
- Gibt es ein Set mit B D K und dasselbe mit J Q K, nenne sie `name` und `name-int`. Beim Wechsel der Sprache wechselt die App dann mit.
- `colors: { "C": "#1f7a46", … }`: Farbe für die Eckwerte, wenn dein Set andere als Rot und Schwarz benutzt.
- Fehlt einem Set ein Blatt, das ein Spiel braucht, zeigt die App dafür das Standardset.
- `names` (optional): andere Farb- oder Rangnamen, z. B. fürs deutsche Blatt.
- `suits` (optional): kleine quadratische Bilder der vier Farben für Knöpfe und Hinweise, `{ "C": "eichel.png", … }`. Ohne sie zeigt die App ihre eigenen, bei Sets mit `names` die des deutschen Blatts.
- `letters` (optional): Buchstaben in den Ecken der Bilder, `{ "J": "B", "Q": "D", "K": "K" }`.

## 6. Münzsets (`kind: "coins"`)

```json
{
  "format": "kartenkammer/paket@1",
  "kind": "coins",
  "id": "messing",
  "version": "1.0.0",
  "name": { "de": "Messingtaler", "en": "Brass talers" },
  "license": "CC0-1.0",
  "currency": { "de": "Taler", "en": "talers" },
  "pixelated": true,
  "coins": [ { "value": 1, "image": "1.png" }, { "value": 5, "image": "5.png" }, { "value": 25, "image": "25.png" } ]
}
```

- Eine Münze mit `value` 1 ist Pflicht, sonst lassen sich nicht alle Beträge legen.
- Quadratische PNGs mit durchsichtigem Hintergrund, alle gleich groß.
- Münzen sind reines Spielgeld. Pakete mit echtem Geldeinsatz sind nicht erlaubt.
