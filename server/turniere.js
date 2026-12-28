/*
 * Turniere: Aus Zeitplänen (turnierplan.js) werden Turniere, Leute melden sich
 * an, der Server lost Begegnungen aus (paarung.js), setzt alle an ihre Tische
 * und schreibt mit. Ein Modul am Hub (hub.use), gespielt wird an gewöhnlichen
 * Tischen.
 *
 *   planned → open → closed → checkin → running → done     oder cancelled
 *
 * Der Stand liegt im Arbeitsspeicher und nach jeder Änderung in der Datenbank.
 * Nach einem Neustart geht es dort weiter, angefangene Begegnungen von vorn.
 * „planned“ gibt es nur im Arbeitsspeicher: Solange die Anmeldung nicht offen
 * ist, darf der Betreiber den Plan noch ändern.
 *
 * Es gibt einen einzigen Wecker (_wake), gestellt auf das nächste Ereignis,
 * spätestens auf das nächste Nachsehen (look): Datei, Aufträge, Namen.
 *
 * Nachrichten: docs/PROTOKOLL.md, Zeitpläne: docs/SERVER.md
 */
import { cleanOptions, deviations } from '../core/runtime.js';
import { fail } from './errors.js';
import { string } from './checks.js';
import { ABSENT, DRIFTED, allLegs, allPairs, knockout, knockoutLegs, past, ranking, seatTables, shuffled, tableResult, winners } from './paarung.js';
import { MAX_ALL, checkPlans, edition, nextDates } from './turnierplan.js';
import { randomInt } from './zufall.js';

const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const LOOK = MINUTE;              // so oft wird nach neuen Plänen und Aufträgen gesehen
const COUNTDOWN = 8000;           // wenn alle am Tisch sitzen
const AFTER_TIE = 10000;          // Pause vor der Entscheidungsrunde, damit man das Ergebnis sieht
const DECIDER = 15 * MINUTE;      // so lange darf sie höchstens dauern
const OVERTIME = 5 * MINUTE;      // nach „hoechstens“ für die angefangene Runde
const HICCUP = MINUTE;            // so kurz darf jemand beim Beginn ohne Verbindung sein
const RETURN = 2 * MINUTE;        // nach einem Neustart, bis alle wieder verbunden sind
const FRESH_START = 5 * MINUTE;   // dasselbe, wenn er den Beginn getroffen hat
const TOO_LONG = 2 * HOUR;        // war der Server länger weg, ist das Turnier geplatzt
const CLASH = 3 * HOUR;           // so weit müssen zwei Turniere eines Spielers auseinanderliegen
const BOT_LEVEL = 3;
const SHOW_EVERY = 1500;
const LIST_EVERY = 500;
const MAX_WAITING = 200;
const MAX_TOURNAMENTS = 300;      // gleichzeitig ausgeschrieben
const BEFORE = ['open', 'closed', 'checkin'];
const OVER = ['done', 'cancelled'];

/** Was vom Turnier in der Datenbank steht. Leute kommen getrennt dazu, Tische und Wecker gibt es nur im Speicher. */
const FIELDS = ['name', 'text', 'options', 'help', 'table', 'rounds', 'single', 'goal', 'kind', 'planned', 'legs', 'min', 'max', 'pause', 'wait', 'longest',
  'opensAt', 'closesAt', 'checkinAt', 'startsAt', 'zone', 'endedAt', 'savedAt', 'reason', 'reasonText', 'leg', 'nextAt', 'nextNr', 'order', 'schedule', 'entered', 'waiting'];
const PERSON = ['state', 'lot', 'misses', 'outLeg', 'at', 'checked'];
const pick = (object, keys) => Object.fromEntries(keys.filter((k) => object[k] !== undefined).map((k) => [k, object[k]]));

const random = () => randomInt(2 ** 32) / 2 ** 32;
const settled = (m) => m.state === 'done' || m.state === 'bye';
const allMatches = (t) => t.schedule.flatMap((l) => l.matches);

export class Tournaments {
  /**
   * @param {object} cfg
   *  hub, store
   *  read   async () => { text, stamp } | null: die Datei mit den Zeitplänen. Bei gleichem stamp hat sich nichts geändert
   *  log    (text) => void
   *  rng    () => 0 … 1, für Tests
   */
  constructor({ hub, store = hub.store, read = async () => null, log = hub.log, rng = random }) {
    this.hub = hub;
    this.store = store;
    this.read = read;
    this.log = log;
    this.rng = rng;
    this.clock = hub.clock;
    this.plans = [];
    this.stamp = undefined;
    this.all = new Map();       // id → Turnier: geplante, laufende und seit gestern beendete
    this.skipped = new Set();   // Zeilen, die sich nicht lesen ließen
    this.tables = new Map();    // Lobby-ID → { t, m, lobby, … }
    this.watchers = new Map();  // Verbindung → Spiel oder null (Liste)
    this.viewers = new Map();   // Verbindung → Turnier-ID
    this.dirty = new Set();
    this.lookAt = 0;
    this.closed = false;
    this.handlers = {
      'tournaments.list': (...a) => this.onList(...a),
      'tournaments.watch': (...a) => this.onWatch(...a),
      'tournaments.unwatch': (link, msg, rid) => { this.watchers.delete(link); this.hub._ok(link, rid); },
      'tournament.get': (...a) => this.onGet(...a),
      'tournament.unwatch': (link, msg, rid) => { this.viewers.delete(link); this.hub._ok(link, rid); },
      'tournament.join': (...a) => this.onJoin(...a),
      'tournament.leave': (...a) => this.onLeave(...a),
      'tournament.checkin': (...a) => this.onCheckin(...a),
    };
  }

  /* ================================================ Start und Uhr */

