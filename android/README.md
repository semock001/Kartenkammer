# Android-App (Testversion)

Eine Hülle um die Webseite, dazu Tische über Bluetooth. Regeln, Oberfläche und Spiele sind dieselben Dateien wie im Browser, sie liegen fertig in der App und brauchen kein Internet. Wie das Bluetooth funktioniert, steht in [docs/LOKAL.md](../docs/LOKAL.md).

## Bauen

Nötig sind Java 17, Gradle 8.11 und das Android-SDK (Plattform 35).

```
cd android
gradle :app:assembleProbe
```

Die App liegt danach unter `app/build/outputs/apk/probe/`. GitHub baut sie auch selbst: Reiter **Actions → Android → Run workflow**, die Datei hängt danach unten am Lauf („Kartenkammer-Test“). Mit dem Haken „veroeffentlichen“ landet sie nach bestandenem Test mit zwei Emulatoren auch unter Releases. `KK_BUILD` setzt die laufende Nummer, damit neuere Fassungen über ältere installiert werden können.

## Installieren

Die aktuelle Testversion liegt unter [Releases](https://github.com/semock001/Kartenkammer/releases/tag/android-test). Die Datei trägt die Fassung im Namen, zum Beispiel `Kartenkammer-1.2.0-test.45.apk`. Dieselbe Nummer steht auf dem Handy in der App-Info, die letzte Zahl zählt die Bauläufe. APK auf dem Handy öffnen und „Unbekannte Apps installieren“ für den Browser oder Dateimanager erlauben. Die Testversion heißt „Kartenkammer Test“ und hat eine eigene Kennung (`…kartenkammer.test`). Sie stört eine spätere richtige App also nicht. Spielstände aus dem Browser wandern nicht mit.

[Impressum](https://semock001.github.io/Kartenkammer/#impressum) und [Datenschutz](https://semock001.github.io/Kartenkammer/#datenschutz) gelten auch für die App. Dort stehen sie ganz unten am Regal.

## Der Schlüssel

`probe.keystore` ist **absichtlich öffentlich** und nur für die Testversion da: Jeder kann damit eine App bauen, die sich als Aktualisierung der Testversion ausgibt. Installiere die Testversion deshalb nur aus einer Quelle, der du vertraust. Eine richtige Veröffentlichung braucht einen eigenen, geheimen Schlüssel, der nie ins Repo kommt.

## Aufbau

| Datei | Aufgabe |
| --- | --- |
| `MainActivity.java` | Fenster, Dateien der Webseite, Zurück-Taste, Dateiauswahl, Teilen, Brücke `kkNative` |
| `Bluetooth.java` | Rechte, Tisch anbieten, Tische finden, Verbindungen |
| `TableService.java` | hält einen offenen Tisch im Hintergrund am Leben |
| `test/zwei-handys.mjs` | spielt mit zwei Emulatoren eine Partie über virtuelles Bluetooth |

Neue Dateien aus `server/`, die der Gastgeber braucht, müssen in `app/build.gradle` stehen. `tests/nearby.test.js` prüft das.
