/* HTTPS auf demselben Port: kommt später dazu, wird erneuert, http wird umgeleitet, ein kaputtes Zertifikat hält nichts auf. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { startServer } from '../index.js';

const dir = mkdtempSync(path.join(tmpdir(), 'kk-tls-'));
let openssl = true; try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); } catch { openssl = false; }
const make = (name) => { execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '90', '-subj', `/CN=${name}`, '-addext', `subjectAltName=DNS:${name}`, '-keyout', path.join(dir, `${name}.key`), '-out', path.join(dir, `${name}.crt`)], { stdio: 'ignore' }); };
const get = (lib, port, url, options = {}) => new Promise((resolve, reject) => { const q = lib.get({ host: '127.0.0.1', port, path: url, rejectUnauthorized: false, agent: false, ...options }, (r) => { let text = ''; const names = r.socket.getPeerCertificate?.()?.subjectaltname; r.on('data', (d) => { text += d; }).on('end', () => resolve({ status: r.statusCode, headers: r.headers, text, names })); }); q.on('error', reject); });
const wsOpens = (url, options) => new Promise((resolve) => { const w = new WebSocket(url, { rejectUnauthorized: false, ...options }); w.on('open', () => { w.close(); resolve(true); }); w.on('error', (e) => resolve(e.message)); });
const until = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((r) => { setTimeout(r, 50); }); } assert.fail('dauert zu lange'); };

test('HTTPS auf demselben Port', { skip: !openssl && 'openssl fehlt' }, async () => {
  make('eins.example'); make('zwei.example'); const data = path.join(dir, 'daten'); mkdirSync(path.join(data, 'tls'), { recursive: true }); const logs = [];
  const put = (cert, key) => { copyFileSync(path.join(dir, `${key}.key`), path.join(data, 'tls', 'privkey.pem')); copyFileSync(path.join(dir, `${cert}.crt`), path.join(data, 'tls', 'fullchain.pem')); };
  const app = await startServer({ port: 0, host: '127.0.0.1', dataDir: data, lookForCert: 60, log: (t) => logs.push(t) });
  try {
    const { port } = app;
    assert.equal((await get(http, port, '/')).status, 200, 'ohne Zertifikat wie bisher'); assert.equal(await wsOpens(`ws://127.0.0.1:${port}/ws`), true);
    await assert.rejects(get(https, port, '/health'), 'ohne Zertifikat kein HTTPS, aber auch kein Hänger');

    put('eins.example', 'eins.example'); await until(() => app.server.secure);   // ohne Neustart
    const page = await get(https, port, '/health'); assert.equal(page.status, 200); assert.equal(JSON.parse(page.text).https, true); assert.match(page.names, /eins\.example/);
    assert.equal(await wsOpens(`wss://127.0.0.1:${port}/ws`), true); assert.ok(logs.some((l) => /HTTPS ist an für eins\.example/.test(l)));
    const old = await get(http, port, '/app/main.js?x=1', { headers: { Host: `eins.example:${port}` } }); assert.equal(old.status, 308); assert.equal(old.headers.location, `https://eins.example:${port}/app/main.js?x=1`);
    assert.equal((await get(http, port, '/', { headers: { Host: 'böse"><x' .replace('ö', 'o') } })).status, 400);
    assert.equal((await get(http, port, '/health')).status, 200, 'das Lebenszeichen bleibt ohne Verschlüsselung erreichbar');
    assert.match(await wsOpens(`ws://127.0.0.1:${port}/ws`), /426/);

    put('zwei.example', 'zwei.example'); await until(async () => /zwei\.example/.test((await get(https, port, '/health')).names));   // erneuert
    put('eins.example', 'zwei.example'); await until(() => logs.some((l) => /gehören nicht zusammen/.test(l))); assert.match((await get(https, port, '/health')).names, /zwei\.example/, 'das alte gilt weiter');
    writeFileSync(path.join(data, 'tls', 'fullchain.pem'), 'Unsinn'); await new Promise((r) => { setTimeout(r, 200); }); assert.equal((await get(https, port, '/health')).status, 200);
    assert.ok(logs.filter((l) => /gehören nicht zusammen/.test(l)).length === 1, 'nicht jede Minute dieselbe Klage');

    const mute = net.connect(port, '127.0.0.1'); await new Promise((r) => { mute.on('connect', r); }); mute.write(Buffer.from([22, 3, 1, 0, 2, 9, 9])); mute.on('error', () => {}); assert.equal((await get(https, port, '/health')).status, 200, 'Müll auf der Leitung stört niemanden'); mute.destroy();
  } finally { await app.close(); }
});

test('Hinter einem Proxy bleibt es innen unverschlüsselt', { skip: !openssl && 'openssl fehlt' }, async () => {
  const app = await startServer({ port: 0, host: '127.0.0.1', dataDir: path.join(dir, 'proxy'), certFile: path.join(dir, 'eins.example.crt'), keyFile: path.join(dir, 'eins.example.key'), trustProxy: 1, log: () => {} });
  try { assert.equal((await get(http, app.port, '/')).status, 200); assert.equal(await wsOpens(`ws://127.0.0.1:${app.port}/ws`), true); assert.equal((await get(https, app.port, '/')).status, 200); } finally { await app.close(); }
});
