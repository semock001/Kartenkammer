#!/usr/bin/env node
/*
 * Kleine Werkzeuge für den Betreiber. Der Server darf dabei weiterlaufen,
 * nur zum Zurückspielen muss er gestoppt sein.
 *
 *   node server/verwalten.mjs sichern [zieldatei]   Datenbank kopieren
 *   node server/verwalten.mjs zurueckspielen <datei> Sicherung einsetzen
 *   node server/verwalten.mjs meldungen [anzahl]    gemeldete Nachrichten ansehen
 *   node server/verwalten.mjs chatsperre <id> [tage] jemanden im Chat für alle und beim Flüstern sperren, ohne Zahl 7 Tage
 *   node server/verwalten.mjs chatfrei <id>         Sperre aufheben
 *   node server/verwalten.mjs chatsperren           alle Sperren ansehen
 *   node server/verwalten.mjs spieler <name>        Spieler suchen
 *   node server/verwalten.mjs loeschen <spieler-id> Spieler samt Wertungen löschen
 *   node server/verwalten.mjs runden [name]         Tischrunden suchen
 *   node server/verwalten.mjs rundeloeschen <id>    Tischrunde samt Ergebnissen löschen
 *   node server/verwalten.mjs mail                  Postfach für das Kontaktformular einrichten
 *   node server/verwalten.mjs kontakt               Nachrichten ansehen, die noch nicht verschickt sind
 *   node server/verwalten.mjs kontaktloeschen <id>  eine davon löschen
 *   node server/verwalten.mjs apps                  andere Apps, die das Formular mitbenutzen
 *   node server/verwalten.mjs appdazu <name>        eine eintragen
 *   node server/verwalten.mjs appweg <name>         eine streichen
 *
 * Turniere: node server/turniere.mjs
 */
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { isAppName, isMail, Kontakt, knownApp, letter, mailer } from './kontakt.js';
import { actAsOwner } from './rechte.js';
import { saveSilenced, silencedList } from './sperre.js';
import { SqliteStore } from './store.js';

