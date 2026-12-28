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

Server → `{ t:'welcome', rid, you:{ id, name, country, avatar }, token, server:{ name, version, runtime, online }, games:[manifest…], characters:[…], resume: lobbyId|null }`
- `token` immer speichern: Ein unbekannter Token wird durch einen neuen ersetzt.
- `games`: das Manifest jedes Spiels, dazu `base`, der Ordner seiner Dateien auf dem Server, z. B. `/packs/games/skat/` (für Regeltext und Bilder von Paketen, die nur der Betreiber hat).
- `characters`: `{ id, pack, name, level, games, base, portrait?, about?, lines? }`.
- Ist `resume` gesetzt, folgen direkt `lobby`, im Spiel auch `game` und nach Partieende `match`. Die App muss nichts nachfragen.

App → `{ t:'profile', name, country, avatar }` → `{ t:'profile', you }`
App → `{ t:'ping' }` → `{ t:'ok' }`: prüft nach dem Aufwachen des Handys, ob die Verbindung noch lebt
App → `{ t:'forget' }` löscht den Spieler samt Bestenlisten-Einträgen → `{ t:'forgotten' }`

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
          freeText,                      // true nur in privaten Lobbys
          startsAt,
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
- `{ t:'report', chatId, reason? }` meldet eine Nachricht an den Betreiber (landet in der Datenbank).
- Stummschalten passiert in der App.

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

## Fehler

`{ t:'error', rid?, code, text:{ de, en } }` mit `code` aus: `bad-request`, `name-invalid`, `not-found`, `full`, `wrong-password`, `already-playing`, `not-host`, `not-seated`, `illegal`, `stale`, `phrases-only`, `rate`, `server`.

## HTTP

- `GET /health` → `{ ok:true, version, online, lobbies }`
- `GET /*` liefert die App selbst aus. Ein eigener Server ist damit sofort eine komplette Kartenkammer.
