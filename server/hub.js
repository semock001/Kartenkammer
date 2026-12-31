/*
 * Der Hub: Spieler, Lobbys, Partien, Chat, Bestenliste.
 *
 * Er kennt weder WebSocket noch Datenbank noch Uhr, alles wird hineingereicht.
 * Eine Verbindung ist nur { send(nachricht), close(code, grund) }. So lässt er
 * sich testen und später an einen anderen Dienst hängen (docs/FIREBASE.md).
 *
 *   const hub = new Hub({ store, packs, phrases, think });
 *   const link = hub.connect(verbindung, { ipKey });
 *   link.receive(textOderObjekt);
 *   link.closed();
 *
 * Nachrichten: docs/PROTOKOLL.md
 *
 * Mehr als Tische kann ein Modul beisteuern (server/turniere.js, server/tischrunden.js, server/saal.js): hub.use(modul).
 * Der Gastgeber in der Android-App benutzt keins, für ihn ändert sich dadurch nichts.
 *   handlers             { nachrichtentyp: (link, msg, rid) => … }
 *   welcome(player)      zusätzliche Felder für das Willkommen
 *   arrive(player)       kommt gerade online, vor dem Willkommen: Wer hier einen Platz bekommt, landet gleich dort
 *   gone(player)         letzte Verbindung weg      profile(player)  neuer Name
 *   forget(player)       wird gleich gelöscht       linkClosed(link), shutdown()
 * Für einen Tisch, den es selbst eröffnet hat (openTable), erfährt es außerdem:
 *   tableChanged(lobby)  vor jedem neuen Stand. Mit managed bestimmt das Modul startsAt und startet selbst
 *   tableDone(lobby, match, { totals, placement, left, complete }), tableCrashed(lobby),
 *   tableLeft(lobby, player, seat)  mitten in der Partie gegangen,  tableClosed(lobby)
 */
import { HELP, RUNTIME_VERSION, cleanHelp, cleanOptions, deviations, goalOf, withoutOnce, playerCounts, roundChoices } from '../core/runtime.js';
import { ProtocolError, fail } from './errors.js';
import { isObject, int, string, chatText, cleanName, profile, country } from './checks.js';
import { Buckets, DEFAULT_LIMITS } from './limits.js';
import { Match } from './match.js';
import { AI_RATING, rate } from './rating.js';
import { systemClock } from './clock.js';
import { hashPassword, randomInt, randomText, randomUUID, samePassword, sha256 } from './zufall.js';

export const PROTOCOL = 1;
export const MAX_MESSAGE = 16 * 1024;

const HUB_TIMES = {
  hello: 20000,           // so lange darf eine Verbindung namenlos bleiben
  offline: 60000,         // danach wird ein Platz in einer wartenden Lobby frei
  idleLobby: 30 * 60000,  // wartende Lobby, in der nichts passiert
  idleSolo: 120 * 60000,  // laufende Partie ohne Zeitlimit, in der nichts passiert
  doneLobby: 10 * 60000,  // nach Partieende
  quickStart: 8000,
  listEvery: 500,
  sweep: 30000,
};
const MAX_LINKS = 4;          // Verbindungen je Spieler
const MAX_WAITING = 60;       // unbearbeitete Nachrichten je Verbindung
const LIST_LENGTH = 100;
const DAILY_LIMIT = 12;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // ohne I, L, O, 0, 1

/** Eine Verbindung aus Sicht des Hubs. */
class Link {
  constructor(hub, conn, ipKey) {
    this.hub = hub;
    this.conn = conn;
    this.ipKey = ipKey;
    this.id = randomUUID();
    this.player = null;
    this.watching = null;   // null oder { game }
    this.open = true;
    this.waiting = 0;
    this.queue = Promise.resolve();
    this.bad = 0;
    this.lastRateError = 0;
  }

  send(msg) { if (this.open) this.conn.send(msg); }

  /** Text oder schon gelesenes Objekt. Nachrichten einer Verbindung laufen streng nacheinander. */
  receive(data) {
    if (!this.open) return;
    if (this.waiting >= MAX_WAITING || !this.hub.allow('message', this.id) || !this.hub.allow('messageIp', this.ipKey)) { this.hub.tooFast(this); return; }
    this.waiting += 1;
    this.queue = this.queue.then(() => this.hub.handle(this, data)).finally(() => { this.waiting -= 1; });
  }

  closed() { this.hub.disconnect(this); }

  drop(code, reason) {
    if (!this.open) return;
    this.conn.close(code, reason);
    this.hub.disconnect(this);
  }
}

export class Hub {
  /**
   * @param {object} cfg
   *  store     siehe store.js
   *  packs     { games, characters } aus packs.js
   *  phrases   IDs der allgemeinen Chat-Sätze
   *  think     async ({ gameFile, brainFile, manifest, snapshot, seat, level }) => Aktions-ID | null
   *  name, version, clock, limits, times, pace, log
   *  rated     false: keine Wertung (Tisch am selben Ort)
   *  slim      true: im Willkommen nur Kennung und Fassung der Spiele, die App hat sie selbst
   */
  constructor(cfg) {
    this.store = cfg.store;
    this.games = cfg.packs.games;
    this.characters = cfg.packs.characters;
    this.phrases = new Set(cfg.phrases || []);
    this.think = cfg.think;
    this.name = cfg.name || 'Kartenkammer';
    this.version = cfg.version || '0.0.0';
    this.clock = cfg.clock || systemClock;
    this.log = cfg.log || (() => {});
    this.times = { ...HUB_TIMES, ...cfg.times };
    this.matchTimes = cfg.times || {};
    this.pace = cfg.pace ?? 1;
    this.rated = cfg.rated !== false;
    this.limits = { ...DEFAULT_LIMITS, ...cfg.limits };
    this.buckets = {};
    for (const [name, limit] of Object.entries(this.limits)) if (isObject(limit)) this.buckets[name] = new Buckets(limit, this.clock.now);

    this.links = new Set();
    this.players = new Map();  // angemeldete Spieler und alle, die noch an einem Tisch sitzen
    this.lobbies = new Map();
    this.codes = new Map();
    this.chatLog = new Map();  // letzte Nachrichten im RAM, nur damit man sie melden kann
    this.listTimer = null;
    this.modules = [];
    this.extra = new Map();    // Nachrichten der Module
    this.welcomeInfo = cfg.slim ? { games: [...this.games.values()].map((p) => ({ id: p.id, version: p.manifest.version })), characters: [] } : {
      games: [...this.games.values()].map((p) => ({ ...p.manifest, base: p.base })),
      characters: [...this.characters.values()].map(({ brainFile, ...c }) => c),
    };
    this._sweepLater();
  }

  info() { return { online: this._online(), lobbies: this.lobbies.size }; }
  _online() { let n = 0; for (const p of this.players.values()) if (p.links.size) n++; return n; }

  allow(bucket, key) { return this.buckets[bucket].take(key); }
  _limit(bucket, key) { if (!this.allow(bucket, key)) fail('rate'); }

