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

- `players`: `{ "min": 2, "max": 5 }` oder eine Liste erlaubter Zahlen.
- `difficulty`: 1 (sofort spielbar) bis 5 (jahrelanges Lernen).
- `category`: `stich`, `ablegen`, `sammeln`, `casino`, `familie` oder `patience`.
- `rounds`: Wie viele Runden eine Partie hat. Ohne Angabe eine. Endet deine Partie nach einer eigenen Regel (drei Leben, bis einer übrig ist), gib hier reichlich Runden an und beende sie im Ergebnis mit `matchOver: true`. Mit `"perPlayer": true` gelten die Zahlen je Sitz: 1 heißt, dass jeder einmal gibt.
- `options`: Hausregeln. `type` ist `toggle` (an oder aus), `choice` (eine von mehreren) oder `number` mit `min` und `max`, wobei 0 „nichts eingetragen“ heißt. `group` setzt eine Überschrift darüber (gleiche Texte hintereinander gehören zusammen). `needs` nennt die Voraussetzung: `"needs": { "klopfen": true }` oder mit mehreren erlaubten Werten `{ "wertung": ["seeger", "klassisch"] }`. Eine Liste solcher Angaben heißt: Eine davon genügt. Ohne sie ist die Regel ausgeblendet und steht auf der Vorgabe. Mit `"main": true` ist sie keine Hausregel, sondern die Hauptauswahl (z. B. die Spielart): Sie steht im Startdialog ganz oben, zählt nicht als „geändert“ und erscheint unter dem Namen am Tisch. Mit `"once": true` gilt die Einstellung nur für eine Partie und nie in gewerteten Partien, z. B. eine Spielnummer, die vorher jeder nachsehen könnte.
- `goal`: Gespielt wird bis zu einem Punktestand statt über feste Runden. Hier steht die `id` einer `choice`-Option, deren Werte die Punktziele sind, z. B. `"goal": "ziel"` mit 50, 100 und 200. Die Partie endet, sobald einer allein vorn liegt und das Ziel erreicht hat. Solange ein Ziel gilt, spielen feste Runden keine Rolle. Soll beides gehen, gib der Option den Wert 0 für „feste Rundenzahl“, sonst setz `rounds` auf `{ "default": 99 }`. Gilt die Ziel-Option in einer Spielart nicht (`needs`), entscheidet die Rundenzahl. Hat niemand Pluspunkte, endet die Partie, sobald jemand so weit im Minus ist. Vorlagen: `packs/games/schnapsen`, `packs/games/gin-rummy`.
- `teams`: feste Teams je Spielerzahl, z. B. `"teams": { "4": 2 }`: Zu viert spielen Sitz 0 und 2 gegen 1 und 3. `ctx.teams` nennt das Team je Sitz. Beide Partner bekommen dieselben Punkte. Vorlage: `packs/games/canasta`. Hängt es von einer Option ab, ob in Teams gespielt wird, steht dort eine Liste, und die erste passende Angabe gilt: `[{ "needs": { "partner": "einzeln" } }, { "4": 2 }]`. `needs` arbeitet wie bei den Optionen.
- `foul`: Was ein falscher Zug mit der Spielhilfe „Foul“ kostet, siehe 3.8. `{ "text": { "de": "…", "en": "…" }, "points": 25 }`, `points` ist optional.
- `lessons`: Datei mit geführten Lernpartien, siehe 3.9.
- `feats`: besondere Leistungen, für die es ein Siegel gibt, siehe 3.10.
- `penalty`: `true` heißt Strafpunkte, also gewinnt, wer am wenigsten hat. Gib `points` dann negativ an (−13 statt 13). Der Tisch zeigt sie ohne Minus, und mit `goal` ist Schluss, sobald jemand so viele Strafpunkte hat. Vorlage: `packs/games/hearts`.
- `unit`: was gezählt wird (Punkte, Münzen, Leben). Steht in der Abrechnung über dem Gesamtstand.
- `cards`: Kartenbild, das zu diesem Spiel gehört, z. B. `{ "prefer": "deutsches-blatt", "names": { "S": { "de": "Gras", "en": "Leaves" } } }`. Gilt, solange der Spieler selbst kein Kartenset gewählt hat. `names` ersetzt einzelne Namen, wenn ein deutsches Blatt auf dem Tisch liegt.
  Hat das Spiel ein ganz eigenes Blatt (Quartett), nenne es mit `"only": "paket-id"`. Dann gilt immer dieses Kartenset. Das Set selbst bekommt `"for": "spiel-id"` (oder eine Liste), damit es nicht in der Auswahl steht, und mit `titles` eigene Kartennamen: `{ "C7": { "de": "Kellergeist", "en": "Cellar ghost" } }`.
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
| `apply(state, seat, actionId, ctx)` | Führt eine Aktion aus und ändert `state` direkt. Bei `auto`-Schritten ist `seat` gleich `null`. Nur Aktionen aus `legal` kommen hier an. `ctx` enthält hier nur `rng`, `emit`, `options`, `manifest` und für die Anzeige von Reaktionszeiten `now` (Uhrzeit in ms) und `lag` (so viel davon hat online die Leitung gebraucht). Was du sonst aus `setup` brauchst (Spielerzahl, Geber), legst du im Zustand ab. |
| `view(state, seat)` | Was der Sitz sieht. `-1` ist ein Zuschauer. **Hier entscheidet sich, was geheim bleibt.** |
| `result(state)` | `null`, solange die Runde läuft, sonst das Ergebnis. |
| `determinize(state, seat, rng)` | Kopie des Zustands, in der alles, was `seat` nicht wissen kann, neu gemischt ist. Optional, aber nötig für starke KI. Die Prüfung kontrolliert: `view(determinize(s, seat), seat)` ist gleich `view(s, seat)`. |

