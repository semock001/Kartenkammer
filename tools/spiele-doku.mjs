#!/usr/bin/env node
/*
 * Erzeugt docs/SPIELE.md aus catalog/games.json.
 *   node tools/spiele-doku.mjs            schreibt die Datei
 *   node tools/spiele-doku.mjs --pruefen  meldet nur, ob sie aktuell ist (Rückgabewert 1 = veraltet)
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const KATALOG = fileURLToPath(new URL('../catalog/games.json', import.meta.url));
const ZIEL = fileURLToPath(new URL('../docs/SPIELE.md', import.meta.url));

/** Spiele der ersten Version. Kommt eines dazu, hier ergänzen. */
export const ERSTE_VERSION = ['skat', 'doppelkopf', 'offiziersskat'];

export const KATEGORIEN = {
  stich: 'Stichspiel', ablegen: 'Ablegespiel', sammeln: 'Sammelspiel',
  casino: 'Casino (nur Spielgeld)', familie: 'Familienspiel', patience: 'Patience',
};

export const GROESSEN = { S: [1, 3], M: [4, 6], L: [7, 12], XL: [13, Infinity] };

/** Bausteine, die dem Paketformat in Version 1 fehlen. Jeder Eintrag in effort.needs muss hier stehen. */
export const BAUSTEINE = {
  'Punktziel': 'Eine Partie läuft bis zu einem Punktestand statt über eine feste Rundenzahl. Vorzeitig beenden geht schon (`matchOver`), es fehlt die Auswahl im Buch und der Gesamtstand in `setup()`.',
  'Mehrfachauswahl': 'Mehrere Karten antippen und zusammen spielen, mit Vorschlägen für gültige Kombinationen. Heute geht das nur über einzelne An- und Abwahl-Aktionen im Spiel selbst.',
  'Einsätze': 'Münzstapel je Platz, Topf in der Mitte und die Wahl eines freien Betrags. Münzsets gibt es schon, aber kein Feld dafür in der Ansicht.',
  'Kaskaden-Zone': 'Karten, die sich versetzt überlappen, zum Beispiel lange Reihen in Patiencen.',
  'Rückgängig': 'Züge zurücknehmen, wo niemand sonst betroffen ist.',
  'Einzelwertung': 'Bestenliste nach Zeit, Zügen oder Punkten für Spiele ohne Gegner. Die jetzige Wertung vergleicht immer Gegner.',
  'Kartenfolgen ziehen': 'Mehrere zusammenhängende Karten als Block verschieben.',
  'Gruppen-Zone': 'Viele kleine Auslagen nebeneinander, an die man einzeln anlegen kann.',
  'Echtzeit': 'Alle spielen gleichzeitig ohne Reihenfolge. Braucht ein eigenes Tempo für die KI und einen fairen Ausgleich der Verbindungszeiten.',
  'Tarockblatt': 'Kartenkürzel über die vier Farben und zwei Joker hinaus: nummerierte Trümpfe, Reiter, Sküs und Excuse.',
  'Bietkasten': 'Viele Gebote als kompaktes Feld, dazu der Verlauf der Reizung.',
  'Punktebrett': 'Ein Steckbrett als eigene Anzeige.',
};