  /** Liest den Stand aus der Datenbank und macht dort weiter. */
  async start() {
    const now = this.clock.now();
    for (const row of await this.store.tournaments(now - DAY)) {
      try {
        if (row.broken) throw new Error(row.broken);
        this.all.set(row.id, this._revive(row));
      } catch (error) {
        this.skipped.add(row.id);
        this.log(`Turnier ${row.id} übersprungen, der Eintrag in der Datenbank ist beschädigt: ${error.message}`);
      }
    }
    const alive = Number(await this.store.note('alive')) || 0;
    for (const t of [...this.all.values()]) this._try(t, () => this._resume(t, now, alive));
    this.lookAt = now;
    await this._run();
  }

  _wake() {
    this.clock.clearTimeout(this.timer);
    if (this.closed) return;
    let at = this.lookAt;
    for (const t of this.all.values()) at = Math.min(at, this._due(t));
    this.timer = this.hub._after(Math.max(50, at - this.clock.now()), () => this._run());   // 50 ms: Auch ein Fehler darf keine Endlosschleife werden
  }

  async _run() {
    try {
      if (this.clock.now() >= this.lookAt) { this.lookAt = this.clock.now() + LOOK; await this.look(); }
      if (!this.closed) for (const t of [...this.all.values()]) this._advance(t);
    } finally { this._wake(); }
  }

  /** Wann geht es mit diesem Turnier von selbst weiter? */
  _due(t) {
    const at = { planned: t.opensAt, open: t.closesAt, closed: t.checkinAt, checkin: t.startsAt, running: t.nextAt }[t.state] ?? Infinity;
    return Math.max(at, t.stuck || 0);
  }

  /** Ein Fehler in einem Turnier hält die anderen nicht auf. Es versucht es in einer Minute noch einmal. */
  _try(t, fn) {
    try { return fn(); } catch (error) { t.stuck = this.clock.now() + MINUTE; this.log(`Turnier ${t.id}: ${error.stack}`); return undefined; }
  }

  _advance(t) {
    this._try(t, () => {
      const now = this.clock.now();
      for (let i = 0; i < 6 && now >= this._due(t); i++) {   // nach einer Pause des Servers können mehrere Schritte fällig sein
        if (t.state === 'planned') this._open(t);
        else if (t.state === 'open') this._close(t);
        else if (t.state === 'closed') { t.state = 'checkin'; this._save(t); for (const p of this._entered(t)) this._note(t, p, { code: 'checkin', startsAt: t.startsAt }); } else if (t.state === 'checkin') this._begin(t);
        else if (t.state === 'running') { t.nextAt = null; this._leg(t); }
      }
    });
  }

  /** Einmal in der Minute: neue Pläne, Aufträge der Kommandozeile, gelöschte Spieler, Lebenszeichen. */
  async look() {
    const now = this.clock.now();
    await this._readPlans();
    this._announce(now);
    for (const order of await this.store.takeOrders()) this._order(order, now);
    await this._names();
    for (const t of [...this.all.values()]) {
      if (OVER.includes(t.state) && Math.max(t.startsAt, t.endedAt || 0) < now - DAY) { this.all.delete(t.id); this._listChanged(); }
      if (t.state === 'running') this._try(t, () => this._orphans(t));
    }
    if ([...this.all.values()].some((t) => t.state === 'running' || (BEFORE.includes(t.state) && t.startsAt < now + TOO_LONG))) await this.store.setNote('alive', now);
  }

  /* ----------------------------------------------------- Zeitpläne */

  async _readPlans() {
    let file;
    try { file = await this.read(); this.unread = null; } catch (error) {
      if (this.unread !== error.message) this.log(`Die Zeitpläne der Turniere lassen sich nicht lesen: ${error.message}. Es gilt der alte Stand.`);
      this.unread = error.message;   // nicht jede Minute dasselbe melden
      return;
    }
    const stamp = file ? file.stamp ?? file.text : null;
    if (stamp === this.stamp) return;
    const first = this.stamp === undefined;
    this.stamp = stamp;
    if (!file) { this.plans = []; if (!first) this.log('Die Datei mit den Zeitplänen ist weg. Neue Turniere gibt es nicht mehr, ausgeschriebene finden statt.'); return; }
    const { plans, problems, hints } = checkPlans(file.text, this.hub.games);
    if (problems.length) {
      this.log(`Die Zeitpläne der Turniere haben Fehler. ${first ? 'Solange werden keine neuen Turniere ausgeschrieben.' : 'Es gilt der alte Stand.'} Prüfen mit: node server/turniere.mjs pruefen`);
      for (const p of problems.slice(0, 20)) this.log(`  ${p}`);
      return;
    }
    for (const h of hints) this.log(`Hinweis: ${h}`);
    this.plans = plans;
    this.log(`Turniere: ${plans.filter((p) => p.active).length} Zeitpläne gelten.`);
  }

  /** Schreibt aus, was die Pläne hergeben: alles, dessen Anmeldung schon offen sein müsste, und je Plan den nächsten Termin danach. */
  _announce(now) {
    const old = [...this.all.values()].filter((t) => t.virtual);
    for (const t of old) this.all.delete(t.id);
    const fresh = [];
    for (const plan of this.plans) {
      if (!plan.active) continue;
      for (let from = now + plan.closes + 1, n = 0; n < 100; n++) {   // wäre die Anmeldung schon zu, lohnt sich das Turnier nicht mehr
        const [at] = nextDates(plan, from);
        if (at === undefined) break;
        from = at + 1;
        const dates = edition(plan, at);
        if (!this.all.has(dates.id) && !this.skipped.has(dates.id)) {
          if (this.all.size >= MAX_TOURNAMENTS) { if (!this.crowded) this.log(`Mehr als ${MAX_TOURNAMENTS} Turniere auf einmal gehen nicht. Der Rest wird später ausgeschrieben.`); this.crowded = true; return; }
          const t = this._fromPlan(plan, dates);
          fresh.push(t);
          this.all.set(t.id, t);
        }
        if (dates.opensAt > now) break;
      }
    }
    this.crowded = false;
    const mark = (list) => JSON.stringify(list.map((t) => t.base));
    if (mark(old) !== mark(fresh)) { this._listChanged(); for (const t of [...old, ...fresh]) this._show(t); }
  }

