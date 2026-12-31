/* Zentrale Steuerung: wechselt zwischen Regal, Lobby und Tisch. */
import { fill } from './dom.js';
import { tr, tx } from './i18n.js';
import { theme } from './backdrop.js';
import { play } from './audio.js';
import { LocalSession } from './session/local.js';
import { RemoteSession } from './session/remote.js';
import { createBackend } from './net/backend.js';
import { closeSheets, toast } from './ui/common.js';
import * as packs from './packs.js';
import { withoutOnce } from '../core/runtime.js';
import { write, saves } from './store.js';
import { task, begin, slotOf } from './tag.js';
import { bridge } from './nearby/bridge.js';
import { Saal, pingText } from './saal.js';

class App {
  constructor() { this.root = null; this.table = null; this.chatLog = []; this.muted = new Set(); this.online = createBackend(); this.backend = this.online; this.saal = new Saal(this.online); this.saal.on('ping', (m) => { play('say'); toast(pingText(m), false, async () => (await import('./ui/saal.js')).openSaal(this, { to: m.from })); }); this.#tournaments(); }

  /** Turniere melden sich von selbst, egal wo man in der App gerade ist: Aufruf zum Tisch, Einlass, Ergebnis. */
  #tournaments() {
    const seat = () => { this.call?.close(); this.call = null; if (this.backend === this.online) this.enterLobby(); };
    const ask = async (title, text, yes) => { const { sheet, btn } = await import('./ui/common.js'); this.call?.close(); const s = sheet(title); s.body.append((await import('./dom.js')).h('p', text)); s.footer(btn(tr('Zum Tisch', 'To the table'), yes, 'gold big')); this.call = s; };
    this.online.on('lobby', ({ lobby }) => {
      if (!lobby.tournament || this.seated === lobby.id || this.returning) return; this.seated = lobby.id; const t = this.table;
      if (t && !t.view?.table.over && lobby.state !== 'playing') ask(tr('Dein Turniertisch steht bereit', 'Your tournament table is ready'), tr('Die laufende Partie wird gesichert, du kannst sie später fortsetzen.', 'Your current game is saved, you can continue it later.'), seat); else seat();
    });
    this.online.on('tournamentCall', (m) => ask(tr('Dein Turniertisch steht bereit', 'Your tournament table is ready'), tr(`${tx(m.name)}, ${m.leg}. Durchgang. Verlass den anderen Tisch und setz dich bis ${new Date(m.until).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr dazu, sonst spielt eine KI für dich.`, `${tx(m.name)}, leg ${m.leg}. Leave the other table and take your seat by ${new Date(m.until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}, or an AI plays for you.`), async () => { this.call?.close(); this.call = null; if (this.table?.session.kind === 'remote') { this.table.dispose(); this.table = null; } this.online.leaveLobby(); try { await this.online.joinLobby({ id: m.lobbyId }); } catch (e) { const { errorText } = await import('./ui/common.js'); toast(errorText(e), true); this.home(); } }));
    this.online.on('tournamentNote', async (m) => (await import('./ui/turniere.js')).tournamentNote(this, m));
  }
  /** Erfolge, die nicht am Tisch entstehen: turnier, turniersieg, tischrunde. */
  async won(...what) { const { tell } = await import('./erfolge.js'); const { announce } = await import('./ui/erfolge.js'); const got = what.map(tell); announce({ list: got.flatMap((x) => x.list), rewards: got.flatMap((x) => x.rewards) }); }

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
  async enterLobby(fresh = true) { this.seated = this.backend.lobby?.id; if (fresh) { this.chatLog = []; this.muted = new Set(this.saal.stumm.keys()); } const { lobbyRoom } = await import('./ui/online.js'); if (this.backend.lobby?.state === 'playing') this.openTable(new RemoteSession(this.backend, this.backend.lobby)); else this.show(lobbyRoom(this)); }
  /** Nach einem Neuladen zurück an den Tisch, an dem man noch sitzt. */
  async backToTable() { this.returning = true; try { await this.backend.connect(); } catch { return false; } finally { this.returning = false; } if (!this.backend.lobby) return false; this.enterLobby(false); toast(tr('Willkommen zurück am Tisch.', 'Welcome back to the table.')); return true; }
  startRemote() { return this.openTable(new RemoteSession(this.backend, this.backend.lobby)); }
  chatText(m, manifest) { if (m.text) return m.text; const p = [...packs.phrases, ...(manifest?.phrases || [])].find((x) => x.id === m.phrase); return p ? tx(p.text) : '…'; }
}
export const app = new App();
