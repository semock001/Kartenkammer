# Protokoll zwischen App und Server

JSON-Nachrichten über WebSocket, Pfad `/ws`. Jede Nachricht hat ein Feld `t` (Typ). Anfragen der App dürfen `rid` (Zahl) mitschicken, die Antwort oder der Fehler trägt dann dieselbe `rid`.

Welche Nachricht die Antwort ist: Bei `lobby.*`, `rematch` und `ready` die nächste `lobby`-Nachricht (bei `lobby.leave` ist es `lobby.left`), bei `act` der neue Stand `game`, bei `chat` die eigene Chat-Nachricht. Wo es keine eigene Antwort gibt (`lobbies.unwatch`, `report`), kommt `{ t:'ok', rid }`. Eine Nachricht ist höchstens 16 KB groß.

Vor `hello` nimmt der Server nichts anderes an. Derselbe Spieler darf mit bis zu vier Verbindungen (Tabs, Geräte) gleichzeitig angemeldet sein; alle bekommen dieselben Nachrichten.

Schließt der Server die Verbindung, sagt der Code, warum: `1012` Neustart (neu verbinden), `4000` zu viele Verbindungen desselben Spielers (nicht von selbst neu verbinden, sonst verdrängen sich zwei Tabs endlos), `1008` zu viele oder fehlerhafte Nachrichten, `1009` Nachricht zu groß.

Die App spricht den Server nur über `app/net/backend.js` an. Wer auf Firebase oder einen anderen Dienst wechseln will, ersetzt diese Datei (siehe `docs/FIREBASE.md`). Die Spiel-Logik (`core/runtime.js`) bleibt gleich.

## Anmelden

App → `{ t:'hello', proto:1, token?, name, country, avatar, lang }`
- `token`: geheime Wiedererkennung aus einer früheren Sitzung. Kein Konto, keine E-Mail.
- `name`: 2–20 Zeichen, `country`: ISO-Code mit zwei Buchstaben oder `null`, `avatar`: ID einer Figur.

Server → `{ t:'welcome', rid, you:{ id, name, country, avatar }, token, server:{ name, version, runtime, online }, games:[manifest…], characters:[…], tournaments:[Info…], saal: true, resume: lobbyId|null }`
- `token` immer speichern: Ein unbekannter Token wird durch einen neuen ersetzt.
- `games`: das Manifest jedes Spiels, dazu `base`, der Ordner seiner Dateien auf dem Server, z. B. `/packs/games/skat/` (für Regeltext und Bilder von Paketen, die nur der Betreiber hat).
- `characters`: `{ id, pack, name, level, games, base, portrait?, about?, lines? }`.
- `tournaments`: die eigenen Turniere, die noch kommen oder laufen, auch abgesagte, deren Beginn noch nicht vorbei ist. Höchstens fünf. Das Feld fehlt, wenn der Server keine Turniere kennt.
- Ist `resume` gesetzt, folgen direkt `lobby`, im Spiel auch `game` und nach Partieende `match`. Die App muss nichts nachfragen.

App → `{ t:'profile', name, country, avatar }` → `{ t:'profile', you }`
App → `{ t:'ping' }` → `{ t:'ok' }`: prüft nach dem Aufwachen des Handys, ob die Verbindung noch lebt
App → `{ t:'forget' }` löscht den Spieler samt Bestenlisten-Einträgen → `{ t:'forgotten' }`. In Turnieren und Tischrunden steht statt des Namens „Gelöscht“, die Punkte bleiben.

## Lobbys

App → `{ t:'lobbies.watch', game? }` / `{ t:'lobbies.unwatch' }`
Server → `{ t:'lobbies', list:[LobbyInfo…] }` sofort und bei jeder Änderung (höchstens zweimal pro Sekunde)

`LobbyInfo = { id, name, game, players, humans, bots, locked, state:'open'|'playing', rounds, goal, help, options, host:{name,country} }`. `options` nennt nur Regeln, die vom Üblichen abweichen. Damit filtert die App die Liste.

- `lobby.create` `{ name?, game, players, options, rounds, help?, password?, listed }` — `password` gesetzt oder `listed:false` macht die Lobby **privat**
- `lobby.join` `{ id }` oder `{ code }`, dazu `password?` — der sechsstellige Einladungscode ersetzt das Passwort
- `lobby.quick` `{ game }` — tritt der vollsten offenen Lobby ohne Passwort bei oder eröffnet eine
- `lobby.solo` `{ game, players, options, rounds, bots:[{character, level}] }` — gewertete Partie allein gegen KI, startet sofort, nicht gelistet
- `lobby.leave` — mitten im Spiel übernimmt eine KI den Platz

