/*
 * Kartenkammer – Kern (runtime)
 *
 * Eine einzige Datei ohne Importe. Sie läuft unverändert im Browser (Worker),
 * auf dem Server (Node) und in der abgeschotteten Umgebung für fremde Pakete.
 * Beschreibung aller Formate: docs/PAKETFORMAT.md
 */

export const RUNTIME_VERSION = '1.0.0';
export const FORMAT = 'kartenkammer/paket@1';

/* ------------------------------------------------------------------ */
/* Zufall: mulberry32, Zustand ist eine Zahl und damit speicherbar      */
/* ------------------------------------------------------------------ */
export function makeRng(seed) {
  let a = (typeof seed === 'number' ? seed : hashSeed(String(seed))) >>> 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.int = (n) => Math.floor(rng() * n);
  rng.pick = (list) => list[Math.floor(rng() * list.length)];
  Object.defineProperty(rng, 'state', { get: () => a, set: (v) => { a = v >>> 0; } });
  return rng;
}

function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/* ------------------------------------------------------------------ */
/* Karten                                                              */
/* ------------------------------------------------------------------ */
// Karten-ID: "<Blatt>.<Exemplar>", z. B. "CQ.0" und "CQ.1" im Doppelkopf.
// Blatt:     Farbe + Rang. Farben C S H D, Joker "X1", "X2".
export const SUITS = ['C', 'S', 'H', 'D'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];

export const SUIT_NAMES = {
  C: { de: 'Kreuz', en: 'Clubs' },
  S: { de: 'Pik', en: 'Spades' },
  H: { de: 'Herz', en: 'Hearts' },
  D: { de: 'Karo', en: 'Diamonds' },
};
export const RANK_NAMES = {
  2: { de: '2', en: '2' }, 3: { de: '3', en: '3' }, 4: { de: '4', en: '4' }, 5: { de: '5', en: '5' },
  6: { de: '6', en: '6' }, 7: { de: '7', en: '7' }, 8: { de: '8', en: '8' }, 9: { de: '9', en: '9' },
  T: { de: '10', en: '10' }, J: { de: 'Bube', en: 'Jack' }, Q: { de: 'Dame', en: 'Queen' },
  K: { de: 'König', en: 'King' }, A: { de: 'Ass', en: 'Ace' },
};

/** In Texten eines Spiels steht {s2} für den Namen auf Sitz 2. Die Oberfläche setzt ihn ein. */
export const seatNames = (text, name) => String(text).replace(/\{s(\d)\}/g, (_, n) => name(Number(n)));

export const face = (id) => { const p = id.indexOf('.'); return p < 0 ? id : id.slice(0, p); };
export const suit = (id) => id[0];
export const rank = (id) => id[1];
export const EYES = { A: 11, T: 10, K: 4, Q: 3, J: 2 };
/** Augen einer Karte nach deutscher Zählung (Ass 11, Zehn 10, König 4, Dame 3, Bube 2). */
export const eyes = (id) => EYES[id[1]] || 0;

export function cardName(id) {
  const f = face(id);
  if (f[0] === 'X') return { de: 'Joker', en: 'Joker' };
  return {
    de: `${SUIT_NAMES[f[0]].de} ${RANK_NAMES[f[1]].de}`,
    en: `${RANK_NAMES[f[1]].en} of ${SUIT_NAMES[f[0]].en}`,
  };
}

/** Baut die Kartenliste aus der Deck-Beschreibung im Manifest. */
export function buildDeck(def) {
  const cards = [];
  const copies = def.copies || 1;
  for (let c = 0; c < copies; c++) {
    for (const s of def.suits || SUITS) for (const r of def.ranks || RANKS) cards.push(`${s}${r}.${c}`);
    for (let j = 1; j <= (def.jokers || 0); j++) cards.push(`X${j}.${c}`);
  }
  return cards;
}

export function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/** Sichtbare Karte für die Ansicht. */
export const show = (id, extra) => ({ id, face: face(id), ...extra });
/** n verdeckte Karten. Die IDs verraten nichts über das Blatt. */
export const hide = (n, prefix) => Array.from({ length: n }, (_, i) => ({ id: `?${prefix}${i}`, face: null }));

/**
 * Index der stechenden Karte. strength(card, leadCard) liefert eine Zahl;
 * Karten, die nicht stechen können, liefern -1. Bei Gleichstand gewinnt die
 * zuerst gespielte Karte (oder die spätere, wenn laterWins(card) wahr ist).
 */
