/*
 * Verbindung zum eigenen Server (docs/PROTOKOLL.md).
 *
 * Die Leitung ist austauschbar: dial(url) liefert etwas, das sich wie ein WebSocket benimmt.
 * nearby: Tisch am selben Ort (app/nearby/). Der lebt nur, solange er offen ist, deshalb
 * merkt sich das Gerät davon nichts, und das Internet spielt keine Rolle.
 */
import { Emitter } from '../dom.js';
import { read, write, settings } from '../store.js';

/** Nachricht des Servers → Ereignis für die Oberfläche */
const EVENTS = {
  lobbies: 'lobbies', lobby: 'lobby', game: 'game', match: 'match', chat: 'chat', saal: 'saal', 'saal.msg': 'saalMsg', 'saal.whisper': 'saalWhisper', 'saal.leute': 'saalLeute',
  tournaments: 'tournaments', tournament: 'tournament', 'tournament.call': 'tournamentCall', 'tournament.note': 'tournamentNote',
  circles: 'circles', circle: 'circle', 'circle.left': 'circleLeft',
};

export class SelfhostBackend extends Emitter {
  constructor(resolve, { dial = (url) => new WebSocket(url), nearby = false, wait = 9000 } = {}) {
    super();
    this.resolve = resolve; this.dial = dial; this.nearby = nearby; this.patience = wait; this.tokens = {};
    this.state = 'off'; this.you = null; this.server = null; this.lobby = null; this.rid = 0; this.waiting = new Map(); this.wanted = false; this.tries = 0; this.url = null;
    this.myTournaments = []; this.wishes = new Map();   // wishes: was gerade beobachtet wird, damit es nach einem Funkloch von selbst weitergeht
    // Handy aufgewacht oder Netz zurück: sofort prüfen, statt auf den nächsten Versuch zu warten.
    this.watch = new AbortController(); const { signal } = this.watch;
    if (!nearby) {
      addEventListener('online', () => this.#wake(), { signal });
      addEventListener('offline', () => { if (this.ws && this.wanted) this.#lost(this.ws); }, { signal });
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.#wake(); }, { signal });
  }

  #tokens() { return this.nearby ? this.tokens : read('tokens', {}); }
  #keepToken(url, token) { if (this.nearby) this.tokens[url] = token; else { const t = read('tokens', {}); if (token) t[url] = token; else delete t[url]; write('tokens', t); } }
  #keepSeat(id) { if (!this.nearby) write('seat', id); }

  #state(state) { if (this.state !== state) { this.state = state; this.emit('status', state); } }

  /** Gibt es hier überhaupt einen Server? Fragt nur die eigene Adresse, meldet niemanden an. */
  async available() {
    if (this.state === 'online' || this.wanted) return true;
    const url = this.url || await this.resolve();
    if (this.state === 'none' && url) this.#state('off');
    if (!url) this.#state('none');
    return !!url;
  }

  /** Verbindet und meldet an. Wirft bei Fehlschlag einen Fehler mit code. */
  async connect() {
    if (this.state === 'online') return this.you;
    if (this.pending) return this.pending;
    this.pending = this.#open().finally(() => { this.pending = null; });
    return this.pending;
  }
  async #open() {
    const url = this.url || await this.resolve();   // die bekannte Adresse bleibt, auch wenn gerade kein Netz da ist
    if (!url) { this.#state('none'); throw Object.assign(new Error('no-server'), { code: 'no-server' }); }
    this.url = url; this.wanted = true; if (this.state !== 'lost') this.#state('connecting');
    const ws = this.dial(url); this.ws = ws;
    await new Promise((ok, fail) => {
      const timer = setTimeout(() => { ws.close(); fail(new Error('timeout')); }, this.patience);
      ws.onopen = () => { clearTimeout(timer); ok(); };
      ws.onerror = () => { clearTimeout(timer); fail(Object.assign(new Error('offline'), { code: 'offline' })); };
    }).catch((e) => { this.#lost(ws); throw Object.assign(e, { code: 'offline' }); });
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.#receive(m); };
    ws.onclose = (e) => { if (e.code === 4000) this.wanted = false; this.#lost(ws); };   // 4000: zu viele offene Tabs, nicht neu verbinden
    let w;
    try { w = await this.request('hello', { proto: 1, token: this.#tokens()[url], name: settings.name || 'Gast', country: settings.country || null, avatar: settings.avatar, lang: settings.lang === 'de' ? 'de' : 'en' }); } catch (e) {
      if (e.code !== 'offline') this.close(); else if (this.ws === ws) { this.#lost(ws); ws.close(); }
      throw e;
    }
    this.#keepToken(url, w.token);
    this.you = w.you; this.server = w.server; this.games = w.games || []; this.characters = w.characters || []; this.myTournaments = w.tournaments || []; this.hall = !!w.saal;   // Chat für alle, ältere Server haben ihn nicht
    this.#remember(); this.tries = 0;
    for (const [t, data] of this.wishes) this.send(t, data);
    if (!w.resume && this.lobby) { this.lobby = null; this.#keepSeat(undefined); this.#state('online'); this.emit('lobbyLeft', { reason: 'gone' }); return this.you; }
    this.#state('online');
    if (w.resume) await new Promise((ok) => { const off = this.on('lobby', () => { off(); ok(); }); setTimeout(() => { off(); ok(); }, 2000); if (this.lobby?.id === w.resume) { off(); ok(); } });
    return this.you;
  }
  #lost(ws) {
    if (ws !== this.ws) return;
    for (const { fail } of this.waiting.values()) fail(Object.assign(new Error('offline'), { code: 'offline' }));
    this.waiting.clear();
    this.ws = null;
    this.#state(this.wanted ? 'lost' : 'off');
    this.#retry();
  }
  /** Mitten in einer Partie wird ohne Ende weiter versucht, sonst dreimal. */
  #retry() {
    clearTimeout(this.timer);
    if (!this.wanted || this.state === 'online') return;
    if (!this.lobby && this.tries >= 3) { this.wanted = false; this.#state('off'); return; }
    this.timer = setTimeout(() => { if (this.wanted && this.state !== 'online') this.connect().catch(() => {}); }, Math.min(6000, 500 * 2 ** Math.min(5, this.tries++)));
  }
  async #wake() {
    if (!this.wanted) return;
    if (this.state !== 'online') { this.tries = 0; this.#retry(); return; }
    const { ws } = this;   // Verbindung kann tot sein, ohne dass der Browser es merkt
    try { await this.request('ping', {}, 4000); } catch (e) { if (e.code === 'offline' && this.ws === ws) { this.#lost(ws); ws.close(); } }
  }
  /** Dieses Objekt wird nicht mehr gebraucht. */
  dispose(hangUp = true) { this.watch.abort(); if (hangUp) this.close(); else { clearTimeout(this.timer); this.wanted = false; } this.clear(); }
  /** Merkt sich die Termine auf dem Gerät: So erinnert die Startseite daran, und kurz vor Beginn verbindet sich die App von selbst. */
  #remember() { if (!this.nearby) write('turniere', this.myTournaments.map((t) => ({ id: t.id, name: t.name, checkinAt: t.checkinAt, startsAt: t.startsAt }))); }
  close() { this.wanted = false; clearTimeout(this.timer); this.url = null; this.lobby = null; this.myTournaments = []; this.wishes.clear(); this.ws?.close(); this.ws = null; this.#state('off'); }

  send(t, data = {}) { if (this.ws?.readyState === 1) { this.ws.send(JSON.stringify({ t, ...data })); return true; } return false; }
  request(t, data = {}, limit = 9000) {
    const rid = ++this.rid;
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => { this.waiting.delete(rid); fail(Object.assign(new Error('timeout'), { code: 'offline' })); }, limit);
      this.waiting.set(rid, { ok: (m) => { clearTimeout(timer); ok(m); }, fail: (e) => { clearTimeout(timer); fail(e); } });
      if (!this.send(t, { ...data, rid })) { this.waiting.get(rid).fail(Object.assign(new Error('offline'), { code: 'offline' })); this.waiting.delete(rid); }
    });
  }
  #receive(m) {
    if (m.t === 'lobby') { if (this.lobby?.id !== m.lobby.id || m.lobby.state === 'open') this.lastGame = null; this.lobby = m.lobby; this.#keepSeat(m.lobby.id); }
    if (m.t === 'game') this.lastGame = m;   // falls der Tisch noch lädt
    if (m.t === 'lobby.left') { this.lobby = null; this.#keepSeat(undefined); this.emit('lobbyLeft', m); }
    if (m.t === 'profile') this.you = m.you;
    if (m.t === 'tournament') this.#keepMine(m.tournament);
    const w = m.rid != null && this.waiting.get(m.rid);
    if (w) { this.waiting.delete(m.rid); if (m.t === 'error') w.fail(Object.assign(new Error(m.code), m)); else w.ok(m); }
    if (m.t === 'error') { if (!w) this.emit('error', m); return; }
    const event = EVENTS[m.t]; if (event) this.emit(event, m);
  }
  /** Eigene Turniere, die noch kommen oder laufen. */
  #keepMine({ entries, schedule, ...info }) {
    const rest = this.myTournaments.filter((x) => x.id !== info.id); const over = info.state === 'done' || info.state === 'cancelled';
    this.myTournaments = (info.me && !over ? [...rest, info] : rest).sort((a, b) => a.startsAt - b.startsAt); this.#remember();
  }
  /** Merkt sich den Wunsch, bis er abbestellt wird. Gibt es das Gesuchte nicht (mehr), ist er erledigt. */
  #watch(t, data) { this.wishes.set(t, data); return this.request(t, data).catch((e) => { if (e.code === 'not-found' && this.wishes.get(t) === data) this.wishes.delete(t); throw e; }); }

  /* --- Vorgänge --- */
  setProfile(p) { return this.request('profile', p); }
  async forget() { await this.request('forget'); this.#keepToken(this.url, null); this.close(); }
  watchLobbies(game) { this.send('lobbies.watch', game ? { game } : {}); }
  unwatchLobbies() { this.send('lobbies.unwatch'); }
  createLobby(data) { return this.request('lobby.create', data); }
  joinLobby(data) { return this.request('lobby.join', data); }
  quick(game) { return this.request('lobby.quick', { game }); }
  solo(data) { return this.request('lobby.solo', data); }
  leaveLobby() { this.lobby = null; this.#keepSeat(undefined); this.send('lobby.leave'); }
  setSeat(data) { return this.request('lobby.seat', data); }
  configLobby(data) { return this.request('lobby.config', data); }
  kick(playerId) { return this.request('lobby.kick', { playerId }); }
  startLobby() { return this.request('lobby.start'); }
  act(seq, action) { this.send('act', { seq, action }); }
  seen(seq) { this.send('seen', { seq }); }
  attempt(seq, id) { this.send('try', { seq, id }); }
  help(value) { this.send('help', { value }); }
  ready() { this.send('ready'); }
  pace(value) { this.send('pace', { value }); }
  rematch() { this.send('rematch'); }
  chat(data) { return this.request('chat', data); }
  report(chatId, reason) { this.send('report', { chatId, reason }); }
  board(data) { return this.request('board', data); }

  /* --- Turniere --- */
  tournaments({ game, past } = {}) { return this.request('tournaments.list', { ...(game ? { game } : {}), ...(past ? { past: true } : {}) }); }
  /** Die Liste kommt sofort und bei jeder Änderung als Ereignis „tournaments“. */
  watchTournaments(game) { const data = game ? { game } : {}; this.wishes.set('tournaments.watch', data); this.send('tournaments.watch', data); }
  unwatchTournaments() { this.wishes.delete('tournaments.watch'); this.send('tournaments.unwatch'); }
  tournament(id) { return this.request('tournament.get', { id }); }
  /** Wie tournament(), danach kommt jeder neue Stand als Ereignis „tournament“. Es gilt immer nur das zuletzt beobachtete. */
  watchTournament(id) { return this.#watch('tournament.get', { id, watch: true }); }
  unwatchTournament() { this.wishes.delete('tournament.get'); this.send('tournament.unwatch'); }
  joinTournament(id) { return this.request('tournament.join', { id }); }
  leaveTournament(id) { return this.request('tournament.leave', { id }); }
  checkinTournament(id) { return this.request('tournament.checkin', { id }); }

  /* --- Tischrunden --- */
  circles({ game, mine } = {}) { return this.request('circles.list', { ...(game ? { game } : {}), ...(mine ? { mine: true } : {}) }); }
  /** before: Zeit der ältesten schon gezeigten Partie, dann kommen die davor. */
  circle(id, { before } = {}) { return this.request('circle.get', { id, ...(before ? { before } : {}) }); }
  watchCircle(id) { return this.#watch('circle.get', { id, watch: true }); }
  unwatchCircle() { this.wishes.delete('circle.get'); this.send('circle.unwatch'); }
  createCircle(data) { return this.request('circle.create', data); }
  /** { id } bei offenen Runden, sonst { code } */
  joinCircle(data) { return this.request('circle.join', data); }
  leaveCircle(id) { return this.request('circle.leave', { id }); }
  /** Setzt dich an einen offenen Tisch der Runde oder eröffnet einen. */
  circleTable(id) { return this.request('circle.table', { id }); }
  configCircle(id, data) { return this.request('circle.config', { ...data, id }); }
  removeFromCircle(id, nr) { return this.request('circle.remove', { id, nr }); }
  closeCircle(id) { return this.request('circle.close', { id }); }
  deleteCircle(id) { return this.request('circle.delete', { id }); }
}
