/* Rechen-Thread für KI-Züge. Bekommt einen Tisch als Momentaufnahme, liefert die ID einer Aktion. */
import { parentPort } from 'node:worker_threads';
import { Table, think, fallbackBrain } from '../core/runtime.js';
import { loadModule } from './packs.js';

const modules = new Map();
const load = (file) => {
  if (!modules.has(file)) modules.set(file, loadModule(file));
  return modules.get(file);
};

parentPort.on('message', async ({ id, gameFile, brainFile, manifest, snapshot, seat, level, ms }) => {
  let action = null;
  try {
    const game = await load(gameFile);
    const brain = brainFile ? await load(brainFile) : fallbackBrain;
    parentPort.postMessage({ id, started: true }); // Ab hier läuft die Uhr
    action = think(Table.restore(snapshot, { game, manifest }), seat, brain, level, undefined, { ms });
  } catch (error) {
    console.warn(`KI-Fehler (${manifest?.id}): ${error.message}`);
  }
  parentPort.postMessage({ id, action });
});
