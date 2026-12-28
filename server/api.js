/*
 * Turniere und Tischrunden zum Ansehen ohne App, z. B. für die eigene
 * Vereinsseite. Nur lesen, nur Öffentliches, dieselben Felder wie im Protokoll.
 *
 *   GET /api/turniere[?spiel=skat][&vergangen=1]   { list: [Info] }
 *   GET /api/turniere/<id>                         { tournament }
 *   GET /api/tischrunden[?spiel=skat]              { list: [CInfo] }
 *   GET /api/tischrunden/<id>                      { circle }
 */
const JSON_TYPE = 'application/json; charset=utf-8';

/**
 * @param {object} cfg
 *  tournaments, circles   die Module aus turniere.js und tischrunden.js
 *  origins   erlaubte Seiten (KK_ORIGINS) oder null für alle
 *  allow     (req) => bool, Bremse je Adresse
 */
export function createApi({ tournaments, circles, origins = null, allow = () => true }) {
  async function find(url) {
    const { pathname, searchParams } = new URL(url, 'http://x');
    const [, , kind, id, more] = pathname.split('/');
    const game = (searchParams.get('spiel') || '').slice(0, 40) || null;
    if (more !== undefined || (id !== undefined && !/^[\w-]{1,80}$/.test(id))) return null;
    if (kind === 'turniere') {
      if (id === undefined) return { list: await tournaments.publicList(game, searchParams.get('vergangen') === '1') };
      const tournament = await tournaments.publicView(id);
      return tournament && { tournament };
    }
    if (kind === 'tischrunden') {
      if (id === undefined) return { list: await circles.publicList(game) };
      const circle = await circles.publicView(id);
      return circle && { circle };
    }
    return null;
  }

  return async function serve(req, res) {
    const answer = (status, body, headers = {}) => {
      const text = body === undefined ? '' : JSON.stringify(body);
      res.writeHead(status, { ...(text ? { 'Content-Type': JSON_TYPE } : {}), 'Content-Length': Buffer.byteLength(text), 'Cache-Control': 'no-store', ...headers }).end(req.method === 'HEAD' ? undefined : text);
    };
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!origins) res.setHeader('Access-Control-Allow-Origin', '*');
    else {
      res.setHeader('Vary', 'Origin');
      if (origins.includes(req.headers.origin)) res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    }
    if (req.method === 'OPTIONS') { answer(204, undefined, { 'Access-Control-Allow-Methods': 'GET, HEAD', 'Access-Control-Max-Age': '86400' }); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { answer(405, { error: 'method' }, { Allow: 'GET, HEAD' }); return; }
    if (!allow(req)) { answer(429, { error: 'rate' }, { 'Retry-After': '30' }); return; }
    let found = null;
    try { found = await find(req.url); } catch (error) { if (!(error instanceof TypeError && error.code === 'ERR_INVALID_URL')) throw error; }
    if (found) answer(200, found, { 'Cache-Control': 'max-age=15' }); else answer(404, { error: 'not-found' });
  };
}
