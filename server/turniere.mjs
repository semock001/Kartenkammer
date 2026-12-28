#!/usr/bin/env node
/*
 * Turniere verwalten. Der Server darf dabei weiterlaufen. Absagen und Streichen
 * legt nur einen Auftrag in die Datenbank, der Server führt ihn innerhalb einer
 * Minute aus (oder beim nächsten Start). So schreiben nie zwei Programme am
 * selben Turnier.
 *
 *   node server/turniere.mjs pruefen [datei]          Zeitpläne prüfen, nächste Termine zeigen
 *   node server/turniere.mjs liste [id]               Turniere, mit id auch die Teilnehmer
 *   node server/turniere.mjs absagen <id> [grund]     Turnier absagen, den Grund sehen alle
 *   node server/turniere.mjs streichen <id> <spieler> Teilnehmer streichen: Nummer, Name oder Spieler-ID
 *
 * Schritt für Schritt: docs/SERVER.md
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPacks } from './packs.js';
import { actAsOwner } from './rechte.js';
import { SqliteStore } from './store.js';
import { checkPlans, edition, nextDates, placeTime } from './turnierplan.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(process.env.KK_DATA || path.join(HERE, 'data'));
actAsOwner(dataDir);
const plansFile = path.resolve(process.env.KK_TURNIERE || path.join(dataDir, 'turniere.json'));
const [command, id, ...rest] = process.argv.slice(2);
const STATES = { planned: 'geplant', open: 'Anmeldung offen', closed: 'Anmeldung zu', checkin: 'Einlass', running: 'läuft', done: 'beendet', cancelled: 'abgesagt' };
const PEOPLE = { in: 'angemeldet', waiting: 'Warteliste', here: 'da', out: 'ausgeschieden', absent: 'nicht angetreten' };
const stop = (text) => { console.error(text); process.exit(1); };

/** Liest und prüft die Zeitpläne mit den Spielen dieses Servers. */
async function readFile(file) {
  if (!existsSync(file)) stop(`Die Datei gibt es nicht: ${file}\nEin Beispiel zum Kopieren liegt in ${path.join(HERE, 'turniere.beispiel.json')}.`);
  const { games } = await loadPacks({ dir: path.join(HERE, '..', 'packs'), extra: process.env.KK_PACKS && path.resolve(process.env.KK_PACKS) });
  return checkPlans(readFileSync(file, 'utf8'), games);
}
async function openStore() {
  const file = path.join(dataDir, 'kartenkammer.db');
  if (!existsSync(file)) stop(`Keine Datenbank unter ${file}. Liegt sie woanders? Dann KK_DATA setzen.`);
  return SqliteStore.open(file);
}
const when = (t) => placeTime(t.starts, t.data?.zone || 'UTC');

