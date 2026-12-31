# Übersetzen

Die Kartenkammer gibt es auf Deutsch, Englisch, Spanisch, Französisch und Portugiesisch (Brasilien). Jeder kann Texte verbessern oder eine neue Sprache anfangen. Programmieren muss man dafür nicht.

English version: [TRANSLATING.en.md](TRANSLATING.en.md)

## In der App

**Einstellungen → Übersetzungen verbessern oder neue Sprache anfangen**

1. Sprache wählen oder eine neue anlegen.
2. Bereich wählen: die Oberfläche oder ein einzelnes Spiel mit Tutorial und Regeln.
3. Texte ändern. Gespeichert wird sofort, auf diesem Gerät. Ist die App auf diese Sprache gestellt, siehst du deine Fassung nach dem Schließen des Fensters.
4. **Einreichen**. Es gibt zwei Wege:
   - **Mit GitHub-Konto:** GitHub öffnet eine neue Datei in `sprachen/neu/`. Wer keinen Schreibzugriff hat, bekommt dort automatisch eine eigene Kopie des Projekts angeboten. Mit „Commit changes“ und „Propose changes“ entsteht ein Pull Request. Bei vielen Texten liegt der Inhalt in der Zwischenablage und muss ins Textfeld eingefügt werden.
   - **Ohne Konto:** Ein paar Texte passen in eine Nachricht an den Betreiber. Für mehr gibt es „Datei sichern“.

Man muss nicht alles übersetzen. Was fehlt, erscheint auf Englisch.

## Worauf es ankommt

- Einfache, freundliche Sätze. Wer spielt, wird geduzt oder so angesprochen, wie es in Spielen der Sprache üblich ist.
- Knöpfe bleiben kurz, etwa so lang wie im Englischen.
- Keine Gedankenstriche. Komma, Punkt oder Doppelpunkt tun es auch.
- Fachwörter so, wie Kartenspieler sie benutzen, und innerhalb eines Spiels immer gleich.
- Bei Regeln genau bleiben: Zahlen, Reihenfolge, wer etwas darf und wer etwas muss.

### Platzhalter

| Zeichen | Bedeutung |
|---|---|
| `{0}`, `{1}` | Hier setzt das Spiel etwas ein: eine Zahl, eine Karte, einen Namen. Muss in der Übersetzung auch vorkommen, die Reihenfolge ist frei |
| `{s0}`, `{s1}` | Name eines Mitspielers |
| `**fett**` | Fettdruck |
| Leerzeichen am Anfang oder Ende | Der Text wird mit einem anderen zusammengesetzt. Die App behält sie von selbst bei |

Steht vor einem eingesetzten Wort ein Artikel, richtet er sich nach dem Wort. Dafür gibt es Formen, zum Beispiel auf Spanisch `Juega {el:0}`: Daraus wird „Juega **el** rey de corazones“ oder „Juega **la** reina de corazones“. Eine Endung allein ist `{~o:0}`: `{El:0} fue jugad{~o:0}`. Welche Formen eine Sprache hat, steht in der App über der Liste und in `app/sprache.js`.

## Für alle, die am Projekt arbeiten

Deutsch und Englisch stehen im Quelltext, etwa `tr('Neue Partie', 'New game')` oder `{ de: …, en: … }`. Alle anderen Sprachen sind Wörterbücher mit dem englischen Text als Schlüssel:

```
sprachen/index.json            welche Dateien es gibt und wie viel fertig ist (wird erzeugt)
sprachen/quelle/<bereich>.json alle Texte auf Englisch und Deutsch, Vorlage für die App (wird erzeugt)
sprachen/<code>/start.json     Oberfläche und Spieltexte
sprachen/<code>/<spiel>.json   Tutorial und Regeln, die App lädt sie beim Aufschlagen
sprachen/neu/                  eingereichte Dateien, die noch keiner eingebaut hat
```

`app/sprache.js` setzt die Übersetzungen zur Laufzeit ein. Zusammengesetzte Sätze zerlegt es in bekannte Teile, darum darf ein Spiel seine Texte bauen, wie es will.

| Befehl | Zweck |
|---|---|
| `node tools/sprachen/einbauen.mjs` | baut alles aus `sprachen/neu/` ein und erzeugt Vorlage und Verzeichnis neu |
| `node tools/sprachen/einbauen.mjs --pruefen` | schreibt nichts, meldet Fehler. Läuft auch bei jedem Pull Request |
| `node tools/sprachen/abdeckung.mjs` | spielt alle Spiele und zeigt Texte, die in einer übersetzten App englisch blieben |
| `node tools/sprachen/abdeckung.mjs skat --sprache fr` | dasselbe mit dem echten Wörterbuch |

**Nach jeder Änderung an Texten im Quelltext:** `node tools/sprachen/einbauen.mjs`, danach `node tools/index.mjs`. Neue Texte erscheinen in den anderen Sprachen auf Englisch, bis jemand sie übersetzt.

**Eine neue Sprache einbauen:** in `app/sprache.js` unter `LANGS` Namen und Schreibweise für Zahlen eintragen, auf Wunsch Artikel, dann `einbauen.mjs` laufen lassen. Mehr als ein Eintrag wie `it: { name: 'Italiano', locale: 'it-IT' }` ist nicht nötig. Die Schrift im Spiel kennt lateinische Buchstaben mit den üblichen Zeichen, alles andere zeigt das Gerät mit seiner eigenen Schrift.

Eingereichte Texte stehen wie das ganze Projekt unter der [AGPL 3.0](../LICENSE).
