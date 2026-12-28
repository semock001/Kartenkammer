#!/usr/bin/env node
/*
 * Spielt die Lektionen (Tutorials) eines Pakets durch: node tools/lektionen.mjs <paketordner> [lektion] [--zeigen]
 * Der Lernende tut dabei immer genau das Verlangte. --zeigen druckt jeden Schritt mit Blättern und erlaubten Aktionen,
 * das hilft beim Schreiben. Rückgabewert 0 = in Ordnung, 1 = Fehler.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Tutor, checkLessons, think, makeRng } from '../core/runtime.js';

const de = (t) => (t == null ? '' : typeof t === 'string' ? t : t.de);
const short = (c) => c.replace(/\.0$/, '');

/** Spielt eine Lektion ohne Wartezeiten. Liefert Fehler und auf Wunsch ein Protokoll. */
export function runLesson({ game, manifest, brain }, lesson, { print } = {}) {
  const out = []; const say = (t) => { if (print) print(t); }; const jobs = []; let tutor; const rng = makeRng(1);
  const looks = () => { const { table } = tutor; const v = table.view(0); return v.zones.filter((z) => z.cards.some((c) => c.face != null) || z.owner == null).map((z) => `${z.id}: ${z.cards.map((c) => (c.face == null ? '··' : short(c.id))).join(' ')}`).join(' | '); };
  try { tutor = new Tutor({ game, manifest, lesson, brain }); } catch (e) { return [`${lesson.id}: ${e.message}`]; }
  tutor._later = (ms, fn) => { jobs.push(fn); };
  const fail = (t) => { out.push(`${lesson.id}, Schritt ${tutor.at + 1}: ${t}`); };
  try {
    say(`\n=== ${lesson.id}: ${de(lesson.name)}\n    ${tutor.table.state.hands ? tutor.table.state.hands.map((h, s) => `${s}: ${[h].flat(3).filter(Boolean).map(short).join(' ')}`).join('\n    ') : ''}`); tutor.start(); let last = -1;
    for (let guard = 0; guard < 4000; guard++) {
      if (jobs.length) { jobs.shift()(); continue; }
      const { table } = tutor; const l = tutor.view(); const step = tutor.step; const legal = table.auto() ? [] : table.legal(0); const ids = legal.map((a) => a.id);
      if (tutor.at !== last) { last = tutor.at; const v = table.view(0); say(`\n[${tutor.at + 1}/${l.count}] ${l.kind.toUpperCase()} ${de(l.text)}\n    ${looks()}\n    Tisch: ${de(v.prompt)}${(v.facts || []).map((f) => ` · ${de(f.label)} ${f.seat != null ? `Sitz ${f.seat}` : de(f.value)}`).join('')}`);
        const seen = new Set(v.zones.flatMap((z) => [z.id, ...z.cards.flatMap((c) => [c.id, short(c.id)])])); for (const m of step.mark || []) if (!seen.has(m) && !(/^sitz\d$/.test(m) && Number(m[4]) < table.players)) fail(`mark: ${m} ist gerade nicht zu sehen`); }
      if (l.kind === 'end') { say(table.result ? `    Ergebnis: ${JSON.stringify(table.result.points)} ${de(table.result.title)} ${(table.result.lines || []).map((x) => `${de(x.label)} ${de(x.value)}`).join(' · ')}` : '    (Runde nicht zu Ende)'); return out; }
      if (l.kind === 'do') { for (const id of l.expect) if (!ids.includes(id)) fail(`${id} geht gerade nicht. Erlaubt: ${ids.join(', ') || 'nichts'}`); if (out.length) return out; for (const id of Object.keys(step.no || {})) if (id !== 'any' && !ids.includes(id)) fail(`no: ${id} ist gar nicht erlaubt, dieser Satz käme nie. Erlaubt: ${ids.join(', ')}`); if (out.length) return out; say(`    -> ${l.expect.join(' oder ')}   (erlaubt: ${ids.join(', ')})`); tutor.act(l.expect[0]); continue; }
      if (l.kind === 'ask') { tutor.answer(step.answers.findIndex((a) => a.right)); tutor.next(); continue; }
      if (l.kind === 'free') { if (!ids.length) { fail('free: Niemand ist dran'); return out; } tutor.act(think(table, 0, brain, 2, rng)); continue; }
      if (l.kind === 'say') { tutor.next(); continue; }
      fail('es geht nicht weiter'); return out;
    }
    fail('findet kein Ende');
  } catch (e) { fail(e.message); if (print) print(e.stack); }
  return out;
}

export async function loadLessons(dir, manifest) { return manifest.lessons ? JSON.parse(await readFile(path.join(dir, manifest.lessons), 'utf8')) : null; }

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { loadPack } = await import('./pruefen.mjs'); const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const show = process.argv.includes('--zeigen');
  if (!args[0]) { console.log('Aufruf: node tools/lektionen.mjs <paketordner> [lektion] [--zeigen]'); process.exit(1); }
  const pack = await loadPack(args[0]); const file = await loadLessons(args[0], pack.manifest); if (!file) { console.log('Dieses Paket hat keine Lektionen ("lessons" in paket.json).'); process.exit(0); }
  let bad = 0; for (const e of checkLessons(file)) { bad += 1; console.log(`FEHLER  ${e}`); }
  if (!bad) for (const lesson of file.lessons) { if (args[1] && lesson.id !== args[1]) continue; const errors = runLesson(pack, lesson, { print: show ? console.log : null }); bad += errors.length; if (errors.length) errors.forEach((e) => console.log(`FEHLER  ${e}`)); else console.log(`  ok    ${lesson.id}: ${lesson.steps.length} Schritte`); }
  process.exit(bad ? 1 : 0);
}