  _fromPlan(plan, dates) {
    const t = {
      ...dates, virtual: true, plan: plan.id, game: plan.game, state: 'planned',
      name: plan.name, text: plan.text, options: plan.options, help: plan.help, table: plan.table, rounds: plan.rounds, single: plan.single, goal: plan.goal,
      kind: plan.kind, planned: plan.legs, legs: plan.legs, min: plan.min, max: plan.max, pause: plan.pause, wait: plan.wait, longest: plan.longest,
      zone: plan.zone, endedAt: null, reason: null, reasonText: null, leg: 0, nextAt: null, nextNr: 1, order: null, schedule: [], people: [], live: new Map(),
    };
    this._index(t);
    return t;
  }

  /* ------------------------------------------ Datenbank und Speicher */

  _row(t) {
    return {
      id: t.id, plan: t.plan, game: t.game, state: t.state, starts: t.startsAt, data: pick(t, FIELDS),
      people: t.people.map((p) => ({ nr: p.nr, playerId: p.playerId, place: p.place, data: pick(p, PERSON) })),
    };
  }

  /** Zeile → Turnier. Was nicht stimmt, fällt hier auf und nicht mitten im Ablauf. */
  _revive(row) {
    const { data } = row;
    const t = { ...pick(data, FIELDS), id: row.id, plan: row.plan, game: row.game, state: row.state, live: new Map() };
    t.people = row.people.map(({ data: d, ...p }) => ({ ...p, ...pick(d, PERSON) }));
    const whole = [t.table, t.rounds, t.leg, t.nextNr, t.min, t.max, t.startsAt, t.closesAt, t.checkinAt, t.opensAt, t.pause, t.wait, t.longest];
    if (!whole.every(Number.isFinite) || !t.name?.de || !Array.isArray(t.schedule) || !t.schedule.every((l) => Array.isArray(l.matches) && l.matches.every((m) => Array.isArray(m.seats)))
      || !t.people.every((p) => typeof p.state === 'string') || !['swiss', 'ko', 'all'].includes(t.kind) || ![...BEFORE, 'running', ...OVER].includes(t.state)) throw new Error('Es fehlen Angaben.');
    this._index(t);
    return t;
  }

  /** Alles, was sich aus dem Stand ergibt: wer ist wer, Tabelle, die Zeile für die Liste. */
  _index(t) {
    t.mine = new Map(t.people.filter((p) => p.playerId).map((p) => [p.playerId, p]));
    t.byNr = new Map(t.people.map((p) => [p.nr, p]));
    if (t.leg > 0) {
      const came = t.people.filter((p) => p.lot != null && p.state !== 'absent');
      ranking(came, allMatches(t), t.kind === 'ko').forEach((row, i) => Object.assign(t.byNr.get(row.nr), { place: t.state === 'cancelled' ? null : i + 1, row }));
    }
    const first = t.state === 'done' ? t.people.find((p) => p.place === 1) : null;
    t.entered = t.people.filter((p) => p.state !== 'waiting').length;
    t.waiting = t.people.length - t.entered;
    if (!t.leg) t.legs = this._legsFor(t, Math.max(t.min, t.entered));
    t.base = this._info(t, first ? { id: first.playerId, name: first.name } : null);
  }

  _legsFor(t, n) {
    if (t.kind === 'ko') return knockoutLegs(n, t.table);
    if (t.kind === 'all' && n <= MAX_ALL) return allLegs(n);
    return t.planned ?? MAX_ALL - 1;
  }

  /** Speichert den ganzen Stand und sagt allen Bescheid, die zusehen. */
  _save(t) {
    t.savedAt = this.clock.now();
    this._index(t);
    this._listChanged();
    this._show(t);
    if (t.virtual) return Promise.resolve();
    const saved = this.store.saveTournament(this._row(t));
    saved.catch((error) => this.log(`Turnier ${t.id} konnte nicht gespeichert werden: ${error.stack}`));
    return saved;
  }

  /** Namen kommen vom Spieler. Wer sich gelöscht hat oder gelöscht wurde, verschwindet auch hier. */
  async _names() {
    for (const t of [...this.all.values()]) {
      const mine = [...t.mine];   // wer sich während der Abfrage anmeldet, gilt nicht als gelöscht
      const known = await this.store.names(mine.map(([id]) => id));
      let changed = false;
      for (const [id, p] of mine) {
        if (p.playerId !== id) continue;
        const who = known.get(id);
        if (!who) { this._forgetPerson(t, p); changed = true; } else if (who.name !== p.name || who.country !== p.country || who.avatar !== p.avatar) { Object.assign(p, who); changed = true; }
      }
      if (changed) await this._save(t);
    }
  }

  /* =============================================== vor dem Beginn */

  _entered(t) { return t.people.filter((p) => p.state !== 'waiting'); }

  _open(t) { t.virtual = false; t.state = 'open'; this._save(t); }

  _close(t) {
    if (this._entered(t).length < t.min) { this._cancel(t, 'too-few'); return; }
    t.state = 'closed';
    this._save(t);
  }

  _cancel(t, reason, text = null) {
    for (const live of [...t.live.values()]) { this._forgetTable(live); this.hub._close(live.lobby); }
    Object.assign(t, { virtual: false, state: 'cancelled', reason, reasonText: text, nextAt: null, endedAt: this.clock.now() });
    for (const p of t.people) p.place = null;
    this._save(t);
    for (const p of t.people) this._note(t, p, { code: 'cancelled', reason, reasonText: text });
    this.log(`Turnier ${t.id} abgesagt (${reason}).`);
  }

  /** Ist ein Platz frei, rückt der Erste der Warteliste nach. Nur solange die Anmeldung läuft. */
  _moveUp(t) {
    if (t.state !== 'open') return;
    for (let free = t.max - this._entered(t).length; free > 0; free--) {
      const next = t.people.find((p) => p.state === 'waiting');
      if (!next) return;
      next.state = 'in';
      this._note(t, next, { code: 'moved-up' });
    }
  }

