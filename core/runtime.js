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
// Blatt:     Farbe + Rang. Farben C S H D, Joker "X1", "X2". Tarockblatt: Trümpfe "T1" bis "T21", der Sküs oder Excuse "T0", Reiter mit Rang N.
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
  K: { de: 'König', en: 'King' }, A: { de: 'Ass', en: 'Ace' }, N: { de: 'Reiter', en: 'Knight' },
};

/** In Texten eines Spiels steht {s2} für den Namen auf Sitz 2. Die Oberfläche setzt ihn ein. */
export const seatNames = (text, name) => String(text).replace(/\{s(\d)\}/g, (_, n) => name(Number(n)));

export const face = (id) => { const p = id.indexOf('.'); return p < 0 ? id : id.slice(0, p); };
export const suit = (id) => id[0];
export const rank = (id) => (id[0] === 'T' ? face(id).slice(1) : id[1]);
/** Nummer eines Tarocks: 1 bis 21, der Sküs (Excuse) ist 0. Für andere Karten -1. */
export const tarock = (id) => (id[0] === 'T' ? Number(face(id).slice(1)) : -1);
export const EYES = { A: 11, T: 10, K: 4, Q: 3, J: 2 };
/** Augen einer Karte nach deutscher Zählung (Ass 11, Zehn 10, König 4, Dame 3, Bube 2). */
export const eyes = (id) => EYES[id[1]] || 0;

export function cardName(id) {
  const f = face(id);
  if (f[0] === 'X') return { de: 'Joker', en: 'Joker' };
  if (f[0] === 'T') return f === 'T0' ? { de: 'Sküs', en: 'Fool' } : { de: `Tarock ${f.slice(1)}`, en: `Trump ${f.slice(1)}` };
  return {
    de: `${SUIT_NAMES[f[0]].de}-${RANK_NAMES[f[1]].de}`,
    en: `${RANK_NAMES[f[1]].en} of ${SUIT_NAMES[f[0]].en}`,
  };
}

/** Baut die Kartenliste aus der Deck-Beschreibung im Manifest. */
export function buildDeck(def) {
  const cards = [];
  const copies = def.copies || 1;
  for (let c = 0; c < copies; c++) {
    if (def.faces) for (const f of def.faces) cards.push(`${f}.${c}`);                       // Ränge je Farbe verschieden: Die Blätter stehen einzeln da
    else for (const s of def.suits || SUITS) for (const r of def.ranks || RANKS) cards.push(`${s}${r}.${c}`);
    for (let j = 1; j <= (def.jokers || 0); j++) cards.push(`X${j}.${c}`);
    if (def.tarock) for (let n = 0; n <= 21; n++) cards.push(`T${n}.${c}`);
  }
  return cards;
}

export function shuffle(list, rng) {
  rng.look?.(list); if (rng.stack?.length === list.length && list.every((c) => rng.stack.includes(c))) { const fixed = rng.stack; rng.stack = null; return fixed.slice(); }   // Lernpartie: Die Karten liegen fest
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
  makeRng, buildDeck, shuffle, face, suit, rank, eyes, tarock, cardName, show, hide, trickWinner, clone, sum, t, foresee,
});

/* ------------------------------------------------------------------ */
/* Tisch: eine Partie aus mehreren Runden                               */
/* ------------------------------------------------------------------ */
export class RuleError extends Error {}

/** Warum eine Karte nicht geht, wenn das Spiel es nicht selbst sagt: „Du bist dran: Herz bedienen“ wird zu „Herz bedienen“. */
function reasonOf(prompt) {
  const cut = (t) => { const m = /^(?:Du bist dran|Your turn): (.+)$/.exec(t || ''); return m && m[1][0].toUpperCase() + m[1].slice(1); };
  const de = cut(prompt?.de); const en = cut(prompt?.en); return de && en ? { de, en } : null;
}

export class Table {
  /**
   * @param {object} cfg  { game, manifest, players, options, rounds, seed, dealer, single }   single: feste Rundenzahl, auch wenn das Spiel sonst bis zu einem Punktziel geht (Tagesaufgabe)
   */
  constructor(cfg) {
    this.game = cfg.game;
    this.manifest = cfg.manifest;
    this.players = cfg.players;
    this.options = { ...defaultOptions(cfg.manifest), ...(cfg.options || {}) };
    this.rounds = (!cfg.single && cfg.game.rounds?.({ players: cfg.players, options: this.options })) || cfg.rounds || roundChoices(cfg.manifest, cfg.players).default;   // ein Spiel kann seine Länge selbst nennen
    this.goal = cfg.single ? null : goalOf(cfg.manifest, this.options);
    if (this.goal) this.rounds = Math.max(this.rounds, 99);      // gespielt wird bis zum Punktziel, nicht über feste Runden
    this.teams = teamsOf(cfg.manifest, cfg.players, this.options);
    this.help = Array.from({ length: cfg.players }, (_, i) => cleanHelp(cfg.help?.[i]));   // Spielhilfe je Sitz
    this.fails = new Array(cfg.players).fill(0);                                         // Fehlversuche in dieser Partie
    this.fouls = new Array(cfg.players).fill(0);                                         // davon in dieser Runde bestraft
    this.rng = makeRng(cfg.seed ?? Math.floor(Math.random() * 2 ** 32));
    if (cfg.stack) this.rng.stack = cfg.stack.slice();                                     // feste Reihenfolge für die erste Runde
    this.round = 0;
    this.totals = new Array(this.players).fill(0);
    this.history = [];
    this.dealer = cfg.dealer ?? this.rng.int(this.players);
    this.carry = cfg.carry ?? null;
    this.state = null;
    this.result = null;
    this.moves = 0;
    this.time = 0;                                                                        // gespielte Zeit dieser Runde in ms, ohne Pausen. Runner und Server schreiben sie fort
    const opening = this._startRound();
    Object.defineProperty(this, 'opening', { value: opening, enumerable: false });   // Ereignisse der ersten Runde
  }

