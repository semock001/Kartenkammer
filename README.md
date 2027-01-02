# Kartenkammer

<img src="assets/icons/icon-192.png" width="96" alt="Symbol der Kartenkammer: goldenes Schlüsselloch auf rotem Kartenrücken">

Klassische Kartenspiele im Bücherregal. Zieh ein Buch heraus, lies die Regeln und spiel los: gegen Computergegner, mit Freunden oder an offenen Tischen. Im Browser, auf dem Handy und am Rechner. Kostenlos, ohne Werbung, ohne Konto. In 14 Sprachen: Deutsch, English, Español, Français, Português, Italiano, Català, Türkçe, العربية, Bahasa Indonesia, 简体中文, हिन्दी, বাংলা und Srpski. Neues steht in [CHANGELOG.md](CHANGELOG.md).

**Spielbar:** alle 50 Bücher im Regal. Skat, Mau-Mau, Rommé, Solitär, Doppelkopf, Poker, Schafkopf, Canasta, Schwimmen, Blackjack, Präsident, Bauernskat, Schwarzer Peter, Spider, Bridge, Jass (Schieber), Quartett, Schnapsen, Lügen, Sechsundsechzig, Watten, Gin Rommé, FreeCell, Hearts, Krieg, Durak, Binokel, Tarock (Königrufen), Siebzehn und Vier, Go Fish, Spades, Paare finden, Belote, Pyramide, Dou Dizhu, Schlafmütze, Oh Hell, Cribbage, Euchre, Scopa, Katz und Maus, Whist, Französisches Tarot, Baccarat, Pişti, Briscola, Palace, Speed, Fan Tan, Pikett.

**Jeden Tag:** eine Patience und eine Partie mit denselben Karten für alle, mit Kalender, Serie und Ergebnis zum Teilen. **Zum Sammeln:** Erfolge geben Siegel, und Siegel schalten Regalstücke, Tischtücher, Kartenrücken und Avatare frei. **Gut lesbar:** Schrift in drei Größen, dazu ein glattes Kartenset und eines in Großdruck. **Zum Lernen:** Tutorials mit festen Karten für jedes Spiel, dazu ein Tipp-Knopf. **Zum Streiten:** über 950 einstellbare Hausregeln. **Für Könner:** „Profi“ als vierte Stärke der Computergegner ([gemessen](docs/PROFI.md)), Spielhilfe aus, oder „Foul“, dann haben falsche Karten Folgen. **Mit anderen:** offene Tische, Turniere nach Zeitplan mit Teilnehmern und Begegnungen zum Nachlesen, und Tischrunden, die ihre Ergebnisse über viele Abende sammeln, öffentlich oder nur für Mitglieder.

## Ausprobieren

Ohne Installation, gegen Computergegner oder online gegen andere: **https://semock001.github.io/Kartenkammer/**

