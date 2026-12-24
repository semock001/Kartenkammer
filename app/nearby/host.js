/*
 * Der Spielserver auf dem Handy des Gastgebers: dieselben Dateien wie auf dem
 * richtigen Server (server/hub.js, server/match.js), aber für genau einen Tisch,
 * ohne Konten, ohne Wertung und ohne Zeitlimit. Wer sich gegenübersitzt, braucht keine Uhr.
 *
 * Läuft in host-worker.js, im Test direkt in Node.
 */
import { Hub } from '../../server/hub.js';

/** Merkt sich nur, wer am Tisch war, damit jemand nach einem Funkloch auf seinen Platz zurückkommt. */
class TableStore {
  #players = new Map();
  async playerByToken(hash) { const p = this.#players.get(hash); return p ? { ...p } : null; }
  async createPlayer({ id, tokenHash, name, country, avatar }) { this.#players.set(tokenHash, { id, name, country, avatar }); }
  async updatePlayer(id, data) { for (const p of this.#players.values()) if (p.id === id) Object.assign(p, { name: data.name, country: data.country, avatar: data.avatar }); }
  async deletePlayer(id) { for (const [k, p] of this.#players) if (p.id === id) this.#players.delete(k); }
  async addReport() {}
  async prune() {}
}

export class Host {
  /**
   * pack        { id, manifest, game, gameFile, brainFile }
   * characters  [{ id, pack, name, level, games, brainFile }]
   * think, phrases, version, clock, log wie beim Hub
   */
  constructor({ pack, characters, version, ...rest }) {
    this.hub = new Hub({
      ...rest, version, rated: false, slim: true, store: new TableStore(), name: 'Am selben Ort',
      packs: { games: new Map([[pack.id, pack]]), characters: new Map(characters.map((c) => [c.id, c])) },
      times: { turn: 0, idleLobby: 12 * 3600000, idleSolo: 12 * 3600000, doneLobby: 12 * 3600000, listEvery: 50, ...rest.times },
      limits: { lobbies: 1, ...rest.limits },
    });
    this.links = new Map();
  }

  /** Neue Leitung. send(text) schickt an dieses Handy, close() legt auf. */
  open(c, send, close) { this.links.set(c, this.hub.connect({ send: (msg) => send(JSON.stringify(msg)), close }, {})); }
  receive(c, text) { this.links.get(c)?.receive(text); }
  closed(c) { this.links.get(c)?.closed(); this.links.delete(c); }

  /** Der Gastgeber räumt den Tisch ab. */
  end() { for (const lobby of [...this.hub.lobbies.values()]) this.hub._close(lobby); }
}