  static restore(snapshot, { game, manifest }) {
    const table = Object.create(Table.prototype);
    Object.assign(table, clone(snapshot));
    table.help ||= new Array(table.players).fill('aktiv'); table.fails ||= new Array(table.players).fill(0); table.fouls ||= new Array(table.players).fill(0); table.time ||= 0;   // ältere Spielstände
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

  _ctx(events, at = {}) {
    return {
      now: at.now ?? Date.now(), lag: at.lag || 0,      // Uhrzeit des Tischs und Verzögerung der Leitung in ms, nur um Reaktionszeiten zu zeigen
      time: this.time,                                  // so lange läuft die Runde schon, in ms und ohne Pausen
      players: this.players, options: this.options, dealer: this.dealer, round: this.round,
      rounds: this.rounds, goal: this.goal, teams: this.teams, totals: this.totals.slice(), carry: this.carry, rng: this.rng, manifest: this.manifest, guided: !!this.guided,
      emit: (event) => { events.push(event); },
    };
  }

  _startRound() {
    const events = [];
    this.round += 1; this.time = 0;
    this.result = null;
    this.fouls.fill(0);
    this.state = this.game.setup(this._ctx(events));
    this._settle();
    return events;
  }

  _settle() {
    if (this.result) return;
    const result = this.game.result(this.state);
    if (!result) return;
    this.result = this._fined(result);
    this.result.points.forEach((p, i) => { this.totals[i] += p; });
    this.history.push({ round: this.round, points: result.points.slice(), title: result.title || null });
    if ('carry' in result) this.carry = result.carry;
  }

  /** Strafpunkte für Fehlgriffe (Spielhilfe „Foul“) auf das Ergebnis der Runde. */
  _fined(result) {
    const fine = this.manifest.foul?.points; if (!fine || !this.fouls.some(Boolean)) return result;
    const lines = this.fouls.map((n, i) => (n ? { label: { de: `{s${i}}: ${n === 1 ? 'ein Foul' : `${n} Fouls`}`, en: `{s${i}}: ${n === 1 ? 'one foul' : `${n} fouls`}` }, value: `−${n * fine}` } : null)).filter(Boolean);
    return { ...result, points: result.points.map((p, i) => p - fine * this.fouls[i]), lines: [...(result.lines || []), ...lines] };
  }

  /* ------------------------------------------------------ Spielhilfe */
  setHelp(seat, mode) { this.help[seat] = cleanHelp(mode); }

  /**
   * Was seat gerade versuchen könnte, aber nicht darf: Karten, die nicht gehen, und was das Spiel in tempting() nennt.
   * Mit der Hilfe „aktiv“ ist die Liste leer, denn dann ist Unerlaubtes ohnehin gesperrt.
   */
  tries(seat, view) {
    if (this.help[seat] === 'aktiv' || this.help[seat] === undefined || this.roundOver || this.auto() || !(this.turns().includes(seat) || this.live(seat))) return [];
    const legal = this.legal(seat); const v = view || this.game.view(this.state, seat); const may = new Set(legal.map((a) => a.card).filter(Boolean)); const out = [];
    const cards = v.zones.filter((z) => (v.board ? !z.fixed : z.owner === seat && z.kind !== 'trick')).flatMap((z) => z.cards).filter((c) => c.face != null).map((c) => c.id);
    const choosing = legal.some((a) => a.selected !== undefined);                            // Auswählen (drei Karten weitergeben) ist kein Spielzug
    if (!choosing && (v.board || cards.some((c) => may.has(c)))) for (const card of cards) if (!may.has(card)) out.push({ id: `?${card}`, card, why: v.why?.[card] || v.board?.why?.[card] || null });
    const ids = new Set(legal.map((a) => a.id)); for (const a of this.game.tempting?.(this.state, seat) || []) if (!ids.has(a.id)) out.push({ ...a, id: `!${a.id}` });
    return out;
  }

  /**
   * Ein unerlaubter Versuch. Er wird gezählt, mit der Stufe „Foul“ auch bestraft: durch das Spiel selbst (foul()),
   * mit Strafpunkten (manifest.foul.points) oder nur dadurch, dass es alle sehen.
   */
  attempt(seat, id) {
    const [card, zone] = String(id).slice(1).split('>'); let found = this.tries(seat).find((a) => a.id === id);
    if (!found && zone && id[0] === '?' && this.help[seat] !== 'aktiv' && !this.roundOver && !this.auto() && this.turns().includes(seat)) {   // Patience: auf ein Feld gezogen, das nicht passt
      const v = this.game.view(this.state, seat); const at = v.zones.find((z) => z.cards.some((c) => c.id === card && c.face != null)); if (at && v.zones.some((z) => z.id === zone) && at.id !== zone && !this.legal(seat).some((a) => a.card === card && a.zone === zone)) found = { why: null };
    }
    if (!found) throw new RuleError('illegal');
    const why = found.why || reasonOf(this.game.view(this.state, seat).prompt);
    this.fails[seat] += 1; const open = this.help[seat] === 'faul'; const events = [{ type: open ? 'foul' : 'fail', seat, text: why, points: open ? this.manifest.foul?.points || 0 : 0 }];
    if (open) {
      this.fouls[seat] += 1; if (this.game.foul) { this.game.foul(this.state, seat, this._ctx(events)); this.moves += 1; } this._settle();
      if (this.result && found.card) { const own = this.manifest.cards?.titles?.[face(found.card)]; const n = !own ? cardName(found.card) : typeof own === 'string' ? { de: own, en: own } : own; this.result = { ...this.result, notes: [{ de: `Falsche Karte: ${n.de}. ${why ? `${why.de}.` : ''}`.trim(), en: `Wrong card: ${n.en}. ${why ? `${why.en}.` : ''}`.trim() }, ...(this.result.notes || [])] }; }
    }
    return events;
  }

  get roundOver() { return this.result !== null; }
  /** Die Partie ist vorbei: alle Runden gespielt, Punktziel erreicht oder das Spiel beendet sie selbst (result.matchOver). Mit matchOver: false sagt es, dass es trotz Ziel weitergeht, mit reset beginnt die nächste Runde dabei wieder bei null. */
  get over() { return this.roundOver && this.result.matchOver !== false && (this.round >= this.rounds || this.reached || !!this.result.matchOver); }
  /** Punktziel erreicht, und zwar von einem (oder einem Team) allein vorn. Bei Gleichstand geht es weiter. Gibt es nur Minus- oder Strafpunkte (manifest.penalty), endet es, wenn der Letzte das Ziel erreicht. */
  get reached() {
    if (!this.goal) return false; const best = Math.max(...this.totals); const ahead = this.totals.map((_, i) => i).filter((i) => this.totals[i] === best);
    if (new Set(ahead.map((i) => (this.teams ? this.teams[i] : i))).size !== 1) return false;
    return (!this.manifest.penalty && best >= this.goal) || ((this.manifest.penalty || best <= 0) && Math.min(...this.totals) <= -this.goal);
  }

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

  /** Sitze, die nebenher etwas tun können, ohne am Zug zu sein (aside im Spiel). Für die KI in Echtzeit. Der Tisch zeigt sie nicht, sonst verriete er etwas. */
  asides() { return this.roundOver || !this.game.aside ? [] : this.game.aside(this.state) || []; }

  /** Echtzeit: { key, wait, react } für eine KI auf diesem Platz (siehe LiveClock), null im gewöhnlichen Ablauf. */
  live(seat = 0, level = 2) { return this.roundOver || !this.game.live ? null : this.game.live(this.state, Math.max(0, seat), level) || null; }

  /** Bedenkzeit: { ms, id, key }, wenn das Spiel für diesen Sitz gerade eine setzt. Nach ms Millisekunden geschieht id von selbst. Mit einem neuen key beginnt die Zeit von vorn. */
  limit(seat) { return this.roundOver || !this.game.limit || this.auto() || !this.turns().includes(seat) ? null : this.game.limit(this.state, seat) || null; }

  act(seat, actionId, at) {
    if (this.roundOver) throw new RuleError('round-over');
    if (this.auto()) throw new RuleError('busy');
    if (!this.legal(seat).some((a) => a.id === actionId)) throw new RuleError('illegal');
    const events = [];
    this.game.apply(this.state, seat, actionId, this._ctx(events, at));
    this.moves += 1;
    this._settle();
    return events;
  }

  runAuto(at) {
    const auto = this.auto();
    if (!auto) return [];
    const events = [];
    this.game.apply(this.state, null, auto.id, this._ctx(events, at));
    this.moves += 1;
    this._settle();
    return events;
  }

  nextRound() {
    if (!this.roundOver || this.over) throw new RuleError('not-ready');
    this.dealer = this.result.nextDealer ?? (this.dealer + 1) % this.players;
    if (this.result.reset) this.totals.fill(0);
    return this._startRound();
  }

  view(seat) {
    const v = this.game.view(this.state, seat ?? -1);
    const turns = this.turns(); const tries = seat >= 0 ? this.tries(seat, v) : [];
    return {
      ...v, ...(tries.length ? { tries } : {}), ...(this.live(seat) ? { live: true } : {}),
      turns,
      result: this.result,
      table: {
        round: this.round, rounds: this.rounds, goal: this.goal, teams: this.teams, dealer: this.dealer, players: this.players,
        totals: this.totals.slice(), history: this.history, over: this.over, moves: this.moves, time: this.time,
        options: this.options,
        help: { mode: this.help[seat] || 'aktiv', fails: this.fails.map((n, i) => (i === seat || this.help[i] === 'faul' ? n : null)), fouls: this.fouls.map((n, i) => (this.help[i] === 'faul' ? n : null)) },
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

/** Gilt die Voraussetzung dieser Option? "needs": { "klopfen": true } oder { "wertung": ["seeger", "klassisch"] }. Eine Liste heißt: eine davon genügt. */
export const optionOpen = (option, values) => [option.needs || {}].flat().some((all) => Object.entries(all).every(([id, want]) => (Array.isArray(want) ? want : [want]).includes(values[id])));

/** Übernimmt nur Optionen, die das Manifest kennt, mit erlaubten Werten. */
export function cleanOptions(manifest, given = {}) {
  const out = defaultOptions(manifest);
  for (const o of manifest.options || []) {
    if (!(o.id in given)) continue;
    const v = given[o.id];
    if (o.type === 'toggle') out[o.id] = !!v;
    else if (o.type === 'choice' && o.choices.some((c) => c.value === v)) out[o.id] = v;
    else if (o.type === 'number' && Number.isInteger(v) && (v === 0 || (v >= o.min && v <= o.max))) out[o.id] = v;   // 0 heißt: nichts eingetragen
  }
  for (let i = 0; i < 3; i++) for (const o of manifest.options || []) if (!optionOpen(o, out)) out[o.id] = o.default;   // hängt an einer anderen Regel, die gerade nicht gilt, die vielleicht selbst an einer hängt
  return out;
}

/** Punktziel einer Partie: der Wert der Option, die im Manifest unter "goal" steht, bei einer Liste der ersten, die gerade gilt. null heißt feste Rundenzahl (auch der Wert 0, oder wenn die Option in dieser Spielart nicht gilt). */
export const goalOf = (manifest, options = {}) => { const all = { ...defaultOptions(manifest), ...options }; const o = [manifest.goal].flat().map((id) => (manifest.options || []).find((x) => x.id === id)).find((x) => x && optionOpen(x, all)); return o ? all[o.id] || null : null; };
/** Spielhilfe: aktiv (nur Erlaubtes geht), aus (Fehler werden geblockt und gezählt), faul (Foul: Fehler haben Folgen). */
export const HELP = ['aktiv', 'aus', 'faul'];
export const cleanHelp = (mode) => (HELP.includes(mode) ? mode : 'aktiv');

/** Alle Regeln, die vom Üblichen abweichen: [{ id, label, value }], value ist der Text der gewählten Einstellung. */
export function deviations(manifest, options = {}) {
  const set = cleanOptions(manifest, options);
  return (manifest.options || []).filter((o) => set[o.id] !== o.default && optionOpen(o, set)).map((o) => ({
    id: o.id, label: o.label, value: o.type === 'toggle' ? (set[o.id] ? { de: 'an', en: 'on' } : { de: 'aus', en: 'off' }) : o.type === 'number' ? String(set[o.id]) : o.choices.find((c) => c.value === set[o.id]).label, off: o.type === 'toggle' && !set[o.id], ...(o.main ? { main: true } : {}),
  }));
}

/**
 * Feste Teams: Team je Sitz oder null. Im Manifest steht je Spielerzahl, wie viele Teams es gibt, z. B. { "4": 2 }. Partner sitzen sich gegenüber.
 * Hängt es an einer Option, steht dort eine Liste, und die erste passende Angabe gilt: [{ "needs": { "partner": "einzeln" } }, { "4": 2 }].
 */
export const teamsOf = (manifest, players, options) => { const values = { ...defaultOptions(manifest), ...options }; const n = [manifest.teams || {}].flat().find((x) => optionOpen(x, values))?.[players]; return n ? Array.from({ length: players }, (_, i) => i % n) : null; };

/** Dieselben Optionen ohne die, die nur für eine einzelne Partie gelten (once: true). */
export function withoutOnce(manifest, options) {
  const out = { ...options }; for (const o of manifest.options || []) if (o.once) out[o.id] = o.default;
  return out;
}

/** Wählbare Rundenzahlen. Mit "perPlayer" zählt jede Angabe je Sitz: 1 heißt, dass jeder einmal gibt. */
export function roundChoices(manifest, players) {
  const r = manifest.rounds || {}; const by = r.perPlayer ? players : 1; const first = r.default || 1;
  return { default: first * by, choices: (r.choices || [first]).map((n) => n * by) };
}

/** Mögliche Spielerzahlen. Mit options zählt auch, was eine gewählte Spielart verlangt: "choices": [{ "value": "deutsch", "players": [2] }]. */
export function playerCounts(manifest, options) {
  const p = manifest.players; let out = [];
  if (Array.isArray(p)) out = p.slice(); else for (let n = p.min; n <= p.max; n++) out.push(n);
  if (!options) return out; const values = { ...defaultOptions(manifest), ...options };
  for (const o of manifest.options || []) { const only = optionOpen(o, values) && o.choices?.find((c) => c.value === values[o.id])?.players; if (only) out = out.filter((n) => only.includes(n)); }
  return out;
}
/** Übliche Spielerzahl: "usual" im Manifest (in players oder daneben), sonst vier oder drei, wo es geht. */
export function usualPlayers(manifest, options) { const counts = playerCounts(manifest, options).filter((n) => n > 1 || playerCounts(manifest).length === 1); const own = manifest.players?.usual ?? manifest.usual; return counts.includes(own) ? own : counts.includes(4) && !counts.includes(3) ? 4 : counts.length > 2 && counts.includes(3) ? 3 : counts[0]; }

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
/** So lange darf „Profi“ (Stufe 4) an einem Zug überlegen, in ms. Der Server gibt weniger. */
export const PROFI_MS = 1200;

/* Zu jedem Gehirn die Fabrik, aus der es kommt: Für gedachte Partien braucht „Profi“ ein zweites, dessen Gedächtnis mit dem Tisch nichts zu tun hat. */
const factories = new WeakMap(); const twins = new WeakMap();
/** Macht aus dem Modul eines Pakets (export default (kit) => …) ein Spiel oder ein Gehirn. */
export function wake(factory) { const made = factory(kit); if (made && typeof made === 'object') factories.set(made, factory); return made; }
function twinOf(brain) { if (!twins.has(brain)) { const f = factories.get(brain); twins.set(brain, f ? f(kit) : brain); } return twins.get(brain); }

/**
 * Fragt ein KI-Gehirn nach einem Zug. Das Gehirn sieht nur, was der Sitz sieht.
 * Liefert immer eine gültige Aktions-ID, auch wenn das Gehirn Unsinn antwortet.
 * Stufe 4 („Profi“): Kennt das Gehirn sie selbst (top: 4), entscheidet es allein. Sonst denkt foresee() für es voraus.
 */
export function think(table, seat, brain, level = 2, rng = makeRng(Math.floor(Math.random() * 2 ** 32)), { ms = PROFI_MS, tune = {} } = {}) {
  const legal = table.legal(seat);
  if (legal.length === 0) return null;
  if (legal.length === 1) return legal[0].id;
  let choice = null;
  // game ist eine Kopie: Ein Gehirn kann determinize() nicht austauschen, um an die echte Verteilung zu kommen.
  const input = {
    seat, level, rng, legal, ms, view: table.view(seat), game: Object.freeze({ ...table.game }), options: table.options, sample: () => table.sample(seat, rng),
    frame: { players: table.players, dealer: table.dealer, round: table.round, rounds: table.rounds, goal: table.goal, teams: table.teams, totals: table.totals.slice() },
  };
  try {
    choice = level < 4 || brain.top >= 4 ? brain.choose(input) : foresee(input, { brain, ...tune });
  } catch (error) {
    if (typeof console !== 'undefined') console.warn('KI-Fehler, Ersatzzug:', error);
  }
  if (legal.some((a) => a.id === choice)) return choice;
  return fallbackBrain.choose({ seat, level: 1, rng, legal, game: table.game, options: table.options, sample: () => table.sample(seat, rng) });
}

/**
 * Vordenken: spielt jeden Zug, der in Frage kommt, in vielen gedachten Verteilungen bis zum Ende der Runde durch und nimmt den besten.
 * Alle Züge bekommen dieselben Verteilungen, damit der Vergleich nicht am Glück hängt. Wer deutlich zurückliegt, scheidet aus.
 * Die Mitspieler denkt es sich vernünftig: Jeder zieht nach dem, was er selbst sehen kann. Geschummelt wird nicht, sample() kennt nur die Sicht des Sitzes.
 *   input    was choose() bekommt
 *   base     der Zug, der gilt, solange kein anderer sichtlich besser ist (sonst die Wahl von Stufe 3)
 *   ids      nur diese Aktionen prüfen (sonst alle erlaubten, ohne Endgültiges wie „Aufgeben“)
 *   policy   ({ seat, legal, level, rng, game, options, sample, view }) => id, so ziehen alle in der gedachten Partie (sonst Stufe 2 des Gehirns)
 *   value    (state, seat, result) => Zahl, was ein Ende wert ist. result ist null, wenn nach steps Schritten noch keins erreicht ist (sonst Punkte minus Schnitt der Gegner)
 *   ms, most Zeit und Höchstzahl der Verteilungen; margin: so viele Standardfehler muss ein Zug vor base liegen
 */
export function foresee(input, { brain, base, ids, policy, value, ms = input.ms ?? PROFI_MS, steps = 500, most = 3000, least = 8, margin = 0.6 } = {}) {
  const { game, options, seat, legal, rng, sample, frame = {} } = input; const until = Date.now() + ms; const mind = brain && twinOf(brain);
  base ??= mind ? brain.choose({ ...input, level: 3 }) : legal[0].id; if (!game?.determinize) return base;
  const list = [...new Set([base, ...(ids || legal.filter((a) => !a.confirm).map((a) => a.id))])].filter((id) => legal.some((a) => a.id === id)); if (list.length < 2) return base;
  policy ||= mind ? (x) => mind.choose(x) : (x) => x.legal[Math.floor(rng() * x.legal.length)].id;
  value ||= (state, me, result) => { if (!result) return 0; const foes = result.points.filter((_, i) => i !== me && !(frame.teams && frame.teams[i] === frame.teams[me])); return result.points[me] - sum(foes) / Math.max(1, foes.length); };
  const play = (world, id, salt) => {
    const state = clone(world); const dice = makeRng(salt); const ctx = { ...frame, options, rng: dice, now: 0, lag: 0, time: 0, emit() {} }; game.apply(state, seat, id, ctx);
    for (let n = 0; n < steps; n++) {
      const result = game.result(state); if (result) return value(state, seat, result);
      const auto = game.auto?.(state); if (auto) { game.apply(state, null, auto.id, ctx); continue; }
      let who = game.turn(state); if (Array.isArray(who)) who = who[0]; if (who == null) break;
      const can = game.legal(state, who); if (!can.length) break; let move = can[0].id;
      if (can.length > 1) { try { move = policy({ seat: who, level: 2, rng: dice, legal: can, game, options, frame, sample: () => game.determinize(state, who, dice), get view() { return game.view(state, who); } }); } catch { move = null; } if (!can.some((a) => a.id === move)) move = can[Math.floor(dice() * can.length)].id; }
      game.apply(state, who, move, ctx);
    }
    return value(state, seat, game.result(state) || null);
  };
  let arms = list.map((id) => ({ id, got: [] })); let n = 0;
  const lead = () => arms.reduce((a, b) => (sum(b.got) > sum(a.got) ? b : a)); const gap = (a, b) => { const d = a.got.map((x, i) => x - b.got[i]); const m = sum(d) / d.length; return { m, se: Math.sqrt(sum(d.map((x) => (x - m) ** 2)) / Math.max(1, d.length - 1) / d.length) }; };
  search: while (n < most && arms.length > 1) {
    const world = sample(); if (!world) break; const salt = Math.floor(rng() * 2 ** 31); const row = [];
    for (const arm of arms) { if (Date.now() > until) break search; row.push(play(world, arm.id, salt)); }
    arms.forEach((arm, i) => arm.got.push(row[i])); n += 1;
    if (n >= least && n % 4 === 0) { const top = lead(); arms = arms.filter((arm) => { if (arm === top) return true; const g = gap(top, arm); return g.m < 2.3 * g.se || (g.se === 0 && g.m === 0 && n < 24); }); }
  }
  if (n < 2) return base; const top = lead(); const own = arms.find((a) => a.id === base); if (!own || top === own) return top.id;
  const g = gap(top, own); return g.m > margin * g.se && g.m > 0 ? top.id : base;
}

/**
 * Uhr für Spiele in Echtzeit: Jede KI hat ihren eigenen Wecker, und der läuft weiter, egal was die anderen tun.
 * Das Spiel nennt dafür mit live(state, seat, level) drei Dinge:
 *   key    die Aufgabe dieser KI. Solange der Text gleich bleibt, läuft der Wecker weiter, sonst wird er neu gestellt
 *   wait   so viele Millisekunden braucht sie dafür im Mittel. null heißt: Sie hat gerade nichts vor
 *   react  Reaktionszeit: So lange muss die letzte Änderung dessen, was sie tun darf, mindestens her sein
 * Die Zeiten streuen wie bei Menschen: meist etwas kürzer, manchmal deutlich länger. Der Zug selbst wird erst
 * überlegt, wenn der Wecker klingelt, also mit dem Stand, der dann gilt.
 */
export class LiveClock {
  constructor(random = Math.random) { this.random = random; this.seats = new Map(); }
  scatter(ms, most) {
    const bell = Math.sqrt(-2 * Math.log(1 - this.random())) * Math.cos(2 * Math.PI * this.random());
    return Math.min(most, ms * Math.min(2.4, Math.max(0.55, Math.exp(0.28 * bell))));
  }
  /** Wer kommt als Nächster? { seat, at } oder null. levelOf(seat) nennt die Stärke, null heißt Mensch. */
  next(table, levelOf, now, pace = 1) {
    const turns = [...new Set([...table.turns(), ...table.asides()])]; let first = null; for (const seat of [...this.seats.keys()]) if (!turns.includes(seat)) this.seats.delete(seat);
    for (const seat of turns) {
      const level = levelOf(seat); const task = level ? table.live(seat, level) : null; if (!task || task.wait === null) { this.seats.delete(seat); continue; }
      const may = table.legal(seat).map((a) => a.id).join(); let e = this.seats.get(seat);
      if (e?.key !== task.key) { e = { key: task.key, may, at: now + this.scatter(task.wait, 8000) * pace }; this.seats.set(seat, e); } else if (e.may !== may) { e.may = may; e.at = Math.max(e.at, now + this.scatter(task.react || 0, 4000) * pace); }
      if (!first || e.at < first.at) first = { seat, at: e.at };
    }
    return first;
  }
  done(seat) { this.seats.delete(seat); }
  /** Nach einer Pause: alle Wecker um diese Zeit nach hinten. */
  shift(ms) { for (const e of this.seats.values()) e.at += ms; }
}
/** Spieltempo in Echtzeit: Wer es langsam mag, bekommt langsamere Gegner. Schneller als Menschen werden sie nie. 0 heißt sofort (Tests, Abrechnung). */
export const livePace = (pace) => (pace > 1 ? Math.sqrt(pace) : pace && 1);

/** Spielt eine Stichprobe zufällig zu Ende. Liefert das Rundenergebnis oder null. */
export function playout(game, state, rng, maxSteps = 600, options = {}) {
  const ctx = { rng, options, emit() {} };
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
  choose({ seat, legal, rng, level = 2, game, options = {}, sample }) {
    const budget = [0, 4, 24, 80, 200][level] ?? 24;
    if (!game?.determinize || budget === 0) return legal[Math.floor(rng() * legal.length)].id;
    const score = new Float64Array(legal.length);
    const ctx = { rng, options, emit() {} };
    for (let n = 0; n < budget; n++) {
      const base = sample();
      if (!base) break;
      for (let i = 0; i < legal.length; i++) {
        const state = clone(base);
        try {
          game.apply(state, seat, legal[i].id, ctx);
          const result = playout(game, state, rng, 600, options);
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
/** Sehen die anderen, dass etwas passiert? Karten an- und abwählen bleibt unsichtbar. */
function isPublic(table, seat, actionId) {
  const shown = (state) => { const { prompt, tip, ...rest } = table.game.view(state, -1); return JSON.stringify(rest); };
  try {
    let loud = false; const next = clone(table.state);
    table.game.apply(next, seat, actionId, { ...table._ctx([]), rng: makeRng(1), emit: () => { loud = true; } });
    return loud || shown(next) !== shown(table.state);
  } catch { return true; }
}

/**
 * Wie viel von der üblichen Denkpause eine KI vor diesem Zug braucht. Alles, was man
 * am Tisch sieht, bekommt Zeit, damit Menschen mitkommen. Unsichtbare Zwischenschritte
 * laufen durch. Ein Spiel kann mit action.pace nachhelfen: 0.2 für „Weiter“, 3 für Zögern.
 */
export function paceFactor(table, seat, lastSeat, actionId) {
  const own = table.legal(seat).find((a) => a.id === actionId)?.pace ?? 1;
  if (!isPublic(table, seat, actionId)) return 0.08 * own;
  const some = 0.85 + Math.random() * 0.3;           // nicht wie ein Uhrwerk
  if (table.turns().length > 1) return 0.5 * own * some;    // mehrere entscheiden gleichzeitig
  return (lastSeat === seat ? 0.75 : 1) * own * some;       // mehrere Schritte desselben Sitzes hintereinander
}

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
    this.clock = new LiveClock();
    this.halted = null;                                // angehalten seit (Echtzeit, Bedenkzeit und Spiele mit Uhr)
    this.since = null;                                 // bis hierhin ist die gespielte Zeit gezählt (Table.time)
    this.due = new Map();                              // Bedenkzeit je Sitz: { key, at, ms }, siehe Table.limit
    this.bell = null;
  }

  start(events = []) { this.stopped = false; this.since = Date.now(); this._changed(events); }
  stop() { this.stopped = true; this.token += 1; clearTimeout(this.timer); clearTimeout(this.bell); }
  setPace(pace) { this.pace = pace; }
  /** Zählt die gespielte Zeit weiter. Solange der Tisch angehalten ist, vergeht keine. */
  _count() { const now = Date.now(); if (this.halted == null && this.since != null && !this.table.roundOver) this.table.time += Math.max(0, now - this.since); this.since = now; }
  /** Hält einen Tisch in Echtzeit, mit Bedenkzeit oder mit Uhr an, z. B. solange das Menü offen ist. */
  halt(on) {
    if (on === (this.halted != null)) return; this._count(); if (on) { this.halted = Date.now(); this.token += 1; clearTimeout(this.timer); clearTimeout(this.bell); return; }
    const gap = Date.now() - this.halted; this.clock.shift(gap); for (const e of this.due.values()) e.at += gap; this.halted = null; if (this.due.size) this.onUpdate({ events: [] }); this.kick();
  }
  /** Bis wann muss dieser Mensch ziehen? { at, ms } oder null. */
  deadline(seat) { return this.due.get(seat) || null; }
  /** Bedenkzeit gilt nur für Menschen. Solange der Schlüssel gleich bleibt, läuft sie weiter. */
  _limits() { this.seats.forEach((s, seat) => { const l = s.kind === 'human' ? this.table.limit(seat) : null; if (!l) this.due.delete(seat); else if (this.due.get(seat)?.key !== l.key) this.due.set(seat, { key: l.key, at: Date.now() + l.ms, ms: l.ms }); }); }
  /** Stellt den Wecker für die Bedenkzeit, die zuerst abläuft. */
  _ring() {
    clearTimeout(this.bell); if (!this.due.size) return; const [seat, e] = [...this.due].reduce((a, b) => (b[1].at < a[1].at ? b : a));
    this.bell = setTimeout(() => { const l = !this.stopped && this.halted == null && this.table.limit(seat); if (l && l.key === e.key && this.table.legal(seat).some((a) => a.id === l.id)) this.act(seat, l.id); }, Math.max(0, e.at - Date.now()));
  }

  act(seat, actionId) {
    this._count(); const events = this.table.act(seat, actionId);
    this.lastSeat = seat;
    this._changed(events);
  }

  /** Unerlaubter Versuch, siehe Table.attempt. */
  attempt(seat, id) { this._count(); this._changed(this.table.attempt(seat, id)); }
  nextRound() { this._changed(this.table.nextRound()); }
  setSeat(seat, info) { this.seats[seat] = info; this.kick(); }

  _changed(events) {
    this._limits(); this.onUpdate({ events });
    this.kick();
  }

  /** Prüft, ob als Nächstes eine Pause oder ein KI-Zug ansteht. */
  kick() {
    if (this.stopped || this.halted != null) return;
    clearTimeout(this.timer); this._limits(); this._ring();
    const token = ++this.token;
    const table = this.table;
    if (table.roundOver) return;
    const auto = table.auto();
    if (auto) {
      this.timer = setTimeout(() => {
        if (token !== this.token || this.stopped) return;
        this._count(); this._changed(table.runAuto());
      }, (auto.delay ?? 700) * this.pace);
      return;
    }
    if (table.live()) { this._live(token); return; }
    const seat = table.turns().find((s) => this.seats[s]?.kind === 'ai');
    if (seat === undefined) return;
    const started = Date.now();
    Promise.resolve(this.thinkFn(seat, this.seats[seat])).then((actionId) => {
      if (token !== this.token || this.stopped) return;
      const wait = Math.max(0, (this.seats[seat].delay ?? 750) * paceFactor(table, seat, this.lastSeat, actionId) * this.pace - (Date.now() - started));
      this.lastSeat = seat;
      this.timer = setTimeout(() => {
        if (token !== this.token || this.stopped) return;
        const legal = table.legal(seat);
        const id = legal.some((a) => a.id === actionId) ? actionId : legal[0]?.id;
        if (id !== undefined) { this._count(); this._changed(table.act(seat, id)); }
      }, wait);
    });
  }

  /** Echtzeit: Es zieht die KI, deren Wecker zuerst klingelt. Kommt ihr jemand zuvor, bleibt der Wecker gestellt. */
  _live(token) {
    const { table } = this; const now = Date.now();
    const alone = this.seats.every((s, i) => s.kind === 'ai' || table.game.view(table.state, i).idle);   // sieht nur zu: Dann gilt das Tempo zum Vorspulen
    const next = this.clock.next(table, (s) => (this.seats[s]?.kind === 'ai' ? this.seats[s].level || 2 : null), now, alone ? this.pace : livePace(this.pace)); if (!next) return;
    this.timer = setTimeout(() => {
      if (token !== this.token || this.stopped) return;
      Promise.resolve(this.thinkFn(next.seat, this.seats[next.seat])).then((id) => {
        if (token !== this.token || this.stopped) return;
        this.clock.done(next.seat); if (table.legal(next.seat).some((a) => a.id === id)) { this._count(); this._changed(table.act(next.seat, id)); } else this.kick();
      });
    }, Math.max(0, next.at - now));
  }
}

/* ------------------------------------------------------------------ */
/* Lernpartien: ein geführtes Spiel mit festen Karten                   */
/* ------------------------------------------------------------------ */
const longId = (card) => (/\.\d+$/.test(card) ? card : `${card}.0`);

/**
 * Kartenreihenfolge, mit der setup() genau die gewünschten Hände gibt. Gibt einmal zur Probe und sieht nach,
 * welcher Platz im Stapel bei wem landet. Das Spiel muss die Hände dafür in state.hands führen.
 * hands: je Sitz eine Liste (leer heißt egal), rest: die übrigen Karten vom Anfang des Stapels an.
 * stock: dasselbe vom Ende her, für Spiele, die mit pop() ziehen: erst die offene Karte, dann die erste gezogene …
 */
export function stackFor({ game, manifest, players, options = {}, dealer = 0, hands = [], rest = [], stock = [], carry = null }) {
  const all = { ...defaultOptions(manifest), ...options }; const rounds = game.rounds?.({ players, options: all }) || 1; const deal = (rng) => game.setup({ players, options: all, dealer, round: 1, rounds, goal: goalOf(manifest, all), teams: teamsOf(manifest, players, all), totals: new Array(players).fill(0), carry: carry && clone(carry), rng, manifest, emit() {} });
  let deck = null; const spy = makeRng(1); spy.look = (list) => { deck ||= list.slice(); }; deal(spy); if (!deck) throw new Error('setup() mischt nicht mit kit.shuffle(karten, ctx.rng)');
  const fixed = makeRng(1); fixed.stack = deck.slice(); const state = deal(fixed); const owner = new Map(); (state.hands || []).forEach((h, s) => [h].flat(3).forEach((c) => { if (typeof c === 'string') owner.set(c, s); }));
  const want = hands.map((h) => h.map(longId)); const loose = rest.map(longId); const tail = stock.map(longId); const named = [...want.flat(), ...loose, ...tail];
  for (const c of named) if (!deck.includes(c)) throw new Error(`Karte ${c} gibt es in diesem Blatt nicht`); if (new Set(named).size !== named.length) throw new Error('Eine Karte kommt doppelt vor');
  const spare = deck.filter((c) => !named.includes(c)); const out = deck.map((c) => { const s = owner.get(c); return s === undefined ? loose.shift() || null : want[s]?.shift() || null; });
  for (let i = deck.length - 1; i >= 0 && tail.length; i--) if (!owner.has(deck[i]) && !out[i]) out[i] = tail.shift();
  if (want.some((h) => h.length) || loose.length || tail.length) throw new Error('Mehr Karten genannt, als in dieser Runde Platz haben');
  return out.map((c) => c || spare.shift());
}

/**
 * Führt durch eine Lektion. Schritte (lesson.steps), der Reihe nach:
 *   { say, mark? }                    Erklärung, weiter mit next()
 *   { do, say, no?, mark? }           der Lernende soll do tun: eine Aktion oder eine Liste von Möglichkeiten
 *   { all, say }                      mehrere Aktionen in beliebiger Reihenfolge, z. B. Karten auswählen
 *   { then: [ … ] }                   Züge der anderen
 *   { ask, answers: [{ text, right, say }] }   Frage mit Antworten
 *   { free }                          ab hier spielt er allein weiter, die anderen übernimmt die KI
 *   { end }                           Schluss
 * Mit hold: true wartet eine Erklärung nicht, bis der Tisch aufgeräumt hat (der Stich liegt noch).
 */
export class Tutor {
  constructor({ game, manifest, lesson, brain, onUpdate, pace = 1 }) {   // guided steht in ctx: Das Spiel wählt dann nichts von sich aus wieder ab
    const players = lesson.players || playerCounts(manifest)[0]; const options = { ...defaultOptions(manifest), ...(lesson.options || {}) }; const dealer = lesson.dealer ?? 0;
    const stack = lesson.deck ? lesson.deck.map(longId) : lesson.hands ? stackFor({ game, manifest, players, options, dealer, hands: lesson.hands, rest: lesson.rest, stock: lesson.stock, carry: lesson.carry }) : null;
    this.fresh = () => Object.assign(new Table({ game, manifest, players, options, rounds: 1, seed: lesson.seed ?? 1, dealer, stack, carry: lesson.carry }), { guided: true }); this.table = this.fresh(); this.lesson = lesson; this.brain = brain || fallbackBrain; this.onUpdate = onUpdate || (() => {}); this.pace = pace;
    this.at = 0; this.queue = null; this.got = new Set(); this.waits = false; this.note = null; this.answered = null; this.timer = null; this.me = 0; this.done = new Map();   // done: was der Lernende je Schritt getan hat
  }
  get step() { return this.lesson.steps[this.at] || { end: { de: 'Geschafft!', en: 'Done!' } }; }
  /** at: dort weitermachen, wo jemand aufgehört hat. */
  start(at = 0) { this.at = at; const to = at && !this.lesson.steps.slice(0, at).some((s) => s.free) && this.lesson.steps[at] ? (this.lesson.steps[at].then ? this._before() : at) : -1; this.at = 0; if (to > 0) this.replay(to); else this._show(this.table.opening); }
  stop() { clearTimeout(this.timer); this.stopped = true; }
  setPace(pace) { this.pace = pace; }

  /** Muss der Tisch erst selbst etwas tun (Stich einsammeln), bevor es weitergeht? Solange jemand liest, wartet er. */
  get busy() { return this._runs(this.step) && !this.waits; }
  /** Läuft gerade ein Schritt des Tisches, den dieser Schritt nicht anhält? hold: true hält jeden an, hold: "urteil" nur den mit dieser id. */
  _runs(step) { const auto = !this.table.roundOver && this.table.auto(); return !!auto && step.hold !== true && step.hold !== auto.id; }
  /** Was der Tisch anzeigt: Text, erwartete Aktionen, Antworten. */
  view() {
    const s = this.step; const kind = this.waits ? 'say' : this.busy ? 'watch' : s.end ? 'end' : s.free ? 'free' : s.ask ? 'ask' : s.do || s.all ? 'do' : s.then ? 'watch' : 'say';
    const before = this.lesson.steps.slice(0, this.at).findLast((x) => x.say || x.ask); const text = kind === 'watch' ? (s.then && s.say) || s.free || before?.say || before?.ask || null : s.say || s.ask || s.free || s.end;
    return { id: this.lesson.id, at: this.at, count: this.lesson.steps.length, kind, text, note: this.note, back: kind !== 'watch' && this._before() >= 0, expect: kind === 'do' ? this._wanted() : [], mark: (kind === 'watch' ? s.mark || before?.mark : s.mark) || [], answers: kind === 'ask' ? s.answers.map((a) => a.text) : null, answered: this.answered, cover: !!s.cover && !(s.ask && this.answered?.right), old: kind === 'watch' && !(s.then && s.say) && !s.free };
  }
  /** Was noch zu tun ist. Bei Karten, die man auswählt, zählt die echte Auswahl: Das Spiel kann eine Karte auch wieder abwählen. */
  _wanted() {
    const s = this.step; if (!s.all) return Array.isArray(s.do) ? s.do : [s.do]; const legal = new Map(this.table.legal(this.me).map((a) => [a.id, a]));
    return s.all.filter((id) => { const a = legal.get(id); return a && a.selected !== undefined ? !a.selected : !this.got.has(id); });
  }
  _forward() { this.at += 1; this.queue = null; this.got.clear(); this.waits = false; this.note = null; this.answered = null; }
  _show(events = []) { this.onUpdate({ events }); this._go(); }
  /** Der letzte Schritt davor, an dem man etwas lesen oder tun konnte. Vor eine freie Strecke geht es nicht zurück. */
  _before() { for (let i = this.at - 1; i >= 0; i--) { const s = this.lesson.steps[i]; if (s.free) return -1; if (!s.then) return i; } return -1; }
  back() { const to = this._before(); if (to >= 0) this.replay(to); }
  /** Baut den Tisch neu auf und spielt bis Schritt to nach. */
  replay(to = 0) {
    clearTimeout(this.timer); this.table = this.fresh(); this.at = 0; const { table, lesson } = this;
    for (; this.at < to; this.at++) { const s = lesson.steps[this.at]; this._settle(s); if (s.then) for (const id of s.then) { this._settle(s); this._play(id); } else if (s.all) for (const id of s.all) table.act(this.me, id); else if (s.do) table.act(this.me, this.done.get(this.at) || [s.do].flat()[0]); }
    this.queue = null; this.got.clear(); this.waits = false; this.note = null; this.answered = null; this._show();
  }
  _settle(step) { while (this._runs(step)) this.table.runAuto(); }
  _later(ms, fn) { clearTimeout(this.timer); this.timer = setTimeout(() => { if (!this.stopped) fn(); }, ms * this.pace); }

  _go() {
    clearTimeout(this.timer); const { table } = this;
    if (!table.roundOver) { const auto = table.auto(); if (auto && this._runs(this.step) && !this.waits) { this._later(auto.delay ?? 700, () => this._show(table.runAuto())); return; } }
    const s = this.step;
    if (s.then) {
      if (this.waits) return; this.queue ||= s.then.slice(); if (!this.queue.length) { this._forward(); this._show(); return; }
      // Steht ein Satz dabei, geht es erst weiter, wenn man ihn gelesen hat.
      this._later(s.fast ? 260 : 850, () => { const id = this.queue.shift(); const events = this._play(id); if (!this.queue.length) { if (s.say) this.waits = true; else this._forward(); } this._show(events); }); return;
    }
    if (s.free) {
      if (table.roundOver) { this._forward(); this._show(); return; }
      if (table.live()) {
        this.clock ||= new LiveClock(); const next = this.clock.next(table, (x) => (x === this.me ? null : s.level || 1), Date.now(), livePace(this.pace)); if (!next) return;
        this._later(Math.max(0, next.at - Date.now()) / (this.pace || 1), () => { this.clock.done(next.seat); const id = think(table, next.seat, this.brain, s.level || 1); if (id) this._show(table.act(next.seat, id)); else this._go(); }); return;
      }
      const seat = table.turns().find((x) => x !== this.me);
      if (seat !== undefined && !table.turns().includes(this.me)) this._later(800, () => this._show(table.act(seat, think(table, seat, this.brain, s.level || 2))));
    }
  }
  /** Zug eines anderen: der Erste am Zug, der diese Aktion hat, oder mit „2|id“ genau Sitz 2. */
  _play(step) {
    const at = /^(\d)\|(.+)$/.exec(step); const id = at ? at[2] : step; const seats = at ? [Number(at[1])] : this.table.turns(); const seat = seats.find((x) => x !== this.me && this.table.legal(x).some((a) => a.id === id)); if (seat === undefined) throw new Error(`Lektion ${this.lesson.id}, Schritt ${this.at}: ${step} geht gerade nicht`); return this.table.act(seat, id);
  }

  /** Der Lernende tut etwas. Erlaubt, aber nicht gemeint: Es passiert nichts, und er liest warum. */
  act(id) {
    const s = this.step; if (this.busy) throw new RuleError('busy'); if (s.free) { this._show(this.table.act(this.me, id)); return; }
    if (!s.do && !s.all) throw new RuleError('illegal'); const wanted = this._wanted();
    if (this.lesson.allow?.includes(id) && !wanted.includes(id)) { this._show(this.table.act(this.me, id)); return; }   // z. B. sortieren: geht immer nebenbei
    if (!wanted.includes(id)) { if (!this.table.legal(this.me).some((a) => a.id === id)) throw new RuleError('illegal'); this.note = (s.all?.includes(id) && { de: 'Die hast du schon gewählt.', en: 'You have already picked that one.' }) || s.no?.[id] || s.no?.any || { de: 'Für diese Übung nimm den markierten Zug.', en: 'For this exercise, use the marked move.' }; this._show(); return; }
    const events = this.table.act(this.me, id); this.note = null; this.done.set(this.at, id); if (s.all) { this.got.add(id); if (this._wanted().length) { this._show(events); return; } } this._forward(); this._show(events);
  }
  next() { const s = this.step; if (this.waits) { this._forward(); this._show(); return; } if (this.busy || s.do || s.all || s.then || s.free || s.end || (s.ask && this.answered?.right !== true)) return; this._forward(); this._show(); }
  answer(i) { const a = this.step.answers?.[i]; if (!a) return; this.answered = { i, right: !!a.right, say: a.say || null }; this._show(); }
}

/** Prüft den Inhalt einer Lektionsdatei. Ob die Züge aufgehen, prüft tools/lektionen.mjs. */
export function checkLessons(file) {
  const out = []; const bad = (where, t) => { out.push(`${where}: ${t}`); }; const text = (t) => isText(t) && (typeof t === 'string' || (!!t.de && !!t.en)); const ids = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string');
  if (!Array.isArray(file?.lessons) || !file.lessons.length) return ['Es fehlt "lessons": [ … ].']; const seen = new Set();
  for (const l of file.lessons) {
    const at = l.id || '(ohne id)'; if (!/^[a-z0-9-]+$/.test(l.id || '')) bad(at, 'id aus Kleinbuchstaben, Ziffern und Bindestrich'); if (seen.has(l.id)) bad(at, 'id kommt doppelt vor'); seen.add(l.id);
    if (!text(l.name) || !text(l.summary)) bad(at, '"name" und "summary" brauchen de und en'); if (l.allow !== undefined && !ids(l.allow)) bad(at, '"allow" ist eine Liste von Aktionen'); if (!Array.isArray(l.steps) || !l.steps.length) { bad(at, '"steps" fehlt'); continue; }
    l.steps.forEach((s, i) => {
      const where = `${at}, Schritt ${i + 1}`; const kinds = ['do', 'all', 'then', 'ask', 'free', 'end'].filter((k) => s[k] !== undefined); if (kinds.length > 1) bad(where, `nur eines von ${kinds.join(', ')}`);
      if (!kinds.length && !text(s.say)) bad(where, 'braucht "say" mit de und en'); if ((s.do || s.all) && !text(s.say)) bad(where, 'braucht "say" mit de und en'); if (s.say !== undefined && !text(s.say)) bad(where, '"say" braucht de und en');
      if (s.do !== undefined && !(typeof s.do === 'string' || ids(s.do))) bad(where, '"do" ist eine Aktion oder eine Liste davon'); if (s.all !== undefined && !ids(s.all)) bad(where, '"all" ist eine Liste von Aktionen'); if (s.then !== undefined && !ids(s.then)) bad(where, '"then" ist eine Liste von Aktionen');
      for (const k of ['free', 'end', 'ask']) if (s[k] !== undefined && !text(s[k])) bad(where, `"${k}" braucht de und en`); if (s.no && !Object.values(s.no).every(text)) bad(where, '"no" braucht de und en');
      if (s.ask && !(Array.isArray(s.answers) && s.answers.length > 1 && s.answers.every((a) => text(a.text) && (a.say === undefined || text(a.say))) && s.answers.filter((a) => a.right).length === 1)) bad(where, '"answers": mindestens zwei, genau eine mit "right": true'); if (s.mark !== undefined && !ids(s.mark)) bad(where, '"mark" ist eine Liste');
    });
    if (!l.steps.at(-1).end) bad(at, 'Der letzte Schritt muss "end" sein.');
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Manifest prüfen                                                      */
/* ------------------------------------------------------------------ */
const isText = (v) => typeof v === 'string' ? v.length > 0 : !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'string') && Object.keys(v).length > 0;
const isFile = (v) => typeof v === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(v) && !v.includes('..') && !v.includes('/.') && !v.includes('//');
const isImage = (v) => isFile(v) && /\.(png|jpe?g|webp|gif)$/i.test(v);
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const isList = (v, ok) => Array.isArray(v) && v.every(ok);

/** Liefert eine Liste verständlicher Fehlertexte. Leere Liste = in Ordnung. */
export function validateManifest(m, lang = 'de') {
  const e = [];
  const need = (ok, de, en) => { if (!ok) e.push(lang === 'de' ? de : en); return !!ok; };
  if (!m || typeof m !== 'object' || Array.isArray(m)) { need(false, 'paket.json enthält kein JSON-Objekt.', 'paket.json does not contain a JSON object.'); return e; }
  need(m.format === FORMAT, `"format" muss "${FORMAT}" sein.`, `"format" must be "${FORMAT}".`);
  need(typeof m.id === 'string' && /^[a-z0-9][a-z0-9-]{1,39}$/.test(m.id), '"id": 2–40 Zeichen, nur Kleinbuchstaben, Ziffern und Bindestriche.', '"id": 2–40 characters, lower-case letters, digits and hyphens only.');
  need(['game', 'cards', 'coins', 'ai'].includes(m.kind), '"kind" muss game, cards, coins oder ai sein.', '"kind" must be game, cards, coins or ai.');
  need(typeof m.version === 'string' && /^\d+\.\d+\.\d+$/.test(m.version), '"version" im Format 1.0.0 angeben.', 'Give "version" as 1.0.0.');
  need(isText(m.name), '"name" fehlt.', '"name" is missing.');
  need(typeof m.license === 'string' && m.license, '"license" fehlt, z. B. "CC0-1.0".', '"license" is missing, e.g. "CC0-1.0".');
  need(m.author === undefined || typeof m.author === 'string', '"author" muss ein Text sein.', '"author" must be a string.');
  if (m.kind === 'game') {
    need(isFile(m.entry), '"entry" fehlt: Dateiname des Spielmoduls, z. B. "game.js".', '"entry" is missing: file name of the game module, e.g. "game.js".');
    need(m.ai === undefined || isFile(m.ai), '"ai" muss ein Dateiname sein.', '"ai" must be a file name.');
    const p = m.players;
    need(Array.isArray(p) ? p.length > 0 && p.every((n) => isInt(n, 1, 8)) : p && isInt(p.min, 1, 8) && isInt(p.max, p.min, 8), '"players": { "min": 2, "max": 4 } oder eine Liste wie [3, 4], höchstens 8.', '"players": { "min": 2, "max": 4 } or a list such as [3, 4], 8 at most.');
    const d = m.deck;
    if (need(d && typeof d === 'object' && !Array.isArray(d), '"deck" fehlt.', '"deck" is missing.')) {
      need((d.suits === undefined || isList(d.suits, (x) => SUITS.includes(x))) && (d.ranks === undefined || isList(d.ranks, (x) => x === 'N' || RANKS.includes(x))), '"deck": Farben sind C S H D, Ränge 2–9 T J N Q K A.', '"deck": suits are C S H D, ranks 2–9 T J N Q K A.');
      need(d.faces === undefined || (d.suits === undefined && d.ranks === undefined && isList(d.faces, (x) => typeof x === 'string' && x.length === 2 && SUITS.includes(x[0]) && (x[1] === 'N' || RANKS.includes(x[1]))) && d.faces.length > 0 && new Set(d.faces).size === d.faces.length), '"deck": "faces" nennt jedes Blatt einmal, z. B. ["C7", "HA"], und ersetzt "suits" und "ranks".', '"deck": "faces" lists each face once, e.g. ["C7", "HA"], and replaces "suits" and "ranks".');
      need((d.copies === undefined || isInt(d.copies, 1, 8)) && (d.jokers === undefined || isInt(d.jokers, 0, 8)), '"deck": copies 1 bis 8, jokers 0 bis 8.', '"deck": copies 1 to 8, jokers 0 to 8.');
    }
    need(isInt(m.difficulty, 1, 5), '"difficulty": ganze Zahl von 1 bis 5.', '"difficulty": whole number from 1 to 5.');
    need(m.minutes === undefined || isInt(m.minutes, 1, 999), '"minutes" muss eine ganze Zahl sein.', '"minutes" must be a whole number.');
    need(m.rules && typeof m.rules === 'object' && Object.keys(m.rules).length > 0 && Object.values(m.rules).every(isFile), '"rules": Dateinamen je Sprache, z. B. { "de": "regeln.de.md" }.', '"rules": file names per language, e.g. { "de": "regeln.de.md" }.');
    need(isText(m.summary), '"summary" fehlt.', '"summary" is missing.');
    need(m.rounds === undefined || (m.rounds && isInt(m.rounds.default, 1, 200) && (m.rounds.choices === undefined || isList(m.rounds.choices, (n) => isInt(n, 1, 200)))), '"rounds": { "default": 3, "choices": [1, 3, 5] }.', '"rounds": { "default": 3, "choices": [1, 3, 5] }.');
    need(m.cards?.titles === undefined || (m.cards.titles && typeof m.cards.titles === 'object' && Object.values(m.cards.titles).every(isText)), '"cards": "titles" nennt eigene Namen je Blatt, z. B. { "T0": { "de": "…", "en": "…" } }.', '"cards": "titles" gives own names per face, e.g. { "T0": { "de": "…", "en": "…" } }.');
    need(m.phrases === undefined || isList(m.phrases, (x) => x && typeof x.id === 'string' && isText(x.text)), '"phrases": Liste aus { "id", "text" }.', '"phrases": list of { "id", "text" }.');
    need(m.teams === undefined || (m.teams && typeof m.teams === 'object' && [m.teams].flat().every((x) => x && typeof x === 'object' && Object.entries(x).every(([n, k]) => (n === 'needs' ? k && typeof k === 'object' && [k].flat().every((all) => all && Object.keys(all).every((id) => m.options?.some((o) => o?.id === id))) : isInt(k, 2, 8) && Number(n) % k === 0)))), '"teams": Spielerzahl zu Zahl der Teams, z. B. { "4": 2 }, oder eine Liste davon mit "needs".', '"teams": player count to number of teams, e.g. { "4": 2 }, or a list of these with "needs".');
    need(m.lessons === undefined || isFile(m.lessons), '"lessons": Dateiname, z. B. "lektionen.json".', '"lessons": file name, e.g. "lektionen.json".');
    need(m.feats === undefined || (isList(m.feats, (x) => x && typeof x.id === 'string' && /^[a-z0-9-]+$/.test(x.id) && isText(x.name) && isText(x.text)) && new Set(m.feats.map((x) => x.id)).size === m.feats.length), '"feats": Liste besonderer Erfolge aus { "id", "name", "text" }, jede id nur einmal, aus kleinen Buchstaben, Ziffern und Strichen.', '"feats": list of special achievements { "id", "name", "text" }, each id once, made of lower-case letters, digits and hyphens.');
    need(m.foul === undefined || (m.foul && isText(m.foul.text) && (m.foul.points === undefined || isInt(m.foul.points, 1, 1e6))), '"foul": { "text": {…}, "points": 25 }.', '"foul": { "text": {…}, "points": 25 }.');
    need(m.penalty === undefined || typeof m.penalty === 'boolean', '"penalty" ist true oder false.', '"penalty" is true or false.');
    need(m.goal === undefined || ([m.goal].flat().length > 0 && Array.isArray(m.options) && [m.goal].flat().every((id) => m.options.some((o) => o?.id === id && o.type === 'choice' && isList(o.choices, (c) => isInt(c?.value, 0, 1e6))))), '"goal": id einer choice-Option, deren Werte ganze Zahlen sind, oder eine Liste davon.', '"goal": id of a choice option whose values are whole numbers, or a list of them.');
    if (need(m.options === undefined || Array.isArray(m.options), '"options" muss eine Liste sein.', '"options" must be a list.')) {
      for (const o of m.options || []) {
        if (!need(o && typeof o.id === 'string' && isText(o.label), 'Jede Option braucht "id" und "label".', 'Every option needs "id" and "label".')) continue;
        const choices = o.type === 'choice' && isList(o.choices, (c) => c && isText(c.label)) && o.choices.length > 1;
        const number = o.type === 'number' && isInt(o.min, 1, 1e9) && isInt(o.max, o.min, 1e9) && (o.default === 0 || isInt(o.default, o.min, o.max));
        need(o.type === 'toggle' || choices || number, `Option "${o.id}": type toggle, choice mit mindestens zwei choices (value, label) oder number mit min, max und default (0 heißt leer).`, `Option "${o.id}": type toggle, choice with at least two choices (value, label), or number with min, max and default (0 means empty).`);
        need(o.group === undefined || isText(o.group), `Option "${o.id}": "group" ist ein Text.`, `Option "${o.id}": "group" is a text.`);
        need(o.needs === undefined || (o.needs && typeof o.needs === 'object' && [o.needs].flat().length > 0 && [o.needs].flat().every((all) => all && typeof all === 'object' && Object.keys(all).every((id) => m.options.some((x) => x?.id === id && x.id !== o.id)))), `Option "${o.id}": "needs" nennt eine Option, die es nicht gibt.`, `Option "${o.id}": "needs" names an option that does not exist.`);
        if (choices) need(o.choices.every((c) => c.players === undefined || (isList(c.players, (n) => playerCounts(m).includes(n)) && c.players.length > 0)), `Option "${o.id}": "players" nennt Spielerzahlen, die das Spiel hat, z. B. [2].`, `Option "${o.id}": "players" lists player counts the game has, e.g. [2].`);
        if (choices) need(o.choices.some((c) => c.value === o.default), `Option "${o.id}": default kommt in choices nicht vor.`, `Option "${o.id}": default is not among the choices.`);
      }
    }
  }
  if (m.kind === 'ai') {
    need(m.games === undefined || isList(m.games, (g) => typeof g === 'string'), '"games": Liste von Spiel-IDs oder ["*"].', '"games": list of game ids or ["*"].');
    need(m.entry === undefined || isFile(m.entry), '"entry" muss ein Dateiname sein.', '"entry" must be a file name.');
    if (need(Array.isArray(m.characters) && m.characters.length > 0, '"characters": mindestens eine Figur.', '"characters": at least one character.')) {
      for (const c of m.characters) {
        if (!need(c && typeof c.id === 'string' && isText(c.name), 'Jede Figur braucht "id" und "name".', 'Every character needs "id" and "name".')) continue;
        need([1, 2, 3, 4].includes(c.level), `Figur "${c.id}": level 1, 2, 3 oder 4.`, `Character "${c.id}": level 1, 2, 3 or 4.`);
        need(c.portrait === undefined || isImage(c.portrait), `Figur "${c.id}": portrait muss ein Bild sein (PNG, JPG, WebP, GIF).`, `Character "${c.id}": portrait must be an image (PNG, JPG, WebP, GIF).`);
        need(c.lines === undefined || (c.lines && typeof c.lines === 'object' && Object.values(c.lines).every((l) => isList(l, isText))), `Figur "${c.id}": lines enthält je Anlass eine Liste von Sätzen.`, `Character "${c.id}": lines holds a list of sentences per occasion.`);
      }
    }
  }
  if (m.kind === 'cards') {
    need(m.size && m.size.w > 0 && m.size.h > 0, '"size": { "w": 64, "h": 92 } angeben.', 'Give "size": { "w": 64, "h": 92 }.');
    need(isImage(m.back), '"back": Bild der Rückseite (PNG, JPG, WebP, GIF).', '"back": image of the back (PNG, JPG, WebP, GIF).');
    const sheetOk = m.sheet && isImage(m.sheet.image) && isInt(m.sheet.columns, 1, 200) && isList(m.sheet.order, (x) => typeof x === 'string') && m.sheet.order.length > 0;
    const facesOk = m.faces && typeof m.faces === 'object' && Object.keys(m.faces).length > 0 && Object.values(m.faces).every(isImage);
    need(m.titles === undefined || (m.titles && typeof m.titles === 'object' && Object.values(m.titles).every(isText)), '"titles": eigener Name je Blatt, z. B. { "C7": { "de": "…", "en": "…" } }.', '"titles": own name per face, e.g. { "C7": { "de": "…", "en": "…" } }.');
    need(m.suits === undefined || (m.suits && typeof m.suits === 'object' && Object.entries(m.suits).every(([s, f]) => SUITS.includes(s) && isImage(f))), '"suits": kleine Bilder der Farben, z. B. { "C": "eichel.png" }.', '"suits": small images of the suits, e.g. { "C": "acorn.png" }.');
    need(m.for === undefined || typeof m.for === 'string' || isList(m.for, (x) => typeof x === 'string'), '"for": id des Spiels, zu dem dieses Blatt gehört, oder eine Liste.', '"for": id of the game this deck belongs to, or a list.');
    need(sheetOk || facesOk, 'Entweder "sheet" (image, columns, order) oder "faces" (Blatt zu Bilddatei) angeben. Bilder als PNG, JPG, WebP oder GIF.', 'Give either "sheet" (image, columns, order) or "faces" (face to image file). Images as PNG, JPG, WebP or GIF.');
  }
  if (m.kind === 'coins') {
    if (need(Array.isArray(m.coins) && m.coins.length > 0, '"coins": mindestens eine Münze.', '"coins": at least one coin.')) {
      for (const c of m.coins) need(c && isInt(c.value, 1, 1e6) && isImage(c.image), 'Jede Münze braucht "value" (ganze Zahl) und "image" (PNG, JPG, WebP, GIF).', 'Every coin needs "value" (whole number) and "image" (PNG, JPG, WebP, GIF).');
      need(m.coins.some((c) => c?.value === 1), 'Eine Münze mit dem Wert 1 ist nötig, damit jeder Betrag darstellbar ist.', 'A coin worth 1 is needed so that every amount can be shown.');
    }
  }
  return e;
}

/** Welche Blätter braucht ein Spiel, die ein Kartenset nicht hat? */
export function missingFaces(cardManifest, deck) {
  const have = new Set(cardManifest.sheet ? cardManifest.sheet.order : Object.keys(cardManifest.faces || {}));
  return [...new Set(buildDeck(deck).map(face))].filter((f) => !have.has(f) && !(f[0] === 'X' && have.has('X1')));
}
