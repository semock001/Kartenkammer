/*
 * Lokale Partie gegen KI. Gleiche Schnittstelle wie RemoteSession:
 *   on('game' | 'hint' | 'error' | 'over'), act(id), next(), hint(), leave()
 * Mitgelieferte Pakete laufen in einem gewöhnlichen Worker, importierte in
 * einem abgeschotteten iframe ohne Netz und ohne Zugriff auf die Seite.
 */
import { Emitter } from '../dom.js';
import { settings, saves } from '../store.js';
import * as packs from '../packs.js';
import { SANDBOX_HTML } from './sandbox.js';

const abs = (path) => new URL(path, document.baseURI).href;

export class LocalSession extends Emitter {
  constructor({ gameId, seats, options, rounds, snapshot }) {
    super();
    this.kind = 'local';
    this.gameId = gameId; this.pack = packs.game(gameId);
    this.seats = seats; this.options = options; this.rounds = rounds; this.snapshot = snapshot || null;
    this.can = { hint: true, chat: false, pause: true };
    this.last = null;
  }

  static resume(gameId) {
    const save = saves.get(gameId);
    if (!save || !packs.game(gameId) || save.version !== packs.game(gameId).manifest.version) return null;
    return new LocalSession({ gameId, ...save });
  }

  async start() {
    const brainPacks = [...new Set(this.seats.map((s) => s.pack).filter(Boolean))].map(packs.pack).filter((p) => p?.manifest.entry);
    const foreign = this.pack.imported || brainPacks.some((p) => p.imported);
    const post = foreign ? await this.#sandbox(brainPacks) : this.#worker(brainPacks);
    this.post = post;
    await new Promise((resolve, reject) => { this.booted = resolve; this.failed = reject; setTimeout(() => reject(new Error('timeout')), 15000); });
    const common = { seats: this.seats, pace: settings.pace };
    if (this.snapshot) post({ t: 'restore', snapshot: this.snapshot, ...common });
    else post({ t: 'new', options: this.options, rounds: this.rounds, seed: crypto.getRandomValues(new Uint32Array(1))[0], ...common });
  }

  #worker(brainPacks) {
    const w = new Worker(abs('app/session/worker.js'), { type: 'module' });
    w.onmessage = (e) => this.#receive(e.data);
    w.onerror = (e) => this.#receive({ t: 'crash', text: e.message || 'Worker' });
    w.postMessage({
      t: 'boot', manifest: this.pack.manifest, runtime: abs('core/runtime.js'),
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
    frame.contentWindow.postMessage({ sources, manifest: this.pack.manifest }, '*', [channel.port2]);
    this.stop = () => { channel.port1.close(); frame.remove(); };
    return (m) => channel.port1.postMessage(m);
  }

  #receive(m) {
    if (m.t === 'ready') this.booted();
    else if (m.t === 'game') {
      this.last = m;
      if (m.view?.table?.over) saves.clear(this.gameId);
      else saves.set(this.gameId, { version: this.pack.manifest.version, seats: this.seats, options: this.options, rounds: this.rounds, snapshot: m.snapshot, at: Date.now() });
      this.emit('game', { ...m, deadline: null });
    } else if (m.t === 'hint') this.emit('hint', m.action);
    else if (m.t === 'reject') this.emit('error', { code: 'illegal' });
    else if (m.t === 'warn') console.warn(m.text);
    else if (m.t === 'crash') { this.failed?.(new Error(m.text)); this.emit('error', { code: 'crash', detail: m.text }); }
  }

  act(action) { this.post({ t: 'act', action }); }
  next() { this.post({ t: 'next' }); }
  hint() { this.post({ t: 'hint' }); }
  setPace(pace) { this.post?.({ t: 'pace', pace }); }
  leave() { this.stop?.(); this.clear(); }
}
