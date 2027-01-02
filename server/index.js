#!/usr/bin/env node
/*
 * Kartenkammer-Server: App ausliefern und Online-Tische führen.
 *
 *   npm install && npm start          → http://localhost:8787
 *
 * Einstellungen über Umgebungsvariablen (Anleitung: docs/SERVER.md):
 *   PORT            Port, Standard 8787
 *   HOST            Netzwerkadresse, Standard alle
 *   KK_DATA         Ordner der Datenbank, Standard server/data
 *   KK_PACKS        Ordner mit eigenen Paketen (optional)
 *   KK_NAME         Name des Servers in der App
 *   KK_ORIGINS      erlaubte Seiten für /ws, durch Komma getrennt, Standard alle
 *   KK_TRUST_PROXY  1, wenn ein Reverse Proxy (Caddy, Cloudflare) davorsteht
 *   KK_CERT, KK_KEY Zertifikat und Schlüssel für HTTPS auf demselben Port, Standard tls/fullchain.pem und tls/privkey.pem
 *                   im Ordner der Datenbank. Fehlen sie, läuft der Server ohne HTTPS
 *   KK_TURNIERE     Datei mit den Zeitplänen der Turniere, Standard turniere.json im Ordner der Datenbank
 */
import { existsSync } from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { isIPv6 } from 'node:net';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { createApi } from './api.js';
import { Hub, MAX_MESSAGE } from './hub.js';
import { createStatic } from './http.js';
import { DEFAULT_LIMITS } from './limits.js';
import { loadPacks, loadPhrases, mergedIndex } from './packs.js';
import { SqliteStore } from './store.js';
import { ThinkPool } from './think-pool.js';
import { createDoor } from './tls.js';
import { Kontakt } from './kontakt.js';
import { Saal, loadBlocks } from './saal.js';
import { readSilenced } from './sperre.js';
import { Circles } from './tischrunden.js';
import { Tournaments } from './turniere.js';
import { APP_DATE } from '../app/config.js';
import { STAND } from '../app/stand.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HEARTBEAT = 25000;
const MAX_BUFFER = 1024 * 1024; // so viel darf sich für eine langsame Verbindung stauen

/** Liest die Zeitpläne der Turniere. Fehlt die Datei, gibt es keine Turniere. */
export const readPlans = (file) => async () => {
  try {
    const { mtimeMs, size } = await stat(file);
    if (size > 1024 * 1024) throw new Error(`${file} ist zu groß.`);
    return { stamp: `${mtimeMs} ${size}`, text: await readFile(file, 'utf8') };
  } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
};

