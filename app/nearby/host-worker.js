/* Hintergrund-Prozess des Gastgebers. Hier laufen Tisch, Regeln und Uhr, damit das Bild ruhig bleibt und auch ohne Bildschirm nichts stockt. */
import { kit } from '../../core/runtime.js';
import { Host } from './host.js';

let host = null;
const load = async (url) => (await import(url)).default(kit);

/* Die KI rechnet in einem eigenen Prozess. Hängt sie, wird er ersetzt, und der Tisch spielt weiter. */
const SLOW = 15000;
let mind = null; let nr = 0; const open = new Map();
function restart() {
  mind?.terminate(); mind = new Worker(new URL('./think-worker.js', import.meta.url), { type: 'module' });
  mind.onmessage = ({ data }) => { const done = open.get(data.id); open.delete(data.id); done?.(data.action); };
  mind.onerror = (e) => { e.preventDefault?.(); console.warn('KI-Prozess:', e.message); for (const done of open.values()) done(null); open.clear(); mind = null; };
}
function think(job) {
  if (!mind) restart();
  const id = ++nr;
  return new Promise((resolve) => {
    const timer = setTimeout(() => { restart(); for (const done of open.values()) done(null); open.clear(); }, SLOW);
    open.set(id, (action) => { clearTimeout(timer); resolve(action); });
    mind.postMessage({ id, ...job });
  });
}

const handlers = {
  async boot({ pack, characters, phrases, version }) {
    host = new Host({ pack: { ...pack, game: await load(pack.gameFile) }, characters, phrases, version, think, log: (text) => console.warn(text) });
    postMessage({ t: 'ready' });
  },
  open({ c }) { host.open(c, (d) => postMessage({ t: 'send', c, d }), () => postMessage({ t: 'close', c })); },
  data({ c, d }) { host.receive(c, d); },
  closed({ c }) { host.closed(c); },
  end() { host.end(); postMessage({ t: 'ended' }); },
};
onmessage = async ({ data }) => { try { await handlers[data.t](data); } catch (error) { console.error(error); postMessage({ t: 'crash', text: String(error?.message || error) }); } };
