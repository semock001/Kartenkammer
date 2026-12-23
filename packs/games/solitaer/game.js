/*
 * Solitär (Klondike). Ein Spieler, sieben Reihen, vier Ablagen.
 *
 * Zustand: cols[k] = { down: [verdeckt], up: [offen] }, found[f] = Karten je Farbe,
 * talon = alle Karten aus Stapel und offenem Stapel in Gebereihenfolge. Die ersten
 * pos Karten davon liegen offen, der Rest ist der Stapel. So ist ein neuer Durchgang
 * einfach pos = 0 (unseen zählt die Karten hinten im Stapel, die noch nie offen lagen), und jeder Zug lässt sich mit einem kurzen Eintrag in log zurücknehmen.
 */
export default (kit) => {
  const SUITS = ['C', 'H', 'S', 'D'];                 // Ablagen: schwarz und rot im Wechsel
  const VALUE = Object.fromEntries('A23456789TJQK'.split('').map((r, i) => [r, i + 1]));
  const suitOf = (id) => id[0];
  const val = (id) => VALUE[id[1]];
  const red = (id) => id[0] === 'H' || id[0] === 'D';
  const last = (list) => list[list.length - 1];

  /* ------------------------------------------------------------ Züge */
  const fits = (id, col) => (col.up.length ? red(last(col.up)) !== red(id) && val(last(col.up)) === val(id) + 1 : !col.down.length && val(id) === 13);
  const goesHome = (state, id) => state.found[suitOf(id)].length === val(id) - 1;

  /**
   * Alle Kartenzüge als { from, i, to, card }: from = 'w' (offener Stapel), 'fH' (Ablage)
   * oder Reihe 0 bis 6 mit Karte i; to = 'f' oder Reihe. Je Karte steht der beste Platz zuerst.
   */
  function moves(state) {
    const out = [];
    const rows = (id, from, i, whole) => {
      const good = []; const free = [];
      state.cols.forEach((col, k) => {
        if (k === from || !fits(id, col)) return;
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
        rows(id, c, i, i === 0 && !col.down.length);
      });
    });
    for (const s of SUITS) { const id = last(state.found[s]); if (id && val(id) > 1) rows(id, `f${s}`, 0, true); }
    return out;
  }
  const idOf = (m) => `${m.from}.${m.i}>${m.to}`;

  /** Führt einen Kartenzug aus und liefert den Eintrag fürs Zurücknehmen: [von, nach, Anzahl, aufgedeckt]. */
  function carry(state, m) {
    let cards; let flip = 0;
    if (m.from === 'w') { cards = state.talon.splice(state.pos - 1, 1); state.pos -= 1; } else if (typeof m.from === 'string') cards = [state.found[m.from[1]].pop()]; else {
      const col = state.cols[m.from]; cards = col.up.splice(m.i);
      if (!col.up.length && col.down.length) { col.up.push(col.down.pop()); flip = 1; }
    }
    if (m.to === 'f') { state.found[suitOf(cards[0])].push(cards[0]); return [m.from, `f${suitOf(cards[0])}`, 1, flip]; }
    state.cols[m.to].up.push(...cards);
    return [m.from, m.to, cards.length, flip];
  }
  /** Aufdecken oder, wenn der Stapel leer ist, von vorn durchgehen. */
  function deal(state) {
    const old = state.pos;
    if (old >= state.talon.length) { state.pos = 0; state.passes += 1; return ['d', old, 1]; }
    state.pos = Math.min(state.talon.length, old + state.draw); state.unseen = Math.min(state.unseen, state.talon.length - state.pos);
    return ['d', old, 0];
  }
  function undo(state, [from, to, n, flip]) {
    if (from === 'd') { state.pos = to; state.passes -= n; return; }
    const cards = typeof to === 'string' ? [state.found[to[1]].pop()] : state.cols[to].up.splice(-n);
    if (from === 'w') { state.talon.splice(state.pos, 0, cards[0]); state.pos += 1; } else if (typeof from === 'string') state.found[from[1]].push(cards[0]); else {
      const col = state.cols[from]; if (flip) col.down.push(col.up.pop()); col.up.push(...cards);
    }
  }

  /** Welche Karten aus Stapel und offenem Stapel kann man erreichen? Liefert ihre Plätze im talon. */
  function reachable(state) {
    const { talon, pos, draw } = state; const n = talon.length; const out = new Set();
    if (pos > 0) out.add(pos - 1);
    for (let p = pos; p < n;) { p = Math.min(n, p + draw); out.add(p - 1); }
    for (let p = 0; p < n;) { p = Math.min(n, p + draw); out.add(p - 1); }
    return out;
  }
  const done = (state) => SUITS.every((s) => state.found[s].length === 13);
  /** Karten, die man gefahrlos ablegen kann, weil keine andere sie noch als Unterlage braucht. */
  const safe = (state, id) => { const [a, b] = red(id) ? ['C', 'S'] : ['H', 'D']; return val(id) <= 2 || val(id) <= Math.min(state.found[a].length, state.found[b].length) + 2; };

  /* ------------------------------------------------------ Lösbarkeit */
  /** Züge für die Suche, die besten zuerst. Zug aus dem Stapel: from 'w' mit Platz im talon als at. */
  function plans(state) {
    const out = []; const { cols, talon } = state;
    const kings = cols.some((c) => c.down.length && c.up.length && val(c.up[0]) === 13) || talon.some((id) => val(id) === 13);
    const add = (score, m) => out.push([score, m]);
    cols.forEach((col, c) => {
      if (!col.up.length) return;
      const end = last(col.up);
      if (goesHome(state, end)) { const m = { from: c, i: col.up.length - 1, to: 'f', card: end }; if (safe(state, end)) return add(1000, m); add(col.up.length === 1 && col.down.length ? 70 : 38, m); }
      let free = false;
      cols.forEach((to, k) => {
        if (k === c) return; const empty = !to.up.length; if (empty && free) return;
        if (fits(col.up[0], to)) {
          if (empty) free = true;
          if (col.down.length) add(60 + (7 - col.down.length) * 2, { from: c, i: 0, to: k, card: col.up[0] });
          else if (!empty && kings) add(45, { from: c, i: 0, to: k, card: col.up[0] });
        }
        // Teilfolge nur, wenn dadurch die Karte darunter auf die Ablage kann
        for (let i = 1; i < col.up.length; i++) if (!empty && goesHome(state, col.up[i - 1]) && fits(col.up[i], to)) add(32, { from: c, i, to: k, card: col.up[i] });
      });
    });
    for (const at of reachable(state)) {
      const id = talon[at];
      if (goesHome(state, id)) { if (safe(state, id)) { add(990, { from: 'w', at, to: 'f', card: id }); continue; } add(36, { from: 'w', at, to: 'f', card: id }); }
      let free = false;
      cols.forEach((to, k) => { if (!fits(id, to)) return; if (!to.up.length) { if (free) return; free = true; } add(to.up.length ? 26 : 40, { from: 'w', at, to: k, card: id }); });
    }
    out.sort((a, b) => b[0] - a[0]);
    return out[0]?.[0] >= 900 ? [out[0][1]] : out.map((x) => x[1]);
  }
  const keyOf = (state) => `${SUITS.map((s) => state.found[s].length).join('.')}|${state.cols.map((c) => c.down.length + c.up.map((id) => id.slice(0, 2)).join('')).sort().join('/')}|${state.draw === 1 ? state.talon.length : `${state.pos}.${state.talon.length}`}`;

  /**
   * Sucht mit Kenntnis aller Karten einen Weg zum Gewinn (Tiefensuche mit fester
   * Zahl von Stellungen, damit das Geben wiederholbar bleibt). Liefert die Züge
   * oder null, was nur „nicht gefunden“ heißt.
   */
  function solve(start, budget) {
    const state = { cols: kit.clone(start.cols), found: kit.clone(start.found), talon: start.talon.slice(), pos: start.pos, draw: start.draw, passes: 0 };
    const seen = new Set(); const path = []; let left = budget;
    const go = () => {
      if (state.cols.every((c) => !c.down.length) && (state.draw === 1 || !state.talon.length)) return true;   // alles offen: das geht immer auf
      if (done(state)) return true;
      if (left-- <= 0 || path.length > 260) return false;
      const key = keyOf(state); if (seen.has(key)) return false; seen.add(key);
      for (const m of plans(state)) {
        const pos = state.pos; if (m.at !== undefined) state.pos = m.at + 1;
        const entry = carry(state, { ...m, i: m.i ?? 0 }); path.push(m);
        if (go()) return true;
        path.pop(); undo(state, entry); state.pos = pos;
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
    for (let c = 0; c < 7; c++) { const { up } = state.cols[c]; if (up.length && goesHome(state, last(up))) return { from: c, i: up.length - 1, to: 'f', card: last(up) }; }
    const top = state.pos > 0 ? state.talon[state.pos - 1] : null;
    return top && goesHome(state, top) ? { from: 'w', i: 0, to: 'f', card: top } : null;
  }
  /** Geht der Rest von selbst auf? */
  function runsOut(state) {
    if (hiddenLeft(state) || done(state)) return false;
    if (state.draw === 1 || !state.talon.length) return true;
    if (!knowsStock(state)) return false;
    const s = { ...kit.clone(state), log: [] };
    for (let n = 0; n < 600; n++) { if (done(s)) return true; const m = nextHome(s); if (m) carry(s, m); else if (s.talon.length) deal(s); else return false; }
    return false;
  }

  /* --------------------------------------------------------- Spiel */
  function lay(state, cards) {
    const rest = cards.slice(); state.cols = [];
    for (let k = 0; k < 7; k++) { const c = rest.splice(0, k + 1); state.cols.push({ down: c.slice(0, -1), up: c.slice(-1) }); }
    Object.assign(state, { talon: rest, found: { C: [], H: [], S: [], D: [] }, pos: 0, passes: 0, log: [], unseen: state.unseen ?? 24 });
    return state;
  }
  /** 10 je abgelegte und 5 je aufgedeckte Karte. Wer gewinnt, bekommt bis zu 500 für wenige Züge dazu. */
  function score(state) {
    const home = kit.sum(SUITS, (s) => state.found[s].length) * 10; const seen = (21 - hiddenLeft(state)) * 5;
    const quick = state.won ? Math.max(0, 500 - 2 * state.moves) : 0; const sum = home + seen + quick;
    return { home, seen, quick, total: state.draw === 3 ? Math.round(sum * 1.5) : sum };
  }
  const goal = (state, m) => {
    if (m.to === 'f') return { de: 'auf die Ablage', en: 'to its pile' };
    const under = last(state.cols[m.to].up);
    return under ? { de: `auf ${kit.cardName(under).de}`, en: `onto the ${kit.cardName(under).en}` } : { de: 'in die leere Reihe', en: 'to the empty column' };
  };

  return {
    /* Für ai.js: die KI rechnet mit denselben Regeln. */
    solve, plans, reachable, idOf, knowsStock,

    setup(ctx) {
      const draw = ctx.options.ziehen; const state = { draw, moves: 0, won: false, over: false, sure: false, auto: false, back: 0 };   // back: wie oft zurückgenommen oder von vorn angefangen
      let cards;
      for (let n = 0; n < 60; n++) {
        cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng);
        if (!ctx.options.loesbar) break;
        if (solve(lay({ draw }, cards), draw === 1 ? 1000 : 2500)) { state.sure = true; break; }
      }
      ctx.emit({ type: 'deal' });
      return Object.assign(lay(state, cards), { start: cards });
    },

    turn: (state) => (state.auto ? null : 0),
    auto: (state) => (state.auto && !state.over ? { id: 'ablegen', delay: nextHome(state) ? 95 : 45 } : null),

    legal(state) {
      if (state.auto || state.over) return [];
      const list = moves(state).map((m) => ({ id: idOf(m), card: m.card, zone: m.to === 'f' ? `f${suitOf(m.card)}` : `t${m.to}`, ...(typeof m.from === 'string' && m.from !== 'w' ? { drag: true } : {}) }));
      if (state.pos < state.talon.length) list.push({ id: 'geben', zone: 'stapel', title: { de: 'Karte vom Stapel aufdecken', en: 'Turn up from the stock' } });
      else if (state.talon.length > (state.draw === 1 ? 1 : 0)) list.push({ id: 'geben', zone: 'stapel', title: { de: 'Stapel umdrehen und von vorn', en: 'Turn the stock over' } });
      if (runsOut(state)) list.push({ id: 'fertig', label: { de: 'Alles ablegen', en: 'Finish' }, tone: 'gold' });
      if (state.log.length) list.push({ id: 'zurueck', label: { de: 'Zurück', en: 'Undo' }, tone: 'blue', quiet: true, undo: true });
      if (state.log.length) list.push({ id: 'neu', label: { de: 'Von vorn', en: 'Restart' }, tone: 'muted', quiet: true, confirm: { de: 'Alle Karten liegen dann wieder wie am Anfang. Deine Züge zählen weiter.', en: 'All cards go back to where they started. Your moves keep counting.' } });
      list.push({ id: 'aufgeben', label: { de: 'Aufgeben', en: 'Give up' }, tone: 'muted', quiet: true, confirm: { de: 'Die Partie endet und zählt als verloren.', en: 'The game ends and counts as lost.' } });
      return list;
    },

    apply(state, seat, id, ctx) {
      if (id === 'ablegen') {
        const m = nextHome(state); if (m) carry(state, m); else deal(state);
      } else if (id === 'zurueck') { ctx.emit({ type: 'sound', name: 'undo' }); undo(state, state.log.pop()); state.moves += 1; state.back += 1; return; } else if (id === 'neu') { lay(state, state.start); state.moves += 1; state.back += 1; ctx.emit({ type: 'deal' }); return; } else if (id === 'aufgeben') { state.over = true; return; } else if (id === 'fertig') { state.auto = true; return; } else if (id === 'geben') { state.log.push(deal(state)); state.moves += 1; ctx.emit({ type: 'flip' }); } else {
        const entry = carry(state, moves(state).find((m) => idOf(m) === id));
        state.log.push(entry); state.moves += 1;
        if (entry[3]) ctx.emit({ type: 'flip' });
      }
      if (done(state)) { state.won = true; state.over = true; state.log = []; ctx.emit({ type: 'cheer', faces: SUITS.flatMap((s) => state.found[s].slice().reverse().map(kit.face)) }); }
    },

    explain(state, seat, id) {
      if (id === 'geben') return state.pos < state.talon.length ? { de: 'ich würde erst einmal weiter aufdecken', en: 'I would turn up more cards first' } : { de: 'im nächsten Durchgang passt vielleicht mehr', en: 'more may fit on the next pass' };
      if (id === 'aufgeben') return { de: 'hier ist kein Weg mehr zu finden', en: 'there is no way left to go' };
      if (id === 'fertig') return { de: 'es liegt alles offen', en: 'everything is face up' };
      if (id === 'zurueck') return { de: 'von hier aus finde ich keinen Weg zum Gewinn', en: 'I see no way to win from here' };
      const m = moves(state).find((x) => idOf(x) === id); if (!m) return null;
      const g = goal(state, m); const col = typeof m.from === 'number' && state.cols[m.from];
      if (col && m.i === 0 && col.down.length) return { de: `${g.de}, das deckt eine Karte auf`, en: `${g.en}, that turns up a card` };
      if (col && m.i === 0) return { de: `${g.de}, das macht eine Reihe frei`, en: `${g.en}, that clears a column` };
      return g;
    },

    view(state) {
      const hidden = hiddenLeft(state); const s = score(state);
      let prompt = hidden ? { de: hidden === 1 ? 'Noch eine Karte verdeckt' : `Noch ${hidden} Karten verdeckt`, en: hidden === 1 ? 'One card still face down' : `${hidden} cards still face down` } : { de: 'Alle Karten liegen offen', en: 'All cards are face up' };
      if (state.won) prompt = { de: 'Alles abgelegt!', en: 'All done!' };
      else if (!state.auto && hidden && knowsStock(state) && !plans(state).length) prompt = state.log.length ? { de: 'Hier sehe ich keinen guten Zug mehr. Nimm Züge zurück oder fang von vorn an.', en: 'I see no useful move left. Undo some moves or restart.' } : { de: 'Hier sehe ich keinen guten Zug mehr. Im Menü gibt es eine neue Partie.', en: 'I see no useful move left. The menu has a new game.' };
      const zones = SUITS.map((f, i) => ({ id: `f${f}`, kind: 'stack', home: true, at: [i, 0], wide: [8.5 + (i % 2), Math.floor(i / 2)], empty: { icon: f }, label: { de: 'Ablage', en: 'Pile' }, cards: state.found[f].slice(-2).map((c) => kit.show(c)) }));
      zones.push({ id: 'offen', kind: 'row', at: [5, 0], wide: [0, 1.06, 'down'], label: { de: 'Offener Stapel', en: 'Open stock' }, cards: state.talon.slice(Math.max(0, state.pos - 3), state.pos).map((c) => kit.show(c, { from: 'stapel' })) });
      zones.push({ id: 'stapel', kind: 'stack', at: [6, 0], wide: [0, 0], label: { de: 'Stapel', en: 'Stock' }, empty: { text: state.pos ? '↻' : '' }, count: state.talon.length - state.pos, cards: state.pos < state.talon.length ? kit.hide(1, 'st') : [] });
      state.cols.forEach((c, k) => zones.push({ id: `t${k}`, kind: 'column', at: [k, 1.14], wide: [1.25 + k, 0], empty: {}, label: { de: `Reihe ${k + 1}`, en: `Column ${k + 1}` }, cards: [...kit.hide(c.down.length, `v${k}-`), ...c.up.map((id) => kit.show(id))] }));
      return {
        phase: state.over ? 'ende' : 'spiel', board: { cols: 7, wide: 10.5, dock: [8.5, 2], source: 'stapel', colors: true }, dealer: null, prompt,
        tip: state.moves < 2 && !state.over ? { de: 'Tipp eine Karte an, dann legt sie sich an den besten Platz. Oder zieh sie dorthin, wo du sie haben willst.', en: 'Tap a card and it goes to the best place. Or drag it wherever you like.' } : null,
        seats: [{ cards: 0 }], zones,
        facts: [{ label: { de: 'Punkte', en: 'Points' }, value: String(s.total) }, { label: { de: 'Züge', en: 'Moves' }, value: String(state.moves) }, ...(state.passes ? [{ label: { de: 'Durchgang', en: 'Pass' }, value: String(state.passes + 1) }] : [])],
      };
    },

    result(state) {
      if (!state.over) return null;
      const feats = state.won ? [state.back === 0 && 'glatt', state.draw === 3 && 'drei', state.moves <= 100 && 'flink'].filter(Boolean) : [];   // besondere Erfolge (paket.json, feats)
      const s = score(state); const laid = kit.sum(SUITS, (f) => state.found[f].length);
      return {
        points: [s.total], winners: state.won ? [0] : [], pay: state.won ? (state.draw === 3 ? 40 : 25) : 0,
        title: state.won ? { de: `Alle Karten abgelegt in ${state.moves} Zügen`, en: `All cards placed in ${state.moves} moves` } : { de: 'Aufgegeben', en: 'Given up' },
        lines: [
          { label: { de: `${laid} Karten abgelegt`, en: `${laid} cards placed` }, value: String(s.home) },
          { label: { de: `${21 - hiddenLeft(state)} Karten aufgedeckt`, en: `${21 - hiddenLeft(state)} cards turned up` }, value: String(s.seen) },
          ...(state.won ? [{ label: { de: 'Wenige Züge', en: 'Few moves' }, value: `+${s.quick}` }] : []),
          ...(state.draw === 3 ? [{ label: { de: 'Drei Karten aufgedeckt', en: 'Turning three cards' }, value: '× 1,5' }] : []),
        ],
        total: String(s.total), ...(feats.length ? { feats: [feats] } : {}),
        notes: !state.won && state.sure ? [{ de: 'Dieses Spiel war lösbar. Beim nächsten Mal klappt es bestimmt.', en: 'This deal could be solved. You will get the next one.' }] : [],
      };
    },

    /**
     * Unbekannt sind die verdeckten Karten der Reihen und, im ersten Durchgang, der Stapel.
     * Ausnahme: Bei lösbaren Spielen darf der Tippgeber die Karten kennen. Es gibt keinen
     * Gegner, dem das schadet, und ein Tipp, der in die Sackgasse führt, hilft niemandem.
     */
    determinize(state, seat, rng) {
      const s = kit.clone(state); if (s.sure) return s;
      const cut = s.talon.length - s.unseen;
      const unknown = kit.shuffle([...s.cols.flatMap((c) => c.down), ...s.talon.slice(cut)], rng);
      for (const c of s.cols) c.down = unknown.splice(0, c.down.length);
      s.talon = [...s.talon.slice(0, cut), ...unknown];
      return s;
    },
  };
};