/** Startet alles und liefert { port, hub, pool, store, tournaments, circles, close() }. */
export async function startServer({
  port = 8787, host, root = ROOT, dataDir = path.join(ROOT, 'server', 'data'), packsDir, name = 'Kartenkammer',
  origins = null, trustProxy = 0, plansFile = path.join(dataDir, 'turniere.json'),
  certFile = path.join(dataDir, 'tls', 'fullchain.pem'), keyFile = path.join(dataDir, 'tls', 'privkey.pem'), lookForCert, store, limits, times, pace, log = (text) => console.log(`${new Date().toISOString()}  ${text}`),
} = {}) {
  const { version } = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
  const packs = await loadPacks({ dir: path.join(root, 'packs'), extra: packsDir, log });
  if (!packs.games.size) log('Achtung: Kein einziges Spiel geladen. Online-Tische sind so nicht möglich.');
  const phrases = await loadPhrases(path.join(root, 'catalog', 'phrases.json'));
  store ||= await SqliteStore.open(path.join(dataDir, 'kartenkammer.db'));
  const pool = new ThinkPool({ log });
  const max = { ...DEFAULT_LIMITS, ...limits };
  const hub = new Hub({ store, packs, phrases, think: (job) => pool.think(job), name, version, log, limits, times, pace });
  const tournaments = new Tournaments({ hub, read: readPlans(plansFile) });
  const circles = new Circles({ hub });
  const saal = new Saal({ hub, blocks: await loadBlocks(path.join(root, 'catalog', 'bausteine.json')), silenced: readSilenced(path.join(dataDir, 'chatsperre.json')) });
  hub.use(tournaments); hub.use(circles); hub.use(saal);
  try { await tournaments.start(); } catch (error) { log(`Die Turniere konnten nicht starten, alles andere läuft: ${error.stack}`); }
  const serveFile = createStatic({
    root, folders: packs.folders,
    virtual: new Map([['/packs/index.json', () => mergedIndex(path.join(root, 'packs'), packs.own)]]),
  });

  /* Adressen bleiben im Arbeitsspeicher und nur als Prüfsumme mit wechselndem Schlüssel. */
  const salt = randomBytes(32);
  let hinted = false;
  const ipKey = (req) => {
    let ip = req.socket.remoteAddress || '';
    const forwarded = req.headers['x-forwarded-for'];
    if (forwarded && trustProxy) ip = String(forwarded).split(',').map((x) => x.trim()).at(-trustProxy) || ip;
    else if (forwarded && !hinted) { hinted = true; log('Hinweis: Anfragen kommen über einen Proxy. Mit KK_TRUST_PROXY=1 gelten die Ratengrenzen je Besucher statt für alle zusammen.'); }
    ip = ip.replace(/^::ffff:(?=\d+\.)/, '');
    if (isIPv6(ip)) ip = ipv6Network(ip);
    return createHmac('sha256', salt).update(ip).digest('base64url').slice(0, 16);
  };

  const kontakt = new Kontakt({ dataDir, log });
  hub.reported = (r) => kontakt.report(r).catch((error) => log(`Die Meldung ging nicht als E-Mail raus: ${error.message}`));
  const serveApi = createApi({ tournaments, circles, origins, allow: (req) => hub.allow('api', ipKey(req)), kontakt, mayWrite: (req) => hub.allow('contact', ipKey(req)) && hub.allow('contactAll', 'alle') });
  const oops = (req, res, error) => { log(`Fehler bei ${req.method}: ${error.message}`); if (!res.headersSent) res.writeHead(500); res.end(); };
  const isHealth = (req) => req.url.split('?')[0] === '/health';
  const handler = (req, res) => {
    if (req.url.startsWith('/api/')) { serveApi(req, res).catch((error) => oops(req, res, error)); return; }
    if (isHealth(req)) {
      const body = JSON.stringify({ ok: true, version, datum: APP_DATE, stand: STAND, https: server.secure, ...hub.info() });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }).end(req.method === 'HEAD' ? undefined : body);
      return;
    }
    serveFile(req, res).catch((error) => oops(req, res, error));
  };

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
  const perIp = new Map();
  const refuse = (socket, status) => { socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };

  const upgrade = (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    if (req.url.split('?')[0] !== '/ws') { refuse(socket, '404 Not Found'); return; }
    if (origins && !origins.includes(req.headers.origin)) { refuse(socket, '403 Forbidden'); return; }
    const key = ipKey(req);
    if (wss.clients.size >= max.connections || (perIp.get(key) || 0) >= max.connectionsPerIp) { refuse(socket, '503 Service Unavailable'); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      perIp.set(key, (perIp.get(key) || 0) + 1);
      ws.alive = true;
      const link = hub.connect({
        send(msg) {
          if (ws.readyState !== ws.OPEN) return;
          if (ws.bufferedAmount > MAX_BUFFER) { ws.terminate(); return; }
          ws.send(JSON.stringify(msg));
        },
        close: (code, reason) => ws.close(code, reason),
      }, { ipKey: key });
      ws.on('message', (data, binary) => link.receive(binary ? '' : data.toString('utf8')));
      ws.on('pong', () => { ws.alive = true; });
      ws.on('error', () => {}); // z. B. zu große Nachricht: ws schließt die Verbindung selbst
      ws.on('close', () => {
        const n = perIp.get(key) - 1;
        if (n > 0) perIp.set(key, n); else perIp.delete(key);
        link.closed();
      });
    });
  };

  // Ein Proxy davor spricht innen unverschlüsselt, die Lebenszeichen des Containers auch.
  const server = createDoor({ certFile, keyFile, handler, upgrade, allowPlain: (req) => trustProxy > 0 || isHealth(req), log, look: lookForCert });
  await server.check();

  // Tote Verbindungen (Funkloch, zugeklappter Rechner) erkennt nur ein Lebenszeichen.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, HEARTBEAT);
  heartbeat.unref();

  await new Promise((resolve, reject) => {
    server.door.once('error', reject);
    server.door.listen(port, host, resolve);
  });

  let closing;
  const close = () => {
    closing ||= (async () => {
      clearInterval(heartbeat);
      const stopped = new Promise((resolve) => { server.close(resolve); });
      hub.shutdown(); const mailed = kontakt.close();
      server.closeIdleConnections();
      await Promise.race([stopped, new Promise((r) => { setTimeout(r, 2000); })]);
      for (const ws of wss.clients) ws.terminate();
      server.closeAllConnections();
      await pool.close();
      await Promise.race([mailed, new Promise((r) => { setTimeout(r, 2000).unref(); })]);
      await store.close();
    })();
    return closing;
  };
  return { port: server.door.address().port, server, hub, pool, store, packs, version, tournaments, circles, close };
}

