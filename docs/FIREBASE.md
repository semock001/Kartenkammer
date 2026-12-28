# Umstieg auf Firebase

**Stand heute:** Es gibt keinen Firebase-Adapter. Dieses Dokument beschreibt, wie man ihn baut, was dabei gleich bleibt und was er kostet. Nichts davon ist ausprobiert, die Beispiele sind Entwürfe.

## Kurz gesagt

Es gibt drei Stufen. Du kannst nach jeder aufhören.

| Stufe | Was sich ändert | Aufwand (Schätzung) |
|---|---|---|
| 1. Derselbe Container auf Cloud Run | nichts am Code; Bestenliste überlebt keinen Neustart | halber Tag |
| 2. Dazu Firestore als Datenbank und Firebase Hosting für die App | eine neue Datei als Ersatz für den SQLite-Speicher | 2 bis 4 Tage |
| 3. Ganz ohne eigenen Server: Cloud Functions und Realtime Database | neuer Transport, neue Zeitsteuerung, Sicherheitsregeln | 4 bis 6 Wochen |

**Empfehlung: Stufe 2.** Du bist den eigenen Rechner los, Namen und Wertungen liegen in Firestore, und Spiele, KI und Tischlogik laufen unverändert. Stufe 3 lohnt sich erst, wenn sehr viele Leute spielen und dazwischen lange niemand.

## Warum das überhaupt geht

Die Logik kennt weder WebSocket noch Datenbank:

| Datei | Aufgabe | Stufe 1 | Stufe 2 | Stufe 3 |
|---|---|---|---|---|
| `core/`, `packs/` | Spiele, KI, Karten | bleibt | bleibt | bleibt |
| `server/rating.js`, `checks.js`, `errors.js` | Elo, Eingaben prüfen, Fehlertexte | bleibt | bleibt | bleibt |
| `server/match.js` | Ablauf einer Partie, Zeitlimits | bleibt | bleibt | Wecker werden zu Cloud Tasks |
| `server/hub.js` | Lobbys, Chat, Wertung | bleibt | bleibt | wird in Funktionen zerlegt |
| `server/turnierplan.js`, `paarung.js` | Termine, Auslosung, Tabelle | bleibt | bleibt | bleibt |
| `server/turniere.js`, `tischrunden.js` | Ablauf der Turniere, Tischrunden | bleibt | bleibt | Wecker werden zu Cloud Tasks, der Rest zu Funktionen |
| `server/store.js` | Datenbank | bleibt | **ersetzt** durch `store-firestore.js` | wie Stufe 2 |
| `server/index.js`, `http.js` | WebSocket, Dateien | bleibt | bleibt, Dateien kommen von Hosting | entfällt |
| `server/think-pool.js`, `think-worker.js` | KI in Threads | bleibt | bleibt | eigene Funktion |
| `app/net/backend.js` | wählt den Online-Dienst | bleibt | bleibt | **neue Klasse** neben `selfhost.js` |

---

## Stufe 1: Derselbe Container auf Cloud Run

```
gcloud run deploy kartenkammer --source . --region europe-west3 --allow-unauthenticated \
  --min-instances 1 --max-instances 1 --no-cpu-throttling --memory 1Gi \
  --timeout <höchster erlaubter Wert> --set-env-vars KK_TRUST_PROXY=1
```

In `app/config.js` dann `server: 'wss://<adresse-des-dienstes>/ws'`.

Darauf kommt es an:

