/* Hilfen für die Server-Tests: vorspulbare Uhr, Verbindung im Speicher, fertiger Hub. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hub } from '../hub.js';
import { loadPacks } from '../packs.js';
import { RamStore } from '../store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');
export const TEST_PACKS = path.join(HERE, 'pakete');
export const packs = await loadPacks({ dir: path.join(ROOT, 'packs'), extra: TEST_PACKS });

/** Angehaltene Uhr: advance(ms) spult vor und führt fällige Wecker aus. */
export class FakeClock {
  constructor(start = Date.UTC(2026, 0, 15, 12)) {
    this.time = start;
    this.timers = new Set();
    this.setTimeout = (fn, ms) => { const t = { at: this.time + Math.max(0, ms || 0), fn }; this.timers.add(t); return t; };
    this.clearTimeout = (timer) => { this.timers.delete(timer); };
    this.now = () => this.time;
  }

  /** Springt vor, als hätte der Rechner geschlafen: Was fällig wurde, klingelt danach einmal. Tage in Schritten von Sekunden dauern sonst lange. */
  jump(ms) { this.time += ms; }

  /** Lässt alle schon angestoßenen Zusagen (Promises) fertig werden. */
  async settle() { for (let i = 0; i < 4; i++) await new Promise((r) => { setImmediate(r); }); }

  async advance(ms) {
    const target = this.time + ms;
    await this.settle();
    for (;;) {
      let next = null;
      for (const t of this.timers) if (t.at <= target && (!next || t.at < next.at)) next = t;
      if (!next) break;
      this.timers.delete(next);
      this.time = Math.max(this.time, next.at);
      next.fn();
      await this.settle();
    }
    this.time = target;
  }
}

/** KI für Tests: nimmt sofort die erste erlaubte Aktion (null = Ersatzzug des Tisches). */
const quickThink = async () => null;

export function makeHub(cfg = {}) {
  const clock = new FakeClock();
  const store = cfg.store || new RamStore();
  const logs = [];
  const hub = new Hub({ store, packs, phrases: ['hallo', 'gut-gespielt'], think: quickThink, clock, log: (t) => logs.push(t), version: '1.0.0', ...cfg });
  return { hub, clock, store, logs };
}

/** Spieler am Hub. Merkt sich jede Nachricht als rohen Text, so wie sie über die Leitung ginge. */
export class Client {
  constructor(hub, clock, ipKey = 'ip') {
    this.clock = clock;
    this.raw = [];
    this.closed = null;
    this.link = hub.connect({ send: (m) => { this.raw.push(JSON.stringify(m)); this.onSend?.(this.raw.at(-1)); }, close: (code) => { this.closed = code; } }, { ipKey });
    this.rid = 0;
  }

  get all() { return this.raw.map((r) => JSON.parse(r)); }
  last(type) { return this.all.findLast((m) => m.t === type); }
  get lobby() { return this.last('lobby')?.lobby; }
  get game() { return this.last('game'); }

  /** Schickt eine Anfrage und liefert die Antwort mit derselben rid. */
  async ask(t, data = {}) {
    const rid = ++this.rid;
    this.link.receive(JSON.stringify({ t, rid, ...data }));
    for (let i = 0; i < 40; i++) {
      await this.clock.settle();
      const answer = this.all.find((m) => m.rid === rid);
      if (answer) return answer;
      await new Promise((r) => { setTimeout(r, 5); }); // scrypt rechnet in einem echten Thread
    }
    return null;
  }

  async hello(name, extra = {}) {
    const w = await this.ask('hello', { proto: 1, name, country: 'DE', avatar: 'fuchs', lang: 'de', ...extra });
    if (w?.t === 'welcome') { this.id = w.you.id; this.token = w.token; }
    return w;
  }

  drop() { this.link.closed(); }
}

export async function join(hub, clock, name, extra, ipKey) {
  const c = new Client(hub, clock, ipKey);
  const w = await c.hello(name, extra);
  if (w?.t !== 'welcome') throw new Error(`hello: ${JSON.stringify(w)}`);
  return c;
}

/** Spielt für die genannten Menschen zufällig weiter, bis die Partie vorbei ist. */
export async function playOut(clock, clients, limit = 2000) {
  for (let i = 0; i < limit; i++) {
    const open = clients.filter((c) => c.lobby?.state === 'playing');
    if (!open.length) return;
    let moved = false;
    for (const c of open) {
      const g = c.game;
      if (g.view.result && !g.view.table.over) { await c.ask('ready'); moved = true; } else if (g.legal.length && g.view.turns.includes(g.seat)) {
        await c.ask('act', { seq: g.seq, action: g.legal[0].id });
        moved = true;
      }
    }
    await clock.advance(moved ? 50 : 400);
  }
  throw new Error('Die Partie endet nicht.');
}

/** Für Tests mit vielen Leuten hinter einer Adresse. */
export const NO_BRAKES = Object.fromEntries(['message', 'messageIp', 'hello', 'newPlayer', 'profile', 'create', 'createIp', 'tournament', 'look', 'circle', 'circleNew', 'circleNewIp', 'secret', 'secretIp'].map((name) => [name, { size: 1e6, perMinute: 1e6 }]));

/** Spielt von allein: antwortet auf jeden Stand mit irgendeinem erlaubten Zug. Merkt sich vom Spiel nur den letzten Stand, das spart viel Zeit. */
export function robot(c, rng = Math.random) {
  const { conn } = c.link;
  const keep = conn.send;
  c.idle = false;   // true: sitzt nur da
  conn.send = (m) => {
    if (m.t !== 'game') { keep(m); return; }
    c.latest = m;
    if (c.idle) return;
    setImmediate(() => {
      if (m.view.result && !m.view.table.over) c.link.receive({ t: 'ready' });
      else if (m.legal.length && m.view.turns.includes(m.seat)) c.link.receive({ t: 'act', seq: m.seq, action: m.legal[Math.floor(rng() * m.legal.length)].id });
    });
  };
  return c;
}