  /** Steckt ein Modul an, siehe oben. */
  use(module) {
    this.modules.push(module);
    for (const [t, fn] of Object.entries(module.handlers || {})) this.extra.set(t, fn);
  }

  /** Sagt den Modulen Bescheid. Ein Fehler dort darf weder Anmeldung noch Partie stören. */
  _tell(modules, hook, ...args) {
    const failed = (error) => this.log(`Fehler: ${error.stack}`);
    return Promise.all(modules.map((m) => { try { return Promise.resolve(m?.[hook]?.(...args)).catch(failed); } catch (error) { failed(error); return null; } }));
  }

  /** Wecker, dessen Fehler nur ins Protokoll gehen. */
  _after(ms, fn) {
    return this.clock.setTimeout(() => {
      Promise.resolve().then(fn).catch((error) => this.log(`Fehler: ${error.stack}`));
    }, ms);
  }

  /* ==================================================== Verbindungen */

  connect(conn, { ipKey = null } = {}) {
    const link = new Link(this, conn, ipKey);
    this.links.add(link);
    link.helloTimer = this._after(this.times.hello, () => { if (!link.player) link.drop(1008, 'hello fehlt'); });
    return link;
  }

  disconnect(link) {
    if (!link.open) return;
    link.open = false;
    this.links.delete(link);
    this.clock.clearTimeout(link.helloTimer);
    this._tell(this.modules, 'linkClosed', link);
    const { player } = link;
    if (!player) return;
    player.links.delete(link);
    if (player.links.size) return;
    this._wentOffline(player);
    this._tell(this.modules, 'gone', player);
  }

  tooFast(link) {
    link.bad += 1;
    if (link.bad > 200) { link.drop(1008, 'zu viele Nachrichten'); return; }
    if (this.clock.now() - link.lastRateError < 1000) return;
    link.lastRateError = this.clock.now();
    link.send({ t: 'error', code: 'rate', text: new ProtocolError('rate').text });
  }

  async handle(link, data) {
    if (!link.open) return;
    let rid;
    try {
      let msg = data;
      if (typeof data === 'string') {
        if (data.length > MAX_MESSAGE) fail('bad-request', 'Die Nachricht ist zu groß.', 'The message is too large.');
        try { msg = JSON.parse(data); } catch { fail('bad-request', 'Das ist kein gültiges JSON.', 'This is not valid JSON.'); }
      }
      if (!isObject(msg) || typeof msg.t !== 'string') fail('bad-request');
      if (msg.rid !== undefined) { if (!Number.isSafeInteger(msg.rid)) fail('bad-request'); rid = msg.rid; }
      const handler = HANDLERS.get(msg.t) || this.extra.get(msg.t);
      if (!handler) fail('bad-request', 'Diese Nachricht kennt der Server nicht.', 'Unknown message type.');
      if (!link.player && msg.t !== 'hello') fail('bad-request', 'Erst anmelden (hello).', 'Say hello first.');
      await handler.call(this, link, msg, rid);
    } catch (error) {
      const known = error instanceof ProtocolError;
      if (!known) this.log(`Fehler: ${error.stack}`);
      const { code, text } = known ? error : new ProtocolError('server');
      link.send({ t: 'error', ...(rid === undefined ? {} : { rid }), code, text });
      if (code === 'bad-request' && ++link.bad > 50) link.drop(1008, 'zu viele fehlerhafte Nachrichten');
    }
  }

  /** An alle Verbindungen eines Spielers; die Antwort an die anfragende trägt rid. */
  _toPlayer(player, msg, { link, rid } = {}) {
    for (const l of player.links) l.send(l === link && rid !== undefined ? { ...msg, rid } : msg);
  }

  /* ========================================================= Spieler */

  async onHello(link, msg, rid) {
    if (link.player) fail('bad-request', 'Du bist schon angemeldet.', 'You are already signed in.');
    this._limit('hello', link.ipKey);
    if (msg.proto !== PROTOCOL) fail('bad-request', 'App und Server passen nicht zusammen. Bitte lade die App neu.', 'App and server versions do not match. Please reload the app.');
    const data = profile(msg);
    const at = this.clock.now();
    let token = typeof msg.token === 'string' && /^[\w-]{20,100}$/.test(msg.token) ? msg.token : null;
    let record = token && await this.store.playerByToken(await sha256(token));
    if (record) await this.store.updatePlayer(record.id, { ...data, at });
    else {
      this._limit('newPlayer', link.ipKey);
      token = randomText(32);
      record = { id: `p${randomText(9)}` };
      await this.store.createPlayer({ id: record.id, tokenHash: await sha256(token), ...data, at });
    }
    if (!link.open) return;

    let player = this.players.get(record.id);
    if (!player) { player = { id: record.id, links: new Set(), lobby: null, chats: [], offlineTimer: null }; this.players.set(player.id, player); }
    Object.assign(player, data, { lang: msg.lang === 'en' ? 'en' : 'de' });
    const wasOnline = player.links.size > 0;
    if (!wasOnline) this._tell(this.modules, 'arrive', player);
    while (player.links.size >= MAX_LINKS) player.links.values().next().value.drop(4000, 'zu viele Verbindungen');
    link.player = player;
    player.links.add(link);
    this.clock.clearTimeout(link.helloTimer);

    const { lobby } = player;
    link.send({
      t: 'welcome', rid, you: this._you(player), token,
      server: { name: this.name, version: this.version, runtime: RUNTIME_VERSION, online: this._online() },
      ...this.welcomeInfo,
      ...this._extras(player),
      resume: lobby ? lobby.id : null,
    });
    if (!lobby) return;
    this.clock.clearTimeout(player.offlineTimer);
    const seat = this._seatOf(lobby, player);
    if (!wasOnline && lobby.match) lobby.match.online(seat, true);
    this._lobbyChanged(lobby);
    if (lobby.match) link.send(lobby.match.message(seat));
    if (lobby.lastMatch) link.send(lobby.lastMatch);
  }

  /** Was die Module dem Willkommen beisteuern. Ohne sie nichts. */
  _extras(player) {
    const out = {};
    for (const m of this.modules) try { Object.assign(out, m.welcome?.(player)); } catch (error) { this.log(`Fehler: ${error.stack}`); }
    return out;
  }

  _you(p) { return { id: p.id, name: p.name, country: p.country, avatar: p.avatar }; }

  async onProfile(link, msg, rid) {
    const { player } = link;
    const data = profile(msg);
    this._limit('profile', player.id);
    await this.store.updatePlayer(player.id, { ...data, at: this.clock.now() });
    Object.assign(player, data);
    this._tell(this.modules, 'profile', player);
    this._toPlayer(player, { t: 'profile', you: this._you(player) }, { link, rid });
    if (player.lobby) this._lobbyChanged(player.lobby);
  }

  async onForget(link, msg, rid) {
    const { player } = link;
    if (player.lobby) this._leave(player, null);
    if (this.modules.length) await this._tell(this.modules, 'forget', player);
    await this.store.deletePlayer(player.id);
    for (const [id, c] of this.chatLog) if (c.from === player.id) this.chatLog.delete(id); // sonst käme der Name über eine Meldung zurück
    this._toPlayer(player, { t: 'forgotten' }, { link, rid });
    for (const l of player.links) { l.player = null; l.watching = null; }
    player.links.clear();
    this.players.delete(player.id);
  }

