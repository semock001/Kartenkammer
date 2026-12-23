/*
 * FreeCell. Ein Spieler, acht offene Reihen, vier Zellen, vier Ablagen.
 *
 * Zustand: cols[k] = Karten einer Reihe von oben nach unten, cells[k] = Karte oder null,
 * found[f] = Karten je Farbe auf der Ablage. log merkt sich je Zug eine Liste [von, nach,
 * Anzahl], den Zug selbst und was danach von selbst auf die Ablage ging. So lässt sich alles
 * zurücknehmen. Orte: 't3' Reihe, 'z1' Zelle, 'f' Ablage.
 *
 * deal ist die Nummer des Spiels. Gegeben wird nach dem Verfahren, das Windows bekannt
 * gemacht hat: Spiel 617 hier ist dasselbe Spiel 617 wie dort.
 */
export default (kit) => {
  const SUITS = ['C', 'H', 'S', 'D'];
  const RANKS = 'A23456789TJQK';
  const VALUE = Object.fromEntries(RANKS.split('').map((r, i) => [r, i + 1]));
  const suitOf = (id) => id[0];
  const val = (id) => VALUE[id[1]];
  const red = (id) => id[0] === 'H' || id[0] === 'D';
  const last = (list) => list[list.length - 1];
  const onto = (id, under) => red(id) !== red(under) && val(under) === val(id) + 1;
  const goesHome = (state, id) => state.found[suitOf(id)].length === val(id) - 1;
  const done = (state) => SUITS.every((s) => state.found[s].length === 13);

  /* ------------------------------------------------------------ Geben */
  function dealt(number) {
    let seed = number; const rand = () => { seed = (Math.imul(seed, 214013) + 2531011) & 0x7fffffff; return seed >>> 16; };
    const deck = []; for (const r of RANKS) for (const s of 'CDHS') deck.push(`${s}${r}.0`);
    const cols = Array.from({ length: 8 }, () => []);
    for (let n = 0; n < 52; n++) { const j = rand() % deck.length; cols[n % 8].push(deck[j]); deck[j] = last(deck); deck.pop(); }
    return cols;
  }
  function lay(state) {
    return Object.assign(state, { cols: dealt(state.deal), cells: Array(state.size).fill(null), found: { C: [], H: [], S: [], D: [] }, log: [] });
  }

  /* ------------------------------------------------------------- Züge */
  /** Wie viele Karten dürfen zusammen umziehen? Jede freie Zelle eine mehr, jede leere Reihe verdoppelt. */
  function room(state, toEmpty) {
    const free = state.cells.filter((c) => !c).length; const empty = state.cols.filter((c) => !c.length).length - (toEmpty ? 1 : 0);
    return (free + 1) * 2 ** Math.max(0, empty);
  }
  /** Ab welcher Karte liegt die Reihe bis unten richtig (abwechselnd, absteigend)? */
  function runFrom(col) { let i = col.length - 1; while (i > 0 && onto(col[i], col[i - 1])) i -= 1; return i; }

  /** Alle Züge { from, i, to, card, n }. Je Karte steht der beste Platz zuerst. */
  function moves(state) {
    const out = []; const { cols, cells } = state; const cell = cells.indexOf(null);
    const rows = (id, from, i, n, whole) => {
      const free = [];
      cols.forEach((col, k) => {
        if (`t${k}` === from) return;
        if (col.length) { if (onto(id, last(col)) && n <= room(state, false)) out.push({ from, i, to: `t${k}`, card: id, n }); } else if (!whole && n <= room(state, true)) free.push({ from, i, to: `t${k}`, card: id, n });
      });
      return free;
    };
    cols.forEach((col, k) => {
      if (!col.length) return; const start = runFrom(col);
      for (let i = start; i < col.length; i++) {
        const id = col[i]; const n = col.length - i;
        if (n === 1 && goesHome(state, id)) out.push({ from: `t${k}`, i, to: 'f', card: id, n });
        const free = rows(id, `t${k}`, i, n, i === 0);
        // Eine leere Reihe ist mehr wert als eine Zelle. Antippen nimmt die erste freie, ziehen darf man in jede.
        if (n === 1) cells.forEach((c, z) => { if (!c) out.push({ from: `t${k}`, i, to: `z${z}`, card: id, n, ...(z === cell ? {} : { drag: true }) }); });
        out.push(...free);
      }
    });
    cells.forEach((id, k) => {
      if (!id) return;
      if (goesHome(state, id)) out.push({ from: `z${k}`, i: 0, to: 'f', card: id, n: 1 });
      out.push(...rows(id, `z${k}`, 0, 1, false));
    });
    return out;
  }
  const idOf = (m) => `${m.from}.${m.i}>${m.to}`;

  function lift(state, place, n, suit) {
    if (place === 'f') return state.found[suit].splice(-n);
    const k = +place[1]; if (place[0] === 't') return state.cols[k].splice(-n);
    const id = state.cells[k]; state.cells[k] = null; return [id];
  }
  function drop(state, place, cards) {
    if (place === 'f') state.found[suitOf(cards[0])].push(...cards);
    else if (place[0] === 't') state.cols[+place[1]].push(...cards); else state.cells[+place[1]] = cards[0];
  }
  /** Führt einen Zug aus und liefert den Eintrag fürs Zurücknehmen. */
  function carry(state, m) { const cards = lift(state, m.from, m.n); drop(state, m.to, cards); return [m.from, m.to, m.n, suitOf(cards[0])]; }
  function undo(state, list) { for (const [from, to, n, suit] of list.slice().reverse()) drop(state, from, lift(state, to, n, suit)); }

  /* ------------------------------------------------------ Von selbst */
  /** Sicher ist eine Karte, die keine andere mehr als Unterlage braucht. */
  const safe = (state, id) => { const [a, b] = red(id) ? ['C', 'S'] : ['H', 'D']; return val(id) <= 2 || val(id) <= Math.min(state.found[a].length, state.found[b].length) + 2; };
  function nextHome(state, onlySafe) {
    const goesHome = (s, id) => s.found[suitOf(id)].length === val(id) - 1 && (!onlySafe || safe(s, id));
    for (let k = 0; k < 8; k++) { const id = last(state.cols[k]); if (id && goesHome(state, id)) return { from: `t${k}`, i: state.cols[k].length - 1, to: 'f', card: id, n: 1 }; }
    for (let k = 0; k < state.cells.length; k++) { const id = state.cells[k]; if (id && goesHome(state, id)) return { from: `z${k}`, i: 0, to: 'f', card: id, n: 1 }; }
    return null;
  }
  /** Geht der Rest auf, wenn man nur noch ablegt? */
  function runsOut(state) {
    if (done(state)) return false; const s = { ...kit.clone(state), log: [] };
    for (let m = nextHome(s); m; m = nextHome(s)) carry(s, m);
    return done(s);
  }

  /* ----------------------------------------------------------- Löser */
  /*
   * Alles liegt offen, also darf gerechnet werden. Karten sind hier Zahlen 0 bis 51
   * (Farbe × 13 + Wert), eine Stellung ist ein Text. Gesucht wird immer von der
   * Stellung aus weiter, die am aufgeräumtesten aussieht (Bestensuche). Das findet
   * keinen kürzesten Weg, aber fast immer schnell einen.
   */
  const NUM = (id) => 'CSHD'.indexOf(id[0]) * 13 + val(id) - 1;   // 0–25 schwarz, 26–51 rot
  function solve(start, budget) {
    const size = start.cells.length; const suit = (c) => (c / 13) | 0; const rk = (c) => c % 13; const isRed = (c) => c > 25;
    const fit = (c, u) => isRed(c) !== isRed(u) && rk(u) === rk(c) + 1;
    const nodes = []; const heap = []; const seen = new Set();
    const push = (x) => { let i = heap.length; heap.push(x); while (i > 0) { const p = (i - 1) >> 1; if (heap[p].h <= x.h) break; heap[i] = heap[p]; i = p; } heap[i] = x; };
    const pop = () => { const top = heap[0]; const x = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1].h < heap[c].h) c += 1; if (heap[c].h >= x.h) break; heap[i] = heap[c]; i = c; } heap[i] = x; } return top; };
    /** Sichere Karten sofort ablegen: Niemand braucht sie mehr als Unterlage. */
    const tidy = (s, path) => {
      for (let again = true; again;) {
        again = false;
        const ok = (c) => { if (s.f[suit(c)] !== rk(c)) return false; const [a, b] = isRed(c) ? [0, 1] : [2, 3]; return rk(c) <= 1 || rk(c) <= Math.min(s.f[a], s.f[b]) + 1; };
        for (let k = 0; k < 8; k++) { const col = s.t[k]; if (col.length && ok(col[col.length - 1])) { const c = col[col.length - 1]; s.t[k] = col.slice(0, -1); s.f[suit(c)] += 1; path.push([`t${k}`, 'f', 1]); again = true; } }
        for (let k = 0; k < size; k++) { const c = s.z[k]; if (c >= 0 && ok(c)) { s.z[k] = -1; s.f[suit(c)] += 1; path.push([`z${k}`, 'f', 1]); again = true; } }
      }
    };
    /** Je kleiner, desto näher am Ziel. */
    const rate = (s) => {
      let h = 0; let empty = 0; let used = 0;
      for (let k = 0; k < size; k++) if (s.z[k] >= 0) used += 1;
      for (let k = 0; k < 8; k++) {
        const col = s.t[k]; const n = col.length; if (!n) { empty += 1; continue; }
        let low = 99;
        for (let i = 0; i < n; i++) {
          const c = col[i]; const need = rk(c) - s.f[suit(c)];
          if (i && !fit(c, col[i - 1])) h += 1.2;                       // hier reißt die Folge
          if (rk(c) > low) h += 1.6;                                    // liegt auf einer kleineren Karte
          if (rk(c) < low) low = rk(c);
          if (need === 0) h += (n - 1 - i) * 1.5; else if (need === 1) h += (n - 1 - i) * 0.5;
        }
      }
      const home = s.f[0] + s.f[1] + s.f[2] + s.f[3];
      return h + (52 - home) * 1.1 + used * 1.6 + (used === size && !empty ? 6 : 0) - empty * 3.2;
    };
    const keyOf = (s) => `${s.f.join()}|${s.z.slice().sort((a, b) => a - b).join()}|${s.t.map((c) => String.fromCharCode(48, ...c.map((x) => x + 49))).sort().join('')}`;
    const add = (s, parent, path) => {
      tidy(s, path); const key = keyOf(s); if (seen.has(key)) return; seen.add(key);
      nodes.push({ parent, path }); push({ h: rate(s), s, id: nodes.length - 1 });
    };
    add({ t: start.cols.map((c) => c.map(NUM)), z: start.cells.map((c) => (c ? NUM(c) : -1)), f: ['C', 'S', 'H', 'D'].map((x) => start.found[x].length) }, -1, []);
    let left = budget;
    while (heap.length && left-- > 0) {
      const { s, id } = pop();
      if (s.f[0] + s.f[1] + s.f[2] + s.f[3] === 52) {
        const chain = []; for (let n = id; n >= 0; n = nodes[n].parent) chain.unshift(nodes[n].path); return chain.flat();
      }
      const slot = s.z.indexOf(-1); let free = 0; for (const c of s.z) if (c < 0) free += 1; let empty = 0; let hole = -1; s.t.forEach((c, k) => { if (!c.length) { empty += 1; if (hole < 0) hole = k; } });
      const step = (from, to, n) => {
        const t = s.t.slice(); const z = s.z.slice(); const f = s.f.slice(); let cards;
        if (from[0] === 't') { const col = t[+from[1]]; cards = col.slice(col.length - n); t[+from[1]] = col.slice(0, col.length - n); } else { cards = [z[+from[1]]]; z[+from[1]] = -1; }
        if (to === 'f') f[suit(cards[0])] += 1; else if (to[0] === 't') t[+to[1]] = t[+to[1]].concat(cards); else z[+to[1]] = cards[0];
        add({ t, z, f }, id, [[from, to, n]]);
      };
      for (let k = 0; k < 8; k++) {
        const col = s.t[k]; const n = col.length; if (!n) continue; const end = col[n - 1];
        if (s.f[suit(end)] === rk(end)) step(`t${k}`, 'f', 1);
        let run = 1; while (run < n && fit(col[n - run], col[n - run - 1])) run += 1;
        const max = (free + 1) * 2 ** empty;
        for (let j = 0; j < 8; j++) {
          const to = s.t[j]; if (j === k || !to.length) continue; const u = to[to.length - 1]; const m = rk(u) - rk(end);   // so viele Karten passen genau
          if (m >= 1 && m <= run && m <= max && fit(col[n - m], u)) step(`t${k}`, `t${j}`, m);
        }
        if (hole >= 0) { const m = Math.min(run, (free + 1) * 2 ** (empty - 1)); if (m < n) { step(`t${k}`, `t${hole}`, m); if (m > 1) step(`t${k}`, `t${hole}`, 1); } }
        if (slot >= 0) step(`t${k}`, `z${slot}`, 1);
      }
      for (let k = 0; k < size; k++) {
        const c = s.z[k]; if (c < 0) continue;
        if (s.f[suit(c)] === rk(c)) step(`z${k}`, 'f', 1);
        for (let j = 0; j < 8; j++) { const to = s.t[j]; if (to.length && fit(c, to[to.length - 1])) step(`z${k}`, `t${j}`, 1); }
        if (hole >= 0) step(`z${k}`, `t${hole}`, 1);
      }
    }
    return null;
  }
  /* --------------------------------------------------------- Spiel */
  const FACTOR = { 4: 1, 3: 1.25, 2: 1.5 };
  /** 10 je abgelegte Karte. Wer gewinnt, bekommt bis zu 500 für wenige Züge dazu, weniger Zellen zählen mehr. */
  function score(state) {
    const home = kit.sum(SUITS, (s) => state.found[s].length) * 10; const quick = state.won ? Math.max(0, 500 - 2 * state.moves) : 0;
    return { home, quick, total: Math.round((home + quick) * FACTOR[state.size]) };
  }
  const name = (id) => kit.cardName(id);
  const stuck = (state) => !moves(state).length;
  const move = (state, m) => { const list = [carry(state, m)]; if (state.sicher) for (let h = nextHome(state, true); h; h = nextHome(state, true)) list.push(carry(state, h)); return list; };

  /** Wie viele Züge muss man zurück, bis es wieder einen Weg zum Gewinn gibt? null: von keiner Stelle aus gefunden. */
  let memo = null;
  function wayBack(state) {
    const key = JSON.stringify([state.cols, state.cells, state.log.length]); if (memo?.key === key) return memo.k;
    const at = (k) => { const s = kit.clone(state); for (let i = 0; i < k; i++) undo(s, s.log.pop()); return !!solve(s, 2500); };
    let lo = 0; let hi = state.log.length;   // Wer später gewinnen kann, konnte es vorher auch: halbieren genügt
    if (!state.sure && !at(hi)) lo = hi = null; else while (lo < hi) { const mid = (lo + hi) >> 1; if (at(mid)) hi = mid; else lo = mid + 1; }
    memo = { key, k: hi }; return hi;
  }

  /** Warum geht diese Karte gerade nicht? Für alle, die man antippen, aber nicht bewegen kann. */
  function reasons(state) {
    const can = new Set(moves(state).map((m) => m.card)); const why = {}; const hole = state.cols.some((c) => !c.length);
    state.cols.forEach((col) => {
      const start = runFrom(col);
      col.forEach((id, i) => {
        if (can.has(id)) return; const n = col.length - i;
        if (i < start) { why[id] = { de: 'Am Stück geht nur eine Folge, die abwechselnd rot und schwarz absteigt', en: 'Only a run that goes down in alternating colours moves as one' }; return; }
        const goal = state.cols.some((c) => c.length && onto(id, last(c))); const max = goal ? room(state, false) : room(state, true);
        if ((goal || (hole && i > 0)) && n > max) why[id] = { de: `Das sind ${n} Karten, Platz ist nur für ${max}`, en: `That is ${n} cards, but there is only room for ${max}` };
        else why[id] = n > 1 ? { de: 'Dafür passt gerade keine Reihe', en: 'No column fits that right now' } : { de: 'Keine Reihe passt, und alle Zellen sind voll', en: 'No column fits, and all cells are full' };
      });
    });
    return why;
  }

  return {
    /* Für ai.js und Tests: die KI rechnet mit denselben Regeln. */
    solve, dealt, moves, idOf,
    wayBack,
    /** Stellung nach einem Zug, dazu wie viele Karten danach von selbst abgelegt wurden. */
    after(state, m) { const s = kit.clone(state); return { home: move(s, m).length - 1, state: s }; },

    setup(ctx) {
      const { zellen, nummer, sicher } = ctx.options; const state = { size: zellen, deal: nummer, moves: 0, won: false, over: false, auto: false, flow: false, sicher, sure: false, back: 0 };
      if (nummer) state.sure = !!solve(lay(state), 20000);
      for (let n = 0; n < 40 && !nummer && !state.sure; n++) { state.deal = 1 + ctx.rng.int(999999); state.sure = !!solve(lay(state), 5000); }
      ctx.emit({ type: 'deal' });
      return lay(state);
    },

    turn: (state) => (state.auto || state.flow ? null : 0),
    auto: (state) => (state.over ? null : state.auto ? { id: 'ablegen', delay: 95 } : state.flow ? { id: 'sicher', delay: 170 } : null),

    legal(state) {
      if (state.auto || state.flow || state.over) return [];
      const list = moves(state).map((m) => ({ id: idOf(m), card: m.card, zone: m.to === 'f' ? `f${suitOf(m.card)}` : m.to, ...(m.drag ? { drag: true } : {}) }));
      if (runsOut(state)) list.push({ id: 'fertig', label: { de: 'Alles ablegen', en: 'Finish' }, tone: 'gold' });
      if (state.log.length) list.push({ id: 'zurueck', label: { de: 'Zurück', en: 'Undo' }, tone: 'blue', quiet: true, undo: true });
      if (state.log.length) list.push({ id: 'neu', label: { de: 'Von vorn', en: 'Restart' }, tone: 'muted', quiet: true, confirm: { de: 'Alle Karten liegen dann wieder wie am Anfang. Deine Züge zählen weiter.', en: 'All cards go back to where they started. Your moves keep counting.' } });
      list.push({ id: 'aufgeben', label: { de: 'Aufgeben', en: 'Give up' }, tone: 'muted', quiet: true, confirm: { de: 'Die Partie endet und zählt als verloren.', en: 'The game ends and counts as lost.' } });
      return list;
    },

    apply(state, seat, id, ctx) {
      if (id === 'ablegen') carry(state, nextHome(state));
      else if (id === 'sicher') { state.log.at(-1).push(carry(state, nextHome(state, true))); state.flow = !!nextHome(state, true); }
      else if (id === 'zurueck') { ctx.emit({ type: 'sound', name: 'undo' }); undo(state, state.log.pop()); state.moves += 1; state.back += 1; return; } else if (id === 'neu') { lay(state); state.moves += 1; state.back += 1; ctx.emit({ type: 'deal' }); return; } else if (id === 'aufgeben') { state.over = true; return; } else if (id === 'fertig') { state.auto = true; return; } else { state.log.push([carry(state, moves(state).find((m) => idOf(m) === id))]); state.moves += 1; state.flow = state.sicher && !!nextHome(state, true); }
      if (done(state)) { state.won = true; state.over = true; state.log = []; ctx.emit({ type: 'cheer', faces: SUITS.flatMap((s) => state.found[s].slice().reverse().map(kit.face)) }); }
    },

    explain(state, seat, id) {
      if (id === 'aufgeben') return state.sure ? { de: 'hier geht nichts mehr', en: 'nothing works here any more' } : { de: 'für diese Nummer finde ich auch von vorn keinen Weg zum Gewinn', en: 'I see no way to win this deal, not even from the start' };
      if (id === 'fertig') return { de: 'der Rest geht von selbst auf', en: 'the rest plays itself' };
      if (id === 'zurueck') { const k = wayBack(state); return k > 1 ? { de: `nach ${k} Zügen zurück gibt es wieder einen Weg zum Gewinn`, en: `${k} moves back there is a way to win again` } : { de: 'dann gibt es wieder einen Weg zum Gewinn', en: 'then there is a way to win again' }; }
      if (id === 'neu') return { de: 'das ist kürzer, als alles einzeln zurückzunehmen', en: 'that is quicker than undoing move by move' };
      const m = moves(state).find((x) => idOf(x) === id); if (!m) return null;
      const under = m.from[0] === 't' ? state.cols[+m.from[1]][m.i - 1] : null;
      const why = under && goesHome(state, under) ? { de: `, dann kann ${name(under).de} auf die Ablage`, en: `, then the ${name(under).en} can go to its pile` } : m.from[0] === 't' && m.i === 0 ? { de: ', das macht eine Reihe frei', en: ', that clears a column' } : m.from[0] === 'z' && m.to !== 'f' ? { de: ', das macht eine Zelle frei', en: ', that frees a cell' } : { de: '', en: '' };
      const top = m.to[0] === 't' && last(state.cols[+m.to[1]]);
      const where = m.to === 'f' ? { de: 'auf die Ablage', en: 'to its pile' } : m.to[0] === 'z' ? { de: 'in eine freie Zelle', en: 'to a free cell' } : top ? { de: `auf ${name(top).de}`, en: `onto the ${name(top).en}` } : { de: 'in die leere Reihe', en: 'to the empty column' };
      return { de: where.de + why.de, en: where.en + why.en };
    },

    view(state) {
      const s = score(state); const n = 52 - s.home / 10; const max = Math.min(13, room(state, false)); const hole = state.cols.some((c) => !c.length) && !state.won;
      let prompt = { de: n === 1 ? 'Noch eine Karte' : `Noch ${n} Karten`, en: n === 1 ? 'One card to go' : `${n} cards to go` };
      if (state.won) prompt = { de: 'Alles abgelegt!', en: 'All done!' };
      else if (!state.auto && stuck(state)) prompt = state.log.length ? { de: 'Kein Zug mehr möglich. Nimm Züge zurück oder fang von vorn an.', en: 'No moves left. Undo some or restart.' } : { de: 'Kein Zug mehr möglich. Im Menü gibt es eine neue Partie.', en: 'No moves left. The menu has a new game.' };
      const zones = state.cells.map((c, k) => ({ id: `z${k}`, kind: 'stack', at: [k, 0], wide: [k % 2, Math.floor(k / 2)], empty: {}, label: { de: `Zelle ${k + 1}`, en: `Cell ${k + 1}` }, cards: c ? [kit.show(c)] : [] }));
      SUITS.forEach((f, i) => zones.push({ id: `f${f}`, kind: 'stack', home: true, at: [4 + i, 0], wide: [10.25 + (i % 2), Math.floor(i / 2)], empty: { icon: f }, label: { de: 'Ablage', en: 'Pile' }, cards: state.found[f].slice(-2).map((c) => kit.show(c)) }));
      state.cols.forEach((c, k) => zones.push({ id: `t${k}`, kind: 'column', at: [k, 1.14], wide: [2.125 + k, 0], empty: {}, label: { de: `Reihe ${k + 1}`, en: `Column ${k + 1}` }, cards: c.map((id) => kit.show(id)) }));
      return {
        phase: state.over ? 'ende' : 'spiel', board: { cols: 8, wide: 12.25, dock: [10.25, 2], colors: true, why: state.over || state.auto ? {} : reasons(state) }, dealer: null, prompt,
        tip: state.moves < 2 && !state.over ? { de: 'Links sind die freien Zellen, dort parkt je eine Karte. Rechts sammelst du jede Farbe vom Ass bis zum König.', en: 'The free cells on the left each hold one card. On the right you build each suit from ace to king.' } : null,
        seats: [{ cards: 0 }], zones,
        facts: [{ label: { de: 'Punkte', en: 'Points' }, value: String(s.total) }, { label: { de: 'Züge', en: 'Moves' }, value: String(state.moves) }, { label: { de: 'Am Stück', en: 'At once' }, value: hole ? { de: `${max}, ins Leere ${Math.min(13, room(state, true))}`, en: `${max}, to empty ${Math.min(13, room(state, true))}` } : String(max) }, { label: { de: 'Nr.', en: 'No.' }, value: String(state.deal) }],
      };
    },

    result(state) {
      if (!state.over) return null;
      const feats = state.won ? [state.back === 0 && 'glatt', state.size < 4 && 'drei', state.size < 3 && 'zwei'].filter(Boolean) : [];   // besondere Erfolge (paket.json, feats)
      const s = score(state); const laid = s.home / 10; const f = FACTOR[state.size];
      return {
        points: [s.total], winners: state.won ? [0] : [], pay: state.won ? { 4: 30, 3: 40, 2: 50 }[state.size] : 0,
        title: state.won ? { de: `Alle Karten abgelegt in ${state.moves} Zügen`, en: `All cards placed in ${state.moves} moves` } : { de: 'Aufgegeben', en: 'Given up' },
        lines: [
          { label: { de: `${laid} Karten abgelegt`, en: `${laid} cards placed` }, value: String(s.home) },
          ...(state.won ? [{ label: { de: 'Wenige Züge', en: 'Few moves' }, value: `+${s.quick}` }] : []),
          ...(f > 1 ? [{ label: { de: `Nur ${state.size} Zellen`, en: `Only ${state.size} cells` }, value: `× ${String(f).replace('.', ',')}` }] : []),
        ],
        total: String(s.total), ...(feats.length ? { feats: [feats] } : {}),
        notes: state.won || !state.sure ? [] : [{ de: 'Dieses Spiel war lösbar. Beim nächsten Mal klappt es bestimmt.', en: 'This deal could be solved. You will get the next one.' }],
      };
    },

    /** Alles liegt offen, es gibt nichts zu verbergen. */
    determinize: (state) => kit.clone(state),
  };
};