  /** Raus aus dem Turnier: vorher spurlos, danach bleibt stehen, was gespielt ist. */
  _drop(t, p) {
    if (BEFORE.includes(t.state)) { t.people = t.people.filter((x) => x !== p); this._moveUp(t); return; }
    if (t.state !== 'running' || p.state === 'out' || p.state === 'waiting') return;
    p.state = 'out';
    p.outLeg ??= t.leg;
    const live = this._liveOf(t, p);
    if (!live) return;
    const player = p.playerId && this.hub.players.get(p.playerId);
    if (player?.lobby === live.lobby) this.hub._leave(player, 'left');
    this.tableChanged(live.lobby);   // auf ihn wartet jetzt niemand mehr
  }

  _forgetPerson(t, p) {
    this._drop(t, p);
    Object.assign(p, { playerId: null, name: null, country: null, avatar: null });
  }

  /** Ein Termin aus den Plänen, der noch gar nicht ausgeschrieben ist: Auch den kann der Betreiber schon absagen. */
  _later(id, now) {
    for (const plan of this.plans) {
      if (!id.startsWith(`${plan.id}-`)) continue;
      const at = nextDates(plan, now, 60).find((ms) => edition(plan, ms).id === id);
      if (at !== undefined) { const t = this._fromPlan(plan, edition(plan, at)); this.all.set(id, t); return t; }
    }
    return undefined;
  }

  _order({ tournament, action, detail }, now) {
    const t = this.all.get(tournament) || (action === 'cancel' && this._later(tournament, now));
    if (!t || OVER.includes(t.state)) { this.log(`Auftrag nicht ausgeführt: Das Turnier ${tournament} gibt es nicht, oder es ist schon vorbei.`); return; }
    if (action === 'cancel') this._cancel(t, 'operator', detail ? String(detail).slice(0, 200) : null);
    else if (action === 'strike') {
      const p = t.byNr.get(Number(detail));
      if (!p) { this.log(`Auftrag nicht ausgeführt: Nummer ${detail} ist in ${tournament} nicht gemeldet.`); return; }
      this._drop(t, p);
      this._save(t);
      this.log(`Turnier ${t.id}: Nummer ${p.nr} gestrichen.`);
    }
  }

  /* ==================================================== der Ablauf */

  _player(p) { return p.playerId ? this.hub.players.get(p.playerId) : undefined; }
  _connected(p) { return !!this._player(p)?.links.size || (p.goneAt != null && this.clock.now() - p.goneAt <= HICCUP); }
  _active(t) { return t.people.filter((p) => p.state === 'here'); }
  _liveOf(t, p) { return [...t.live.values()].find((live) => live.m.seats.some((s) => s.nr === p.nr)); }

  _begin(t) {
    if (!this.hub.games.has(t.game)) { this.log(`Turnier ${t.id}: Das Spiel ${t.game} ist nicht mehr installiert.`); this._cancel(t, 'server'); return; }
    const field = this._entered(t);
    for (const p of field) p.state = p.checked && this._connected(p) ? 'here' : 'absent';
    const here = this._active(t);
    if (here.length < 2) { this._cancel(t, 'too-few'); return; }
    shuffled(field, this.rng).forEach((p, i) => { p.lot = i + 1; });
    if (t.kind === 'all' && here.length > MAX_ALL) t.kind = 'swiss';
    if (t.kind === 'all') t.order = this._byLot(here);
    t.legs = this._legsFor(t, here.length);
    t.state = 'running';
    this._leg(t);
  }

  _byLot(people) { return people.slice().sort((a, b) => a.lot - b.lot).map((p) => p.nr); }

  /** Der nächste Durchgang: auslosen oder setzen, Tische eröffnen. */
  _leg(t) {
    const now = this.clock.now();
    const here = this._active(t);
    if (here.length < 2 || (t.kind !== 'ko' && t.leg >= t.legs)) { this._finish(t); return; }
    const before = past(allMatches(t));
    let tables; let bye = null;
    if (t.kind === 'ko') {
      t.legs = t.leg + knockoutLegs(here.length, t.table);
      ({ tables, bye } = knockout(this._byLot(here), t.table, before, this.rng));
    } else if (t.kind === 'all') {
      const playing = new Set(here.map((p) => p.nr));
      tables = allPairs(t.order, t.leg + 1).map((pair) => pair.filter((nr) => playing.has(nr))).filter((pair) => pair.length);   // wer ausgeschieden ist, wird durch eine KI ersetzt
    } else {
      const order = t.leg ? here.slice().sort((a, b) => a.place - b.place).map((p) => p.nr) : this._byLot(here);
      tables = seatTables(order, t.table, before, this.rng);
    }
    t.leg += 1;
    const matches = tables.map((people, i) => ({
      table: i + 1, state: 'waiting', points: null, placement: null, score: null, diff: null,
      seats: shuffled([...people.map((nr) => ({ nr })), ...Array.from({ length: t.table - people.length }, () => ({ ai: '', level: BOT_LEVEL }))], this.rng),   // Partner und Sitzfolge entscheidet das Los
      ...(t.kind === 'ko' && tables.length === 1 && bye == null ? { final: true } : {}),
    }));
    if (bye != null) matches.push({ table: matches.length + 1, state: 'bye', seats: [{ nr: bye }], points: [0], placement: [1], score: [0], diff: [0] });
    t.schedule.push({ leg: t.leg, startsAt: now, matches });
    for (const m of matches) if (!settled(m)) this._openTable(t, m, now + t.wait);
    this._save(t);
    for (const live of [...t.live.values()]) this._fetch(live);
  }

  /** Eröffnet den Tisch einer Begegnung. Hingesetzt wird erst, wenn alle Tische stehen (_fetch). */
  _openTable(t, m, until) {
    const pack = this.hub.games.get(t.game);
    const lobby = this.hub.openTable(null, {
      module: this, managed: true, single: t.single, pack, name: `${t.name.de}, Tisch ${m.table}`.slice(0, 80), players: t.table,
      options: cleanOptions(pack.manifest, t.options), rounds: t.rounds, help: t.help,
      tournament: { id: t.id, name: t.name, leg: t.leg, legs: t.legs, table: m.table },
      admit: (player) => { const p = t.mine.get(player.id); return !!p && p.state === 'here' && m.seats.some((s) => s.nr === p.nr); },
    });
    m.seats.forEach((s, i) => { if (s.nr == null) { this.hub._seatBot(lobby, i, { level: BOT_LEVEL }); s.ai = lobby.seats[i].character.name; } });
    const live = { t, m, lobby, until, full: null, timer: null, left: new Map(), crashes: 0, first: null };
    this.tables.set(lobby.id, live);
    t.live.set(m.table, live);
    this.tableChanged(lobby);
    return live;
  }