  _wentOffline(player) {
    const { lobby } = player;
    if (!lobby) { this.players.delete(player.id); return; }
    if (lobby.match && !lobby.match.over) lobby.match.online(this._seatOf(lobby, player), false);
    else {
      player.offlineTimer = this._after(this.times.offline, () => {
        if (!player.links.size && player.lobby && player.lobby.state !== 'playing') this._leave(player, null);
      });
    }
    if (player.lobby) this._lobbyChanged(player.lobby);
  }

  /* ========================================================== Lobbys */

  onWatch(link, msg, rid) {
    const game = msg.game == null ? null : string(msg.game, 40, 'game');
    link.watching = { game };
    link.send({ t: 'lobbies', ...(rid === undefined ? {} : { rid }), list: this._list(game) });
  }

  onUnwatch(link, msg, rid) { link.watching = null; this._ok(link, rid); }
  onPing(link, msg, rid) { this._ok(link, rid); }
  _ok(link, rid) { if (rid !== undefined) link.send({ t: 'ok', rid }); }

  _list(game) {
    const list = [];
    for (const l of this.lobbies.values()) if (l.listed && l.state !== 'done' && (!game || l.pack.id === game)) list.push(l);
    const free = (l) => l.seats.filter((s) => s.kind === 'open').length;
    const order = (l) => (l.state === 'playing' ? 2 : free(l) ? 0 : 1);
    list.sort((a, b) => order(a) - order(b) || free(a) - free(b) || b.created - a.created);
    return list.slice(0, LIST_LENGTH).map((l) => {
      const host = this.players.get(l.hostId);
      const count = (kind) => l.seats.filter((s) => s.kind === kind).length;
      return {
        id: l.id, name: l.name, game: l.pack.id, players: l.seats.length, humans: count('human'), bots: count('ai'),
        locked: !!l.secret, state: l.state, rounds: l.rounds, goal: goalOf(l.pack.manifest, l.options), help: l.help,
        options: Object.fromEntries(deviations(l.pack.manifest, l.options).map((o) => [o.id, l.options[o.id]])),   // nur was vom Üblichen abweicht
        host: { name: host?.name ?? '', country: host?.country ?? null },
      };
    });
  }

  /** Meldet Änderungen an alle, die zuschauen, höchstens zweimal pro Sekunde. */
  _listChanged() {
    if (this.listTimer) return;
    this.listTimer = this._after(this.times.listEvery, () => {
      this.listTimer = null;
      const cache = new Map();
      for (const link of this.links) {
        if (!link.watching) continue;
        const { game } = link.watching;
        if (!cache.has(game)) cache.set(game, { t: 'lobbies', list: this._list(game) });
        link.send(cache.get(game));
      }
    });
  }

  /** Freien Text gibt es nur unter Leuten, die sich verabredet haben. An einem Turniertisch sitzen Fremde. */
  _freeText(lobby) { return !lobby.managed && !lobby.stranger && (!!lobby.secret || !lobby.listed); }

  _lobbyView(lobby) {
    return {
      id: lobby.id, code: lobby.managed ? null : lobby.code, name: lobby.name, game: lobby.pack.id, state: lobby.state,
      private: this._freeText(lobby), locked: !!lobby.secret, listed: !!lobby.listed, hostId: lobby.hostId, rounds: lobby.rounds, goal: lobby.single ? null : goalOf(lobby.pack.manifest, lobby.options),
      options: lobby.options, help: lobby.help, players: lobby.seats.length, freeText: this._freeText(lobby), startsAt: lobby.startsAt,
      ...(this.modules.length ? { tournament: lobby.tournament || null, circle: lobby.circle || null } : {}),
      seats: lobby.seats.map((s, i) => {
        if (s.kind === 'open') return { kind: 'open' };
        if (s.kind === 'ai') return { kind: 'ai', character: s.character.id, name: s.character.name, level: s.level };
        const live = lobby.state === 'playing' ? lobby.match.seats[i] : null;
        return { kind: 'human', ...this._you(s.player), online: s.player.links.size > 0, ready: live ? live.ready : s.ready, away: !!live?.away };
      }),
    };
  }

  /** Neuer Stand an alle am Tisch. Wer gefragt hat, bekommt seine rid zurück. */
  _lobbyChanged(lobby, { link, rid } = {}) {
    if (!this.lobbies.has(lobby.id)) return;
    if (lobby.module) this._tell([lobby.module], 'tableChanged', lobby);
    if (!lobby.managed) this._planQuickStart(lobby);
    const msg = { t: 'lobby', lobby: this._lobbyView(lobby) };
    for (const p of this._humans(lobby)) this._toPlayer(p, msg, { link, rid });
    if (lobby.listed) this._listChanged();
  }

  _humans(lobby) { return lobby.seats.filter((s) => s.kind === 'human').map((s) => s.player); }
  _seatOf(lobby, player) { return lobby.seats.findIndex((s) => s.player === player); }

  _game(id) {
    const pack = typeof id === 'string' ? this.games.get(id) : null;
    if (!pack) fail('not-found', 'Dieses Spiel gibt es auf dem Server nicht.', 'This game is not installed on the server.');
    return pack;
  }

  _players(pack, value, options) {
    const counts = playerCounts(pack.manifest, options);
    if (value == null) { const usual = this._usualPlayers(pack); return counts.includes(usual) ? usual : counts.find((n) => n > 1) || counts[0]; }
    if (!counts.includes(value)) fail('bad-request', `Möglich sind ${counts.join(', ')} Spieler.`, `Possible numbers of players: ${counts.join(', ')}.`);
    return value;
  }

  /** Übliche Spielerzahl: der erste Eintrag einer Liste, sonst möglichst vier. */
  _usualPlayers(pack) {
    const p = pack.manifest.players;
    return Array.isArray(p) ? p.find((n) => n > 1) || p[0] : Math.max(p.min, Math.min(p.max, 4));
  }

  _rounds(pack, players, value) {
    const { default: usual, choices } = roundChoices(pack.manifest, players);
    if (value == null) return usual;
    if (!choices.includes(value)) fail('bad-request', `Möglich sind ${choices.join(', ')} Runden.`, `Possible numbers of rounds: ${choices.join(', ')}.`);
    return value;
  }

  _options(pack, value) {
    if (value != null && !isObject(value)) fail('bad-request');
    return cleanOptions(pack.manifest, value || {});
  }

  /** Spielhilfe am Tisch: „frei“ überlässt sie jedem selbst, sonst gilt eine Stufe für alle. */
  _help(value) { if (value == null) return 'frei'; if (value !== 'frei' && !HELP.includes(value)) fail('bad-request'); return value; }

  _password(value) { return value == null || value === '' ? null : string(value, 64, 'password'); }

