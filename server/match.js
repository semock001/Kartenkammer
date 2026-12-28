/*
 * Eine laufende Partie: taktet den Tisch, führt Zeitlimits, lässt die KI für
 * freie, verlassene und verpasste Plätze ziehen und zählt mit, wer wirklich
 * gespielt hat. Weiß nichts von Verbindungen, Lobbys oder der Datenbank.
 *
 * Der Runner aus core/runtime.js passt hier nicht: Er benutzt feste Wecker und
 * lässt Fehler eines Spielpakets durchschlagen. Auf dem Server darf ein
 * defektes Paket nur seine eigene Partie beenden.
 */
import { Table, RuleError, paceFactor, LiveClock, livePace } from '../core/runtime.js';
import { fail, ProtocolError } from './errors.js';
import { placements } from './rating.js';
import { randomInt } from './zufall.js';

export const TIMES = {
  turn: 45000,          // je Zug, 0: ohne Zeitlimit, auch zwischen den Runden
  turnTotal: 180000,    // ein Sitz höchstens so lange am Stück, auch mit vielen kleinen Aktionen
  grace: 500,           // Zugabe für die Laufzeit im Netz
  roundBreak: 25000,    // Pause zwischen den Runden
  offline: 60000,       // dann übernimmt die KI
  abandoned: 15 * 60000, // niemand mehr verbunden: Partie gilt als verlassen
  aiDelay: 750,         // Bedenkzeit einer KI fürs Auge
  even: 250,            // Echtzeit: so viel Verzögerung einer langsamen Leitung wird höchstens ausgeglichen
};

/* ------------------------------------------------------------- Zufall */

/**
 * Zufall aus dem Betriebssystem. Der Zufall des Kerns hat einen Startwert mit
 * 32 Bit: Wer sein Blatt kennt, könnte alle Startwerte durchprobieren und die
 * Karten der anderen ausrechnen.
 */
function secureRng() {
  const pool = new Uint32Array(256);
  let i = pool.length;
  const next = () => {
    if (i >= pool.length) { crypto.getRandomValues(pool); i = 0; }
    return pool[i++];
  };
  const rng = () => ((next() >>> 5) * 67108864 + (next() >>> 6)) / 9007199254740992;
  rng.int = (n) => Math.floor(rng() * n);
  rng.pick = (list) => list[Math.floor(rng() * list.length)];
  Object.defineProperty(rng, 'state', { get: next, set() {} });
  rng.secure = true;
  return rng;
}

class ServerTable extends Table {
  _startRound() {
    if (!this.rng.secure) this.rng = secureRng();
    const events = super._startRound();
    // Der Konstruktor von Table verwirft die Ereignisse der ersten Runde (z. B. "deal").
    Object.defineProperty(this, 'startEvents', { value: events, configurable: true, enumerable: false });
    return events;
  }
}

/* -------------------------------------------------------------- Partie */

