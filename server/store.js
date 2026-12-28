/*
 * Speicher: Spieler, Wertungen, gespielte Partien, Meldungen, Turniere, Tischrunden.
 *
 * Zwei Umsetzungen derselben Schnittstelle: RamStore (Tests) und SqliteStore
 * (Betrieb). Alle Methoden sind async, damit später auch ein Speicher im Netz
 * (Firestore) hineinpasst. Der Rest des Servers kennt nur diese Methoden:
 *
 *   playerByToken(tokenHash)                → { id, name, country, avatar } | null
 *   createPlayer({ id, tokenHash, name, country, avatar, at })
 *   updatePlayer(id, { name, country, avatar, at })
 *   deletePlayer(id)                        Spieler samt Wertungen löschen
 *   recordMatch(match, rate)                Partie werten, siehe unten
 *   board({ game, mode, period, country, playerId, limit }) → { rows, you, total }
 *   addReport({ at, game, reporterId, offenderId, offenderName, text, reason })
 *   reports(limit)                          → neueste Meldungen zuerst
 *   findPlayers(teil)                       → Spieler nach Namen (für den Betreiber)
 *   prune(at)                               Altes löschen (Datensparsamkeit)
 *   close()
 *
 * Turniere (server/turniere.js). data ist, was das Turnier sich sonst noch merkt, und geht als JSON hinein und heraus.
 *   saveTournament({ id, plan, game, state, starts, data, people: [{ nr, playerId, place, data }] })   ersetzt das ganze Turnier
 *   tournaments(since)                      alle, die noch laufen oder kommen, und alle mit Beginn ab since
 *   tournament(id)                          → eins davon | null. people trägt dazu name, country, avatar
 *   pastTournaments({ game, playerId, limit }) → beendete, neueste zuerst, ohne people, dafür winner und mine
 *   names(ids)                              → Map id → { name, country, avatar }, Gelöschte fehlen
 *   addOrder({ at, tournament, action, detail }), takeOrders()   Aufträge der Kommandozeile an den laufenden Server
 *   note(key), setNote(key, value)          kleine Merkzettel, z. B. wann der Server zuletzt lief
 *
 * Tischrunden (server/tischrunden.js):
 *   saveCircle({ id, code, name, game, open, closed, created, data, people: [{ nr, playerId, state, owner, joined }] })
 *   circle(id), circleByCode(code)          → { …, last, games, people mit Namen } | null
 *   circles({ playerId, game, limit })      → die eines Spielers, sonst alle öffentlichen, ohne people, dafür members und owner
 *   addCircleGame(circleId, { id, at, period, data }, [{ nr, win, score, points }])   Partie speichern, Tabelle fortschreiben
 *   circleGames(id, { before, limit }), circleScores(id, period)
 *   dropCircle(id), findCircles(teil)       für den Betreiber, auch private
 *
 * Namen stehen nur beim Spieler. Turniere und Runden verweisen auf ihn: Löscht er sich, ist sein Name
 * überall zugleich weg, und die Punkte bleiben unter „Gelöscht“ stehen.
 *
 * recordMatch bekommt { id, game, mode, at, day, month, group, dailyLimit,
 * seats: [{ playerId | null, fixed, place, points }] } und die reine Funktion
 * rate(). Alles geschieht in einer Transaktion. Eine Partie-ID zählt nur einmal.
 * Ergebnis: { rated: true, changes: [{ seat, before, after }] } oder
 * { rated: false, reason: 'duplicate' | 'daily-limit' }.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { START_RATING } from './rating.js';

const DAY = 86400000;
/** Aufbewahrung in Tagen. */
export const KEEP = { idlePlayers: 90, players: 730, matches: 40, reports: 180, tournaments: 730, circles: 365, orders: 30 };
const OVER = ['done', 'cancelled'];

/** Unlesbares in einer Zeile betrifft nur sie: Der Aufrufer bekommt { id, broken } und kann es melden. */
function readable(row, build) {
  try { return build(row); } catch (error) { return { id: row.id, broken: error.message }; }
}

/**
 * Gemeinsame Rechnung beider Umsetzungen: aus den alten Werten die neuen Zeilen.
 * get(playerId, period) liefert die alte Zeile oder null, undefined = Spieler gelöscht.
 */