- **Genau eine Instanz** (`--min-instances 1 --max-instances 1`). Lobbys und Partien liegen im Arbeitsspeicher. Zwei Instanzen wüssten nichts voneinander.
- **Turniere brauchen eine Uhr.** Einlass, Beginn und Pausen stellt der Server selbst. Auch deshalb muss genau eine Instanz dauerhaft laufen. Der Zeitplan (`KK_TURNIERE`) gehört in den Container oder wird als Geheimnis bzw. Konfigurationsdatei eingehängt.
- **Prozessor immer an** (`--no-cpu-throttling`). Zeitlimits, KI-Züge und Lebenszeichen laufen auch zwischen zwei Nachrichten.
- **Verbindungen reißen regelmäßig ab.** Für Cloud Run ist eine WebSocket-Verbindung eine sehr lange Anfrage, und die hat eine Höchstdauer. Die App verbindet sich neu und bekommt den Tisch zurück. Aktuelle Grenze: [WebSockets auf Cloud Run](https://docs.cloud.google.com/run/docs/triggering/websockets) und [Request timeout](https://docs.cloud.google.com/run/docs/configuring/request-timeout).
- **Die Datenbank ist flüchtig.** Das Dateisystem des Containers ist nach einem Neustart leer, damit auch die Bestenliste. Ein eingehängter Cloud-Storage-Ordner ist kein Ausweg, weil SQLite verlässliche Dateisperren braucht. Zum Ausprobieren reicht Stufe 1, für den Betrieb brauchst du Stufe 2.

---

## Stufe 2: Firestore und Hosting

### Der Speicher

Neue Datei `server/store-firestore.js` mit denselben Methoden wie `SqliteStore`. Alle sind schon `async`. Der Test „Speicher“ in `server/tests/bausteine.test.js` läuft über jede Umsetzung: Trage die neue dort ein (gegen den Firestore-Emulator), dann weißt du, wann sie fertig ist.

| Sammlung | Dokument | Felder |
|---|---|---|
| `players` | Spieler-ID | `name, country, avatar, tokenHash, seen, rated` |
| `ratings` | `spiel_modus_zeitraum_spieler` | `game, mode, period, player, rating, games, wins, best`, dazu Kopien von `name, country, avatar` |
| `matches` | Partie-ID | `game, mode, at, expiresAt` |
| `days` | `gruppe_tag_spiel` | `count, expiresAt` |
| `tournaments` | Turnier-ID | Plan, Zeiten, Zustand, Teilnehmer mit Punkten als Liste, `startsAt, state, expiresAt` |
| `tournaments/{id}/legs` | Nummer des Durchgangs | Begegnungen mit Plätzen, Punkten und Platzierung |
| `circles` | Runden-ID | `name, game, options, results, entry, codeHash, members` (Liste der Spieler-IDs), Tabelle, `lastAt, expiresAt` |
| `circles/{id}/games` | Partie-ID | `at, seats, points, placement, score` |
| `reports` | automatisch | `at, game, reporter, offender, offenderName, text, reason, expiresAt` |
| `tournaments` | Turnier-ID | `plan, game, state, starts, data, expiresAt`, dazu `winner` als Kopie für die Liste |
| `tournaments/{id}/people` | Nummer | `player, place, data`, dazu Kopien von `name, country, avatar` |
| `orders` | automatisch | `at, tournament, action, detail`, Aufträge von `server/turniere.mjs` |
| `notes` | Schlüssel | `value` |
| `circles` | Runden-ID | `code, name, game, open, closed, created, last, games, members, data, expiresAt` |
| `circles/{id}/people` | Nummer | `player, state, owner, joined`, dazu Kopien von `name, country, avatar` |
| `circles/{id}/scores` | `zeitraum_nummer` | `games, wins, score, points, best` |
| `circles/{id}/games` | Partie-ID | `at, data` |

Turniere und Tischrunden liest und schreibt nur der Server, die App bekommt sie wie bisher über ihn. Teilnehmer stehen als Liste im Turnier: Ein Dokument darf 1 MiB groß sein, 200 Teilnehmer brauchen davon etwa 40 KB. Jede Änderung ist ein Schreibvorgang, ein Turnier mit 48 Leuten und vier Durchgängen kommt auf ein paar Hundert.

Unterschiede zu SQLite:

- **Keine Verknüpfungen.** Name, Land und Figur stehen deshalb als Kopie in `ratings` und bei den Teilnehmern von Turnieren und Runden (`people`). Ändert jemand sein Profil, muss `updatePlayer` alle seine Zeilen mitändern. Löscht er sich, muss `deletePlayer` sie dort überall leeren, sonst bleibt der Name stehen. Dafür braucht `people` einen Index über alle Sammlungen dieses Namens (`collectionGroup`) auf `player`.
- **`saveTournament` und `saveCircle`** ersetzen immer den ganzen Stand. In Firestore besser nur schreiben, was sich geändert hat, denn jedes Dokument kostet. `addCircleGame` wird eine `runTransaction` mit `increment()`.
- **`recordMatch`** wird eine `runTransaction`: erst alles lesen (Partie, Tageszähler, alle Wertungen), dann mit `settle()` aus `store.js` rechnen, dann schreiben. Firestore verlangt genau diese Reihenfolge.
- **Der eigene Platz** ist eine `count()`-Abfrage über alle mit höherer Wertung.
- **Zusammengesetzte Indizes** auf `game, mode, period, rating, best`, einmal mit und einmal ohne `country`.
- **`prune`** übernimmt für `matches`, `days` und `reports` die Ablaufregel (TTL) auf `expiresAt`.

In `server/index.js` wird aus `SqliteStore.open(…)` dann `new FirestoreStore()`. Nur der Server greift auf Firestore zu, also bleibt für Browser alles gesperrt:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} { allow read, write: if false; }
  }
}
```

### Die App

`firebase deploy --only hosting` mit einer `firebase.json`, die nur die App veröffentlicht:

```json
{
  "hosting": {
    "public": ".",
    "ignore": ["firebase.json", "**/.*", "**/node_modules/**", "server/**", "tests/**", "tools/**", "Dockerfile", "docker-compose.yml", "package*.json"]
  }
}
```

Die App spricht den Server weiter direkt über seine `wss://`-Adresse an, nicht über Hosting.

