# Eigener Server

Ein einziges Programm liefert die App aus **und** führt die Online-Tische: Lobbys, KI-Mitspieler, Chat, Bestenliste. Wer die Adresse des Servers im Browser öffnet, hat sofort die komplette Kartenkammer.

| Was du willst | Weg | Aufwand |
|---|---|---|
| Ausprobieren, im Heimnetz spielen | [1. Direkt mit Node](#1-direkt-mit-node) | 5 Minuten |
| Dauerbetrieb auf NAS, Mini-PC oder Mietserver | [2. Docker Compose](#2-docker-compose) | 10 Minuten |
| Freunde von überall | zusätzlich [3. Aus dem Internet](#3-aus-dem-internet) | 30 bis 60 Minuten |
| App auf GitHub Pages, Tische auf deinem Server | zusätzlich [4. GitHub Pages](#4-app-auf-github-pages-tische-auf-deinem-server) | 10 Minuten |

---

## 1. Direkt mit Node

Du brauchst [Node.js](https://nodejs.org) ab Version 22.13.

```
git clone https://github.com/semock001/Kartenkammer.git
cd Kartenkammer
npm install
npm start
```

Der Server meldet seine Adressen:

```
Kartenkammer 1.0.0 läuft. Spiele: doppelkopf, offiziersskat, skat
Im Browser öffnen: http://localhost:8787
Im selben Netz:    http://192.168.1.20:8787
```

Die zweite Adresse funktioniert auf jedem Handy im selben WLAN. Wenn nicht, blockt meist die Firewall des Rechners: eingehende Verbindungen auf Port 8787 erlauben.

Beenden mit `Strg+C`. Die Datenbank liegt in `server/data/`.

**Anderer Port:** `PORT=8080 npm start`, in der Windows-PowerShell `$env:PORT=8080; npm start`.

### Einstellungen

Alles läuft über Umgebungsvariablen. Keine davon ist Pflicht.

| Variable | Bedeutung | Standard |
|---|---|---|
| `PORT` | Port | `8787` |
| `HOST` | Netzwerkadresse, `127.0.0.1` heißt nur dieser Rechner | alle |
| `KK_DATA` | Ordner der Datenbank | `server/data` |
| `KK_PACKS` | Ordner mit eigenen Paketen ([Paketformat](PAKETFORMAT.md)) | keiner |
| `KK_NAME` | Name des Servers in der App | `Kartenkammer` |
| `KK_ORIGINS` | Webseiten, die sich verbinden dürfen, durch Komma getrennt | alle |
| `KK_TRUST_PROXY` | `1`, wenn genau ein Reverse Proxy davorsteht (Abschnitt 3) | aus |

**Eigene Pakete:** Lege den Paketordner in einen Sammelordner und zeige mit `KK_PACKS` darauf. Die Pakete erscheinen nach einem Neustart bei allen, die deinen Server benutzen. Der Code eines Spielpakets läuft auf deinem Server **mit vollen Rechten**, anders als beim Import in der App. Installiere nur Pakete, deren Code du kennst.

---

## 2. Docker Compose

Du brauchst Docker mit Compose. Im Projektordner:

```
docker compose up -d
```

Das baut das Image, startet den Server und lässt ihn nach einem Neustart des Rechners von selbst wieder anlaufen. Adresse: `http://<dein-rechner>:8787`.

| Befehl | Wirkung |
|---|---|
| `docker compose ps` | läuft er? `healthy` heißt gesund |
| `docker compose logs -f` | Meldungen mitlesen, Ende mit `Strg+C` |
| `docker compose down` | anhalten, die Daten bleiben |
| `docker compose down -v` | anhalten und **alle Daten löschen** |

Einstellungen kommen in eine Datei `.env` neben `docker-compose.yml`:

```
KK_NAME=Stammtisch Nord
KK_PORT=8787
```

Nach einer Änderung noch einmal `docker compose up -d`.

**Eigene Pakete:** Ordner `pakete/` neben `docker-compose.yml` anlegen, Paketordner hineinlegen, `KK_PACKS=/pakete` in die `.env` schreiben, `docker compose up -d` und danach bei jeder Änderung `docker compose restart`.

---

## 3. Aus dem Internet

Zwei Wege. Beide liefern HTTPS, das du auf jeden Fall willst: Ohne HTTPS warnt der Browser, die App lässt sich nicht installieren, und Abschnitt 4 funktioniert gar nicht.

| | A: Caddy | B: Cloudflare Tunnel |
|---|---|---|
| Portfreigabe am Router | ja, 80 und 443 | nein |
| Eigene Domain | ja | ja, sie muss bei Cloudflare verwaltet werden |
| Eigene öffentliche Adresse nötig | ja | nein, geht auch bei DS-Lite und Mobilfunk |
| Wer sieht den Datenverkehr | nur du | auch Cloudflare |

### A: Caddy als Reverse Proxy

Caddy nimmt die Verbindungen von außen an, holt sich selbst ein Zertifikat und reicht alles an die Kartenkammer weiter.

1. **Domain:** Lege beim Anbieter deiner Domain einen Eintrag an, der auf deine öffentliche Adresse zeigt, z. B. `karten.example.de` als `A` (IPv4) und/oder `AAAA` (IPv6). Wechselt deine Adresse zu Hause täglich, nimm einen DynDNS-Dienst, die meisten Router können das.
2. **Router:** Leite Port 80 und 443 auf den Rechner mit Docker weiter.
3. **`.env`:**
   ```
   KK_DOMAIN=karten.example.de
   KK_TRUST_PROXY=1
   KK_BIND=127.0.0.1
   ```
   `KK_TRUST_PROXY=1` sagt dem Server, dass die echte Adresse der Besucher von Caddy kommt. Sonst gelten die Ratengrenzen für alle zusammen. `KK_BIND=127.0.0.1` schließt den direkten Zugang über Port 8787, damit niemand an Caddy vorbeikommt.
4. **Start:** `docker compose --profile https up -d`
5. **Prüfen:** `https://karten.example.de/health` zeigt `{"ok":true,…}`.

Klappt das Zertifikat nicht, steht der Grund in `docker compose logs caddy`. Meistens zeigt die Domain noch nicht auf deine Adresse oder Port 80 kommt nicht an.

Ohne Docker geht dasselbe mit einem installierten Caddy: `caddy reverse-proxy --from karten.example.de --to localhost:8787` und dazu `KK_TRUST_PROXY=1 HOST=127.0.0.1 npm start`.

### B: Cloudflare Tunnel

Ein kleines Programm baut von innen eine Verbindung zu Cloudflare auf. Dein Router bleibt zu.

1. Lege bei Cloudflare ein Konto an und füge deine Domain hinzu.
2. Öffne im Bereich **Zero Trust** die **Tunnel** und lege einen neuen an (Art „Cloudflared“). Cloudflare zeigt dir einen Befehl mit einem langen Token. (Menüs heißen dort gelegentlich anders.)
3. Trage im Tunnel einen öffentlichen Hostnamen ein: `karten.example.de`, Dienst `HTTP`, Adresse `kartenkammer:8787`.
4. `.env`:
   ```
   TUNNEL_TOKEN=das-lange-token
   KK_TRUST_PROXY=1
   KK_BIND=127.0.0.1
   ```
5. `docker compose --profile tunnel up -d`, dann `https://karten.example.de/health` prüfen.

Das Token ist ein Geheimnis: Die Datei `.env` gehört **nicht** ins Git-Repository.

**Nur kurz etwas vorführen?** Mit installiertem `cloudflared` reicht `cloudflared tunnel --url http://localhost:8787`. Du bekommst eine zufällige Adresse, die gilt, bis du das Fenster schließt.

---

## 4. App auf GitHub Pages, Tische auf deinem Server

GitHub Pages kann nur Dateien ausliefern, keine Tische führen. Die App von dort kann sich aber mit deinem Server verbinden.

1. Dein Server ist per HTTPS erreichbar (Abschnitt 3).
2. In `app/config.js`:
   ```js
   server: 'wss://karten.example.de/ws',
   ```
3. Änderung veröffentlichen, Seite neu laden.
4. Wenn nur deine Seiten sich verbinden dürfen, in der `.env`: `KK_ORIGINS=https://semock001.github.io,https://karten.example.de`. Gemeint ist die Adresse ohne Pfad. Vergiss die Adresse des Servers selbst nicht, sonst funktioniert die dort ausgelieferte App nicht mehr.

### Warum `wss://` und nicht `ws://`?

`ws://` ist unverschlüsselt wie `http://`, `wss://` verschlüsselt wie `https://`. Eine Seite, die über `https://` geladen wurde, darf nur verschlüsselte Verbindungen öffnen. Alles andere blockt der Browser, ohne dass die App etwas dagegen tun kann. GitHub Pages läuft immer über `https://`, also muss auch dein Server verschlüsselt erreichbar sein.

Daraus folgt:

- Das Zertifikat muss zur Domain passen. `wss://` mit einer nackten IP-Adresse klappt deshalb in der Regel nicht.
- Von GitHub Pages aus erreichst du keinen Server, der nur im Heimnetz ohne Zertifikat läuft. Öffne dort stattdessen direkt `http://192.168.1.20:8787`: Die App kommt dann vom selben Server und darf `ws://` benutzen.

---

## 5. Betrieb

### Sichern

Alles, was zählt, steht in einer Datei: `kartenkammer.db`. Kopiere sie nicht einfach bei laufendem Server, sondern so:

```
node server/verwalten.mjs sichern
```

Mit Docker, danach die Sicherung aus dem Container holen:

```
docker compose exec kartenkammer node server/verwalten.mjs sichern /data/sicherung.db
docker compose cp kartenkammer:/data/sicherung.db ./sicherung-heute.db
docker compose exec kartenkammer rm /data/sicherung.db
```

### Zurückspielen

```
docker compose cp ./sicherung-heute.db kartenkammer:/data/sicherung.db
docker compose stop kartenkammer
docker compose run --rm kartenkammer node server/verwalten.mjs zurueckspielen /data/sicherung.db
docker compose up -d
```

Ohne Docker: Server beenden, `node server/verwalten.mjs zurueckspielen <datei>`, Server starten. Die bisherige Datenbank bleibt als `kartenkammer.db.alt` liegen.

### Aktualisieren

Erst sichern, dann:

```
git pull
npm install && npm start            # ohne Docker
docker compose up -d --build        # mit Docker, bei Abschnitt 3 mit --profile
```

Ein Neustart beendet laufende Partien, sie werden nicht gewertet. Die App verbindet sich danach von selbst neu.

### Gemeldete Nachrichten und Spieler

```
node server/verwalten.mjs meldungen           # was gemeldet wurde, neueste zuerst
node server/verwalten.mjs spieler <name>      # ID eines Spielers finden
node server/verwalten.mjs loeschen <id>       # Spieler samt Wertungen löschen
```

Mit Docker jeweils `docker compose exec kartenkammer` davorsetzen. Eine Sperre gibt es nicht: Weil es keine Konten gibt, könnte sich jeder einfach neu anmelden.

### Fehlersuche

| Beobachtung | Ursache und Abhilfe |
|---|---|
| `Der Port ist schon belegt` | Der Server läuft schon, oder ein anderes Programm nutzt den Port. `PORT=8788 npm start` |
| `Diese Node-Version … bringt SQLite nicht mit` | Node auf 22.13 oder neuer aktualisieren |
| `Paket … übersprungen: …` | Der Grund steht dahinter. Genauer: `node tools/pruefen.mjs <ordner>` |
| App lädt, aber „kein Server“ | `app/config.js` prüfen: `'auto'` nur, wenn die App vom selben Server kommt |
| `/health` geht, die Verbindung nicht | Ein vorgeschalteter Proxy lässt WebSockets nicht durch. Bei nginx fehlen dann die Zeilen für `Upgrade` und `Connection`. |
| Verbindung mit Status 403 abgelehnt | Die Adresse der Seite fehlt in `KK_ORIGINS` |
| Viele Spieler sehen „zu schnell hintereinander“ | `KK_TRUST_PROXY=1` fehlt. Der Server hält alle für einen einzigen Besucher und schreibt dazu einen Hinweis ins Log. |
| KI zieht langsam oder schwach | Zu wenig Rechenleistung. Wartet ein Zug länger als 3 Sekunden, rechnet die KI ihn auf Stufe 1. |

### Wie viel schafft ein Server?

Gemessen auf 2 Prozessorkernen, auf denen gleichzeitig andere Programme liefen: 40 Tische Doppelkopf, je ein Mensch gegen drei KIs auf höchster Stufe. Antwort auf einen eigenen Zug im Mittel unter 1 ms (ohne Netz), längste Wartezeit eines KI-Zugs 1,7 Sekunden, etwa ein halber Kern Auslastung, 170 MB Arbeitsspeicher. Bei 100 solchen Tischen wird die Rechenzeit der KI knapp: Ein KI-Zug dauert dann um die 2 Sekunden. Tische nur mit Menschen brauchen kaum Rechenzeit, weil keine KI rechnet.

Selbst messen (im Projektordner, nicht im Container): `node server/lasttest.mjs --tische 40 --spiel doppelkopf --stufe 3`

### Was der Server speichert

Das brauchst du für deine Datenschutzhinweise:

- Je Spieler: gewählter Name, Land, Figur, eine zufällige Kennung, Datum der letzten Anmeldung, Wertungen. Kein Konto, keine E-Mail.
- Das geheime Wiedererkennungs-Token nur als Prüfsumme.
- Je Partie: Spiel, Zeitpunkt und eine Prüfsumme der Beteiligten. Wird nach 40 Tagen gelöscht.
- Gemeldete Chat-Nachrichten mit Name und Grund, 180 Tage. Alle anderen Nachrichten werden nie gespeichert.
- IP-Adressen stehen weder in der Datenbank noch im Log. Für die Ratengrenzen liegt eine Prüfsumme im Arbeitsspeicher, die ein Neustart wertlos macht. Dein Reverse Proxy oder Cloudflare hat eigene Regeln.
- Spieler ohne Wertung verschwinden nach 90 Tagen, mit Wertung nach zwei Jahren ohne Anmeldung. Jeder kann sich in der App sofort selbst löschen.
