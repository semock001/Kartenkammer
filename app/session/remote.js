/* Online-Partie. Gleiche Schnittstelle wie LocalSession. */
import { Emitter } from '../dom.js';
import { settings } from '../store.js';
import * as packs from '../packs.js';

export class RemoteSession extends Emitter {
  constructor(backend, lobby) {
    super();
    this.kind = 'remote'; this.backend = backend; this.lobby = lobby; this.gameId = lobby.game;
    this.pack = packs.game(lobby.game) || { id: lobby.game, manifest: backend.games.find((g) => g.id === lobby.game), imported: false };
    this.can = { hint: false, chat: true, pause: false, halt: false };
    this.seq = backend.lastGame?.seq || 0; this.last = backend.lastGame || null; this.match = null;
    this.#seats();
    this.off = [
      backend.on('game', (m) => { this.seq = m.seq; this.last = m; if (m.view.live && Date.now() - (this.told || 0) > 1500) { this.told = Date.now(); backend.seen?.(m.seq); } this.emit('game', m); }),   // Echtzeit: Der Server misst daran die Leitung
      backend.on('match', (m) => { this.match = m; this.emit('match', m); }),
      backend.on('lobby', (m) => { this.lobby = m.lobby; this.#seats(); this.emit('lobby', m.lobby); }),
      backend.on('lobbyLeft', (m) => this.emit('left', m)),
      backend.on('chat', (m) => this.emit('chat', m)),
      backend.on('status', (s) => this.emit('status', s)),
      backend.on('error', (e) => this.emit('error', e)),
    ];
  }
  #seats() { this.seats = this.lobby.seats; }
  async start() { this.setPace(settings.pace); this.setHelp(settings.help); if (this.last) this.emit('game', this.last); }
  act(action) { this.backend.act(this.seq, action); }
  attempt(id) { this.backend.attempt(this.seq, id); }
  setHelp(mode) { this.backend.help?.(mode); }   // zählt nur, wenn der Tisch es jedem selbst überlässt
  next() { this.backend.ready(); }
  back() { this.backend.ready(); }   // „Ich bin wieder da“: nimmt der KI den Platz wieder ab
  hint() {}
  setPace(value) { this.backend.pace?.(value); }   // wirkt nur, wenn man allein gegen KI spielt
  chat(data) { return this.backend.chat(data); }
  leave() { this.off.forEach((f) => f()); this.clear(); this.backend.leaveLobby(); }
  detach() { this.off.forEach((f) => f()); this.clear(); }
}