  /** Prüft einen gewünschten Gegner. Beides darf fehlen, dann sucht der Server aus. */
  _bot(pack, characterId, level) {
    let character = null;
    if (characterId != null) {
      const id = string(characterId, 80, 'character'); // "erna" oder mit Paket "stammtisch/erna"
      character = this.characters.get(id) || [...this.characters.values()].find((c) => `${c.pack}/${c.id}` === id);
      if (!character || !(character.games.includes('*') || character.games.includes(pack.id))) fail('not-found', 'Diesen Gegner gibt es hier nicht.', 'This opponent is not available here.');
    }
    return { character, level: level == null ? null : int(level, 1, 4, 'level') };
  }

  /** Setzt eine KI auf den Platz, ohne Wunsch eine Figur, die noch nicht am Tisch sitzt. */
  _seatBot(lobby, i, { character = null, level = null } = {}) {
    const taken = new Set(lobby.seats.filter((s) => s.kind === 'ai').map((s) => s.character.id));
    const strength = level ?? character?.level ?? 2;
    lobby.seats[i] = { kind: 'ai', character: character || this._pickCharacter(lobby.pack, strength, taken), level: strength };
  }

  _pickCharacter(pack, level, taken) {
    const fitting = [...this.characters.values()].filter((c) => c.games.includes('*') || c.games.includes(pack.id));
    const pool = fitting.length ? fitting : [...this.characters.values()];
    const fresh = pool.filter((c) => !taken.has(c.id));
    const best = [fresh.filter((c) => c.level === level), fresh, pool].find((list) => list.length);
    return best[randomInt(best.length)];
  }

  _freeCode() {
    let code;
    do { code = Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join(''); } while (this.codes.has(code));
    return code;
  }

  /**
   * Tisch eines Moduls. host sitzt gleich auf dem ersten Platz und ist Gastgeber, an einem Turniertisch ist er null.
   * Zusätzlich zu dem, was jeder Tisch hat:
   *   module      bekommt die Nachrichten vom Tisch, die Regeln stehen damit fest
   *   admit       (player) => bool: wer sich setzen darf, auch mit Einladungscode
   *   tournament | circle   Vermerk für die App
   *   managed     ohne Gastgeber: kein Rauswurf, keine Revanche, und der leere Tisch bleibt stehen
   *   stranger    auch Fremde können dazukommen: im Chat nur fertige Sätze
   *   single      genau so viele Runden wie angegeben, auch wenn das Spiel sonst bis zu einem Punktziel geht
   */
  openTable(host, cfg) { return this._open(host, { listed: false, ...cfg }); }

  /** Setzt jemanden an einen Tisch. Von einem wartenden oder fertigen Tisch steht er dafür auf, aus einer laufenden Partie holt ihn niemand. */
  seatPlayer(lobby, player) {
    if (player.lobby === lobby) return true;
    const seat = lobby.seats.findIndex((s) => s.kind === 'open');
    if (seat < 0 || lobby.state !== 'open' || player.lobby?.state === 'playing') return false;
    if (player.lobby) { this._leave(player, null); this.players.set(player.id, player); }   // _leave vergisst, wer keine Verbindung hat
    this._sit(lobby, player, seat);
    this._lobbyChanged(lobby);
    return true;
  }

  /** Derselbe Tisch noch einmal, z. B. für eine Entscheidungsrunde. */
  reopenTable(lobby, changes = {}) { this._reopen(lobby); Object.assign(lobby, changes); this._lobbyChanged(lobby); }

  _open(player, { pack, name, players, options, rounds, help = 'frei', secret = null, listed, quick = false, ...marks }) {
    if (this.lobbies.size >= this.limits.lobbies && !marks.managed) fail('server', 'Gerade sind alle Tische belegt. Versuch es später noch einmal.', 'All tables are taken right now. Please try again later.');
    const code = this._freeCode();
    const lobby = {
      id: `l${randomText(9)}`, code, name, pack, state: 'open', listed, secret, quick,
      hostId: player?.id ?? null, rounds, options, help, seats: Array.from({ length: players }, () => ({ kind: 'open' })),
      match: null, lastMatch: null, answer: null, startsAt: null, startTimer: null, banned: new Set(),
      created: this.clock.now(), touched: this.clock.now(), ...marks,
    };
    this.lobbies.set(lobby.id, lobby);
    this.codes.set(code, lobby);
    if (player) this._sit(lobby, player, 0);
    return lobby;
  }

  _sit(lobby, player, seat) {
    lobby.seats[seat] = { kind: 'human', player, ready: false };
    player.lobby = lobby;
    lobby.touched = this.clock.now();
  }

  _tableName(player, given) {
    if (given != null && given !== '') return cleanName(given, { min: 2, max: 40 });
    return player.lang === 'en' ? `${player.name}'s table` : `Tisch von ${player.name}`;
  }

  /** Mitten in einer Partie wechselt man nicht den Tisch. */
  _mustBeFree(player) {
    if (player.lobby?.state === 'playing') fail('already-playing', 'Du sitzt noch in einer laufenden Partie.', 'You are still in a running match.');
  }

  _limitCreate(link) {
    this._limit('create', link.player.id);
    this._limit('createIp', link.ipKey);
  }

  async onCreate(link, msg, rid) {
    const { player } = link;
    const pack = this._game(msg.game); this._forTwo(pack);
    const players = this._players(pack, msg.players, this._options(pack, msg.options));
    const cfg = {
      pack, name: this._tableName(player, msg.name), players,
      options: this._options(pack, msg.options), rounds: this._rounds(pack, players, msg.rounds), help: this._help(msg.help), listed: msg.listed !== false,
    };
    const password = this._password(msg.password);
    this._mustBeFree(player);
    this._limitCreate(link);
    if (password) cfg.secret = await hashPassword(password);
    if (!this._stillHere(link, player)) return;
    this._mustBeFree(player);
    if (player.lobby) this._leave(player, null);
    this._lobbyChanged(this._open(player, cfg), { link, rid });
  }

  /** Während auf Datenbank oder Passwort gewartet wurde, kann die Verbindung weg sein. */
  _stillHere(link, player) { return link.open && link.player === player; }