const dataDir = path.resolve(process.env.KK_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data'));
actAsOwner(dataDir);
const file = path.join(dataDir, 'kartenkammer.db');
const [command, arg] = process.argv.slice(2);
const when = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

if (!['sichern', 'zurueckspielen', 'meldungen', 'spieler', 'loeschen', 'runden', 'rundeloeschen', 'mail', 'kontakt', 'kontaktloeschen', 'apps', 'appdazu', 'appweg', 'chatsperre', 'chatfrei', 'chatsperren'].includes(command)) {
  console.log('Aufruf: node server/verwalten.mjs sichern [zieldatei] | zurueckspielen <datei> | meldungen [anzahl] | spieler <name> | loeschen <spieler-id> | runden [name] | rundeloeschen <id> | mail | kontakt | kontaktloeschen <id> | apps | appdazu <name> | appweg <name> | chatsperre <spieler-id> [tage] | chatfrei <spieler-id> | chatsperren');
  process.exit(1);
}
if (command === 'mail') {
  if (!process.stdin.isTTY) { console.error('Dieser Befehl stellt Fragen. In Docker bitte so aufrufen: docker exec -it kartenkammer node server/verwalten.mjs mail'); process.exit(1); }
  await setupMail(); process.exit(process.exitCode || 0);
}
if (command === 'kontakt' || command === 'kontaktloeschen') {
  const kontakt = new Kontakt({ dataDir, retry: 864e5 }); kontakt.close(); const list = await kontakt.list();
  if (command === 'kontakt') {
    if (!list.length) console.log('Keine wartenden Nachrichten. Verschickte liegen nur noch im Postfach.');
    for (const m of list) console.log(`${m.id}  ${when(m.at)}  ${m.mail || '(ohne Adresse)'}${m.app ? `  aus: ${m.app}` : ''}\n${m.text.replace(/^/gm, '    ')}\n`);
  } else if (!list.some((m) => m.id === arg)) { console.error('Welche Nachricht? Die ID zeigt „kontakt“.'); process.exitCode = 1; } else { await kontakt.drop(arg); console.log(`Gelöscht: ${arg}`); }
  process.exit(process.exitCode || 0);
}
if (['apps', 'appdazu', 'appweg'].includes(command)) {
  const kontakt = new Kontakt({ dataDir, retry: 864e5 }); kontakt.close(); const list = await kontakt.apps(); const name = process.argv.slice(3).join(' ').trim(); const has = name && knownApp(name, list);
  const save = (next) => writeFileSync(kontakt.appsFile, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 }); const fail = (why) => { console.error(why); process.exit(1); };
  if (command === 'apps') console.log(list.length ? list.join('\n') : 'Keine. Eintragen mit: node server/verwalten.mjs appdazu <name>');
  else if (!name) fail('Welche App? Bitte den Namen angeben.');
  else if (command === 'appdazu') { if (!isAppName(name)) fail('Der Name darf bis zu 40 Zeichen haben: Buchstaben, Ziffern, Leerzeichen und . _ + -'); if (has) fail(`${has} steht schon auf der Liste.`); save([...list, name]); console.log(`Eingetragen: ${name}. Das gilt sofort. Die App schickt dazu "app": ${JSON.stringify(name)} mit.`); }
  else { if (!has) fail(`${name} steht nicht auf der Liste.`); save(list.filter((a) => a !== has)); console.log(`Gestrichen: ${has}. Ihre Nachrichten kommen weiter an, im Betreff steht dann „Unbekannte App“.`); }
  process.exit(0);
}
if (['chatsperre', 'chatfrei', 'chatsperren'].includes(command)) {
  const list = path.join(dataDir, 'chatsperre.json'); const map = await silencedList(list); const days = Number(process.argv[4] ?? 7);
  if (command === 'chatsperren') console.log(map.size ? [...map].map(([id, until]) => `${id}  bis ${when(until)}`).join('\n') : 'Niemand ist gesperrt.');
  else if (!/^p[\w-]{4,30}$/.test(arg || '')) { console.error('Wen? Die Kennung steht in der Meldung oder bei „spieler <name>“.'); process.exit(1); }
  else if (command === 'chatfrei') { if (map.delete(arg)) { await saveSilenced(list, map); console.log(`Darf wieder schreiben: ${arg}`); } else console.log(`${arg} war nicht gesperrt.`); }
  else if (!(days > 0 && days <= 3650)) { console.error('Für wie viele Tage? Bitte eine Zahl von 1 bis 3650.'); process.exit(1); }
  else { map.set(arg, Date.now() + days * 864e5); await saveSilenced(list, map); console.log(`Im Chat gesperrt: ${arg}, ${days} Tage. Das gilt spätestens nach zehn Sekunden. Aufheben: node server/verwalten.mjs chatfrei ${arg}`); }
  process.exit(0);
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

/** Fragt nach dem Postfach, schickt eine Probe und merkt sich die Angaben erst, wenn sie ankam. */
async function setupMail() {
  const target = path.join(dataDir, 'mail.json'); let old = {}; try { old = JSON.parse(readFileSync(target, 'utf8')); } catch { /* noch keins */ }
  let mute = false; const out = new Writable({ write(part, enc, done) { if (!mute) process.stdout.write(part, enc); done(); } });
  const rl = createInterface({ input: process.stdin, output: out, terminal: true }); rl.on('SIGINT', () => { console.log('\nAbgebrochen, nichts geändert.'); process.exit(1); });
  const ask = async (what, preset = '') => (await rl.question(`${what}${preset ? ` [${preset}]` : ''}: `)).trim() || preset;
  console.log('Postfach für das Kontaktformular. Vorschläge in eckigen Klammern übernimmst du mit Enter.\n');
  const user = await ask('E-Mail-Adresse des Postfachs', old.user); if (!isMail(user)) { rl.close(); console.error('Das ist keine E-Mail-Adresse.'); process.exitCode = 1; return; }
  const an = await ask('Nachrichten gehen an', old.an || user); if (!isMail(an)) { rl.close(); console.error('Das ist keine E-Mail-Adresse.'); process.exitCode = 1; return; }
  const host = await ask('Postausgangsserver (SMTP), z. B. smtp.ionos.de', old.host); if (!/^[\w.-]+$/.test(host)) { rl.close(); console.error('Ohne Postausgangsserver geht es nicht. Dein Mail-Anbieter nennt ihn unter „SMTP“.'); process.exitCode = 1; return; }
  process.stdout.write('Passwort des Postfachs (bleibt beim Tippen unsichtbar): '); mute = true; const pass = await rl.question(''); mute = false; rl.close(); console.log('');
  if (!pass) { console.error('Kein Passwort eingegeben, nichts geändert.'); process.exitCode = 1; return; }
  let last;
  for (const port of [587, 465]) {   // manche Hoster sperren 465 nach draußen, manche Anbieter kennen 587 nicht
    const config = { host, port, user, pass, an }; const post = mailer(config); process.stdout.write(`Probe über Port ${port} … `);
    try {
      await post.sendMail({ ...letter(config, { text: 'Das ist die Probe aus der Einrichtung. Ab jetzt kommen hier die Nachrichten aus dem Kontaktformular an.', mail: '', at: Date.now() }), subject: 'Kartenkammer: Probe des Kontaktformulars' });
      writeFileSync(target, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 }); console.log('geklappt.'); console.log(`\nEingerichtet. Schau nach, ob die Probe an ${an} angekommen ist. Ein Neustart ist nicht nötig.`); post.close(); return;
    } catch (error) { post.close(); last = error; console.log(error.code === 'EAUTH' ? 'Anmeldung abgelehnt.' : `nein (${String(error.message).split('\n')[0].slice(0, 140)})`); if (error.code === 'EAUTH') break; }
  }
  console.error(last.code === 'EAUTH' ? '\nAdresse oder Passwort stimmen nicht. Nichts gespeichert, versuch es noch einmal.' : '\nDer Postausgangsserver war nicht zu erreichen. Stimmt der Name, und lässt deine Firewall 587 oder 465 nach draußen? Nichts gespeichert.'); process.exitCode = 1;
}
