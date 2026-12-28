#!/usr/bin/env node
/*
 * Erzeugt docs/HAUSREGELN.md aus catalog/hausregeln.json und den Paketen.
 *   node tools/hausregeln-doku.mjs            schreibt die Datei
 *   node tools/hausregeln-doku.mjs --pruefen  meldet nur, ob sie aktuell ist (Rückgabewert 1 = veraltet)
 * Eingebaute Regeln tragen die id der Option im Paket ("option") oder sagen, wie man sie bekommt ("builtin"),
 * offene eine Größe ("size").
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const datei = (pfad) => fileURLToPath(new URL(`../${pfad}`, import.meta.url));
export const ZIEL = datei('docs/HAUSREGELN.md');
export const AUFWAND = {
  klein: 'Regel, Schalter, Texte und Test. Die KI spielt fast unverändert weiter.',
  mittel: 'Dazu neue Knöpfe oder Anzeigen, oder die KI muss etwas Neues abwägen.',
  groß: 'Ein neuer Spielabschnitt mit eigenen Entscheidungen, auch für die KI.',
};
const HAEUFIG = { 3: 'häufig', 2: 'öfter', 1: 'selten' };
const zelle = (t) => String(t).replaceAll('|', '\\|');

export async function laden() {
  const daten = JSON.parse(await readFile(datei('catalog/hausregeln.json'), 'utf8'));
  const spiele = JSON.parse(await readFile(datei('catalog/games.json'), 'utf8'));
  const manifeste = {};
  for (const id of Object.keys(daten.games)) manifeste[id] = JSON.parse(await readFile(datei(`packs/games/${id}/paket.json`), 'utf8').catch(() => 'null'));
  return { daten, spiele, manifeste };
}

/** Was heute eingestellt ist, wenn niemand etwas ändert. */
function vorgabe(option) {
  if (option.type === 'toggle') return option.default ? 'an' : 'aus';
  if (option.type === 'number') return 'frei wählbar';
  return option.choices.find((c) => c.value === option.default)?.label.de ?? String(option.default);
}

export function render({ daten, spiele, manifeste }) {
  const name = Object.fromEntries(spiele.map((g) => [g.id, g.name.de]));
  const alle = Object.entries(daten.games);
  const offen = (regeln) => regeln.filter((r) => !r.option && !r.builtin);
  const zahl = (id, regel) => daten.games[id].findIndex((r) => r.name === regel) + 1;
  const out = []; const p = (...z) => out.push(...z, '');

  p('<!-- Erzeugt von tools/hausregeln-doku.mjs aus catalog/hausregeln.json. Nicht von Hand ändern. -->');
  p('# Hausregeln');
  const drin = alle.reduce((n, [, r]) => n + r.length - offen(r).length, 0); const summe = alle.reduce((n, [, r]) => n + r.length, 0);
  p(`Alle Hausregeln, die wir für unsere ${alle.length} Spiele kennen und die sich als Einstellung einbauen lassen. ${drin === summe ? `Alle ${summe} sind eingebaut.` : `${drin} von ${summe} gibt es schon, sie sind mit ✔ markiert. Die übrigen ${summe - drin} sind Vorschläge.`}`);
  p('Zum Bestellen reichen Spiel und Nummer, zum Beispiel „Rommé 9 und 11“. Die Nummern bleiben gleich, neue Regeln kommen immer unten dazu.');
  p('**Verbreitung** ist unsere Einschätzung, gezählt hat das niemand. **Aufwand** heißt:');
  p(...Object.entries(AUFWAND).map(([k, t]) => `- **${k}:** ${t}`));

  p('## Überblick');
  p('| Spiel | eingebaut | offen | davon klein |', '|---|---:|---:|---:|', ...alle.map(([id, r]) => `| [${zelle(name[id])}](#${id}) | ${r.length - offen(r).length} | ${offen(r).length} | ${offen(r).filter((x) => x.size === 'klein').length} |`));

  const next = daten.next.filter((n) => offen(daten.games[n.game]).some((r) => r.name === n.name));
  if (next.length) p('## Womit wir anfangen würden');
  if (next.length) p('| Spiel | Nr. | Hausregel | Aufwand | Warum |', '|---|---:|---|---|---|', ...next.map((n) => `| ${zelle(name[n.game])} | ${zahl(n.game, n.name)} | ${zelle(n.name)} | ${daten.games[n.game].find((r) => r.name === n.name).size} | ${zelle(n.why)} |`));

  for (const [id, regeln] of alle) {
    p(`<a id="${id}"></a>`, `## ${name[id]}`);
    p('| Nr. | Hausregel | Was sie bedeutet | Verbreitung | Stand |', '|---:|---|---|---|---|', ...regeln.map((r, i) => {
      const o = r.option && manifeste[id].options.find((x) => x.id === r.option);
      return `| ${i + 1} | ${zelle(r.name)} | ${zelle(r.text)} | ${HAEUFIG[r.spread]} | ${o ? `✔ einstellbar, Vorgabe: ${zelle(vorgabe(o))}` : r.builtin ? `✔ ${zelle(r.builtin)}` : `offen, ${r.size}`} |`;
    }));
  }

  p('## Woher die Regeln kommen');
  p('Verglichen haben wir die Spielseiten von [pagat.com](https://www.pagat.com/), die Kartenspielseiten bei [Wikibooks](https://de.wikibooks.org/wiki/Kartenspiele) und die Anleitungen einiger Kartenhersteller. Dazu kommen verbreitete Regeln, die in keiner dieser Quellen stehen. Fehlt deine Hausregel, schreib ein Issue.');
  return `${out.join('\n').trimEnd()}\n`;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const text = render(await laden());
  if (process.argv.includes('--pruefen')) {
    if (await readFile(ZIEL, 'utf8').catch(() => '') !== text) { console.log('docs/HAUSREGELN.md ist veraltet. Bitte ausführen: node tools/hausregeln-doku.mjs'); process.exit(1); }
    console.log('docs/HAUSREGELN.md ist aktuell.');
  } else { await writeFile(ZIEL, text); console.log(`docs/HAUSREGELN.md geschrieben (${text.length} Zeichen).`); }
}
