/* Verbindung zum eigenen Server (docs/PROTOKOLL.md). */
import { Emitter } from '../dom.js';
import { read, write, settings } from '../store.js';

export class SelfhostBackend extends Emitter {
  constructor(resolve) { super(); this.resolve = resolve; this.state = 'off'; this.you = null; this.server = null; this.lobby = null; this.rid = 0; this.waiting = new Map(); this.wanted = false; this.tries = 0; }

  #state(state) { if (this.state !== state) { this.state = state; this.emit('status', state); } }

  /** Gibt es hier überhaupt einen Server? Fragt nur die eigene Adresse, meldet niemanden an. */
  async available() { if (this.state === 'online') return true; const url = await this.resolve(); if (this.state === 'none' && url) this.#state('off'); if (!url) this.#state('none'); return !!url; }

  /** Verbindet und meldet an. Wirft bei Fehlschlag einen Fehler mit code. */
  async connect() {
    if (this.state === 'online') return this.you;
    if (this.pending) return this.pending;
    this.pending = this.#open().finally(() => { this.pending = null; });
    return this.pending;
  }
  async #open() {
    const url = await this.resolve();
    if (!url) { this.#state('none'); throw Object.assign(new Error('no-server'), { code: 'no-server' }); }
    this.url = url; this.wanted = true; this.#state('connecting');
    const ws = new WebSocket(url); this.ws = ws;
    await new Promise((ok, fail) => {
      const timer = setTimeout(() => { ws.close(); fail(new Error('timeout')); }, 9000);
      ws.onopen = () => { clearTimeout(timer); ok(); };
      ws.onerror = () => { clearTimeout(timer); fail(Object.assign(new Error('offline'), { code: 'offline' })); };
    }).catch((e) => { this.#lost(ws); throw Object.assign(e, { code: 'offline' }); });
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.#receive(m); };
    ws.onclose = (e) => { if (e.code === 4000) this.wanted = false; this.#lost(ws); };   // 4000: zu viele offene Tabs, nicht neu verbinden
    const tokens = read('tokens', {});
    const w = await this.request('hello', { proto: 1, token: tokens[url], name: settings.name || 'Gast', country: settings.country || null, avatar: settings.avatar, lang: settings.lang });
    write('tokens', { ...read('tokens', {}), [url]: w.token });
    this.you = w.you; this.server = w.server; this.games = w.games || []; this.characters = w.characters || []; this.tries = 0;
    this.#state('online');
    return this.you;
  }
  #lost(ws) {
    if (ws !== this.ws) return;
    for (const { fail } of this.waiting.values()) fail(Object.assign(new Error('offline'), { code: 'offline' }));
    this.waiting.clear();
    const inGame = this.lobby != null; this.ws = null;
    this.#state(this.wanted ? 'lost' : 'off');
    if (this.wanted && (inGame || this.tries < 3)) {
      const pause = Math.min(8000, 600 * 2 ** this.tries++);
      setTimeout(() => { if (this.wanted && this.state !== 'online') this.connect().catch(() => {}); }, pause);
    }
  }
  close() { this.wanted = false; this.lobby = null; this.ws?.close(); this.ws = null; this.#state('off'); }

  send(t, data = {}) { if (this.ws?.readyState === 1) { this.ws.send(JSON.stringify({ t, ...data })); return true; } return false; }
  request(t, data = {}) {
    const rid = ++this.rid;
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => { this.waiting.delete(rid); fail(Object.assign(new Error('timeout'), { code: 'offline' })); }, 9000);
      this.waiting.set(rid, { ok: (m) => { clearTimeout(timer); ok(m); }, fail: (e) => { clearTimeout(timer); fail(e); } });
      if (!this.send(t, { ...data, rid })) { this.waiting.get(rid).fail(Object.assign(new Error('offline'), { code: 'offline' })); this.waiting.delete(rid); }
    });
  }
  #receive(m) {
    if (m.t === 'lobby') { if (this.lobby?.id !== m.lobby.id || m.lobby.state === 'open') this.lastGame = null; this.lobby = m.lobby; }
    if (m.t === 'game') this.lastGame = m;   // falls der Tisch noch lädt
    if (m.t === 'lobby.left') { this.lobby = null; this.emit('lobbyLeft', m); }
    if (m.t === 'profile') this.you = m.you;
    const w = m.rid != null && this.waiting.get(m.rid);
    if (w) { this.waiting.delete(m.rid); if (m.t === 'error') w.fail(Object.assign(new Error(m.code), m)); else w.ok(m); }
    if (m.t === 'error') { if (!w) this.emit('error', m); return; }
    if (['lobbies', 'lobby', 'game', 'match', 'chat'].includes(m.t)) this.emit(m.t, m);
  }

  /* --- Vorgänge --- */
  setProfile(p) { return this.request('profile', p); }
  async forget() { await this.request('forget'); const t = read('tokens', {}); delete t[this.url]; write('tokens', t); this.close(); }
  watchLobbies(game) { this.send('lobbies.watch', game ? { game } : {}); }
  unwatchLobbies() { this.send('lobbies.unwatch'); }
  createLobby(data) { return this.request('lobby.create', data); }
  joinLobby(data) { return this.request('lobby.join', data); }
  quick(game) { return this.request('lobby.quick', { game }); }
  solo(data) { return this.request('lobby.solo', data); }
  leaveLobby() { this.lobby = null; this.send('lobby.leave'); }
  setSeat(data) { return this.request('lobby.seat', data); }
  configLobby(data) { return this.request('lobby.config', data); }
  kick(playerId) { return this.request('lobby.kick', { playerId }); }
  startLobby() { return this.request('lobby.start'); }
  act(seq, action) { this.send('act', { seq, action }); }
  ready() { this.send('ready'); }
  rematch() { this.send('rematch'); }
  chat(data) { this.send('chat', data); }
  report(chatId, reason) { this.send('report', { chatId, reason }); }
  board(data) { return this.request('board', data); }
}