export class Match {
  /**
   * @param {object} cfg
   *  pack      { game, manifest, gameFile }
   *  options, rounds, single   single: genau so viele Runden, auch wenn das Spiel sonst bis zu einem Punktziel geht
   *  timed     true: Zeitlimits auch dann, wenn nur noch ein Mensch am Tisch sitzt (im Turnier warten andere Tische)
   *  seats     je Sitz { playerId } oder { level, brainFile }
   *  spare     { level, brainFile }  spielt für Menschen, die fehlen
   *  clock, think, pace, times
   *  on        { send(seat, nachricht), seats(), done({ complete }), crash(error) }
   */
  constructor(cfg) {
    this.pack = cfg.pack;
    this.clock = cfg.clock;
    this.think = cfg.think;
    this.pace = cfg.pace ?? 1;
    this.times = { ...TIMES, ...cfg.times };
    this.on = cfg.on;
    this.spare = cfg.spare;
    this.timed = !!cfg.timed;
    this.seats = cfg.seats.map((s) => ({
      playerId: s.playerId ?? null, level: s.level, brainFile: s.brainFile ?? null,
      online: s.online !== false, left: false,
      away: false,   // KI spielt, bis der Mensch zurückkommt
      pilot: false,  // KI spielt nur diesen einen Zug zu Ende
      missed: 0, ready: false, own: 0, ai: 0, moved: false, present: 0, offlineTimer: null,
      lag: 0,        // Hin- und Rückweg der Leitung in ms, gemessen nur in Echtzeit
    }));
    this.live = new LiveClock();   // Echtzeit: Wecker der KIs
    this.sent = new Map();         // Echtzeit: wann welcher Stand hinausging, für seen()
    this.config = { game: cfg.pack.game, manifest: cfg.pack.manifest, players: cfg.seats.length, options: cfg.options, rounds: cfg.rounds, single: cfg.single, seed: 0, dealer: randomInt(cfg.seats.length) };
    this.help = cfg.seats.map(() => 'aktiv');   // Spielhilfe je Sitz
    this.table = null;
    this.seq = 0;
    this.token = 0;
    this.turns = new Map();  // Sitz → { since, deadline }, nur Menschen. Mit Bedenkzeit aus dem Spiel dazu { key, span }
    this.breakUntil = null;
    this.paused = false;
    this.over = false;
    this.last = false;       // die laufende Runde ist die letzte
    this.since = null;       // bis hierhin ist die gespielte Zeit gezählt
    this.roundCounted = 0;
    this.timers = { step: null, deadline: null, abandoned: null };
  }

  /* ---------------------------------------------------- von außen */

  start() {
    this._guard(() => {
      this.table = new ServerTable({ ...this.config, help: this.help });
      this.seats.forEach((s, seat) => { if (s.playerId && !s.online) this._startOffline(seat); });
      if (!this._anyoneOnline()) this._pause();
      this._changed(this.table.startEvents);
    });
  }

  /**
   * Zug eines Menschen. In Echtzeit wartet der Zug über die schnellere Leitung so lange, wie die langsamste am
   * Tisch mehr braucht: Alle sehen den Tisch dann gleich spät, und es gewinnt, wer schneller war.
   */
  act(seat, seq, actionId) {
    const wait = this._isLive() ? this._lag() - Math.min(this.times.even, this.seats[seat].lag) : 0; if (wait < 8) { this._act(seat, seq, actionId); return; }
    this.clock.setTimeout(() => {
      if (this.over) return;
      try { this._act(seat, seq, actionId); } catch (error) { if (!(error instanceof ProtocolError)) throw error; if (!this.over) this._guard(() => this.on.send(seat, this.message(seat))); }   // jemand war schneller
    }, wait);
  }

  _isLive() { return !this.over && !!this.table && !!this._guard(() => this.table.live()); }
  /** Die langsamste Leitung am Tisch, höchstens times.even. */
  _lag() { return Math.min(this.times.even, Math.max(0, ...this.seats.filter((s) => s.playerId && !s.left && s.online && !s.away).map((s) => s.lag))); }
  /** Dieser Stand ist beim Spieler angekommen. Daraus ergibt sich, wie lange seine Leitung braucht. */
  seen(seat, seq) { const at = this.sent.get(seq); const s = this.seats[seat]; if (at === undefined || !s) return; const ms = Math.min(1000, this.clock.now() - at); s.lag = Math.round(s.lag ? s.lag * 0.7 + ms * 0.3 : ms); }

