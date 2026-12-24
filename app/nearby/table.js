/*
 * Ein Tisch am selben Ort. Für die Oberfläche sieht er aus wie ein Tisch auf dem Spielserver:
 * dieselben Methoden und Ereignisse wie SelfhostBackend, nur kommt die Leitung aus dem Bluetooth.
 */
import { SelfhostBackend } from '../net/selfhost.js';
import * as packs from '../packs.js';
import { APP_VERSION } from '../config.js';
import { bridge, gameMark } from './bridge.js';

const abs = (path) => new URL(path, document.baseURI).href;
const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Was der Prozess des Gastgebers über Spiel und Gegner wissen muss. */
function luggage(gameId) {
  const p = packs.game(gameId); const url = (pack, file) => abs(packs.fileUrl(pack, file));
  return {
    pack: { id: p.id, manifest: p.manifest, gameFile: url(p, p.manifest.entry), brainFile: p.manifest.ai ? url(p, p.manifest.ai) : null },
    characters: packs.characters().filter((c) => !c.imported).map((c) => ({ id: c.id, pack: c.pack, name: c.name, level: c.level, games: packs.pack(c.pack).manifest.games || ['*'], brainFile: c.hasBrain ? url(packs.pack(c.pack), packs.pack(c.pack).manifest.entry) : null })),
    phrases: packs.phrases.map((x) => x.id), version: APP_VERSION,
  };
}