  async onJoin(link, msg, rid) {
    const { player } = link;
    let lobby;
    let invited = false;
    if (msg.code != null) {
      const code = string(msg.code, 20, 'code').toUpperCase().replace(/[^A-Z0-9]/g, '');
      this._limitSecret(link);
      lobby = this.codes.get(code);
      if (lobby?.admit && !lobby.admit(player)) lobby = null;   // für Fremde ist das ein falscher Code
      invited = !!lobby;
      if (lobby) this._refundSecret(link);
      else fail('not-found', 'Zu diesem Code gibt es keinen Tisch.', 'There is no table with this code.');
    } else { lobby = this.lobbies.get(string(msg.id, 40, 'id')); invited = msg.karte != null && lobby?.passes?.get(string(msg.karte, 40, 'karte')) === player.id; }   // Einladung aus dem Chat (saal.js)
    const password = this._password(msg.password);
    const gone = () => fail('not-found', 'Diesen Tisch gibt es nicht mehr.', 'This table no longer exists.');
    if (!lobby) gone();
    if (player.lobby === lobby) { this._lobbyChanged(lobby, { link, rid }); return; }
    if (lobby.admit ? !lobby.admit(player) : !invited && !lobby.listed && !(lobby.secret && password)) gone();
    if (lobby.banned.has(player.id)) fail('not-found', 'Der Gastgeber hat dich von diesem Tisch entfernt.', 'The host has removed you from this table.');
    this._mustBeFree(player);
    if (!invited && lobby.secret) {
      if (!password) fail('wrong-password', 'Dieser Tisch braucht ein Passwort.', 'This table needs a password.');
      this._limitSecret(link);
      const { secret } = lobby;
      const right = await samePassword(password, secret);
      if (!this._stillHere(link, player)) return;
      if (!right) fail('wrong-password');
      this._refundSecret(link);
      if (!this.lobbies.has(lobby.id)) gone();
      this._mustBeFree(player);
    }
    this._join(link, lobby, rid);
  }

  _limitSecret(link) { this._limit('secret', link.id); this._limit('secretIp', link.ipKey); }
  _refundSecret(link) { this.buckets.secret.refund(link.id); this.buckets.secretIp.refund(link.ipKey); }

  _join(link, lobby, rid) {
    const { player } = link;
    if (lobby.state !== 'open') fail('already-playing', 'An diesem Tisch läuft schon eine Partie.', 'A match is already running at this table.');
    const seat = lobby.seats.findIndex((s) => s.kind === 'open');
    if (seat < 0) fail('full');
    if (player.lobby) this._leave(player, null);
    this._sit(lobby, player, seat);
    this._lobbyChanged(lobby, { link, rid });
  }

  /** Patiencen spielt man allein (lobby.solo), nicht an einem offenen Tisch. */
  _alone(pack) { return Math.max(...playerCounts(pack.manifest)) === 1; }
  _forTwo(pack) { if (this._alone(pack)) fail('bad-request', 'Dieses Spiel spielt man allein.', 'This game is played alone.'); }

  onQuick(link, msg, rid) {
    const { player } = link;
    const pack = this._game(msg.game); this._forTwo(pack);
    this._mustBeFree(player);
    if (player.lobby?.quick && player.lobby.pack === pack && player.lobby.state === 'open') { this._lobbyChanged(player.lobby, { link, rid }); return; }
    const free = (l) => l.seats.filter((s) => s.kind === 'open').length;
    const odd = (l) => (deviations(l.pack.manifest, l.options).length ? 1 : 0);   // lieber an einen Tisch mit üblichen Regeln
    const [best] = [...this.lobbies.values()]
      .filter((l) => l.listed && !l.secret && l.state === 'open' && l.pack === pack && free(l) && l.help !== 'aus' && l.help !== 'faul' && l !== player.lobby && !l.banned.has(player.id) && this._humans(l).some((p) => p.links.size))
      .sort((a, b) => odd(a) - odd(b) || free(a) - free(b) || a.created - b.created);
    if (best) { this._join(link, best, rid); return; }
    this._limitCreate(link);
    if (player.lobby) this._leave(player, null);
    const lobby = this._open(player, { pack, name: this._tableName(player), players: this._usualPlayers(pack), options: this._options(pack), rounds: this._rounds(pack, this._usualPlayers(pack)), listed: true, quick: true });
    this._lobbyChanged(lobby, { link, rid });
  }

  onSolo(link, msg, rid) {
    const { player } = link;
    const pack = this._game(msg.game);
    const players = this._players(pack, msg.players, this._options(pack, msg.options));
    if (players === 1 && !this._alone(pack)) fail('bad-request', 'Für eine Wertung braucht es mindestens einen Mitspieler.', 'A rated game needs at least one other player.');
    const bots = msg.bots == null ? [] : msg.bots;
    if (!Array.isArray(bots) || bots.length > players - 1 || !bots.every(isObject)) fail('bad-request');
    const wishes = bots.map((b) => this._bot(pack, b.character, b.level));
    const cfg = { pack, name: this._tableName(player), players, options: withoutOnce(pack.manifest, this._options(pack, msg.options)),   // gewertet wird nur, was niemand vorher kannte
      rounds: this._rounds(pack, players, msg.rounds), listed: false };
    this._mustBeFree(player);
    this._limitCreate(link);
    if (player.lobby) this._leave(player, null);
    const lobby = this._open(player, cfg);
    wishes.forEach((wish, i) => this._seatBot(lobby, i + 1, wish));
    this._start(lobby, { link, rid });
  }

  onLeave(link, msg, rid) {
    this._lobbyOf(link.player);
    this._leave(link.player, 'left', { link, rid });
  }

  _lobbyOf(player) { return player.lobby || fail('not-seated'); }

  /** reason null: ohne Nachricht (Tischwechsel, Verbindung weg). */
  _leave(player, reason, answer) {
    const { lobby } = player;
    const seat = this._seatOf(lobby, player);
    player.lobby = null;
    this.clock.clearTimeout(player.offlineTimer);
    if (reason) this._toPlayer(player, { t: 'lobby.left', reason }, answer);
    if (!player.links.size) this.players.delete(player.id);

    if (lobby.state === 'playing') {
      this._seatBot(lobby, seat);
      lobby.seats[seat].substitute = true;
    } else lobby.seats[seat] = { kind: 'open' };

    const rest = this._humans(lobby);
    if (lobby.hostId === player.id && rest.length) lobby.hostId = (rest.find((p) => p.links.size) || rest[0]).id;
    if (lobby.state === 'playing') {
      if (lobby.module) this._tell([lobby.module], 'tableLeft', lobby, player, seat);
      lobby.match.leave(seat); // Geht der letzte Mensch, endet hier die Partie
    }
    if (!rest.length && !(lobby.managed && lobby.state === 'open')) this._close(lobby); else this._lobbyChanged(lobby);
  }

  _close(lobby) {
    if (!this.lobbies.delete(lobby.id)) return;
    this.codes.delete(lobby.code);
    this.clock.clearTimeout(lobby.startTimer);
    lobby.match?.stop();
    for (const p of this._humans(lobby)) {
      p.lobby = null;
      this.clock.clearTimeout(p.offlineTimer);
      this._toPlayer(p, { t: 'lobby.left', reason: 'closed' });
      if (!p.links.size) this.players.delete(p.id);
    }
    if (lobby.module) this._tell([lobby.module], 'tableClosed', lobby);
    if (lobby.listed) this._listChanged();
  }

  /* ------------------------------------------------------ Gastgeber */

  _hosted(link) {
    const lobby = this._lobbyOf(link.player);
    if (lobby.hostId !== link.player.id) fail('not-host');
    if (lobby.state === 'playing') fail('already-playing');
    if (lobby.state !== 'open') fail('bad-request', 'Die Partie ist vorbei. Öffne den Tisch erst wieder mit „Revanche“.', 'The match is over. Reopen the table with "rematch" first.');
    lobby.touched = this.clock.now();
    return lobby;
  }