export function trickWinner(cards, strength, laterWins) {
  let best = 0;
  let bestPower = strength(cards[0], cards[0]);
  for (let i = 1; i < cards.length; i++) {
    const p = strength(cards[i], cards[0]);
    if (p > bestPower || (p === bestPower && laterWins && laterWins(cards[i]))) { best = i; bestPower = p; }
  }
  return best;
}

export const clone = (value) => {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    for (let i = 0; i < value.length; i++) out[i] = clone(value[i]);
    return out;
  }
  const out = {};
  for (const k in value) out[k] = clone(value[k]);
  return out;
};

export const sum = (list, fn = (x) => x) => { let s = 0; for (const x of list) s += fn(x); return s; };

/** Text in der gewünschten Sprache. Texte sind entweder Strings oder { de, en, ... }. */
export function t(text, lang = 'de') {
  if (text == null) return '';
  if (typeof text === 'object') return text[lang] ?? text.en ?? text.de ?? Object.values(text)[0] ?? '';
  return String(text);
}

/** Werkzeugkasten, den jedes Spiel- und KI-Paket als erstes Argument erhält. */
export const kit = Object.freeze({
  version: RUNTIME_VERSION,
  SUITS, RANKS, SUIT_NAMES, RANK_NAMES,
  makeRng, buildDeck, shuffle, face, suit, rank, eyes, cardName, show, hide, trickWinner, clone, sum, t,
});

/* ------------------------------------------------------------------ */
/* Tisch: eine Partie aus mehreren Runden                               */
/* ------------------------------------------------------------------ */
export class RuleError extends Error {}

export class Table {
  /**
   * @param {object} cfg  { game, manifest, players, options, rounds, seed, dealer }
   */
  constructor(cfg) {
    this.game = cfg.game;
    this.manifest = cfg.manifest;
    this.players = cfg.players;
    this.options = { ...defaultOptions(cfg.manifest), ...(cfg.options || {}) };
    this.rounds = cfg.rounds || cfg.manifest.rounds?.default || 1;
    this.rng = makeRng(cfg.seed ?? Math.floor(Math.random() * 2 ** 32));
    this.round = 0;
    this.totals = new Array(this.players).fill(0);
    this.history = [];
    this.dealer = cfg.dealer ?? this.rng.int(this.players);
    this.carry = null;
    this.state = null;
    this.result = null;
    this.moves = 0;
    const opening = this._startRound();
    Object.defineProperty(this, 'opening', { value: opening, enumerable: false });   // Ereignisse der ersten Runde
  }

  static restore(snapshot, { game, manifest }) {
    const table = Object.create(Table.prototype);
    Object.assign(table, clone(snapshot));
    table.game = game;
    table.manifest = manifest;
    table.rng = makeRng(0);
    table.rng.state = snapshot.rng;
    return table;
  }

  snapshot() {
    const { game, manifest, rng, ...rest } = this;
    return { ...clone(rest), rng: rng.state };
  }

  _ctx(events) {
    return {
      players: this.players, options: this.options, dealer: this.dealer, round: this.round,
      rounds: this.rounds, carry: this.carry, rng: this.rng, manifest: this.manifest,
      emit: (event) => { events.push(event); },
    };
  }

  _startRound() {
    const events = [];
    this.round += 1;
    this.result = null;
    this.state = this.game.setup(this._ctx(events));
    this._settle();
    return events;
  }

  _settle() {
    if (this.result) return;
    const result = this.game.result(this.state);
    if (!result) return;
    this.result = result;
    result.points.forEach((p, i) => { this.totals[i] += p; });
    this.history.push({ round: this.round, points: result.points.slice(), title: result.title || null });
    if ('carry' in result) this.carry = result.carry;
  }

  get roundOver() { return this.result !== null; }
  /** Die Partie ist vorbei: alle Runden gespielt oder das Spiel beendet sie selbst (result.matchOver). */
  get over() { return this.roundOver && (this.round >= this.rounds || !!this.result.matchOver); }

  /** Sitze, die gerade am Zug sind (immer eine Liste). */
  turns() {
    if (this.roundOver) return [];
    const who = this.game.turn(this.state);
    return who == null ? [] : Array.isArray(who) ? who : [who];
  }

  auto() { return this.roundOver || !this.game.auto ? null : this.game.auto(this.state) || null; }

  legal(seat) {
    if (this.roundOver || seat == null || seat < 0) return [];
    return this.game.legal(this.state, seat) || [];
  }