  _act(seat, seq, actionId) {
    const { table } = this;
    const open = !this.over && this._guard(() => !table.roundOver && !table.auto());
    if (!open || !(this._guard(() => table.legal(seat)) || []).some((a) => a.id === actionId)) {
      this.back(seat);
      fail(open && seq === this.seq ? 'illegal' : 'stale');
    }
    const s = this.seats[seat];
    const wasAway = s.away;
    if (wasAway) this._takeBack(seat);
    s.missed = 0; s.moved = true; s.own += 1; if (this._isLive()) s.pilot = false;
    this._guard(() => {
      let events;
      try { events = table.act(seat, actionId, this._time()); } catch (error) { if (error instanceof RuleError) fail('stale'); throw error; }
      this._changed(events, seat);
    });
    if (wasAway) this.on.seats();
  }

  /** Stufe der Spielhilfe. tell: gleich zeigen, sonst mit dem nächsten Stand. */
  setHelp(seat, mode, tell = false) {
    this.help[seat] = mode; if (!this.table || this.over) return;
    this.table.setHelp(seat, mode); if (tell && this.seats[seat].online) this._guard(() => this.on.send(seat, this.message(seat)));
  }

  /**
   * Ein Mensch versucht etwas, das nicht erlaubt ist. Ohne Spielhilfe zählt das nur für ihn selbst,
   * bei „Foul“ hat es Folgen, und alle sehen es. Die Frist läuft dabei weiter.
   */
  attempt(seat, seq, id) {
    this.back(seat); if (this.over || seq !== this.seq || this._guard(() => this.table.roundOver || !!this.table.auto())) fail('stale');
    const s = this.seats[seat]; s.missed = 0; s.moved = true;
    this._guard(() => {
      let events; try { events = this.table.attempt(seat, id); } catch (error) { if (error instanceof RuleError) fail('illegal'); throw error; }
      if (this.table.help[seat] === 'faul') this._changed(events); else this.on.send(seat, this.message(seat, events));
    });
  }

  /** Bereit für die nächste Runde, zugleich „ich bin wieder da“. */
  ready(seat) {
    this.back(seat);
    if (this.over || !this.table.roundOver || this.table.over) return;
    this.seats[seat].ready = true;
    this.on.seats();
    this._guard(() => this._go());
  }

  /** Der Mensch meldet sich zurück, die KI gibt den Platz frei. */
  back(seat) {
    if (this.over || !this.seats[seat].away) return;
    this._takeBack(seat);
    this._refresh();
    this.on.seats();
  }

  /**
   * Ist der Platz gerade am Zug, spielt die KI diesen Zug noch zu Ende. Sonst
   * könnte man sich mit ständigem Gehen und Kommen beliebig viel Zeit nehmen.
   */
  _takeBack(seat) {
    const s = this.seats[seat];
    s.away = false; s.missed = 0;
    s.pilot = !this.paused && !!this._guard(() => !this.table.auto() && this.table.turns().includes(seat));
  }

  /** Verbindung da oder weg. Den Stand schickt der Aufrufer dem Zurückkehrer selbst. */
  online(seat, online) {
    const s = this.seats[seat];
    if (s.left || s.online === online) return;
    s.online = online;
    if (this.over) return;
    this.clock.clearTimeout(s.offlineTimer);
    if (!online) {
      this._startOffline(seat);
      if (!this._anyoneOnline()) this._pause(); else this._guard(() => this._go());
      return;
    }
    const wasAway = s.away;
    if (wasAway) this._takeBack(seat);
    if (this.paused) this._resume(seat); else if (wasAway) this._refresh(seat);
  }

  /** Der Mensch verlässt die Partie endgültig. */
  leave(seat) {
    const s = this.seats[seat];
    s.left = true; s.online = false;
    this.clock.clearTimeout(s.offlineTimer);
    if (this.over) return;
    if (!this._humans().length) { this._end(false); return; }
    if (!this._anyoneOnline()) this._pause(); else if (!this.paused) this._refresh();
  }

  /** Die Zeit ist um: Nach der laufenden Runde ist Schluss, mit now sofort. Es zählt der Stand, der dann gilt. */
  finish(now = false) {
    if (this.over) return;
    this.last = true;
    if (now) { this._end(true); return; }
    this.table.rounds = this.table.round;   // so zeigt es auch der Tisch
    this._refresh();
  }

