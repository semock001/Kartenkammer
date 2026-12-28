/*
 * Kleiner Vorrat an Rechen-Threads. Der Haupt-Thread wartet nie auf eine KI:
 * Wer zu lange rechnet, wird beendet und durch einen frischen Thread ersetzt,
 * der Tisch macht dann einen Ersatzzug.
 */
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';

export class ThinkPool {
  /**
   * @param {object} cfg
   *  size       höchstens so viele Threads (Standard: Kerne − 1, mindestens 1, höchstens 4)
   *  timeLimit  Rechenzeit je Zug in ms
   *  loadLimit  Zeit für Start und Laden eines Pakets in ms
   *  profiMs    So lange überlegt „Profi“ (Stufe 4) an einem Zug, in ms. Stehen andere an, wird es weniger
   *  patience   Wer länger als so viele ms in der Schlange stand, rechnet nur noch auf Stufe 1
   */
  constructor({ size, timeLimit = 2000, loadLimit = 8000, patience = 3000, profiMs = 700, log = () => {} } = {}) {
    this.size = size || Math.max(1, Math.min(4, availableParallelism() - 1));
    this.timeLimit = timeLimit;
    this.loadLimit = loadLimit;
    this.patience = patience;
    this.profiMs = profiMs;
    this.log = log;
    this.workers = new Set();
    this.queue = [];
    this.nextId = 1;
    this.closed = false;
    this.stats = { moves: 0, timeouts: 0, eased: 0, waited: 0, longestWait: 0 };
  }

  /** @returns {Promise<string|null>} Aktions-ID oder null, wenn ein Ersatzzug nötig ist. Wirft nie. */
  think(job) {
    if (this.closed) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.queue.push({ job, resolve, at: performance.now() });
      this._next();
    });
  }

  _next() {
    if (!this.queue.length || this.closed) return;
    let worker = [...this.workers].find((w) => !w.task);
    if (!worker) {
      if (this.workers.size >= this.size) return;
      worker = this._spawn();
    }
    const task = this.queue.shift();
    const waited = performance.now() - task.at;
    this.stats.moves += 1;
    this.stats.waited += waited;
    this.stats.longestWait = Math.max(this.stats.longestWait, waited);
    task.id = this.nextId++;
    worker.task = task;
    let { level } = task.job;
    if (waited > this.patience && level > 1) { level = 1; this.stats.eased += 1; }
    worker.timer = setTimeout(() => this._replace(worker, `KI-Thread antwortet nicht (${task.job.manifest.id})`), this.loadLimit);
    worker.thread.postMessage({ ...task.job, level, ms: Math.max(150, Math.round(this.profiMs / (1 + this.queue.length / this.size + waited / 1000))), id: task.id });
  }

  _spawn() {
    const thread = new Worker(new URL('./think-worker.js', import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 256 } });
    const worker = { thread, task: null, timer: null };
    this.workers.add(worker);
    thread.on('message', (msg) => {
      const { task } = worker;
      if (!task || msg.id !== task.id) return;
      clearTimeout(worker.timer);
      if (msg.started) {
        worker.timer = setTimeout(() => this._replace(worker, `KI rechnet länger als ${this.timeLimit} ms (${task.job.manifest.id})`), this.timeLimit);
        return;
      }
      worker.task = null;
      task.resolve(msg.action ?? null);
      this._next();
    });
    thread.on('error', (error) => this._replace(worker, `KI-Thread abgestürzt: ${error.message}`));
    thread.on('exit', () => this._replace(worker, 'KI-Thread beendet'));
    return worker;
  }

  _replace(worker, reason) {
    if (!this.workers.delete(worker)) return;
    clearTimeout(worker.timer);
    worker.thread.terminate();
    const { task } = worker;
    worker.task = null;
    if (!this.closed) { this.stats.timeouts += 1; this.log(reason); }
    task?.resolve(null);
    this._next();
  }

  async close() {
    this.closed = true;
    for (const { resolve } of this.queue.splice(0)) resolve(null);
    await Promise.all([...this.workers].map((w) => {
      this.workers.delete(w);
      clearTimeout(w.timer);
      w.task?.resolve(null);
      return w.thread.terminate();
    }));
  }
}