Wer schon an einem Tisch in Vorbereitung oder nach Partieende sitzt, verlässt ihn von selbst, sobald er einen anderen anlegt oder betritt. Mitten in einer Partie kommt `already-playing`. Eine Lobby ohne `listed` lässt sich nur mit Code (oder Passwort) betreten, die ID allein genügt nicht.

Nur Gastgeber, nur vor dem Start:
- `lobby.seat` `{ seat, to:'open' }` oder `{ seat, to:'ai', character, level }`
- `lobby.config` `{ options?, rounds?, players?, name?, help?, password? }`
- `lobby.kick` `{ playerId }`
- `lobby.start` — freie Plätze werden mit KI gefüllt

Ein öffentlicher Tisch, an dem schon andere Menschen sitzen, lässt sich nicht nachträglich mit einem Passwort privat machen. `password: null` entfernt das Passwort.

Server → `{ t:'lobby', lobby:Lobby }` nach jeder Änderung an alle darin

```
Lobby = { id, code, name, game, state:'open'|'playing'|'done', private, locked, hostId, rounds, options, help, players,
          listed,                        // steht in der Liste offener Tische
          freeText,                      // true nur in privaten Lobbys
          startsAt,
          tournament,                    // null oder { id, name, leg, legs, table }, siehe Turniere
          circle,                        // null oder { id, name }, siehe Tischrunden
          seats:[ { kind:'open' } | { kind:'human', id, name, country, avatar, online, ready, away } | { kind:'ai', character, name, level } ] }
```
- `away: true` an einem Menschen-Platz: Die KI spielt gerade für ihn.
- `startsAt`: Zeitstempel in ms oder `null`. Tische aus `lobby.quick` starten von selbst, 8 Sekunden nachdem der letzte Platz besetzt ist.
- `ready` gibt es auch vor dem Start: `{ t:'ready' }` in der offenen Lobby setzt nur die Markierung.

Server → `{ t:'lobby.left', reason:'left'|'kicked'|'closed' }`

## Spielen

Server → `{ t:'game', seq, seat, view, legal, events, deadline }` nach jeder Änderung, für jeden Spieler die eigene Sicht. `seat` ist der eigene Sitz, `deadline` ein Zeitstempel in ms oder `null`. Setzt das Spiel selbst eine Bedenkzeit (Hausregel, `limit()` in docs/PAKETFORMAT.md), steht in `span` ihre ganze Länge in ms. Danach zieht der Tisch, wie das Spiel es vorsieht, auch wenn nur ein Mensch mitspielt.

App → `{ t:'act', seq, action }` — `seq` ist die Nummer des Standes, auf den sich der Zug bezieht. Veraltete Züge werden mit `stale` abgewiesen, außer die Aktion ist weiterhin erlaubt.
App → `{ t:'seen', seq }` — nur bei Spielen in Echtzeit (`view.live`): Der Stand `seq` ist angekommen. Der Server misst daran die Leitung und gleicht Unterschiede bis 250 ms aus. Keine Antwort. Die App schickt das höchstens alle 1,5 Sekunden.
App → `{ t:'try', seq, id }` — ein unerlaubter Versuch bei abgeschalteter Spielhilfe. `id` stammt aus `view.tries` (`?karte`, `!aktion`) oder heißt in Patiencen `?karte>zone`. Antwort ist `game` mit dem Ereignis `fail` (nur an diesen Spieler, `seq` bleibt) oder `foul` (an alle).
App → `{ t:'help', value }` — eigene Spielhilfe: `aktiv`, `aus` oder `faul`. Sie gilt an Tischen mit `help:'frei'`. Bei jedem anderen Wert von `Lobby.help` gilt dieser für alle.
App → `{ t:'ready' }` — bereit für die nächste Runde. Weiter geht es, wenn alle bereit sind, spätestens nach 25 Sekunden.
App → `{ t:'pace', value }` — Tempo der Pausen, 1 ist normal, 2 doppelt so lang, 0.5 halb so lang (erlaubt sind 0.05 bis 4). Gilt nur, solange ein Mensch allein gegen KI spielt.
App → `{ t:'rematch' }` — nach Partieende: zurück in die Lobby mit denselben Leuten.

