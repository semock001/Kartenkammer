/*
 * Tischrunden: feste Runden von Leuten, die immer wieder zusammen spielen. Der
 * Server zählt mit. Ein Modul am Hub (hub.use), gespielt wird an gewöhnlichen
 * privaten Tischen, an die nur Mitglieder kommen.
 *
 * Runden liegen nur in der Datenbank, jede Anfrage liest frisch. Damit sich
 * zwei Änderungen nicht überholen, laufen alle an einer Runde nacheinander
 * (_with). Im Speicher stehen nur die Tische, an denen gerade gespielt wird.
 *
 * Wer eine private Runde nicht sehen darf, erfährt auch nicht, dass es sie gibt.
 *
 * Nachrichten: docs/PROTOKOLL.md
 */
import { deviations, goalOf } from '../core/runtime.js';
import { ProtocolError, fail } from './errors.js';
import { cleanName, int, string } from './checks.js';
import { DRIFTED, tableResult } from './paarung.js';
import { randomInt, randomText } from './zufall.js';

export const MAX_MEMBERS = 40;
export const MAX_JOINED = 20;     // Runden je Spieler, abgeschlossene zählen nicht
export const MAX_FOUNDED = 5;
const HISTORY = 100;
const SHOW_EVERY = 1500;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // ohne I, L, O, 0, 1
const NOWHERE = ['Diese Runde gibt es nicht.', 'This circle does not exist.'];

const monthOf = (at) => new Date(at).toISOString().slice(0, 7);
const inside = (c) => c.people.filter((p) => p.state === 'in');
const member = (c, playerId) => (playerId ? c.people.find((p) => p.playerId === playerId && p.state === 'in') : undefined);

export class Circles {
  constructor({ hub, store = hub.store, log = hub.log }) {
    this.hub = hub;
    this.store = store;
    this.log = log;
    this.clock = hub.clock;
    this.queues = new Map();    // Runde → letzte angefangene Änderung
    this.live = new Map();      // Runde → { tables: Set(Lobby), in: Set(Spieler), nrs: Map(Spieler → nr) }
    this.viewers = new Map();   // Verbindung → Runde
    this.shown = new Map();     // Runde → Spieler, die zuletzt darin zu sehen waren (für „online“)
    this.dirty = new Set();
    this.closed = false;
    this.handlers = {
      'circles.list': (...a) => this.onList(...a),
      'circle.get': (...a) => this.onGet(...a),
      'circle.unwatch': (link, msg, rid) => { this.viewers.delete(link); this.hub._ok(link, rid); },
      'circle.create': (...a) => this.onCreate(...a),
      'circle.join': (...a) => this.onJoin(...a),
      'circle.leave': (...a) => this.onLeave(...a),
      'circle.table': (...a) => this.onTable(...a),
      'circle.config': (...a) => this.onConfig(...a),
      'circle.remove': (...a) => this.onRemove(...a),
      'circle.close': (...a) => this.onClose(...a),
      'circle.delete': (...a) => this.onDelete(...a),
    };
  }

  /* =================================================== Datenbank */

  /** Führt fn mit der frisch gelesenen Runde aus (null, wenn es sie nicht gibt), eine Änderung nach der anderen. */
  _with(id, fn) {
    const run = (this.queues.get(id) || Promise.resolve()).then(async () => fn(await this._load(id)));
    const quiet = run.catch(() => {});
    this.queues.set(id, quiet);
    quiet.then(() => { if (this.queues.get(id) === quiet) this.queues.delete(id); });
    return run;
  }

  async _load(id) {
    const c = await this.store.circle(id);
    if (!c) return null;
    if (c.broken || !c.data?.options || !Number.isInteger(c.data.players)) { this.log(`Tischrunde ${id} lässt sich nicht lesen: ${c.broken || 'Es fehlen Angaben.'}`); return null; }
    // Der Betreiber kann Spieler löschen, und lange Abwesende verschwinden von selbst: Dann rückt hier jemand nach
    if (inside(c).some((p) => !p.playerId) || (!c.closed && !inside(c).some((p) => p.owner))) return this._tidy(c);
    return c;
  }