/** Empfohlene nächste Spiele: erst Nutzen, dann Aufwand, dann was darauf aufbaut. */
export const NAECHSTE = [
  ['mau-mau', 'Fast jeder kennt es, es macht sehr wenig Arbeit, und es fehlt kein Baustein. Außerdem ein gutes Lehrbeispiel für eigene Pakete.'],
  ['schwimmen', 'Bis zu acht Personen, jede Runde dauert nur Minuten. Damit bekommt die Sammlung ein Spiel für größere Gruppen, ebenfalls ohne neue Bausteine.'],
  ['schafkopf', 'Holt Bayern an den Tisch. Viel Arbeit, aber Regeln, KI und Tests lassen sich von Skat und Doppelkopf übernehmen, solange dieses Wissen frisch ist.'],
  ['solitaer', 'Das bekannteste Spiel für eine Person. Der Aufwand steckt in den Patience-Bausteinen, die danach Spider, FreeCell und Pyramide billig machen.'],
  ['spider', 'Mit den Bausteinen aus Klondike in wenigen Tagen fertig. Gut für alle, denen Klondike zu leicht geworden ist.'],
  ['praesident', 'Ein lockeres Spiel für drei bis sieben Personen. Führt die Mehrfachauswahl ein, die Rommé, Canasta und Dou Dizhu brauchen.'],
  ['schnapsen', 'Ein kurzes, tiefes Spiel für zwei und der Einstieg nach Österreich. Führt das Punktziel ein, das viele weitere Spiele brauchen.'],
  ['sechsundsechzig', 'Wenig Arbeit, sobald Schnapsen steht, denn Regeln, KI und Oberfläche sind fast gleich.'],
  ['romme', 'Nannten Befragte in einer Ipsos-Umfrage unter den Lieblingsspielen der Deutschen. Der größte Brocken der zehn neben Schafkopf. Baut auf der Mehrfachauswahl auf und bringt die Gruppen-Zone, die auch Canasta nutzt.'],
  ['hearts', 'International bekannt und klar geregelt. Nutzt das Punktziel und zeigt, wie gleichzeitiges Weitergeben von Karten geht.'],
];

const zahl = (n) => n.toLocaleString('de-DE');
const zelle = (text) => String(text).replaceAll('|', '\\|');

/** [3,4,5] -> "3–5", [2,4] -> "2 oder 4" */
export function spieler(list) {
  if (list.length === 1) return String(list[0]);
  const luecke = list.some((n, i) => i > 0 && n !== list[i - 1] + 1);
  if (luecke || list.length === 2) return `${list.slice(0, -1).join(', ')} oder ${list.at(-1)}`;
  return `${list[0]}–${list.at(-1)}`;
}

const anker = (g) => `<a id="${g.id}"></a>`;
const verweis = (g) => `[${zelle(g.name.de)}](#${g.id})`;
const tage = (n) => (n === 1 ? '1 Tag' : `${zahl(n)} Tage`);

