/*
 * Der Saal: Chat für alle, die verbunden sind, und Flüstern zu zweit. Ein Modul am Hub (hub.use).
 *
 * Unter Fremden gibt es keinen freien Text. Eine Nachricht besteht aus Bausteinen (catalog/bausteine.json), manche mit
 * einer Lücke für ein Spiel, eine Zahl oder eine Zeit. Verschickt werden nur ihre Kennungen, jede App zeigt sie in ihrer
 * eigenen Sprache. Beim Flüstern ist freier Text erlaubt, sobald beide einander geschrieben haben.
 *
 * Alles steht nur im Arbeitsspeicher: die letzten Nachrichten an alle, wer mit wem geflüstert hat und was sich melden lässt.
 *
 * Nachrichten: docs/PROTOKOLL.md
 */
import { readFile } from 'node:fs/promises';
import { fail } from './errors.js';
import { chatText, int, isObject, string } from './checks.js';
import { randomText } from './zufall.js';

export const MAX_PARTS = 4;
const LOG = 60;                 // so viele Nachrichten an alle sieht, wer dazukommt
const PEOPLE = 80;              // so viele Namen stehen höchstens in der Liste
const PEOPLE_EVERY = 3000;
const CONTACT_FOR = 86400000;   // so lange gilt, dass zwei sich kennen
const MAX_BLOCKED = 300;
const DAYS = 86400000;

/** Liest die Bausteine: Kennung → { luecke, de } */
export async function loadBlocks(file) {
  const out = new Map(); let data; try { data = JSON.parse(await readFile(file, 'utf8')); } catch { return out; }
  for (const g of data.gruppen) for (const b of g.bausteine) out.set(b.id, { luecke: b.luecke || null, de: b.text.de }); return out;
}

const pairOf = (a, b) => (a < b ? `${a} ${b}` : `${b} ${a}`);

export class Saal {
  /** blocks: siehe loadBlocks. silenced: async () => Map(Kennung → bis wann), wen der Betreiber hier nicht mehr schreiben lässt */
  constructor({ hub, blocks, log = hub.log, silenced = async () => new Map() }) {
    this.hub = hub; this.blocks = blocks; this.log = log; this.clock = hub.clock; this.silenced = silenced;
    this.here = new Map();       // Spieler → { open, blocked: Set(Kennungen) }
    this.recent = [];
    this.contacts = new Map();   // Paar → { von: Set(Kennungen), at }
    this.timer = null;
    this.handlers = {
      'saal.join': (...a) => this.onJoin(...a), 'saal.leave': (...a) => this.onLeave(...a), 'saal.say': (...a) => this.onSay(...a),
      'saal.whisper': (...a) => this.onWhisper(...a), 'saal.block': (...a) => this.onBlock(...a),
    };
  }

  welcome() { return { saal: true }; }

  /* ------------------------------------------------------------ Kommen und gehen */

  onJoin(link, msg, rid) {
    const { player } = link; const old = this.here.get(player); const blocked = Array.isArray(msg.stumm) ? msg.stumm.filter((x) => typeof x === 'string' && x.length < 40).slice(0, MAX_BLOCKED) : null;
    const state = { open: old?.open || msg.offen === true, blocked: blocked ? new Set(blocked) : old?.blocked || new Set() }; this.here.set(player, state);
    link.send({ t: 'saal', ...(rid === undefined ? {} : { rid }), log: this.recent.filter((m) => !state.blocked.has(m.from.id)), ...this._people() });
    if (state.open !== !!old?.open) this._peopleLater();
  }
  onLeave(link, msg, rid) { this._drop(link.player); this.hub._ok(link, rid); }
  onBlock(link, msg, rid) {
    const state = this.here.get(link.player); const id = string(msg.id, 40, 'id'); if (!state) fail('bad-request');
    if (msg.on === false) state.blocked.delete(id); else if (state.blocked.size < MAX_BLOCKED) state.blocked.add(id); this.hub._ok(link, rid);
  }
  gone(player) { this._drop(player); }
  profile(player) { if (this.here.get(player)?.open) this._peopleLater(); }
  /** Jemand löscht alles über sich: Auch hier bleibt nichts zurück. */
  forget(player) {
    this.recent = this.recent.filter((m) => m.from.id !== player.id); for (const pair of this.contacts.keys()) if (pair.split(' ').includes(player.id)) this.contacts.delete(pair); this._drop(player);
  }
  shutdown() { this.clock.clearTimeout(this.timer); this.here.clear(); }