export function settle(match, rate, get) {
  const changes = [];
  const writes = [];
  const allFirst = match.seats.every((s) => s.place === 1) && match.seats.length > 1;
  const first = (s) => s.won ?? s.place === 1;   // allein am Tisch sagt das Spiel, ob gewonnen wurde
  for (const period of ['all', match.month]) {
    const old = match.seats.map((s) => (s.playerId ? get(s.playerId, period) : null));
    const before = match.seats.map((s, i) => (s.playerId ? old[i]?.rating ?? START_RATING : s.fixed));
    const after = rate(match.seats.map((s, i) => ({ rating: before[i], place: s.place, team: s.team })));
    match.seats.forEach((s, i) => {
      if (!s.playerId || old[i] === undefined) return;
      const row = old[i] || { games: 0, wins: 0, best: null };
      writes.push({
        playerId: s.playerId, period, rating: after[i], games: row.games + 1,
        wins: row.wins + (first(s) && !allFirst ? 1 : 0),
        best: row.best == null ? s.points : Math.max(row.best, s.points),
      });
      if (period === 'all') changes.push({ seat: i, before: Math.round(before[i]), after: Math.round(after[i]) });
    });
  }
  return { changes, writes };
}

const boardRow = (r, place, playerId) => ({
  place, name: r.name, tag: r.id.slice(-3), // unterscheidet gleiche Namen
  country: r.country, avatar: r.avatar,
  rating: Math.round(r.rating), games: r.games, wins: r.wins, best: r.best, you: r.id === playerId,
});

/** Gleiche Wertung, gleicher Platz. */
const placeOf = (sorted, row, by = 'rating') => sorted.findIndex((r) => Math.round(r[by]) === Math.round(row[by])) + 1;

/* ------------------------------------------------------------------ RAM */

export class RamStore {
  constructor() {
    this.players = new Map();
    this.ratings = new Map(); // "spiel|modus|zeitraum" → Map(Spieler → Zeile)
    this.matches = new Map();
    this.reportList = [];
    this.tours = new Map();
    this.orderList = [];
    this.notes = new Map();
    this.rings = new Map();   // Tischrunden: { …, scores: Map(zeitraum → Map(nr → Zeile)), list: [Partie] }
  }

  async playerByToken(tokenHash) {
    for (const p of this.players.values()) if (p.tokenHash === tokenHash) return { id: p.id, name: p.name, country: p.country, avatar: p.avatar };
    return null;
  }

  async createPlayer({ id, tokenHash, name, country, avatar, at }) { this.players.set(id, { id, tokenHash, name, country, avatar, seen: at }); }

  async updatePlayer(id, { name, country, avatar, at }) {
    const p = this.players.get(id);
    if (p) Object.assign(p, { name, country, avatar, seen: at });
  }

  async deletePlayer(id) {
    this.players.delete(id);
    for (const table of this.ratings.values()) table.delete(id);
    for (const r of this.reportList) {
      if (r.reporterId === id) r.reporterId = null;
      if (r.offenderId === id) { r.offenderId = null; r.offenderName = null; }
    }
    for (const x of [...this.tours.values(), ...this.rings.values()]) for (const p of x.people) if (p.playerId === id) p.playerId = null;
  }

  _table(game, mode, period) {
    const key = `${game}|${mode}|${period}`;
    if (!this.ratings.has(key)) this.ratings.set(key, new Map());
    return this.ratings.get(key);
  }

  async recordMatch(match, rate) {
    if (this.matches.has(match.id)) return { rated: false, reason: 'duplicate' };
    if (match.group) {
      let n = 0;
      for (const m of this.matches.values()) if (m.group === match.group && m.day === match.day && m.game === match.game) n++;
      if (n >= match.dailyLimit) return { rated: false, reason: 'daily-limit' };
    }
    this.matches.set(match.id, { game: match.game, group: match.group, day: match.day, at: match.at });
    const { changes, writes } = settle(match, rate, (id, period) => (this.players.has(id) ? this._table(match.game, match.mode, period).get(id) || null : undefined));
    for (const { playerId, period, ...row } of writes) this._table(match.game, match.mode, period).set(playerId, row);
    return { rated: true, changes };
  }

