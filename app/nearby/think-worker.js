/* Rechnet KI-Züge für den Gastgeber. Bekommt einen Tisch als Momentaufnahme, liefert die ID einer Aktion. */
import { Table, think, fallbackBrain, wake } from '../../core/runtime.js';

const modules = new Map();
const load = (url) => { if (!modules.has(url)) modules.set(url, import(url).then((m) => wake(m.default))); return modules.get(url); };

onmessage = async ({ data: { id, gameFile, brainFile, manifest, snapshot, seat, level } }) => {
  let action = null;
  try { action = think(Table.restore(snapshot, { game: await load(gameFile), manifest }), seat, brainFile ? await load(brainFile) : fallbackBrain, level, undefined, { ms: 900 }); } catch (error) { console.warn(`KI-Fehler (${manifest?.id}): ${error.message}`); }
  postMessage({ id, action });
};