Server → `{ t:'match', totals, placement:[…], rating:[{ seat, before, after }]|null, unrated }` am Ende der Partie
- `placement`: Platz je Sitz, `placement[0]` ist der Platz von Sitz 0. 1 ist der beste, bei Gleichstand teilt man sich den Platz.
- `unrated`: `null` oder `{ code, text:{ de, en } }`, wenn die Partie nicht zählt. `code`: `daily-limit`, `aborted` oder `server`.

**Zeit:** 45 Sekunden je Zug. Danach zieht eine KI für den Spieler. Nach zwei verpassten Zügen in Folge oder 60 Sekunden ohne Verbindung übernimmt die KI, bis der Spieler zurückkommt.

- Zurück ist, wer sich wieder verbindet, einen Zug macht oder `{ t:'ready' }` schickt.
- Sitzt nur ein Mensch am Tisch (Solo, oder alle anderen sind gegangen), gibt es keine Zeitgrenzen: `deadline` ist `null`, die nächste Runde beginnt erst mit `ready`.
- Ist kein Mensch mehr verbunden, ruht die Partie. Nach 15 Minuten gilt sie als verlassen.

## Chat

App → `{ t:'chat', phrase:'gut-gespielt' }` oder `{ t:'chat', text:'…' }`
Server → `{ t:'chat', id, from:{ id, name, seat }, phrase|text, at }`

- Freier Text nur, wenn `lobby.freeText` wahr ist, höchstens 200 Zeichen. In öffentlichen Lobbys weist der Server ihn mit `phrases-only` ab.
- Fertige Sätze: Liste in `catalog/phrases.json` plus `phrases` des Spiels.
- Höchstens 5 Nachrichten in 10 Sekunden.
- `{ t:'report', chatId, reason? }` meldet eine Nachricht an den Betreiber (landet in der Datenbank und, wenn ein Postfach eingerichtet ist, als E-Mail beim Betreiber). Das gilt genauso für Nachrichten aus dem Chat für alle und für Geflüstertes.
- Stummschalten passiert in der App.

## Chat für alle und Flüstern

Ob der Server das kann, steht in `welcome`: `saal: true`. Eine Nachricht besteht aus ein bis vier Bausteinen aus `catalog/bausteine.json`. Verschickt werden nur ihre Kennungen, jede App zeigt sie in ihrer Sprache. Ein Baustein ohne Lücke ist ein Text (`'hallo'`), einer mit Lücke ein Paar (`['suche-leute', 'skat']`). In die Lücke gehört je nach `luecke` eine Spiel-ID (`spiel`), eine Zahl von 1 bis 60 (`zahl`) oder ein Zeitpunkt in Millisekunden (`zeit`, höchstens 14 Tage voraus).

| App → | Antwort |
|---|---|
| `{ t:'saal.join', offen?, stumm?: [Kennungen] }` | `{ t:'saal', log:[Nachricht], n, leute:[{ id, name, avatar, country, tisch }] }`. Ab jetzt kommt alles Neue. Erst mit `offen: true` (oder der ersten eigenen Nachricht) steht man in `leute` |
| `{ t:'saal.leave' }` | `ok` |
| `{ t:'saal.say', teile:[…], tisch? }` | `{ t:'saal.msg', m }` an alle. Mit `tisch: true` hängt der eigene offene Tisch aus der Liste daran: `m.tisch = { id, spiel, name, passwort }` |
| `{ t:'saal.whisper', an, teile }` | `{ t:'saal.whisper', m }` an beide |
| `{ t:'saal.whisper', an, text }` | ebenso, bis 200 Zeichen. Nur wenn beide einander schon geschrieben haben (`m.frei`), sonst `phrases-only` |
| `{ t:'saal.whisper', an, einladung: true }` | ebenso, mit `m.einladung = { id, spiel, name, passwort, karte }`. `karte` bekommt nur die eingeladene Person: `{ t:'lobby.join', id, karte }` öffnet ihr den Tisch ohne Passwort und Code |
| `{ t:'saal.block', id, on? }` | `ok`. Nachrichten dieser Person kommen nicht mehr an, sie erfährt davon nichts |