  async board({ game, mode, period, country = null, playerId = null, limit = 100, by = 'rating' }) {
    const list = [];
    for (const [id, row] of this._table(game, mode, period)) {
      const p = this.players.get(id);
      if (p && (!country || p.country === country)) list.push({ ...row, id, name: p.name, country: p.country, avatar: p.avatar });
    }
    list.sort((a, b) => (by === 'best' ? b.best - a.best : 0) || b.rating - a.rating || b.best - a.best || (a.id < b.id ? -1 : 1));
    const mine = list.findIndex((r) => r.id === playerId);
    return {
      rows: list.slice(0, limit).map((r) => boardRow(r, placeOf(list, r, by), playerId)),
      you: mine < 0 ? null : boardRow(list[mine], placeOf(list, list[mine], by), playerId),
      total: list.length,
    };
  }

  async addReport(report) { this.reportList.push({ ...report }); }
  async reports(limit = 50) { return this.reportList.slice(-limit).reverse(); }
  async findPlayers(part) { return [...this.players.values()].filter((p) => p.name.toLowerCase().includes(part.toLowerCase())).map(({ id, name, country, seen }) => ({ id, name, country, seen })); }

  async prune(at) {
    const rated = new Set([...this.ratings.values()].flatMap((t) => [...t.keys()]));
    for (const p of [...this.players.values()]) if (p.seen < at - (rated.has(p.id) ? KEEP.players : KEEP.idlePlayers) * DAY) await this.deletePlayer(p.id);
    for (const [id, m] of this.matches) if (m.at < at - KEEP.matches * DAY) this.matches.delete(id);
    this.reportList = this.reportList.filter((r) => r.at >= at - KEEP.reports * DAY);
    this.orderList = this.orderList.filter((o) => o.at >= at - KEEP.orders * DAY);
    for (const [id, t] of this.tours) if (t.starts < at - KEEP.tournaments * DAY) this.tours.delete(id);
    for (const [id, c] of this.rings) if ((c.last ?? c.created) < at - KEEP.circles * DAY) this.rings.delete(id);
  }

  /* Turniere */
  _who(playerId) { const p = this.players.get(playerId); return p ? { playerId, name: p.name, country: p.country, avatar: p.avatar } : { playerId: null, name: null, country: null, avatar: null }; }
  _named(x) { return { ...copy(x), people: x.people.map((p) => ({ ...copy(p), ...this._who(p.playerId) })).sort((a, b) => a.nr - b.nr) }; }

  async saveTournament(t) { this.tours.set(t.id, copy({ ...t, people: t.people.map((p) => ({ ...p, playerId: this._who(p.playerId).playerId })) })); }
  async tournaments(since) { return [...this.tours.values()].filter((t) => !OVER.includes(t.state) || t.starts >= since).sort((a, b) => a.starts - b.starts).map((t) => this._named(t)); }
  async tournament(id) { const t = this.tours.get(id); return t ? this._named(t) : null; }
  async pastTournaments({ game = null, playerId = null, limit = 50 }) {
    return [...this.tours.values()].filter((t) => OVER.includes(t.state) && (!game || t.game === game)).sort((a, b) => b.starts - a.starts).slice(0, limit).map((t) => {
      const { people, ...rest } = this._named(t);
      const first = people.find((p) => p.place === 1); const mine = playerId && people.find((p) => p.playerId === playerId);
      return { ...rest, winner: first ? { id: first.playerId, name: first.name } : null, mine: mine ? { place: mine.place, data: mine.data } : null };
    });
  }
  async names(ids) { return new Map(ids.filter((id) => this.players.has(id)).map((id) => { const { playerId, ...who } = this._who(id); return [id, who]; })); }
  async addOrder(order) { this.orderList.push({ detail: null, ...order }); }
  async takeOrders() { return this.orderList.splice(0); }
  async note(key) { return this.notes.get(key) ?? null; }
  async setNote(key, value) { this.notes.set(key, String(value)); }

