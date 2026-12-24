# Am selben Ort spielen: Bluetooth und Co.

Stand: Dezember 2026. **Gebaut:** die Android-App als Testversion mit Tischen über Bluetooth. **Entwurf:** WLAN ohne App, iPhone, Handy herumreichen.

## So geht es

1. Alle öffnen die Android-App und tippen auf **„Am selben Ort“**, auf der Startseite oder am Buch.
2. Ein Handy tippt auf **„Tisch anbieten“** und stellt Spiel, Plätze, Hausregeln und Spielhilfe ein, wie online.
3. Die anderen sehen „Tisch von Anna, Skat, 1 von 3 Plätzen besetzt“ und tippen auf **„Beitreten“**. Gekoppelt wird nichts.
4. Alle sitzen im bekannten Warteraum. Freie Plätze übernimmt auf Wunsch die KI.
5. Reißt die Verbindung ab, verbindet sich das Handy von selbst wieder. Nach einer Minute spielt solange die KI, danach geht es auf demselben Platz weiter.

Internet braucht niemand. Ein Zeitlimit und eine Wertung gibt es nicht. Schließt der Gastgeber den Tisch, ist die Runde für alle zu Ende.

**Geprüft** ist das bisher nur mit je zwei Emulatoren (Android 13 bis 16) über nachgebildetes Bluetooth: finden, beitreten, eine Partie, App im Hintergrund, Bluetooth aus und wieder an, Revanche. Der Test läuft bei jeder Änderung auf GitHub (`android/test/zwei-handys.mjs`). Echte Handys stehen noch aus.

**Voraussetzungen:** Android 10 oder neuer mit Bluetooth Low Energy. Das fünfte bis achte Handy am Tisch kann je nach Gerät scheitern, das ist noch nicht gemessen. Auf Android 10 und 11 verlangt das System für die Suche die Standortfreigabe, ab Android 12 die Erlaubnis „Geräte in der Nähe“.

## Warum eine App?

Webseiten dürfen per Bluetooth nur Geräte ansprechen, sich aber nicht selbst als Gerät anbieten. Zwei Handys, die beide nur die Webseite offen haben, finden sich also nie. Safari auf iPhone und iPad und Firefox können gar kein Bluetooth. Die App ist deshalb eine Hülle um dieselbe Webseite und bringt nur das Bluetooth mit. Bau und Aufbau: [android/README.md](../android/README.md).

## Technik

Der Gastgeber ist der Server. `server/hub.js` und `server/match.js` kennen nur Nachrichten und keine Netzwerkdetails. Dieselben Dateien laufen auf dem Handy in einem Hintergrund-Prozess.

| Schicht | online | am selben Ort |
| --- | --- | --- |
| Tisch, Regeln, KI | `core/`, Spielpakete | unverändert |
| Warteraum, Partie | `server/hub.js`, `server/match.js` | dieselben Dateien in `app/nearby/host-worker.js`, ohne Konten, Wertung und Zeitlimit (`app/nearby/host.js`) |
| Protokoll | [PROTOKOLL.md](PROTOKOLL.md) | dasselbe. Das Willkommen nennt nur Kennung und Fassung des Spiels, die App hat es schon |
| Leitung | WebSocket | `app/nearby/table.js` über die Brücke `app/nearby/bridge.js` |
| Funk | | `android/app/src/main/java/…/Bluetooth.java` |

Karten bleiben geheim: Jeder Gast bekommt nur seine eigene Ansicht. Der Gastgeber könnte theoretisch in den Speicher schauen. Unter Freunden am selben Tisch ist das in Ordnung.

### Finden

Der Gastgeber funkt über Bluetooth Low Energy ein Schild aus zehn Byte Dienstdaten: Fassung (1), Kanal (2), Zeichen des Spiels (2, `gameMark`), besetzte und alle Plätze (1), Tischnummer (4). Der Name des Tischs steht in der Antwort auf die Suche, höchstens 27 Byte. Die Tischnummer ist zufällig und gilt nur für diesen Tisch. An ihr erkennt ein Gast seinen Tisch wieder, auch wenn das andere Handy inzwischen eine neue Funkadresse hat.

### Reden