  /** Wer weg ist, ist kein Mitglied mehr, und die Runde bekommt einen neuen Gründer. Ohne Mitglieder ist sie zu Ende. */
  async _tidy(c) {
    for (const p of inside(c)) if (!p.playerId) p.state = 'gone';
    for (const p of c.people) if (p.state !== 'in') p.owner = false;
    const rest = inside(c);
    if (!rest.length && (!c.open || !c.games)) { await this._erase(c); return null; }
    if (!rest.length) c.closed = true;
    else if (!rest.some((p) => p.owner)) rest.reduce((a, b) => (b.joined < a.joined ? b : a)).owner = true;
    await this._save(c);
    return c;
  }

  async _save(c) {
    await this.store.saveCircle(c);
    const live = this.live.get(c.id);
    if (live) {
      live.in = new Set(inside(c).map((p) => p.playerId));
      for (const p of c.people) if (p.playerId) live.nrs.set(p.playerId, p.nr);
      for (const lobby of live.tables) lobby.circle = { id: c.id, name: c.name };
    }
    this._changed(c.id);
  }

  /** Löscht die Runde. Angefangene Partien werden zu gewöhnlichen privaten Tischen. */
  async _erase(c) {
    await this.store.dropCircle(c.id);
    for (const lobby of this._tables(c.id)) {
      if (lobby.state === 'playing') { Object.assign(lobby, { module: null, admit: null, circle: null }); this.hub._lobbyChanged(lobby); } else this.hub._close(lobby);
    }
    this.live.delete(c.id);
    for (const [link, id] of this.viewers) if (id === c.id) this.viewers.delete(link);
    this.shown.delete(c.id);
  }