  act(seat, actionId) {
    if (this.roundOver) throw new RuleError('round-over');
    if (this.auto()) throw new RuleError('busy');
    if (!this.legal(seat).some((a) => a.id === actionId)) throw new RuleError('illegal');
    const events = [];
    this.game.apply(this.state, seat, actionId, this._ctx(events));
    this.moves += 1;
    this._settle();
    return events;
  }

  runAuto() {
    const auto = this.auto();
    if (!auto) return [];
    const events = [];
    this.game.apply(this.state, null, auto.id, this._ctx(events));
    this.moves += 1;
    this._settle();
    return events;
  }

  nextRound() {
    if (!this.roundOver || this.over) throw new RuleError('not-ready');
    this.dealer = this.result.nextDealer ?? (this.dealer + 1) % this.players;
    return this._startRound();
  }

  view(seat) {
    const v = this.game.view(this.state, seat ?? -1);
    const turns = this.turns();
    return {
      ...v,
      turns,
      result: this.result,
      table: {
        round: this.round, rounds: this.rounds, dealer: this.dealer, players: this.players,
        totals: this.totals.slice(), history: this.history, over: this.over, moves: this.moves,
        options: this.options,
      },
    };
  }

  /** Stichprobe einer möglichen Kartenverteilung aus Sicht von seat. Verrät nie die echte Verteilung. */
  sample(seat, rng = Math.random) {
    if (!this.game.determinize) return null;
    return this.game.determinize(this.state, seat, rng);
  }
}

export function defaultOptions(manifest) {
  const out = {};
  for (const o of manifest.options || []) out[o.id] = o.default;
  return out;
}

/** Übernimmt nur Optionen, die das Manifest kennt, mit erlaubten Werten. */
export function cleanOptions(manifest, given = {}) {
  const out = defaultOptions(manifest);
  for (const o of manifest.options || []) {
    if (!(o.id in given)) continue;
    const v = given[o.id];
    if (o.type === 'toggle') out[o.id] = !!v;
    else if (o.type === 'choice' && o.choices.some((c) => c.value === v)) out[o.id] = v;
  }
  return out;
}

export function playerCounts(manifest) {
  const p = manifest.players;
  if (Array.isArray(p)) return p.slice();
  const out = [];
  for (let n = p.min; n <= p.max; n++) out.push(n);
  return out;
}

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
/**
 * Fragt ein KI-Gehirn nach einem Zug. Das Gehirn sieht nur, was der Sitz sieht.
 * Liefert immer eine gültige Aktions-ID, auch wenn das Gehirn Unsinn antwortet.
 */
export function think(table, seat, brain, level = 2, rng = makeRng(Math.floor(Math.random() * 2 ** 32))) {
  const legal = table.legal(seat);
  if (legal.length === 0) return null;
  if (legal.length === 1) return legal[0].id;
  let choice = null;
  try {
    choice = brain.choose({
      seat, level, rng, legal,
      view: table.view(seat),
      game: table.game,
      options: table.options,
      sample: () => table.sample(seat, rng),
    });
  } catch (error) {
    if (typeof console !== 'undefined') console.warn('KI-Fehler, Ersatzzug:', error);
  }
  if (legal.some((a) => a.id === choice)) return choice;
  return fallbackBrain.choose({ seat, level: 1, rng, legal, game: table.game, sample: () => table.sample(seat, rng) });
}

/** Spielt eine Stichprobe zufällig zu Ende. Liefert das Rundenergebnis oder null. */
export function playout(game, state, rng, maxSteps = 600) {
  const ctx = { rng, emit() {} };
  for (let i = 0; i < maxSteps; i++) {
    const result = game.result(state);
    if (result) return result;
    const auto = game.auto && game.auto(state);
    if (auto) { game.apply(state, null, auto.id, ctx); continue; }
    let who = game.turn(state);
    if (Array.isArray(who)) who = who[0];
    if (who == null) return null;
    const legal = game.legal(state, who);
    if (!legal.length) return null;
    game.apply(state, who, legal[Math.floor(rng() * legal.length)].id, ctx);
  }
  return null;
}

/**
 * Allgemeine KI: funktioniert mit jedem Spiel, das determinize() anbietet.
 * Probiert jeden Zug in vielen zufälligen Verteilungen aus und nimmt den besten.
 */