  /** Beendet alles ohne Ergebnis (Lobby geschlossen, Server fährt herunter). */
  stop() {
    this.over = true;
    this.token += 1;
    for (const t of Object.values(this.timers)) this.clock.clearTimeout(t);
    for (const s of this.seats) this.clock.clearTimeout(s.offlineTimer);
  }

  /** Aktueller Stand für einen Sitz, z. B. nach dem Wiederverbinden. */
  message(seat, events = []) {
    this._count();
    const legal = this.over || this.table.auto() ? [] : this.table.legal(seat);
    const span = this._turn(seat)?.span;
    return { t: 'game', seq: this.seq, seat, view: this.table.view(seat), legal, events, deadline: this._deadline(seat), ...(span ? { span } : {}) };
  }

  /** Allein am Tisch: gewonnen, wenn das Spiel es sagt oder über mehrere Runden ein Plus steht. */
  won() { const r = this.table.result; return this.table.rounds > 1 ? this.table.totals[0] > 0 : !!r?.winners?.includes(0); }

  /** Endstand: Plätze und wer als gegangen gilt. */
  standing(complete) {
    const rounds = this.table.history.length;
    const left = this.seats.map((s) => !!s.playerId && (s.left || !complete || s.present * 2 < rounds));
    return { totals: this.table.totals.slice(), left, placement: placements(this.table.totals, left), moved: this.seats.some((s) => s.playerId && s.moved) };
  }

  /* ------------------------------------------------------- Ablauf */

  _humans() { return this.seats.filter((s) => s.playerId && !s.left); }
  _anyoneOnline() { return this._humans().some((s) => s.online); }
  _byAi(seat) { const s = this.seats[seat]; return !s.playerId || s.left || s.away || s.pilot; }
  /** Zeitlimits gibt es nur, wenn jemand auf jemanden wartet. */
  _timed() { return this.times.turn > 0 && (this.timed || this._humans().length > 1); }

  _guard(fn) {
    try { return fn(); } catch (error) {
      if (error instanceof ProtocolError) throw error; // Antwort an den Spieler, kein Paketfehler
      this.stop();
      this.on.crash(error);
      return undefined;
    }
  }

  _later(name, ms, fn) {
    this.clock.clearTimeout(this.timers[name]);
    this.timers[name] = this.clock.setTimeout(() => { if (!this.over) this._guard(fn); }, ms);
  }

  _changed(events, actor = null) {
    if (this.over) return;
    this.seq += 1;
    if (this.table.roundOver) this._countRound();
    this._plan(actor);
    this._sendAll(events);
    this._go();
  }

  /** Neue Fristen, gleicher Stand: jemand kam, ging oder wurde abgelöst. */
  _refresh(except) {
    this._guard(() => {
      if (this.over || this.paused) return;
      this._plan();
      this._sendAll([], except);
      this._go();
    });
  }

  _time() { this._count(); return { now: this.clock.now(), lag: this._lag() }; }
  /** Zählt die gespielte Zeit der Runde weiter (Table.time). Solange niemand verbunden ist, vergeht keine. */
  _count() { const now = this.clock.now(); if (this.since != null && !this.paused && !this.table.roundOver) this.table.time += Math.max(0, now - this.since); this.since = now; }

  _sendAll(events, except) {
    if (this._isLive()) { this.sent.set(this.seq, this.clock.now()); this.sent.delete(this.seq - 60); }
    this.seats.forEach((s, seat) => { if (s.playerId && !s.left && s.online && seat !== except) this.on.send(seat, this.message(seat, events)); });
  }