  /* Tischrunden */
  async saveCircle(c) {
    const old = this.rings.get(c.id) || { last: null, games: 0, scores: new Map(), list: [] };
    if ([...this.rings.values()].some((x) => x.code === c.code && x.id !== c.id)) throw new Error('Der Code ist schon vergeben.');
    this.rings.set(c.id, { ...old, ...copy({ ...c, people: c.people.map((p) => ({ ...p, playerId: this._who(p.playerId).playerId })) }) });
  }
  _ring(c) { if (!c) return null; const { scores, list, ...rest } = c; return this._named(rest); }
  async circle(id) { return this._ring(this.rings.get(id)); }
  async circleByCode(code) { return this._ring([...this.rings.values()].find((c) => c.code === code)); }
  async circles({ playerId = null, game = null, limit = 100 }) {
    const mine = (c) => c.people.find((p) => p.playerId === playerId && p.state === 'in');
    return [...this.rings.values()].filter((c) => (playerId ? mine(c) : c.open && !c.closed) && (!game || c.game === game)).sort((a, b) => (b.last ?? b.created) - (a.last ?? a.created)).slice(0, limit)
      .map((c) => { const { people, ...rest } = this._ring(c); return { ...rest, members: people.filter((p) => p.state === 'in').length, owner: !!playerId && !!mine(c).owner }; });
  }
  async addCircleGame(circleId, { id, at, period, data }, rows) {
    const c = this.rings.get(circleId);
    if (!c || c.list.some((g) => g.id === id)) return false;
    c.list.push({ id, at, ...copy(data) }); c.games += 1; c.last = Math.max(c.last ?? 0, at);
    for (const key of ['all', period]) {
      if (!c.scores.has(key)) c.scores.set(key, new Map());
      const table = c.scores.get(key);
      for (const r of rows) { const old = table.get(r.nr) || { nr: r.nr, games: 0, wins: 0, score: 0, points: 0, best: null }; table.set(r.nr, { nr: r.nr, games: old.games + 1, wins: old.wins + (r.win ? 1 : 0), score: old.score + r.score, points: old.points + r.points, best: old.best == null ? r.points : Math.max(old.best, r.points) }); }
    }
    return true;
  }
  async circleGames(id, { before = null, limit = 100 } = {}) { return copy((this.rings.get(id)?.list || []).filter((g) => before == null || g.at < before).sort((a, b) => b.at - a.at).slice(0, limit)); }
  async circleScores(id, period) { return copy([...(this.rings.get(id)?.scores.get(period)?.values() || [])]); }
  async dropCircle(id) { this.rings.delete(id); }
  async findCircles(part) { return [...this.rings.values()].filter((c) => c.name.toLowerCase().includes(part.toLowerCase())).map(({ id, name, game, open, closed, games }) => ({ id, name, game, open, closed, games })); }

  async close() {}
}
const copy = (value) => JSON.parse(JSON.stringify(value));

/* --------------------------------------------------------------- SQLite */

const SCHEMA = `
  CREATE TABLE players (
    id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    country TEXT, avatar TEXT, created INTEGER NOT NULL, seen INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE ratings (
    player TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    game TEXT NOT NULL, mode TEXT NOT NULL, period TEXT NOT NULL,
    rating REAL NOT NULL, games INTEGER NOT NULL, wins INTEGER NOT NULL, best REAL NOT NULL,
    PRIMARY KEY (game, mode, period, player)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX ratings_order ON ratings (game, mode, period, rating DESC, best DESC, player);
  CREATE INDEX ratings_player ON ratings (player);
  CREATE TABLE matches (
    id TEXT PRIMARY KEY, game TEXT NOT NULL, mode TEXT NOT NULL, at INTEGER NOT NULL, day TEXT NOT NULL, humans TEXT
  ) STRICT;
  CREATE INDEX matches_group ON matches (humans, day, game);
  CREATE TABLE reports (
    nr INTEGER PRIMARY KEY, at INTEGER NOT NULL, game TEXT,
    reporter TEXT REFERENCES players(id) ON DELETE SET NULL,
    offender TEXT REFERENCES players(id) ON DELETE SET NULL,
    offender_name TEXT, text TEXT NOT NULL, reason TEXT
  ) STRICT;
`;
/* Stand 2: Turniere und Tischrunden. Eine ältere Datenbank bekommt beim Öffnen diese Tabellen dazu, sonst ändert sich nichts. */
const SCHEMA_2 = `
  CREATE TABLE tournaments (
    id TEXT PRIMARY KEY, plan TEXT NOT NULL, game TEXT NOT NULL, state TEXT NOT NULL, starts INTEGER NOT NULL, data TEXT NOT NULL
  ) STRICT;
  CREATE INDEX tournaments_starts ON tournaments (starts);
  CREATE TABLE tournament_people (
    tournament TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE, nr INTEGER NOT NULL,
    player TEXT REFERENCES players(id) ON DELETE SET NULL, place INTEGER, data TEXT NOT NULL,
    PRIMARY KEY (tournament, nr)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX tournament_people_player ON tournament_people (player);
  CREATE TABLE tournament_orders (nr INTEGER PRIMARY KEY, at INTEGER NOT NULL, tournament TEXT NOT NULL, action TEXT NOT NULL, detail TEXT) STRICT;
  CREATE TABLE notes (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT, WITHOUT ROWID;
  CREATE TABLE circles (
    id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, game TEXT NOT NULL, open INTEGER NOT NULL, closed INTEGER NOT NULL,
    created INTEGER NOT NULL, last INTEGER, games INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL
  ) STRICT;
  CREATE TABLE circle_people (
    circle TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE, nr INTEGER NOT NULL,
    player TEXT REFERENCES players(id) ON DELETE SET NULL, state TEXT NOT NULL, owner INTEGER NOT NULL, joined INTEGER NOT NULL,
    PRIMARY KEY (circle, nr)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX circle_people_player ON circle_people (player);
  CREATE TABLE circle_scores (
    circle TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE, period TEXT NOT NULL, nr INTEGER NOT NULL,
    games INTEGER NOT NULL, wins INTEGER NOT NULL, score INTEGER NOT NULL, points REAL NOT NULL, best REAL NOT NULL,
    PRIMARY KEY (circle, period, nr)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE circle_games (id TEXT PRIMARY KEY, circle TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE, at INTEGER NOT NULL, data TEXT NOT NULL) STRICT;
  CREATE INDEX circle_games_at ON circle_games (circle, at DESC);
`;
const VERSION = 2;

