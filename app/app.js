/* Zentrale Steuerung: wechselt zwischen Regal, Lobby und Tisch. */
import { fill } from './dom.js';
import { tr, tx } from './i18n.js';
import { theme } from './backdrop.js';
import { LocalSession } from './session/local.js';
import { RemoteSession } from './session/remote.js';
import { createBackend } from './net/backend.js';
import { closeSheets, toast } from './ui/common.js';
import * as packs from './packs.js';
import { withoutOnce } from '../core/runtime.js';
import { write, saves } from './store.js';
import { task, begin, slotOf } from './tag.js';
import { bridge } from './nearby/bridge.js';

class App {
  constructor() { this.root = null; this.table = null; this.chatLog = []; this.muted = new Set(); this.online = createBackend(); this.backend = this.online; }

  /** Tisch am selben Ort: Solange er offen ist, redet die App mit ihm statt mit dem Spielserver. */
  sitNearby(table) { this.backend = table; bridge.tell('awake', { on: true }); }
  #leaveNearby() { const table = this.backend; if (table === this.online) return; this.backend = this.online; table.dispose(); bridge.tell('awake', { on: false }); }

  mount(root) { this.root = root; }
  async show(el) { closeSheets(); document.querySelectorAll('.reader').forEach((x) => x.remove()); fill(this.root, el); scrollTo(0, 0); }

  async home(focusGame) {
    const { shelfView } = await import('./ui/shelf.js');
    this.table = null; this.#leaveNearby(); this.backend.unwatchLobbies(); theme('kammer'); document.title = 'Kartenkammer';
    this.show(shelfView(this, focusGame));
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  }

  async openTable(session) {
    const { TableView } = await import('./ui/table.js');
    this.table?.dispose(); const view = new TableView(this, session); this.table = view; await this.show(view.el); document.title = `${tx(session.pack.manifest.name)} – Kartenkammer`;
    try { await session.start(); } catch (e) {
      console.error(e); view.exit(); toast(session.pack.imported ? tr(`Das importierte Spiel lässt sich nicht starten: ${e.message}`, `The imported game cannot be started: ${e.message}`) : tr('Das Spiel lässt sich nicht starten. Lade die Seite neu.', 'The game cannot be started. Reload the page.'), true);
    }
  }
  playLocal(config) { write('last', config.gameId); return this.openTable(new LocalSession(config)); }
  /** Lernpartie aus dem Paket: zählt nicht und lässt den Spielstand in Ruhe. */
  playLesson(config) { return this.openTable(new LocalSession(config)); }
  /** Vom Tutorial direkt zur ersten eigenen Partie. */
  async setup(gameId) { const { openSetup } = await import('./ui/setup.js'); const pack = packs.game(gameId); openSetup(this, { id: gameId, pack, name: pack.manifest.name }, (fn) => fn); }
  resume(gameId) { const s = LocalSession.resume(gameId); if (s) return this.openTable(s); toast(tr('Dieser Spielstand passt nicht mehr zur aktuellen Version.', 'This saved game no longer fits the current version.'), true); return null; }
  /** Tagesaufgabe: angefangene fortsetzen, sonst ein neuer Versuch mit den Karten dieses Tages. */
  async playDaily(key, kind, fresh = false) {
    const t = task(key, kind); const slot = slotOf(key, kind); const open = !fresh && LocalSession.resume(t.game, slot); if (open) return this.openTable(open);
    const { seatsOf } = await import('./ui/tag.js'); saves.clear(slot); return this.openTable(new LocalSession({ gameId: t.game, seats: seatsOf(t), options: t.options, rounds: t.rounds, seed: t.seed, daily: begin(key, kind) }));
  }
  again(session) { session.leave(); if (session.daily) return this.playDaily(session.daily.key, session.daily.kind, true); return this.playLocal({ gameId: session.gameId, seats: session.seats, options: withoutOnce(packs.game(session.gameId)?.manifest || {}, session.options), rounds: session.rounds }); }

  /* Online */
  async toLobby(session) { this.table?.dispose(); this.table = null; session.detach(); const { lobbyRoom } = await import('./ui/online.js'); if (this.backend.lobby) this.show(lobbyRoom(this)); else this.home(session.gameId); }
  async enterLobby(fresh = true) { if (fresh) { this.chatLog = []; this.muted.clear(); } const { lobbyRoom } = await import('./ui/online.js'); if (this.backend.lobby?.state === 'playing') this.openTable(new RemoteSession(this.backend, this.backend.lobby)); else this.show(lobbyRoom(this)); }
  /** Nach einem Neuladen zurück an den Tisch, an dem man noch sitzt. */
  async backToTable() { try { await this.backend.connect(); } catch { return false; } if (!this.backend.lobby) return false; this.enterLobby(false); toast(tr('Willkommen zurück am Tisch.', 'Welcome back to the table.')); return true; }
  startRemote() { return this.openTable(new RemoteSession(this.backend, this.backend.lobby)); }
  chatText(m, manifest) { if (m.text) return m.text; const p = [...packs.phrases, ...(manifest?.phrases || [])].find((x) => x.id === m.phrase); return p ? tx(p.text) : '…'; }
}
export const app = new App();
