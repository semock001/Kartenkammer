/*
 * Lokale Partie gegen KI. Gleiche Schnittstelle wie RemoteSession:
 *   on('game' | 'hint' | 'error' | 'over'), act(id), next(), hint(), leave()
 * Mitgelieferte Pakete laufen in einem gewöhnlichen Worker, importierte in
 * einem abgeschotteten iframe ohne Netz und ohne Zugriff auf die Seite.
 */
import { Emitter } from '../dom.js';
import { settings, saves } from '../store.js';
import { tr } from '../i18n.js';
import { slotOf } from '../tag.js';
import * as packs from '../packs.js';
import { SANDBOX_HTML } from './sandbox.js';

const abs = (path) => new URL(path, document.baseURI).href;

export class LocalSession extends Emitter {
  constructor({ gameId, seats, options, rounds, snapshot, lesson, at = 0, seed, daily }) {
    super();
    this.kind = 'local';
    this.gameId = gameId; this.pack = gameId && packs.game(gameId);
    this.seats = seats; this.options = options; this.rounds = rounds; this.snapshot = snapshot || null;
    this.at = at; this.lesson = lesson || null;                                // Lernpartie: { id, name, steps … } aus dem Paket
    this.seed = seed; this.daily = daily || null;                              // Tagesaufgabe: feste Karten, eigener Spielstand { key, kind, late, nr }
    this.slot = daily ? slotOf(daily.key, daily.kind) : gameId;
    this.can = { hint: true, chat: false, pause: true, halt: true };
    this.last = null;
  }

  static resume(gameId, slot = gameId) {
    const save = saves.get(slot);
    if (!save || !packs.game(gameId) || save.version !== packs.game(gameId).manifest.version) return null;
    return new LocalSession({ gameId, ...save });
  }

  async start(safe = false) {
    this.safe = safe;
    const brainPacks = [...new Set(this.seats.map((s) => s.pack).filter(Boolean))].map(packs.pack).filter((p) => p?.manifest.entry);
    const foreign = this.pack.imported || brainPacks.some((p) => p.imported);
    const post = foreign ? await this.#sandbox(brainPacks) : this.#worker(brainPacks);
    this.post = post; this.ready = false;
    await new Promise((resolve, reject) => { this.booted = () => { this.ready = true; resolve(); }; this.failed = reject; setTimeout(() => reject(new Error(tr('Das Paket antwortet nicht.', 'The pack does not respond.'))), 12000); });
    const common = { seats: this.seats, pace: settings.pace, help: settings.help };
    if (this.lesson) post({ t: 'lesson', lesson: this.lesson, at: this.at, pace: settings.pace });
    else if (this.snapshot) post({ t: 'restore', snapshot: this.snapshot, ...common });
    else post({ t: 'new', options: this.options, rounds: this.rounds, seed: this.seed ?? crypto.getRandomValues(new Uint32Array(1))[0], single: !!this.daily, ...common });
  }