  async _freeCode() {
    let code;
    do { code = Array.from({ length: 8 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join(''); } while (await this.store.circleByCode(code));
    return code;
  }

  /* ================================================ was man sieht */

  _tables(id) { return [...this.live.get(id)?.tables || []]; }

  _info(c, { mine, owner, members }) {
    const manifest = this.hub.games.get(c.game)?.manifest;
    const { players, options, rounds, help, entry } = c.data;
    const tables = this._tables(c.id);
    const table = tables.find((l) => l.state === 'open' && l.seats.some((s) => s.kind === 'open')) || tables.find((l) => l.state !== 'done');
    return {
      id: c.id, name: c.name, game: c.game, players, rounds, help, goal: manifest ? goalOf(manifest, options) : null,
      options: manifest ? Object.fromEntries(deviations(manifest, options).map((o) => [o.id, options[o.id]])) : {},
      results: c.open ? 'public' : 'private', entry, members, games: c.games || 0, lastAt: c.last ?? null, closed: c.closed,
      ...(mine === undefined ? {} : { mine, owner }),
      table: table ? { sitting: this.hub._humans(table).length, players: table.seats.length } : null,
    };
  }

  /** Lädt, was alle sehen, und liefert eine Funktion, die daraus die Sicht eines Spielers macht. playerId undefined: öffentlich, ohne „you“. */
  async _views(c, before = null) {
    const monthName = monthOf(this.clock.now());
    const [all, month, games] = [await this.store.circleScores(c.id, 'all'), await this.store.circleScores(c.id, monthName), await this.store.circleGames(c.id, { before, limit: HISTORY + 1 })];
    const table = (scores, playerId, inner) => {
      const by = new Map(scores.map((s) => [s.nr, s]));
      return c.people.filter((p) => p.state === 'in' || by.has(p.nr)).map((p) => {
        const s = by.get(p.nr) || { games: 0, wins: 0, score: 0, points: 0, best: null };
        return {
          nr: p.nr, name: p.name ?? 'Gelöscht', tag: p.playerId ? p.playerId.slice(-3) : null, country: p.country ?? null, avatar: p.avatar ?? null,
          ...(inner ? { online: !!p.playerId && !!this.hub.players.get(p.playerId)?.links.size } : {}), owner: p.owner, ...(playerId === undefined ? {} : { you: p.playerId === playerId }),
          games: s.games, wins: s.wins, score: s.score, avg: s.games ? Math.round((s.score / s.games) * 100) / 100 : 0, points: s.points, best: s.best,
          ...(p.state === 'in' ? {} : { gone: true }), ...(p.playerId ? {} : { deleted: true }),
        };
      }).sort((a, b) => b.score - a.score || b.avg - a.avg || b.points - a.points || a.nr - b.nr);
    };
    this.shown.set(c.id, new Set(inside(c).map((p) => p.playerId)));
    return (playerId) => {
      const me = member(c, playerId);
      return {
        ...this._info(c, { members: inside(c).length, ...(playerId === undefined ? {} : { mine: !!me, owner: !!me?.owner }) }),
        ...(me ? { code: c.code } : {}),
        people: table(all, playerId, !!me), month: table(month, playerId, !!me), monthName,
        history: games.slice(0, HISTORY).map(({ id, at, seats, points, placement, score }) => ({ id, at, seats, points, placement, score })), more: games.length > HISTORY,
      };
    };
  }

  /* Für GET /api/tischrunden: nur Öffentliches, ohne „you“, „online“ und Code */
  async publicList(game) { return this._rows(await this.store.circles({ game }), (c) => ({ members: c.members })); }
  async publicView(id) {
    const c = await this.store.circle(id);
    return c?.open ? this._with(id, async (now) => (now?.open ? (await this._views(now))() : null)) : null;
  }

  /** Zeilen der Liste, Runden mit Leuten am Tisch zuerst, sonst zuletzt gespielt zuerst. Eine beschädigte fehlt nur selbst. */
  _rows(list, about) {
    const rows = list.filter((c) => !c.broken).flatMap((c) => { try { return [this._info(c, about(c))]; } catch (error) { this.log(`Tischrunde ${c.id} lässt sich nicht lesen: ${error.message}`); return []; } });
    return rows.sort((a, b) => Number(!!b.table) - Number(!!a.table));
  }

  /** Neuer Stand an alle, die diese Runde offen haben, höchstens alle 1,5 Sekunden. */
  _changed(id) {
    this.dirty.add(id);
    if (this.timer || this.closed) return;
    this.timer = this.hub._after(SHOW_EVERY, async () => {
      this.timer = null;
      const { dirty } = this;
      this.dirty = new Set();
      const wanted = new Set([...this.viewers.values()].filter((v) => dirty.has(v)));
      for (const one of wanted) {
        await this._with(one, async (c) => {
          const view = c && await this._views(c);
          for (const [link, v] of this.viewers) {
            if (v !== one) continue;
            if (!c || !link.open || !link.player || !(c.open || member(c, link.player.id))) this.viewers.delete(link);
            else link.send({ t: 'circle', circle: view(link.player.id) });
          }
        });
      }
      for (const seen of this.shown.keys()) if (![...this.viewers.values()].includes(seen)) this.shown.delete(seen);
    });
  }

  async _answer(link, rid, c, before) {
    const view = await this._views(c, before);
    if (link.player) link.send({ t: 'circle', ...(rid === undefined ? {} : { rid }), circle: view(link.player.id) });
  }

  /* ==================================================== Nachrichten */

  _id(msg) { return string(msg.id, 40, 'id'); }

  async onList(link, msg, rid) {
    const game = msg.game == null ? null : string(msg.game, 40, 'game');
    this.hub._limit('look', link.id);
    const { id } = link.player;
    const own = await this.store.circles({ playerId: id, limit: 200 });
    const mine = new Map(own.map((c) => [c.id, c]));
    const list = this._rows(msg.mine === true ? own.filter((c) => !game || c.game === game) : await this.store.circles({ game }), (c) => ({ members: c.members, mine: mine.has(c.id), owner: !!mine.get(c.id)?.owner }));
    link.send({ t: 'circles', ...(rid === undefined ? {} : { rid }), list });
  }

  /** Die Runde, wenn dieser Spieler sie sehen darf. Sonst dieselbe Antwort wie bei einer, die es nicht gibt. */
  _visible(c, player) { return c && (c.open || member(c, player.id)) ? c : fail('not-found', ...NOWHERE); }
  _owned(c, player) {
    const me = member(this._visible(c, player), player.id);
    if (!me?.owner) fail('not-host', 'Das darf nur, wer die Runde gegründet hat.', 'Only the founder of the circle may do that.');
    return me;
  }
  _stillOpen(c) { if (c.closed) fail('closed', 'Diese Runde ist abgeschlossen.', 'This circle has been closed.'); }

  async onGet(link, msg, rid) {
    const id = this._id(msg);
    const before = msg.before == null ? null : int(msg.before, 1, Number.MAX_SAFE_INTEGER, 'before');
    this.hub._limit('look', link.id);
    const { player } = link;
    await this._with(id, async (c) => {
      this._visible(c, player);
      if (msg.watch === true && link.open) this.viewers.set(link, id);
      await this._answer(link, rid, c, before);
    });
  }

  _results(value) { return value === 'public' || value === 'private' ? value : fail('bad-request'); }
  _entry(value) { return value === 'invite' || value === 'open' ? value : fail('bad-request'); }
  _fits(open, entry) { if (!open && entry === 'open') fail('bad-request', 'Private Ergebnisse gehen nur, wenn man die Runde nur mit Einladung betreten kann.', 'Private results require a circle that people can only join by invitation.'); }

  async onCreate(link, msg, rid) {
    const { hub } = this;
    const { player } = link;
    const pack = hub._game(msg.game); hub._forTwo(pack);
    const options = hub._options(pack, msg.options);
    const players = hub._players(pack, msg.players, options);
    if (players < 2) fail('bad-request', 'Eine Runde braucht mindestens zwei Plätze.', 'A circle needs at least two seats.');
    const name = cleanName(msg.name ?? (player.lang === 'en' ? `${player.name}'s circle` : `Runde von ${player.name}`), { min: 2, max: 40 });
    const data = { players, options, rounds: hub._rounds(pack, players, msg.rounds), help: hub._help(msg.help), entry: this._entry(msg.entry ?? 'invite') };
    const open = this._results(msg.results ?? 'private') === 'public';   // ohne Angabe sieht es niemand
    this._fits(open, data.entry);
    hub._limit('circle', player.id);
    const own = (await this._room(player)).filter((c) => c.owner);
    if (own.length >= MAX_FOUNDED) fail('full', `Du kannst höchstens ${MAX_FOUNDED} Runden gleichzeitig führen. Schließ erst eine ab.`, `You can run at most ${MAX_FOUNDED} circles at a time. Close one first.`);
    hub._limit('circleNew', player.id);
    hub._limit('circleNewIp', link.ipKey);
    const now = this.clock.now();
    const c = {
      id: `r${randomText(9)}`, code: await this._freeCode(), name, game: pack.id, open, closed: false, created: now, last: null, games: 0, data,
      people: [{ nr: 1, playerId: player.id, name: player.name, country: player.country, avatar: player.avatar, state: 'in', owner: true, joined: now }],
    };
    await this._save(c);
    await this._answer(link, rid, c);
  }

  /** Eigene Runden, die noch laufen. Bricht ab, wenn keine mehr dazu passt. */
  async _room(player) {
    const own = (await this.store.circles({ playerId: player.id, limit: 200 })).filter((c) => !c.broken && !c.closed);
    if (own.length >= MAX_JOINED) fail('full', `Du bist schon in ${MAX_JOINED} Runden. Verlass erst eine.`, `You are already in ${MAX_JOINED} circles. Leave one first.`);
    return own;
  }

  async onJoin(link, msg, rid) {
    const { hub } = this;
    const { player } = link;
    let id; let code = null;
    if (msg.code != null) {
      code = string(msg.code, 30, 'code').toUpperCase().replace(/[^A-Z0-9]/g, '');
      hub._limitSecret(link);
      const found = await this.store.circleByCode(code);
      if (!found) fail('not-found', 'Zu diesem Code gibt es keine Runde.', 'There is no circle with this code.');
      hub._refundSecret(link);
      id = found.id;
    } else id = this._id(msg);
    hub._limit('circle', player.id);
    await this._with(id, async (c) => {
      const invited = !!c && code !== null && c.code === code;
      if (!invited) this._visible(c, player);
      if (!member(c, player.id)) {
        this._stillOpen(c);
        const old = c.people.find((p) => p.playerId === player.id);
        if (!invited && (c.data.entry !== 'open' || old?.state === 'removed')) fail('not-open', 'In diese Runde kommst du nur mit einem Einladungscode.', 'You need an invite code to join this circle.');
        if (inside(c).length >= MAX_MEMBERS) fail('full', `Die Runde ist voll, mehr als ${MAX_MEMBERS} Mitglieder gehen nicht.`, `The circle is full, it can have at most ${MAX_MEMBERS} members.`);
        await this._room(player);
        const now = this.clock.now();
        if (old) Object.assign(old, { state: 'in', joined: now });   // wer schon einmal da war, behält Nummer und Punkte
        else c.people.push({ nr: Math.max(0, ...c.people.map((p) => p.nr), ...(await this.store.circleScores(c.id, 'all')).map((s) => s.nr)) + 1, playerId: player.id, name: player.name, country: player.country, avatar: player.avatar, state: 'in', owner: false, joined: now });
        await this._save(c);
      }
      await this._answer(link, rid, c);
    });
  }

  /** Nimmt jemanden aus der Runde. Ohne Partien bleibt keine Spur, sonst steht er als früheres Mitglied in der Tabelle. */
  async _out(c, p, state, answer) {
    const played = (await this.store.circleScores(c.id, 'all')).some((s) => s.nr === p.nr)
      || this._tables(c.id).some((l) => l.state === 'playing' && l.match.seats.some((s) => s.playerId === p.playerId));   // diese Partie zählt gleich noch
    if (played || state === 'removed') Object.assign(p, { state, owner: false }); else c.people = c.people.filter((x) => x !== p);
    const player = this.hub.players.get(p.playerId);
    const gone = !await this._tidy(c);
    if (!player) return;
    for (const link of player.links) if (this.viewers.get(link) === c.id && (gone || !c.open)) this.viewers.delete(link);
    if (this._tables(c.id).includes(player.lobby)) this.hub._leave(player, state === 'removed' ? 'kicked' : 'left');
    this.hub._toPlayer(player, { t: 'circle.left', id: c.id, reason: state === 'removed' ? 'removed' : 'left' }, answer);
  }

  async onLeave(link, msg, rid) {
    const id = this._id(msg);
    const { player } = link;
    this.hub._limit('circle', player.id);
    await this._with(id, async (c) => {
      const me = member(this._visible(c, player), player.id);
      if (!me) fail('not-found', 'Du gehörst nicht zu dieser Runde.', 'You are not a member of this circle.');
      await this._out(c, me, 'gone', { link, rid });
    });
  }

  async onTable(link, msg, rid) {
    const id = this._id(msg);
    const { hub } = this;
    const { player } = link;
    hub._limit('circle', player.id);
    await this._with(id, async (c) => {
      if (!member(this._visible(c, player), player.id)) fail('not-open', 'An diesen Tisch dürfen nur Mitglieder der Runde.', 'Only members of the circle may sit at this table.');
      if (!hub._stillHere(link, player)) return;
      const tables = this._tables(id);
      if (tables.includes(player.lobby)) { hub._lobbyChanged(player.lobby, { link, rid }); return; }
      this._stillOpen(c);
      hub._mustBeFree(player);
      const pack = hub._game(c.game);
      const free = tables.filter((l) => l.state === 'open' && l.seats.some((s) => s.kind === 'open')).sort((a, b) => hub._humans(b).length - hub._humans(a).length)[0];
      if (free) { hub._join(link, free, rid); return; }
      hub._limitCreate(link);
      if (player.lobby) hub._leave(player, null);
      const lobby = hub.openTable(player, {
        module: this, pack, name: c.name, players: c.data.players, options: hub._options(pack, c.data.options), rounds: c.data.rounds, help: c.data.help,
        circle: { id, name: c.name }, stranger: c.data.entry === 'open', left: new Map(), admit: (p) => !!this.live.get(id)?.in.has(p.id),
      });
      if (!this.live.has(id)) this.live.set(id, { tables: new Set(), in: new Set(inside(c).map((p) => p.playerId)), nrs: new Map(c.people.filter((p) => p.playerId).map((p) => [p.playerId, p.nr])) });
      this.live.get(id).tables.add(lobby);
      hub._lobbyChanged(lobby, { link, rid });
    });
  }

  async onConfig(link, msg, rid) {
    const id = this._id(msg);
    const { player } = link;
    const name = msg.name === undefined ? null : cleanName(msg.name, { min: 2, max: 40 });
    const results = msg.results === undefined ? null : this._results(msg.results);
    let entry = msg.entry === undefined ? null : this._entry(msg.entry);
    this.hub._limit('circle', player.id);
    await this._with(id, async (c) => {
      this._owned(c, player);
      if (results === 'public' && !c.open) fail('bad-request', 'Eine private Runde bleibt privat: Alle haben im Vertrauen darauf gespielt. Gründe für öffentliche Ergebnisse eine neue.', 'A private circle stays private: everyone played trusting in that. Start a new one for public results.');
      if (results === 'private' && c.open) entry ??= 'invite';
      const open = results ? results === 'public' : c.open;
      this._fits(open, entry ?? c.data.entry);
      Object.assign(c, { open, name: name ?? c.name, code: msg.newCode === true ? await this._freeCode() : c.code });
      if (entry) c.data.entry = entry;
      await this._save(c);
      await this._answer(link, rid, c);
    });
  }

  async onRemove(link, msg, rid) {
    const id = this._id(msg);
    const nr = int(msg.nr, 1, 1e6, 'nr');
    const { player } = link;
    this.hub._limit('circle', player.id);
    await this._with(id, async (c) => {
      const me = this._owned(c, player);
      const p = inside(c).find((x) => x.nr === nr);
      if (!p) fail('not-found', 'Diese Person gehört nicht zur Runde.', 'This person is not a member of the circle.');
      if (p === me) fail('bad-request', 'Dich selbst kannst du nicht entfernen. Verlass die Runde, dann übernimmt jemand anderes.', 'You cannot remove yourself. Leave the circle and someone else will take over.');
      c.code = await this._freeCode();   // der alte Einladungscode gilt nicht mehr
      await this._out(c, p, 'removed');
      await this._answer(link, rid, c);
    });
  }

  async onClose(link, msg, rid) {
    const id = this._id(msg);
    const { player } = link;
    this.hub._limit('circle', player.id);
    await this._with(id, async (c) => {
      this._owned(c, player);
      c.closed = true;
      for (const lobby of this._tables(id)) if (lobby.state === 'playing') lobby.last = true; else this.hub._close(lobby);   // Angefangenes zählt noch
      await this._save(c);
      await this._answer(link, rid, c);
    });
  }

  async onDelete(link, msg, rid) {
    const id = this._id(msg);
    const { player } = link;
    this.hub._limit('circle', player.id);
    await this._with(id, async (c) => {
      this._owned(c, player);
      const people = inside(c).map((p) => this.hub.players.get(p.playerId)).filter(Boolean);
      await this._erase(c);
      for (const p of people) this.hub._toPlayer(p, { t: 'circle.left', id, reason: 'deleted' }, { link, rid });
    });
  }

  /* ================================================ Haken des Hubs */

  tableChanged(lobby) { if (lobby.circle) this._changed(lobby.circle.id); }
  tableLeft(lobby, player, seat) { lobby.left.set(seat, lobby.left.size); }
  tableCrashed(lobby) { lobby.left.clear(); }
  tableClosed(lobby) {
    if (!lobby.circle) return;
    const live = this.live.get(lobby.circle.id);
    live?.tables.delete(lobby);
    if (live && !live.tables.size) this.live.delete(lobby.circle.id);
    this._changed(lobby.circle.id);
  }

  /** Eine Partie ist zu Ende gespielt. Ab zwei Mitgliedern am Tisch wird sie eingetragen. */
  async tableDone(lobby, match, { totals, left, complete }) {
    const order = lobby.left;
    lobby.left = new Map();
    if (!complete || match.seats.filter((s) => s.playerId).length < 2) return;
    const { id } = lobby.circle;
    const { nrs } = this.live.get(id);
    const gone = totals.map((_, i) => order.get(i) ?? (left[i] ? DRIFTED : null));
    const { placement, score } = tableResult({ totals, teams: match.table.teams, rounds: match.table.history.length, gone });
    const seats = match.seats.map((s, i) => (s.playerId ? { nr: nrs.get(s.playerId) ?? null } : { ai: lobby.seats[i].character.name, level: s.level }));
    const draw = placement.every((p) => p === 1);
    const rows = seats.flatMap((s, i) => (s.nr == null ? [] : [{ nr: s.nr, win: placement[i] === 1 && !draw, score: score[i], points: gone[i] == null ? totals[i] : Math.min(0, totals[i]) }]));   // was die KI für ihn holt, zählt nicht
    const at = this.clock.now();
    await this._with(id, (c) => (c ? this.store.addCircleGame(id, { id: `g${randomText(9)}`, at, period: monthOf(at), data: { seats, points: totals.slice(), placement, score } }, rows) : null));
    this._changed(id);
  }

  arrive(player) { this._seen(player); }
  gone(player) { this._seen(player); }
  profile(player) { this._seen(player); }
  _seen(player) { for (const [id, people] of this.shown) if (people.has(player.id)) this._changed(id); }

  async forget(player) {
    for (const link of player.links) this.viewers.delete(link);
    for (const { id } of await this.store.circles({ playerId: player.id, limit: 1000 })) {
      await this._with(id, async (c) => {
        const p = c && member(c, player.id);
        if (p) await this._out(c, p, 'gone');
      }).catch((error) => { if (!(error instanceof ProtocolError)) throw error; });
    }
  }

  linkClosed(link) { this.viewers.delete(link); }
  shutdown() { this.closed = true; this.clock.clearTimeout(this.timer); }
}