  /** Setzt alle, die gerade frei sind, an ihren Tisch. Wer noch spielt, bekommt eine Nachricht und kann nachkommen. */
  _fetch(live, call = true) {
    const { t, m, lobby } = live;
    for (const { nr } of m.seats.slice()) {
      const p = t.byNr.get(nr);
      const player = p && this._player(p);
      if (!player?.links.size || p.state !== 'here' || this.hub.seatPlayer(lobby, player) || !call) continue;
      this.hub._toPlayer(player, { t: 'tournament.call', id: t.id, name: t.name, leg: t.leg, legs: t.legs, lobbyId: lobby.id, until: live.until });
    }
  }

  _forgetTable(live) {
    this.clock.clearTimeout(live.timer);
    this.tables.delete(live.lobby.id);
    live.t.live.delete(live.m.table);
  }

  /** Vor jedem neuen Stand des Tischs: Sind alle da, geht es gleich los, sonst spätestens zur festen Zeit. */
  tableChanged(lobby) {
    const live = this.tables.get(lobby.id);
    if (!live || lobby.state !== 'open') return;
    const { t, m } = live;
    const seated = new Set(this.hub._humans(lobby).map((player) => t.mine.get(player.id)?.nr));
    const full = m.seats.every((s) => s.nr == null || seated.has(s.nr) || t.byNr.get(s.nr)?.state !== 'here');
    if (full === live.full) return;
    live.full = full;
    this.clock.clearTimeout(live.timer);
    const now = this.clock.now();
    lobby.startsAt = full ? Math.min(Math.max(live.until, now), now + COUNTDOWN) : live.until;
    live.timer = this.hub._after(Math.max(0, lobby.startsAt - now), () => this._play(live));
  }

  /** Es geht los. Für Fehlende spielt eine KI, sie werden Letzte ihres Tischs. */
  _play(live) {
    const { t, m, lobby } = live;
    if (this.tables.get(lobby.id) !== live || lobby.state !== 'open') return;
    if (!live.full) this._fetch(live, false);   // wer inzwischen frei ist, kommt noch mit
    const seated = lobby.seats.map((s) => (s.kind === 'human' ? t.mine.get(s.player.id)?.nr : undefined));
    const missing = m.seats.filter((s) => s.nr != null && !seated.includes(s.nr)).map((s) => s.nr);
    const present = seated.filter((nr) => nr != null);
    if (live.first) {                                              // Entscheidungsrunde: Wer nicht mehr da ist, hat sie verloren
      if (missing.length) { this._decide(live, m.seats.map((s) => (present.includes(s.nr) ? 1 : 0)), null); this.hub._close(lobby); return; }
    } else {
      for (const nr of [...present, ...missing]) {
        const p = t.byNr.get(nr);
        if (!p) continue;
        p.misses = present.includes(nr) ? 0 : (p.misses || 0) + 1;
        if (p.misses >= 2 && p.state === 'here') { p.state = 'out'; p.outLeg ??= t.leg; }
      }
      // Wer wo sitzt, steht erst jetzt fest
      const rest = missing.slice();
      m.seats = lobby.seats.map((s, i) => (seated[i] != null ? { nr: seated[i] } : s.kind === 'ai' ? { ai: s.character.name, level: s.level } : { nr: rest.shift(), gone: 'absent' }));
      if (!present.length) { this._settle(live, { totals: m.seats.map(() => 0) }); this.hub._close(lobby); return; }
    }
    lobby.seats.forEach((s, i) => { if (s.kind === 'open') { this.hub._seatBot(lobby, i, { level: BOT_LEVEL }); lobby.seats[i].substitute = true; } });
    m.state = 'playing';
    live.left = new Map();
    const longest = live.first ? DECIDER : t.longest;
    live.timer = this.hub._after(longest, () => {
      live.timer = this.hub._after(OVERTIME, () => lobby.match?.finish(true));
      lobby.match?.finish();
    });
    this._save(t);
    this.hub._start(lobby);
  }

  /* ----------------------------------------- Nachrichten vom Tisch */

  tableLeft(lobby, player, seat) { const live = this.tables.get(lobby.id); live?.left.set(seat, live.left.size); }

  tableDone(lobby, match, { totals, left }) {
    const live = this.tables.get(lobby.id);
    if (!live) return;
    const { t, m } = live;
    this.clock.clearTimeout(live.timer);
    const gone = m.seats.map((s, i) => (s.gone === 'absent' ? ABSENT : live.left.get(i) ?? (s.nr != null && left[i] ? DRIFTED : null)));
    if (live.first) { this._decide(live, totals, gone); return; }
    const end = { totals, gone, teams: match.table.teams, rounds: match.table.history.length };
    const duel = t.kind === 'ko' && m.seats.length === 2 && m.seats.every((s) => s.nr != null);
    if (!duel || gone.some((g) => g != null) || totals[0] !== totals[1]) { this._settle(live, end); return; }
    // Gleichstand zu zweit im K.-o.: Eine Runde am selben Tisch entscheidet
    live.first = end;
    live.timer = this.hub._after(AFTER_TIE, () => {
      if (this.tables.get(lobby.id) !== live) return;
      Object.assign(live, { until: this.clock.now() + MINUTE, full: null });
      m.state = 'waiting';
      this.hub.reopenTable(lobby, { rounds: 1, single: true });
      this._save(t);
    });
  }