**Am selben Ort, ohne Internet:** Eine Android-App (Testversion) verbindet Handys über Bluetooth zu einem Tisch. **[APK herunterladen](https://github.com/semock001/Kartenkammer/releases/tag/android-test)**, mehr dazu: [android/README.md](android/README.md).

[Impressum](https://semock001.github.io/Kartenkammer/#impressum), [Datenschutz](https://semock001.github.io/Kartenkammer/#datenschutz) und [Nachricht an den Betreiber](https://semock001.github.io/Kartenkammer/#kontakt)

Mit eigenem Server, auch für Online-Partien, am einfachsten mit Docker:

```
docker run -d --name kartenkammer --restart unless-stopped -p 8787:8787 -v kartenkammer:/data ghcr.io/semock001/kartenkammer
```

Für Proxmox, Compose, HTTPS und Turniere: [docs/SERVER.md](docs/SERVER.md). Ohne Docker:

```
git clone https://github.com/semock001/Kartenkammer
cd Kartenkammer
npm install
npm start
```

Dann http://localhost:8787 öffnen. Das startet App und Spielserver zusammen (Node ab Version 22.13). Die App allein ist eine statische Webseite ohne Bauschritt und läuft auch auf GitHub Pages. Online-Spiel, Turniere, Tischrunden und weltweite Bestenliste brauchen den Server: [docs/SERVER.md](docs/SERVER.md). Wann Turniere stattfinden, steht dort in einer Datei, die du mit einem Texteditor änderst.

## Eigene Spiele, Karten, Münzen und Gegner

Alles ist ein Paket in einem dokumentierten Format. In der App unter **Werkstatt → Selbst bauen** gibt es vier Beispiele zum Herunterladen, Ändern und Importieren.

- [docs/PAKETFORMAT.md](docs/PAKETFORMAT.md) beschreibt jedes Feld
- [examples/](examples/) enthält ein Spiel, ein Kartenset, ein Münzset und eine eigene KI
- `node tools/pruefen.mjs mein-paket` prüft ein Paket und spielt es hunderte Male durch

Kartensets und Münzen brauchen nur Bilder. Ein Spiel ist eine einzige JavaScript-Datei mit sieben Funktionen.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `core/` | Kern: Karten, Tisch, Taktung, allgemeine KI. Läuft im Browser und auf dem Server |
| `packs/` | mitgelieferte Spiele, Kartensets, Münzen, Gegner |
| `app/` | Oberfläche |
| `server/` | Spielserver mit Lobbys, Chat, Bestenliste, Turnieren und Tischrunden |
| `android/` | Android-App mit Bluetooth-Tischen |
| `catalog/` | die 50 Spiele im Regal, fertige Chatsätze und Chatbausteine |
| `examples/` | Beispielpakete |
| `tools/` | Prüfwerkzeug, Paketindex, Grafik-Skripte |
| `docs/` | [Konzept](docs/KONZEPT.md), [alle 50 Spiele mit Aufwand](docs/SPIELE.md), [alle Hausregeln](docs/HAUSREGELN.md), [Spielen am selben Ort](docs/LOKAL.md), [Protokoll](docs/PROTOKOLL.md), [Umstieg auf Firebase](docs/FIREBASE.md) |
| `sprachen/` | Übersetzungen, siehe [docs/UEBERSETZEN.md](docs/UEBERSETZEN.md) |

## Mitmachen

1. Paket bauen und mit `tools/pruefen.mjs` prüfen.
2. Nach jeder Änderung an der App oder an Paketen: `node tools/sprachen/einbauen.mjs && node tools/index.mjs && node tools/beispiele.mjs`. Das hält Übersetzungsvorlage, Paketliste, Offline-Dateien und Beispiel-ZIPs aktuell.
3. `npm test`, dann einen Pull Request öffnen.

**Übersetzen** geht ohne Programmieren direkt in der App: Fahnenknopf neben den Einstellungen → Übersetzungen verbessern oder neue Sprache anfangen. Mehr dazu in [docs/UEBERSETZEN.md](docs/UEBERSETZEN.md) ([English](docs/TRANSLATING.en.md)).

Bitte nur Inhalte beitragen, an denen du die Rechte hast. Geschützte Marken und Figuren nehmen wir nicht auf.

## Impressum und Datenschutz

Für die Webseite, den Spielserver kartenkammer.chko.eu und die Android-App: [Impressum](https://semock001.github.io/Kartenkammer/#impressum), [Datenschutz](https://semock001.github.io/Kartenkammer/#datenschutz) und [Nachricht an den Betreiber](https://semock001.github.io/Kartenkammer/#kontakt). Die Dateien [docs/IMPRESSUM.md](docs/IMPRESSUM.md) und [docs/DATENSCHUTZ.md](docs/DATENSCHUTZ.md) sind Vorlagen für alle, die die Kartenkammer selbst betreiben.

## Lizenz

Copyright © 2026 semock001. Freie Software unter der [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). Grafiken der Karten, Münzen und Figuren sowie die Beispielpakete stehen unter CC0. Die Schriften Jersey und Grenze stehen unter der SIL Open Font License ([Jersey](assets/fonts/LICENSE-Jersey.txt), [Grenze](assets/fonts/LICENSE-Grenze.txt)), ebenso Fusion Pixel für Chinesisch, Teko und Tiro Devanagari für Hindi, Mina und Tiro Bangla für Bengalisch, Handjet und Noto Naskh Arabic für Arabisch ([Lizenzen](assets/fonts/sprachen)).

Gespielt wird um Spielgeld ohne jeden Wert.