  /** War der Mensch in dieser Runde am Platz oder hat überwiegend die KI gespielt? */
  _countRound() {
    if (this.roundCounted === this.table.round) return;
    this.roundCounted = this.table.round;
    for (const s of this.seats) {
      if (s.playerId && !s.left && (s.own || s.ai ? s.own >= s.ai : !s.away)) s.present += 1;
      s.own = 0; s.ai = 0; s.ready = false; s.pilot = false;
    }
  }

  /** Legt fest, wer bis wann dran ist. */
  _plan(actor = null) {
    const { table, turns } = this;
    const now = this.clock.now();
    const timed = this._timed();
    if (table.roundOver) {
      turns.clear();
      this.breakUntil = timed && !table.over ? this.breakUntil ?? now + this.times.roundBreak : null;
      return;
    }
    this.breakUntil = null;
    if (table.auto()) { turns.clear(); for (const s of this.seats) s.pilot = false; return; }
    const who = table.turns();
    this.seats.forEach((s, seat) => { if (!who.includes(seat)) { s.pilot = false; turns.delete(seat); } });
    for (const seat of who) {
      const limit = this._byAi(seat) ? null : table.limit(seat);
      if ((!timed && !limit) || this._byAi(seat)) { turns.delete(seat); continue; }
      const entry = turns.get(seat);
      if (limit) { if (entry?.key !== limit.key) { const span = timed ? Math.min(limit.ms, this.times.turn) : limit.ms; turns.set(seat, { since: now, deadline: now + span, key: limit.key, span }); } continue; }   // Hausregel des Spiels: Die Zeit verlängert sich nicht
      if (!entry) turns.set(seat, { since: now, deadline: now + this.times.turn });
      else if (seat === actor) { if (table.live()) entry.since = now; entry.deadline = Math.min(now + this.times.turn, entry.since + this.times.turnTotal); }   // in Echtzeit ist man immer am Zug
    }
  }

  _deadline(seat) {
    if (this.over || this.paused) return null;
    if (this.breakUntil != null) return this.breakUntil;
    return this._turn(seat)?.deadline ?? null;
  }
  /** Die Frist, die dieser Sitz sieht: die eigene, sonst die nächste am Tisch. */
  _turn(seat) { return this.turns.get(seat) || [...this.turns.values()].reduce((a, b) => (a && a.deadline <= b.deadline ? a : b), null); }

  /** Stellt die Wecker für das, was als Nächstes von selbst passiert. */
  _go() {
    if (this.over || this.paused) return;
    const { table, clock } = this;
    this.token += 1;
    clock.clearTimeout(this.timers.step);
    clock.clearTimeout(this.timers.deadline);

    if (table.over || (this.last && table.roundOver)) { this._end(true); return; }
    if (table.roundOver) {
      const waiting = this._humans().filter((s) => s.online && !s.away);
      if (waiting.length && waiting.every((s) => s.ready)) this._later('step', 0, () => this._nextRound());
      else if (this.breakUntil != null) this._later('step', this.breakUntil - clock.now(), () => this._nextRound());
      return;
    }
    const auto = table.auto();
    if (auto) { this._later('step', (auto.delay ?? 700) * this.pace, () => this._changed(table.runAuto(this._time()))); return; }

    if (this.turns.size) this._later('deadline', this._deadline(-1) + this.times.grace - clock.now(), () => this._expired());
    if (table.live() && table.turns().length) { this._liveStep(); return; }
    const seat = table.turns().find((s) => this._byAi(s));
    if (seat !== undefined) this._thinkFor(seat);
    else if (!table.turns().length) throw new Error(`Niemand ist am Zug, aber die Runde läuft noch (Phase ${table.view(-1).phase}).`);
  }

  /** Echtzeit: Es zieht die KI, deren Wecker zuerst klingelt. Sie wartet so viel länger, wie die Menschen den Tisch später sehen. */
  _liveStep() {
    const { token } = this; const level = (seat) => (!this._byAi(seat) ? null : (this.seats[seat].playerId ? this.spare : this.seats[seat]).level || 2);
    const next = this.live.next(this.table, level, this.clock.now(), livePace(this.pace)); if (!next) return;
    this._later('step', Math.max(0, next.at + this._lag() - this.clock.now()), () => { if (token === this.token) this._thinkFor(next.seat, true); });
  }