export const fallbackBrain = {
  choose({ seat, legal, rng, level = 2, game, sample }) {
    const budget = [0, 4, 24, 80][level] ?? 24;
    if (!game?.determinize || budget === 0) return legal[Math.floor(rng() * legal.length)].id;
    const score = new Float64Array(legal.length);
    const ctx = { rng, emit() {} };
    for (let n = 0; n < budget; n++) {
      const base = sample();
      if (!base) break;
      for (let i = 0; i < legal.length; i++) {
        const state = clone(base);
        try {
          game.apply(state, seat, legal[i].id, ctx);
          const result = playout(game, state, rng);
          if (result) score[i] += result.points[seat] - (sum(result.points) - result.points[seat]) / Math.max(1, result.points.length - 1);
        } catch { score[i] -= 1e6; }
      }
    }
    let best = 0;
    for (let i = 1; i < legal.length; i++) if (score[i] > score[best]) best = i;
    return legal[best].id;
  },
};

/* ------------------------------------------------------------------ */
/* Runner: taktet einen Tisch (Pausen, KI-Züge). Läuft überall gleich.   */
/* ------------------------------------------------------------------ */
export class Runner {
  /**
   * @param {object} cfg
   *  table    Table
   *  seats    [{ kind: 'human' | 'ai', level, brain }]
   *  onUpdate ({ events }) => void   nach jeder Änderung
   *  think    async (seat, seatInfo) => actionId   (optional, z. B. für Threads)
   *  pace     Faktor für Pausen (1 = normal, 0 = sofort)
   */
  constructor(cfg) {
    this.table = cfg.table;
    this.seats = cfg.seats;
    this.onUpdate = cfg.onUpdate || (() => {});
    this.thinkFn = cfg.think || (async (seat, info) => think(this.table, seat, info.brain || fallbackBrain, info.level));
    this.pace = cfg.pace ?? 1;
    this.timer = null;
    this.token = 0;
    this.stopped = true;
  }

  start(events = []) { this.stopped = false; this._changed(events); }
  stop() { this.stopped = true; this.token += 1; clearTimeout(this.timer); }
  setPace(pace) { this.pace = pace; }

  act(seat, actionId) {
    const events = this.table.act(seat, actionId);
    this.lastSeat = seat;
    this._changed(events);
  }

  nextRound() { this._changed(this.table.nextRound()); }
  setSeat(seat, info) { this.seats[seat] = info; this.kick(); }

  _changed(events) {
    this.onUpdate({ events });
    this.kick();
  }

  /** Prüft, ob als Nächstes eine Pause oder ein KI-Zug ansteht. */
  kick() {
    if (this.stopped) return;
    clearTimeout(this.timer);
    const token = ++this.token;
    const table = this.table;
    if (table.roundOver) return;
    const auto = table.auto();
    if (auto) {
      this.timer = setTimeout(() => {
        if (token !== this.token || this.stopped) return;
        this._changed(table.runAuto());
      }, (auto.delay ?? 700) * this.pace);
      return;
    }
    const seat = table.turns().find((s) => this.seats[s]?.kind === 'ai');
    if (seat === undefined) return;
    const started = Date.now();
    Promise.resolve(this.thinkFn(seat, this.seats[seat])).then((actionId) => {
      if (token !== this.token || this.stopped) return;
      // Mehrere Schritte desselben Sitzes hintereinander (aufnehmen, drücken, ansagen) laufen zügiger.
      const again = this.lastSeat === seat ? 0.45 : 1;
      this.lastSeat = seat;
      const wait = Math.max(0, (this.seats[seat].delay ?? 750) * again * this.pace - (Date.now() - started));
      this.timer = setTimeout(() => {
        if (token !== this.token || this.stopped) return;
        const legal = table.legal(seat);
        const id = legal.some((a) => a.id === actionId) ? actionId : legal[0]?.id;
        if (id !== undefined) this._changed(table.act(seat, id));
      }, wait);
    });
  }
}

/* ------------------------------------------------------------------ */
/* Manifest prüfen                                                      */
/* ------------------------------------------------------------------ */
const isText = (v) => typeof v === 'string' ? v.length > 0 : !!v && typeof v === 'object' && Object.values(v).every((x) => typeof x === 'string') && Object.keys(v).length > 0;
const isFile = (v) => typeof v === 'string' && /^[A-Za-z0-9_./-]+$/.test(v) && !v.includes('..') && !v.startsWith('/');