  /** Ende der Entscheidungsrunde. Steht es noch immer gleich, gilt das bessere Los. */
  _decide(live, totals, gone) {
    const { t, m, first } = live;
    const lots = m.seats.map((s) => t.byNr.get(s.nr)?.lot ?? Infinity);
    const { placement } = tableResult({ totals, gone: gone || [] });
    const winner = placement[0] === placement[1] ? (lots[0] < lots[1] ? 0 : 1) : placement.indexOf(1);
    this._settle(live, first, { decider: gone ? totals : null, winner });
  }

  /** Ein Fehler im Spiel: einmal neu versuchen, dann endet die Begegnung unentschieden. */
  tableCrashed(lobby) {
    const live = this.tables.get(lobby.id);
    if (!live) return;
    this.clock.clearTimeout(live.timer);
    live.crashes += 1;
    if (live.crashes > 1) { this._settle(live, live.first || { totals: live.m.seats.map(() => 0) }); this.hub._close(lobby); return; }
    for (const s of live.m.seats) delete s.gone;
    live.m.state = 'waiting';
    Object.assign(live, { until: this.clock.now() + MINUTE, full: null });
  }

  /** Der Tisch ist weg, ohne dass es ein Ergebnis gab. */
  tableClosed(lobby) {
    const live = this.tables.get(lobby.id);
    if (!live) return;
    if (live.first) this._decide(live, [0, 0], null);
    else this._settle(live, { totals: live.m.seats.map(() => 0), gone: live.m.seats.map((s) => (s.nr != null ? DRIFTED : null)) });
  }

  /** Trägt das Ergebnis einer Begegnung ein. War es die letzte des Durchgangs, geht es danach weiter. */
  _settle(live, { totals, teams = null, rounds = 0, gone }, { decider = null, winner = null } = {}) {
    const { t, m } = live;
    gone ||= m.seats.map((s) => (s.gone === 'absent' ? ABSENT : null));
    const { placement, score, diff } = tableResult({ totals, teams, rounds, gone });
    if (winner != null) { const loser = 1 - winner; placement[winner] = 1; placement[loser] = 2; score[winner] = 2; score[loser] = 0; }
    Object.assign(m, { state: 'done', points: totals.slice(), placement, score, diff, ...(teams ? { teams } : {}), ...(decider ? { decider: decider.slice() } : {}) });
    m.seats.forEach((s, i) => { if (s.nr != null && gone[i] != null && gone[i] !== ABSENT) s.gone = 'left'; });
    this._forgetTable(live);
    if (t.kind === 'ko' && !m.final) {
      const on = new Set(winners(m, new Map(t.people.map((p) => [p.nr, p.lot]))));
      for (const { nr } of m.seats) { const p = t.byNr.get(nr); if (p?.state === 'here' && !on.has(nr)) { p.state = 'out'; p.outLeg = t.leg; } }
    }
    if (t.schedule.at(-1).matches.every(settled)) this._legDone(t); else this._save(t);
  }

  _legDone(t) {
    const { matches } = t.schedule.at(-1);
    if (this._active(t).length < 2 || (t.kind === 'ko' ? matches.some((m) => m.final) : t.leg >= t.legs)) { this._finish(t); return; }
    t.nextAt = this.clock.now() + t.pause;
    this._save(t);
    for (const p of this._active(t)) this._note(t, p, { code: 'leg', leg: t.leg + 1, at: t.nextAt });
    this._wake();
  }

  _finish(t) {
    Object.assign(t, { state: 'done', nextAt: null, endedAt: this.clock.now() });
    this._save(t);
    for (const p of t.people) if (p.place != null) this._note(t, p, { code: 'done', place: p.place });
    this.log(`Turnier ${t.id} ist zu Ende.`);
  }

  /** Sicherheitsnetz: Eine offene Begegnung ohne Tisch würde das Turnier für immer aufhalten. */
  _orphans(t) {
    if (t.nextAt != null) return;
    if (!t.schedule.length) { this._leg(t); return; }
    for (const m of t.schedule.at(-1).matches) if (!settled(m) && !t.live.has(m.table)) this._reset(t, m, this.clock.now() + t.wait);
    if (t.schedule.at(-1).matches.every(settled)) this._legDone(t);
  }

  /** Eine Begegnung von vorn, an einem neuen Tisch. */
  _reset(t, m, until) {
    m.seats = m.seats.map((s) => (s.nr != null ? { nr: s.nr } : { ai: '', level: BOT_LEVEL }));
    m.state = 'waiting';
    this._fetch(this._openTable(t, m, until));
  }

  /** Nach einem Neustart. alive: wann der Server zuletzt sicher lief. */
  _resume(t, now, alive) {
    if (OVER.includes(t.state)) return;
    if (t.state !== 'running') {
      if (now - t.startsAt > TOO_LONG) { this._cancel(t, 'server'); return; }
      if (t.startsAt < now + FRESH_START) { t.startsAt = now + FRESH_START; this._save(t); }   // alle müssen sich erst wieder verbinden
      return;
    }
    if (now - Math.max(alive, t.savedAt || 0) > TOO_LONG || !this.hub.games.has(t.game)) { this._cancel(t, 'server'); return; }
    if (t.nextAt != null) { t.nextAt = Math.max(t.nextAt, now + RETURN); return; }
    for (const m of t.schedule.at(-1)?.matches || []) if (!settled(m)) this._reset(t, m, now + RETURN + t.wait);
    this._orphans(t);
    this._save(t);
  }

  /* =============================================== Haken des Hubs */

  arrive(player) {
    for (const t of this.all.values()) {
      const p = t.mine.get(player.id);
      if (!p) continue;
      p.goneAt = null;
      if (t.state !== 'running') continue;
      if (p.checked && this._late(t, p)) { p.state = 'here'; this._save(t); }
      const live = p.state === 'here' && this._liveOf(t, p);
      if (live && live.m.state === 'waiting') this.hub.seatPlayer(live.lobby, player);
    }
  }

  gone(player) { for (const t of this.all.values()) { const p = t.mine.get(player.id); if (p) p.goneAt = this.clock.now(); } }