### Vorhandene Daten mitnehmen

Einmaliges Skript: `players` und `ratings` aus der SQLite-Datei lesen und nach Firestore schreiben. `tokenHash` mitkopieren, dann behalten alle ihren Namen und ihre Wertung.

---

## Stufe 3: Ohne stehenden Server

Firestore führt weiter Spieler und Wertungen. Die laufenden Tische liegen in der Realtime Database, weil sie viele kleine Änderungen schneller verteilt. Jede Aktion wird ein Funktionsaufruf.

### Protokoll und seine Entsprechung

| Protokoll | Firebase |
|---|---|
| `hello`, `token` | Firebase Authentication, anonyme Anmeldung; `uid` ersetzt die Spieler-ID |
| `profile`, `forget` | Funktionen `setProfile`, `forget` |
| `lobbies.watch` → `lobbies` | Listener auf `/public/lobbies` |
| `lobby.create`, `join`, `quick`, `solo`, `seat`, `config`, `kick`, `start`, `leave` | je eine aufrufbare Funktion |
| `lobby` | Listener auf `/tables/{id}/lobby` |
| `game` | Listener auf `/tables/{id}/views/{uid}` |
| `act` | Funktion `act`: Tisch laden, prüfen, ziehen, für jeden Sitz die Sicht schreiben |
| `ready`, `rematch` | Funktionen |
| `chat` | Funktion `chat` (prüft Freitext und Rate), Listener auf `/tables/{id}/chat` |
| `report`, `board` | Funktionen |
| `deadline`, KI-Bedenkzeit, Pausen | Cloud Tasks: „ruf `tick` um diese Uhrzeit auf“ |
| online / offline | `onDisconnect()` der Realtime Database |

Die neue Klasse in `app/net/` hat dieselben Methoden und Ereignisse wie `SelfhostBackend` in `app/net/selfhost.js`. Die Oberfläche merkt davon nichts.

### Der Tisch zwischen zwei Aufrufen

`Table.snapshot()` und `Table.restore()` aus `core/runtime.js` speichern den vollständigen Zustand als JSON. Zwei Dinge dabei beachten:

- **Gleichzeitige Züge:** Jede Änderung braucht eine Transaktion auf `seq`, sonst überschreiben sich zwei Spieler.
- **Zufall:** `match.js` ersetzt den Zufall des Kerns durch den des Betriebssystems, weil sich aus 32 Bit Startwert fremde Karten errechnen ließen. Nach `Table.restore()` ist wieder der einfache Zufall aktiv. Die Klasse `ServerTable` muss also mit umziehen und nach dem Laden erneut greifen.

### Sicherheitsregeln (Entwurf)

Der wichtigste Satz: **Der vollständige Tisch mit allen Karten darf nie lesbar sein.** Jeder liest nur die Sicht seines eigenen Sitzes, und niemand schreibt direkt.