/** Liefert eine Liste verständlicher Fehlertexte. Leere Liste = in Ordnung. */
export function validateManifest(m) {
  const e = [];
  const need = (ok, text) => { if (!ok) e.push(text); };
  if (!m || typeof m !== 'object' || Array.isArray(m)) return ['paket.json enthält kein JSON-Objekt.'];
  need(m.format === FORMAT, `"format" muss "${FORMAT}" sein.`);
  need(typeof m.id === 'string' && /^[a-z0-9][a-z0-9-]{1,39}$/.test(m.id), '"id": 2–40 Zeichen, nur Kleinbuchstaben, Ziffern und Bindestriche.');
  need(['game', 'cards', 'coins', 'ai'].includes(m.kind), '"kind" muss game, cards, coins oder ai sein.');
  need(typeof m.version === 'string' && /^\d+\.\d+\.\d+$/.test(m.version), '"version" im Format 1.0.0 angeben.');
  need(isText(m.name), '"name" fehlt.');
  need(typeof m.license === 'string' && m.license, '"license" fehlt, z. B. "CC0-1.0".');
  if (m.kind === 'game') {
    need(isFile(m.entry), '"entry" fehlt: Dateiname des Spielmoduls, z. B. "game.js".');
    if (m.ai !== undefined) need(isFile(m.ai), '"ai" muss ein Dateiname sein.');
    const p = m.players;
    need(Array.isArray(p) ? p.length > 0 && p.every((n) => n >= 1 && n <= 8) : p && p.min >= 1 && p.max >= p.min && p.max <= 8, '"players": { "min": 2, "max": 4 } oder eine Liste wie [3, 4], höchstens 8.');
    need(m.deck && typeof m.deck === 'object', '"deck" fehlt.');
    need(Number.isInteger(m.difficulty) && m.difficulty >= 1 && m.difficulty <= 5, '"difficulty": ganze Zahl von 1 bis 5.');
    need(m.rules && Object.values(m.rules).every(isFile), '"rules": Dateinamen je Sprache, z. B. { "de": "regeln.de.md" }.');
    need(isText(m.summary), '"summary" fehlt.');
    for (const o of m.options || []) {
      need(typeof o.id === 'string' && isText(o.label), 'Jede Option braucht "id" und "label".');
      need(o.type === 'toggle' || (o.type === 'choice' && Array.isArray(o.choices) && o.choices.length > 1), `Option "${o.id}": type toggle oder choice mit mindestens zwei choices.`);
      if (o.type === 'choice') need((o.choices || []).some((c) => c.value === o.default), `Option "${o.id}": default kommt in choices nicht vor.`);
    }
  }
  if (m.kind === 'ai') {
    need(m.games === undefined || Array.isArray(m.games), '"games": Liste von Spiel-IDs oder ["*"].');
    need(m.entry === undefined || isFile(m.entry), '"entry" muss ein Dateiname sein.');
    need(Array.isArray(m.characters) && m.characters.length > 0, '"characters": mindestens eine Figur.');
    for (const c of m.characters || []) {
      need(typeof c.id === 'string' && isText(c.name), 'Jede Figur braucht "id" und "name".');
      need([1, 2, 3].includes(c.level), `Figur "${c.id}": level 1, 2 oder 3.`);
      if (c.portrait !== undefined) need(isFile(c.portrait), `Figur "${c.id}": portrait muss ein Dateiname sein.`);
    }
  }
  if (m.kind === 'cards') {
    need(m.size && m.size.w > 0 && m.size.h > 0, '"size": { "w": 64, "h": 92 } angeben.');
    need(isFile(m.back), '"back": Bilddatei der Rückseite.');
    const sheetOk = m.sheet && isFile(m.sheet.image) && m.sheet.columns > 0 && Array.isArray(m.sheet.order);
    const facesOk = m.faces && Object.values(m.faces).every(isFile);
    need(sheetOk || facesOk, 'Entweder "sheet" (image, columns, order) oder "faces" (Blatt zu Bilddatei) angeben.');
  }
  if (m.kind === 'coins') {
    need(Array.isArray(m.coins) && m.coins.length > 0, '"coins": mindestens eine Münze.');
    for (const c of m.coins || []) need(Number.isInteger(c.value) && c.value > 0 && isFile(c.image), 'Jede Münze braucht "value" (ganze Zahl) und "image".');
    need((m.coins || []).some((c) => c.value === 1), 'Eine Münze mit dem Wert 1 ist nötig, damit jeder Betrag darstellbar ist.');
  }
  return e;
}

/** Welche Blätter braucht ein Spiel, die ein Kartenset nicht hat? */
export function missingFaces(cardManifest, deck) {
  const have = new Set(cardManifest.sheet ? cardManifest.sheet.order : Object.keys(cardManifest.faces || {}));
  return [...new Set(buildDeck(deck).map(face))].filter((f) => !have.has(f) && !(f[0] === 'X' && have.has('X1')));
}
