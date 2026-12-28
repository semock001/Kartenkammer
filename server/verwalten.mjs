#!/usr/bin/env node
/*
 * Kleine Werkzeuge für den Betreiber. Der Server darf dabei weiterlaufen,
 * nur zum Zurückspielen muss er gestoppt sein.
 *
 *   node server/verwalten.mjs sichern [zieldatei]   Datenbank kopieren
 *   node server/verwalten.mjs zurueckspielen <datei> Sicherung einsetzen
 *   node server/verwalten.mjs meldungen [anzahl]    gemeldete Nachrichten ansehen
 *   node server/verwalten.mjs spieler <name>        Spieler suchen
 *   node server/verwalten.mjs loeschen <spieler-id> Spieler samt Wertungen löschen
 *   node server/verwalten.mjs runden [name]         Tischrunden suchen
 *   node server/verwalten.mjs rundeloeschen <id>    Tischrunde samt Ergebnissen löschen
 *
 * Turniere: node server/turniere.mjs
 */
import { copyFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { actAsOwner } from './rechte.js';
import { SqliteStore } from './store.js';

const dataDir = path.resolve(process.env.KK_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data'));
actAsOwner(dataDir);
const file = path.join(dataDir, 'kartenkammer.db');
const [command, arg] = process.argv.slice(2);
const when = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

if (!['sichern', 'zurueckspielen', 'meldungen', 'spieler', 'loeschen', 'runden', 'rundeloeschen'].includes(command)) {
  console.log('Aufruf: node server/verwalten.mjs sichern [zieldatei] | zurueckspielen <datei> | meldungen [anzahl] | spieler <name> | loeschen <spieler-id> | runden [name] | rundeloeschen <id>');
  process.exit(1);
}
if (command === 'zurueckspielen') {
  const from = path.resolve(arg || '');
  if (!arg || !existsSync(from)) { console.error('Welche Sicherung? Bitte den Pfad der Datei angeben.'); process.exit(1); }
  const copy = `${file}.neu`;
  copyFileSync(from, copy);
  try { await (await SqliteStore.open(copy)).close(); } catch (error) {
    rmSync(copy, { force: true });
    console.error(`Das ist keine Datenbank der Kartenkammer: ${from}\n(${error.message})`);
    process.exit(1);
  }
  if (existsSync(file)) renameSync(file, `${file}.alt`);
  for (const rest of ['-wal', '-shm']) rmSync(file + rest, { force: true });
  renameSync(copy, file);
  console.log(`Eingesetzt: ${from}\nDie bisherige Datenbank liegt daneben als kartenkammer.db.alt. Jetzt den Server wieder starten.`);
  process.exit(0);
}
if (!existsSync(file)) { console.error(`Keine Datenbank unter ${file}. Liegt sie woanders? Dann KK_DATA setzen.`); process.exit(1); }

const store = await SqliteStore.open(file);
if (command === 'sichern') {
  const target = path.resolve(arg || path.join(dataDir, `sicherung-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.db`));
  if (existsSync(target)) { console.error(`${target} gibt es schon.`); process.exitCode = 1; } else { store.backup(target); console.log(`Gesichert: ${target}`); }
} else if (command === 'meldungen') {
  const list = await store.reports(Number(arg) || 20);
  if (!list.length) console.log('Keine Meldungen.');
  for (const r of list) console.log(`${when(r.at)}  ${r.offenderName ?? '(gelöscht)'} [${r.offenderId ?? '-'}] in ${r.game}: ${r.text}${r.reason ? `\n                  Grund: ${r.reason}` : ''}`);
} else if (command === 'spieler') {
  const list = arg ? await store.findPlayers(arg) : [];
  if (!list.length) console.log('Niemanden gefunden.');
  for (const p of list) console.log(`${p.id}  ${p.name}  ${p.country ?? '--'}  zuletzt da: ${when(p.seen)}`);
} else if (command === 'runden') {
  const list = await store.findCircles(arg || '');
  if (!list.length) console.log('Keine Tischrunde gefunden.');
  for (const c of list) console.log(`${c.id}  ${c.name}  ${c.game}, ${c.games} Partien, ${c.open ? 'öffentlich' : 'privat'}${c.closed ? ', abgeschlossen' : ''}`);
} else if (command === 'rundeloeschen') {
  if (!arg || !await store.circle(arg)) { console.error('Welche Runde? Die ID zeigt „runden <name>“.'); process.exitCode = 1; } else { await store.dropCircle(arg); console.log(`Gelöscht: ${arg}`); }
} else if (!arg) { console.error('Welcher Spieler? Die ID zeigt „spieler <name>“.'); process.exitCode = 1; } else { await store.deletePlayer(arg); console.log(`Gelöscht: ${arg}`); }
await store.close();