  profile(player) {
    for (const t of this.all.values()) {
      const p = t.mine.get(player.id);
      if (p) { Object.assign(p, { name: player.name, country: player.country, avatar: player.avatar }); this._index(t); this._show(t); this._listChanged(); }
    }
  }

  async forget(player) {
    for (const link of player.links) this.linkClosed(link);
    for (const t of [...this.all.values()]) {
      const p = t.mine.get(player.id);
      if (p) { this._forgetPerson(t, p); await this._save(t); }
    }
  }

  linkClosed(link) { this.watchers.delete(link); this.viewers.delete(link); }

  welcome(player) {
    const now = this.clock.now();
    const own = [...this.all.values()].filter((t) => t.mine.has(player.id) && t.state !== 'done' && (t.state !== 'cancelled' || t.startsAt > now));
    return { tournaments: own.sort((a, b) => a.startsAt - b.startsAt).slice(0, 5).map((t) => this._infoFor(t, player.id)) };
  }

  shutdown() {
    this.closed = true;
    for (const timer of [this.timer, this.listTimer, this.showTimer, ...[...this.tables.values()].map((live) => live.timer)]) this.clock.clearTimeout(timer);
    return this.store.setNote('alive', this.clock.now());
  }

  /* ================================================== was man sieht */

  /** Zeile der Liste. t ist ein Turnier oder, bei alten, das was in der Datenbank steht. */
  _info(t, winner) {
    const manifest = this.hub.games.get(t.game)?.manifest;
    return {
      id: t.id, plan: t.plan, name: t.name, text: t.text ?? null, game: t.game,
      options: manifest ? Object.fromEntries(deviations(manifest, t.options).map((o) => [o.id, t.options[o.id]])) : {}, help: t.help,
      table: t.table, rounds: t.single || t.rounds < 99 ? (t.goal ? null : t.rounds) : null, goal: t.goal ?? null, kind: t.kind, legs: t.legs, leg: t.leg, nextAt: t.nextAt ?? null,
      state: t.state, reason: t.reason ?? null, reasonText: t.reasonText ?? null, min: t.min, max: t.max, entered: t.entered ?? 0, waiting: t.waiting ?? 0,
      opensAt: t.opensAt, closesAt: t.closesAt, checkinAt: t.checkinAt, startsAt: t.startsAt,
      winner: winner && t.state === 'done' ? { name: winner.name ?? 'Gelöscht', tag: winner.id ? winner.id.slice(-3) : null } : null,
    };
  }

  /** Dieselbe Zeile für einen bestimmten Spieler. Wartet sein Tisch, steht dabei, welcher. */
  _infoFor(t, playerId) {
    const p = t.mine.get(playerId);
    const live = p && t.state === 'running' && this._liveOf(t, p);
    return { ...t.base, me: p ? { state: p.state, place: p.place ?? null, ...(live && live.m.state === 'waiting' ? { lobbyId: live.lobby.id, until: live.until } : {}) } : null };
  }

