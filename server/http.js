/*
 * Liefert die App als statische Dateien aus. Es gilt eine Positivliste: Was
 * hier nicht steht, gibt es nicht (vor allem server/ mit der Datenbank).
 */
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';

const FOLDERS = new Set(['app', 'core', 'packs', 'sprachen', 'catalog', 'assets', 'docs', 'examples']);
const FILES = /^(index\.html|sw\.js|precache\.json|manifest\.webmanifest|favicon\.ico|(LICEN[SC]E|LIZENZ|NOTICE|COPYING)[A-Za-z0-9_-]*(\.(md|txt))?)$/;

const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', webmanifest: 'application/manifest+json; charset=utf-8',
  md: 'text/markdown; charset=utf-8', txt: 'text/plain; charset=utf-8', svg: 'image/svg+xml; charset=utf-8',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4',
  wasm: 'application/wasm', zip: 'application/zip',
};
const MEDIA = /^(image|font|audio)\//;

/** Zerlegt eine Adresse in sichere Pfadteile oder liefert null. */
export function safeParts(url) {
  let pathname;
  try { pathname = decodeURIComponent(url.split(/[?#]/, 1)[0]); } catch { return null; }
  if (!pathname.startsWith('/') || /[\0\\:]/.test(pathname)) return null;
  if (pathname === '/') return ['index.html'];
  const parts = pathname.slice(1).split('/');
  // Keine leeren Teile, keine Punktdateien und damit auch kein "." und ".."
  if (parts.some((p) => p === '' || p.startsWith('.') || p === 'node_modules')) return null;
  return parts;
}

/**
 * @param {object} cfg
 *  root     Projektordner
 *  folders  Map id → Ordner: eigene Pakete des Betreibers unter /packs/extra/<id>/
 *  virtual  Map Adresse → async () => Text | null: ersetzt eine Datei
 */
export function createStatic({ root, folders = new Map(), virtual = new Map() }) {
  /** Datei zur Adresse. Verknüpfungen (Symlinks) dürfen nicht aus dem Ordner hinausführen. */
  async function locate(url) {
    const parts = safeParts(url);
    if (!parts) return null;
    let base = root;
    let rest = parts;
    if (parts[0] === 'packs' && parts[1] === 'extra' && folders.has(parts[2])) { base = folders.get(parts[2]); rest = parts.slice(3); }
    else if (parts.length === 1 ? !FILES.test(parts[0]) : !FOLDERS.has(parts[0])) return null;
    if (!rest.length) return null;
    try {
      const home = await realpath(base);
      const file = await realpath(path.join(home, ...rest));
      if (!file.startsWith(home + path.sep)) return null;
      const info = await stat(file);
      return info.isFile() ? { file, info } : null;
    } catch { return null; }
  }

  return async function serve(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, HEAD', 'Access-Control-Max-Age': '86400' }).end(); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': TYPES.txt }).end('Nur GET ist erlaubt.\n'); return; }
    const text = await virtual.get(req.url.split('?')[0])?.();
    if (text != null) {
      res.writeHead(200, { 'Content-Type': TYPES.json, 'Cache-Control': 'no-cache', 'Content-Length': Buffer.byteLength(text) }).end(req.method === 'HEAD' ? undefined : text);
      return;
    }
    const found = await locate(req.url);
    if (!found) { res.writeHead(404, { 'Content-Type': TYPES.txt }).end('Nicht gefunden.\n'); return; }

    const { file, info } = found;
    const type = TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
    const etag = `W/"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Content-Type', type);
    if (type.startsWith('text/html')) { res.setHeader('Content-Security-Policy', "frame-ancestors 'self'"); res.setHeader('X-Frame-Options', 'SAMEORIGIN'); } // nicht in fremde Seiten einbetten
    // Code und Texte fragt der Browser jedes Mal nach (meist nur „304 unverändert“), damit Updates sofort ankommen.
    res.setHeader('Cache-Control', MEDIA.test(type) ? 'public, max-age=3600' : 'no-cache');
    res.setHeader('Accept-Ranges', 'bytes');
    if (req.headers['if-none-match']?.split(/,\s*/).includes(etag)) { res.writeHead(304).end(); return; }

    let start = 0;
    let end = info.size - 1;
    let status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); // Safari braucht das für Klänge
    if (range && (range[1] || range[2]) && info.size) {
      if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); } else start = Math.max(0, info.size - Number(range[2]));
      if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end(); return; }
      status = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${info.size}`);
    }
    res.writeHead(status, { 'Content-Length': info.size ? end - start + 1 : 0 });
    if (req.method === 'HEAD' || !info.size) { res.end(); return; }
    const stream = createReadStream(file, { start, end });
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  };
}