Über einen L2CAP-Kanal, den es ab Android 10 gibt. Er ist ein Datenstrom wie im Internet, deshalb müssen wir nichts in kleine Pakete zerlegen. Je Richtung läuft darüber ein fortlaufend gepackter Strom (Deflate) aus Länge (4 Byte) und Text. Fortlaufend packen lohnt sich, weil sich zwei Züge kaum unterscheiden:

| Spiel | roh | gepackt | gepackt gegen die vorige Nachricht |
| --- | ---: | ---: | ---: |
| Skat | 2,4 kB | 0,8 kB | 155 Byte |
| Doppelkopf | 3,3 kB | 1,0 kB | 137 Byte |
| Mau-Mau | 1,9 kB | 0,6 kB | 113 Byte |
| Rommé | 2,9 kB | 0,8 kB | 59 Byte |
| Canasta | 3,2 kB | 0,9 kB | 65 Byte |

Der Kanal ist nicht verschlüsselt. Wer mit Spezialgerät danebensteht, könnte Karten mitlesen. Dafür muss niemand etwas koppeln.

### Brücke zwischen Seite und App

Text im JSON-Format über `kkNative`. Nur die Seite selbst sieht die Brücke, importierte Pakete in ihren abgeschotteten Rahmen nicht.

| an die App | Antwort oder Meldung |
| --- | --- |
| `hello` | `hello` mit `version`, `sdk`, `bluetooth` (`ok`, `old`, `none`). Trennt alte Verbindungen |
| `ask {for: offer, search}` | `asked {ok, why}`: Rechte geholt, Bluetooth an. `why`: `denied`, `off`, `location` |
| `offer {table, name, game, seats, taken}`, `unoffer` | `offered {ok, why}` |
| `search {on}` | `searching {ok, why}`, dann laufend `table {id, table, v, name, game, seats, taken, rssi}` |
| `connect {id}` | `line {id, c}`, dann `open {c}` oder `shut {c, why}` |
| | beim Gastgeber `joined {c}`, wenn sich jemand verbindet |
| `send {c, d}`, `close {c}` | `data {c, d}`, `shut {c, why}` |
| `awake {on}`, `share {text}`, `settings` | Bildschirm anlassen, Teilen-Menü, Einstellungen der App |

### Im Hintergrund

Solange ein Tisch offen ist, läuft in Android ein eigener Dienst („Dein Bluetooth-Tisch ist offen“). Ab Android 13 zeigt das System die Meldung nur bei den aktiven Apps, weil wir keine Erlaubnis für Benachrichtigungen verlangen. So kann man kurz eine Nachricht lesen, ohne dass der Tisch einfriert.

## Was noch kommt

1. **Auf echten Handys messen:** Reichweite, Dauer bis zum Verbinden, wie viele Gäste gehen.
2. **Ein Handy herumreichen.** Ohne jede Verbindung: Vor jedem Zug steht „Handy an Ben geben“, die Hand ist verdeckt.
3. **WLAN und Hotspot ohne App**, siehe unten. Damit könnten auch iPhones mitspielen.
4. **iPhone-App.** L2CAP-Kanäle gibt es dort auch. Offen ist, ob iPhones die Schilder anderer iPhones zuverlässig sehen. Nötig sind ein Apple-Entwicklerkonto (jährliche Gebühr) und ein Mac oder Bau-Dienst.
5. **Ausweichweg über GATT**, falls es Geräte gibt, auf denen der L2CAP-Kanal nicht klappt.

### WLAN oder Hotspot ohne App

- WebRTC-Datenkanal, der Austausch läuft über zwei QR-Codes. Es braucht nur ein gemeinsames Netz, zum Beispiel den Hotspot eines Handys, kein Internet.
- Die App-Dateien sind schon offline da (Offline-Betrieb), auch im Zug.
- Haken: Die Kamera braucht eine Erlaubnis, und manche öffentliche WLANs verbieten Geräten, miteinander zu reden.

## Quellen

- [Web Bluetooth: Webseiten nur in der Rolle „Central“](https://lists.w3.org/Archives/Public/public-web-bluetooth-log/2022May/0007.html)
- [Verbreitung von Web Bluetooth](https://caniuse.com/web-bluetooth)
- [Hinweis auf Einschränkungen von iPhone zu iPhone](https://pub.dev/documentation/flutter_ble_peripheral_slave/latest/)
- [WebRTC-Verbindung über zwei QR-Codes](https://magarcia.github.io/qwbp/spec.html)
