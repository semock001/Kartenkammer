/*
 * Solitär (Klondike). Ein Spieler, sieben Reihen, vier Ablagen.
 *
 * Zustand: cols[k] = { down: [verdeckt], up: [offen] }, found[f] = Karten je Farbe,
 * talon = alle Karten aus Stapel und offenem Stapel in Gebereihenfolge. Die ersten
 * pos Karten davon liegen offen, der Rest ist der Stapel. So ist ein neuer Durchgang
 * einfach pos = 0 (unseen zählt die Karten hinten im Stapel, die noch nie offen lagen), und jeder Zug lässt sich mit einem kurzen Eintrag in log zurücknehmen.
 *
 * rules = nur die Hausregeln, die vom Üblichen abweichen: build (wie angelegt wird), any (jede Karte in die leere
 * Reihe), whole (nur ganze Folgen), fixed (Ablagen sind endgültig), limit (Durchgänge), less (erst drei, dann zwei,
 * dann eine), open ('reihen' oder 'alles' liegt offen), vegas, timed. Mit zwei Kartenspielen gibt es acht Ablagen,
 * die zweite je Farbe heißt C2, H2, S2, D2.
 */
export default (kit) => {
  const SUITS = ['C', 'H', 'S', 'D'];                 // Ablagen: schwarz und rot im Wechsel
  const VALUE = Object.fromEntries('A23456789TJQK'.split('').map((r, i) => [r, i + 1]));
  const suitOf = (id) => id[0];
  const val = (id) => VALUE[id[1]];
  const red = (id) => id[0] === 'H' || id[0] === 'D';
  const last = (list) => list[list.length - 1];
  const R = (state) => state.rules || {};             // ältere Spielstände kennen keine Hausregeln
  const piles = (state) => (state.found.C2 ? [...SUITS, ...SUITS.map((s) => `${s}2`)] : SUITS);

  /* ------------------------------------------------------------ Züge */
  /** Passt die Karte in der Farbe auf die andere? Der Wert ist dann schon geprüft. */
  const MATCH = { farbe: (a, b) => red(a) === red(b), andere: (a, b) => a[0] !== b[0], zeichen: (a, b) => a[0] === b[0] };
  const joins = (state, id, under) => val(under) === val(id) + 1 && (R(state).build ? MATCH[R(state).build](id, under) : red(under) !== red(id));
  const fits = (state, id, col) => (col.up.length ? joins(state, id, last(col.up)) : !col.down.length && (val(id) === 13 || !!R(state).any));
  /** Ablage, auf die die Karte jetzt gehen kann, oder null. */
  const homeOf = (state, id) => { const s = id[0]; const n = val(id) - 1; return state.found[s].length === n ? s : state.found[`${s}2`]?.length === n ? `${s}2` : null; };
  const goesHome = (state, id) => homeOf(state, id) !== null;

  /**
   * Alle Kartenzüge als { from, i, to, card }: from = 'w' (offener Stapel), 'fH' (Ablage)
   * oder Reihe ab 0 mit Karte i; to = 'f' oder Reihe. Je Karte steht der beste Platz zuerst.
   */
  function moves(state) {
    const out = []; const { any, whole: all, fixed } = R(state);
    const rows = (id, from, i, whole) => {
      const good = []; const free = [];
      state.cols.forEach((col, k) => {
        if (k === from || !fits(state, id, col)) return;
        if (col.up.length) good.push({ from, i, to: k, card: id });
        else if (!whole) free.push({ from, i, to: k, card: id });   // ein König wandert nicht von leer nach leer
      });
      out.push(...good, ...free);
    };
    const top = state.pos > 0 ? state.talon[state.pos - 1] : null;
    if (top) { if (goesHome(state, top)) out.push({ from: 'w', i: 0, to: 'f', card: top }); rows(top, 'w', 0, false); }
    state.cols.forEach((col, c) => {
      col.up.forEach((id, i) => {
        if (i === col.up.length - 1 && goesHome(state, id)) out.push({ from: c, i, to: 'f', card: id });
        if (i === 0 || !all) rows(id, c, i, i === 0 && !col.down.length);
      });
    });
    if (!fixed) for (const s of piles(state)) { const id = last(state.found[s]); if (id && val(id) > 1) rows(id, `f${s}`, 0, !any); }
    return out;
  }
  const idOf = (m) => `${m.from}.${m.i}>${m.to}`;

  /** Deckt die nächste Karte der Reihe auf. Liegen alle offen, gehört gleich alles dazu, was darunter schon passend liegt. Liefert die Anzahl. */
  function reveal(state, col) {
    if (col.up.length || !col.down.length) return 0;
    col.up.push(col.down.pop()); let n = 1; if (R(state).open) while (col.down.length && joins(state, col.up[0], last(col.down))) { col.up.unshift(col.down.pop()); n += 1; }
    return n;
  }
  /** Führt einen Kartenzug aus und liefert den Eintrag fürs Zurücknehmen: [von, nach, Anzahl, aufgedeckt]. */
  function carry(state, m) {
    let cards; let flip = 0;
    if (m.from === 'w') { cards = state.talon.splice(state.pos - 1, 1); state.pos -= 1; } else if (typeof m.from === 'string') cards = [state.found[m.from.slice(1)].pop()]; else {
      const col = state.cols[m.from]; cards = col.up.splice(m.i); flip = reveal(state, col);
    }
    if (m.to === 'f') { const home = homeOf(state, cards[0]); state.found[home].push(cards[0]); return [m.from, `f${home}`, 1, flip]; }
    state.cols[m.to].up.push(...cards);
    return [m.from, m.to, cards.length, flip];
  }
  /** So viele Karten werden in diesem Durchgang auf einmal aufgedeckt. */
  const drawIn = (state, pass) => (R(state).less ? Math.max(1, 3 - pass) : state.draw);
  /** Darf der Stapel danach noch einmal umgedreht werden? */
  const again = (state, more = 1) => !R(state).limit || state.passes + more < R(state).limit;
  const canTurn = (state) => state.talon.length > (drawIn(state, state.passes) === 1 ? 1 : 0) && again(state);
  /** Aufdecken oder, wenn der Stapel leer ist, von vorn durchgehen. */
  function deal(state) {
    const old = state.pos;
    if (old >= state.talon.length) { state.pos = 0; state.passes += 1; return ['d', old, 1]; }
    state.pos = Math.min(state.talon.length, old + drawIn(state, state.passes)); state.unseen = Math.min(state.unseen, state.talon.length - state.pos);
    return ['d', old, 0];
  }
  function undo(state, [from, to, n, flip]) {
    if (from === 'd') { state.pos = to; state.passes -= n; return; }
    const cards = typeof to === 'string' ? [state.found[to.slice(1)].pop()] : state.cols[to].up.splice(-n);
    if (from === 'w') { state.talon.splice(state.pos, 0, cards[0]); state.pos += 1; } else if (typeof from === 'string') state.found[from.slice(1)].push(cards[0]); else {
      const col = state.cols[from]; for (let k = 0; k < flip; k++) col.down.push(col.up.shift()); col.up.push(...cards);
    }
  }

  /** Welche Karten aus Stapel und offenem Stapel kann man erreichen? Map: Platz im talon → so oft muss der Stapel dafür umgedreht werden. */
  function reachable(state) {
    const { talon, pos, passes } = state; const n = talon.length; const out = new Map(); const add = (at, more) => { if (!out.has(at)) out.set(at, more); };
    if (pos > 0) add(pos - 1, 0);
    for (let p = pos; p < n;) { p = Math.min(n, p + drawIn(state, passes)); add(p - 1, 0); }
    for (let more = 1; more <= (R(state).less ? 2 : 1) && again(state, more); more++) for (let p = 0; p < n;) { p = Math.min(n, p + drawIn(state, passes + more)); add(p - 1, more); }
    return out;
  }
  const done = (state) => piles(state).every((s) => state.found[s].length === 13);
  /** Farben, deren Karten auf dieser liegen könnten. */
  const guests = (state, id) => { const { build } = R(state); return build ? SUITS.filter((s) => MATCH[build](s, id)) : red(id) ? ['C', 'S'] : ['H', 'D']; };
  /** Karten, die man gefahrlos ablegen kann, weil keine andere sie noch als Unterlage braucht. */
  const safe = (state, id) => { if (val(id) <= 2) return true; let low = 13; for (const s of guests(state, id)) low = Math.min(low, state.found[s].length, state.found[`${s}2`]?.length ?? 13); return val(id) <= low + 2; };

  /* ------------------------------------------------------ Lösbarkeit */
  /** Züge für die Suche, die besten zuerst. Zug aus dem Stapel: from 'w' mit Platz im talon als at. */
  function plans(state) {
    const out = []; const { cols, talon } = state; const { any, whole, limit } = R(state);
    const kings = any ? talon.length > 0 || cols.some((c) => c.down.length) : cols.some((c) => c.down.length && c.up.length && val(c.up[0]) === 13) || talon.some((id) => val(id) === 13);
    const add = (score, m) => out.push([score, m]);
    cols.forEach((col, c) => {
      if (!col.up.length) return;
      const end = last(col.up);
      if (goesHome(state, end)) { const m = { from: c, i: col.up.length - 1, to: 'f', card: end }; if (safe(state, end)) return add(1000, m); add(col.up.length === 1 && col.down.length ? 70 : 38, m); }
      let free = false;
      cols.forEach((to, k) => {
        if (k === c) return; const empty = !to.up.length; if (empty && free) return;
        if (fits(state, col.up[0], to)) {
          if (empty) free = true;
          if (col.down.length) add(60 + (7 - col.down.length) * 2, { from: c, i: 0, to: k, card: col.up[0] });
          else if (!empty && kings) add(45, { from: c, i: 0, to: k, card: col.up[0] });
        }
        // Teilfolge nur, wenn dadurch die Karte darunter auf die Ablage kann
        if (!whole) for (let i = 1; i < col.up.length; i++) if ((!empty || any) && goesHome(state, col.up[i - 1]) && fits(state, col.up[i], to)) add(empty ? 20 : 32, { from: c, i, to: k, card: col.up[i] });
      });
    });
    for (const [at, more] of reachable(state)) {
      // Sind die Durchgänge gezählt, ist es nicht umsonst, Karten im Stapel zu überspringen
      const id = talon[at]; const far = limit ? more * 12 + (at + 1 - (more ? 0 : state.pos)) * 8 : 0; const base = { from: 'w', at, ...(more ? { more } : {}) };
      if (goesHome(state, id)) { if (safe(state, id) && (!limit || at === state.pos - 1)) { add(990, { ...base, to: 'f', card: id }); continue; } add(36 - far, { ...base, to: 'f', card: id }); }
      let free = false;
      cols.forEach((to, k) => { if (!fits(state, id, to)) return; if (!to.up.length) { if (free) return; free = true; } add((to.up.length ? 26 : val(id) === 13 ? 40 : 12) - far, { ...base, to: k, card: id }); });
    }
    out.sort((a, b) => b[0] - a[0]);
    return out[0]?.[0] >= 900 ? [out[0][1]] : out.map((x) => x[1]);
  }
  /** Beliebig oft einzeln durch den Stapel: Dann ist egal, wo man gerade steht. */
  const loose = (state) => state.draw === 1 && !R(state).limit;
  const keyOf = (state) => `${state.found.C2 ? SUITS.map((s) => [state.found[s].length, state.found[`${s}2`].length].sort((a, b) => a - b)).join('.') : SUITS.map((s) => state.found[s].length).join('.')}|${state.cols.map((c) => c.down.length + c.up.map((id) => id.slice(0, 2)).join('')).sort().join('/')}|${loose(state) ? state.talon.length : `${state.pos}.${state.talon.length}${state.rules ? `.${state.passes}` : ''}`}`;

  /**
   * Sucht mit Kenntnis aller Karten einen Weg zum Gewinn (Tiefensuche mit fester
   * Zahl von Stellungen, damit das Geben wiederholbar bleibt). Liefert die Züge
   * oder null, was nur „nicht gefunden“ heißt.
   */
  let looked = 0;   // angesehene Stellungen seit dem Geben
  function solve(start, budget) {
    const state = { cols: kit.clone(start.cols), found: kit.clone(start.found), talon: start.talon.slice(), pos: start.pos, draw: start.draw, passes: start.passes, rules: start.rules };
    const seen = new Set(); const path = []; let left = budget;
    const go = () => {
      if (state.cols.every((c) => !c.down.length) && (loose(state) || !state.talon.length)) return true;   // alles offen: das geht immer auf
      if (done(state)) return true;
      looked += 1; if (left-- <= 0 || path.length > 300) return false;
      const key = keyOf(state); if (seen.has(key)) return false; seen.add(key);
      for (const m of plans(state)) {
        const { pos, passes } = state; if (m.at !== undefined) { state.pos = m.at + 1; state.passes += m.more || 0; }
        const entry = carry(state, { ...m, i: m.i ?? 0 }); path.push(m);
        if (go()) return true;
        path.pop(); undo(state, entry); state.pos = pos; state.passes = passes;
        if (left <= 0) return false;
      }
      return false;
    };
    return go() ? path : null;
  }

  /* ------------------------------------------------------ Von selbst */
  const hiddenLeft = (state) => kit.sum(state.cols, (c) => c.down.length);
  /** Kennt der Spieler die Reihenfolge im Stapel? Ja, sobald er einmal durch war, auch wenn er danach Züge zurücknimmt. */
  const knowsStock = (state) => !state.unseen;
  /** Nächster Schritt beim Ablegen von selbst: eine Karte auf die Ablage, sonst weiter aufdecken. */
  function nextHome(state) {
    for (let c = 0; c < state.cols.length; c++) { const { up } = state.cols[c]; if (up.length && goesHome(state, last(up))) return { from: c, i: up.length - 1, to: 'f', card: last(up) }; }
    const top = state.pos > 0 ? state.talon[state.pos - 1] : null;
    return top && goesHome(state, top) ? { from: 'w', i: 0, to: 'f', card: top } : null;
  }
  /** Geht der Rest von selbst auf? */
  function runsOut(state) {
    if (hiddenLeft(state) || done(state)) return false;
    if (loose(state) || !state.talon.length) return true;
    if (!knowsStock(state)) return false;
    const s = { ...kit.clone(state), log: [] };
    for (let n = 0; n < 600; n++) { if (done(s)) return true; const m = nextHome(s); if (m) carry(s, m); else if (s.pos < s.talon.length || (s.talon.length && again(s))) deal(s); else return false; }
    return false;
  }

  /* --------------------------------------------------------- Spiel */
  /** Kartenspiele und Reihen je Spielweise. */
  const LAYOUT = { klassisch: { decks: 1, cols: 7 }, neun: { decks: 1, cols: 9 }, doppelt: { decks: 2, cols: 9 } };
  function lay(state, cards) {
    const { decks, cols } = LAYOUT[state.art] || LAYOUT.klassisch; const rest = cards.slice(); state.cols = [];
    for (let k = 0; k < cols; k++) { const c = rest.splice(0, k + 1); state.cols.push({ down: c.slice(0, -1), up: c.slice(-1) }); }
    if (R(state).open) for (const c of state.cols) { const front = c.up.pop(); c.down.push(front); reveal(state, c); }   // was offen und passend daliegt, gehört schon zusammen
    Object.assign(state, { talon: rest, found: Object.fromEntries([...SUITS, ...(decks > 1 ? SUITS.map((s) => `${s}2`) : [])].map((s) => [s, []])), pos: 0, passes: 0, log: [], unseen: state.unseen ?? (R(state).open === 'alles' ? 0 : rest.length) });
    state.hidden = kit.sum(state.cols, (c) => c.down.length); return state;
  }
  /** Was es schwerer macht, zählt mehr: [Faktor, Text]. */
  function factors(state) {
    const { less, limit, build } = R(state); const out = [];
    if (less) out.push([1.25, { de: 'Erst drei, dann zwei, dann eine', en: 'Three, then two, then one' }]); else if (state.draw === 3) out.push([1.5, { de: 'Drei Karten aufgedeckt', en: 'Turning three cards' }]);
    if (limit === 1 || limit === 2) out.push(limit === 1 ? [1.5, { de: 'Nur ein Durchgang', en: 'Only one pass' }] : [1.25, { de: 'Nur zwei Durchgänge', en: 'Only two passes' }]);
    if (build === 'zeichen') out.push([1.5, { de: 'Nur gleiche Farbzeichen', en: 'Same suit only' }]);
    return out;
  }
  const homeCount = (state) => kit.sum(piles(state), (s) => state.found[s].length);
  const seenCount = (state) => (state.hidden ?? 21) - hiddenLeft(state);
  /** 10 je abgelegte und 5 je aufgedeckte Karte. Wer gewinnt, bekommt bis zu 500 für wenige Züge dazu, auf Zeit auch für jede Sekunde unter zehn Minuten einen. */
  function score(state) {
    const home = homeCount(state) * 10; const seen = seenCount(state) * 5; const two = !!state.found.C2;
    const quick = state.won ? Math.max(0, 500 - (two ? 1 : 2) * state.moves) : 0; const fast = state.won && R(state).timed ? Math.max(0, (two ? 1200 : 600) - Math.floor((state.time || 0) / 1000)) : 0;
    return { home, seen, quick, fast, total: Math.round((home + seen + quick + fast) * factors(state).reduce((x, [f]) => x * f, 1)) };
  }
  /** Vegas: 52 Münzen Einsatz je Kartenspiel, fünf zurück für jede Karte auf den Ablagen. */
  const price = (state) => (state.found.C2 ? 104 : 52);
  const coins = (state) => homeCount(state) * 5 - price(state);
  const plus = (n) => (n > 0 ? `+${n}` : String(n).replace('-', '−'));
  const goal = (state, m) => {
    if (m.to === 'f') return { de: 'auf die Ablage', en: 'to its pile' };
    const under = last(state.cols[m.to].up);
    return under ? { de: `auf ${kit.cardName(under).de}`, en: `onto the ${kit.cardName(under).en}` } : { de: 'in die leere Reihe', en: 'to the empty column' };
  };

  const clock = (ms = 0) => { const n = Math.floor(ms / 1000); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
  /** So viele Stellungen darf der Löser beim Geben ansehen. Die Vorgabe bestimmt, welche Karten kommen, und bleibt deshalb fest. */
  const effort = (state) => (state.draw === 1 || R(state).limit ? 1000 : 2500);
  /** Nur mit Hausregeln: Warum geht diese offene Karte nicht? */
  function reasons(state) {
    const why = {}; const can = new Set(moves(state).map((m) => m.card)); const { open, whole } = R(state);
    for (const col of state.cols) {
      if (open) for (const id of col.down) why[id] = { de: 'Darauf liegen noch Karten, die nicht dazugehören', en: 'There are other cards on top of it that do not belong to it' };
      col.up.forEach((id, i) => { if (!can.has(id)) why[id] = whole && i ? { de: 'Hier zieht nur die ganze Folge um', en: 'Only the whole sequence may move here' } : { de: 'Dafür passt gerade keine Reihe', en: 'No column fits that right now' }; });
    }
    return why;
  }

  return {
    /* Für ai.js: die KI rechnet mit denselben Regeln. */
    solve, plans, reachable, idOf, knowsStock,
    vegas: (state) => !!R(state).vegas,
    after(state, id) { const s = kit.clone(state); if (id === 'geben') deal(s); else carry(s, moves(s).find((m) => idOf(m) === id)); return s; },

    /** Bei Vegas läuft der Münzstand über mehrere Spiele. */
    rounds: ({ options }) => (options.wertung === 'vegas' ? options.spiele : null),

    setup(ctx) {
      const o = ctx.options; const draw = o.ziehen === 321 ? 3 : o.ziehen; const vegas = o.wertung === 'vegas';
      const rules = { ...(o.anlegen !== 'wechsel' && { build: o.anlegen }), ...(o.leer && { any: true }), ...(o.ganz && { whole: true }), ...(o.fest && { fixed: true }), ...(o.durchgaenge && { limit: o.durchgaenge }), ...(o.ziehen === 321 && { less: true }), ...(o.offen !== 'zu' && { open: o.offen }), ...(vegas && { vegas: true }), ...(o.zeit && !vegas && { timed: true }) };
      const state = { draw, moves: 0, won: false, over: false, sure: false, auto: false, back: 0, ...(o.art !== 'klassisch' && { art: o.art }), ...(Object.keys(rules).length && { rules }), ...(vegas && { bank: ctx.totals[0] }) };   // back: wie oft zurückgenommen oder von vorn angefangen
      const deck = { ...ctx.manifest.deck, copies: (LAYOUT[o.art] || LAYOUT.klassisch).decks }; const budget = effort(state);
      let cards; looked = 0; const { limit } = rules;   // Mit gezählten Durchgängen geht manchmal kaum eine von hundert Verteilungen auf, da wird länger gesucht
      for (let n = 0; limit ? looked < 1e5 : n < 60; n++) {
        cards = kit.shuffle(kit.buildDeck(deck), ctx.rng);
        if (!o.loesbar) break;
        if (solve(lay({ draw, art: state.art, rules: state.rules }, cards), budget)) { state.sure = true; break; }
      }
      if (o.loesbar && !state.sure) state.unsure = true;
      ctx.emit({ type: 'deal' });
      return Object.assign(lay(state, cards), { start: cards });
    },

    turn: (state) => (state.auto ? null : 0),
    auto: (state) => (state.auto && !state.over ? { id: 'ablegen', delay: nextHome(state) ? 95 : 45 } : null),

    legal(state) {
      if (state.auto || state.over) return [];
      const list = moves(state).map((m) => ({ id: idOf(m), card: m.card, zone: m.to === 'f' ? `f${homeOf(state, m.card)}` : `t${m.to}`, ...(typeof m.from === 'string' && m.from !== 'w' ? { drag: true } : {}) }));
      if (state.pos < state.talon.length) list.push({ id: 'geben', zone: 'stapel', title: { de: 'Karte vom Stapel aufdecken', en: 'Turn up from the stock' } });
      else if (canTurn(state)) list.push({ id: 'geben', zone: 'stapel', title: { de: 'Stapel umdrehen und von vorn', en: 'Turn the stock over' } });
      if (runsOut(state)) list.push({ id: 'fertig', label: { de: 'Alles ablegen', en: 'Finish' }, tone: 'gold' });
      if (state.log.length) list.push({ id: 'zurueck', label: { de: 'Zurück', en: 'Undo' }, tone: 'blue', quiet: true, undo: true });
      if (state.log.length) list.push({ id: 'neu', label: { de: 'Von vorn', en: 'Restart' }, tone: 'muted', quiet: true, confirm: { de: 'Alle Karten liegen dann wieder wie am Anfang. Deine Züge zählen weiter.', en: 'All cards go back to where they started. Your moves keep counting.' } });
      list.push(R(state).vegas ? { id: 'aufgeben', label: { de: 'Abrechnen', en: 'Cash out' }, tone: 'muted', quiet: true, confirm: { de: 'Das Spiel endet hier. Bezahlt werden die Karten, die jetzt auf den Ablagen liegen.', en: 'The game ends here. You are paid for the cards that are on the piles now.' } } : { id: 'aufgeben', label: { de: 'Aufgeben', en: 'Give up' }, tone: 'muted', quiet: true, confirm: { de: 'Die Partie endet und zählt als verloren.', en: 'The game ends and counts as lost.' } });
      return list;
    },

    apply(state, seat, id, ctx) {
      if (R(state).timed) state.time = ctx.time || 0;
      if (id === 'ablegen') {
        const m = nextHome(state); if (m) carry(state, m); else deal(state);
      } else if (id === 'zurueck') { ctx.emit({ type: 'sound', name: 'undo' }); undo(state, state.log.pop()); state.moves += 1; state.back += 1; return; } else if (id === 'neu') { lay(state, state.start); state.moves += 1; state.back += 1; ctx.emit({ type: 'deal' }); return; } else if (id === 'aufgeben') { state.over = true; return; } else if (id === 'fertig') { state.auto = true; return; } else if (id === 'geben') { state.log.push(deal(state)); state.moves += 1; ctx.emit({ type: 'flip' }); } else {
        const entry = carry(state, moves(state).find((m) => idOf(m) === id));
        state.log.push(entry); state.moves += 1;
        if (entry[3] && !R(state).open) ctx.emit({ type: 'flip' });
      }
      if (done(state)) { state.won = true; state.over = true; state.log = []; ctx.emit({ type: 'cheer', faces: piles(state).flatMap((s) => state.found[s].slice().reverse().map(kit.face)) }); }
    },

    explain(state, seat, id) {
      if (id === 'geben') return state.pos < state.talon.length ? { de: 'ich würde erst einmal weiter aufdecken', en: 'I would turn up more cards first' } : { de: 'im nächsten Durchgang passt vielleicht mehr', en: 'more may fit on the next pass' };
      if (id === 'aufgeben' && R(state).vegas) return { de: 'mehr ist hier nicht zu holen', en: 'there is nothing more to earn here' };
      if (id === 'aufgeben') return { de: 'hier ist kein Weg mehr zu finden', en: 'there is no way left to go' };
      if (id === 'fertig') return { de: 'es liegt alles offen', en: 'everything is face up' };
      if (id === 'zurueck') return { de: 'von hier aus finde ich keinen Weg zum Gewinn', en: 'I see no way to win from here' };
      const m = moves(state).find((x) => idOf(x) === id); if (!m) return null;
      const g = goal(state, m); const col = typeof m.from === 'number' && state.cols[m.from];
      if (col && m.i === 0 && col.down.length) return R(state).open ? { de: `${g.de}, das macht eine Karte frei`, en: `${g.en}, that frees a card` } : { de: `${g.de}, das deckt eine Karte auf`, en: `${g.en}, that turns up a card` };
      if (col && m.i === 0) return { de: `${g.de}, das macht eine Reihe frei`, en: `${g.en}, that clears a column` };
      return g;
    },

    view(state) {
      const hidden = hiddenLeft(state); const s = score(state); const { open, vegas, timed, limit, build } = R(state); const n = state.cols.length; const two = !!state.found.C2;
      let prompt = hidden ? open ? { de: hidden === 1 ? 'Eine Karte ist noch nicht frei' : `${hidden} Karten sind noch nicht frei`, en: hidden === 1 ? 'One card is not free yet' : `${hidden} cards are not free yet` } : { de: hidden === 1 ? 'Noch eine Karte verdeckt' : `Noch ${hidden} Karten verdeckt`, en: hidden === 1 ? 'One card still face down' : `${hidden} cards still face down` } : open ? { de: 'Alle Karten sind frei', en: 'All cards are free' } : { de: 'Alle Karten liegen offen', en: 'All cards are face up' };
      if (state.won) prompt = { de: 'Alles abgelegt!', en: 'All done!' };
      else if (!state.auto && (hidden || limit) && knowsStock(state) && !plans(state).length) prompt = vegas ? { de: 'Hier ist nichts mehr zu holen. Rechne ab oder nimm Züge zurück.', en: 'There is nothing more to earn. Cash out or undo some moves.' } : state.log.length ? { de: 'Hier sehe ich keinen guten Zug mehr. Nimm Züge zurück oder fang von vorn an.', en: 'I see no useful move left. Undo some moves or restart.' } : { de: 'Hier sehe ich keinen guten Zug mehr. Im Menü gibt es eine neue Partie.', en: 'I see no useful move left. The menu has a new game.' };
      // Plätze: sieben oder neun Reihen, vier oder acht Ablagen. Liegt der ganze Stapel offen, steht er klein darunter
      const small = 0.55; const flat = open === 'alles' ? state.talon.slice(state.pos) : []; const per = Math.floor(n / small / 4) * 4; const lines = open === 'alles' ? Math.ceil((two ? 59 : n === 9 ? 7 : 24) / per) : 0;
      const top = 1.14 + (two ? 1.06 : 0) + lines * small; const right = 1.5 + n; const wideRow = two ? 4 : 2; const edge = right + wideRow; const wper = two ? 8 : 4;
      const zones = piles(state).map((f, i) => ({ id: `f${f}`, kind: 'stack', home: true, at: [i % 4, Math.floor(i / 4) * 1.03], wide: [right + (i % wideRow), Math.floor(i / wideRow)], empty: { icon: f[0] }, label: { de: 'Ablage', en: 'Pile' }, cards: state.found[f].slice(-2).map((c) => kit.show(c)) }));
      zones.push({ id: 'offen', kind: 'row', at: [n - 2, 0], wide: [0, 1.06, 'down'], label: { de: 'Offener Stapel', en: 'Open stock' }, cards: state.talon.slice(Math.max(0, state.pos - 3), state.pos).map((c) => kit.show(c, { from: 'stapel' })) });
      zones.push({ id: 'stapel', kind: 'stack', at: [n - 1, 0], wide: [0, 0], label: { de: 'Stapel', en: 'Stock' }, empty: { text: state.pos && again(state) ? '↻' : '' }, count: state.talon.length - state.pos, cards: state.pos < state.talon.length ? kit.hide(1, 'st') : [] });
      if (lines) for (let k = 0; k * 4 < flat.length; k++) {   // je vier Karten eine Zone, damit sie sich im Breitformat anders verteilen können
        const a = per / 4; const b = wper / 4;
        zones.push({ id: `vor${k}`, kind: 'row', size: small, step: 1.07, at: [(k % a) * 4 * small, 1.14 + (two ? 1.06 : 0) + Math.floor(k / a) * small, 'right'], wide: [edge + 0.25 + (k % b) * 4 * small, Math.floor(k / b) * small, 'right'], fixed: true, glance: true, label: { de: 'So kommt der Stapel', en: 'The stock in order' }, cards: flat.slice(k * 4, k * 4 + 4).map((c) => kit.show(c)) });
      }
      state.cols.forEach((c, k) => zones.push({ id: `t${k}`, kind: 'column', at: [k, top], wide: [1.25 + k, 0], empty: {}, label: { de: `Reihe ${k + 1}`, en: `Column ${k + 1}` }, cards: [...(open ? c.down.map((id) => kit.show(id, { dim: true })) : kit.hide(c.down.length, `v${k}-`)), ...c.up.map((id) => kit.show(id))] }));
      const hint = { farbe: { de: 'Hier legst du Rot auf Rot und Schwarz auf Schwarz, immer absteigend.', en: 'Here you build red on red and black on black, always downwards.' }, andere: { de: 'Hier passt jede Farbe auf die nächsthöhere Karte, nur nicht dieselbe.', en: 'Here any suit fits on the next higher card, just not the same one.' }, zeichen: { de: 'Hier legst du nur Karten derselben Farbe aneinander: Herz-Neun auf Herz-Zehn.', en: 'Here you only build in the same suit: nine of hearts on ten of hearts.' } }[build];
      return {
        phase: state.over ? 'ende' : 'spiel', board: { cols: n, wide: edge + (lines ? 0.25 + wper * small : 0), dock: [right, wideRow], source: 'stapel', colors: !build || build === 'farbe', ...(state.rules && !state.over ? { why: reasons(state) } : {}) }, dealer: null, prompt,
        tip: state.moves < 2 && !state.over ? (state.unsure && { de: 'Für diese Regeln ist gerade kein sicher lösbares Spiel zu finden. Dieses geht vielleicht nicht auf.', en: 'No deal that is sure to work out could be found for these rules. This one may not.' }) || hint || { de: 'Tipp eine Karte an, dann legt sie sich an den besten Platz. Oder zieh sie dorthin, wo du sie haben willst.', en: 'Tap a card and it goes to the best place. Or drag it wherever you like.' } : null,
        seats: [{ cards: 0 }], zones,
        facts: [
          ...(vegas ? [{ label: { de: 'Münzen', en: 'Coins' }, value: plus(coins(state)) }, ...(state.bank ? [{ label: { de: 'Insgesamt', en: 'In total' }, value: plus(state.bank + coins(state)) }] : [])] : [{ label: { de: 'Punkte', en: 'Points' }, value: String(s.total) }]),
          { label: { de: 'Züge', en: 'Moves' }, value: String(state.moves) },
          ...(limit ? [{ label: { de: 'Durchgang', en: 'Pass' }, value: { de: `${state.passes + 1} von ${limit}`, en: `${state.passes + 1} of ${limit}` } }] : state.passes ? [{ label: { de: 'Durchgang', en: 'Pass' }, value: String(state.passes + 1) }] : []),
          ...(timed ? [{ label: { de: 'Zeit', en: 'Time' }, clock: true }] : []),
        ],
      };
    },

    result(state) {
      if (!state.over) return null;
      const feats = state.won ? [state.back === 0 && 'glatt', state.draw === 3 && !R(state).less && 'drei', state.moves <= 100 && 'flink', !state.art && state.passes < 3 && 'sparsam', state.art && 'fremd'].filter(Boolean) : [];   // besondere Erfolge (paket.json, feats)
      const s = score(state); const laid = homeCount(state); const turned = seenCount(state); const won = feats.length ? { feats: [feats] } : {};
      const title = state.won ? { de: `Alle Karten abgelegt in ${state.moves} Zügen`, en: `All cards placed in ${state.moves} moves` } : { de: 'Aufgegeben', en: 'Given up' };
      const notes = !state.won && state.sure ? [{ de: 'Dieses Spiel war lösbar. Beim nächsten Mal klappt es bestimmt.', en: 'This deal could be solved. You will get the next one.' }] : [];
      if (R(state).vegas) {
        const sum = coins(state);
        return {
          points: [sum], winners: sum > 0 ? [0] : [], pay: Math.max(0, Math.round(((state.bank || 0) + sum) / 5)), unit: { de: 'Münzen', en: 'coins' },
          title: state.won ? title : { de: `${laid} Karten abgelegt`, en: `${laid} cards placed` },
          lines: [{ label: { de: 'Einsatz für das Spiel', en: 'Price of the deal' }, value: `−${price(state)}` }, { label: { de: `${laid} Karten zu je fünf Münzen`, en: `${laid} cards at five coins each` }, value: `+${laid * 5}` }],
          total: plus(sum), ...won, notes,
        };
      }
      return {
        points: [s.total], winners: state.won ? [0] : [], pay: state.won ? (state.draw === 3 ? 40 : 25) : 0, title,
        lines: [
          { label: { de: `${laid} Karten abgelegt`, en: `${laid} cards placed` }, value: String(s.home) },
          { label: R(state).open ? { de: `${turned} Karten freigelegt`, en: `${turned} cards freed` } : { de: `${turned} Karten aufgedeckt`, en: `${turned} cards turned up` }, value: String(s.seen) },
          ...(state.won ? [{ label: { de: 'Wenige Züge', en: 'Few moves' }, value: `+${s.quick}` }] : []),
          ...(state.won && R(state).timed ? [{ label: { de: `Zeit ${clock(state.time)}`, en: `Time ${clock(state.time)}` }, value: `+${s.fast}` }] : []),
          ...factors(state).map(([f, label]) => ({ label, value: `× ${String(f).replace('.', ',')}` })),
        ],
        total: String(s.total), ...won, notes,
      };
    },

    /**
     * Unbekannt sind die verdeckten Karten der Reihen und, im ersten Durchgang, der Stapel.
     * Ausnahme: Bei lösbaren Spielen darf der Tippgeber die Karten kennen. Es gibt keinen
     * Gegner, dem das schadet, und ein Tipp, der in die Sackgasse führt, hilft niemandem.
     * Liegen die Reihen offen, bleibt nur der Stapel unbekannt.
     */
    determinize(state, seat, rng) {
      const s = kit.clone(state); if (s.sure) return s;
      const cut = s.talon.length - s.unseen;
      if (R(s).open) { s.talon = [...s.talon.slice(0, cut), ...kit.shuffle(s.talon.slice(cut), rng)]; return s; }
      const unknown = kit.shuffle([...s.cols.flatMap((c) => c.down), ...s.talon.slice(cut)], rng);
      for (const c of s.cols) c.down = unknown.splice(0, c.down.length);
      s.talon = [...s.talon.slice(0, cut), ...unknown];
      return s;
    },
  };
};