Optional ist `live(state, seat, level)` für Spiele, in denen alle gleichzeitig handeln, siehe 3.11.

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
- `icon`: Farbsymbol `C S H D`, `G` (Grand) oder `N` (Null).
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
- `big: true`: ein besonders großer Knopf, den man blind trifft. Vorlage: `packs/games/schlafmuetze`.
- `key: ' '`: Diese Taste löst die Aktion am Rechner aus, z. B. die Leertaste oder `'1'`.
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

In `lastTrick` darf `label` stehen (Text über den Karten) und an jeder Karte `note` (Text darunter, z. B. der verglichene Wert). `big: true` an der eigenen Handzone zeigt ein oder zwei Karten groß.

`why: { 'HA.0': { de: 'Gerade genommen …', en: '…' } }` erklärt, warum eine Handkarte gerade nicht geht, sobald jemand sie antippt.

**Raster:** `box` ordnet Aktionen mit `cell` in Zeilen und Spalten. Felder ohne Aktion bleiben lesbar, sind aber gesperrt. Zeilennamen bis zwei Zeichen stehen mit im Feld, längere links davor. Im flachen Querformat tauscht der Tisch Zeilen und Spalten. Falsche Felder für die Spielhilfe „Aus“ meldest du mit `tempting()`, ebenfalls mit `cell`. Vorlage: `packs/games/bridge`.

```js
box: { label: { de: 'Bietkasten', en: 'Bidding box' }, rows: [{ label: '1' }, { label: '2' }], cols: [{ label: { de: 'Treff', en: 'clubs' }, icon: 'C' }, { label: { de: 'Ohne Trumpf', en: 'no trump' }, short: { de: 'OT', en: 'NT' } }] }
```

**Verlauf:** `log` zeigt, wer der Reihe nach was gesagt hat, eine Spalte je Sitz. Mit `live: true` liegt die Tafel auf dem Tisch. Ein Tipp öffnet die Liste mit allen Erklärungen (`info`). Später kommt man über einen Eintrag in `facts` mit `log: true` wieder hin.

```js
log: { title: { de: 'Reizung', en: 'The bidding' }, first: 2, live: true, cells: [{ seat: 2, text: '1', icon: 'S', name: { de: '1 Pik', en: '1 spade' }, info: { de: '12 bis 21 Punkte …', en: '…' } }, { seat: 3, text: { de: 'Passe', en: 'Pass' }, short: 'P', tone: 'muted' }] }
```

`round: { de: 'Austeilung 2 von 4', en: 'Deal 2 of 4' }` ersetzt die Angabe „Runde 2 von 99“ oben am Tisch, wenn dein Spiel die Länge der Partie selbst bestimmt.

`seats[i].on: true` hebt ein Schild hervor, obwohl ein anderer für diesen Sitz spielt (der Dummy beim Bridge).

`counts: true` schreibt den Gegnern immer dazu, wie viele Karten sie noch haben. Sonst geschieht das nur an vollen Tischen.

`idle: true` heißt: Dieser Sitz hat in der laufenden Runde nichts mehr zu tun (ausgeschieden, setzt aus). Gegen die KI bekommt er dann einen Knopf zum Vorspulen. `idle: 'turn'` ist die kleine Form davon: Gerade spielen nur andere. Vorgespult wird, bis man wieder dran ist oder `idle` verschwindet, z. B. weil man etwas gefragt wird. `idle: 'over'` heißt: für die ganze Partie fertig, dann gibt es zusätzlich „Zur Abrechnung“.

Das Schild „Geber“ setzt die App selbst. Gibt in deinem Spiel jemand anders, nenne den Sitz in `dealer`, oder lass das Schild mit `dealer: null` weg.

Pflicht sind `phase`, `prompt`, `seats` und `zones`. Der Rest ist optional. Dein Spiel kennt keine Spielernamen. Schreib in Texten `{s2}`, dann setzt die App den Namen von Sitz 2 ein (`"{s2} ist dran"`). Mit `{ label, seat: 2 }` zeigt ein Eintrag in `facts` den Namen des Sitzes statt eines Werts.

**Zonen**

| `kind` | Darstellung |
|---|---|
| `hand` | Fächer am Platz des Besitzers |
| `trick` | Mitte; jede Karte liegt vor dem Sitz in `by` |
| `row` | Karten nebeneinander (ausgelegte Reihen, offener Skat) |
| `stack` | Stapel; `cards` enthält nur die oberste Karte, `count` die Anzahl. Auf dem Patience-Brett ersetzt `badge: '5×'` die Zahl auf dem Schild |
| `grid` | feste Plätze; jede Karte hat `slot`, `cols` legt die Spalten fest, `under: true` heißt: liegt unter der anderen Karte desselben Platzes. Ohne `owner` füllt das Gitter die Mitte, siehe unten |
| `pairs` | nur in der Mitte: Karten mit demselben `slot` liegen versetzt übereinander, die später genannte oben, z. B. Angriff und Abwehr. Die übrigen Zonen (Stapel) stehen links daneben. Mit `drop: { card, zone: 'zonen-id.2' }` an einer Aktion lässt sich die Karte genau auf Platz 2 ziehen. Vorlage: `packs/games/durak` |