  _drop(player) { const state = this.here.get(player); if (!state) return; this.here.delete(player); if (state.open) this._peopleLater(); }

  /** Wer den Chat aufgeschlagen hat. Nur verbunden zu sein, zeigt noch keinen Namen. */
  _people() {
    const all = [...this.here].filter(([, s]) => s.open).map(([p]) => p); const free = (p) => (p.lobby ? 1 : 0);
    return { n: all.length, leute: all.sort((a, b) => free(a) - free(b) || a.name.localeCompare(b.name, 'de')).slice(0, PEOPLE).map((p) => ({ ...this.hub._you(p), tisch: p.lobby ? p.lobby.pack.id : null })) };
  }
  _peopleLater() {
    if (this.timer) return; this.timer = this.hub._after(PEOPLE_EVERY, () => { this.timer = null; const m = { t: 'saal.leute', ...this._people() }; for (const [p, s] of this.here) if (s.open) this.hub._toPlayer(p, m); });
  }

  /* ------------------------------------------------------------ Schreiben */

  /** ['suche-leute', 'skat'] → geprüft. Eine Nachricht hat ein bis vier Bausteine. */
  _parts(list) {
    if (!Array.isArray(list) || !list.length || list.length > MAX_PARTS) fail('bad-request', `Eine Nachricht hat ein bis ${MAX_PARTS} Bausteine.`, `A message has one to ${MAX_PARTS} phrases.`);
    return list.map((x) => {
      const [id, value] = Array.isArray(x) ? x : [x]; const block = typeof id === 'string' && this.blocks.get(id); if (!block) fail('not-found', 'Diesen Baustein kennt der Server nicht.', 'Unknown phrase.');
      if (!block.luecke) return id;
      if (block.luecke === 'spiel') { if (typeof value !== 'string' || !this.hub.games.has(value)) fail('not-found', 'Dieses Spiel kennt der Server nicht.', 'Unknown game.'); return [id, value]; }
      if (block.luecke === 'zahl') return [id, int(value, 1, 60, 'zahl')];
      const now = this.clock.now(); return [id, int(value, now - DAYS / 24, now + 14 * DAYS, 'zeit')];
    });
  }

  async _mayWrite(link) {
    const { player } = link; if (!this.here.has(player)) this.here.set(player, { open: true, blocked: new Set() });
    this.hub._limit('saal', player.id); const until = (await this.silenced()).get(player.id);
    if (until > this.clock.now()) fail('silenced');
    if (!this.hub._stillHere(link, player)) return null; const state = this.here.get(player); if (state && !state.open) { state.open = true; this._peopleLater(); } return player;
  }
  _message(player, more) { return { id: `c${randomText(6)}`, from: this.hub._you(player), at: this.clock.now(), ...more }; }
  /** Damit sich die Nachricht melden lässt. Der Betreiber liest sie auf Deutsch. */
  _remember(m, seen) {
    const text = m.text ?? (m.teile || []).map((x) => { const [id, v] = Array.isArray(x) ? x : [x]; const b = this.blocks.get(id); return b.de.replace('{0}', b.luecke === 'zeit' ? new Date(v).toISOString().slice(0, 16) : v); }).join(' ');
    this.hub.remember(m.id, { text: text || '[Einladung]', from: m.from.id, name: m.from.name, game: m.an ? 'flüstern' : 'saal', at: m.at, seen: new Set(seen.map((p) => p.id)), reported: new Set() });
  }

