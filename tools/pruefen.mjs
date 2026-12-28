#!/usr/bin/env node
/*
 * Prüft ein Paket: node tools/pruefen.mjs <ordner> [--runden 300] [--ki]
 * Rückgabewert 0 = in Ordnung, 1 = Fehler.
 * Die eigentliche Prüfung läuft in einem eigenen Prozess, damit eine Endlosschleife sie nicht aufhält.
 */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { kit, wake, validateManifest, checkLessons, Table, playerCounts, makeRng, think, defaultOptions, face, clone, LiveClock } from '../core/runtime.js';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--') && !/^\d+$/.test(a));
const flag = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : Number(args[i + 1]) || true; };

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export async function loadPack(folder) {
  const manifest = JSON.parse(await readFile(path.join(folder, 'paket.json'), 'utf8'));
  const load = async (file) => {
    const full = path.resolve(folder, file);
    const source = await readFile(full, 'utf8');
    if (/^\s*import[\s{*'"]/m.test(source)) throw new Error(`${file}: import-Zeilen sind nicht erlaubt. Alles Nötige steht in kit.`);
    const syntax = spawnSync(process.execPath, ['--input-type=module', '--check', '-'], { input: source, encoding: 'utf8' });
    if (syntax.status) { const line = /\[stdin\]:(\d+)|:(\d+)\n/.exec(syntax.stderr); throw new Error(`${file}${line ? `, Zeile ${line[1] || line[2]}` : ''}: ${/SyntaxError: .*/.exec(syntax.stderr)?.[0] || 'Syntaxfehler'}`); }
    const made = (await import(pathToFileURL(full).href)).default;
    if (typeof made !== 'function') throw new Error(`${file}: Es fehlt „export default (kit) => ({ … })“.`);
    return wake(made);
  };
  return {
    manifest,
    game: manifest.kind === 'game' ? await load(manifest.entry) : null,
    brain: manifest.kind === 'game' && manifest.ai ? await load(manifest.ai) : manifest.kind === 'ai' && manifest.entry ? await load(manifest.entry) : null,
  };
}

/** Spielt zufällige Runden und liefert gefundene Fehler. */
export function checkGame({ game, manifest }, { rounds = 300, seed = 1 } = {}) {
  const errors = new Map();   // Fehlertext ohne Runde → { Anzahl, erste Fundstelle }
  let where = '';
  const report = (text) => { const e = errors.get(text); if (e) e.n++; else errors.set(text, { n: 1, where }); };
  const rng = makeRng(seed);
  const deck = new Set(kit.buildDeck(manifest.deck));
  let steps = 0;
  const optionSets = [defaultOptions(manifest)];
  for (let n = 0; n < rounds; n++) {
    const counts = playerCounts(manifest);
    let players = counts[n % counts.length];
    let options = optionSets[0];
    if (n % 3) {
      options = {};
      for (const o of manifest.options || []) options[o.id] = o.type === 'toggle' ? rng() < 0.5 : o.type === 'number' ? rng.pick([0, o.min, o.max, o.min + rng.int(o.max - o.min + 1)]) : rng.pick(o.choices).value;
    }
    const fit = playerCounts(manifest, options); if (!fit.includes(players)) players = fit[n % fit.length];                // eine Spielart kann die Spielerzahl festlegen
    where = `Runde mit Startwert ${seed + n}, ${players} Spieler, Optionen ${JSON.stringify(options)}`;
    let table;
    try {
      table = new Table({ game, manifest, players, options, rounds: 3, seed: seed + n });
      let guard = 0;
      while (!table.over) {
        if (++guard > 5000) { report(`Die Runde endet nicht (mehr als 5000 Schritte).`); break; }
        steps++;
        const snapshot = table.snapshot();
        if (!same(snapshot, JSON.parse(JSON.stringify(snapshot)))) { report(`Der Zustand lässt sich nicht als JSON speichern.`); break; }
        if (guard % 5 === 0) {
          for (let s = -1; s < players; s++) {
            const v = table.view(s);
            for (const key of ['phase', 'prompt', 'seats', 'zones']) if (v[key] == null) report(`view(): "${key}" fehlt in Phase ${v.phase}.`);
            if (v.seats?.length !== players) report('view(): "seats" muss genau einen Eintrag je Sitz haben.');
            const ids = new Set();
            for (const z of v.zones || []) for (const c of z.cards || []) {
              if (ids.has(c.id)) report(`view(): Karten-ID ${c.id} kommt doppelt vor (Phase ${v.phase}).`);
              ids.add(c.id);
              if (c.face == null && deck.has(c.id)) report(`view(): verdeckte Karte verrät ihre echte ID (Phase ${v.phase}).`);
              if (c.face != null && c.face !== face(c.id) && deck.has(c.id)) report(`view(): face passt nicht zur ID ${c.id}.`);
            }
            if (s >= 0 && game.determinize && !table.roundOver) {
              const other = game.determinize(clone(table.state), s, rng);
              if (!same(game.view(other, s), game.view(table.state, s))) report(`Leck oder Fehler: view() ändert sich, wenn nur verdeckte Karten neu verteilt werden (Phase ${v.phase}).`);
              if (!same(game.legal(other, s), game.legal(table.state, s))) report(`legal() hängt von Karten ab, die der Sitz nicht kennt (Phase ${v.phase}).`);
            }
          }
        }
        if (table.roundOver) {
          const r = table.result;
          if (!Array.isArray(r.points) || r.points.length !== players || r.points.some((p) => !Number.isFinite(p))) report('result(): "points" braucht eine Zahl je Sitz.');
          if (!r.title) report('result(): "title" fehlt.');
          if (table.round >= 3) break;                             // Partien mit Punktziel können sehr lang werden
          table.nextRound(); guard = 0;                             // gezählt wird je Runde, nicht für alle drei zusammen
          continue;
        }
        if (table.auto()) { table.runAuto(); continue; }
        const turns = table.turns();
        if (!turns.length) { report(`Niemand ist am Zug, aber die Runde läuft noch.`); break; }
        const seat = rng.pick(turns);
        const legal = table.legal(seat);
        if (!legal.length) { report(`Sitz ist am Zug, hat aber keine erlaubte Aktion (Phase ${table.view(seat).phase}).`); break; }
        const ids = legal.map((a) => a.id);
        if (new Set(ids).size !== ids.length) report(`legal(): doppelte Aktions-ID (Phase ${table.view(seat).phase}).`);
        for (const a of legal) if (!a.card && !a.label && !a.zone) report(`legal(): Aktion ${a.id} hat weder "card" noch "label" noch "zone".`);
        // Gelegentlich Aktionen außerhalb des eigenen Zugs (z. B. Ansagen)
        const others = Array.from({ length: players }, (_, i) => i).filter((s) => !turns.includes(s) && table.legal(s).length);
        if (others.length && rng() < 0.05) { const s = rng.pick(others); table.act(s, rng.pick(table.legal(s)).id); continue; }
        // Endgültiges wie „Aufgeben“ (confirm) nur selten, sonst kommt keine Runde in Gang
        const final = legal.filter((a) => a.confirm); const usual = legal.filter((a) => !a.confirm);
        table.act(seat, rng.pick(final.length && (!usual.length || rng() < 0.01) ? final : usual).id);
      }
    } catch (error) {
      report(`Absturz: ${error.stack?.split('\n').slice(0, 3).map((l) => l.trim().replace(/file:\/\/\S*\//, '')).join(' | ')}`);
    }
  }
  return { errors: [...errors].map(([text, e]) => `${text}${e.n > 1 ? ` (${e.n}×)` : ''} Zuerst: ${e.where}`), steps };
}

async function checkLessonFile(pack, folder, say) {
  const { runLesson } = await import('./lektionen.mjs'); const file = JSON.parse(await readFile(path.join(folder, pack.manifest.lessons), 'utf8')); const wrong = checkLessons(file);
  if (!wrong.length) for (const l of file.lessons) wrong.push(...runLesson(pack, l));
  if (wrong.length) wrong.forEach((e) => say(false, `Lektion ${e}`)); else say(true, `Lektionen: ${file.lessons.length} spielbar`);
}

/** Lässt zwei Spielstärken gegeneinander antreten; liefert mittlere Punkte je Runde. */
export function duel({ game, manifest, brain }, levelA, levelB, rounds = 60, seed = 7) {
  const players = playerCounts(manifest).find((n) => n > 1);
  const rng = makeRng(seed);
  let a = 0; let na = 0; let b = 0; let nb = 0; const diffs = []; let slowest = 0; let time = 0; let moves = 0;
  for (let n = 0; n < rounds; n++) {
    const table = new Table({ game, manifest, players, rounds: 1, single: true, seed: seed * 1000 + (n >> 1), dealer: (n >> 1) % players });   // auch bei Spielen mit Punktziel nur eine Runde
    const isA = (s) => (s + n) % 2 === 0; const clock = new LiveClock(rng); let now = 0;   // Echtzeit: gespielt wird nach der Uhr, nicht reihum
    while (!table.over) {
      const auto = table.auto(); if (auto) { now += auto.delay ?? 700; table.runAuto({ now }); continue; }
      const next = table.live() && clock.next(table, (x) => (isA(x) ? levelA : levelB), now); if (next) { now = Math.max(now, next.at); clock.done(next.seat); }
      const s = next ? next.seat : table.turns()[0];
      const start = performance.now();
      const id = think(table, s, brain, isA(s) ? levelA : levelB, rng);
      const ms = performance.now() - start;
      time += ms; moves++; slowest = Math.max(slowest, ms);
      table.act(s, id, { now });
    }
    const side = [[], []]; table.totals.forEach((p, s) => { side[isA(s) ? 0 : 1].push(p); if (isA(s)) { a += p; na++; } else { b += p; nb++; } });
    const mid = (l) => l.reduce((x, y) => x + y, 0) / Math.max(1, l.length); diffs.push(mid(side[0]) - mid(side[1]));
  }
  const mean = diffs.reduce((x, y) => x + y, 0) / diffs.length;
  const error = Math.sqrt(diffs.reduce((x, y) => x + (y - mean) ** 2, 0) / Math.max(1, diffs.length - 1) / diffs.length);
  return { a: a / na, b: b / nb, error, slowest, mean: time / moves };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  if (!dir) { console.log('Aufruf: node tools/pruefen.mjs <paketordner> [--runden 300] [--ki] [--partien 200]'); process.exit(1); }
  if (!process.env.PRUEFEN_KIND) {
    const minutes = args.includes('--ki') ? 15 : 3;
    const run = spawnSync(process.execPath, [new URL(import.meta.url).pathname, ...args], { stdio: 'inherit', timeout: minutes * 60000, killSignal: 'SIGKILL', env: { ...process.env, PRUEFEN_KIND: '1' } });
    if (run.error?.code === 'ETIMEDOUT') console.log(`FEHLER  Nach ${minutes} Minuten abgebrochen. Meist steckt eine Endlosschleife in game.js.`);
    process.exit(run.status ?? 1);
  }
  let failed = false;
  const say = (ok, text) => { if (!ok) failed = true; console.log(`${ok ? '  ok  ' : 'FEHLER'}  ${text}`); };
  let pack;
  try { pack = await loadPack(dir); } catch (error) { say(false, `Paket lässt sich nicht laden: ${error.message}`); process.exit(1); }
  const problems = validateManifest(pack.manifest);
  if (!problems.length) say(true, 'paket.json'); else problems.forEach((p) => say(false, p));
  const m = pack.manifest;
  const files = [m.entry, m.ai, m.lessons, m.back, m.sheet?.image, ...Object.values(m.rules || {}), ...Object.values(m.faces || {}), ...(m.coins || []).map((c) => c.image), ...(m.characters || []).map((c) => c.portrait)].filter(Boolean);
  for (const f of files) { try { await stat(path.join(dir, f)); } catch { say(false, `Datei fehlt: ${f}`); } }
  if (pack.game) {
    for (const fn of ['setup', 'turn', 'legal', 'apply', 'view', 'result']) if (typeof pack.game[fn] !== 'function') say(false, `game.js: Funktion ${fn} fehlt.`);
    if (!failed) {
      const { errors, steps } = checkGame(pack, { rounds: flag('--runden', 300) });
      if (errors.length) errors.forEach((e) => say(false, e)); else say(true, `Regeln: ${steps} Schritte ohne Auffälligkeit`);
      if (m.lessons && !failed) await checkLessonFile(pack, dir, say);
      if (!pack.game.determinize) console.log('Hinweis  determinize() fehlt: Die allgemeine KI spielt dann zufällig.');
      if (pack.brain && args.includes('--ki') && playerCounts(m).some((n) => n > 1)) {
        for (const [x, y] of [[2, 1], [3, 2]]) {
          const r = duel(pack, x, y, flag('--partien', 200));
          const close = Math.abs(r.a - r.b) < 2 * r.error;   // zu nah beieinander für ein Urteil
          say(r.a >= r.b || close, `KI Stufe ${x} gegen ${y}: ${r.a.toFixed(1)} zu ${r.b.toFixed(1)} Punkte je Runde (Abstand ± ${r.error.toFixed(1)}${close ? ', noch nicht eindeutig' : ''}), Ø ${r.mean.toFixed(0)} ms, längster Zug ${r.slowest.toFixed(0)} ms`);
        }
      }
    }
  }
  process.exit(failed ? 1 : 0);
}
