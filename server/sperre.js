/* Wen der Betreiber im Chat gesperrt hat: <Datenordner>/chatsperre.json, { Kennung: bis wann in ms }. Geschrieben von verwalten.mjs. */
import { readFile, writeFile } from 'node:fs/promises';

export async function silencedList(file, now = Date.now()) {
  let data; try { data = JSON.parse(await readFile(file, 'utf8')); } catch { return new Map(); }
  return new Map(Object.entries(data && typeof data === 'object' ? data : {}).filter(([, until]) => Number.isFinite(until) && until > now));
}
export const saveSilenced = (file, map) => writeFile(file, `${JSON.stringify(Object.fromEntries(map), null, 1)}\n`, { mode: 0o600 });
/** Liest höchstens alle zehn Sekunden nach. */
export function readSilenced(file) { let last = null; let at = 0; return () => { if (!last || Date.now() - at > 10000) { at = Date.now(); last = silencedList(file); } return last; }; }