  _nextRound() { this._changed(this.table.nextRound()); }

  _thinkFor(seat, live = false) {
    const { token } = this;
    const started = this.clock.now();
    const s = this.seats[seat];
    const mind = s.playerId ? this.spare : s;
    const legal = this.table.legal(seat);
    if (!legal.length) throw new Error(`Sitz ${seat} ist am Zug, hat aber keine erlaubte Aktion (Phase ${this.table.view(-1).phase}).`);
    const answer = legal.length === 1 ? Promise.resolve(legal[0].id)
      : Promise.resolve().then(() => this.think({ gameFile: this.pack.gameFile, brainFile: mind.brainFile, manifest: this.pack.manifest, snapshot: this.table.snapshot(), seat, level: mind.level }));
    answer.catch(() => null).then((actionId) => {
      if (token !== this.token || this.over || this.paused) return;
      const wait = live ? 0 : this.times.aiDelay * paceFactor(this.table, seat, this.lastSeat, actionId) * this.pace - (this.clock.now() - started);
      this.lastSeat = seat;
      this._later('step', Math.max(0, wait), () => {
        if (token !== this.token) return;
        // Ersatzzug, wenn die KI zu lange gerechnet oder Unsinn geliefert hat
        const id = legal.some((a) => a.id === actionId) ? actionId : legal[randomInt(legal.length)].id;
        if (s.playerId && !s.left) s.ai += 1;
        this.live.done(seat);
        this._changed(this.table.act(seat, id, this._time()));
      });
    });
  }

  _expired() {
    const now = this.clock.now(); const late = [];
    let changed = false;
    for (const [seat, turn] of this.turns) {
      if (turn.deadline + this.times.grace > now) continue;
      const s = this.seats[seat];
      s.missed += 1;
      const limit = turn.key === undefined ? null : this.table.limit(seat);
      if (limit && s.missed < 3) late.push([seat, limit]); else if (limit || s.missed >= 2) { s.away = true; changed = true; } else s.pilot = true;
      this.turns.delete(seat);
    }
    let moved = false; for (const [seat, limit] of late) {                            // Bedenkzeit vorbei: Der Tisch zieht, wie es das Spiel sagt
      const still = this.table.limit(seat); if (this.over || still?.key !== limit.key || !this.table.legal(seat).some((a) => a.id === still.id)) continue;
      moved = true; this.seats[seat].ai += 1; this._changed(this.table.act(seat, still.id, this._time()), seat);
    }
    if (!moved) this._go();
    if (changed) this.on.seats();
  }

  _startOffline(seat) {
    const s = this.seats[seat];
    this.clock.clearTimeout(s.offlineTimer);
    s.offlineTimer = this.clock.setTimeout(() => {
      if (this.over || s.online || s.left) return;
      s.away = true;
      this._refresh();
      this.on.seats();
    }, this.times.offline);
  }

  /* Ohne verbundenen Menschen ruht der Tisch: Das spart Rechenzeit, und niemand verpasst seine Partie. */
  _pause() {
    if (this.paused) return;
    this._count(); this.paused = true;
    this.token += 1;
    this.turns.clear();
    this.clock.clearTimeout(this.timers.step);
    this.clock.clearTimeout(this.timers.deadline);
    this._later('abandoned', this.times.abandoned, () => this._end(false));
  }

  _resume(seat) {
    this._count(); this.paused = false;
    this.turns.clear();
    this.breakUntil = null;
    this.clock.clearTimeout(this.timers.abandoned);
    this._refresh(seat);
  }

  _end(complete) {
    if (this.over) return;
    this.stop();
    this.on.done({ complete });
  }
}
