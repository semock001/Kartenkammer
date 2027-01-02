# Eigener Server

Ein einziges Programm liefert die App aus **und** führt die Online-Tische: Lobbys, KI-Mitspieler, Chat, Bestenliste, Turniere und Tischrunden. Wer die Adresse des Servers im Browser öffnet, hat sofort die komplette Kartenkammer.

| Was du willst | Weg | Aufwand |
|---|---|---|
| Ausprobieren, im Heimnetz spielen | [1. Direkt mit Node](#1-direkt-mit-node) | 5 Minuten |
| Dauerbetrieb auf NAS, Mini-PC oder Mietserver | [2. Docker](#2-docker) | 5 Minuten |
| Dauerbetrieb auf Proxmox | [2. Docker, Abschnitt Proxmox](#proxmox) | 5 bis 15 Minuten |
| Freunde von überall | zusätzlich [3. Aus dem Internet](#3-aus-dem-internet) | 30 bis 60 Minuten |
| App auf GitHub Pages, Tische auf deinem Server | zusätzlich [4. GitHub Pages](#4-app-auf-github-pages-tische-auf-deinem-server) | 10 Minuten |
| Turniere zu festen Zeiten | zusätzlich [6. Turniere](#6-turniere) | 10 Minuten |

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
Kartenkammer 1.1.1 läuft. Spiele: doppelkopf, offiziersskat, skat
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
| `KK_CERT`, `KK_KEY` | Zertifikat und Schlüssel für HTTPS auf demselben Port (Abschnitt 3 A) | `tls/fullchain.pem` und `tls/privkey.pem` im Datenordner |
| `KK_TURNIERE` | Datei mit den Zeitplänen der Turniere (Abschnitt 6) | `turniere.json` im Ordner der Datenbank |

**Eigene Pakete:** Lege den Paketordner in einen Sammelordner und zeige mit `KK_PACKS` darauf. Die Pakete erscheinen nach einem Neustart bei allen, die deinen Server benutzen. Der Code eines Spielpakets läuft auf deinem Server **mit vollen Rechten**, anders als beim Import in der App. Installiere nur Pakete, deren Code du kennst.

---

## 2. Docker

Der Server ist fertig verpackt, für PC und ARM (Raspberry Pi ab 64 Bit): `ghcr.io/semock001/kartenkammer`. Ein Befehl genügt:

```
docker run -d --name kartenkammer --restart unless-stopped -p 8787:8787 -v kartenkammer:/data ghcr.io/semock001/kartenkammer
```

Danach `http://<dein-rechner>:8787` öffnen. Nach einem Neustart des Rechners läuft er von selbst wieder an. Alles, was bleiben soll, liegt im Ordner `/data`.

### Mit Docker Compose

Bequemer, wenn du etwas einstellen oder den Server ins Internet stellen willst. Du brauchst nur eine Datei, nicht das ganze Projekt:

```
mkdir kartenkammer && cd kartenkammer
curl -O https://raw.githubusercontent.com/semock001/Kartenkammer/main/docker-compose.yml
docker compose up -d
```

| Befehl | Wirkung |
|---|---|
| `docker compose ps` | läuft er? `healthy` heißt gesund |
| `docker compose logs -f` | Meldungen mitlesen, Ende mit `Strg+C` |
| `docker compose pull && docker compose up -d` | neue Fassung holen |
| `docker compose down` | anhalten, die Daten bleiben |
| `docker compose down -v` | anhalten und **alle Daten löschen** |

Einstellungen kommen in eine Datei `.env` neben `docker-compose.yml`:

```
KK_NAME=Stammtisch Nord
KK_PORT=8787
```

Nach einer Änderung noch einmal `docker compose up -d`.

**Eigene Pakete:** Ordner `pakete/` neben `docker-compose.yml` anlegen, Paketordner hineinlegen, `KK_PACKS=/pakete` in die `.env` schreiben, `docker compose up -d` und danach bei jeder Änderung `docker compose restart`.

**Selbst bauen:** Projekt mit `git clone` holen, in `docker-compose.yml` das `#` vor `build: .` entfernen, `docker compose up -d --build`.

### Welcher Port?

Genau einer: **8787/TCP**. App, Partien, Chat, Turniere und Bestenliste laufen alle darüber, mit und ohne HTTPS. Der Server braucht weder 80 noch 443, ein Webserver auf demselben Rechner stört also nicht.

- **Anderer Port:** in `.env` `KK_PORT=9000`, bei `docker run` statt `-p 8787:8787` die linke Zahl ändern: `-p 9000:8787`.
- **Nur im Heimnetz:** 8787 in der Firewall des Rechners für das LAN erlauben, am Router nichts tun.
- **Aus dem Internet:** 8787 am Router oder in der Firewall auf den Rechner weiterleiten und HTTPS einschalten (Abschnitt 3).
- **Nach außen** baut der Server keine Verbindungen auf, außer du richtest das Kontaktformular ein (Abschnitt 5). Dann spricht er mit deinem Mail-Anbieter über Port 587 oder 465.

### Proxmox

Zwei Wege. Beide brauchen nur 1 Kern und 512 MB, für viele Tische mit starken KI-Gegnern lieber 2 Kerne.

| | A: Image direkt | B: Docker in einer kleinen VM |
|---|---|---|
| Proxmox | ab 9.1 | jede |
| Aufwand | am kleinsten, kein Docker nötig | eine VM mehr |
| Reife | Proxmox nennt das noch eine Vorschau (Stand Ende 2026) | bewährt, so empfiehlt es Proxmox für Docker |
| HTTPS für draußen | Zertifikat nach `/data/tls` legen (Abschnitt 3 A) | ebenso, oder Ordner vom Rechner einbinden |

**A: Image direkt**

1. Links einen Speicher wählen, der Vorlagen aufnimmt (meist `local`), dann **CT Templates** → **Pull from OCI Registry**. Als Adresse `ghcr.io/semock001/kartenkammer` eintragen, Fassung `latest`, herunterladen.
2. **Create CT**: Name `kartenkammer`, unprivilegiert lassen, als Vorlage das geladene Image.
3. Bei **Disks** neben der Hauptplatte (2 GB) mit **Add** einen zweiten Platz anlegen: Pfad `/data`, 1 GB, Haken bei **Backup**. Dort liegt die Datenbank. Ohne ihn ist beim nächsten Update alles weg.
4. 1 bis 2 Kerne, 512 MB Speicher, Netzwerk wie bei deinen anderen Containern (DHCP oder feste Adresse).
5. Starten und `http://<adresse-des-containers>:8787` öffnen. In den Optionen „Start at boot“ einschalten.

Dasselbe auf der Kommandozeile (Nummer, Speicher und Knoten anpassen):

```
pvesh create /nodes/$(hostname)/storage/local/oci-registry-pull --reference ghcr.io/semock001/kartenkammer:latest
pct create 120 local:vztmpl/kartenkammer_latest.tar --hostname kartenkammer --unprivileged 1 --cores 2 --memory 512 \
  --rootfs local-lvm:2 --mp0 local-lvm:1,mp=/data,backup=1 --net0 name=eth0,bridge=vmbr0,ip=dhcp --onboot 1
pct start 120
```

Einstellungen wie `KK_NAME` stehen im Container unter **Options → Environment**. Turniere einrichten: `pct exec 120 -- cp /data/turniere.beispiel.json /data/turniere.json`, zum Bearbeiten mit `pct pull 120 /data/turniere.json turniere.json` holen und mit `pct push 120 turniere.json /data/turniere.json` zurücklegen (Abschnitt 6).

Neue Fassung: Image noch einmal laden, einen neuen Container daraus anlegen und die Platte mit `/data` vom alten auf den neuen umhängen (beim alten Container **Resources → Mount Point → Volume Action → Reassign Owner**). Vorher sichern.

**B: Docker in einer kleinen VM**

1. VM mit Debian anlegen: 1 bis 2 Kerne, 1 GB Speicher, 10 GB Platte, bei der Installation nur „SSH-Server“ und „Standard-Systemwerkzeuge“.
2. Darin Docker einrichten: `curl -fsSL https://get.docker.com | sh`
3. Die drei Zeilen aus „Mit Docker Compose“ oben ausführen. Fertig.

Ein Debian-Container (LXC) statt der VM geht auch und spart Speicher. Dafür in seinen Optionen unter **Features** „Nesting“ und „keyctl“ einschalten.

---

## 3. Aus dem Internet

Ohne weiteres Zutun läuft das Spiel unter `http://<öffentliche-adresse>:8787`, sobald der Port weitergeleitet ist. Zum Ausprobieren reicht das. Unverschlüsselt kann aber unterwegs jeder mitlesen, die App lässt sich nicht installieren, und die App auf GitHub Pages sowie die Android-App können sich nicht verbinden. Dafür brauchst du HTTPS:

| | A: Zertifikat im Spielserver | B: vorhandener Webserver | C: Caddy | D: Cloudflare Tunnel |
|---|---|---|---|---|
| Passt, wenn | du schon ein Zertifikat hast oder den Spielserver getrennt halten willst | du den Webserver selbst einstellst und eine Adresse ohne Portnummer willst | sonst nichts auf 80 und 443 läuft | du keinen Port öffnen kannst oder willst |
| Offene Ports | 8787 (frei wählbar) | keine neuen | 80 und 443 | keine |
| Adresse | `https://example.de:8787` | `https://karten.example.de` | `https://karten.example.de` | `https://karten.example.de` |
| Wer sieht den Datenverkehr | nur du | nur du | nur du | auch Cloudflare |

Ein Zertifikat gilt für einen Namen. Du brauchst also in jedem Fall eine Domain, die auf deine öffentliche Adresse zeigt.

### A: Zertifikat im Spielserver

Der Server spricht auf seinem einen Port HTTPS, sobald er ein Zertifikat findet. Du brauchst zwei Dateien: das Zertifikat mit der ganzen Kette (`fullchain.pem`) und den Schlüssel (`privkey.pem`). Es darf dasselbe sein, das dein Webserver für seine Domain benutzt: Die Portnummer spielt für ein Zertifikat keine Rolle.

**Liegt das Zertifikat auf demselben Rechner** (bei certbot unter `/etc/letsencrypt`), gibst du es dem Container nur zum Lesen:

```
docker run -d --name kartenkammer --restart unless-stopped -p 8787:8787 -v kartenkammer:/data \
  -v /etc/letsencrypt:/etc/letsencrypt:ro \
  -e KK_CERT=/etc/letsencrypt/live/example.de/fullchain.pem \
  -e KK_KEY=/etc/letsencrypt/live/example.de/privkey.pem \
  ghcr.io/semock001/kartenkammer
```

Mit Compose stattdessen in `.env`:

```
KK_CERT_ORDNER=/etc/letsencrypt
KK_CERT=/etc/letsencrypt/live/example.de/fullchain.pem
KK_KEY=/etc/letsencrypt/live/example.de/privkey.pem
```

**Liegt es woanders** (Webserver in einer anderen VM, Proxmox-Container ohne Docker), leg die beiden Dateien in den Datenordner: `/data/tls/fullchain.pem` und `/data/tls/privkey.pem`. Mehr ist nicht einzustellen.

- Mit Docker: `docker exec kartenkammer mkdir -p /data/tls`, dann `docker cp fullchain.pem kartenkammer:/data/tls/` und `docker cp privkey.pem kartenkammer:/data/tls/`.
- Auf Proxmox: `pct exec 120 -- mkdir -p /data/tls`, dann `pct push 120 fullchain.pem /data/tls/fullchain.pem` und `pct push 120 privkey.pem /data/tls/privkey.pem`.

Ein Neustart ist nicht nötig: Der Server sieht jede Minute nach und schreibt dann „HTTPS ist an für example.de, gültig bis …“ ins Protokoll (`docker logs kartenkammer`). Ein erneuertes Zertifikat übernimmt er genauso. Kopierst du es von Hand, denk an die Erneuerung, bei Let's Encrypt alle paar Wochen, am besten als Befehl, den certbot danach selbst ausführt (`--deploy-hook`).

**Prüfen:** `https://example.de:8787/health` zeigt `"https":true`. Wer noch `http://` aufruft, wird umgeleitet.

**Noch kein Zertifikat?** Ohne freien Port 80 oder 443 geht es über einen Eintrag im DNS („DNS-01“): certbot, acme.sh und das ACME-Paket von pfSense können das mit vielen Anbietern selbst. Schritt für Schritt mit acme.sh, hier für eine Domain bei IONOS und den Container `kartenkammer`:

1. **Der Name muss direkt auf deinen Server zeigen:** ein A-Eintrag mit deiner öffentlichen Adresse, ohne `http://` und ohne Port. Eine „Weiterleitung“ beim Domain-Anbieter reicht nicht, die App kann ihr nicht folgen. Ein AAAA-Eintrag muss ebenfalls zu deinem Server führen, sonst lösch ihn. Bis die Änderung überall ankommt, kann es eine Stunde dauern.
2. **Zugang zum DNS:** Bei IONOS unter https://developer.hosting.ionos.de/keys einen API-Schlüssel anlegen. Beim ersten Mal muss die kostenlose „IONOS API“ freigeschaltet werden. Du bekommst Präfix und Verschlüsselung. Andere Anbieter stehen in der [Liste von acme.sh](https://github.com/acmesh-official/acme.sh/wiki/dnsapi).
3. **Zertifikat holen**, als Root auf dem Rechner, auf dem Docker läuft:
   ```
   curl https://get.acme.sh | sh -s email=du@example.de
   export IONOS_PREFIX="…"
   export IONOS_SECRET="…"
   /root/.acme.sh/acme.sh --issue --server letsencrypt --dns dns_ionos -d karten.example.de
   ```
   „Cannot find this domain in your IONOS account“ heißt meistens, dass der Schlüssel nicht stimmt.
4. **An den Spielserver übergeben:**
   ```
   mkdir -p /root/kartenkammer-tls
   /root/.acme.sh/acme.sh --install-cert -d karten.example.de --ecc \
     --fullchain-file /root/kartenkammer-tls/fullchain.pem \
     --key-file /root/kartenkammer-tls/privkey.pem \
     --reloadcmd "docker exec kartenkammer mkdir -p /data/tls && docker cp /root/kartenkammer-tls/. kartenkammer:/data/tls/"
   ```

acme.sh merkt sich alles und erneuert das Zertifikat selbst. Der API-Schlüssel bleibt dafür in `/root/.acme.sh/account.conf` gespeichert.

### B: Hinter dem vorhandenen Webserver

Dein Webserver behält 80 und 443 und reicht einen eigenen Namen, z. B. `karten.example.de`, an den Spielserver weiter. Das Zertifikat für diesen Namen holst du dort wie für deine anderen Seiten. Wichtig ist, dass er auch WebSocket weiterreicht. Setz beim Spielserver `KK_TRUST_PROXY=1` und gib 8787 nur noch für den Webserver frei, nicht mehr fürs Internet.

nginx:

```
server {
  listen 443 ssl;
  server_name karten.example.de;
  ssl_certificate     /etc/letsencrypt/live/karten.example.de/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/karten.example.de/privkey.pem;
  location / {
    proxy_pass http://10.0.0.20:8787;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 1h;
  }
}
```

Apache (Module `proxy`, `proxy_http`, `proxy_wstunnel`, `rewrite`), im VirtualHost für `karten.example.de`:

```
RewriteEngine On
RewriteCond %{HTTP:Upgrade} websocket [NC]
RewriteRule ^/ws$ ws://10.0.0.20:8787/ws [P,L]
ProxyPass        / http://10.0.0.20:8787/
ProxyPassReverse / http://10.0.0.20:8787/
```

Statt `10.0.0.20` die Adresse des Spielservers, auf demselben Rechner `127.0.0.1`.

### C: Caddy, wenn 80 und 443 frei sind

Nur sinnvoll, wenn auf dem Rechner kein anderer Webserver läuft. Caddy nimmt die Verbindungen auf 80 und 443 an, holt sich selbst ein Zertifikat und reicht alles an die Kartenkammer weiter.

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

### D: Cloudflare Tunnel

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

1. Dein Server ist per HTTPS erreichbar (Abschnitt 3), z. B. unter `https://example.de:8787`.
2. In `app/config.js`:
   ```js
   server: 'wss://example.de:8787/ws',     // ohne Portnummer, wenn ein Webserver davorsteht
   ```
   Bei `'auto'` sucht die App den Server unter ihrer eigenen Adresse. Nur die Webseite und die Android-App dieses Projekts nehmen dann den Server aus `home`.
3. Änderung veröffentlichen, Seite neu laden.

   **Ohne Änderung am Code** geht es auch: In der App unter **Einstellungen → Online → Spielserver** „Eigener“ wählen und den Namen eintragen, z. B. `karten.example.de`. `https://` und den Port 8787 ergänzt die App, wenn sie fehlen. Das gilt dann nur auf diesem Gerät. Einladungen von dort führen auf deinen Server.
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
docker compose pull && docker compose up -d   # mit Docker, bei Abschnitt 3 mit --profile
```

Ein Neustart beendet laufende Partien, sie werden nicht gewertet. Die App verbindet sich danach von selbst neu. Ein laufendes Turnier geht nach dem Neustart weiter: Fertige Begegnungen zählen, angefangene beginnen von vorn. War der Server länger als zwei Stunden weg, wird es abgesagt.

Eine ältere Datenbank stellt der Server beim ersten Start selbst um. Zurück auf eine ältere Fassung der Kartenkammer kommst du danach nur mit einer Sicherung von vorher.

### Gemeldete Nachrichten und Spieler

```
node server/verwalten.mjs meldungen           # was gemeldet wurde, neueste zuerst
node server/verwalten.mjs chatsperre <id> 30  # 30 Tage kein Chat für alle und kein Flüstern
node server/verwalten.mjs chatfrei <id>       # Sperre aufheben
node server/verwalten.mjs chatsperren         # wer gerade gesperrt ist
node server/verwalten.mjs spieler <name>      # ID eines Spielers finden
node server/verwalten.mjs loeschen <id>       # Spieler samt Wertungen löschen
node server/verwalten.mjs runden [name]       # Tischrunden suchen, auch private
node server/verwalten.mjs rundeloeschen <id>  # Tischrunde samt Ergebnissen löschen
```

Mit Docker jeweils `docker compose exec kartenkammer` davorsetzen.

Ist ein Postfach eingerichtet (nächster Abschnitt), kommt jede Meldung auch als E-Mail: mit Text, Name, Kennung und dem fertigen Befehl für die Sperre. Gemeldetes vom Tisch, aus dem Chat für alle und aus dem Flüstern landet am selben Ort.

Eine Chatsperre gilt nach spätestens zehn Sekunden, ohne Neustart. Ganz dicht ist sie nicht: Weil es keine Konten gibt, kann sich jemand unter neuer Kennung anmelden. Am eigenen Tisch darf ein Gesperrter weiter schreiben, dort kann ihn der Gastgeber entfernen.

### Impressum, Datenschutz und Kontaktformular

Deine Angaben stehen in `app/betreiber.js`: Name, Anschrift, E-Mail, Hoster und die Adressen, unter denen sie gelten. Auf allen anderen Adressen zeigt die App Vorlagen mit Lücken. Mit dem fertigen Image legst du eine eigene Fassung der Datei darüber: `-v ./betreiber.js:/srv/kartenkammer/app/betreiber.js:ro`. Direkt verlinken lassen sich die Seiten mit `#impressum`, `#datenschutz` und `#kontakt` hinter der Adresse.

Zu einem Impressum gehört das Kontaktformular. Seine Nachrichten schickt der Server an dein Postfach. Einmal einrichten:

```
docker exec -it kartenkammer node server/verwalten.mjs mail
```

Der Befehl fragt nach Adresse, Postausgangsserver (bei IONOS `smtp.ionos.de`) und Passwort, schickt eine Probe und speichert die Angaben erst, wenn sie ankommt, in `/data/mail.json`. Diese Datei kann nur der Server lesen. Sie enthält das Passwort im Klartext, nimm deshalb ein eigenes Postfach nur dafür.

Ohne Postfach oder wenn der Versand klemmt, bleiben die Nachrichten bis zu 180 Tage auf dem Server. Er versucht es alle zehn Minuten noch einmal.

```
node server/verwalten.mjs kontakt               # was noch nicht verschickt ist
node server/verwalten.mjs kontaktloeschen <id>  # eine davon löschen
```

**In anderen Apps mitbenutzen:** Trag den Namen der App einmal ein, dann steht er im Betreff.

```
docker exec kartenkammer node server/verwalten.mjs appdazu MeineApp
docker exec kartenkammer node server/verwalten.mjs apps              # Liste ansehen
docker exec kartenkammer node server/verwalten.mjs appweg MeineApp   # wieder streichen
```

Die App schickt ihre Nachrichten so:

```js
const r = await fetch('https://example.de:8787/api/kontakt', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ app: 'MeineApp', text: 'Mindestens zehn Zeichen', mail: 'antwort@example.de' }),
});
const { ok, error } = await r.json();
```

`mail` ist freiwillig. Bei einem Fehler steht in `error`: `text-short`, `text-long` (über 4000 Zeichen), `mail` (Adresse ungültig), `rate` (zu viele Nachrichten, in zehn Minuten wieder) oder `bad`. Nachrichten mit einem Namen, der nicht auf der Liste steht, kommen trotzdem an, im Betreff steht dann „Unbekannte App“. Ist `KK_ORIGINS` gesetzt, muss die Adresse der anderen App dort ebenfalls stehen. Zeig neben dem Formular immer auch deine E-Mail-Adresse, falls der Server gerade nicht läuft.

### Fehlersuche

| Beobachtung | Ursache und Abhilfe |
|---|---|
| `Der Port ist schon belegt` | Der Server läuft schon, oder ein anderes Programm nutzt den Port. `PORT=8788 npm start` |
| `Diese Node-Version … bringt SQLite nicht mit` | Node auf 22.13 oder neuer aktualisieren |
| `Paket … übersprungen: …` | Der Grund steht dahinter. Genauer: `node tools/pruefen.mjs <ordner>` |
| App lädt, aber „kein Server“ | `app/config.js` prüfen: `'auto'` nur, wenn die App vom selben Server kommt |
| Von außen kommt nichts an, im Protokoll steht nichts | Portweiterleitung (NAT) und Firewall-Regel sind zwei verschiedene Dinge, es braucht beide. Bei pfSense: Firewall → NAT → Port Forward, die Regel legt sie dann selbst an. |
| Die Adresse mit der IP geht, die mit dem Namen nicht | Der Name zeigt noch woanders hin, oder dein Gerät hat den alten Eintrag gespeichert: `nslookup karten.example.de` |
| `/health` geht, die Verbindung nicht | Ein vorgeschalteter Proxy lässt WebSockets nicht durch. Bei nginx fehlen dann die Zeilen für `Upgrade` und `Connection`. |
| Verbindung mit Status 403 abgelehnt | Die Adresse der Seite fehlt in `KK_ORIGINS` |
| Viele Spieler sehen „zu schnell hintereinander“ | `KK_TRUST_PROXY=1` fehlt. Der Server hält alle für einen einzigen Besucher und schreibt dazu einen Hinweis ins Log. |
| Es erscheinen keine Turniere | `node server/turniere.mjs pruefen` zeigt, woran es liegt. Steht der Fehler im Log, gilt weiter der alte Stand. |
| KI zieht langsam oder schwach | Zu wenig Rechenleistung. Wartet ein Zug länger als 3 Sekunden, rechnet die KI ihn auf Stufe 1. |

### Wie viel schafft ein Server?

Gemessen auf 2 Prozessorkernen, auf denen gleichzeitig andere Programme liefen: 40 Tische Doppelkopf, je ein Mensch gegen drei KIs auf höchster Stufe. Antwort auf einen eigenen Zug im Mittel unter 1 ms (ohne Netz), längste Wartezeit eines KI-Zugs 1,7 Sekunden, etwa ein halber Kern Auslastung, 170 MB Arbeitsspeicher. Bei 100 solchen Tischen wird die Rechenzeit der KI knapp: Ein KI-Zug dauert dann um die 2 Sekunden. Tische nur mit Menschen brauchen kaum Rechenzeit, weil keine KI rechnet.

Selbst messen (im Projektordner, nicht im Container): `node server/lasttest.mjs --tische 40 --spiel doppelkopf --stufe 3`

### Was der Server speichert

Das brauchst du für deine Datenschutzhinweise:

- Je Spieler: gewählter Name, Land, Figur, eine zufällige Kennung, Datum der letzten Anmeldung, Wertungen. Kein Konto, keine E-Mail.
- Das geheime Wiedererkennungs-Token nur als Prüfsumme.
- Je Partie: Spiel, Zeitpunkt und eine Prüfsumme der Beteiligten. Wird nach 40 Tagen gelöscht.
- Je Turnier: wer gemeldet war, wer gegen wen gespielt hat, Punkte und Plätze. Wird nach zwei Jahren gelöscht. Das alles kann jeder sehen, auch ohne App unter `/api/turniere`. Zu sehen sind Name, das Kürzel aus drei Zeichen, Land und Figur, nie die Kennung.
- Je Tischrunde: Name, Regeln, Mitglieder und alle Partien mit Punkten. Bei öffentlichen Runden kann das jeder sehen, bei privaten nur, wer dazugehört (und du als Betreiber in der Datenbank). Eine Runde, in der ein Jahr nicht gespielt wurde, wird gelöscht.
- Löscht sich jemand, steht in Turnieren und Tischrunden statt des Namens „Gelöscht“. Kennung, Land und Figur sind weg, die Punkte bleiben stehen, damit die Ergebnisse der anderen stimmen.
- Gemeldete Chat-Nachrichten mit Name und Grund, 180 Tage. Alle anderen Nachrichten werden nie gespeichert. Der Chat für alle liegt höchstens zwölf Stunden im Arbeitsspeicher.
- Wen du im Chat gesperrt hast: Kennung und Ende der Sperre, in `chatsperre.json`.
- IP-Adressen stehen weder in der Datenbank noch im Log. Für die Ratengrenzen liegt eine Prüfsumme im Arbeitsspeicher, die ein Neustart wertlos macht. Dein Reverse Proxy oder Cloudflare hat eigene Regeln.
- Spieler ohne Wertung verschwinden nach 90 Tagen, mit Wertung nach zwei Jahren ohne Anmeldung. Jeder kann sich in der App sofort selbst löschen.

---

## 6. Turniere

Du schreibst in eine Datei, wann welches Turnier stattfindet. Den Rest macht der Server: Er öffnet die Anmeldung, schließt sie, lost die Tische aus, setzt alle hin, zählt die Punkte und zeigt die Tabelle. Bezahlt oder gewonnen wird nichts, es geht nur um Punkte.

### Einrichten, Schritt für Schritt

1. **Beispiel kopieren.** Im Projektordner liegt `server/turniere.beispiel.json` mit sieben fertigen Zeitplänen. Kopiere die Datei in den Ordner der Datenbank und nenn sie `turniere.json`:
   ```
   cp server/turniere.beispiel.json server/data/turniere.json
   ```
   Du kannst das auch im Dateimanager machen. Den Ordner `server/data` gibt es, sobald der Server einmal gelaufen ist.
2. **Anpassen.** Öffne `turniere.json` mit einem einfachen Texteditor (unter Windows der Editor, nicht Word). Jeder Block in geschweiften Klammern ist ein Turnier, das sich wiederholt. Lösch, was du nicht brauchst, und ändere den Rest. Was die Angaben bedeuten, steht gleich unten.
3. **Prüfen.**
   ```
   node server/turniere.mjs pruefen
   ```
   Entweder steht dort „Alles in Ordnung“ mit den nächsten fünf Terminen je Turnier, oder in ganzen Sätzen, was nicht stimmt. Meistens ist es ein vergessenes Komma.
4. **Fertig.** Der Server schaut jede Minute nach und übernimmt die Datei ohne Neustart. In der App stehen die Turniere danach in der Turnierliste.

**Mit Docker** holst du dir die Vorlage aus dem Container, bearbeitest sie und kopierst sie nach jeder Änderung hinein:

```
docker compose cp kartenkammer:/data/turniere.beispiel.json turniere.json
docker compose cp turniere.json kartenkammer:/data/turniere.json
docker compose exec kartenkammer node server/turniere.mjs pruefen
```

### Was in einem Zeitplan steht

```json
{
  "id": "skat-sonntag",
  "name": { "de": "Sonntagsskat", "en": "Sunday Skat" },
  "spiel": "skat",
  "tisch": 3,
  "blaetter": 9,
  "art": "schweizer",
  "durchgaenge": 4,
  "plaetze": { "min": 6, "max": 48 },
  "zeit": { "zone": "Europe/Berlin", "tage": ["so"], "uhr": "19:00" },
  "anmeldung": { "auf": "14 Tage", "zu": "48 Stunden" }
}
```

| Angabe | Bedeutung | Ohne Angabe |
|---|---|---|
| `id` | kurzer Name für den Server: kleine Buchstaben, Ziffern, Bindestriche. Ändere ihn später nicht mehr | Pflicht |
| `aktiv` | `false` schaltet den Plan aus, ohne ihn zu löschen | `true` |
| `name`, `text` | Titel und kurze Beschreibung, je Sprache | `name` ist Pflicht |
| `spiel` | Kennung des Spiels, z. B. `skat`, `doppelkopf`, `romme`. Der Ordnername unter `packs/games/` | Pflicht |
| `regeln` | Hausregeln, die vom Üblichen abweichen, z. B. `{ "ramsch": true }`. Alle Namen stehen in `packs/games/<spiel>/paket.json` unter `options` | übliche Regeln |
| `hilfe` | Spielhilfe am Tisch: `frei` (jeder wie er mag), `aktiv`, `aus` oder `faul` (Fehler haben Folgen) | `frei` |
| `tisch` | Leute je Tisch | wie im Spiel üblich |
| `blaetter` | Spiele (Runden) je Begegnung. Bei Spielen bis zu einem Punktziel gilt mit dieser Angabe die feste Zahl statt des Ziels | wie im Spiel üblich |
| `art` | `schweizer`, `ko` oder `jeder`, siehe unten | Pflicht |
| `durchgaenge` | wie oft jeder spielt, nur bei `schweizer` | Pflicht bei `schweizer` |
| `plaetze` | `min`: bei weniger Anmeldungen wird abgesagt. `max`: danach beginnt die Warteliste. Höchstens 200 | Pflicht |
| `zeit` | wann es stattfindet, siehe unten | Pflicht |
| `anmeldung` | `auf` und `zu`: so lange vor dem Beginn öffnet und schließt die Anmeldung. `zu` ist **mindestens 48 Stunden** | `14 Tage`, `48 Stunden` |
| `einlass` | Minuten vor dem Beginn, ab denen man einchecken kann | `30` |
| `pause` | Minuten zwischen zwei Durchgängen | `3` |
| `warten` | so viele Minuten wartet ein Tisch auf Fehlende | `3` |
| `hoechstens` | so viele Minuten dauert eine Begegnung höchstens. Danach wird die laufende Runde noch zu Ende gespielt, längstens fünf Minuten | `60` |

**Zeit:** Gemeint ist immer die Uhr an der Wand. 19:00 Uhr bleibt 19:00 Uhr, auch nach der Umstellung auf Sommerzeit.

| Du willst | `zeit` |
|---|---|
| jeden Sonntag | `{ "zone": "Europe/Berlin", "tage": ["so"], "uhr": "19:00" }` |
| dienstags und freitags | `"tage": ["di", "fr"]` |
| alle zwei Wochen, gezählt ab einer bestimmten Woche | dazu `"wochen": 2, "ab": "2027-01-07"` |
| am ersten Freitag im Monat | `"tage": ["fr"], "imMonat": 1` (`-1` ist der letzte) |
| nur eine Zeit lang | dazu `"ab": "2027-03-01"`, `"bis": "2027-05-31"` |
| feste Termine | `{ "zone": "Europe/Berlin", "einmal": ["2027-04-10 15:00", "2027-04-11 15:00"] }` |

**Art:**

- **`schweizer`**: Alle spielen gleich oft, niemand scheidet aus. Der erste Durchgang wird gelost, danach sitzen Leute mit ähnlich vielen Punkten zusammen, möglichst immer neue. Passt für fast alles.
- **`ko`**: Wer verliert, ist raus. Zu zweit kommt der Sieger weiter, an größeren Tischen die obere Hälfte.
- **`jeder`**: jeder gegen jeden, nur mit `"tisch": 2` und bis zwölf Leute. Kommen mehr, wird daraus ein Turnier im Schweizer System.

Geht die Zahl der Leute nicht auf, setzt der Server KI-Figuren auf die freien Plätze. Im K.-o. zu zweit gibt es stattdessen ein Freilos.

### Im Betrieb

```
node server/turniere.mjs liste                     # alle Turniere mit ihrer ID
node server/turniere.mjs liste <id>                # wer gemeldet ist
node server/turniere.mjs absagen <id> [grund]      # absagen, den Grund sehen alle
node server/turniere.mjs streichen <id> <spieler>  # jemanden streichen: Nummer, Name oder Spieler-ID
```

Mit Docker jeweils `docker compose exec kartenkammer` davorsetzen. Der Server darf dabei laufen, er führt den Auftrag innerhalb einer Minute aus.

- **Änderungen gelten für künftige Turniere.** Sobald die Anmeldung offen ist, steht ein Turnier fest, denn die Leute haben sich darauf verlassen. Passt etwas nicht, sag es ab.
- **Einen Plan beenden:** `"aktiv": false` oder den Block löschen. Turniere, deren Anmeldung schon offen ist, finden trotzdem statt.
- **Fehler in der Datei** schaden nicht: Der Server schreibt sie ins Log und arbeitet mit dem alten Stand weiter.
- **Zum Beginn eines Turniers** sollte der Server laufen und nicht gerade aktualisiert werden. Startet er kurz davor neu, verschiebt er den Beginn um bis zu fünf Minuten, damit sich alle wieder verbinden können.

### Turniere und Tischrunden auf deiner eigenen Webseite

Alles Öffentliche gibt es auch als Daten, z. B. `https://karten.example.de/api/turniere` und `https://karten.example.de/api/tischrunden`. Die Felder erklärt [docs/PROTOKOLL.md](PROTOKOLL.md#http). Hast du `KK_ORIGINS` gesetzt, gehört die Adresse deiner Webseite dort hinein, sonst darf ihr Skript die Daten nicht lesen.

### Tischrunden

Tischrunden gründen die Spieler selbst in der App, du musst nichts einrichten. Namen von Runden durchlaufen dieselbe Prüfung wie Spielernamen. Rutscht doch einmal etwas durch, löschst du die Runde mit `node server/verwalten.mjs rundeloeschen <id>`.