/** Bei IPv6 hat ein Anschluss meist ein ganzes /64-Netz. Es zählt als eine Adresse. */
function ipv6Network(ip) {
  const [head, tail] = ip.split('%')[0].split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':');
}

/* ------------------------------------------------- direkt gestartet */

async function main() {
  const { env } = process;
  const log = (text) => console.log(`${new Date().toISOString()}  ${text}`);
  const port = env.PORT ? Number(env.PORT) : 8787;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`PORT=${env.PORT} ist keine gültige Portnummer.`);
  if (env.KK_TURNIERE && !existsSync(env.KK_TURNIERE)) log(`Achtung: Die Datei mit den Zeitplänen (KK_TURNIERE) gibt es nicht: ${path.resolve(env.KK_TURNIERE)}`);
  const app = await startServer({
    port,
    host: env.HOST || undefined,
    dataDir: env.KK_DATA ? path.resolve(env.KK_DATA) : undefined,
    packsDir: env.KK_PACKS ? path.resolve(env.KK_PACKS) : undefined,
    name: env.KK_NAME || undefined,
    plansFile: env.KK_TURNIERE ? path.resolve(env.KK_TURNIERE) : undefined,
    origins: env.KK_ORIGINS && env.KK_ORIGINS.trim() !== '*' ? env.KK_ORIGINS.split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean) : null,
    certFile: env.KK_CERT ? path.resolve(env.KK_CERT) : undefined,
    keyFile: env.KK_KEY ? path.resolve(env.KK_KEY) : undefined,
    trustProxy: /^\d+$/.test(env.KK_TRUST_PROXY || '') ? Number(env.KK_TRUST_PROXY) : env.KK_TRUST_PROXY ? 1 : 0,
    log,
  });
  log(`Kartenkammer ${app.version} läuft. Spiele: ${[...app.packs.games.keys()].join(', ') || 'keine'}`);
  if (!!env.KK_CERT !== !!env.KK_KEY) log('Achtung: Für HTTPS braucht es beides, KK_CERT und KK_KEY.');
  const scheme = app.server.secure ? 'https' : 'http';
  log(`Im Browser öffnen: ${scheme}://${app.server.names.find((n) => !n.startsWith('*')) || 'localhost'}:${app.port}`);
  if (!env.HOST && !existsSync('/.dockerenv')) for (const list of Object.values(networkInterfaces())) for (const a of list) if (a.family === 'IPv4' && !a.internal) log(`Im selben Netz:    ${scheme}://${a.address}:${app.port}`);

  const stop = async (reason, code) => {
    log(`${reason}. Server fährt herunter.`);
    setTimeout(() => process.exit(code), 8000).unref();
    await app.close();
    process.exit(code);
  };
  process.on('SIGTERM', () => stop('SIGTERM', 0));
  process.on('SIGINT', () => stop('Strg+C', 0));
  process.on('unhandledRejection', (error) => log(`Fehler: ${error?.stack || error}`));
  process.on('uncaughtException', (error) => { log(`Schwerer Fehler: ${error.stack}`); stop('Neustart nötig', 1); });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((error) => {
    console.error(error.code === 'EADDRINUSE' ? `Der Port ist schon belegt. Läuft der Server bereits? Anderer Port: PORT=8788 npm start` : `Start nicht möglich: ${error.message}`);
    process.exit(1);
  });
}