  /** Alles über ein Turnier. playerId undefined: öffentlich, ohne „you“ und „me“. */
  _view(t, playerId) {
    const open = playerId === undefined;
    const me = open ? null : t.mine.get(playerId);
    const order = t.leg ? t.people.slice().sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity) || a.nr - b.nr) : [...t.people.filter((p) => p.state !== 'waiting'), ...t.people.filter((p) => p.state === 'waiting')];
    return {
      ...(open ? t.base : this._infoFor(t, playerId)),
      entries: order.map((p) => ({
        nr: p.nr, name: p.name ?? 'Gelöscht', tag: p.playerId ? p.playerId.slice(-3) : null, country: p.country ?? null, avatar: p.avatar ?? null,
        state: p.state, place: p.place ?? null, points: p.row?.points ?? 0, diff: p.row?.diff ?? 0, buchholz: p.row?.buchholz ?? 0, played: p.row?.played ?? 0,
        ...(open ? {} : { you: p === me }), ...(p.playerId ? {} : { deleted: true }),
      })),
      schedule: t.schedule.map(({ leg, startsAt, matches }) => ({
        leg, startsAt,
        matches: matches.map((m) => {
          const you = !!me && m.seats.some((s) => s.nr === me.nr);
          const live = you && m.state === 'waiting' && leg === t.leg ? t.live.get(m.table) : null;
          return {
            table: m.table, state: m.state, seats: m.seats, points: m.points, placement: m.placement, score: m.score, decider: m.decider ?? null,
            ...(open ? {} : { you }), ...(live ? { lobbyId: live.lobby.id, until: live.until } : {}),
          };
        }),
      })),
    };
  }

  /** Aus dem Speicher, sonst (längst vorbei) aus der Datenbank. */
  async _find(id) {
    const t = this.all.get(id);
    if (t) return t;
    const row = await this.store.tournament(id);
    if (!row) return null;
    try { if (row.broken) throw new Error(row.broken); return this._revive(row); } catch (error) { this.log(`Turnier ${id} lässt sich nicht lesen: ${error.message}`); return null; }
  }

  _list(game) {
    const list = [...this.all.values()].filter((t) => !game || t.game === game);
    const over = (t) => (OVER.includes(t.state) ? 1 : 0);
    return list.sort((a, b) => over(a) - over(b) || (over(a) ? b.startsAt - a.startsAt : a.startsAt - b.startsAt)).slice(0, 100);
  }

  async _past(game, playerId) {
    const rows = await this.store.pastTournaments({ game, playerId });
    return rows.flatMap((r) => {
      if (r.broken || !r.data?.name) return [];
      try {
        return [{
          ...this._info({ ...r.data, id: r.id, plan: r.plan, game: r.game, state: r.state, startsAt: r.starts }, r.winner),
          ...(playerId ? { me: r.mine ? { state: r.mine.data.state, place: r.mine.place ?? null } : null } : {}),
        }];
      } catch (error) { this.log(`Turnier ${r.id} lässt sich nicht lesen: ${error.message}`); return []; }   // die anderen gehören trotzdem in die Liste
    });
  }

  /* Für GET /api/turniere: dasselbe ohne „me“ und „you“ */
  async publicList(game, over) { return over ? this._past(game, null) : this._list(game).map((t) => t.base); }
  async publicView(id) { const t = await this._find(id); return t ? this._view(t) : null; }

  /** Sagt einem Gemeldeten etwas, wenn er gerade verbunden ist. */
  _note(t, p, data) { const player = this._player(p); if (player) this.hub._toPlayer(player, { t: 'tournament.note', id: t.id, name: t.name, ...data }); }

  _listChanged() {
    if (this.listTimer || this.closed) return;
    this.listTimer = this.hub._after(LIST_EVERY, () => {
      this.listTimer = null;
      const lists = new Map();
      for (const [link, game] of this.watchers) {
        if (!link.open || !link.player) { this.watchers.delete(link); continue; }
        if (!lists.has(game)) lists.set(game, this._list(game));
        link.send({ t: 'tournaments', list: lists.get(game).map((t) => this._infoFor(t, link.player.id)) });
      }
    });
  }

  /** Neuer Stand an alle, die dieses Turnier offen haben, höchstens alle 1,5 Sekunden. */
  _show(t) {
    this.dirty.add(t.id);
    if (this.showTimer || this.closed) return;
    this.showTimer = this.hub._after(SHOW_EVERY, () => {
      this.showTimer = null;
      const { dirty } = this;
      this.dirty = new Set();
      for (const [link, id] of this.viewers) {
        if (!link.open || !link.player) { this.viewers.delete(link); continue; }
        const now = dirty.has(id) && this.all.get(id);
        if (now) link.send({ t: 'tournament', tournament: this._view(now, link.player.id) });
      }
    });
  }

  /* ==================================================== Nachrichten */

  _answer(link, rid, t) { link.send({ t: 'tournament', ...(rid === undefined ? {} : { rid }), tournament: this._view(t, link.player.id) }); }
  _game(msg) { return msg.game == null ? null : string(msg.game, 40, 'game'); }

  async onList(link, msg, rid) {
    const game = this._game(msg);
    this.hub._limit('look', link.id);
    const { id } = link.player;
    const list = msg.past === true ? await this._past(game, id) : this._list(game).map((t) => this._infoFor(t, id));
    link.send({ t: 'tournaments', ...(rid === undefined ? {} : { rid }), list });
  }

  onWatch(link, msg, rid) {
    const game = this._game(msg);
    this.hub._limit('look', link.id);
    this.watchers.set(link, game);
    link.send({ t: 'tournaments', ...(rid === undefined ? {} : { rid }), list: this._list(game).map((t) => this._infoFor(t, link.player.id)) });
  }

  async onGet(link, msg, rid) {
    const id = string(msg.id, 80, 'id');
    this.hub._limit('look', link.id);
    const t = await this._find(id);
    if (!link.player) return;
    if (!t) fail('not-found', 'Dieses Turnier gibt es nicht.', 'This tournament does not exist.');
    if (msg.watch === true) this.viewers.set(link, id);
    this._answer(link, rid, t);
  }

  /** Turnier, an dem sich etwas ändern soll, mit Bremse. */
  _wanted(link, msg) {
    const id = string(msg.id, 80, 'id');
    this.hub._limit('tournament', link.player.id);
    const t = this.all.get(id);
    if (!t) fail('not-found', 'Dieses Turnier gibt es nicht, oder es ist vorbei.', 'This tournament does not exist or is over.');
    return { t, me: t.mine.get(link.player.id) };
  }

  async onJoin(link, msg, rid) {
    const { t, me } = this._wanted(link, msg);
    if (!me) {
      const { player } = link;
      const now = this.clock.now();
      if (t.state === 'planned') fail('not-open', 'Die Anmeldung ist noch nicht offen.', 'Registration has not opened yet.');
      if (t.state !== 'open' || now >= t.closesAt) fail('closed');
      const near = [...this.all.values()].some((o) => !OVER.includes(o.state) && !['out', 'absent', undefined].includes(o.mine.get(player.id)?.state) && Math.abs(o.startsAt - t.startsAt) < CLASH);
      if (near) fail('clash');
      if (t.waiting >= MAX_WAITING) fail('full', 'Auch die Warteliste ist voll.', 'The waiting list is full, too.');
      t.people.push({
        nr: t.nextNr++, playerId: player.id, name: player.name, country: player.country, avatar: player.avatar,
        state: this._entered(t).length < t.max ? 'in' : 'waiting', lot: null, misses: 0, at: now, checked: false, place: null,
      });
      await this._save(t);
    }
    if (link.player) this._answer(link, rid, t);
  }

  /** Vor dem Beginn abmelden, danach aussteigen. */
  async onLeave(link, msg, rid) {
    const { t, me } = this._wanted(link, msg);
    if (!me) fail('not-entered');
    if (OVER.includes(t.state)) fail('closed', 'Dieses Turnier ist schon vorbei.', 'This tournament is already over.');
    this._drop(t, me);
    await this._save(t);
    if (link.player) this._answer(link, rid, t);
  }

  /** Im Schweizer System darf man bis zum zweiten Durchgang nachkommen, ohne Punkte aus dem ersten. */
  _late(t, p) { return t.state === 'running' && t.kind === 'swiss' && t.leg === 1 && t.legs > 1 && p.state === 'absent'; }

  async onCheckin(link, msg, rid) {
    const { t, me } = this._wanted(link, msg);
    if (!me) fail('not-entered');
    if (me.state === 'waiting') fail('full', 'Du stehst noch auf der Warteliste.', 'You are still on the waiting list.');
    if (t.state === 'open' || t.state === 'closed') fail('not-open', 'Der Einlass hat noch nicht begonnen.', 'Check-in has not started yet.');
    if (me.state !== 'here') {
      if (t.state !== 'checkin' && !this._late(t, me)) fail('closed', 'Dafür ist es zu spät, das Turnier läuft schon.', 'It is too late for that, the tournament has started.');
      Object.assign(me, { state: 'here', checked: true });
      await this._save(t);
    }
    if (link.player) this._answer(link, rid, t);
  }
}
