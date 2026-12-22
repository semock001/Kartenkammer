#!/usr/bin/env node
/*
 * Lasttest: startet einen eigenen Server mit leerer Datenbank und lässt viele
 * Tische gleichzeitig spielen. An jedem Tisch sitzt ein Client, der Rest ist KI.
 *
 *   node server/lasttest.mjs [--tische 40] [--sekunden 30] [--spiel skat] [--stufe 2]
 */
import { fork } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const ms = (x) => `${x.toFixed(1)} ms`;

if (args.includes('--server')) await runServer(); else await runClients();

/* Der Server in einem eigenen Prozess, damit die Messung nicht die Clients mitzählt. */
async function runServer() {
  const { startServer } = await import('./index.js');
  const open = { size: 1e9, perMinute: 1e9 };
  const app = await startServer({
    port: 0, host: '127.0.0.1', dataDir: args[args.indexOf('--daten') + 1], log: (t) => console.log(`  Server: ${t}`),
    limits: { messageIp: open, hello: open, newPlayer: open, createIp: open, connectionsPerIp: 1e6 },
  });
  const delay = monitorEventLoopDelay({ resolution: 5 });
  delay.enable();
  let cpu = process.cpuUsage();
  let since = performance.now();
  process.on('message', async (what) => {
    if (what === 'reset') { delay.reset(); cpu = process.cpuUsage(); since = performance.now(); Object.assign(app.pool.stats, { moves: 0, timeouts: 0, eased: 0, waited: 0, longestWait: 0 }); }
    if (what === 'stats') {
      const used = process.cpuUsage(cpu);
      process.send({
        stats: app.pool.stats, threads: app.pool.workers.size, lobbies: app.hub.lobbies.size, rss: process.memoryUsage().rss / 1048576,
        cpu: (used.user + used.system) / 1000 / (performance.now() - since), p50: Math.max(0, delay.percentile(50) / 1e6 - 5), p99: Math.max(0, delay.percentile(99) / 1e6 - 5),
      });
    }
    if (what === 'stop') { await app.close(); process.exit(0); }
  });
  process.send({ port: app.port });
}

async function runClients() {
  const tables = Number(option('tische', 40));
  const seconds = Number(option('sekunden', 30));
  const game = option('spiel', 'skat');
  const level = Number(option('stufe', 2));
  const dataDir = mkdtempSync(path.join(tmpdir(), 'kk-last-'));
  const child = fork(fileURLToPath(import.meta.url), ['--server', '--daten', dataDir]);
  const next = () => new Promise((resolve) => { child.once('message', resolve); });
  const { port } = await next();

  let measuring = false;
  const replies = [];
  const pauses = [];
  let messages = 0;
  let bytes = 0;
  let matches = 0;
  const errors = new Map();

  const client = (i) => new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    let asked = 0;
    let turnedAi = 0;
    const send = (msg) => ws.send(JSON.stringify(msg));
    ws.on('open', () => send({ t: 'hello', proto: 1, name: `Tester ${i}`, country: 'DE', lang: 'de' }));
    ws.on('message', (data) => {
      const m = JSON.parse(data);
      const now = performance.now();
      if (measuring) { messages += 1; bytes += data.length; }
      if (m.t === 'welcome') { send({ t: 'lobby.create', game, listed: false }); return; }
      if (m.t === 'lobby' && m.lobby.state === 'open' && !m.lobby.seats.some((s) => s.kind === 'ai')) {
        m.lobby.seats.forEach((s, seat) => { if (s.kind === 'open') send({ t: 'lobby.seat', seat, to: 'ai', level }); });
        send({ t: 'lobby.start' });
        resolve(ws);
        return;
      }
      if (m.t === 'match') { matches += 1; setTimeout(() => { if (ws.readyState === 1) { send({ t: 'rematch' }); send({ t: 'lobby.start' }); } }, 500); return; }
      if (m.t === 'error') { errors.set(m.code, (errors.get(m.code) || 0) + 1); resolve(ws); return; }
      if (m.t !== 'game') return;
      if (asked && measuring) replies.push(now - asked);
      asked = 0;
      if (turnedAi && measuring) pauses.push(now - turnedAi);
      turnedAi = m.view.turns.length && !m.view.turns.includes(m.seat) && !m.legal.length ? now : 0;
      if (m.view.result) { if (!m.view.table.over) setTimeout(() => send({ t: 'ready' }), 1500); return; }
      if (!m.legal.length || !m.view.turns.includes(m.seat)) return;
      setTimeout(() => { // ein flotter Mensch: 0,5 bis 2 Sekunden je Zug
        asked = performance.now();
        send({ t: 'act', seq: m.seq, action: m.legal[Math.floor(Math.random() * m.legal.length)].id });
      }, 500 + Math.random() * 1500);
    });
    ws.on('error', (e) => { errors.set(e.message, 1); resolve(null); });
  });

  console.log(`${tables} Tische ${game} mit KI-Stufe ${level}, ${seconds} Sekunden, ${availableParallelism()} Kerne`);
  const sockets = await Promise.all(Array.from({ length: tables }, (_, i) => client(i)));
  await new Promise((r) => { setTimeout(r, 3000); });
  child.send('reset');
  measuring = true;
  await new Promise((r) => { setTimeout(r, seconds * 1000); });
  measuring = false;
  const statsAt = next();
  child.send('stats');
  const s = await statsAt;

  const rank = (list, p) => list.sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))] ?? 0;
  console.log(`Tische am Ende:                ${s.lobbies}`);
  console.log(`Antwort auf eigenen Zug:       Median ${ms(rank(replies, 0.5))}, 99 % unter ${ms(rank(replies, 0.99))} (${replies.length} Züge)`);
  console.log(`KI-Zug aus Sicht der Spieler:  Median ${ms(rank(pauses, 0.5))}, 99 % unter ${ms(rank(pauses, 0.99))} (davon 750 ms gewollte Pause)`);
  console.log(`KI-Züge:                       ${(s.stats.moves / seconds).toFixed(1)} je Sekunde auf ${s.threads} Thread(s), Wartezeit im Schnitt ${ms(s.stats.waited / Math.max(1, s.stats.moves))}, längstens ${ms(s.stats.longestWait)}`);
  console.log(`Abbrüche, vereinfachte Züge:   ${s.stats.timeouts}, ${s.stats.eased}`);
  console.log(`Verzögerung im Haupt-Thread:   Median ${ms(s.p50)}, 99 % unter ${ms(s.p99)}`);
  console.log(`Nachrichten an Clients:        ${(messages / seconds).toFixed(0)} je Sekunde, im Schnitt ${(bytes / Math.max(1, messages) / 1024).toFixed(1)} KB`);
  console.log(`Prozessor, Arbeitsspeicher:    ${(s.cpu * 100).toFixed(0)} % eines Kerns, ${s.rss.toFixed(0)} MB`);
  console.log(`Fertige Partien, Fehler:       ${matches}, ${errors.size ? JSON.stringify(Object.fromEntries(errors)) : 'keine'}`);

  sockets.forEach((ws) => ws?.close());
  child.send('stop');
  await new Promise((r) => { child.once('exit', r); });
  rmSync(dataDir, { recursive: true, force: true });
  process.exit(s.lobbies === tables && !errors.size ? 0 : 1);
}