  #worker(brainPacks) {
    const w = new Worker(abs('app/session/worker.js'), { type: 'module' });
    w.onmessage = (e) => this.#receive(e.data);
    w.onerror = (e) => this.#receive({ t: 'crash', text: e.message || 'Worker' });
    w.postMessage({
      t: 'boot', safe: this.safe, manifest: this.pack.manifest, runtime: abs('core/runtime.js'),
      game: packs.fileUrl(this.pack, this.pack.manifest.entry),
      ai: this.pack.manifest.ai ? packs.fileUrl(this.pack, this.pack.manifest.ai) : null,
      brains: Object.fromEntries(brainPacks.map((p) => [p.id, packs.fileUrl(p, p.manifest.entry)])),
    });
    this.stop = () => w.terminate();
    return (m) => w.postMessage(m);
  }

  async #sandbox(brainPacks) {
    const text = async (path) => (await fetch(abs(path))).text();
    const sources = {
      worker: await text('app/session/worker.js'), runtime: await text('core/runtime.js'),
      game: await packs.fileText(this.pack, this.pack.manifest.entry),
      ai: this.pack.manifest.ai ? await packs.fileText(this.pack, this.pack.manifest.ai) : null,
      brains: Object.fromEntries(await Promise.all(brainPacks.map(async (p) => [p.id, await packs.fileText(p, p.manifest.entry)]))),
    };
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1; frame.title = 'Paket'; frame.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden';
    frame.srcdoc = SANDBOX_HTML;
    document.body.append(frame);
    await new Promise((resolve) => { frame.onload = resolve; });
    const channel = new MessageChannel();
    channel.port1.onmessage = (e) => this.#receive(e.data);
    frame.contentWindow.postMessage({ sources, manifest: this.pack.manifest, safe: this.safe }, '*', [channel.port2]);
    this.stop = () => { channel.port1.close(); frame.remove(); };
    return (m) => channel.port1.postMessage(m);
  }

  #receive(m) {
    if (m.t === 'ready') this.booted();
    else if (m.t === 'game') {
      this.last = m; this.#watch(m);
      if (this.lesson) { /* eine Lernpartie fasst den Spielstand nicht an */ } else if (m.view?.table?.over) saves.clear(this.slot);
      else saves.set(this.slot, { ...(this.daily && { daily: this.daily, seed: this.seed }), version: this.pack.manifest.version, seats: this.seats, options: this.options, rounds: this.rounds, snapshot: m.snapshot, at: Date.now() });
      this.emit('game', { ...m, deadline: m.deadline || null });
    } else if (m.t === 'hint') this.emit('hint', m);
    else if (m.t === 'reject') this.emit('error', { code: 'illegal' });
    else if (m.t === 'warn') { console.warn(m.text); this.emit('warned', m.text); }
    else if (m.t === 'probed') this.emit('probed');
    else if (m.t === 'crash') { clearTimeout(this.guard); if (!this.ready) this.failed?.(new Error(m.text)); else this.emit('error', { code: 'crash', detail: m.text }); }
  }

  /**
   * Notbremse: Ist die KI oder ein automatischer Schritt dran und es kommt lange
   * nichts, steckt der Code in einer Schleife. Dann geht es vom letzten Stand mit
   * der allgemeinen KI weiter. Hängt auch das, ist das Spiel selbst kaputt.
   */
  #watch(m) {
    clearTimeout(this.guard);
    if (!m.busy) return;
    this.guard = setTimeout(async () => {
      this.stop?.();
      if (this.safe) { this.emit('error', { code: 'crash', detail: 'Endlosschleife' }); return; }
      this.snapshot = this.last.snapshot; this.emit('stuck');
      try { await this.start(true); } catch (e) { this.emit('error', { code: 'crash', detail: e.message }); }
    }, 9000 + 3000 * settings.pace);
  }

  /** Lädt ein Paket einmal in der Abschottung und spielt ein paar Züge. Wirft bei Fehlern. */
  static async probe(pack) {
    const s = new LocalSession({ gameId: null, seats: [] });
    s.pack = pack.kind === 'game' ? pack : packs.game('mau-mau');
    try {
      s.post = await s.#sandbox(pack.kind === 'ai' && pack.manifest.entry ? [pack] : []); s.ready = false;
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(tr('Das Paket antwortet nicht. Steckt der Code in einer Endlosschleife?', 'The pack does not respond. Is the code stuck in an endless loop?'))), 8000);
        const fail = (e) => { clearTimeout(timer); reject(e); };
        s.booted = () => { s.ready = true; if (pack.kind === 'game') s.post({ t: 'probe' }); else { clearTimeout(timer); resolve(); } };
        s.failed = fail; s.on('error', (e) => fail(new Error(e.detail || e.code))); s.on('probed', () => { clearTimeout(timer); resolve(); }); s.on('warned', (t) => fail(new Error(t)));
      });
    } finally { s.stop?.(); s.clear(); }
  }

  /** Lernpartie: weiter, zurück, von vorn oder eine Antwort. */
  step(go = 'next') { this.post(typeof go === 'number' ? { t: 'step', answer: go } : { t: 'step', go }); }
  act(action) { this.post({ t: 'act', action }); }
  attempt(id) { this.post({ t: 'try', id }); }
  setHelp(mode) { this.post?.({ t: 'help', mode }); }
  next() { this.post({ t: 'next' }); }
  hint() { this.post({ t: 'hint' }); }
  setPace(pace) { this.post?.({ t: 'pace', pace }); }
  /** Echtzeit: Solange das Menü offen ist oder das Handy schläft, spielt auch die KI nicht weiter. */
  halt(on) { this.post?.({ t: 'halt', on }); }
  leave() { clearTimeout(this.guard); this.stop?.(); this.clear(); }
}