/** Gastgeber: Der Tisch läuft auf diesem Handy. */
export class HostTable extends SelfhostBackend {
  constructor(gameId) {
    super(async () => 'nearby:host', { nearby: true, dial: () => this.#ownLine() });
    this.host = true; this.gameId = gameId; this.table = hex(4); this.guests = new Map(); this.shown = ''; this.offered = null; this.blocked = null; this.nextId = 1;
    this.worker = new Worker(abs('app/nearby/host-worker.js'), { type: 'module' });
    this.worker.onmessage = ({ data }) => this.#work(data);
    this.worker.onerror = (e) => { console.error('Gastgeber:', e.message); this.bootFail(new Error(e.message || 'Worker')); };
    this.booted = new Promise((ok, fail) => { this.bootDone = ok; this.bootFail = fail; });
    this.worker.postMessage({ t: 'boot', ...luggage(gameId) });
    this.offs = [bridge.on('joined', (line) => this.#welcome(line)), this.on('lobby', () => this.#sign())];
  }

  #work(m) {
    if (m.t === 'ready') this.bootDone();
    else if (m.t === 'send') { const l = this.guests.get(m.c); if (l) l.deliver(m.d); }
    else if (m.t === 'close') this.guests.get(m.c)?.hang();
    else if (m.t === 'ended') this.ended?.();
    else if (m.t === 'crash') this.bootFail(new Error(m.text));
  }
  /** Die eigene Leitung bleibt im Handy, sonst ist alles wie bei den Gästen. */
  #ownLine() {
    const c = this.nextId++; const { worker } = this;
    const line = { readyState: 0, send: (text) => worker.postMessage({ t: 'data', c, d: text }), close: () => { if (line.readyState < 3) { line.readyState = 3; worker.postMessage({ t: 'closed', c }); this.guests.delete(c); } } };
    this.guests.set(c, { deliver: (d) => { if (line.readyState === 1) line.onmessage?.({ data: d }); }, hang: () => { line.close(); line.onclose?.({ code: 1000 }); } });
    this.booted.then(() => { worker.postMessage({ t: 'open', c }); line.readyState = 1; line.onopen?.(); }, () => line.onerror?.({}));
    return line;
  }
  #welcome(line) {
    const c = this.nextId++; const { worker } = this;
    line.onmessage = (e) => worker.postMessage({ t: 'data', c, d: e.data });
    line.onclose = () => { this.guests.delete(c); worker.postMessage({ t: 'closed', c }); };
    this.guests.set(c, { deliver: (d) => line.send(d), hang: () => line.close() });
    worker.postMessage({ t: 'open', c });
  }

  /** Das Schild, das die anderen beim Suchen sehen. Neu gefunkt wird nur, wenn sich etwas ändert. */
  async #sign() {
    const l = this.lobby; if (!l || this.over) return;
    const seats = l.seats.length; const taken = l.state === 'open' ? l.seats.filter((s) => s.kind !== 'open').length : seats;   // voll oder läuft: niemand kommt dazu
    const sign = { table: this.table, name: l.name, game: gameMark(l.game), seats, taken }; const key = JSON.stringify(sign);
    if (key === this.shown) return; this.shown = key;
    const r = this.blocked || await bridge.offer(sign);
    if (key === this.shown) { this.offered = r; if (!r.ok) this.shown = ''; this.emit('offered', r); }
  }
  /** Noch einmal versuchen, wenn das Funken nicht geklappt hat. */
  async offerAgain() { await this.allow(); this.shown = ''; await this.#sign(); }
  /** Holt die Erlaubnis zum Funken. Ohne sie steht der Tisch trotzdem, nur sieht ihn niemand. */
  async allow() { const r = await bridge.allow('offer'); this.blocked = r.ok ? null : r; }

  /** Räumt den Tisch ab und sagt allen Bescheid. */
  leaveLobby() { this.lobby = null; this.#end(); }
  async #end() {
    if (this.over) return; this.over = true; for (const off of this.offs) off();
    await Promise.race([new Promise((ok) => { this.ended = ok; this.worker.postMessage({ t: 'end' }); }), new Promise((ok) => { setTimeout(ok, 1000); })]);
    await new Promise((ok) => { setTimeout(ok, 300); });   // dem Abschied Zeit lassen
    for (const g of [...this.guests.values()]) g.hang();
    bridge.tell('unoffer'); this.worker.terminate();
  }
  dispose() { this.#end(); super.dispose(); }
}

const FIND = 20000;   // so lange wird ein bekannter Tisch gesucht

/** Gast: findet den Tisch am Schild wieder, auch wenn das andere Handy inzwischen eine neue Funkadresse hat. */
export class GuestTable extends SelfhostBackend {
  constructor(table, first) {
    super(async () => `nearby:${table}`, { nearby: true, wait: 45000, dial: () => this.#line(table) });
    this.first = first;
  }
  #line(table) {
    const outer = { readyState: 0, send: (text) => outer.inner?.send(text), close: () => { outer.readyState = 3; outer.stop?.(); outer.inner?.close(); } };
    const fail = () => { if (outer.readyState === 0) { outer.readyState = 3; outer.onerror?.({}); } };
    (async () => {
      const id = this.first || await this.#find(table, outer); this.first = null;
      if (!id || outer.readyState) { fail(); return; }
      const line = await bridge.connect(id); outer.inner = line;
      if (outer.readyState) { line.close(); return; }
      line.onopen = () => { outer.readyState = 1; outer.onopen?.(); };
      line.onmessage = (e) => outer.onmessage?.(e);
      line.onerror = fail;
      line.onclose = (e) => { if (outer.readyState === 1) { outer.readyState = 3; outer.onclose?.(e); } };
    })();
    return outer;
  }
  #find(table, outer) {
    return new Promise((resolve) => {
      const done = (id) => { clearTimeout(timer); clearTimeout(again); offs.forEach((f) => f()); outer.stop = null; bridge.search(false); resolve(id); };
      let again; const offs = [
        bridge.on('table', (m) => { if (m.table === table) done(m.id); }),
        bridge.on('searching', (m) => { if (!m.ok) again = setTimeout(() => bridge.search(true), 2500); }),   // Bluetooth ist aus oder startet gerade neu
      ];
      const timer = setTimeout(() => done(null), FIND); outer.stop = () => done(null);
      bridge.search(true);
    });
  }
  leaveLobby() { super.leaveLobby(); this.over = true; }
  /** Erst den Abschied schicken, dann auflegen. */
  dispose() { const { ws } = this; this.wanted = false; super.dispose(false); if (ws) setTimeout(() => ws.close(), 400); }
}