  onSeat(link, msg, rid) {
    const lobby = this._hosted(link);
    const seat = int(msg.seat, 0, lobby.seats.length - 1, 'seat');
    if (lobby.seats[seat].kind === 'human') fail('bad-request', 'Auf diesem Platz sitzt jemand.', 'Someone is sitting there.');
    if (msg.to === 'open') lobby.seats[seat] = { kind: 'open' };
    else if (msg.to === 'ai') this._seatBot(lobby, seat, this._bot(lobby.pack, msg.character, msg.level));
    else fail('bad-request');
    this._lobbyChanged(lobby, { link, rid });
  }

  async onConfig(link, msg, rid) {
    let lobby = this._hosted(link);
    if (lobby.module) fail('bad-request', 'An diesem Tisch stehen die Regeln fest.', 'The rules of this table are fixed.');
    const next = {};
    if (msg.options !== undefined) next.options = this._options(lobby.pack, { ...lobby.options, ...(isObject(msg.options) ? msg.options : fail('bad-request')) });
    if (msg.name !== undefined) next.name = this._tableName(link.player, msg.name);
    if (msg.help !== undefined) next.help = this._help(msg.help);
    if (msg.players !== undefined) next.players = this._players(lobby.pack, msg.players, next.options || lobby.options); else if (next.options) this._players(lobby.pack, lobby.seats.length, next.options);   // die neue Spielart muss zur Zahl der Plätze passen
    const seats = next.players ?? lobby.seats.length;
    if (msg.rounds !== undefined) next.rounds = this._rounds(lobby.pack, seats, msg.rounds);
    else if (!roundChoices(lobby.pack.manifest, seats).choices.includes(lobby.rounds)) next.rounds = this._rounds(lobby.pack, seats);   // andere Sitzzahl, andere Rundenzahlen
    const password = msg.password === undefined ? undefined : this._password(msg.password);
    if (password) {
      // Wer an einem öffentlichen Tisch sitzt, soll nicht plötzlich in einem privaten Raum mit freiem Text sein.
      if (lobby.listed && !lobby.secret && this._humans(lobby).length > 1) fail('bad-request', 'Mit Gästen am Tisch lässt sich kein Passwort mehr setzen. Eröffne dafür einen neuen Tisch.', 'You cannot add a password while guests are seated. Open a new table instead.');
      this._limit('create', link.player.id);
      const { player } = link;
      next.secret = await hashPassword(password);
      if (!this._stillHere(link, player)) return;
      if (this._hosted(link) !== lobby || (lobby.listed && !lobby.secret && this._humans(lobby).length > 1)) fail('stale');
    } else if (password === null) next.secret = null;
    lobby = this._hosted(link);
    if (next.players !== undefined) {
      const humans = lobby.seats.filter((s) => s.kind === 'human');
      const bots = lobby.seats.filter((s) => s.kind === 'ai');
      if (humans.length > next.players) fail('bad-request', 'Es sitzen schon mehr Menschen am Tisch.', 'More people are already seated.');
      lobby.seats = Array.from({ length: next.players }, (_, i) => humans[i] || bots[i - humans.length] || { kind: 'open' });
      delete next.players;
    }
    if (lobby.quick) lobby.quick = false; // Wer selbst einstellt, startet auch selbst
    Object.assign(lobby, next);
    this._lobbyChanged(lobby, { link, rid });
  }

  onKick(link, msg, rid) {
    const lobby = this._hosted(link);
    const target = this._humans(lobby).find((p) => p.id === msg.playerId);
    if (!target) fail('not-found', 'Diese Person sitzt nicht am Tisch.', 'This person is not at the table.');
    if (target === link.player) fail('bad-request', 'Dich selbst kannst du nicht entfernen. Verlasse einfach den Tisch.', 'You cannot remove yourself. Just leave the table.');
    // Unter Freunden (privater Tisch) kann man wieder eingeladen werden, an offenen Tischen nicht.
    if (!lobby.secret && lobby.listed) lobby.banned.add(target.id);
    this._leave(target, 'kicked');
    this.codes.delete(lobby.code); // der alte Einladungscode gilt nicht mehr
    lobby.code = this._freeCode();
    this.codes.set(lobby.code, lobby);
    this._lobbyChanged(lobby, { link, rid });
  }

  onStart(link, msg, rid) { this._start(this._hosted(link), { link, rid }); }

  /** Schnellpartie: startet kurz nach dem letzten Gast von selbst, auch wenn der Gastgeber träumt. */
  _planQuickStart(lobby) {
    const full = lobby.quick && lobby.state === 'open' && lobby.seats.every((s) => s.kind !== 'open') && this._humans(lobby).length > 1;
    if (full === (lobby.startsAt !== null)) return;
    this.clock.clearTimeout(lobby.startTimer);
    lobby.startsAt = full ? this.clock.now() + this.times.quickStart : null;
    if (full) lobby.startTimer = this._after(this.times.quickStart, () => { if (this.lobbies.has(lobby.id) && lobby.startsAt !== null) this._start(lobby); });
  }

  /* ========================================================== Partie */

  _start(lobby, answer) {
    lobby.seats.forEach((s, i) => { if (s.kind === 'open') this._seatBot(lobby, i); });
    this.clock.clearTimeout(lobby.startTimer);
    Object.assign(lobby, { startsAt: null, state: 'playing', lastMatch: null, touched: this.clock.now() });
    const id = randomUUID();
    const people = lobby.seats.map((s) => s.player || null);
    const match = new Match({
      pack: lobby.pack, options: lobby.options, rounds: lobby.rounds, single: lobby.single, timed: lobby.managed, clock: this.clock, think: this.think, pace: this.pace, times: this.matchTimes,
      spare: { level: 2, brainFile: lobby.pack.brainFile },
      seats: lobby.seats.map((s) => (s.kind === 'human' ? { playerId: s.player.id, online: s.player.links.size > 0 } : { level: s.level, brainFile: s.character.brainFile || lobby.pack.brainFile })),
      on: {
        send: (seat, msg) => {
          const mine = lobby.answer?.player === people[seat] ? lobby.answer : undefined;
          if (mine) lobby.answer = null;
          this._toPlayer(people[seat], msg, mine);
        },
        seats: () => { if (lobby.match === match) this._lobbyChanged(lobby); },
        done: ({ complete }) => this._matchDone(lobby, match, id, complete).catch((error) => this.log(`Fehler: ${error.stack}`)),
        crash: (error) => this._matchCrashed(lobby, match, error),
      },
    });
    lobby.match = match;
    this._setPace(lobby);
    people.forEach((p, i) => { if (p) match.setHelp(i, this._helpFor(lobby, p)); });
    this._lobbyChanged(lobby, answer);
    match.start();
  }

  _playing(player) {
    const lobby = this._lobbyOf(player);
    if (!lobby.match) fail('stale');
    lobby.touched = this.clock.now();
    return { lobby, match: lobby.match, seat: this._seatOf(lobby, player) };
  }