```json
{
  "rules": {
    ".read": false,
    ".write": false,
    "public": { "lobbies": { ".read": "auth != null" } },
    "tables": {
      "$id": {
        "lobby":  { ".read": "auth != null && root.child('tables/' + $id + '/members/' + auth.uid).exists()" },
        "chat":   { ".read": "auth != null && root.child('tables/' + $id + '/members/' + auth.uid).exists()" },
        "views":  { "$uid": { ".read": "auth != null && auth.uid === $uid" } },
        "online": { "$uid": { ".write": "auth != null && auth.uid === $uid && root.child('tables/' + $id + '/members/' + auth.uid).exists()", ".validate": "newData.isBoolean()" } }
      }
    }
  }
}
```

`/tables/{id}/state` (alle Karten) und `/tables/{id}/secret` (Passwort-Prüfsumme) stehen absichtlich nicht darin und sind damit gesperrt. Funktionen benutzen das Admin-SDK, für sie gelten die Regeln nicht.

### Was schwieriger wird

- **Spürbare Verzögerung:** Ein Zug braucht einen Funktionsaufruf statt einer offenen Leitung. Nach einer Pause kommt der Kaltstart dazu.
- **Ablauf in Schritten:** Stich einsammeln, KI-Zug, nächster KI-Zug sind heute Wecker in einem Programm. Dort ist jeder Schritt ein eigener Aufruf mit Laden und Speichern.
- **Ratengrenzen** liegen heute im Arbeitsspeicher und müssen in die Datenbank oder an App Check abgegeben werden.

---

## Was kostet Geld?

Preise und Freikontingente ändern sich, deshalb stehen hier keine Zahlen. Verbindlich sind [Firebase Pricing](https://firebase.google.com/pricing), die [Tarif-Übersicht](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans), [Firestore-Abrechnung](https://firebase.google.com/docs/firestore/pricing) und [Limits der Realtime Database](https://firebase.google.com/docs/database/usage/limits).

Womit du rechnen musst:

- **Cloud Run, Cloud Functions und Cloud Tasks** brauchen ein Projekt mit hinterlegter Zahlungsart (Tarif Blaze).
- **Stufe 1 und 2: Die Instanz läuft rund um die Uhr** und kostet auch, wenn niemand spielt. Das ist der größte Posten. Frankfurt (`europe-west3`) liegt in einer teureren Preisstufe als Belgien (`europe-west1`), beide sind in der EU. Zum Rechnen: Listenpreis je Prozessorsekunde und je GiB-Sekunde mal 2,6 Millionen Sekunden im Monat, abzüglich Freikontingent. Ein kleiner Mietserver ist dafür oft günstiger, rechne beides durch.
- **Firestore** zählt gelesene und geschriebene Dokumente. Eine Bestenliste mit 100 Zeilen sind 100 Lesevorgänge bei jedem Öffnen. Ein Zwischenspeicher von einer Minute im Server spart fast alles davon.
- **Realtime Database** zählt übertragene Daten. Ein Spielstand ist rund 2 bis 3 KB groß, je Sitz und je Änderung (gemessen mit `server/lasttest.mjs`).
- **Cloud Functions** zählt Aufrufe und Rechenzeit. Eine starke KI rechnet bis zu einer halben Sekunde je Zug.

Richte vor dem ersten Start eine Budgetwarnung ein. Sie benachrichtigt nur, sie schaltet nichts ab.

## Checkliste für Stufe 2

1. Firebase-Projekt anlegen, Region in Europa wählen, Budgetwarnung einrichten.
2. `server/store-firestore.js` schreiben, Speicher-Test gegen den Emulator grün bekommen.
3. `server/index.js`: Speicher über eine Umgebungsvariable wählbar machen, damit Selbsthosten weiter geht.
4. Container auf Cloud Run bringen, `/health` prüfen, eine Partie zu zweit spielen.
5. Daten aus SQLite übertragen.
6. App auf Hosting veröffentlichen, `app/config.js` umstellen, `KK_ORIGINS` auf die neue Adresse setzen.
7. Datenschutzhinweise anpassen: Google ist jetzt Auftragsverarbeiter.
