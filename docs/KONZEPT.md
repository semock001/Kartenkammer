# Konzept der Kartenkammer

Dieses Dokument beschreibt, was die Kartenkammer sein soll, warum sie so gebaut ist und was als Nächstes kommt. Es richtet sich an alle, die einen eigenen Server betreiben oder mitbauen wollen. Es beschreibt Ziele. Was davon schon fertig ist, zeigt der [Schritteplan](#schritteplan).

## Die Idee

Die Kartenkammer ist ein Bücherregal voller Kartenspiele, das im Browser läuft. Jedes Buch ist ein Spiel. Du nimmst es heraus, liest auf dem Klappentext die Regeln und setzt dich an den Tisch, allein gegen die KI oder mit anderen.

Alle 50 Bücher im Regal sind spielbar, jedes mit KI, Tutorials und Hausregeln ([Übersicht](SPIELE.md)). Wachsen kann die Sammlung trotzdem: Jeder darf eigene Bücher dazustellen. Dafür gibt es ein offenes [Paketformat](PAKETFORMAT.md).

### Für wen

| Gruppe | Was sie will | Was das bedeutet |
|---|---|---|
| Gelegenheitsspieler | schnell eine Runde, ohne Anmeldung | in wenigen Tipps vom Regal zur ersten Karte |
| Stammtische und Familien | unter sich spielen, auch auf Entfernung | private Runden mit Code oder Passwort, freier Chat |
| Kenner | richtige Regeln, starke Gegner | geprüfte Regeln, Hausregeln als Schalter, starke KI-Stufe |
| Lernende | Regeln verstehen, ohne sich zu blamieren | Klappentext, leichte KI, Hinweise auf erlaubte Karten |
| Bastler | eigene Spiele, Karten und Gegner bauen | einfaches Format, Beispiele, Prüfprogramm |

## Was eine gute erste Version braucht

Die erste Version soll Leuten gefallen, die das Projekt nicht kennen. Deshalb gilt: lieber wenige Spiele, die sich rund anfühlen, als viele halbe. Daran messen wir sie:

1. **Sofort spielbar.** Kein Konto, keine E-Mail. Gegen die KI geht es auch ohne Server.
2. **Regeln stimmen.** Jedes Spiel wird automatisch in vielen zufälligen Runden geprüft, die Abrechnung zusätzlich mit nachgerechneten Beispielen.
3. **Nichts geht verloren.** Eine angefangene Partie lässt sich später fortsetzen.
4. **Man versteht, was los ist.** Der Tisch sagt, wer dran ist, was erlaubt ist und warum eine Runde so ausging.
5. **Gegner wirken lebendig.** Sie haben Namen, Gesichter und Sprüche und brauchen einen Moment zum Nachdenken.
6. **Handy zuerst mitgedacht.** Alles ist mit einem Daumen bedienbar und in jeder Größe lesbar.
7. **Zugänglich.** Tastaturbedienung, Schrift in drei Größen, ein glattes und ein großes Kartenset, abschaltbare Effekte und Töne.
8. **Viele Sprachen.** Deutsch und Englisch im Quelltext, dazu Spanisch, Französisch, Portugiesisch (Brasilien), Indonesisch, Chinesisch, Hindi, Bengalisch, Serbisch, Italienisch, Katalanisch, Türkisch und Arabisch als Wörterbuch. Verbessern kann sie jeder in der App ([UEBERSETZEN.md](UEBERSETZEN.md)).

Vor jeder Veröffentlichung spielen wir typische Wege durch, jeweils am großen Bildschirm und am Handy: erster Besuch ohne Vorwissen, Partie unterbrechen und fortsetzen, Runde mit Freunden eröffnen, mitten im Spiel die Verbindung verlieren, ein Paket importieren. Was dabei hakt, wird behoben, dann beginnt der Durchgang von vorn.

## Bedienung

Der Weg ist immer derselbe: **Regal → Buch → Tisch**.

- **Regal.** 50 Buchrücken, dazu die Bücher aus importierten Paketen. Ein Katalogeintrag ohne Paket steht ausgegraut im Regal und lässt sich trotzdem herausnehmen und lesen.
- **Buch.** Links stehen Kartenzahl, Spielerzahl, Schwierigkeit, Dauer sowie die Knöpfe zum Starten, Fortsetzen und für die Bestenliste. Rechts lässt sich der Klappentext mit den Regeln scrollen.
- **Tisch.** Deine Karten liegen unten, die Gegner sitzen außen herum, der Stich liegt in der Mitte. Knöpfe erscheinen nur, wenn es etwas zu entscheiden gibt.

Über dem Regal hängt das Kalenderblatt mit der **Tagesaufgabe**: eine Patience und eine Partie gegen die KI, für alle mit denselben Karten. Spiel, Gegner und Mischung folgen allein aus dem Datum, deshalb braucht es keinen Server. Seit 2027 kommen alle 50 Spiele dran: Die Patiencen wechseln in vier Wochen durch 26 Spielarten, die Partien unter der Woche durch 38 kürzere Spiele, und samstags ist ein großes an der Reihe. Nie kommen drei Spiele mit Reizen oder drei Kinderspiele hintereinander. Wo viel Glück im Spiel ist, gibt es ein eigenes Ziel, etwa „am Ende mehr Münzen als zu Beginn“.

`tools/tage.mjs` spielt jeden Tag vorab durch und tauscht Karten aus, mit denen es zu selten gelingt. Bei Glücks- und Kinderspielen muss schon die mittlere Stärke meistens gewinnen. Die Patiencen gehen nachweislich auf. An etwa jedem zweiten Tag gibt es eine **Zusatzaufgabe** zur Partie, zum Beispiel „Gewinne ein Spiel mit mindestens 90 Augen“. Es sind Leistungen, die das Spiel ohnehin meldet, und sie werden nur gestellt, wenn sie beim Prüfen mit genau diesen Karten mindestens zweimal gelungen sind. Sie bringen einen kleinen violetten Stempel und sind nie nötig. Nach dem letzten geprüften Tag geht der Kalender weiter, nur ohne Zusatzaufgaben. Wer am selben Tag eine der beiden Aufgaben schafft, verlängert seine Serie. Ältere Tage lassen sich nachholen, zählen dafür aber nicht.

**Erfolge** geben Siegel: allgemeine, drei Stufen für Siege in jedem Spiel und drei bis fünf besondere Leistungen je Spiel, die es selbst meldet. Wie oft die besonderen Leistungen gelingen, misst `tools/erfolge.mjs` in Partien der KI. Mit der Zahl der Siegel kommen Dinge für die eigene Kammer dazu, alle nur fürs Auge. Kaufen kann man nichts, und kein Erfolg macht das Spielen leichter.

Maus und Finger sind gleichwertig. Eine Karte spielst du mit Klick oder Tipp oder du ziehst sie auf den Tisch. Nichts darf nur beim Überfahren mit der Maus sichtbar sein, weil es das auf dem Handy nicht gibt. Karten, die gerade nicht erlaubt sind, werden erkennbar zurückgenommen. Antippflächen bleiben groß genug für Daumen, auch bei zwölf Handkarten.

## Aussehen

Die Kartenkammer soll wie ein kleiner Raum bei Kerzenlicht wirken: dunkles Holz, violette Nacht, Messing, grobe Pixel, ein leichtes Flimmern wie auf einem alten Bildschirm. Punkte zählen sichtbar hoch, Stiche haben Gewicht, und ein guter Zug darf knallen.

Das Vorbild ist die Stimmung moderner Retro-Kartenspiele wie Balatro. Übernommen wird daraus nichts: keine Grafiken, Schriften, Figuren, Musik oder Namen. Karten, Münzen, Figuren und Einrichtung sind eigene Zeichnungen, die Schriften sind frei lizenziert. Bewegung und Bildschirmeffekt lassen sich abschalten.

## Technik

```
 Regal, Buch, Tisch (app/)
        │
        ├── lokales Spiel ── Worker im Browser ──┐
        │                                        ├── core/runtime.js ── Pakete (packs/)
        └── Online-Spiel ─── Server (server/) ───┘
```

- **Kern** (`core/runtime.js`): eine Datei ohne Abhängigkeiten. Sie führt den Tisch, prüft jeden Zug und zählt die Partie. Sie läuft im Browser und auf dem Server unverändert, deshalb gelten überall dieselben Regeln.
- **Lokales Spiel:** Kern und KI laufen in einem Worker, damit die Oberfläche beim Nachdenken flüssig bleibt. Fremde Pakete laufen abgeschottet, ohne Netz und ohne Zugriff auf die Seite.
- **Server:** ein kleiner Dienst mit Node.js, einer Datenbankdatei und WebSocket. Er liefert die App aus, führt Lobbys und Tische und schreibt die Bestenliste. Jeder kann ihn selbst betreiben. Das [Protokoll](PROTOKOLL.md) ist dokumentiert.
- **Firebase später:** Die App spricht den Online-Dienst nur über `app/net/backend.js` an. Für einen Wechsel wird diese Schicht ersetzt, Spiele und Oberfläche bleiben. Wichtig dabei: Auch dann müssen Züge auf einem Server geprüft werden, etwa in Cloud Functions. Eine reine Datenbank reicht nicht, weil sonst jeder fremde Karten lesen könnte.

Der Server schickt jedem Platz nur, was dieser sehen darf. Verdeckte Karten verlassen den Server nicht. Wer die Verbindung mitliest, erfährt also nichts, was er nicht ohnehin sieht.

### Pakete

| Art | Inhalt | Programmcode |
|---|---|---|
| Spiel | Regeln, Klappentext, Optionen, auf Wunsch eigene KI | ja |
| Gegner | Figuren mit Bild, Stufe und Sprüchen, auf Wunsch eigener Kopf | nur für einen eigenen Kopf |
| Kartenset | Bilder für Vorder- und Rückseiten | nein |
| Münzset | Bilder für Spielmünzen | nein |

Die mitgelieferten Inhalte benutzen dasselbe Format wie fremde. So bleibt es vollständig, und jedes mitgelieferte Paket ist zugleich ein Beispiel. `tools/pruefen.mjs` prüft ein Paket und nennt Fehler im Klartext.

### KI in vier Stufen

Alle Stufen sehen nur, was ein Mensch auf diesem Platz sehen würde. Die KI schummelt nie, auch nicht auf der höchsten Stufe.

1. **Leicht:** befolgt einfache Faustregeln, übersieht einiges und ist freundlich zu Einsteigern.
2. **Mittel:** spielt solide und merkt sich das Wichtigste.
3. **Stark:** verteilt die unbekannten Karten viele Male zufällig, rechnet jeden Zug darin durch und nimmt den besten.
4. **Profi:** hat für fast jedes Spiel einen eigenen Rechenweg, schließt aus gespielten Karten und Ansagen auf fremde Blätter und denkt bis zu gut einer Sekunde nach. Wie viel stärker sie ist, steht je Spiel in [PROFI.md](PROFI.md), auch wo sie es nicht ist.

Bringt ein Spiel keinen eigenen Kopf mit, springt eine allgemeine KI ein, die mit solchen Stichproben arbeitet. Dafür muss das Spiel die Funktion `determinize` anbieten. Ob die Stufen sich wirklich unterscheiden, wird gemessen: Die höhere Stufe muss in vielen Runden gegen die niedrigere klar vorn liegen.

## Online spielen

**Lobbys.** Jeder kann eine Runde eröffnen oder einer beitreten. Offene Lobbys stehen in der Liste. Eine Lobby mit Passwort oder ohne Eintrag in der Liste ist privat, der Einladungscode ersetzt das Passwort. Freie Plätze füllt die KI. Wer geht oder die Verbindung verliert, wird von der KI vertreten, damit die anderen weiterspielen können.

**Chat.** Unter Fremden gibt es nur fertige Sätze. Freier Text ist in privaten Runden möglich, wo sich die Leute kennen. Das begrenzt Beleidigungen und unerwünschte Kontakte, ohne dass jemand ständig mitlesen muss. Nach der Partie geht der Chat in der Abrechnung weiter.

Wer verbunden ist, erreicht außerdem alle anderen im Chat für alle. Dort setzt man Nachrichten aus Bausteinen zusammen, manche mit einer Lücke für Spiel, Zahl oder Uhrzeit. Weil nur die Kennungen verschickt werden, liest jeder sie in seiner Sprache. Beim Flüstern zu zweit gibt es freien Text, sobald beide einander geschrieben haben, und eine Einladung an den eigenen Tisch, die auch ein Passwort überflüssig macht. Jeder kann andere stumm schalten und Nachrichten melden.

**Bestenliste.** Für jedes Spiel gibt es eine eigene Liste, weltweit und nach Land, insgesamt und je Monat. Gegen Menschen (`online`) und allein gegen die KI (`solo`) wird getrennt gewertet. Alle starten mit 1000 Punkten. Wer gegen Stärkere gewinnt, steigt mehr.

Gezählt werden nur Partien, die auf dem Server gespielt wurden. Bei einer Partie im eigenen Browser könnte jeder das Ergebnis verändern, und die Liste wäre wertlos. Das Land gibt jeder selbst an, es wird nicht überprüft. „Weltweit“ heißt: alle, die auf diesem Server spielen. Mehrere unabhängige Server haben getrennte Listen.

## Datenschutz, Jugendschutz, Recht

Das ist eine Arbeitsliste und **keine Rechtsberatung**. Wer einen öffentlichen Server betreibt, ist selbst verantwortlich und sollte offene Punkte fachkundig klären lassen. Die Angaben gehen von einem Betrieb in Deutschland aus.

- [ ] **Impressum** mit echten Angaben des Betreibers einsetzen.
- [ ] **Datenschutzerklärung** anpassen: Name, Land, Figur, Kennung, Partien, Wertungen, Meldungen, Server-Protokolle, Hoster, Speicherfristen.
- [x] **Sparsam bleiben:** kein Konto, keine E-Mail, keine Werbung, keine Tracker, Schriften vom eigenen Server.
- [x] **Löschen:** Jeder kann sein Profil samt Einträgen in den Einstellungen selbst löschen.
- [ ] **Verschlüsselte Verbindung** (HTTPS und WSS) einrichten.
- [ ] **Meldungen** regelmäßig ansehen und eine Kontaktadresse nennen. Prüfen, welche Pflichten aus dem Digital Services Act gelten.
- [ ] **Kinder:** Freier Text bleibt auf private Runden beschränkt. Vor einer gezielten Ansprache von Kindern gesondert beraten lassen.
- [x] **Spielgeld ohne Geldwert:** Münzen kann man nicht kaufen, verkaufen, auszahlen oder gegen etwas tauschen. Pakete mit echtem Einsatz sind verboten.
- [ ] **Casinospiele:** Vor einer Veröffentlichung in App-Läden die Regeln für simuliertes Glücksspiel und die Alterseinstufung prüfen.
- [x] **Lizenzen:** Der Code steht unter AGPL. Wer den Server verändert und öffentlich betreibt, muss seinen Quelltext anbieten. Fremde Pakete haben eigene Lizenzen.
- [x] **Namen:** Keine Marken als Titel oder im Bild verwenden.

## Risiken und Gegenmaßnahmen

| Risiko | Was wir dagegen tun |
|---|---|
| Ein Regelfehler kostet Vertrauen | Zufallsprüfung, nachgerechnete Beispiele, Hausregeln als klar benannte Optionen |
| Wenige Spieler online, leere Lobbys | volles Spiel gegen die KI, freie Plätze füllt die KI, Einladung per Link |
| KI zu dumm oder zu langsam | Stufen gegeneinander messen, feste Rechenzeit je Zug, Ersatzzug bei Fehlern |
| Fremde Pakete mit Schadcode | Abschottung ohne Netz, auf dem Server nur vom Betreiber ausgewählte Pakete |
| Beleidigungen und Belästigung | fertige Sätze unter Fremden, Stummschalten, Melden, begrenzte Nachrichtenzahl |
| Manipulierte Bestenliste | Wertung nur für Server-Partien, Züge werden dort geprüft. Absprachen zwischen Bekannten lassen sich nicht ganz verhindern |
| Server fällt aus oder wird zu teuer | App läuft ohne Server weiter, Sicherungen, austauschbarer Online-Dienst |
| Ein einzelner Mensch trägt alles | offenes Format, Dokumentation, kleine Dateien, automatische Tests |

## Schritteplan

Häkchen bedeuten: im Projekt vorhanden und beim Schreiben dieses Dokuments nachgesehen. Offene Punkte können in Arbeit sein.

### Phase 1: diese Version

- [x] Kern mit Tisch, Runden, Speichern und allgemeiner KI
- [x] Paketformat und Protokoll beschrieben
- [x] Prüfprogramm für Pakete
- [x] Regeln aller Spiele bestehen die Zufallsprüfung
- [x] Katalog mit 50 Spielen, Klappentexten in zwei Sprachen und Aufwandsschätzung
- [x] Eigene KI je Spiel, Stufen gegeneinander gemessen (Mau-Mau spielt mit der allgemeinen KI)
- [x] Regal, Buch und Tisch für Maus und Touch
- [x] Partie speichern und fortsetzen
- [x] Werkstatt: Pakete importieren und verwalten
- [x] Beispielpakete für alle vier Arten mit Anleitung
- [x] Kartensets, Münzsets und Gegnerfiguren als Pakete
- [x] Server mit Lobbys, Chat, Meldungen und Bestenliste
- [x] Anleitung zum Selbsthosten und zum späteren Wechsel auf Firebase
- [x] Vorlagen für Impressum und Datenschutz
- [x] Typische Wege durchgespielt, Fehler behoben, noch einmal durchgespielt
- [x] Weitere Bücher: Mau-Mau, Schwimmen, Rommé, Siebzehn und Vier, Lügen

### Phase 2: Öffnen und zuhören

- [ ] Öffentlicher Server mit Sicherung und Überwachung
- [ ] Rückmeldungen sammeln, die häufigsten Stolperstellen beheben
- [x] Einstiegshilfe je Spiel: Tutorials mit festen Karten

### Phase 3: Das Regal füllen

- [x] Patience-Bausteine, Solitär (Klondike) und Spider
- [x] FreeCell und Pyramide
- [x] Gleiche Karten auf einmal spielen, Präsident
- [x] Punktziel, Schnapsen, Sechsundsechzig und Gin Rommé
- [x] Strafpunkte und Hearts
- [x] Teams und Canasta
- [x] Spielhilfe in drei Stufen, abweichende Regeln am Tisch und Suche nach Regeln
- [x] Tutorials: geführte Lernpartien im Paketformat, für jedes spielbare Spiel
- [x] Tagesaufgabe: jeden Tag eine Patience und eine Partie, für alle mit denselben Karten, ohne Server
- [x] Tagesaufgaben mit allen 50 Spielen, eigenen Zielen und Zusatzaufgaben, geprüft bis Ende 2027
- [x] Erfolge mit Siegeln, dazu Regalstücke, Tischtücher, Kartenrücken und Avatare zum Freischalten
- [x] Gut lesbar: Schriftgröße einstellbar, glattes Kartenset und Großdruck, beides beim ersten Besuch direkt auf der Startseite
- [x] Android-App als Testversion, Tische über Bluetooth: [LOKAL.md](LOKAL.md)
- [ ] Am selben Ort ohne App (WLAN mit QR-Code), auf dem iPhone, ein Handy für alle: Entwurf in [LOKAL.md](LOKAL.md)
- [x] Schafkopf
- [x] Blackjack
- [x] Quartett mit eigenem Monsterblatt und Texas Hold’em mit Spielgeld

- [x] Alle 50 Bücher spielbar: 28 weitere Spiele von Schwarzer Peter bis Pikett, mit KI, Tutorials und Hausregeln
- [x] Echtzeit am Tisch (Speed, Schlafmütze, Katz und Maus), auch online mit Ausgleich für langsame Leitungen
- [x] Tarockblatt, Schweizer und italienische Karten
- [x] „Profi“ als vierte Stärke der Computergegner, je Spiel gegen „stark“ gemessen
- [x] Tagesaufgaben und Erfolge für alle 50 Spiele
- [x] Bietkasten, Steckbrett, Setzfelder und Verlauf als Bausteine für eigene Pakete

### Phase 4: Gemeinschaft und Wachstum

- [ ] Verzeichnis geprüfter Pakete aus der Gemeinschaft
- [x] Turniere mit einstellbaren Zeitplänen und wiederkehrende Tischrunden, Ergebnisse auf dem Server
- [ ] Anbindung an Firebase als zweite Möglichkeit neben dem eigenen Server
- [x] Spanisch, Französisch, Portugiesisch (Brasilien), Übersetzen in der App
- [x] Weitere Sprachen: Indonesisch, Chinesisch, Hindi, Bengalisch, Serbisch
- [x] Weitere Sprachen: Italienisch, Katalanisch, Türkisch, Arabisch (mit Oberfläche von rechts nach links)

## Die Liste der 50 Spiele

Alle Spiele mit Regeln, KI, Oberfläche und geschätztem Aufwand stehen in [SPIELE.md](SPIELE.md). Dort steht auch, welche Bausteine dem Paketformat noch fehlen. Welche Hausregeln es schon gibt und welche noch möglich sind, steht in [HAUSREGELN.md](HAUSREGELN.md).

### Wie die Reihenfolge entstanden ist

**Es gibt keine amtliche Rangliste der beliebtesten Kartenspiele.** Eine Umfrage, die viele klassische Kartenspiele in Deutschland direkt vergleicht, haben wir bei einer kurzen Suche nicht gefunden. Die Reihenfolge ist deshalb eine begründete Auswahl und keine Messung. Drei Fragen waren wichtig, in dieser Reihenfolge:

1. **Wie verbreitet ist das Spiel im deutschen Sprachraum?** Landesweit bekannte Spiele stehen vor regionalen.
2. **Wie bekannt ist es international?** Das hebt zum Beispiel Solitär, Poker und Blackjack.
3. **Passt es in diese Sammlung?** Abwechslung zählt: Stichspiele, Ablegen, Sammeln, Casino, Familie und Patiencen sollen alle vertreten sein.

Diese Anhaltspunkte haben wir gefunden:

- Die Regelsammlung Pagat führt Skat als deutsches Nationalspiel, ordnet Doppelkopf vor allem dem Norden zu und nennt Schafkopf und Watten als Lieblinge in Bayern. [1]
- In einer Ipsos-Umfrage von 2015 (1.000 Personen in Deutschland) taucht Rommé unter den Lieblingsspielen auf, Solitär war das beliebteste PC-Spiel. [2]
- Das Portal deutschland.de zählte Rommé auch 2025 zu den Favoriten. [3]
- In den USA hat YouGov 2023 gefragt, wer welches Spiel schon gespielt hat (1.000 Erwachsene): Solitär 83 Prozent, Go Fish 79, Blackjack 70, Poker 60, Gin Rommé 52, Spades 50, Hearts 46, Cribbage 20, Euchre 19. [4]
- Ein Überblick von Gameswelt aus dem Jahr 2020 nennt unter anderem Skat, Schafkopf, Doppelkopf, Rommé, Mau-Mau, Poker, Blackjack und Solitär. Zahlen dazu enthält er nicht. [5]

Alle Quellen wurden im Dezember 2026 abgerufen. Die Regeln einiger Spiele haben wir zusätzlich bei Pagat nachgeschlagen.

**Was eigene Einschätzung ist:** Für Mau-Mau, Schwimmen, Canasta, Schwarzer Peter und viele andere haben wir keine Zahlen gefunden. Ihre Plätze beruhen auf Erfahrung. Bauernskat steht auf Platz 12, weil er zur ersten Version gehört und ein guter Einstieg ist. Go Fish, Hearts und Spades stehen tiefer, als es die US-Zahlen nahelegen, weil der Schwerpunkt auf Deutschland liegt. Ab etwa Platz 30 sind die Abstände klein, die Reihenfolge ließe sich dort auch anders begründen. Sobald genug Leute mitspielen, sollten echte Spielzahlen die Schätzung ersetzen.

Quellen:

1. Pagat, Card games in Germany: <https://www.pagat.com/national/germany.html>
2. Ipsos, Some Games Never Change, März 2015: <https://www.ipsos.com/de-de/brettspiele-some-games-never-change>
3. deutschland.de, Was Deutschland spielt, August 2025: <https://www.deutschland.de/de/topic/leben/was-deutschland-spielt>
4. YouGov, How Americans feel about 30 card games, Juni 2023: <https://yougov.com/en-us/articles/45795-how-americans-feel-about-30-card-games>
5. Gameswelt, Die beliebtesten Kartenspiele in Deutschland, Juli 2020: <https://www.gameswelt.de/sonstiges-aus-der-welt-der-spiele/kampagne/die-beliebtesten-kartenspiele-in-deutschland-303396>

### Warum bekannte Markenspiele fehlen

UNO, Skip-Bo, Phase 10, Wizard, Ligretto, 6 nimmt! und Elfer raus! gehören Verlagen. Eine reine Spielidee ist meist nicht geschützt, Name, Gestaltung und Regeltexte dagegen schon. Damit niemand Ärger bekommt, enthält die Sammlung nur klassische, freie Spiele. Für viele Marken gibt es dort nahe Verwandte:

| Wer das mag | findet hier |
|---|---|
| UNO | Mau-Mau, international als Crazy Eights bekannt |
| Skip-Bo | Katz und Maus (Spite and Malice) |
| Phase 10 | Rommé und Canasta |
| Wizard | Oh Hell |
| Ligretto | Speed |
| Elfer raus! | Fan Tan |
| Memory | Paare finden |

Zu 6 nimmt! kennen wir keinen freien Vorläufer, der sich ähnlich genug spielt.

Auch bei den Namen wählen wir freundlich: Das Spiel, das viele unter einem Schimpfwort kennen, heißt hier Präsident.