- Nachricht `m`: `{ id, from:{ id, name, … }, at, teile|text|einladung, an?, tisch?, frei? }`. Mit `m.id` lässt sie sich melden.
- `{ t:'saal.leute', n, leute }` kommt höchstens alle drei Sekunden, wenn sich etwas ändert, und nur an die, die den Chat offen haben. Die Liste nennt höchstens 80 Namen, `n` zählt alle.
- Bremse: 6 Nachrichten am Stück, danach 15 je Minute. Dieselbe Nachricht an alle geht erst nach 30 Sekunden wieder. Wer vom Betreiber gesperrt ist, bekommt `silenced`.
- Alles liegt nur im Arbeitsspeicher. Nach einem Neustart ist der Chat leer.

## Bestenliste

App → `{ t:'board', game, mode:'online'|'solo', scope:'world'|'country', country?, period:'all'|'month' }`
Server → `{ t:'board', rid, rows:[{ place, name, tag, country, avatar, rating, games, wins, best, you }], you: Zeile|null, total }`

- Gewertet wird nur, was auf dem Server gespielt wurde. `online` = mindestens zwei Menschen am Tisch, `solo` = ein Mensch gegen KI.
- `rating`: Elo-Zahl, Start 1000. Paarweiser Vergleich der Partie-Endstände, K = 24, durch die Zahl der Gegner geteilt. KI-Gegner haben feste Werte: 850, 1050, 1250, 1450.
- `best`: beste Partie nach Punkten.
- Patiencen (Spiele nur für eine Person) gibt es nur als `solo`. Ihre Liste ist nach `best` geordnet, `wins` zählt gewonnene Partien. `lobby.create` und `lobby.quick` lehnt der Server für sie ab.
- Spiele, die auch mit mehreren gehen, brauchen für `lobby.solo` mindestens einen Mitspieler.
- `tag`: drei Zeichen, die gleiche Namen unterscheidbar machen. Gleiche Wertung teilt sich einen Platz.
- Wer eine Partie verlässt, wird Letzter gewertet.
- Als verlassen gilt auch, wenn in mehr als der Hälfte der Runden überwiegend die KI für einen gespielt hat.
- Punkte gibt es nur für zu Ende gespielte Partien. Gehen an einem Tisch mit mehreren Menschen alle, zählt sie nicht. Wer eine Solo-Partie nach seinem ersten Zug abbricht, hat sie verloren.
- `online` zählt je Spiel höchstens zwölf Partien pro Tag mit genau denselben Menschen.
- `period:'month'` ist eine eigene Wertung, die jeden Monat bei 1000 beginnt. Tage und Monate wechseln um 0 Uhr UTC.
- `rows` enthält höchstens 100 Zeilen. `scope:'country'` ohne `country` nimmt das eigene Land.

## Turniere

