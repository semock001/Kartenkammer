/*
 * Brücke zur Android-App. Im Browser gibt es sie nicht, dann ist bridge.here false.
 * Welche Nachrichten hin und her gehen, steht in docs/LOKAL.md. Gegenstück: android/…/Bluetooth.java
 */
import { Emitter } from '../dom.js';

const port = globalThis.kkNative;

class Bridge extends Emitter {
  #answers = [];
  constructor() {
    super();
    this.here = !!port; this.info = null; this.lines = new Map();
    if (!port) return;
    port.onmessage = (e) => { try { this.#hear(JSON.parse(e.data)); } catch (error) { console.error(error); } };
    this.ready = this.#ask('hello', { t: 'hello' }).then((m) => { this.info = m; return m; });
  }

  /** "ok", "old" (Android vor 10), "none" (kein Bluetooth LE) */
  get bluetooth() { return this.info?.bluetooth || 'none'; }

  tell(t, data = {}) { port.postMessage(JSON.stringify({ t, ...data })); }
  /** Schickt etwas und wartet auf die nächste Nachricht dieser Art. */
  #ask(reply, msg) { return new Promise((resolve) => { this.#answers.push({ reply, resolve }); port.postMessage(JSON.stringify(msg)); }); }

  #hear(m) {
    const waiting = this.#answers.filter((a) => a.reply === m.t); if (m.t === 'line') waiting.splice(1);   // Verbindungen der Reihe nach, sonst gilt die letzte Antwort für alle
    this.#answers = this.#answers.filter((a) => !waiting.includes(a)); for (const a of waiting) a.resolve(m);
    const line = this.lines.get(m.c);
    if (m.t === 'open') line?.opened();
    else if (m.t === 'data') line?.got(m.d);
    else if (m.t === 'shut') { this.lines.delete(m.c); line?.gone(m.why); }
    else if (m.t === 'joined') { const l = new Line(this, m.c); l.readyState = 1; this.lines.set(m.c, l); this.emit('joined', l); }
    else this.emit(m.t, m);   // table, offered, searching
  }

  /** Rechte und Bluetooth. what: 'offer' oder 'search'. → { ok, why: 'denied' | 'off' | 'location' | 'old' | 'none' } */
  allow(what) { return this.#ask('asked', { t: 'ask', for: what }); }
  /** Bietet einen Tisch an oder ändert sein Schild. → { ok, why } */
  offer(sign) { return this.#ask('offered', { t: 'offer', ...sign }); }
  search(on) { this.tell('search', { on }); }
  async connect(id) {
    const { c } = await this.#ask('line', { t: 'connect', id });
    const l = new Line(this, c); this.lines.set(c, l); return l;
  }
}

/** Eine Bluetooth-Verbindung, von außen wie ein WebSocket. */
class Line {
  constructor(bridge, c) { this.bridge = bridge; this.c = c; this.readyState = 0; }
  send(text) { if (this.readyState === 1) this.bridge.tell('send', { c: this.c, d: text }); }
  close() { if (this.readyState < 2) { this.readyState = 2; this.bridge.tell('close', { c: this.c }); } }
  opened() { this.readyState = 1; this.onopen?.(); }
  got(data) { this.onmessage?.({ data }); }
  gone(why) { const early = this.readyState === 0; this.readyState = 3; if (early) this.onerror?.({ why }); this.onclose?.({ code: 1006, reason: why }); }
}

export const bridge = new Bridge();

/** Kennung eines Spiels in 16 Bit. Mehr passt nicht in das Funkschild. */
export function gameMark(id) {
  let n = 0x811c9dc5;
  for (const c of id) n = Math.imul(n ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return (n >>> 16) ^ (n & 0xffff);
}