  /** Eigenes Tempo gibt es nur, wenn ein Mensch allein gegen KI spielt. Zu mehreren gilt für alle dasselbe. */
  _setPace(lobby) {
    const people = this._humans(lobby);
    lobby.match.pace = this.pace * (people.length === 1 && !lobby.managed ? people[0].pace ?? 1 : 1);
  }

  _helpFor(lobby, player) { return lobby.help === 'frei' ? cleanHelp(player.help) : lobby.help; }

  /** Eigene Spielhilfe. Sie wirkt nur an Tischen, die das jedem selbst überlassen. */
  onHelp(link, msg, rid) {
    if (!HELP.includes(msg.value)) fail('bad-request');
    const { player } = link; player.help = msg.value; const { lobby } = player;
    if (lobby?.match) lobby.match.setHelp(this._seatOf(lobby, player), this._helpFor(lobby, player), true);
    this._ok(link, rid);
  }

  /** Unerlaubter Versuch bei abgeschalteter Spielhilfe. */
  onTry(link, msg, rid) {
    const { lobby, match, seat } = this._playing(link.player);
    const id = string(msg.id, 80, 'id');
    if (!Number.isSafeInteger(msg.seq)) fail('bad-request');
    lobby.answer = { player: link.player, link, rid };
    try { match.attempt(seat, msg.seq, id); } finally { lobby.answer = null; }
  }

  onPace(link, msg, rid) {
    const { value } = msg;
    if (typeof value !== 'number' || !(value >= 0.05 && value <= 4)) fail('bad-request');
    const { player } = link;
    player.pace = value;
    if (player.lobby?.match) this._setPace(player.lobby);
    this._ok(link, rid);
  }

  onAct(link, msg, rid) {
    const { lobby, match, seat } = this._playing(link.player);
    const action = string(msg.action, 60, 'action');
    if (!Number.isSafeInteger(msg.seq)) fail('bad-request');
    lobby.answer = { player: link.player, link, rid }; // die nächste game-Nachricht an diesen Spieler trägt rid
    try { match.act(seat, msg.seq, action); } finally { lobby.answer = null; }
  }

  /** Echtzeit: Der Stand ist angekommen. Ohne Antwort, denn gemessen wird nur die Laufzeit. */
  onSeen(link, msg) { const { player } = link; const match = player.lobby?.match; if (match && Number.isSafeInteger(msg.seq)) match.seen(this._seatOf(player.lobby, player), msg.seq); }

  onReady(link, msg, rid) {
    const lobby = this._lobbyOf(link.player);
    lobby.touched = this.clock.now();
    const seat = this._seatOf(lobby, link.player);
    if (lobby.state === 'playing') {
      lobby.match.ready(seat);
      if (rid !== undefined) link.send({ t: 'lobby', rid, lobby: this._lobbyView(lobby) });
    } else {
      lobby.seats[seat].ready = msg.ready !== false;
      this._lobbyChanged(lobby, { link, rid });
    }
  }

  onRematch(link, msg, rid) {
    const lobby = this._lobbyOf(link.player);
    if (lobby.state === 'playing') fail('already-playing');
    if (lobby.managed || lobby.last) fail('bad-request', 'An diesem Tisch gibt es keine Revanche.', 'There is no rematch at this table.');
    if (lobby.state === 'done') {
      this._reopen(lobby);
      for (const s of lobby.seats) if (s.kind === 'human') s.ready = false;
    }
    lobby.touched = this.clock.now();
    lobby.seats[this._seatOf(lobby, link.player)].ready = true;
    this._lobbyChanged(lobby, { link, rid });
  }

  /** Zurück in die Vorbereitung. Plätze, die eine KI übernommen hatte, werden wieder frei. */
  _reopen(lobby) {
    lobby.state = 'open';
    lobby.match = null;
    lobby.lastMatch = null;
    lobby.quick = false;
    lobby.seats = lobby.seats.map((s) => (s.substitute ? { kind: 'open' } : s));
    for (const p of this._humans(lobby)) if (!p.links.size) this._wentOffline(p);
  }

  async _matchDone(lobby, match, id, complete) {
    const { totals, placement, moved, left } = match.standing(complete);
    lobby.state = 'done';
    lobby.touched = this.clock.now();
    if (lobby.module) this._tell([lobby.module], 'tableDone', lobby, match, { totals, placement, left, complete });
    const humans = match.seats.filter((s) => s.playerId).map((s) => s.playerId);
    const solo = humans.length === 1;
    let rating = null;
    let unrated = null;
    if (!complete && !(solo && moved)) unrated = { code: 'aborted', text: { de: 'Die Partie wurde nicht zu Ende gespielt und zählt nicht.', en: 'The match was not finished and does not count.' } };
    else if (this.rated) {
      const at = this.clock.now();
      const day = new Date(at).toISOString().slice(0, 10);
      try {
        const result = await this.store.recordMatch({
          id, game: lobby.pack.id, mode: solo ? 'solo' : 'online', at, day, month: day.slice(0, 7),
          group: solo ? null : await sha256(humans.slice().sort().join(' ')), dailyLimit: DAILY_LIMIT,
          seats: match.seats.map((s, i) => ({ playerId: s.playerId, fixed: s.playerId ? null : AI_RATING[s.level], place: placement[i], points: totals[i], ...(match.table.teams ? { team: match.table.teams[i] } : {}), ...(match.seats.length === 1 ? { won: match.won() } : {}) })),
        }, rate);
        if (result.rated) rating = result.changes;
        else unrated = { code: 'daily-limit', text: { de: `In dieser Runde zählen höchstens ${DAILY_LIMIT} Partien am Tag. Diese war außer Konkurrenz.`, en: `Only ${DAILY_LIMIT} matches a day count with the same people. This one was just for fun.` } };
      } catch (error) {
        this.log(`Partie konnte nicht gespeichert werden: ${error.stack}`);
        unrated = { code: 'server', text: { de: 'Die Wertung konnte nicht gespeichert werden.', en: 'The rating could not be saved.' } };
      }
    }
    if (lobby.match !== match || !this.lobbies.has(lobby.id)) return;
    lobby.lastMatch = { t: 'match', totals, placement, rating, unrated };
    for (const p of this._humans(lobby)) this._toPlayer(p, lobby.lastMatch);
    if (!complete) { this._close(lobby); return; }
    this._lobbyChanged(lobby);
    for (const p of this._humans(lobby)) if (!p.links.size) this._wentOffline(p);
  }

  /** Ein Spielpaket hat einen Fehler geworfen: nur dieser Tisch ist betroffen. */
  _matchCrashed(lobby, match, error) {
    this.log(`Partie abgebrochen, Fehler im Spiel „${lobby.pack.id}“: ${error.stack}`);
    if (lobby.match !== match) return;
    this._reopen(lobby);
    if (lobby.module) this._tell([lobby.module], 'tableCrashed', lobby);
    const text = { de: 'Im Spiel ist ein Fehler aufgetreten. Die Partie wurde abgebrochen und zählt nicht.', en: 'The game ran into an error. The match was cancelled and does not count.' };
    for (const p of this._humans(lobby)) this._toPlayer(p, { t: 'error', code: 'server', text });
    this._lobbyChanged(lobby);
  }

