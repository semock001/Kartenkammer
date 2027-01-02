/*
 * Eigener Spielserver: Aus dem, was jemand eintippt, die richtige Adresse machen.
 * „karten.example.de“ genügt. https:// und der Port dürfen fehlen, dann werden die üblichen Möglichkeiten geprüft.
 */
export const PORT = 8787;
const WAIT = 5000;

/** wss://host:8787/ws → https://host:8787/, die Adresse für Menschen und Browser. */
export const webAddress = (ws) => new URL('.', ws.replace(/^ws/, 'http')).href;
/** Kurz, ohne Schrägstrich am Ende */
export const shown = (ws) => webAddress(ws).replace(/\/$/, '');

/**
 * Mögliche Adressen, die beste zuerst. Leer: Das ist keine Adresse.
 * secureOnly: Die Seite selbst kommt über https, dann darf sie nur verschlüsselt verbinden. Was deshalb wegfällt, steht in dropped.
 */
export function candidates(text, { secureOnly = false } = {}) {
  const none = { list: [], dropped: [] };
  const [, scheme = '', rest] = /^(?:([a-z]+):\/\/)?(.*)$/i.exec(String(text).trim().replace(/[?#].*$/, '')) || []; if (!rest || /[\s@\\]/.test(rest)) return none;
  const kind = { '': '', https: 'https', wss: 'https', http: 'http', ws: 'http' }[scheme.toLowerCase()]; if (kind === undefined) return none;
  const cut = rest.indexOf('/'); let host = cut < 0 ? rest : rest.slice(0, cut);
  const path = (cut < 0 ? '/' : rest.slice(cut)).replace(/\/(?:ws|health|index\.html)\/?$/, '/').replace(/\/*$/, '/');
  if (!host.startsWith('[') && host.split(':').length > 2) host = `[${host}]`;   // IPv6 ohne Klammern
  const [, name, port] = /^(\[[\da-f:.]+\]|[^:[\]]+)(?::(\d{1,5}))?$/i.exec(host) || []; if (!name || (port && !(+port > 0 && +port < 65536))) return none;
  // Mit https:// davor ist meist eine ganze Adresse aus dem Browser gemeint, dann gilt der übliche Port zuerst.
  const ports = port ? [`:${+port}`] : kind ? ['', `:${PORT}`] : [`:${PORT}`, ''];
  const list = []; const dropped = [];
  for (const k of kind ? [kind] : ['https', 'http']) for (const p of ports) {
    let u; try { u = new URL(`${k}://${name}${p}${path}`); } catch { return none; }
    if (!/^(\[[\da-f:.]+\]|[a-z\d_-]+(\.[a-z\d_-]+)*\.?)$/.test(u.hostname)) return none;
    const ws = new URL('ws', u); ws.protocol = k === 'https' ? 'wss:' : 'ws:';
    (k === 'http' && secureOnly && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname) ? dropped : list).push(ws.href);
  }
  return { list, dropped };
}

/** Fragt einen Server, ob er eine Kartenkammer ist. Gibt seine Angaben zurück oder null. */
export async function ask(ws, wait = WAIT) {
  try {
    const r = await fetch(new URL('health', webAddress(ws)), { cache: 'no-store', signal: AbortSignal.timeout(wait) });
    const m = r.ok && await r.json(); return m && m.ok === true && typeof m.version === 'string' ? m : null;
  } catch { return null; }
}

/**
 * Sucht den Server zu einer Eingabe → { url, info } oder { error, guess, plain }
 *  error 'address'   keine brauchbare Adresse
 *        'insecure'  ginge nur ohne https, das lässt diese Seite nicht zu
 *        'cert'      Server ist da, sein Zertifikat gilt aber nicht für diese Adresse
 *        'silent'    niemand antwortet
 *  guess  wahrscheinlichste Adresse, falls jemand sie trotzdem speichern will
 *  plain  Adresse zum direkten Öffnen im Browser, wenn die Verbindung von hier aus nicht erlaubt ist
 */
export async function findServer(text, { secureOnly = globalThis.location?.protocol === 'https:', wait = WAIT } = {}) {
  const { list, dropped } = candidates(text, { secureOnly }); const plain = dropped[0] && shown(dropped[0]);
  if (!list.length) return { error: dropped.length ? 'insecure' : 'address', plain };
  const asked = list.map((ws) => ask(ws, wait)); let cert = false;   // alle zugleich, damit es nicht viermal dauert
  for (const [i, ws] of list.entries()) {
    const info = await asked[i]; if (!info) continue;
    if (ws.startsWith('ws:') && info.https) { cert = true; continue; }   // will verschlüsselt sprechen, das hat eben nicht geklappt
    return { url: ws, info };
  }
  return { error: cert ? 'cert' : 'silent', guess: list[0], plain };
}
