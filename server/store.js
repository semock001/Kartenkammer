/*
 * Speicher: Spieler, Wertungen, gespielte Partien, Meldungen.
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
export const KEEP = { idlePlayers: 90, players: 730, matches: 40, reports: 180 };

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
  }

  async close() {}
}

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

export class SqliteStore {
  /** Öffnet die Datenbankdatei und legt sie beim ersten Mal an. */
  static async open(file) {
    const { DatabaseSync } = await loadSqlite();
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
    const { user_version: version } = db.prepare('PRAGMA user_version').get();
    if (version === 0) db.exec(`BEGIN; ${SCHEMA} PRAGMA user_version = 1; COMMIT;`);
    else if (version > 1) throw new Error(`Die Datenbank ${file} stammt von einer neueren Version der Kartenkammer (Stand ${version}). Bitte den Server aktualisieren.`);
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
    });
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