if (command === 'pruefen') {
  const file = id ? path.resolve(id) : plansFile;
  const { plans, problems, hints } = await readFile(file);
  for (const h of hints) console.log(`Hinweis: ${h}`);
  if (problems.length) {
    console.log(`${file}\n${problems.length === 1 ? 'Ein Fehler' : `${problems.length} Fehler`}, der Server übernimmt diese Datei so nicht:`);
    for (const p of problems) console.log(`  ${p}`);
    process.exit(1);
  }
  console.log(`${file}\nAlles in Ordnung, ${plans.length} ${plans.length === 1 ? 'Zeitplan' : 'Zeitpläne'}.`);
  for (const plan of plans) {
    console.log(`\n${plan.name.de} (${plan.id}, ${plan.game}, ${plan.min} bis ${plan.max} Leute)${plan.active ? '' : ', ausgeschaltet'}`);
    const dates = nextDates(plan, Date.now(), 5);
    if (!dates.length) console.log('  Es kommt kein Termin mehr.');
    for (const at of dates) {
      const late = at - plan.closes <= Date.now();
      console.log(`  ${placeTime(at, plan.zone)}   Anmeldung ${late ? 'dafür ist schon vorbei' : `von ${placeTime(at - plan.opens, plan.zone)} bis ${placeTime(at - plan.closes, plan.zone)}`}   ${edition(plan, at).id}`);
    }
  }
} else if (command === 'liste') {
  const store = await openStore();
  if (id) {
    const t = await store.tournament(id);
    if (!t || t.broken) stop(t ? `Der Eintrag ist beschädigt: ${t.broken}` : 'Dieses Turnier gibt es nicht. Alle zeigt „liste“ ohne Angabe.');
    console.log(`${t.data.name.de}  ${when(t)}  ${STATES[t.state]}${t.data.reasonText ? `: ${t.data.reasonText}` : ''}`);
    for (const p of t.people) console.log(`  ${String(p.nr).padStart(3)}  ${p.name ?? '(gelöscht)'}  ${p.playerId ?? '-'}  ${PEOPLE[p.data.state] ?? p.data.state}${p.place ? `, Platz ${p.place}` : ''}`);
    if (!t.people.length) console.log('  Noch niemand gemeldet.');
  } else {
    const list = await store.tournaments(Date.now() - 30 * 86400000);
    if (!list.length) console.log('Noch keine Turniere. Ausgeschrieben wird, sobald die Anmeldung öffnet. Die Termine zeigt „pruefen“.');
    for (const t of list) console.log(t.broken ? `${t.id}  (beschädigt: ${t.broken})` : `${t.id}  ${when(t)}  ${STATES[t.state] ?? t.state}  ${t.data.entered ?? 0} von ${t.data.max}${t.data.waiting ? ` (+${t.data.waiting} warten)` : ''}  ${t.data.name.de}`);
  }
  await store.close();
} else if ((command === 'absagen' || command === 'streichen') && id) {
  const store = await openStore();
  const t = await store.tournament(id);
  if (t && ['done', 'cancelled'].includes(t.state)) stop(`Dieses Turnier ist schon ${STATES[t.state]}.`);
  if (command === 'absagen') {
    if (!t) {   // Die Anmeldung ist noch nicht offen, dann steht es nur im Plan
      const { plans } = await readFile(plansFile);
      if (!plans.some((plan) => nextDates(plan, Date.now(), 60).some((at) => edition(plan, at).id === id))) stop('Dieses Turnier gibt es nicht. Die IDs zeigen „liste“ und „pruefen“.');
    }
    const reason = rest.join(' ').trim();
    if (reason.length > 200) stop('Der Grund darf höchstens 200 Zeichen haben.');
    await store.addOrder({ at: Date.now(), tournament: id, action: 'cancel', detail: reason || null });
    console.log(`${id} wird abgesagt, sobald der Server nachsieht (spätestens in einer Minute).`);
  } else {
    if (!t || t.broken) stop('Dieses Turnier gibt es nicht. Die IDs zeigt „liste“.');
    const wanted = rest.join(' ').trim();
    const hits = t.people.filter((p) => String(p.nr) === wanted || p.playerId === wanted);
    const found = hits.length ? hits : t.people.filter((p) => wanted && p.name?.toLowerCase() === wanted.toLowerCase());
    if (found.length !== 1) stop(found.length ? `So heißen mehrere. Nimm die Nummer: ${found.map((p) => p.nr).join(', ')}` : `Wen? Nummern und Namen zeigt „liste ${id}“.`);
    await store.addOrder({ at: Date.now(), tournament: id, action: 'strike', detail: String(found[0].nr) });
    console.log(`Nummer ${found[0].nr} (${found[0].name ?? 'gelöscht'}) wird gestrichen, sobald der Server nachsieht (spätestens in einer Minute).`);
  }
  await store.close();
} else {
  console.log('Aufruf: node server/turniere.mjs pruefen [datei] | liste [id] | absagen <id> [grund] | streichen <id> <spieler>');
  process.exit(1);
}