  async onSay(link, msg, rid) {
    const teile = this._parts(msg.teile); const player = await this._mayWrite(link); if (!player) return;
    const last = this.recent.findLast((m) => m.from.id === player.id); if (last && this.clock.now() - last.at < 30000 && JSON.stringify(last.teile) === JSON.stringify(teile)) fail('rate', 'Das hast du gerade schon geschrieben.', 'You have just written that.');
    if (!this.hub.allow('saalAll', 'alle')) fail('rate');
    const lobby = msg.tisch === true ? player.lobby : null; if (msg.tisch === true && !(lobby?.listed && lobby.state === 'open')) fail('bad-request', 'Nur ein offener Tisch aus der Liste lässt sich hier zeigen. Zu einem privaten lädst du per Flüstern ein.', 'Only an open table from the list can be shown here. Invite people to a private one by whispering.');
    const m = this._message(player, { teile, ...(lobby ? { tisch: this._table(lobby) } : {}) }); this.recent.push(m); if (this.recent.length > LOG) this.recent.shift();
    const readers = [...this.here].filter(([p, s]) => p === player || !s.blocked.has(player.id)).map(([p]) => p); this._remember(m, readers); for (const p of readers) this.hub._toPlayer(p, { t: 'saal.msg', m }, { link, rid });
  }

  _table(lobby) { return { id: lobby.id, spiel: lobby.pack.id, name: lobby.name, passwort: !!lobby.secret }; }

  async onWhisper(link, msg, rid) {
    const to = [...this.here.keys()].find((p) => p.id === string(msg.an, 40, 'an')); const from = link.player;
    if (!to || to === from) fail('not-found', 'Diese Person ist gerade nicht da.', 'This person is not here right now.');
    const pair = pairOf(from.id, to.id); const contact = this.contacts.get(pair); const free = contact?.von.size === 2;
    const body = {}; let guest = null;
    if (msg.einladung === true) {
      const { lobby } = from; if (!lobby || lobby.state !== 'open' || lobby.admit || lobby.module) fail('bad-request', 'Du sitzt gerade an keinem Tisch, zu dem du einladen kannst.', 'You are not at a table you can invite people to.');
      if (!lobby.seats.some((s) => s.kind === 'open')) fail('full'); guest = lobby;
    } else if (msg.text != null) { if (!free) fail('phrases-only', 'Freien Text gibt es beim Flüstern, sobald ihr euch beide geschrieben habt.', 'You can write freely when whispering once you have both written to each other.'); body.text = chatText(msg.text); } else body.teile = this._parts(msg.teile);
    const player = await this._mayWrite(link); if (!player) return; const target = this.here.get(to); if (!target) fail('not-found', 'Diese Person ist gerade nicht da.', 'This person is not here right now.');
    // Die Einladung öffnet den Tisch nur für diese eine Person, auch ohne Passwort oder Code.
    if (guest) { const pass = randomText(16); (guest.passes ||= new Map()).set(pass, to.id); if (guest.passes.size > 60) guest.passes.delete(guest.passes.keys().next().value); body.einladung = { ...this._table(guest), karte: pass }; }
    const known = this.contacts.get(pair) || { von: new Set() }; known.von.add(player.id); known.at = this.clock.now(); this.contacts.set(pair, known); if (this.contacts.size > 20000) this.contacts.delete(this.contacts.keys().next().value);
    const m = this._message(player, { an: this.hub._you(to), ...body, frei: known.von.size === 2 }); const heard = !target.blocked.has(player.id);
    this._remember(m, heard ? [to] : []); this.hub._toPlayer(player, { t: 'saal.whisper', m: guest ? { ...m, einladung: this._table(guest) } : m }, { link, rid });
    if (heard) this.hub._toPlayer(to, { t: 'saal.whisper', m });   // wer stummgeschaltet ist, erfährt es nicht
  }

  sweep(now) { for (const [pair, c] of this.contacts) if (c.at < now - CONTACT_FOR) this.contacts.delete(pair); this.recent = this.recent.filter((m) => m.at > now - DAYS / 2); }
}
