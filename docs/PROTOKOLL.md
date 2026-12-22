# Protokoll zwischen App und Server

JSON-Nachrichten über WebSocket, Pfad `/ws`. Jede Nachricht hat ein Feld `t` (Typ). Anfragen der App dürfen `rid` (Zahl) mitschicken, die Antwort oder der Fehler trägt dann dieselbe `rid`.

Die App spricht den Server nur über `app/net/backend.js` an. Wer auf Firebase oder einen anderen Dienst wechseln will, ersetzt diese Datei (siehe `docs/FIREBASE.md`). Die Spiel-Logik (`core/runtime.js`) bleibt gleich.

## Anmelden

App → `{ t:'hello', proto:1, token?, name, country, avatar, lang }`
- `token`: geheime Wiedererkennung aus einer früheren Sitzung. Kein Konto, keine E-Mail.
- `name`: 2–20 Zeichen, `country`: ISO-Code mit zwei Buchstaben oder `null`, `avatar`: ID einer Figur.

Server → `{ t:'welcome', rid, you:{ id, name, country, avatar }, token, server:{ name, version, runtime, online }, games:[manifest…], characters:[…], resume: lobbyId|null }`

App → `{ t:'profile', name, country, avatar }` → `{ t:'profile', you }`
App → `{ t:'forget' }` löscht den Spieler samt Bestenlisten-Einträgen → `{ t:'forgotten' }`

## Lobbys

App → `{ t:'lobbies.watch', game? }` / `{ t:'lobbies.unwatch' }`
Server → `{ t:'lobbies', list:[LobbyInfo…] }` sofort und bei jeder Änderung (höchstens zweimal pro Sekunde)

`LobbyInfo = { id, name, game, players, humans, bots, locked, state:'open'|'playing', rounds, host:{name,country} }`

- `lobby.create` `{ name?, game, players, options, rounds, password?, listed }` — `password` gesetzt oder `listed:false` macht die Lobby **privat**
- `lobby.join` `{ id }` oder `{ code }`, dazu `password?` — der sechsstellige Einladungscode ersetzt das Passwort
- `lobby.quick` `{ game }` — tritt der vollsten offenen Lobby ohne Passwort bei oder eröffnet eine
- `lobby.solo` `{ game, players, options, rounds, bots:[{character, level}] }` — gewertete Partie allein gegen KI, startet sofort, nicht gelistet
- `lobby.leave` — mitten im Spiel übernimmt eine KI den Platz

Nur Gastgeber, nur vor dem Start:
- `lobby.seat` `{ seat, to:'open' }` oder `{ seat, to:'ai', character, level }`
- `lobby.config` `{ options?, rounds?, players?, name?, password? }`
- `lobby.kick` `{ playerId }`
- `lobby.start` — freie Plätze werden mit KI gefüllt

Server → `{ t:'lobby', lobby:Lobby }` nach jeder Änderung an alle darin

```
Lobby = { id, code, name, game, state:'open'|'playing'|'done', private, locked, hostId, rounds, options, players,
          freeText,                      // true nur in privaten Lobbys
          seats:[ { kind:'open' } | { kind:'human', id, name, country, avatar, online, ready } | { kind:'ai', character, name, level } ] }
```
Server → `{ t:'lobby.left', reason:'left'|'kicked'|'closed' }`

## Spielen

Server → `{ t:'game', seq, seat, view, legal, events, deadline }` nach jeder Änderung, für jeden Spieler die eigene Sicht. `seat` ist der eigene Sitz, `deadline` ein Zeitstempel in ms oder `null`.

App → `{ t:'act', seq, action }` — `seq` ist die Nummer des Standes, auf den sich der Zug bezieht. Veraltete Züge werden mit `stale` abgewiesen, außer die Aktion ist weiterhin erlaubt.
App → `{ t:'ready' }` — bereit für die nächste Runde. Weiter geht es, wenn alle bereit sind, spätestens nach 25 Sekunden.
App → `{ t:'rematch' }` — nach Partieende: zurück in die Lobby mit denselben Leuten.

Server → `{ t:'match', totals, placement:[…], rating:[{ seat, before, after }]|null }` am Ende der Partie

**Zeit:** 45 Sekunden je Zug. Danach zieht eine KI für den Spieler. Nach zwei verpassten Zügen in Folge oder 60 Sekunden ohne Verbindung übernimmt die KI, bis der Spieler zurückkommt.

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
Server → `{ t:'board', rid, rows:[{ place, name, country, avatar, rating, games, wins, best, you }], you: Zeile|null, total }`

- Gewertet wird nur, was auf dem Server gespielt wurde. `online` = mindestens zwei Menschen am Tisch, `solo` = ein Mensch gegen KI.
- `rating`: Elo-Zahl, Start 1000. Paarweiser Vergleich der Partie-Endstände, K = 24, durch die Zahl der Gegner geteilt. KI-Gegner haben feste Werte: 850, 1050, 1250.
- `best`: beste Partie nach Punkten.
- Wer eine Partie verlässt, wird Letzter gewertet.

## Fehler

`{ t:'error', rid?, code, text:{ de, en } }` mit `code` aus: `bad-request`, `name-invalid`, `not-found`, `full`, `wrong-password`, `already-playing`, `not-host`, `not-seated`, `illegal`, `stale`, `phrases-only`, `rate`, `server`.

## HTTP

- `GET /health` → `{ ok:true, version, online, lobbies }`
- `GET /*` liefert die App selbst aus. Ein eigener Server ist damit sofort eine komplette Kartenkammer.