export function render(games) {
  const byId = new Map(games.map((g) => [g.id, g]));
  const offen = games.filter((g) => !ERSTE_VERSION.includes(g.id));
  const summe = offen.reduce((n, g) => n + g.effort.days, 0);
  const out = [];
  const p = (...lines) => out.push(...lines, '');

  p('<!-- Erzeugt von tools/spiele-doku.mjs aus catalog/games.json. Nicht von Hand ändern. -->');
  p('# Die 50 Spiele');
  p('Diese Übersicht fasst alle Bücher im Regal zusammen und schätzt, was ihre Umsetzung kostet. Sie entsteht aus `catalog/games.json`. Nach einer Änderung dort: `node tools/spiele-doku.mjs`.');
  p('Wie die Reihenfolge zustande kam, steht im [Konzept](KONZEPT.md#die-liste-der-50-spiele). Die vollständigen Klappentexte mit den Regeln stehen im Katalog und im jeweiligen Buch.');

  p('## So liest du die Schätzung');
  p('Die Tage sind Schätzungen in Personentagen für jemanden, der das Paketformat und JavaScript gut kennt. Darin stecken Regeln, KI, Oberfläche, Texte in zwei Sprachen und Tests. Gemessen ist davon nichts. Neue Bausteine kosten beim ersten Spiel, das sie braucht, eher etwas mehr und danach fast nichts mehr. Baut eine Schätzung auf einem anderen Spiel auf, steht es dabei.');
  p('| Größe | Personentage |', '|---|---|', ...Object.entries(GROESSEN).map(([k, [a, b]]) => `| ${k} | ${b === Infinity ? `ab ${a}` : `${a} bis ${b}`} |`));
  p(`Schwierigkeit meint das Lernen des Spiels, von 1 (sofort spielbar) bis 5 (jahrelanges Lernen). ${ERSTE_VERSION.length} Spiele gehören zur ersten Version und sind mit ★ markiert. Die übrigen ${offen.length} sind zusammen auf ${zahl(summe)} Personentage geschätzt.`);

  p('## Übersicht');
  p('| Platz | Spiel | Karten | Spieler | Schwierigkeit | Aufwand | Tage |', '|---:|---|---:|---|---:|---|---:|',
    ...games.map((g) => `| ${g.place} | ${verweis(g)}${ERSTE_VERSION.includes(g.id) ? ' ★' : ''} | ${g.cards} | ${spieler(g.players)} | ${g.difficulty} | ${g.effort.size} | ${zahl(g.effort.days)} |`));

  p('## Die nächsten zehn Spiele');
  p('Empfohlen nach Nutzen und Aufwand: zuerst, was viele kennen und wenig kostet, dann Spiele, deren Bausteine weitere Spiele billiger machen.');
  p(...NAECHSTE.map(([id, warum], i) => {
    const g = byId.get(id);
    return `${i + 1}. **${g.name.de}** (${g.effort.size}, ${tage(g.effort.days)}): ${warum}`;
  }));
  p(`Zusammen sind das etwa ${zahl(NAECHSTE.reduce((n, [id]) => n + byId.get(id).effort.days, 0))} Personentage.`);

  p('## Fehlende Bausteine');
  p('Diese Fähigkeiten hat das Paketformat in Version 1 noch nicht oder nur über Umwege. Gezählt ist, wie viele der 50 Spiele sie brauchen.');
  const bedarf = Object.entries(BAUSTEINE)
    .map(([name, text]) => ({ name, text, n: games.filter((g) => g.effort.needs.includes(name)).length }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'de'));
  p('| Baustein | Spiele | Was fehlt |', '|---|---:|---|', ...bedarf.map((b) => `| ${b.name} | ${b.n} | ${zelle(b.text)} |`));

  p('## Alle Spiele im Einzelnen');
  for (const g of games) {
    p(anker(g), `### ${g.place}. ${g.name.de}`);
    p(g.summary.de);
    const zeilen = [];
    if (ERSTE_VERSION.includes(g.id)) zeilen.push('- **Stand:** gehört zur ersten Version');
    zeilen.push(`- **Art:** ${KATEGORIEN[g.category]}`);
    if (g.name.en !== g.name.de) zeilen.push(`- **Englisch:** ${g.name.en}`);
    if (g.aka.length) zeilen.push(`- **Auch bekannt als oder nah verwandt:** ${g.aka.join(', ')}`);
    zeilen.push(`- **Karten:** ${g.cards}`, `- **Blatt:** ${g.deck.de}`);
    zeilen.push(`- **Spieler:** ${spieler(g.players)}, etwa ${g.minutes} Minuten, Schwierigkeit ${g.difficulty} von 5`);
    if (g.origin) zeilen.push(`- **Herkunft:** ${g.origin.de}`);
    zeilen.push(`- **Aufwand:** ${g.effort.size}, ${tage(g.effort.days)}`);
    zeilen.push(`  - Regeln: ${g.effort.rules.de}`);
    zeilen.push(`  - KI: ${g.effort.ai.de}`);
    zeilen.push(`  - Oberfläche: ${g.effort.ui.de}`);
    zeilen.push(`  - Fehlende Bausteine: ${g.effort.needs.length ? g.effort.needs.join(', ') : 'keine'}`);
    p(...zeilen);
  }
  return `${out.join('\n').trimEnd()}\n`;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const text = render(JSON.parse(await readFile(KATALOG, 'utf8')));
  if (process.argv.includes('--pruefen')) {
    const alt = await readFile(ZIEL, 'utf8').catch(() => '');
    if (alt !== text) { console.log('docs/SPIELE.md ist veraltet. Bitte ausführen: node tools/spiele-doku.mjs'); process.exit(1); }
    console.log('docs/SPIELE.md ist aktuell.');
  } else {
    await writeFile(ZIEL, text);
    console.log(`docs/SPIELE.md geschrieben (${text.length} Zeichen).`);
  }
}