  /* ============================================================ Chat */

  onChat(link, msg, rid) {
    const { player } = link;
    const lobby = this._lobbyOf(player);
    const out = { t: 'chat', id: `c${randomText(6)}`, from: { id: player.id, name: player.name, seat: this._seatOf(lobby, player) } };
    if (msg.phrase != null) {
      const id = string(msg.phrase, 60, 'phrase');
      if (!this.phrases.has(id) && !(lobby.pack.manifest.phrases || []).some((p) => p.id === id)) fail('not-found', 'Diesen Satz kennt der Server nicht.', 'Unknown phrase.');
      out.phrase = id;
    } else {
      if (!this._freeText(lobby)) fail('phrases-only');
      out.text = chatText(msg.text);
    }
    const now = this.clock.now();
    player.chats = player.chats.filter((at) => at > now - 10000);
    if (player.chats.length >= 5) fail('rate', 'Höchstens fünf Nachrichten in zehn Sekunden.', 'Five messages in ten seconds at most.');
    player.chats.push(now);
    lobby.touched = now;
    out.at = now;
    const receivers = this._humans(lobby);
    this.remember(out.id, { text: out.text ?? `[${out.phrase}]`, from: player.id, name: player.name, game: lobby.pack.id, at: now, seen: new Set(receivers.map((p) => p.id)), reported: new Set() });
    for (const p of receivers) this._toPlayer(p, out, { link, rid });
  }

  /** Merkt sich eine Nachricht eine Stunde lang, damit man sie melden kann. */
  remember(id, entry) { this.chatLog.set(id, entry); if (this.chatLog.size > 4000) this.chatLog.delete(this.chatLog.keys().next().value); }

  async onReport(link, msg, rid) {
    const { player } = link;
    const entry = this.chatLog.get(string(msg.chatId, 40, 'chatId'));
    if (!entry || !entry.seen.has(player.id) || entry.from === player.id) fail('not-found', 'Diese Nachricht lässt sich nicht mehr melden.', 'This message can no longer be reported.');
    const reason = msg.reason == null || msg.reason === '' ? null : chatText(msg.reason);
    if (!entry.reported.has(player.id)) {
      this._limit('report', player.id);
      entry.reported.add(player.id);
      await this.store.addReport({ at: this.clock.now(), game: entry.game, reporterId: player.id, offenderId: entry.from, offenderName: entry.name, text: entry.text, reason });
      this.log(`Neue Meldung eingegangen. Ansehen mit: node server/verwalten.mjs meldungen`);
      this.reported?.({ text: entry.text, name: entry.name, id: entry.from, wo: entry.game, at: entry.at, reason });
    }
    this._ok(link, rid);
  }

  /* ===================================================== Bestenliste */

  async onBoard(link, msg, rid) {
    const { player } = link;
    const pack = this._game(msg.game);
    if (!['online', 'solo'].includes(msg.mode) || !['world', 'country'].includes(msg.scope) || !['all', 'month'].includes(msg.period)) fail('bad-request');
    let land = null;
    if (msg.scope === 'country') {
      land = country(msg.country) || player.country;
      if (!land) fail('bad-request', 'Wähle in deinem Profil erst ein Land aus.', 'Choose a country in your profile first.');
    }
    this._limit('board', link.id);
    const period = msg.period === 'all' ? 'all' : new Date(this.clock.now()).toISOString().slice(0, 7);
    link.send({ t: 'board', ...(rid === undefined ? {} : { rid }), ...await this.store.board({ game: pack.id, mode: msg.mode, period, country: land, playerId: player.id, limit: 100, by: this._alone(pack) ? 'best' : 'rating' }) });
  }

  /* ======================================================== Aufräumen */

  _sweepLater() {
    this.sweepTimer = this._after(this.times.sweep, async () => {
      this._sweepLater();
      await this.sweep();
    });
  }

  async sweep() {
    const now = this.clock.now();
    for (const b of Object.values(this.buckets)) b.sweep();
    for (const [id, c] of this.chatLog) if (c.at < now - 3600000) this.chatLog.delete(id);
    for (const m of this.modules) m.sweep?.(now);
    for (const lobby of [...this.lobbies.values()]) {
      const idle = now - lobby.touched;
      if (lobby.state === 'open' ? idle > this.times.idleLobby : lobby.state === 'done' ? idle > this.times.doneLobby : idle > this.times.idleSolo) {
        if (lobby.state === 'playing') for (const p of this._humans(lobby)) this._leave(p, 'closed');
        else this._close(lobby);
      }
    }
    if (!this.prunedAt || now - this.prunedAt > 86400000) { this.prunedAt = now; await this.store.prune(now); }
  }

  /** Sagt allen Bescheid und trennt sie. Laufende Partien zählen nicht. */
  shutdown() {
    this._tell(this.modules, 'shutdown');
    this.clock.clearTimeout(this.sweepTimer);
    this.clock.clearTimeout(this.listTimer);
    for (const lobby of this.lobbies.values()) { lobby.match?.stop(); this.clock.clearTimeout(lobby.startTimer); }
    const text = { de: 'Der Server wird neu gestartet. Gleich geht es weiter.', en: 'The server is restarting. Back in a moment.' };
    for (const link of [...this.links]) {
      link.send({ t: 'error', code: 'server', text });
      link.open = false;
      this.clock.clearTimeout(link.helloTimer);
      link.conn.close(1012, 'Neustart');
    }
    this.links.clear();
    for (const p of this.players.values()) this.clock.clearTimeout(p.offlineTimer);
    this.lobbies.clear();
    this.players.clear();
  }
}

/** Nachrichtentyp → Methode. Eine Map, damit "constructor" und Ähnliches nichts trifft. */
const HANDLERS = new Map(Object.entries({
  hello: Hub.prototype.onHello,
  profile: Hub.prototype.onProfile,
  ping: Hub.prototype.onPing,
  forget: Hub.prototype.onForget,
  'lobbies.watch': Hub.prototype.onWatch,
  'lobbies.unwatch': Hub.prototype.onUnwatch,
  'lobby.create': Hub.prototype.onCreate,
  'lobby.join': Hub.prototype.onJoin,
  'lobby.quick': Hub.prototype.onQuick,
  'lobby.solo': Hub.prototype.onSolo,
  'lobby.leave': Hub.prototype.onLeave,
  'lobby.seat': Hub.prototype.onSeat,
  'lobby.config': Hub.prototype.onConfig,
  'lobby.kick': Hub.prototype.onKick,
  'lobby.start': Hub.prototype.onStart,
  act: Hub.prototype.onAct,
  seen: Hub.prototype.onSeen,
  try: Hub.prototype.onTry,
  help: Hub.prototype.onHelp,
  pace: Hub.prototype.onPace,
  ready: Hub.prototype.onReady,
  rematch: Hub.prototype.onRematch,
  chat: Hub.prototype.onChat,
  report: Hub.prototype.onReport,
  board: Hub.prototype.onBoard,
}));
