<!-- Erzeugt von tools/spiele-doku.mjs aus catalog/games.json. Nicht von Hand ändern. -->

# Die 50 Spiele

Diese Übersicht fasst alle Bücher im Regal zusammen und schätzt, was ihre Umsetzung kostet. Sie entsteht aus `catalog/games.json`. Nach einer Änderung dort: `node tools/spiele-doku.mjs`.

Wie die Reihenfolge zustande kam, steht im [Konzept](KONZEPT.md#die-liste-der-50-spiele). Die vollständigen Klappentexte mit den Regeln stehen im Katalog und im jeweiligen Buch.

## So liest du die Schätzung

Die Tage sind Schätzungen in Personentagen für jemanden, der das Paketformat und JavaScript gut kennt. Darin stecken Regeln, KI, Oberfläche, Texte in zwei Sprachen und Tests. Gemessen ist davon nichts. Neue Bausteine kosten beim ersten Spiel, das sie braucht, eher etwas mehr und danach fast nichts mehr. Baut eine Schätzung auf einem anderen Spiel auf, steht es dabei.

| Größe | Personentage |
|---|---|
| S | 1 bis 3 |
| M | 4 bis 6 |
| L | 7 bis 12 |
| XL | ab 13 |

Schwierigkeit meint das Lernen des Spiels, von 1 (sofort spielbar) bis 5 (jahrelanges Lernen). 4 Spiele gehören zur ersten Version und sind mit ★ markiert. Die übrigen 46 sind zusammen auf 250 Personentage geschätzt.

## Übersicht

| Platz | Spiel | Karten | Spieler | Schwierigkeit | Aufwand | Tage |
|---:|---|---:|---|---:|---|---:|
| 1 | [Skat](#skat) ★ | 32 | 3 | 4 | L | 12 |
| 2 | [Mau-Mau](#mau-mau) ★ | 32 | 2–5 | 1 | S | 2 |
| 3 | [Rommé](#romme) | 110 | 2–6 | 2 | L | 9 |
| 4 | [Solitär (Klondike)](#solitaer) | 52 | 1 | 2 | M | 5 |
| 5 | [Doppelkopf](#doppelkopf) ★ | 48 | 4 | 4 | XL | 14 |
| 6 | [Poker (Texas Hold'em)](#texas-holdem) | 52 | 2–8 | 3 | L | 10 |
| 7 | [Schafkopf](#schafkopf) | 32 | 4 | 4 | L | 10 |
| 8 | [Canasta](#canasta) | 108 | 2–4 | 3 | L | 11 |
| 9 | [Schwimmen](#schwimmen) | 32 | 2–8 | 1 | S | 3 |
| 10 | [Blackjack](#blackjack) | 312 | 1–7 | 2 | M | 4 |
| 11 | [Präsident](#praesident) | 52 | 3–7 | 2 | M | 4 |
| 12 | [Bauernskat](#offiziersskat) ★ | 32 | 2 | 2 | M | 5 |
| 13 | [Schwarzer Peter](#schwarzer-peter) | 31 | 2–6 | 1 | S | 2 |
| 14 | [Spider](#spider) | 104 | 1 | 3 | S | 3 |
| 15 | [Bridge](#bridge) | 52 | 4 | 5 | XL | 20 |
| 16 | [Jass (Schieber)](#jass) | 36 | 4 | 4 | L | 9 |
| 17 | [Quartett](#quartett) | 32 | 3–5 | 1 | S | 3 |
| 18 | [Schnapsen](#schnapsen) | 20 | 2 | 3 | M | 5 |
| 19 | [Lügen](#luegen) | 52 | 3–8 | 1 | S | 3 |
| 20 | [Sechsundsechzig](#sechsundsechzig) | 24 | 2 | 2 | S | 2 |
| 21 | [Watten](#watten) | 32 | 4 | 3 | M | 6 |
| 22 | [Gin Rommé](#gin-rummy) | 52 | 2 | 2 | M | 4 |
| 23 | [FreeCell](#freecell) | 52 | 1 | 3 | S | 2 |
| 24 | [Hearts](#hearts) | 52 | 3–5 | 3 | M | 5 |
| 25 | [Krieg](#krieg) | 52 | 2 | 1 | S | 1 |
| 26 | [Durak](#durak) | 36 | 2–6 | 2 | M | 5 |
| 27 | [Binokel](#binokel) | 40 | 3 oder 4 | 4 | L | 10 |
| 28 | [Tarock (Königrufen)](#tarock) | 54 | 4 | 5 | XL | 20 |
| 29 | [Siebzehn und Vier](#siebzehn-und-vier) | 32 | 2–7 | 1 | S | 2 |
| 30 | [Go Fish](#go-fish) | 52 | 2–6 | 1 | S | 2 |
| 31 | [Spades](#spades) | 52 | 4 | 3 | M | 5 |
| 32 | [Paare finden](#paare-finden) | 52 | 2–6 | 1 | S | 2 |
| 33 | [Belote](#belote) | 32 | 4 | 3 | M | 6 |
| 34 | [Pyramide](#pyramide) | 52 | 1 | 2 | S | 2 |
| 35 | [Dou Dizhu](#dou-dizhu) | 54 | 3 | 3 | L | 8 |
| 36 | [Schlafmütze](#schlafmuetze) | 32 | 3–8 | 1 | M | 5 |
| 37 | [Oh Hell](#oh-hell) | 52 | 3–7 | 2 | S | 3 |
| 38 | [Cribbage](#cribbage) | 52 | 2–4 | 3 | M | 6 |
| 39 | [Euchre](#euchre) | 24 | 4 | 3 | M | 4 |
| 40 | [Scopa](#scopa) | 40 | 2–4 | 2 | S | 3 |
| 41 | [Katz und Maus](#katz-und-maus) | 104 | 2 | 2 | M | 5 |
| 42 | [Whist](#whist) | 52 | 4 | 3 | S | 3 |
| 43 | [Französisches Tarot](#tarot) | 78 | 3–5 | 4 | XL | 13 |
| 44 | [Baccarat](#baccarat) | 416 | 1–7 | 1 | S | 2 |
| 45 | [Pişti](#pisti) | 52 | 2 oder 4 | 1 | S | 2 |
| 46 | [Briscola](#briscola) | 40 | 2–4 | 2 | S | 2 |
| 47 | [Palace](#palace) | 52 | 2–5 | 2 | M | 4 |
| 48 | [Speed](#speed) | 52 | 2 | 2 | M | 6 |
| 49 | [Fan Tan](#fan-tan) | 52 | 3–8 | 1 | S | 2 |
| 50 | [Pikett](#piquet) | 32 | 2 | 4 | L | 7 |

## Die nächsten zehn Spiele

Empfohlen nach Nutzen und Aufwand: zuerst, was viele kennen und wenig kostet, dann Spiele, deren Bausteine weitere Spiele billiger machen.

1. **Schwimmen** (S, 3 Tage): Bis zu acht Personen, jede Runde dauert nur Minuten. Damit bekommt die Sammlung ein Spiel für größere Gruppen, ebenfalls ohne neue Bausteine.
2. **Schafkopf** (L, 10 Tage): Holt Bayern an den Tisch. Viel Arbeit, aber Regeln, KI und Tests lassen sich von Skat und Doppelkopf übernehmen, solange dieses Wissen frisch ist.
3. **Solitär (Klondike)** (M, 5 Tage): Das bekannteste Spiel für eine Person. Der Aufwand steckt in den Patience-Bausteinen, die danach Spider, FreeCell und Pyramide billig machen.
4. **Spider** (S, 3 Tage): Mit den Bausteinen aus Klondike in wenigen Tagen fertig. Gut für alle, denen Klondike zu leicht geworden ist.
5. **Präsident** (M, 4 Tage): Ein lockeres Spiel für drei bis sieben Personen. Führt die Mehrfachauswahl ein, die Rommé, Canasta und Dou Dizhu brauchen.
6. **Schnapsen** (M, 5 Tage): Ein kurzes, tiefes Spiel für zwei und der Einstieg nach Österreich. Führt das Punktziel ein, das viele weitere Spiele brauchen.
7. **Sechsundsechzig** (S, 2 Tage): Wenig Arbeit, sobald Schnapsen steht, denn Regeln, KI und Oberfläche sind fast gleich.
8. **Rommé** (L, 9 Tage): Nannten Befragte in einer Ipsos-Umfrage unter den Lieblingsspielen der Deutschen. Der größte Brocken der zehn neben Schafkopf. Baut auf der Mehrfachauswahl auf und bringt die Gruppen-Zone, die auch Canasta nutzt.
9. **Gin Rommé** (M, 4 Tage): Der Klassiker für zwei Personen weltweit. Baut auf den Gruppen aus Rommé auf und ist danach schnell fertig.
10. **Hearts** (M, 5 Tage): International bekannt und klar geregelt. Nutzt das Punktziel und zeigt, wie gleichzeitiges Weitergeben von Karten geht.

Zusammen sind das etwa 50 Personentage.

## Fehlende Bausteine

Diese Fähigkeiten hat das Paketformat in Version 1 noch nicht oder nur über Umwege. Gezählt ist, wie viele der 50 Spiele sie brauchen.

| Baustein | Spiele | Was fehlt |
|---|---:|---|
| Punktziel | 15 | Eine Partie läuft bis zu einem Punktestand statt über eine feste Rundenzahl. Vorzeitig beenden geht schon (`matchOver`), es fehlt die Auswahl im Buch und der Gesamtstand in `setup()`. |
| Mehrfachauswahl | 7 | Mehrere Karten antippen und zusammen spielen, mit Vorschlägen für gültige Kombinationen. Heute geht das nur über einzelne An- und Abwahl-Aktionen im Spiel selbst. |
| Kaskaden-Zone | 5 | Karten, die sich versetzt überlappen, zum Beispiel lange Reihen in Patiencen. |
| Einsätze | 4 | Münzstapel je Platz, Topf in der Mitte und die Wahl eines freien Betrags. Münzsets gibt es schon, aber kein Feld dafür in der Ansicht. |
| Einzelwertung | 4 | Bestenliste nach Zeit, Zügen oder Punkten für Spiele ohne Gegner. Die jetzige Wertung vergleicht immer Gegner. |
| Rückgängig | 4 | Züge zurücknehmen, wo niemand sonst betroffen ist. |
| Kartenfolgen ziehen | 3 | Mehrere zusammenhängende Karten als Block verschieben. |
| Echtzeit | 2 | Alle spielen gleichzeitig ohne Reihenfolge. Braucht ein eigenes Tempo für die KI und einen fairen Ausgleich der Verbindungszeiten. |
| Gruppen-Zone | 2 | Viele kleine Auslagen nebeneinander, an die man einzeln anlegen kann. |
| Tarockblatt | 2 | Kartenkürzel über die vier Farben und zwei Joker hinaus: nummerierte Trümpfe, Reiter, Sküs und Excuse. |
| Bietkasten | 1 | Viele Gebote als kompaktes Feld, dazu der Verlauf der Reizung. |
| Punktebrett | 1 | Ein Steckbrett als eigene Anzeige. |

## Alle Spiele im Einzelnen

<a id="skat"></a>
### 1. Skat

Einer gegen zwei, und zwei verdeckte Karten können alles ändern.

- **Stand:** gehört zur ersten Version
- **Art:** Stichspiel
- **Auch bekannt als oder nah verwandt:** Einheitsskat
- **Karten:** 32
- **Blatt:** 32 Blatt (7 bis Ass), französisch oder deutsch
- **Spieler:** 3, etwa 20 Minuten, Schwierigkeit 4 von 5
- **Herkunft:** Altenburg in Thüringen, frühes 19. Jahrhundert
- **Aufwand:** L, 12 Tage
  - Regeln: Reizen, Skataufnahme, Handspiel, Null mit eigener Kartenreihenfolge, Spitzen, Schneider, Schwarz, Kontra und Re, Überreizen. Viele Sonderfälle, die Tests brauchen.
  - KI: Anspruchsvoll: Blattbewertung fürs Reizen, Drücken und ein Gegenspiel, in dem zwei Köpfe ohne Absprache zusammenarbeiten.
  - Oberfläche: Reizknöpfe, zwei Karten zum Drücken auswählen, Ansagen in Gruppen, gut lesbare Abrechnung.
  - Fehlende Bausteine: keine

<a id="mau-mau"></a>
### 2. Mau-Mau

Karten loswerden, Sieben kontern und das letzte Wort nicht vergessen.

- **Stand:** gehört zur ersten Version
- **Art:** Ablegespiel
- **Auch bekannt als oder nah verwandt:** Tschau Sepp, Crazy Eights
- **Karten:** 32
- **Blatt:** 32 Blatt (7 bis Ass), französisch oder deutsch
- **Spieler:** 2–5, etwa 8 Minuten, Schwierigkeit 1 von 5
- **Aufwand:** S, 2 Tage
  - Regeln: Wenige Regeln. Aufwand machen nur die Hausregeln als Optionen: Sieben stapeln, Bube auf Bube, Ziehen bis es passt.
  - KI: Einfach. Die allgemeine KI reicht zum Start, wenn das Spiel determinize anbietet.
  - Oberfläche: Ablage und Stapel sind vorhanden. Dazu kommt die Farbwahl nach dem Buben und das „Mau“ als Sprechblase.
  - Fehlende Bausteine: keine

<a id="romme"></a>
### 3. Rommé

Sätze und Reihen sammeln, auslegen, anlegen und im richtigen Moment fertig sein.

- **Art:** Sammelspiel
- **Englisch:** Rummy
- **Auch bekannt als oder nah verwandt:** Rommee, Rummy
- **Karten:** 110
- **Blatt:** 2 × 52 Blatt und 6 Joker
- **Spieler:** 2–6, etwa 30 Minuten, Schwierigkeit 2 von 5
- **Aufwand:** L, 9 Tage
  - Regeln: Gültige Kombinationen mit Jokern erkennen, Erstauslage berechnen, Anlegen und Jokertausch. Ass oben oder unten muss eindeutig geregelt sein.
  - KI: Mittel: beste Zerlegung der Hand suchen, Ablage mit Blick auf die Auslagen der anderen wählen.
  - Oberfläche: Hand mit 14 und mehr Karten sortieren, mehrere Karten zusammen auslegen, viele kleine Auslagen auf dem Handy lesbar halten.
  - Fehlende Bausteine: Mehrfachauswahl, Gruppen-Zone

<a id="solitaer"></a>
### 4. Solitär (Klondike)

Vier Farben, sieben Reihen und immer noch eine Runde.

- **Art:** Patience
- **Englisch:** Klondike Solitaire
- **Auch bekannt als oder nah verwandt:** Klondike, Patience
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 1, etwa 10 Minuten, Schwierigkeit 2 von 5
- **Aufwand:** M, 5 Tage
  - Regeln: Einfach und gut prüfbar. Wer nur lösbare Ausgangslagen anbieten will, braucht zusätzlich ein Suchprogramm.
  - KI: Keine Gegner. Sinnvoll sind ein Tippgeber und das automatische Ablegen am Ende.
  - Oberfläche: Sieben lange Reihen auf schmalen Bildschirmen, ganze Folgen ziehen, Rücknahme. Diese Bausteine nützen danach allen Patiencen.
  - Fehlende Bausteine: Kaskaden-Zone, Kartenfolgen ziehen, Rückgängig, Einzelwertung

<a id="doppelkopf"></a>
### 5. Doppelkopf

Zwei gegen zwei, nur weiß am Anfang niemand, wer zu wem gehört.

- **Stand:** gehört zur ersten Version
- **Art:** Stichspiel
- **Auch bekannt als oder nah verwandt:** Doko
- **Karten:** 48
- **Blatt:** 2 × 24 Blatt (9 bis Ass)
- **Spieler:** 4, etwa 25 Minuten, Schwierigkeit 4 von 5
- **Herkunft:** Deutschland, mit dem Schafkopf verwandt
- **Aufwand:** XL, 14 Tage
  - Regeln: Doppelte Karten, geheime Parteien, Hochzeit, mehrere Soloarten, Ansagen mit Fristen, Sonderpunkte. Viele Hausregeln als Optionen.
  - KI: Anspruchsvoll: Der Kopf muss schätzen, wer sein Partner ist, und darf sich selbst nicht vorschnell verraten.
  - Oberfläche: Zwölf Handkarten, Ansagen auch außerhalb des eigenen Zugs, Anzeige der Parteien erst, wenn sie bekannt sind.
  - Fehlende Bausteine: keine

<a id="texas-holdem"></a>
### 6. Poker (Texas Hold'em)

Zwei eigene Karten, fünf für alle und ein Gesicht, das nichts verrät.

- **Art:** Casino (nur Spielgeld)
- **Auch bekannt als oder nah verwandt:** Hold'em, Texas Hold'em
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 2–8, etwa 30 Minuten, Schwierigkeit 3 von 5
- **Herkunft:** Texas, 20. Jahrhundert
- **Aufwand:** L, 10 Tage
  - Regeln: Handvergleich ist überschaubar. Aufwendig sind Setzrunden, Nebentöpfe, Mindest-Erhöhungen und das Ausscheiden.
  - KI: Schwierig: Gewinnchancen lassen sich ausrechnen, glaubwürdiges Bluffen und das Lesen der Gegner nicht so leicht.
  - Oberfläche: Münzstapel vor jedem Platz, Topf in der Mitte, Auswahl der Einsatzhöhe mit Maus und Finger. Hinweis auf Spielgeld ohne Wert.
  - Fehlende Bausteine: Einsätze

<a id="schafkopf"></a>
### 7. Schafkopf

Ruf ein Ass und finde heraus, wer es in der Hand hält.

- **Art:** Stichspiel
- **Auch bekannt als oder nah verwandt:** Schafkopfen, Bayerischer Schafkopf
- **Karten:** 32
- **Blatt:** 32 Blatt (7 bis Ass), bayerisches Bild
- **Spieler:** 4, etwa 20 Minuten, Schwierigkeit 4 von 5
- **Herkunft:** Bayern
- **Aufwand:** L, 10 Tage
  - Regeln: Rufspiel mit Sonderregeln fürs gerufene Ass, Davonlaufen, Wenz, Solo, Laufende, Stoß. Kurze Karte mit 24 Blatt als Option.
  - KI: Anspruchsvoll, aber gut aus Skat und Doppelkopf ableitbar: verdeckte Partnerschaft und Trumpfzählung.
  - Oberfläche: Kommt mit den vorhandenen Bausteinen aus. Bayerische Farbnamen müssen aus dem Kartenset übernommen werden.
  - Fehlende Bausteine: keine

<a id="canasta"></a>
### 8. Canasta

Sieben gleiche Karten, zwei Teams und ein Ablagestapel, den alle haben wollen.

- **Art:** Sammelspiel
- **Karten:** 108
- **Blatt:** 2 × 52 Blatt und 4 Joker
- **Spieler:** 2–4, etwa 60 Minuten, Schwierigkeit 3 von 5
- **Herkunft:** Uruguay, 1939
- **Aufwand:** L, 11 Tage
  - Regeln: Viele Einzelheiten: eingefrorener Stapel, Erstmeldung nach Punktestand, rote und schwarze Dreien, verdecktes Ausmachen, Varianten zu zweit und zu dritt.
  - KI: Mittel bis schwer: Entscheidung über den Ablagestapel, Rücksicht auf das Team, richtiger Zeitpunkt zum Ausmachen.
  - Oberfläche: Große Hände, zwei Teamauslagen, mehrere Karten in einem Zug. Baut auf den Bausteinen von Rommé auf.
  - Fehlende Bausteine: Mehrfachauswahl, Gruppen-Zone, Punktziel

<a id="schwimmen"></a>
### 9. Schwimmen

Drei Karten, drei Leben und die Kunst, rechtzeitig zuzumachen.

- **Art:** Sammelspiel
- **Englisch:** Thirty-One (Schwimmen)
- **Auch bekannt als oder nah verwandt:** Einunddreißig, Schnauz, Knack
- **Karten:** 32
- **Blatt:** 32 Blatt (7 bis Ass), französisch oder deutsch
- **Spieler:** 2–8, etwa 15 Minuten, Schwierigkeit 1 von 5
- **Herkunft:** Deutschsprachiger Raum
- **Aufwand:** S, 3 Tage
  - Regeln: Kurz und eindeutig. Zu regeln sind die Startkarten des Gebers, Gleichstand und die Variante mit 32 Punkten für Feuer.
  - KI: Einfach: erwarteten Wert der Tauschmöglichkeiten schätzen und einen Zeitpunkt zum Zumachen wählen.
  - Oberfläche: Eine Karte tauschen heißt zwei Karten antippen. Leben als Marken am Platz zeigen, bis zu acht Plätze unterbringen.
  - Fehlende Bausteine: keine

<a id="blackjack"></a>
### 10. Blackjack

Näher an 21 als die Bank, aber keinen Punkt darüber.

- **Art:** Casino (nur Spielgeld)
- **Auch bekannt als oder nah verwandt:** Black Jack
- **Karten:** 312
- **Blatt:** 6 × 52 Blatt
- **Spieler:** 1–7, etwa 10 Minuten, Schwierigkeit 2 von 5
- **Herkunft:** Nachfahre des französischen Vingt-et-un
- **Aufwand:** M, 4 Tage
  - Regeln: Klein. Zu klären sind Teilen, Verdoppeln nach dem Teilen und das Mischen der sechs Blätter.
  - KI: Einfach: Für Mitspieler gibt es eine bekannte Grundstrategie, die Bank folgt festen Regeln.
  - Oberfläche: Einsatz mit Münzen legen, geteilte Blätter nebeneinander zeigen. Die Bank ist kein Sitz und braucht eine eigene Zone.
  - Fehlende Bausteine: Einsätze

<a id="praesident"></a>
### 11. Präsident

Heute Präsident, morgen Schlusslicht. Die Rangordnung entscheidet den Kartentausch.

- **Art:** Ablegespiel
- **Englisch:** President
- **Auch bekannt als oder nah verwandt:** Bettler, Kapitalismus
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 3–7, etwa 15 Minuten, Schwierigkeit 2 von 5
- **Aufwand:** M, 4 Tage
  - Regeln: Überschaubar. Der Kartentausch zwischen den Runden läuft über den Übertrag (carry). Hausregeln als Schalter.
  - KI: Mittel: Die Hand in möglichst wenige Züge zerlegen und hohe Karten zum richtigen Zeitpunkt ausgeben.
  - Oberfläche: Paare und Drillinge mit einem Tipp legen, Rang am Platz zeigen.
  - Fehlende Bausteine: Mehrfachauswahl

<a id="offiziersskat"></a>
### 12. Bauernskat

Skat für zwei, die Hälfte des Blatts liegt offen auf dem Tisch.

- **Stand:** gehört zur ersten Version
- **Art:** Stichspiel
- **Englisch:** Officers' Skat
- **Auch bekannt als oder nah verwandt:** Offiziersskat, Skat zu zweit
- **Karten:** 32
- **Blatt:** 32 Blatt (7 bis Ass), französisch oder deutsch
- **Spieler:** 2, etwa 8 Minuten, Schwierigkeit 2 von 5
- **Aufwand:** M, 5 Tage
  - Regeln: Kleiner Regelkern, dazu Kontra und Re, Schneider, Schwarz und Buben, die erst im Lauf des Spiels auftauchen.
  - KI: Gut machbar: Die Hälfte der Karten ist bekannt, der Rest lässt sich in Stichproben durchrechnen.
  - Oberfläche: Zwei Raster mit je acht Plätzen und Karten, die unter anderen liegen. Dafür gibt es die Zone „grid“.
  - Fehlende Bausteine: keine

<a id="schwarzer-peter"></a>
### 13. Schwarzer Peter

Paare ablegen und bloß nicht auf dem Pik-Buben sitzen bleiben.

- **Art:** Familienspiel
- **Englisch:** Old Maid (Black Peter)
- **Auch bekannt als oder nah verwandt:** Old Maid, Black Peter
- **Karten:** 31
- **Blatt:** 32 Blatt ohne den Kreuz-Buben
- **Spieler:** 2–6, etwa 10 Minuten, Schwierigkeit 1 von 5
- **Aufwand:** S, 2 Tage
  - Regeln: Sehr wenige Regeln. Die gezogene Karte darf nur der ziehende und der abgebende Spieler sehen.
  - KI: Kaum nötig, das Ziehen ist Zufall. Reizvoll sind passende Sprüche der Figuren.
  - Oberfläche: Beim Nachbarn eine verdeckte Karte antippen. Paare können von selbst abgelegt werden.
  - Fehlende Bausteine: keine

<a id="spider"></a>
### 14. Spider

Zehn Reihen, 104 Karten und ein Netz, das du selbst entwirren musst.

- **Art:** Patience
- **Englisch:** Spider Solitaire
- **Auch bekannt als oder nah verwandt:** Spider Solitaire, Spider Solitär
- **Karten:** 104
- **Blatt:** 2 × 52 Blatt
- **Spieler:** 1, etwa 15 Minuten, Schwierigkeit 3 von 5
- **Aufwand:** S, 3 Tage
  - Regeln: Kurz. Die Farbzahl (eine, zwei, vier) ist eine Option. Setzt die Patience-Bausteine aus Klondike voraus, sonst kommen etwa drei Tage dazu.
  - KI: Keine Gegner. Ein Tippgeber, der sinnvolle Züge vorschlägt, reicht.
  - Oberfläche: Zehn Reihen sind auf dem Handy eng: Karten müssen stark überlappen, bei langen Reihen noch stärker.
  - Fehlende Bausteine: Kaskaden-Zone, Kartenfolgen ziehen, Rückgängig, Einzelwertung

<a id="bridge"></a>
### 15. Bridge

Erst mit dem Partner eine Sprache finden, dann jeden Stich verdienen.

- **Art:** Stichspiel
- **Englisch:** Contract Bridge
- **Auch bekannt als oder nah verwandt:** Kontrakt-Bridge
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 4, etwa 30 Minuten, Schwierigkeit 5 von 5
- **Herkunft:** USA, 1925, aus dem Whist hervorgegangen
- **Aufwand:** XL, 20 Tage
  - Regeln: Spielregeln einfach, Reizung mit Kontra und Rekontra sowie die Abrechnung mit Gefahrenlage umfangreich.
  - KI: Sehr schwer: Die Gebote müssen nach einem gemeinsamen System gewählt und verstanden werden. Das Ausspielen ist mit Stichproben beherrschbar.
  - Oberfläche: Bietkasten mit 35 Geboten, Verlauf der Reizung, offene Hand des Partners, die ein anderer spielt. Erklärung der Gebote für Einsteiger.
  - Fehlende Bausteine: Bietkasten

<a id="jass"></a>
### 16. Jass (Schieber)

Das Schweizer Nationalspiel: Trumpf wählen oder zum Partner schieben.

- **Art:** Stichspiel
- **Auch bekannt als oder nah verwandt:** Schieber, Schieberjass
- **Karten:** 36
- **Blatt:** 36 Blatt (6 bis Ass), französisch oder deutschschweizerisch
- **Spieler:** 4, etwa 30 Minuten, Schwierigkeit 4 von 5
- **Herkunft:** Schweiz, seit dem 18. Jahrhundert
- **Aufwand:** L, 9 Tage
  - Regeln: Eigene Trumpfordnung, besondere Bedienregeln (Untertrumpfen, Buur), Weisen mit Vergleich, Stöck, Faktoren je Spielart.
  - KI: Mittel bis schwer: Trumpfwahl bewerten und ein Teamspiel ohne Absprache führen.
  - Oberfläche: Mit den vorhandenen Bausteinen machbar. Schweizer Farben brauchen ein eigenes Kartenset, Weisen eine kurze Anzeige.
  - Fehlende Bausteine: Punktziel

<a id="quartett"></a>
### 17. Quartett

Frag nach der richtigen Karte und merk dir, wer wonach gefragt hat.

- **Art:** Familienspiel
- **Englisch:** Quartets
- **Karten:** 32
- **Blatt:** 32 Blatt, je vier Karten mit gleichem Wert
- **Spieler:** 3–5, etwa 15 Minuten, Schwierigkeit 1 von 5
- **Aufwand:** S, 3 Tage
  - Regeln: Kurz und eindeutig.
  - KI: Mittel: Der Kopf muss sich gestellte Fragen merken. Auf leichter Stufe darf er vergessen, das wirkt menschlich.
  - Oberfläche: Auswahl in zwei Schritten: erst Person, dann Karte. Die Frage erscheint als Sprechblase.
  - Fehlende Bausteine: keine

<a id="schnapsen"></a>
### 18. Schnapsen

Zwanzig Karten, zwei Köpfe und ein Rennen bis 66.

- **Art:** Stichspiel
- **Auch bekannt als oder nah verwandt:** Schnapser
- **Karten:** 20
- **Blatt:** 20 Blatt (Zehn, Bube, Dame, König, Ass)
- **Spieler:** 2, etwa 15 Minuten, Schwierigkeit 3 von 5
- **Herkunft:** Österreich
- **Aufwand:** M, 5 Tage
  - Regeln: Zwei Spielphasen mit verschiedenen Bedienregeln, Ansagen, Tauschen, Zudrehen und die Strafe bei verfehlten 66.
  - KI: Gut machbar: Am Ende sind alle Karten bekannt und lassen sich vollständig durchrechnen. Heikel ist nur das Zudrehen.
  - Oberfläche: Offene Trumpfkarte quer unter dem Talon zeigen, Knöpfe für 20, 40, Zudrehen und Ausmelden.
  - Fehlende Bausteine: Punktziel

<a id="luegen"></a>
### 19. Lügen

Verdeckt legen, laut behaupten und hoffen, dass niemand nachschaut.

- **Art:** Ablegespiel
- **Englisch:** Cheat (I Doubt It)
- **Auch bekannt als oder nah verwandt:** Mogeln, Bluff, Cheat
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch (zu dritt auch 32)
- **Spieler:** 3–8, etwa 15 Minuten, Schwierigkeit 1 von 5
- **Aufwand:** S, 3 Tage
  - Regeln: Wenig. Zu regeln ist, ob nur der Nächste zweifeln darf oder alle, und ob Vierlinge abgelegt werden.
  - KI: Mittel: Wahrscheinlichkeit einer Lüge schätzen und selbst glaubwürdig lügen.
  - Oberfläche: Karten auswählen, Wert nennen, bestätigen. Kurzes Aufdecken mit Spannung.
  - Fehlende Bausteine: Mehrfachauswahl

<a id="sechsundsechzig"></a>
### 20. Sechsundsechzig

Ein Duell um 66 Augen, bei dem der richtige Moment mehr zählt als das Blatt.

- **Art:** Stichspiel
- **Englisch:** Sixty-Six
- **Auch bekannt als oder nah verwandt:** 66
- **Karten:** 24
- **Blatt:** 24 Blatt (9 bis Ass)
- **Spieler:** 2, etwa 15 Minuten, Schwierigkeit 2 von 5
- **Herkunft:** Deutschland
- **Aufwand:** S, 2 Tage
  - Regeln: Fast alles kommt vom Schnapsen: andere Handgröße, Neunen, Bonus für den letzten Stich. Ohne diese Vorlage eher fünf Tage.
  - KI: Der Kopf des Schnapsens passt mit kleinen Änderungen.
  - Oberfläche: Gleiche Oberfläche wie Schnapsen.
  - Fehlende Bausteine: Punktziel

<a id="watten"></a>
### 21. Watten

Drei Stiche genügen, und oft gewinnt, wer am überzeugendsten erhöht.

- **Art:** Stichspiel
- **Auch bekannt als oder nah verwandt:** Wattn
- **Karten:** 32
- **Blatt:** 32 Blatt (7 bis Ass), bayerisches Bild
- **Spieler:** 4, etwa 20 Minuten, Schwierigkeit 3 von 5
- **Herkunft:** Bayern und Tirol
- **Aufwand:** M, 6 Tage
  - Regeln: Kartenreihenfolge und Erhöhen sind schnell gebaut. Schwieriger ist die Festlegung auf eine Hausregel, dazu die Ansage „Trumpf oder Kritisch“.
  - KI: Mittel: fünf Karten sind schnell durchgerechnet, das Erhöhen und Aufgeben braucht aber Gefühl für Bluffs.
  - Oberfläche: Wahl von Schlag und Farbe durch zwei Personen, Knöpfe fürs Erhöhen. Zeichen zwischen Partnern bleiben im Online-Spiel weg.
  - Fehlende Bausteine: Punktziel

<a id="gin-rummy"></a>
### 22. Gin Rommé

Rommé im Duell: heimlich sammeln und im besten Moment klopfen.

- **Art:** Sammelspiel
- **Englisch:** Gin Rummy
- **Auch bekannt als oder nah verwandt:** Gin
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 2, etwa 15 Minuten, Schwierigkeit 2 von 5
- **Herkunft:** New York, 1909
- **Aufwand:** M, 4 Tage
  - Regeln: Beste Zerlegung der Hand berechnen, Klopfen, Anlegen, Unterbieten. Überschaubar, weil nur zum Schluss ausgelegt wird.
  - KI: Gut machbar: Die Zerlegung liefert eine klare Bewertung, dazu ein Gedächtnis für aufgenommene Karten.
  - Oberfläche: Hand automatisch gruppieren und die übrigen Punkte anzeigen. Zum Schluss beide Hände nebeneinander zeigen.
  - Fehlende Bausteine: Punktziel

<a id="freecell"></a>
### 23. FreeCell

Alles liegt offen. Wenn es nicht aufgeht, liegt es an dir.

- **Art:** Patience
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 1, etwa 10 Minuten, Schwierigkeit 3 von 5
- **Herkunft:** USA, 1978
- **Aufwand:** S, 2 Tage
  - Regeln: Sehr kurz. Zu berechnen ist, wie viele Karten auf einmal verschoben werden dürfen. Setzt die Patience-Bausteine aus Klondike voraus.
  - KI: Keine Gegner. Weil alles offen liegt, kann ein Suchprogramm echte Tipps geben.
  - Oberfläche: Acht Reihen, vier Zellen und vier Zielstapel auf schmalen Bildschirmen unterbringen.
  - Fehlende Bausteine: Kaskaden-Zone, Kartenfolgen ziehen, Rückgängig, Einzelwertung

<a id="hearts"></a>
### 24. Hearts

Stiche sind hier selten ein Geschenk, schon gar nicht mit der Pik-Dame.

- **Art:** Stichspiel
- **Auch bekannt als oder nah verwandt:** Black Lady
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch (zu dritt 51, zu fünft 50)
- **Spieler:** 3–5, etwa 25 Minuten, Schwierigkeit 3 von 5
- **Herkunft:** USA, 19. Jahrhundert
- **Aufwand:** M, 5 Tage
  - Regeln: Klar und gut dokumentiert. Dazu die Varianten für drei und fünf Personen und das gleichzeitige Weitergeben.
  - KI: Mittel: Stiche vermeiden ist einfach, einen Durchmarsch erkennen und verhindern schwerer.
  - Oberfläche: Drei Karten zum Weitergeben auswählen, alle gleichzeitig. Strafpunkte sichtbar mitzählen.
  - Fehlende Bausteine: Punktziel

<a id="krieg"></a>
### 25. Krieg

Aufdecken, vergleichen, einkassieren. Mehr muss man nicht können.

- **Art:** Familienspiel
- **Englisch:** War
- **Auch bekannt als oder nah verwandt:** Leben und Tod, Tod und Leben
- **Karten:** 52
- **Blatt:** 52 oder 32 Blatt
- **Spieler:** 2, etwa 10 Minuten, Schwierigkeit 1 von 5
- **Aufwand:** S, 1 Tag
  - Regeln: Winzig. Wichtig ist nur eine Obergrenze, damit die Runde sicher endet.
  - KI: Nicht nötig, es gibt keine Entscheidungen.
  - Oberfläche: Zwei Stapel und ein Knopf. Damit es Freude macht, braucht es Tempo und eine schöne Zuspitzung beim Gleichstand.
  - Fehlende Bausteine: keine

<a id="durak"></a>
### 26. Durak

Es gibt keinen Gewinner, nur einen, der am Ende noch Karten hat.

- **Art:** Ablegespiel
- **Auch bekannt als oder nah verwandt:** Podkidnoi Durak
- **Karten:** 36
- **Blatt:** 36 Blatt (6 bis Ass)
- **Spieler:** 2–6, etwa 15 Minuten, Schwierigkeit 2 von 5
- **Herkunft:** Russland
- **Aufwand:** M, 5 Tage
  - Regeln: Mittel: mehrere Angreifer zugleich, Obergrenzen beim Nachlegen, Reihenfolge beim Auffüllen. Variante mit Weiterschieben als Option.
  - KI: Mittel: Trümpfe sparen, gefallene Karten merken, das Endspiel durchrechnen.
  - Oberfläche: Paare aus Angriff und Abwehr übereinander zeigen. Nachlegen dürfen mehrere, deshalb braucht es einen Knopf „fertig“.
  - Fehlende Bausteine: keine

<a id="binokel"></a>
### 27. Binokel

Erst melden, dann stechen: Schwabens Kartenspiel mit doppeltem Blatt.

- **Art:** Stichspiel
- **Karten:** 40
- **Blatt:** 2 × 20 Blatt (Unter, Ober, König, Zehn, Ass), württembergisches Bild
- **Spieler:** 3 oder 4, etwa 40 Minuten, Schwierigkeit 4 von 5
- **Herkunft:** Württemberg, mit Bézique und Pinochle verwandt
- **Aufwand:** L, 10 Tage
  - Regeln: Meldungen automatisch und eindeutig erkennen, Reizen, Drücken, Stichzwang. Regionale Unterschiede bei Kartenzahl und Punkten.
  - KI: Schwer: Beim Reizen muss der Kopf Meldungen und spätere Stiche zusammen schätzen.
  - Oberfläche: Gefundene Meldungen anzeigen und bestätigen lassen. Zwölf und mehr Handkarten mit Doppelten übersichtlich halten.
  - Fehlende Bausteine: Punktziel

<a id="tarock"></a>
### 28. Tarock (Königrufen)

Ruf einen König und hoffe, dass er auf deiner Seite steht.

- **Art:** Stichspiel
- **Auch bekannt als oder nah verwandt:** Königrufen, Österreichisches Tarock
- **Karten:** 54
- **Blatt:** 54 Tarockkarten: 22 Tarock und 32 Farbkarten
- **Spieler:** 4, etwa 40 Minuten, Schwierigkeit 5 von 5
- **Herkunft:** Österreich
- **Aufwand:** XL, 20 Tage
  - Regeln: Sehr viele Spiele und Ansagen, eigene Zählweise in Drittelpunkten, verdeckte Partnerschaft. Zuerst eine kleine Auswahl umsetzen.
  - KI: Sehr schwer: Lizitieren über viele Spielarten, Partnersuche und Pagatspiel.
  - Oberfläche: Eigenes Kartenset mit 54 Bildern. Lange Liste möglicher Ansagen übersichtlich gruppieren.
  - Fehlende Bausteine: Tarockblatt

<a id="siebzehn-und-vier"></a>
### 29. Siebzehn und Vier

Die deutsche Kneipenschwester von Blackjack, mit 32 Karten und strenger Bank.

- **Art:** Casino (nur Spielgeld)
- **Englisch:** Seventeen and Four
- **Auch bekannt als oder nah verwandt:** 17 und 4, Einundzwanzig
- **Karten:** 32
- **Blatt:** 32 Blatt (7 bis Ass)
- **Spieler:** 2–7, etwa 10 Minuten, Schwierigkeit 1 von 5
- **Aufwand:** S, 2 Tage
  - Regeln: Sehr kurz. Zu regeln sind Bankwechsel, zwei Asse und die Höhe der Einsätze.
  - KI: Einfach: Die Chance, sich zu überkaufen, lässt sich aus 32 Karten direkt ausrechnen.
  - Oberfläche: Wie Blackjack, nur ohne Teilen. Die Bank ist hier ein Sitz am Tisch.
  - Fehlende Bausteine: Einsätze

<a id="go-fish"></a>
### 30. Go Fish

Hast du Siebenen? Nein? Dann geh fischen.

- **Art:** Familienspiel
- **Auch bekannt als oder nah verwandt:** Fish
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 2–6, etwa 10 Minuten, Schwierigkeit 1 von 5
- **Aufwand:** S, 2 Tage
  - Regeln: Sehr kurz. Zu regeln ist nur, was bei leerer Hand und leerem Teich passiert.
  - KI: Einfach: gestellte Fragen merken und die beste Nachfrage wählen, auf leichter Stufe mit Vergessen.
  - Oberfläche: Wie Quartett: erst Person, dann Wert. Große Knöpfe, weil Kinder mitspielen.
  - Fehlende Bausteine: keine

<a id="spades"></a>
### 31. Spades

Pik sticht immer. Sag vorher, wie viele Stiche ihr schafft.

- **Art:** Stichspiel
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 4, etwa 30 Minuten, Schwierigkeit 3 von 5
- **Herkunft:** USA, 1930er Jahre
- **Aufwand:** M, 5 Tage
  - Regeln: Klar und kurz. Optionen für Nil, überzählige Stiche und verdeckte Ansagen.
  - KI: Mittel: Stiche gut vorhersagen, dann gemeinsam mit dem Partner genau treffen.
  - Oberfläche: Ansage über 14 Knöpfe, Teamstand und überzählige Stiche immer sichtbar.
  - Fehlende Bausteine: Punktziel

<a id="paare-finden"></a>
### 32. Paare finden

Zwei Karten umdrehen und sich merken, wo die anderen lagen.

- **Art:** Familienspiel
- **Englisch:** Concentration
- **Auch bekannt als oder nah verwandt:** Pairs, Pelmanism
- **Karten:** 52
- **Blatt:** 52 oder 32 Blatt
- **Spieler:** 2–6, etwa 10 Minuten, Schwierigkeit 1 von 5
- **Aufwand:** S, 2 Tage
  - Regeln: Winzig. Ein kurzer automatischer Schritt dreht falsche Karten wieder um.
  - KI: Einfach: ein Gedächtnis, das je nach Stufe mehr oder weniger vergisst.
  - Oberfläche: Die Zone „grid“ passt. 52 Karten müssen auf dem Handy noch groß genug zum Antippen sein.
  - Fehlende Bausteine: keine

<a id="belote"></a>
### 33. Belote

Frankreichs Stammtischspiel: Der Bube regiert, aber nur im Trumpf.

- **Art:** Stichspiel
- **Karten:** 32
- **Blatt:** 32 Blatt (7 bis Ass), französisch
- **Spieler:** 4, etwa 30 Minuten, Schwierigkeit 3 von 5
- **Herkunft:** Frankreich, frühes 20. Jahrhundert
- **Aufwand:** M, 6 Tage
  - Regeln: Eigene Trumpfordnung und strenge Pflichten beim Stechen. Ansagen von Folgen und Vierlingen als Option.
  - KI: Mittel: verwandt mit Jass. Trumpfannahme bewerten, dann Teamspiel mit Stichproben.
  - Oberfläche: Vorhandene Bausteine reichen. Hinweis zeigen, warum eine Karte gerade nicht erlaubt ist.
  - Fehlende Bausteine: Punktziel

<a id="pyramide"></a>
### 34. Pyramide

Immer zwei Karten, immer 13. Trag die Pyramide Stein für Stein ab.

- **Art:** Patience
- **Englisch:** Pyramid Solitaire
- **Auch bekannt als oder nah verwandt:** Pyramid
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 1, etwa 5 Minuten, Schwierigkeit 2 von 5
- **Aufwand:** S, 2 Tage
  - Regeln: Sehr kurz. Zu prüfen ist nur, welche Karten frei liegen. Setzt die Patience-Bausteine aus Klondike voraus.
  - KI: Keine Gegner. Ein Tippgeber kann mögliche Paare hervorheben.
  - Oberfläche: Versetzt überlappende Reihen gehen mit „grid“ noch nicht. Zwei Karten nacheinander antippen genügt als Bedienung.
  - Fehlende Bausteine: Kaskaden-Zone, Rückgängig, Einzelwertung

<a id="dou-dizhu"></a>
### 35. Dou Dizhu

Zwei gegen den Gutsherrn, mit Bomben, Raketen und langen Straßen.

- **Art:** Ablegespiel
- **Englisch:** Dou Dizhu (Fight the Landlord)
- **Auch bekannt als oder nah verwandt:** Fight the Landlord, Kampf gegen den Gutsherrn
- **Karten:** 54
- **Blatt:** 52 Blatt und 2 Joker
- **Spieler:** 3, etwa 15 Minuten, Schwierigkeit 3 von 5
- **Herkunft:** China
- **Aufwand:** L, 8 Tage
  - Regeln: Viele Kombinationen, die erkannt und verglichen werden müssen. Der Rest ist kurz.
  - KI: Schwer: Sehr viele mögliche Züge. Die Hand muss klug zerlegt werden, zwei Köpfe spielen zusammen.
  - Oberfläche: Bis zu 20 Handkarten, mehrere Karten in einem Zug, Vorschläge für gültige Kombinationen.
  - Fehlende Bausteine: Mehrfachauswahl

<a id="schlafmuetze"></a>
### 36. Schlafmütze

Vier Gleiche, Finger an die Nase, und einer merkt es garantiert zu spät.

- **Art:** Familienspiel
- **Englisch:** Pig
- **Auch bekannt als oder nah verwandt:** Pig, Spoons, Löffeln
- **Karten:** 32
- **Blatt:** Je Person ein Vierling, zu acht also 32 Karten
- **Spieler:** 3–8, etwa 5 Minuten, Schwierigkeit 1 von 5
- **Aufwand:** M, 5 Tage
  - Regeln: Winzig, aber alle handeln gleichzeitig.
  - KI: Einfach. Figuren brauchen glaubwürdige Reaktionszeiten je nach Stufe.
  - Oberfläche: Der Reiz ist die Reaktion. Online muss die Verzögerung der Verbindung fair ausgeglichen werden.
  - Fehlende Bausteine: Echtzeit

<a id="oh-hell"></a>
### 37. Oh Hell

Sag genau, wie viele Stiche du machst. Einer zu viel ist auch daneben.

- **Art:** Stichspiel
- **Auch bekannt als oder nah verwandt:** Blackout, Nomination Whist
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 3–7, etwa 30 Minuten, Schwierigkeit 2 von 5
- **Herkunft:** England, um 1930
- **Aufwand:** S, 3 Tage
  - Regeln: Kurz. Die wechselnde Kartenzahl läuft über die Rundennummer. Wertung als Option.
  - KI: Mittel: Stiche vorhersagen und das Spiel danach auf Gewinnen oder Vermeiden ausrichten. Stichproben helfen gut.
  - Oberfläche: Knöpfe für die Ansage, am Platz „angesagt / gemacht“ zeigen. Vorhandene Bausteine reichen.
  - Fehlende Bausteine: keine

<a id="cribbage"></a>
### 38. Cribbage

Fünfzehn für zwei: ein Wettlauf auf dem Holzbrett, seit Jahrhunderten.

- **Art:** Sammelspiel
- **Auch bekannt als oder nah verwandt:** Crib
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 2–4, etwa 25 Minuten, Schwierigkeit 3 von 5
- **Herkunft:** England, 17. Jahrhundert
- **Aufwand:** M, 6 Tage
  - Regeln: Zwei Zählweisen, die im Spiel und die danach. Beide lassen sich sehr gut mit Tests absichern.
  - KI: Mittel: Die beste Ablage in die Crib lässt sich ausrechnen, das Ausspielen mit Stichproben.
  - Oberfläche: Das Steckbrett ist das Herz des Spiels und braucht eine eigene Anzeige. Zählschritte langsam vorführen.
  - Fehlende Bausteine: Punktziel, Punktebrett

<a id="euchre"></a>
### 39. Euchre

Fünf Karten, fünf Stiche und zwei Buben, die alles schlagen.

- **Art:** Stichspiel
- **Karten:** 24
- **Blatt:** 24 Blatt (9 bis Ass)
- **Spieler:** 4, etwa 20 Minuten, Schwierigkeit 3 von 5
- **Herkunft:** USA, 19. Jahrhundert
- **Aufwand:** M, 4 Tage
  - Regeln: Kurz. Der zweite Bube, der die Farbe wechselt, ist die einzige Falle.
  - KI: Mittel: Trumpfannahme bewerten, fünf Karten sind schnell durchgerechnet.
  - Oberfläche: Vorhandene Bausteine reichen. Beim Alleinspiel setzt der Partner sichtbar aus.
  - Fehlende Bausteine: Punktziel

<a id="scopa"></a>
### 40. Scopa

Fege den Tisch leer und schnapp dir die goldene Sieben.

- **Art:** Sammelspiel
- **Karten:** 40
- **Blatt:** 40 Blatt, italienisch oder französisch ohne 8, 9 und 10
- **Spieler:** 2–4, etwa 15 Minuten, Schwierigkeit 2 von 5
- **Herkunft:** Italien
- **Aufwand:** S, 3 Tage
  - Regeln: Kurz. Alle möglichen Summen finden und die Primiera berechnen.
  - KI: Einfach bis mittel: Karten zählen, dem Gegner keine Scopa überlassen.
  - Oberfläche: Gibt es mehrere Möglichkeiten zu nehmen, muss man wählen können. Ein Set mit italienischen Farben wäre schön, ist aber nicht nötig.
  - Fehlende Bausteine: Punktziel

<a id="katz-und-maus"></a>
### 41. Katz und Maus

Eine Patience zu zweit, bei der du dem anderen gern im Weg stehst.

- **Art:** Ablegespiel
- **Englisch:** Spite and Malice
- **Auch bekannt als oder nah verwandt:** Spite and Malice, Cat and Mouse
- **Karten:** 104
- **Blatt:** 2 × 52 Blatt
- **Spieler:** 2, etwa 20 Minuten, Schwierigkeit 2 von 5
- **Aufwand:** M, 5 Tage
  - Regeln: Überschaubar. Viele Karten sind im Umlauf, fertige Stapel werden wieder eingemischt.
  - KI: Mittel: Lange Zugfolgen suchen und den Gegner blockieren.
  - Oberfläche: Elf Stapel und zwei Vorräte zugleich. Ablagestapel sollten ihre Karten versetzt zeigen, damit man plant.
  - Fehlende Bausteine: Kaskaden-Zone

<a id="whist"></a>
### 42. Whist

Der Urahn von Bridge: keine Gebote, nur gutes Stichspiel zu viert.

- **Art:** Stichspiel
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 4, etwa 25 Minuten, Schwierigkeit 3 von 5
- **Herkunft:** England, 18. Jahrhundert
- **Aufwand:** S, 3 Tage
  - Regeln: Das einfachste Stichspiel mit Trumpf und Partnern. Gute Vorlage für andere Stichspiele.
  - KI: Mittel: Stichproben genügen für ordentliches Spiel.
  - Oberfläche: Vorhandene Bausteine reichen vollständig.
  - Fehlende Bausteine: Punktziel

<a id="tarot"></a>
### 43. Französisches Tarot

78 Karten, ein Hund auf dem Tisch und keine Wahrsagerei weit und breit.

- **Art:** Stichspiel
- **Englisch:** French Tarot
- **Auch bekannt als oder nah verwandt:** Tarot
- **Karten:** 78
- **Blatt:** 78 Tarotkarten: 56 Farbkarten, 21 Trümpfe und der Excuse
- **Spieler:** 3–5, etwa 40 Minuten, Schwierigkeit 4 von 5
- **Herkunft:** Frankreich
- **Aufwand:** XL, 13 Tage
  - Regeln: Halbe Punkte, Excuse mit Ausgleichskarte, Trumpfpflicht, vier Gebote, Poignée und Petit au bout. Zu fünft mit gerufenem König.
  - KI: Schwer: Bieten nach Bouts und Trumpflänge, langes Stichspiel mit 78 Karten.
  - Oberfläche: Eigenes Kartenset mit 78 Bildern. 18 Handkarten auf dem Handy brauchen eine zweizeilige Hand.
  - Fehlende Bausteine: Tarockblatt

<a id="baccarat"></a>
### 44. Baccarat

Punto oder Banco? Neun ist das Maß aller Dinge.

- **Art:** Casino (nur Spielgeld)
- **Auch bekannt als oder nah verwandt:** Punto Banco, Bakkarat
- **Karten:** 416
- **Blatt:** 8 × 52 Blatt
- **Spieler:** 1–7, etwa 5 Minuten, Schwierigkeit 1 von 5
- **Herkunft:** Frankreich, 19. Jahrhundert
- **Aufwand:** S, 2 Tage
  - Regeln: Winzig. Die Ziehregel der Bank ist eine feste Tabelle.
  - KI: Nicht nötig, Figuren setzen einfach nach ihrem Charakter.
  - Oberfläche: Drei Felder zum Setzen, zwei Blätter in der Mitte, schöne Dramaturgie beim Aufdecken.
  - Fehlende Bausteine: Einsätze

<a id="pisti"></a>
### 45. Pişti

Gleicher Wert nimmt den Stapel. Liegt nur eine Karte da, ruft alles Pişti!

- **Art:** Sammelspiel
- **Auch bekannt als oder nah verwandt:** Pishti, Pisti
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 2 oder 4, etwa 15 Minuten, Schwierigkeit 1 von 5
- **Herkunft:** Türkei
- **Aufwand:** S, 2 Tage
  - Regeln: Sehr kurz. Nur die Sonderfälle bei der letzten Karte und beim Buben beachten.
  - KI: Einfach: gefallene Karten zählen, Buben aufsparen. Stichproben reichen.
  - Oberfläche: Ein Stapel in der Mitte und ein kräftiger Effekt für den Pişti.
  - Fehlende Bausteine: Punktziel

<a id="briscola"></a>
### 46. Briscola

Drei Karten auf der Hand, Trumpf auf dem Tisch und nichts muss bedient werden.

- **Art:** Stichspiel
- **Karten:** 40
- **Blatt:** 40 Blatt, italienisch oder französisch ohne 8, 9 und 10
- **Spieler:** 2–4, etwa 10 Minuten, Schwierigkeit 2 von 5
- **Herkunft:** Italien
- **Aufwand:** S, 2 Tage
  - Regeln: Kurz und ohne Bedienpflicht, dadurch sehr wenige Sonderfälle.
  - KI: Einfach bis mittel: Trümpfe sparen, Asse und Dreien heimbringen, das Endspiel ausrechnen.
  - Oberfläche: Offene Trumpfkarte unter dem Stapel, sonst vorhandene Bausteine.
  - Fehlende Bausteine: keine

<a id="palace"></a>
### 47. Palace

Erst die Hand, dann die offenen, dann die Karten, die niemand kennt.

- **Art:** Ablegespiel
- **Auch bekannt als oder nah verwandt:** Palast
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 2–5, etwa 15 Minuten, Schwierigkeit 2 von 5
- **Aufwand:** M, 4 Tage
  - Regeln: Kurz, aber drei Spielphasen und mehrere Sonderkarten, die je nach Runde anders gelten.
  - KI: Einfach bis mittel: Sonderkarten sparen und beim Tausch am Anfang gut wählen.
  - Oberfläche: Offene über verdeckten Karten zeigt die Zone „grid“ mit „under“. Mehrere gleiche Karten auf einmal legen.
  - Fehlende Bausteine: Mehrfachauswahl

<a id="speed"></a>
### 48. Speed

Kein Warten, kein Zug: Wer schneller ist, legt zuerst.

- **Art:** Ablegespiel
- **Auch bekannt als oder nah verwandt:** Spit
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 2, etwa 5 Minuten, Schwierigkeit 2 von 5
- **Aufwand:** M, 6 Tage
  - Regeln: Winzig, aber ohne Reihenfolge der Züge.
  - KI: Einfach. Entscheidend ist ein menschliches Tempo je nach Stufe.
  - Oberfläche: Sehr schnelle Bedienung mit einem Tipp. Online zählt jede Zehntelsekunde, deshalb zuerst nur gegen die KI anbieten.
  - Fehlende Bausteine: Echtzeit

<a id="fan-tan"></a>
### 49. Fan Tan

Die Sieben macht den Anfang, und gemeine Leute halten die Acht zurück.

- **Art:** Ablegespiel
- **Englisch:** Fan Tan (Sevens)
- **Auch bekannt als oder nah verwandt:** Sevens, Parliament
- **Karten:** 52
- **Blatt:** 52 Blatt, französisch
- **Spieler:** 3–8, etwa 10 Minuten, Schwierigkeit 1 von 5
- **Aufwand:** S, 2 Tage
  - Regeln: Sehr kurz. Startregel und Strafpunkte als Option.
  - KI: Einfach bis mittel: abwägen, welche Reihen man öffnet. Die allgemeine KI reicht zum Start.
  - Oberfläche: Vier Reihen mit bis zu 13 Karten, die als „grid“ mit festen Plätzen gut passen.
  - Fehlende Bausteine: keine

<a id="piquet"></a>
### 50. Pikett

Fünfhundert Jahre alt und noch immer eines der feinsten Duelle.

- **Art:** Stichspiel
- **Englisch:** Piquet
- **Auch bekannt als oder nah verwandt:** Piquet
- **Karten:** 32
- **Blatt:** 32 Blatt (7 bis Ass), französisch
- **Spieler:** 2, etwa 30 Minuten, Schwierigkeit 4 von 5
- **Herkunft:** Frankreich, seit dem 16. Jahrhundert
- **Aufwand:** L, 7 Tage
  - Regeln: Viele Zählregeln und eine feste Reihenfolge beim Ansagen. Gut dokumentiert, gut testbar.
  - KI: Schwer: Was man wegtauscht, entscheidet das Spiel. Stichproben über den Talon helfen.
  - Oberfläche: Dialog aus Ansage und Antwort verständlich führen, bis zu fünf Karten zum Tauschen auswählen.
  - Fehlende Bausteine: Mehrfachauswahl
