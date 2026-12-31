#!/usr/bin/env node
/*
 * Welche Texte kämen in einer übersetzten App trotzdem auf Englisch heraus?
 *
 *   node tools/sprachen/abdeckung.mjs [spiel …] [--runden 12] [--sprache fr]
 *
 * Spielt Zufallspartien und sammelt alles, was ein Spiel anzeigt. Ohne --sprache steckt im Wörterbuch für jeden Text des
 * Quelltexts eine Attrappe aus griechischen Buchstaben: Was danach noch lateinisch ist, hat quelle.mjs nicht gefunden
 * oder sprache.js nicht zusammengesetzt. Mit --sprache zählt das echte Wörterbuch.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { Table, playerCounts, makeRng, defaultOptions, think } from '../../core/runtime.js';
import { Translator } from '../../app/sprache.js';
import { collect, games } from './quelle.mjs';
import { loadPack } from '../pruefen.mjs';

const args = process.argv.slice(2); const value = (name, usual) => { const i = args.indexOf(name); return i < 0 ? usual : args.splice(i, 2)[1]; };
const rounds = Number(value('--runden', 12)); const lang = value('--sprache', null); const only = args.filter((a) => !a.startsWith('--'));
const root = new URL('../../', import.meta.url);

export function dummy(source = collect()) {
  const t = new Translator('xx'); const greek = (s) => s.replace(/\{s?\d+\}|(\p{L})/gu, (all, c) => (c ? 'ω' : all));
  for (const [area, map] of source) t.add(area.split('/').at(-1), Object.fromEntries([...map.keys()].map((en) => [en, greek(en)]))); return t;
}
export function real(code) {
  const t = new Translator(code); for (const f of readdirSync(new URL(`sprachen/${code}/`, root))) { const d = JSON.parse(readFileSync(new URL(`sprachen/${code}/${f}`, root))); if (f === 'start.json') for (const [a, x] of Object.entries(d)) { if (a !== 'geschlecht') t.add(a, x); } else for (const x of Object.values(d)) t.add(f.slice(0, -5), x); }
  return t;
}
/** Sucht überall { de, en } */
export function texts(x, add, seen = new Set()) { if (!x || typeof x !== 'object' || seen.has(x)) return; seen.add(x); if (typeof x.en === 'string' && typeof x.de === 'string') { if (!/\.(md|json)$/.test(x.en)) add(x.en, x.de); } else for (const y of Object.values(x)) texts(y, add, seen); }

export async function play(id, add, { rounds: n = 12 } = {}) {
  const { game, manifest, brain } = await loadPack(new URL(`packs/games/${id}`, root).pathname); const collectAll = (x) => texts(x, add); collectAll(manifest);
  for (let i = 0; i < n; i++) {
    const rng = makeRng(i + 1); let options = defaultOptions(manifest); if (i % 2) for (const o of manifest.options || []) options[o.id] = o.type === 'toggle' ? rng() < 0.5 : o.type === 'number' ? o.min + rng.int(o.max - o.min + 1) : rng.pick(o.choices).value;
    const counts = playerCounts(manifest, options); const players = counts[i % counts.length]; const help = ['aktiv', 'aus', 'faul'][i % 3];
    const table = new Table({ game, manifest, players, options, rounds: 2, seed: i + 1, help: Array(players).fill(help) });
    for (let k = 0; k < 1500 && !table.over; k++) {
      for (let s = 0; s < players; s++) collectAll(table.view(s)); if (table.roundOver) { collectAll(table.result); if (table.round >= 2) break; table.nextRound(); continue; }
      if (table.auto()) { collectAll(table.runAuto()); continue; }
      const seat = rng.pick(table.turns()); const legal = table.legal(seat); collectAll(legal); const tries = table.tries(seat); collectAll(tries);
      if (help !== 'aktiv' && tries.length && rng() < 0.02) { try { collectAll(table.attempt(seat, rng.pick(tries).id)); } catch { /* geht gerade nicht */ } continue; }
      let act = null; if (brain?.why && i < 4 && k % 6 === 0) try { collectAll(brain.why(table.view(seat), legal[0], { rng })); } catch { /* ohne Begründung */ }
      const usual = legal.filter((a) => !a.confirm); act = rng.pick(usual.length && rng() < 0.99 ? usual : legal); collectAll(table.act(seat, act.id));
    }
  }
}

if (process.argv[1]?.endsWith('abdeckung.mjs')) {
  const t = lang ? real(lang) : dummy(); let all = 0; let open = 0;
  for (const id of only.length ? only : games()) {
    const found = new Map(); await play(id, (en, de) => found.set(en, de), { rounds }); t.open(id); const left = [];
    for (const [en, de] of found) {
      const out = lang ? t.find(en) : t.say(en); const names = new Set(['and', 'or', ...(de.match(/\p{L}+/gu) || [])]);   // was auch im Deutschen so heißt, ist ein Name: Garde, Pustolin
      if (lang ? out == null && t.loose(en) == null && [...en.replace(/\{s\d\}/g, '').match(/\p{L}{2,}/gu) || []].some((w) => !names.has(w)) : [...out.replace(/\{s\d\}/g, '').match(/[A-Za-z]{2,}/g) || []].some((w) => !names.has(w))) left.push([en, out]);
    }
    all += found.size; open += left.length; console.log(`${id}: ${found.size} Texte, ${left.length} offen`); for (const [en, out] of left.slice(0, lang ? 8 : 12)) console.log(`   ${en.slice(0, 160)}${lang ? '' : `\n     → ${out.slice(0, 160)}`}`);
  }
  console.log(`Zusammen ${all} Texte, ${open} offen (${((open / all) * 100).toFixed(2)} %)`);
}
