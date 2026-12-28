/*
 * Lädt Spiele und Gegner aus einem oder mehreren Ordnern. Ein defektes Paket
 * wird mit Begründung übersprungen, der Server läuft mit den übrigen weiter.
 *
 * Eigene Pakete des Betreibers ($KK_PACKS) erscheinen unter /packs/extra/<id>/
 * und ersetzen ein mitgeliefertes Paket mit derselben id.
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { wake, validateManifest, playerCounts, defaultOptions, Table } from '../core/runtime.js';

const GAME_FUNCTIONS = ['setup', 'turn', 'legal', 'apply', 'view', 'result'];

// Falls kein Gegner-Paket installiert ist.
const SPARE_CHARACTERS = [
  { id: 'lehrling', name: { de: 'Lehrling', en: 'Apprentice' }, level: 1 },
  { id: 'geselle', name: { de: 'Geselle', en: 'Journeyman' }, level: 2 },
  { id: 'meisterin', name: { de: 'Meisterin', en: 'Master' }, level: 3 },
  { id: 'grossmeister', name: { de: 'Großmeister', en: 'Grandmaster' }, level: 4 },
];

/** Modul eines Pakets laden (Spiel oder KI-Kopf). */
export async function loadModule(file) {
  const factory = (await import(pathToFileURL(file).href)).default;
  if (typeof factory !== 'function') throw new Error(`${path.basename(file)} exportiert keine Funktion (export default (kit) => …).`);
  return wake(factory);
}

/** Alle Ordner mit einer paket.json, höchstens vier Ebenen tief. */
async function findPackFolders(dir, depth = 0) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return []; }
  if (entries.some((e) => e.name === 'paket.json')) return [dir];
  if (depth >= 4) return [];
  const found = [];
  for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory() || (e.isSymbolicLink() && (await stat(full).catch(() => null))?.isDirectory())) found.push(...await findPackFolders(full, depth + 1));
  }
  return found;
}

async function loadPack(dir) {
  let manifest;
  try { manifest = JSON.parse(await readFile(path.join(dir, 'paket.json'), 'utf8')); } catch (error) { throw new Error(`paket.json ist nicht lesbar: ${error.message}`); }
  const problems = validateManifest(manifest);
  if (problems.length) throw new Error(problems.join(' '));
  const pack = { id: manifest.id, manifest, dir, game: null, gameFile: null, brainFile: null };
  if (manifest.kind === 'game') {
    pack.gameFile = path.resolve(dir, manifest.entry);
    pack.game = await loadModule(pack.gameFile);
    for (const fn of GAME_FUNCTIONS) if (typeof pack.game?.[fn] !== 'function') throw new Error(`${manifest.entry}: Funktion ${fn} fehlt.`);
    if (manifest.ai) { pack.brainFile = path.resolve(dir, manifest.ai); await loadBrain(pack.brainFile); }
    for (const players of playerCounts(manifest)) { // Einmal geben und ansehen: findet grobe Fehler sofort
      const table = new Table({ game: pack.game, manifest, players, options: defaultOptions(manifest), rounds: 1, seed: 1 });
      for (let seat = -1; seat < players; seat++) { table.view(seat); table.legal(seat); }
    }
  }
  if (manifest.kind === 'ai' && manifest.entry) { pack.brainFile = path.resolve(dir, manifest.entry); await loadBrain(pack.brainFile); }
  return pack;
}

async function loadBrain(file) {
  if (typeof (await loadModule(file))?.choose !== 'function') throw new Error(`${path.basename(file)}: Funktion choose fehlt.`);
}

/**
 * @param {object} cfg
 *   dir    Ordner der mitgelieferten Pakete (…/packs)
 *   extra  Ordner mit Paketen des Betreibers (optional)
 *   log    (text) => void
 * @returns {{ games: Map, characters: Map, own: object[], folders: Map<string,string>, problems: string[] }}
 *   own      eigene Pakete als Einträge für packs/index.json
 *   folders  Adresse unter /packs/extra/ → Ordner auf der Platte
 */
export async function loadPacks({ dir, extra, log = () => {} }) {
  const games = new Map();
  const others = new Map();
  const folders = new Map();
  const problems = [];
  const problem = (text) => { problems.push(text); log(text); };

  for (const [root, own] of [[dir, false], [extra, true]]) {
    if (!root) continue;
    const list = await findPackFolders(root);
    if (own && !list.length) problem(`Im Ordner ${root} liegt kein Paket (gesucht wird paket.json).`);
    for (const folder of list) {
      let pack;
      try { pack = await loadPack(folder); } catch (error) { problem(`Paket ${path.basename(folder)} übersprungen: ${error.message}`); continue; }
      const { id, kind } = pack.manifest;
      const target = kind === 'game' ? games : others;
      const key = kind === 'game' ? id : `${kind}/${id}`;
      if (target.has(key)) {
        if (!own || target.get(key).own) { problem(`Paket ${path.basename(folder)} übersprungen: Die id „${id}“ ist schon vergeben.`); continue; }
        log(`Eigenes Paket „${id}“ ersetzt das mitgelieferte.`);
      }
      pack.own = own;
      const inside = path.relative(root, folder).split(path.sep).join('/');
      pack.base = own ? `/packs/extra/${id}/` : `/packs/${inside}/`;
      if (own) folders.set(id, folder);
      target.set(key, pack);
    }
  }

  const characters = new Map();
  for (const pack of others.values()) {
    if (pack.manifest.kind !== 'ai') continue;
    for (const c of pack.manifest.characters) {
      if (characters.has(c.id)) { problem(`Figur „${c.id}“ aus ${pack.id} übersprungen: Die Kennung gibt es schon.`); continue; }
      characters.set(c.id, { id: c.id, pack: pack.id, name: c.name, level: c.level, games: pack.manifest.games || ['*'], base: pack.base, portrait: c.portrait, about: c.about, lines: c.lines, brainFile: pack.brainFile });
    }
  }
  if (!characters.size) for (const c of SPARE_CHARACTERS) characters.set(c.id, { ...c, pack: null, games: ['*'], base: null, brainFile: null });
  const own = [...games.values(), ...others.values()].filter((p) => p.own).map((p) => ({ path: p.base.slice(1), manifest: p.manifest }));
  return { games, characters, own, folders, problems };
}

/**
 * packs/index.json (die Liste, aus der die App ihre Pakete kennt), ergänzt um
 * die eigenen Pakete des Betreibers. null, wenn es keine eigenen gibt.
 */
export async function mergedIndex(dir, own) {
  if (!own.length) return null;
  let list = [];
  try { list = JSON.parse(await readFile(path.join(dir, 'index.json'), 'utf8')); } catch { /* ohne Liste nur die eigenen */ }
  const ids = new Set(own.map((e) => e.manifest.id));
  return JSON.stringify([...list.filter((e) => !ids.has(e.manifest?.id)), ...own]);
}

/** Fertige Sätze: allgemeine Liste, die Sätze der Spiele stehen in deren Manifest. */
export async function loadPhrases(file) {
  try { return JSON.parse(await readFile(file, 'utf8')).map((p) => p.id); } catch { return []; }
}
