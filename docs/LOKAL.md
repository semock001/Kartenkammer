# Am selben Ort spielen: Bluetooth und Co. (Entwurf)

Stand: Dezember 2026. Noch nichts davon ist gebaut. Das Dokument hält fest, was geht, was nicht, und in welcher Reihenfolge es sich lohnt.

## Kurz gesagt

- **Reines Bluetooth von Browser zu Browser gibt es nicht.** Webseiten dürfen per Bluetooth nur Geräte ansprechen, sich aber nicht selbst als Gerät anbieten. Zwei Handys, die beide nur die Webseite offen haben, finden sich also nie. Safari auf iPhone und iPad und Firefox können gar kein Bluetooth.
- **Mit einer kleinen App geht es.** Die App ist eine Hülle um dieselbe Webseite und bringt nur das Bluetooth mit. Dafür gibt es fertige Bausteine für Android und iPhone.
- **Ohne App geht fast dasselbe über WLAN oder Hotspot:** Zwei QR-Codes scannen, dann reden die Handys direkt miteinander, ohne Internet und ohne Server.

## So könnte es sich anfühlen

1. Am Buch gibt es neben „Online“ den Knopf **„Am selben Ort“**.
2. Ein Handy ist der **Gastgeber** und stellt den Tisch ein: Spiel, Hausregeln, Spielhilfe, KI für leere Plätze. Das ist dieselbe Seite wie heute online.
3. Die anderen tippen auf **„Mitspielen“**:
   - Bluetooth (App): Sie sehen eine Liste „Tisch von Anna, Skat, 1 von 3“ und tippen darauf. Der Gastgeber bestätigt einmal.
   - WLAN (Browser): Sie scannen den QR-Code vom Gastgeber und zeigen ihm ihren.
4. Alle sitzen im bekannten Warteraum, der Gastgeber startet.
5. Fällt eine Verbindung aus, spielt die KI weiter, bis das Handy wieder da ist. Auch das gibt es online schon.

Dazu passt später ein **Tablet als Tisch**: Es zeigt nur die offenen Karten, jedes Handy die eigene Hand.

## Technik

Der Gastgeber ist der Server. Unser Spielserver besteht schon aus zwei Teilen: `server/hub.js` und `server/match.js` kennen nur Nachrichten und keine Netzwerkdetails. Genau diese Teile laufen dann auf dem Handy des Gastgebers.

| Schicht | heute | für „Am selben Ort“ |
| --- | --- | --- |
| Tisch, Regeln, KI | `core/`, Spielpakete | unverändert |
| Warteraum, Partie, Zeitlimits | `server/hub.js`, `server/match.js` | dieselben Dateien im Worker, Zufall und Uhr von außen (`node:crypto` durch Web Crypto ersetzen) |
| Protokoll | `docs/PROTOKOLL.md` | unverändert, ohne Rangliste und Konten |
| Leitung | WebSocket in `app/net/selfhost.js` | austauschbar: `WebSocket`, `WebRTC`, `Bluetooth` mit `send(text)`, `onmessage`, `onclose` |

Karten bleiben geheim: Jeder Gast bekommt nur seine eigene Ansicht, wie online. Der Gastgeber könnte theoretisch in den Speicher schauen. Unter Freunden am selben Tisch ist das in Ordnung, für die Rangliste zählt es deshalb nicht.

### Bluetooth

- Bluetooth Low Energy. Der Gastgeber bietet einen eigenen Dienst an, die Gäste verbinden sich mit ihm. Ein Merkmal zum Schreiben (Gast an Gastgeber), eins mit Benachrichtigung (Gastgeber an Gast).
- Pro Paket passen je nach Handy grob 20 bis 500 Byte. Größere Nachrichten werden zerlegt und nummeriert.
- **Gemessen an unseren Spielen** (eine Nachricht je Zug, zufällige Partien):

| Spiel | roh | gepackt | gepackt gegen die vorige Nachricht |
| --- | ---: | ---: | ---: |
| Skat | 2,4 kB | 0,8 kB | 155 Byte |
| Doppelkopf | 3,3 kB | 1,0 kB | 137 Byte |
| Mau-Mau | 1,9 kB | 0,6 kB | 113 Byte |
| Rommé | 2,9 kB | 0,8 kB | 59 Byte |
| Canasta | 3,2 kB | 0,9 kB | 65 Byte |

  Ein Zug passt also meistens in ein bis zwei Pakete. Selbst die größte Nachricht (rund 1 kB) wäre kaum zu spüren.
- Wie viele Gäste gleichzeitig gehen, hängt vom Handy ab. Für unsere Spiele mit bis zu acht Plätzen müssen wir das messen. Reserve: Die übrigen Plätze spielt die KI.
- Offen ist iPhone zu iPhone: Mehrere Bausteine berichten, dass Apple solche Angebote teils ausfiltert. Das ist der erste Versuch, den wir machen, bevor wir irgendetwas anderes bauen.
- Beide Seiten müssen die App im Vordergrund haben. Der Bildschirm bleibt während der Partie an.

### WLAN oder Hotspot ohne App

- WebRTC-Datenkanal, der Austausch läuft über zwei QR-Codes. Es braucht nur ein gemeinsames Netz, zum Beispiel den Hotspot eines Handys, kein Internet.
- Die App-Dateien sind schon offline da (Offline-Betrieb), auch im Zug.
- Haken: Die Kamera braucht eine Erlaubnis, und manche öffentliche WLANs verbieten Geräten, miteinander zu reden.

### Hülle für die App

Capacitor packt unsere fertige Seite unverändert in eine App für Android und iPhone. Es gibt Bausteine, die beide Bluetooth-Rollen auf beiden Systemen beherrschen. Android lässt sich als Datei weitergeben. Für das iPhone braucht es ein Apple-Entwicklerkonto (jährliche Gebühr) und einen Mac oder einen Bau-Dienst.

## Vorschlag für die Reihenfolge

1. **Ein Handy herumreichen.** Ohne jede Verbindung: Vor jedem Zug steht „Handy an Ben geben“, die Hand ist verdeckt. Klein, geht sofort überall.
2. **Gastgeber im Browser** und die austauschbare Leitung. Das ist die gemeinsame Grundlage für alles Weitere.
3. **WLAN und Hotspot mit QR-Code.** Lokaler Mehrspieler ohne App, auch zwischen Android und iPhone.
4. **Android-App mit Bluetooth**, zuerst nur mit Skat zu dritt ausprobiert.
5. **iPhone-App**, wenn der Versuch iPhone zu iPhone klappt.

## Quellen

- [Web Bluetooth: Webseiten nur in der Rolle „Central“](https://lists.w3.org/Archives/Public/public-web-bluetooth-log/2022May/0007.html)
- [Verbreitung von Web Bluetooth](https://caniuse.com/web-bluetooth)
- [Capacitor-Baustein mit beiden Rollen (kostenpflichtig)](https://capawesome.io/docs/sdks/capacitor/bluetooth-low-energy/) und [eine freie Alternative](https://project-awesome.org/r/Cap-go-capacitor-bluetooth-low-energy)
- [Hinweis auf Einschränkungen von iPhone zu iPhone](https://pub.dev/documentation/flutter_ble_peripheral_slave/latest/)
- [WebRTC-Verbindung über zwei QR-Codes](https://magarcia.github.io/qwbp/spec.html)