export class SqliteStore {
  /** Öffnet die Datenbankdatei und legt sie beim ersten Mal an. */
  static async open(file) {
    const { DatabaseSync } = await loadSqlite();
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
    const { user_version: version } = db.prepare('PRAGMA user_version').get();
    if (version < VERSION) db.exec(`BEGIN IMMEDIATE; ${version < 1 ? SCHEMA : ''} ${SCHEMA_2} PRAGMA user_version = ${VERSION}; COMMIT;`);
    else if (version > VERSION) throw new Error(`Die Datenbank ${file} stammt von einer neueren Version der Kartenkammer (Stand ${version}). Bitte den Server aktualisieren.`);
    return new SqliteStore(db);
  }

  constructor(db) {
    this.db = db;
    this.cache = new Map();
  }

  _q(sql) {
    let q = this.cache.get(sql);
    if (!q) { q = this.db.prepare(sql); this.cache.set(sql, q); }
    return q;
  }

  _transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  async playerByToken(tokenHash) { return this._q('SELECT id, name, country, avatar FROM players WHERE token_hash = ?').get(tokenHash) || null; }

  async createPlayer({ id, tokenHash, name, country, avatar, at }) {
    this._q('INSERT INTO players (id, token_hash, name, country, avatar, created, seen) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, tokenHash, name, country, avatar, at, at);
  }

  async updatePlayer(id, { name, country, avatar, at }) { this._q('UPDATE players SET name = ?, country = ?, avatar = ?, seen = ? WHERE id = ?').run(name, country, avatar, at, id); }

  async deletePlayer(id) {
    this._transaction(() => {
      this._q('UPDATE reports SET offender_name = NULL WHERE offender = ?').run(id);
      this._q('DELETE FROM players WHERE id = ?').run(id); // Wertungen hängen daran (ON DELETE CASCADE)
    });
  }

  async recordMatch(match, rate) {
    return this._transaction(() => {
      if (this._q('SELECT 1 FROM matches WHERE id = ?').get(match.id)) return { rated: false, reason: 'duplicate' };
      if (match.group) {
        const { n } = this._q('SELECT count(*) AS n FROM matches WHERE humans = ? AND day = ? AND game = ?').get(match.group, match.day, match.game);
        if (n >= match.dailyLimit) return { rated: false, reason: 'daily-limit' };
      }
      this._q('INSERT INTO matches (id, game, mode, at, day, humans) VALUES (?, ?, ?, ?, ?, ?)').run(match.id, match.game, match.mode, match.at, match.day, match.group);
      const { changes, writes } = settle(match, rate, (id, period) => {
        if (!this._q('SELECT 1 FROM players WHERE id = ?').get(id)) return undefined;
        return this._q('SELECT rating, games, wins, best FROM ratings WHERE game = ? AND mode = ? AND period = ? AND player = ?').get(match.game, match.mode, period, id) || null;
      });
      for (const w of writes) {
        this._q('INSERT OR REPLACE INTO ratings (player, game, mode, period, rating, games, wins, best) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(w.playerId, match.game, match.mode, w.period, w.rating, w.games, w.wins, w.best);
      }
      return { rated: true, changes };
    });
  }

  async board({ game, mode, period, country = null, playerId = null, limit = 100, by = 'rating' }) {
    const key = by === 'best' ? 'best' : 'rating';   // nie Fremdes in die Abfrage
    const from = `FROM ratings r JOIN players p ON p.id = r.player
      WHERE r.game = ? AND r.mode = ? AND r.period = ?${country ? ' AND p.country = ?' : ''}`;
    const args = country ? [game, mode, period, country] : [game, mode, period];
    const fields = 'p.id, p.name, p.country, p.avatar, r.rating, r.games, r.wins, r.best';
    const rows = this._q(`SELECT ${fields} ${from} ORDER BY r.${key} DESC, r.rating DESC, r.best DESC, r.player LIMIT ?`).all(...args, limit);
    const { n: total } = this._q(`SELECT count(*) AS n ${from}`).get(...args);
    let you = null;
    const me = playerId && this._q(`SELECT ${fields} ${from} AND p.id = ?`).get(...args, playerId);
    if (me) {
      const { n } = this._q(`SELECT count(*) AS n ${from} AND round(r.${key}) > round(?)`).get(...args, me[key]);
      you = boardRow(me, n + 1, playerId);
    }
    return { rows: rows.map((r) => boardRow(r, placeOf(rows, r, key), playerId)), you, total };
  }

  async addReport({ at, game, reporterId, offenderId, offenderName, text, reason }) {
    const known = (id) => (id && this._q('SELECT 1 FROM players WHERE id = ?').get(id) ? id : null);
    this._q('INSERT INTO reports (at, game, reporter, offender, offender_name, text, reason) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(at, game, known(reporterId), known(offenderId), offenderName, text, reason ?? null);
  }

  async reports(limit = 50) {
    return this._q('SELECT at, game, reporter AS reporterId, offender AS offenderId, offender_name AS offenderName, text, reason FROM reports ORDER BY nr DESC LIMIT ?').all(limit);
  }

  async findPlayers(part) {
    return this._q("SELECT id, name, country, seen FROM players WHERE name LIKE ? ESCAPE '\\' ORDER BY seen DESC LIMIT 50").all(`%${part.replace(/[\\%_]/g, '\\$&')}%`);
  }

  async prune(at) {
    this._transaction(() => {
      this._q('DELETE FROM players WHERE seen < ? OR (seen < ? AND NOT EXISTS (SELECT 1 FROM ratings r WHERE r.player = players.id))').run(at - KEEP.players * DAY, at - KEEP.idlePlayers * DAY);
      this._q('DELETE FROM matches WHERE at < ?').run(at - KEEP.matches * DAY);
      this._q('DELETE FROM reports WHERE at < ?').run(at - KEEP.reports * DAY);
      this._q('DELETE FROM tournament_orders WHERE at < ?').run(at - KEEP.orders * DAY);
      this._q('DELETE FROM tournaments WHERE starts < ?').run(at - KEEP.tournaments * DAY);   // Teilnehmer, Mitglieder und Partien hängen daran
      this._q('DELETE FROM circles WHERE coalesce(last, created) < ?').run(at - KEEP.circles * DAY);
    });
  }

  /* ------------------------------------------------------ Turniere */

  async saveTournament({ id, plan, game, state, starts, data, people }) {
    this._transaction(() => {
      this._q('INSERT INTO tournaments (id, plan, game, state, starts, data) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET state = excluded.state, starts = excluded.starts, data = excluded.data').run(id, plan, game, state, starts, JSON.stringify(data));
      this._q('DELETE FROM tournament_people WHERE tournament = ?').run(id);
      const add = this._q('INSERT INTO tournament_people (tournament, nr, player, place, data) VALUES (?, ?, (SELECT id FROM players WHERE id = ?), ?, ?)');   // inzwischen gelöscht: ohne Kennung
      for (const p of people) add.run(id, p.nr, p.playerId, p.place ?? null, JSON.stringify(p.data));
    });
  }

  _tournament(row) {
    return readable(row, () => ({
      ...row, data: JSON.parse(row.data),
      people: this._q('SELECT t.nr, p.id AS playerId, p.name, p.country, p.avatar, t.place, t.data FROM tournament_people t LEFT JOIN players p ON p.id = t.player WHERE t.tournament = ? ORDER BY t.nr').all(row.id).map((p) => ({ ...p, data: JSON.parse(p.data) })),
    }));
  }

  async tournaments(since) { return this._q("SELECT * FROM tournaments WHERE state NOT IN ('done', 'cancelled') OR starts >= ? ORDER BY starts").all(since).map((row) => this._tournament(row)); }
  async tournament(id) { const row = this._q('SELECT * FROM tournaments WHERE id = ?').get(id); return row ? this._tournament(row) : null; }

  async pastTournaments({ game = null, playerId = null, limit = 50 }) {
    return this._q(`SELECT t.*, w.nr AS winnerNr, wp.id AS winnerId, wp.name AS winnerName, m.nr AS myNr, m.place AS myPlace, m.data AS myData FROM tournaments t
      LEFT JOIN tournament_people w ON w.tournament = t.id AND w.place = 1 LEFT JOIN players wp ON wp.id = w.player
      LEFT JOIN tournament_people m ON m.tournament = t.id AND m.player = ?
      WHERE t.state IN ('done', 'cancelled')${game ? ' AND t.game = ?' : ''} ORDER BY t.starts DESC LIMIT ?`).all(...[playerId, ...(game ? [game] : []), limit]).map((row) => readable(row, () => {
      const { winnerNr, winnerId, winnerName, myNr, myPlace, myData, ...rest } = row;
      return { ...rest, data: JSON.parse(row.data), winner: winnerNr == null ? null : { id: winnerId, name: winnerName }, mine: myNr == null ? null : { place: myPlace, data: JSON.parse(myData) } };
    }));
  }

  async names(ids) {
    const out = new Map();
    for (const id of ids) { const p = this._q('SELECT name, country, avatar FROM players WHERE id = ?').get(id); if (p) out.set(id, { ...p }); }
    return out;
  }

  async addOrder({ at, tournament, action, detail = null }) { this._q('INSERT INTO tournament_orders (at, tournament, action, detail) VALUES (?, ?, ?, ?)').run(at, tournament, action, detail); }
  async takeOrders() {
    return this._transaction(() => {
      const list = this._q('SELECT nr, at, tournament, action, detail FROM tournament_orders ORDER BY nr').all();
      if (list.length) this._q('DELETE FROM tournament_orders WHERE nr <= ?').run(list.at(-1).nr);
      return list;
    });
  }

  async note(key) { return this._q('SELECT value FROM notes WHERE key = ?').get(key)?.value ?? null; }
  async setNote(key, value) { this._q('INSERT OR REPLACE INTO notes (key, value) VALUES (?, ?)').run(key, String(value)); }

  /* --------------------------------------------------- Tischrunden */

  async saveCircle({ id, code, name, game, open, closed, created, data, people }) {
    this._transaction(() => {
      this._q('INSERT INTO circles (id, code, name, game, open, closed, created, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET code = excluded.code, name = excluded.name, open = excluded.open, closed = excluded.closed, data = excluded.data').run(id, code, name, game, Number(!!open), Number(!!closed), created, JSON.stringify(data));
      this._q('DELETE FROM circle_people WHERE circle = ?').run(id);
      const add = this._q('INSERT INTO circle_people (circle, nr, player, state, owner, joined) VALUES (?, ?, (SELECT id FROM players WHERE id = ?), ?, ?, ?)');
      for (const p of people) add.run(id, p.nr, p.playerId, p.state, Number(!!p.owner), p.joined);
    });
  }

  _circle(row) {
    return row ? readable(row, () => ({
      ...row, open: !!row.open, closed: !!row.closed, data: JSON.parse(row.data),
      people: this._q('SELECT c.nr, p.id AS playerId, p.name, p.country, p.avatar, c.state, c.owner, c.joined FROM circle_people c LEFT JOIN players p ON p.id = c.player WHERE c.circle = ? ORDER BY c.nr').all(row.id).map((p) => ({ ...p, owner: !!p.owner })),
    })) : null;
  }

  async circle(id) { return this._circle(this._q('SELECT * FROM circles WHERE id = ?').get(id)); }
  async circleByCode(code) { return this._circle(this._q('SELECT * FROM circles WHERE code = ?').get(code)); }

  async circles({ playerId = null, game = null, limit = 100 }) {
    const members = "(SELECT count(*) FROM circle_people x WHERE x.circle = c.id AND x.state = 'in') AS members";
    const and = game ? ' AND c.game = ?' : ''; const args = game ? [game, limit] : [limit]; const order = 'ORDER BY coalesce(c.last, c.created) DESC LIMIT ?';
    const rows = playerId ? this._q(`SELECT c.*, ${members}, me.owner FROM circle_people me JOIN circles c ON c.id = me.circle WHERE me.player = ? AND me.state = 'in'${and} ${order}`).all(playerId, ...args)
      : this._q(`SELECT c.*, ${members}, 0 AS owner FROM circles c WHERE c.open = 1 AND c.closed = 0${and} ${order}`).all(...args);
    return rows.map((row) => readable(row, () => ({ ...row, open: !!row.open, closed: !!row.closed, owner: !!row.owner, data: JSON.parse(row.data) })));
  }

  async addCircleGame(circleId, { id, at, period, data }, rows) {
    return this._transaction(() => {
      if (!this._q('SELECT 1 FROM circles WHERE id = ?').get(circleId) || this._q('SELECT 1 FROM circle_games WHERE id = ?').get(id)) return false;
      this._q('INSERT INTO circle_games (id, circle, at, data) VALUES (?, ?, ?, ?)').run(id, circleId, at, JSON.stringify(data));
      this._q('UPDATE circles SET games = games + 1, last = max(coalesce(last, 0), ?) WHERE id = ?').run(at, circleId);
      const add = this._q(`INSERT INTO circle_scores (circle, period, nr, games, wins, score, points, best) VALUES (?, ?, ?, 1, ?, ?, ?, ?)
        ON CONFLICT (circle, period, nr) DO UPDATE SET games = games + 1, wins = wins + excluded.wins, score = score + excluded.score, points = points + excluded.points, best = max(best, excluded.best)`);
      for (const key of ['all', period]) for (const r of rows) add.run(circleId, key, r.nr, r.win ? 1 : 0, r.score, r.points, r.points);
      return true;
    });
  }

  async circleGames(id, { before = null, limit = 100 } = {}) {
    return this._q('SELECT id, at, data FROM circle_games WHERE circle = ? AND at < ? ORDER BY at DESC LIMIT ?').all(id, before ?? Number.MAX_SAFE_INTEGER, limit)
      .map((row) => readable(row, () => ({ id: row.id, at: row.at, ...JSON.parse(row.data) }))).filter((g) => !g.broken);
  }

  async circleScores(id, period) { return this._q('SELECT nr, games, wins, score, points, best FROM circle_scores WHERE circle = ? AND period = ?').all(id, period).map((r) => ({ ...r })); }
  async dropCircle(id) { this._q('DELETE FROM circles WHERE id = ?').run(id); }
  async findCircles(part) {
    return this._q("SELECT id, name, game, open, closed, games FROM circles WHERE name LIKE ? ESCAPE '\\' ORDER BY coalesce(last, created) DESC LIMIT 50").all(`%${part.replace(/[\\%_]/g, '\\$&')}%`).map((c) => ({ ...c, open: !!c.open, closed: !!c.closed }));
  }

  /** Vollständige Kopie in eine neue Datei, auch bei laufendem Server. */
  backup(file) { this.db.prepare('VACUUM INTO ?').run(file); }

  async close() {
    this.cache.clear();
    this.db.close();
  }
}

/** node:sqlite meldet sich als „experimentell“. Diese eine Warnung hilft dem Betreiber nicht. */
async function loadSqlite() {
  const original = process.emitWarning;
  process.emitWarning = (warning, ...rest) => { if (!String(warning?.message ?? warning).includes('SQLite')) original.call(process, warning, ...rest); };
  try {
    return await import('node:sqlite');
  } catch {
    throw new Error(`Diese Node-Version (${process.version}) bringt SQLite nicht mit. Gebraucht wird Node 22.13 oder neuer.`);
  } finally {
    process.emitWarning = original;
  }
}