Der Betreiber legt Zeitpläne an ([docs/SERVER.md](SERVER.md#6-turniere)), der Server schreibt daraus Turniere aus, lost die Begegnungen aus und setzt alle an ihre Tische. Gespielt wird an gewöhnlichen Lobbys. Alle Zeiten sind Zeitstempel in ms.

`planned` (noch nicht auf) → `open` (Anmeldung) → `closed` (Anmeldeschluss, mindestens 48 Stunden vor Beginn) → `checkin` (Einlass) → `running` → `done`. Oder `cancelled` mit `reason`: `too-few`, `operator`, `server`.

App → `{ t:'tournaments.list', game?, past?:true }` → `{ t:'tournaments', list:[Info…] }`. Ohne `past` alles, was kommt, läuft oder in den letzten 24 Stunden vorbei war, mit `past` die letzten 50 beendeten und abgesagten.
App → `{ t:'tournaments.watch', game? }` / `{ t:'tournaments.unwatch' }`: dieselbe Liste sofort und bei jeder Änderung
App → `{ t:'tournament.get', id, watch? }` → `{ t:'tournament', tournament }`. Mit `watch:true` kommt bei jeder Änderung ein neuer Stand (höchstens alle 1,5 Sekunden), bis `{ t:'tournament.unwatch' }`. Je Verbindung wird nur das zuletzt gewünschte beobachtet.
App → `{ t:'tournament.join', id }`, `{ t:'tournament.leave', id }`, `{ t:'tournament.checkin', id }` → `tournament`

```
Info = { id, plan, name:{ de, en }, text:{ de, en }|null, game, options, help, table, rounds, goal,
         kind:'swiss'|'ko'|'all', legs, leg, nextAt, state, reason, reasonText, min, max, entered, waiting,
         opensAt, closesAt, checkinAt, startsAt,
         winner: null|{ name, tag },
         me: null|{ state, place, lobbyId?, until? } }
Turnier = Info & { entries:[Entry…], schedule:[{ leg, startsAt, matches:[Match…] }…] }
Entry = { nr, name, tag, country, avatar, state, place, points, diff, buchholz, played, you, deleted? }
Match = { table, state:'waiting'|'playing'|'done'|'bye', seats:[{ nr, gone?:'absent'|'left' } | { ai, level }],
          points, placement, score, decider, you, lobbyId?, until? }
```
- `options` nennt nur Abweichungen vom Üblichen. `rounds` ist `null`, wenn bis zum Punktziel `goal` gespielt wird.
- `legs` ist die Zahl der Durchgänge (vor dem Beginn bei `ko` und `all` geschätzt), `leg` der laufende. `nextAt` steht nur in der Pause zwischen zwei Durchgängen.
- `entries` ist nach dem Tabellenstand geordnet, vor dem Beginn nach der Anmeldung. `state`: `in` angemeldet, `waiting` Warteliste, `here` eingecheckt oder im Spiel, `out` ausgeschieden oder ausgestiegen, `absent` nicht angetreten.
- `points` in `Entry` sind Tischpunkte, in `Match` Spielpunkte je Sitz. `score` sind die Tischpunkte je Sitz. `points`, `placement` und `score` sind bis zum Ende `null`.
- `lobbyId` und `until` stehen nur an der eigenen Begegnung, solange der Tisch wartet.

**An- und Abmelden:** Bis zum Beginn kann man sich abmelden. Bis zum Anmeldeschluss rückt dann der Erste der Warteliste nach. Läuft das Turnier schon, heißt `tournament.leave` aussteigen, das ist endgültig. Zwei Turniere, die weniger als drei Stunden auseinander beginnen, gehen nicht (`clash`).

**Beginn:** Wer eingecheckt und verbunden ist, spielt (eine Minute Funkloch ist erlaubt). Die anderen sind `absent`. Im Schweizer System kann man bis zum zweiten Durchgang noch nachkommen (`tournament.checkin`), sonst nicht.

**Am Tisch:** Wer frei ist, bekommt ungefragt `lobby` mit seinem Tisch. Wer noch woanders spielt, bekommt `{ t:'tournament.call', id, name, leg, legs, lobbyId, until }` und kann mit `lobby.join` nachkommen. Sind alle da, geht es in 8 Sekunden los, spätestens zur Zeit `until`. Für Fehlende spielt eine KI, sie werden Letzte. An einem Turniertisch ist `hostId` und `code` `null`, `freeText` immer `false`, und `lobby.seat`, `lobby.config`, `lobby.kick`, `lobby.start` und `rematch` lehnt der Server ab. Hinein kommen nur die Zugelosten. In `lobbies` stehen diese Tische nicht.

**Punkte:** 2 Tischpunkte für jeden Gegner, der schlechter abschneidet, 1 für jeden, der gleich gut ist. Partner sind keine Gegner, KI-Figuren schon. Es entscheiden der Reihe nach: Tischpunkte, `diff` (Spielpunkte im Vergleich zum Schnitt der Gegner, je Runde), `buchholz` (Tischpunkte aller bisherigen Gegner), Los. Im K.-o. kommt die obere Hälfte des Tischs weiter. Steht es zu zweit gleich, folgt am selben Tisch eine Entscheidungsrunde (`decider`), danach entscheidet das Los.

Server → `{ t:'tournament.note', id, name, code, … }` an gemeldete Spieler, die gerade verbunden sind. `code`: `checkin` (mit `startsAt`), `cancelled` (mit `reason`, `reasonText`), `moved-up` (von der Warteliste nachgerückt), `leg` (mit `leg`, `at`: der nächste Durchgang), `done` (mit `place`).

## Tischrunden

Eine feste Runde von Leuten, die immer wieder zusammen spielt. Der Server führt die Tabelle.

- `circle.create` `{ name, game, players, options, rounds, help, results:'public'|'private', entry:'invite'|'open' }` → `circle`. `results:'private'` geht nur mit `entry:'invite'`. Ohne Angabe gilt `private` und `invite`.
- `circle.join` `{ code }` (acht Zeichen) oder bei `entry:'open'` `{ id }` → `circle`
- `circle.get` `{ id, watch?, before? }` → `circle`, mit `watch:true` danach bei jeder Änderung, bis `circle.unwatch`. `before` (Zeitstempel) blättert in den Partien zurück.
- `circle.table` `{ id }` → `lobby`: setzt dich an einen offenen Tisch der Runde oder eröffnet einen. Die Regeln stehen fest (`lobby.config` geht nicht), nur Mitglieder kommen hinein. Freier Text ist erlaubt, wenn man nur mit Einladung Mitglied wird, in Runden für alle gibt es fertige Sätze.
- `circle.leave` `{ id }` → `{ t:'circle.left', id, reason:'left' }`. Geht der Gründer, übernimmt das älteste Mitglied.
- Nur für den Gründer: `circle.config` `{ id, name?, results?, entry?, newCode?:true }`, `circle.remove` `{ id, nr }`, `circle.close` `{ id }` → `circle`, und `circle.delete` `{ id }` → `{ t:'circle.left', id, reason:'deleted' }`
- `circles.list` `{ game?, mine? }` → `{ t:'circles', list:[CInfo…] }`: alle öffentlichen, mit `mine:true` die eigenen, auch private und abgeschlossene

Server → `{ t:'circle.left', id, reason:'removed'|'deleted' }`, wenn der Gründer jemanden entfernt oder die Runde löscht.

```
CInfo = { id, name, game, players, options, rounds, goal, help, results, entry, members, games, lastAt, closed, mine, owner,
          table: null|{ sitting, players } }
Runde = CInfo & { code?, people:[Person…], month:[Person…], monthName:'2027-01', history:[Game…], more }
Person = { nr, name, tag, country, avatar, online?, owner, you, games, wins, score, avg, points, best, gone?, deleted? }
Game = { id, at, seats:[{ nr } | { ai, level }], points, placement, score }
```
- `code` und `online` sehen nur Mitglieder. `gone:true` heißt: früheres Mitglied, steht nur noch wegen seiner Partien da.
- Gezählt wird jede zu Ende gespielte Partie, an der mindestens zwei Mitglieder saßen, mit denselben Tischpunkten (`score`) wie im Turnier. `month` ist dieselbe Tabelle für den laufenden Monat (UTC).
- `history` enthält höchstens 100 Partien, neueste zuerst. `more:true`: Es gibt ältere.
- Eine private Runde bleibt privat, auch wenn sie erst später privat wurde. Wer nicht dazugehört, bekommt auf alles `not-found`, genau wie bei einer Runde, die es nicht gibt.
- Grenzen: 40 Mitglieder je Runde, 20 Runden je Spieler, davon 5 selbst gegründete. Abgeschlossene zählen nicht mit.

## Fehler

`{ t:'error', rid?, code, text:{ de, en } }` mit `code` aus: `bad-request`, `name-invalid`, `not-found`, `full`, `wrong-password`, `already-playing`, `not-host`, `not-seated`, `illegal`, `stale`, `phrases-only`, `silenced` (im Chat gesperrt), `rate`, `server`, bei Turnieren und Tischrunden auch `closed` (zu spät oder abgeschlossen), `not-open` (noch nicht offen oder nur mit Einladung), `not-entered` (nicht angemeldet), `clash` (Turniere zu dicht beieinander).

## HTTP

- `GET /health` → `{ ok:true, version, datum, stand, https, online, lobbies }`
- `GET /api/turniere` → `{ list:[Info…] }`, dazu `?spiel=skat` und `?vergangen=1`
- `GET /api/turniere/<id>` → `{ tournament }`
- `GET /api/tischrunden` → `{ list:[CInfo…] }`, dazu `?spiel=skat`
- `GET /api/tischrunden/<id>` → `{ circle }`
- `GET /*` liefert die App selbst aus. Ein eigener Server ist damit sofort eine komplette Kartenkammer.

Unter `/api/` steht dasselbe wie oben, aber ohne `me`, `mine`, `owner` der Liste, `you`, `online`, `code` und `lobbyId`, und nur Öffentliches. Die Antwort darf 15 Sekunden zwischengespeichert werden. Andere Webseiten dürfen sie lesen, wenn sie in `KK_ORIGINS` stehen (ohne diese Einstellung alle). Fehler: `404 { error:'not-found' }`, `429 { error:'rate' }` bei zu vielen Anfragen von einer Adresse.
