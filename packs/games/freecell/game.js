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
 *
 * Mit Hausregeln steht im Zustand außerdem art (Spielweise) und rules, darin nur, was vom Üblichen abweicht:
 * suit (in derselben Farbe anlegen), kings (nur Könige in die leere Reihe), runs (Folgen jeder Länge), back (von der
 * Ablage zurückholen), base (Pinguin: mit diesem Wert beginnen die Ablagen). Mit zwei Kartenspielen gibt es acht
 * Ablagen, die zweite je Farbe heißt C2, H2, S2, D2.
 */
export default (kit) => {
  const SUITS = ['C', 'H', 'S', 'D'];
  const RANKS = 'A23456789TJQK';
  const VALUE = Object.fromEntries(RANKS.split('').map((r, i) => [r, i + 1]));
  const suitOf = (id) => id[0];
  const val = (id) => VALUE[id[1]];
  const red = (id) => id[0] === 'H' || id[0] === 'D';
  const last = (list) => list[list.length - 1];
  const R = (state) => state.rules || {};             // ältere Spielstände kennen keine Hausregeln
  const piles = (state) => (state.found.C2 ? [...SUITS, ...SUITS.map((s) => `${s}2`)] : SUITS);
  const total = (state) => (state.found.C2 ? 104 : 52);
  /** Platz in der Reihenfolge der Ablagen, 1 bis 13. Sonst ist das der Wert, beim Pinguin beginnt es mit base. */
  const nth = (state, id) => { const { base } = R(state); return base ? ((val(id) - base + 13) % 13) + 1 : val(id); };
  const onto = (state, id, under) => (R(state).suit ? suitOf(id) === suitOf(under) : red(id) !== red(under)) && nth(state, under) === nth(state, id) + 1;
  /** Ablage, auf die die Karte jetzt gehen kann, oder null. */
  const homeOf = (state, id) => { const s = suitOf(id); const n = nth(state, id) - 1; return state.found[s].length === n ? s : state.found[`${s}2`]?.length === n ? `${s}2` : null; };
  const goesHome = (state, id) => homeOf(state, id) !== null;
  const done = (state) => piles(state).every((s) => state.found[s].length === 13);
  /** Darf die Karte (mit ihrer Folge) in eine leere Reihe? */
  const fills = (state, id) => !R(state).kings || nth(state, id) === 13;

  /* ------------------------------------------------------------ Geben */
  /** Spielweisen mit eigenem Aufbau: Reihen, Zellen, Kartenspiele und feste Regeln. */
  const LAYOUT = {
    freecell: { cols: 8 }, baker: { cols: 8, rules: { suit: true } }, doppelt: { cols: 10, cells: 6, decks: 2 },
    eightoff: { cols: 8, cells: 8, rules: { suit: true, kings: true } }, seahaven: { cols: 10, cells: 4, rules: { suit: true, kings: true } }, pinguin: { cols: 7, cells: 7, rules: { suit: true, kings: true, runs: true } },
  };
  const plan = (state) => LAYOUT[state.art] || LAYOUT.freecell;
  /** Alle Karten in der Reihenfolge, in der sie beim Spiel mit dieser Nummer ausgeteilt werden. */
  function dealOrder(number, decks) {
    let seed = number; const rand = () => { seed = (Math.imul(seed, 214013) + 2531011) & 0x7fffffff; return seed >>> 16; };
    const deck = []; for (let c = 0; c < decks; c++) for (const r of RANKS) for (const s of 'CDHS') deck.push(`${s}${r}.${c}`);
    const out = []; while (deck.length) { const j = rand() % deck.length; out.push(deck[j]); deck[j] = last(deck); deck.pop(); } return out;
  }
  function dealt(number) {
    let seed = number; const rand = () => { seed = (Math.imul(seed, 214013) + 2531011) & 0x7fffffff; return seed >>> 16; };
    const deck = []; for (const r of RANKS) for (const s of 'CDHS') deck.push(`${s}${r}.0`);
    const cols = Array.from({ length: 8 }, () => []);
    for (let n = 0; n < 52; n++) { const j = rand() % deck.length; cols[n % 8].push(deck[j]); deck[j] = last(deck); deck.pop(); }
    return cols;
  }
  function lay(state) {
    const cells = Array(state.size).fill(null); const found = { C: [], H: [], S: [], D: [] };
    if (!state.art || state.art === 'baker') return Object.assign(state, { cols: dealt(state.deal), cells, found, log: [] });
    const { cols: n, decks = 1 } = plan(state); let cards = dealOrder(state.deal, decks); if (decks > 1) for (const s of SUITS) found[`${s}2`] = [];
    if (state.art === 'pinguin') {   // Die erste Karte ist der Schnabel. Die drei anderen mit ihrem Wert liegen gleich auf den Ablagen
      const base = val(cards[0]); state.rules = { ...state.rules, base }; for (const id of cards.slice(1)) if (val(id) === base) found[suitOf(id)].push(id); cards = cards.filter((id, i) => !i || val(id) !== base);
    } else if (decks === 1) cards.splice(n * Math.floor(52 / n)).forEach((id, i) => { cells[i + (state.art === 'seahaven' ? 1 : 0)] = id; });   // was nicht in gleich lange Reihen passt, beginnt in den Zellen
    const cols = Array.from({ length: n }, () => []); cards.forEach((id, i) => cols[i % n].push(id));
    return Object.assign(state, { cols, cells, found, log: [] });
  }

  /* ------------------------------------------------------------- Züge */
  /** Wie viele Karten dürfen zusammen umziehen? Jede freie Zelle eine mehr, jede leere Reihe verdoppelt. */
  function room(state, toEmpty) {
    if (R(state).runs) return 13;
    const free = state.cells.filter((c) => !c).length; if (R(state).kings) return free + 1;   // in leere Reihen darf dann nichts zwischendurch
    const empty = state.cols.filter((c) => !c.length).length - (toEmpty ? 1 : 0);
    return (free + 1) * 2 ** Math.max(0, empty);
  }
  /** Ab welcher Karte liegt die Reihe bis unten richtig (abwechselnd oder in einer Farbe, absteigend)? */
  function runFrom(state, col) { let i = col.length - 1; while (i > 0 && onto(state, col[i], col[i - 1])) i -= 1; return i; }

  /** Alle Züge { from, i, to, card, n }. Je Karte steht der beste Platz zuerst. */
  function moves(state) {
    const out = []; const { cols, cells } = state; const cell = cells.indexOf(null);
    const rows = (id, from, i, n, whole) => {
      const free = [];
      cols.forEach((col, k) => {
        if (`t${k}` === from) return;
        if (col.length) { if (onto(state, id, last(col)) && n <= room(state, false)) out.push({ from, i, to: `t${k}`, card: id, n }); } else if (!whole && fills(state, id) && n <= room(state, true)) free.push({ from, i, to: `t${k}`, card: id, n });
      });
      return free;
    };
    cols.forEach((col, k) => {
      if (!col.length) return; const start = runFrom(state, col);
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
    if (R(state).back) for (const f of piles(state)) { const id = last(state.found[f]); if (!id) continue; const n = out.length; const free = rows(id, `f${f}`, 0, 1, false); out.push(...free); for (let i = n; i < out.length; i++) out[i].drag = true; }   // von der Ablage nur durch Ziehen
    return out;
  }
  const idOf = (m) => `${m.from}.${m.i}>${m.to}`;

  function lift(state, place, n, pile) {
    if (place[0] === 'f') return state.found[place.slice(1) || pile].splice(-n);
    const k = +place[1]; if (place[0] === 't') return state.cols[k].splice(-n);
    const id = state.cells[k]; state.cells[k] = null; return [id];
  }
  function drop(state, place, cards, pile) {
    if (place[0] === 'f') state.found[place.slice(1) || pile].push(...cards);
    else if (place[0] === 't') state.cols[+place[1]].push(...cards); else state.cells[+place[1]] = cards[0];
  }
  /** Führt einen Zug aus und liefert den Eintrag fürs Zurücknehmen. */
  function carry(state, m) { const cards = lift(state, m.from, m.n); const pile = m.to === 'f' ? homeOf(state, cards[0]) : suitOf(cards[0]); drop(state, m.to, cards, pile); return [m.from, m.to, m.n, pile]; }
  function undo(state, list) { for (const [from, to, n, pile] of list.slice().reverse()) drop(state, from, lift(state, to, n, pile), pile); }

  /* ------------------------------------------------------ Von selbst */
  /** Sicher ist eine Karte, die keine andere mehr als Unterlage braucht. */
  const safe = (state, id) => { if (R(state).suit || val(id) <= 2) return true; const [a, b] = red(id) ? ['C', 'S'] : ['H', 'D']; const f = state.found; return val(id) <= Math.min(f[a].length, f[b].length, ...(f.C2 ? [f[`${a}2`].length, f[`${b}2`].length] : [])) + 2; };
  function nextHome(state, onlySafe) {
    const goesHome = (s, id) => homeOf(s, id) !== null && (!onlySafe || safe(s, id));
    for (let k = 0; k < state.cols.length; k++) { const id = last(state.cols[k]); if (id && goesHome(state, id)) return { from: `t${k}`, i: state.cols[k].length - 1, to: 'f', card: id, n: 1 }; }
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
   * (Farbe × 13 + Platz auf der Ablage), eine Stellung ist ein Text. Gesucht wird immer von der
   * Stellung aus weiter, die am aufgeräumtesten aussieht (Bestensuche). Das findet
   * keinen kürzesten Weg, aber fast immer schnell einen.
   */
  let looked = 0;   // angesehene Stellungen seit dem Geben
  function solve(start, budget) {
    const { suit: own, kings, runs } = R(start); const two = !!start.found.C2; const wide = start.cols.length; const all = total(start);
    const NUM = (id) => 'CSHD'.indexOf(id[0]) * 13 + nth(start, id) - 1;   // 0–25 schwarz, 26–51 rot
    const size = start.cells.length; const suit = (c) => (c / 13) | 0; const rk = (c) => c % 13; const isRed = (c) => c > 25;
    const fit = own ? (c, u) => u === c + 1 && rk(u) > 0 : (c, u) => isRed(c) !== isRed(u) && rk(u) === rk(c) + 1;
    /** Ablage für diese Karte oder -1. Mit zwei Kartenspielen sind 4 bis 7 die zweiten. */
    const pile = (s, c) => { const a = suit(c); return s.f[a] === rk(c) ? a : two && s.f[a + 4] === rk(c) ? a + 4 : -1; };
    const homes = (s) => { let n = 0; for (const x of s.f) n += x; return n; };
    const nodes = []; const heap = []; const seen = new Set();
    const push = (x) => { let i = heap.length; heap.push(x); while (i > 0) { const p = (i - 1) >> 1; if (heap[p].h <= x.h) break; heap[i] = heap[p]; i = p; } heap[i] = x; };
    const pop = () => { const top = heap[0]; const x = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1].h < heap[c].h) c += 1; if (heap[c].h >= x.h) break; heap[i] = heap[c]; i = c; } heap[i] = x; } return top; };
    /** Sichere Karten sofort ablegen: Niemand braucht sie mehr als Unterlage. Mit zwei Kartenspielen in derselben Reihenfolge wie nextHome, denn es kann um dieselbe Karte zweimal gehen. */
    const tidy = (s, path) => {
      for (let again = true; again;) {
        again = false;
        const ok = (c) => { if (pile(s, c) < 0) return false; if (own || rk(c) <= 1) return true; const [a, b] = isRed(c) ? [0, 1] : [2, 3]; return rk(c) <= Math.min(s.f[a], s.f[b]) + 1 && (!two || rk(c) <= Math.min(s.f[a + 4], s.f[b + 4]) + 1); };
        for (let k = 0; k < wide; k++) { const col = s.t[k]; if (col.length && ok(col[col.length - 1])) { const c = col[col.length - 1]; s.t[k] = col.slice(0, -1); s.f[pile(s, c)] += 1; path.push([`t${k}`, 'f', 1]); again = true; if (two) k = -1; } }
        for (let k = 0; k < size; k++) { const c = s.z[k]; if (c >= 0 && ok(c)) { s.z[k] = -1; s.f[pile(s, c)] += 1; path.push([`z${k}`, 'f', 1]); again = true; if (two) break; } }
      }
    };
    /** Je kleiner, desto näher am Ziel. Mit zwei Kartenspielen zählt Ordnung mehr als das Ausgraben der nächsten Karte. */
    const [torn, over, dig, soon, togo, busy, full, hollow] = two ? [3, 4, 1, 0.4, 2, 2, 8, 5] : [1.2, 1.6, 1.5, 0.5, 1.1, 1.6, 6, 3.2];
    const rate = (s) => {
      let h = 0; let empty = 0; let used = 0;
      for (let k = 0; k < size; k++) if (s.z[k] >= 0) used += 1;
      for (let k = 0; k < wide; k++) {
        const col = s.t[k]; const n = col.length; if (!n) { empty += 1; continue; }
        let low = 99;
        for (let i = 0; i < n; i++) {
          const c = col[i]; const need = rk(c) - (two && s.f[suit(c) + 4] > s.f[suit(c)] && s.f[suit(c) + 4] <= rk(c) ? s.f[suit(c) + 4] : s.f[suit(c)]);
          if (i && !fit(c, col[i - 1])) h += torn;                      // hier reißt die Folge
          if (rk(c) > low) h += over;                                   // liegt auf einer kleineren Karte
          if (rk(c) < low) low = rk(c);
          if (need === 0) h += (n - 1 - i) * dig; else if (need === 1) h += (n - 1 - i) * soon;
        }
      }
      return h + (all - homes(s)) * togo + used * busy + (used === size && !empty ? full : 0) - empty * hollow;
    };
    const keyOf = (s) => `${two ? [0, 1, 2, 3].map((a) => (s.f[a] < s.f[a + 4] ? s.f[a] * 14 + s.f[a + 4] : s.f[a + 4] * 14 + s.f[a])).join() : s.f.join()}|${s.z.slice().sort((a, b) => a - b).join()}|${s.t.map((c) => String.fromCharCode(48, ...c.map((x) => x + 49))).sort().join('')}`;
    const add = (s, parent, path) => {
      tidy(s, path); const key = keyOf(s); if (seen.has(key)) return; seen.add(key);
      nodes.push({ parent, path }); push({ h: rate(s), s, id: nodes.length - 1 });
    };
    add({ t: start.cols.map((c) => c.map(NUM)), z: start.cells.map((c) => (c ? NUM(c) : -1)), f: ['C', 'S', 'H', 'D', ...(two ? ['C2', 'S2', 'H2', 'D2'] : [])].map((x) => start.found[x].length) }, -1, []);
    let left = budget;
    while (heap.length && left-- > 0) {
      looked += 1;
      const { s, id } = pop();
      if (homes(s) === all) {
        const chain = []; for (let n = id; n >= 0; n = nodes[n].parent) chain.unshift(nodes[n].path); return chain.flat();
      }
      const slot = s.z.indexOf(-1); let free = 0; for (const c of s.z) if (c < 0) free += 1; let empty = 0; let hole = -1; s.t.forEach((c, k) => { if (!c.length) { empty += 1; if (hole < 0) hole = k; } });
      const step = (from, to, n) => {
        const t = s.t.slice(); const z = s.z.slice(); const f = s.f.slice(); let cards;
        if (from[0] === 't') { const col = t[+from[1]]; cards = col.slice(col.length - n); t[+from[1]] = col.slice(0, col.length - n); } else { cards = [z[+from[1]]]; z[+from[1]] = -1; }
        if (to === 'f') f[pile(s, cards[0])] += 1; else if (to[0] === 't') t[+to[1]] = t[+to[1]].concat(cards); else z[+to[1]] = cards[0];
        add({ t, z, f }, id, [[from, to, n]]);
      };
      const most = runs ? 13 : kings ? free + 1 : (free + 1) * 2 ** empty;
      for (let k = 0; k < wide; k++) {
        const col = s.t[k]; const n = col.length; if (!n) continue; const end = col[n - 1];
        if (pile(s, end) >= 0) step(`t${k}`, 'f', 1);
        let run = 1; while (run < n && fit(col[n - run], col[n - run - 1])) run += 1;
        for (let j = 0; j < wide; j++) {
          const to = s.t[j]; if (j === k || !to.length) continue; const u = to[to.length - 1]; const m = rk(u) - rk(end);   // so viele Karten passen genau
          if (m >= 1 && m <= run && m <= most && fit(col[n - m], u)) step(`t${k}`, `t${j}`, m);
        }
        if (hole >= 0 && kings) { if (rk(col[n - run]) === 12 && run <= most && run < n) step(`t${k}`, `t${hole}`, run); } else if (hole >= 0) { const m = runs ? run : Math.min(run, (free + 1) * 2 ** (empty - 1)); if (m < n) { step(`t${k}`, `t${hole}`, m); if (m > 1) step(`t${k}`, `t${hole}`, 1); } }
        if (slot >= 0) step(`t${k}`, `z${slot}`, 1);
      }
      for (let k = 0; k < size; k++) {
        const c = s.z[k]; if (c < 0) continue;
        if (pile(s, c) >= 0) step(`z${k}`, 'f', 1);
        for (let j = 0; j < wide; j++) { const to = s.t[j]; if (to.length && fit(c, to[to.length - 1])) step(`z${k}`, `t${j}`, 1); }
        if (hole >= 0 && (!kings || rk(c) === 12)) step(`z${k}`, `t${hole}`, 1);
      }
    }
    return null;
  }
  /* --------------------------------------------------------- Spiel */
  /** Was es schwerer macht, zählt mehr: [Faktor, Text]. Zellen zählen nur, wo man sie wählen kann. */
  function factors(state) {
    const n = state.size; const out = []; const words = { 1: [2, 'Nur eine Zelle', 'Only one cell'], 2: [1.5, 'Nur 2 Zellen', 'Only 2 cells'], 3: [1.25, 'Nur 3 Zellen', 'Only 3 cells'], 5: [0.9, 'Fünf Zellen', 'Five cells'], 6: [0.8, 'Sechs Zellen', 'Six cells'] }[n];
    if (!plan(state).cells && words) out.push([words[0], { de: words[1], en: words[2] }]);
    if (state.art === 'baker') out.push([1.25, { de: 'In derselben Farbe', en: 'Building in suit' }]);
    if (R(state).kings && !plan(state).rules?.kings) out.push([1.25, { de: 'Leere Reihe nur für Könige', en: 'Empty columns for kings only' }]);
    return out;
  }
  const laidCount = (state) => kit.sum(piles(state), (s) => state.found[s].length);
  /** 10 je abgelegte Karte. Wer gewinnt, bekommt bis zu 500 für wenige Züge dazu, weniger Zellen zählen mehr. */
  function score(state) {
    const home = laidCount(state) * 10; const quick = state.won ? Math.max(0, 500 - (total(state) > 52 ? 1 : 2) * state.moves) : 0;
    return { home, quick, total: Math.round((home + quick) * factors(state).reduce((x, [f]) => x * f, 1)) };
  }
  const name = (id) => kit.cardName(id);
  const stuck = (state) => !moves(state).length;
  const move = (state, m) => { const list = [carry(state, m)]; if (state.sicher) for (let h = nextHome(state, true); h; h = nextHome(state, true)) list.push(carry(state, h)); return list; };

  /** Wie viele Züge muss man zurück, bis es wieder einen Weg zum Gewinn gibt? null: von keiner Stelle aus gefunden. */
  let memo = null;
  function wayBack(state) {
    const key = JSON.stringify([state.cols, state.cells, state.log.length]); if (memo?.key === key) return memo.k;
    const at = (k) => { const s = kit.clone(state); for (let i = 0; i < k; i++) undo(s, s.log.pop()); return !!solve(s, total(state) > 52 ? 2000 : 2500); };
    let lo = 0; let hi = state.log.length;   // Wer später gewinnen kann, konnte es vorher auch: halbieren genügt
    if (!state.sure && !at(hi)) lo = hi = null; else while (lo < hi) { const mid = (lo + hi) >> 1; if (at(mid)) hi = mid; else lo = mid + 1; }
    memo = { key, k: hi }; return hi;
  }

  /** Welcher Wert darf in eine leere Reihe, wenn nicht jeder darf? Beim Pinguin ist es der unter dem Schnabel. */
  const RANK = (n) => kit.RANK_NAMES[RANKS[n - 1]]; const letter = (n) => (n === 10 ? '10' : { 1: 'A', 11: { de: 'B', en: 'J' }, 12: { de: 'D', en: 'Q' }, 13: 'K' }[n] || String(n));
  const leadRank = (state) => ((R(state).base || 1) + 11) % 13 + 1;
  const lead = (state) => { const n = leadRank(state); const r = RANK(n); return { de: n === 13 ? 'ein König' : n === 11 ? 'ein Bube' : n === 1 ? 'ein Ass' : `eine ${r.de}`, en: `${n === 1 || n === 8 ? 'an' : 'a'} ${r.en.toLowerCase()}` }; };
  /** Warum geht diese Karte gerade nicht? Für alle, die man antippen, aber nicht bewegen kann. */
  function reasons(state) {
    const can = new Set(moves(state).map((m) => m.card)); const why = {}; const hole = state.cols.some((c) => !c.length); const { suit, kings } = R(state);
    state.cols.forEach((col) => {
      const start = runFrom(state, col);
      col.forEach((id, i) => {
        if (can.has(id)) return; const n = col.length - i;
        if (i < start) { why[id] = suit ? { de: 'Am Stück geht nur eine Folge, die in derselben Farbe absteigt', en: 'Only a run that goes down in one suit moves as one' } : { de: 'Am Stück geht nur eine Folge, die abwechselnd rot und schwarz absteigt', en: 'Only a run that goes down in alternating colours moves as one' }; return; }
        const goal = state.cols.some((c) => c.length && onto(state, id, last(c))); const max = goal ? room(state, false) : room(state, true);
        if ((goal || (hole && i > 0 && fills(state, id))) && n > max) why[id] = { de: `Das sind ${n} Karten, Platz ist nur für ${max}`, en: `That is ${n} cards, but there is only room for ${max}` };
        else if (hole && kings && !goal && n === 1 && !fills(state, id)) why[id] = { de: `Alle Zellen sind voll, und in die leere Reihe darf nur ${lead(state).de}`, en: `All cells are full, and only ${lead(state).en} may fill the empty column` };
        else why[id] = n > 1 ? { de: 'Dafür passt gerade keine Reihe', en: 'No column fits that right now' } : { de: 'Keine Reihe passt, und alle Zellen sind voll', en: 'No column fits, and all cells are full' };
      });
    });
    return why;
  }

  /** Das übliche FreeCell mit zwei bis vier Zellen. Dort heißt „kein Weg gefunden“ nur, dass jemand die Nummer selbst gewählt hat. */
  const plainDeal = (state) => !state.art && !state.rules && state.size > 1 && state.size < 5;

  return {
    /* Für ai.js und Tests: die KI rechnet mit denselben Regeln. */
    solve, dealt, moves, idOf,
    wayBack,
    /** Stellung nach einem Zug, dazu wie viele Karten danach von selbst abgelegt wurden. */
    after(state, m) { const s = kit.clone(state); return { home: move(s, m).length - 1, state: s }; },

    setup(ctx) {
      const { art, zellen, nummer, sicher, leer, folgen, zurueck } = ctx.options; const set = LAYOUT[art] || LAYOUT.freecell; const size = set.cells || zellen;
      const rules = { ...set.rules, ...(leer === 'koenig' && { kings: true }), ...(folgen && { runs: true }), ...(zurueck && { back: true }) };
      const state = { size, deal: nummer, moves: 0, won: false, over: false, auto: false, flow: false, sicher, sure: false, back: 0, ...(art !== 'freecell' && { art }), ...(Object.keys(rules).length && { rules }) };
      if (nummer > 0) state.sure = !!solve(lay(state), 20000);
      // Beim üblichen FreeCell genügen ein paar Versuche. Mit einer Zelle geht kaum eine von zwanzig Verteilungen auf, da wird länger gesucht
      const usual = plainDeal(state); looked = 0; for (let n = 0; (usual ? n < 40 : looked < 15e4) && !nummer && !state.sure; n++) { state.deal = 1 + ctx.rng.int(999999); state.sure = !!solve(lay(state), usual ? 5000 : total(state) > 52 ? 2000 : 3000); }
      ctx.emit({ type: 'deal' });
      return lay(state);
    },

    turn: (state) => (state.auto || state.flow ? null : 0),
    auto: (state) => (state.over ? null : state.auto ? { id: 'ablegen', delay: 95 } : state.flow ? { id: 'sicher', delay: 170 } : null),

    legal(state) {
      if (state.auto || state.flow || state.over) return [];
      const list = moves(state).map((m) => ({ id: idOf(m), card: m.card, zone: m.to === 'f' ? `f${homeOf(state, m.card)}` : m.to, ...(m.drag ? { drag: true } : {}) }));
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
      if (done(state)) { state.won = true; state.over = true; state.log = []; ctx.emit({ type: 'cheer', faces: piles(state).flatMap((s) => state.found[s].slice().reverse().map(kit.face)) }); }
    },

    explain(state, seat, id) {
      if (id === 'aufgeben') return state.sure ? { de: 'hier geht nichts mehr', en: 'nothing works here any more' } : { de: 'für diese Nummer finde ich auch von vorn keinen Weg zum Gewinn', en: 'I see no way to win this deal, not even from the start' };
      if (id === 'fertig') return { de: 'der Rest geht von selbst auf', en: 'the rest plays itself' };
      if (id === 'zurueck') { const k = wayBack(state); return k > 1 ? { de: `nach ${k} Zügen zurück gibt es wieder einen Weg zum Gewinn`, en: `${k} moves back there is a way to win again` } : { de: 'dann gibt es wieder einen Weg zum Gewinn', en: 'then there is a way to win again' }; }
      if (id === 'neu') return { de: 'das ist kürzer, als alles einzeln zurückzunehmen', en: 'that is quicker than undoing move by move' };
      const m = moves(state).find((x) => idOf(x) === id); if (!m) return null;
      if (m.from[0] === 'f') return { de: 'von der Ablage zurück in die Reihen', en: 'from its pile back to the columns' };
      const under = m.from[0] === 't' ? state.cols[+m.from[1]][m.i - 1] : null;
      const why = under && goesHome(state, under) ? { de: `, dann kann ${name(under).de} auf die Ablage`, en: `, then the ${name(under).en} can go to its pile` } : m.from[0] === 't' && m.i === 0 ? { de: ', das macht eine Reihe frei', en: ', that clears a column' } : m.from[0] === 'z' && m.to !== 'f' ? { de: ', das macht eine Zelle frei', en: ', that frees a cell' } : { de: '', en: '' };
      const top = m.to[0] === 't' && last(state.cols[+m.to[1]]);
      const where = m.to === 'f' ? { de: 'auf die Ablage', en: 'to its pile' } : m.to[0] === 'z' ? { de: 'in eine freie Zelle', en: 'to a free cell' } : top ? { de: `auf ${name(top).de}`, en: `onto the ${name(top).en}` } : { de: 'in die leere Reihe', en: 'to the empty column' };
      return { de: where.de + why.de, en: where.en + why.en };
    },

    view(state) {
      const s = score(state); const left = total(state) - laidCount(state); const max = Math.min(13, room(state, false)); const { suit, kings, runs, base } = R(state); const hole = state.cols.some((c) => !c.length) && !state.won;
      let prompt = { de: left === 1 ? 'Noch eine Karte' : `Noch ${left} Karten`, en: left === 1 ? 'One card to go' : `${left} cards to go` };
      if (state.won) prompt = { de: 'Alles abgelegt!', en: 'All done!' };
      else if (!state.auto && stuck(state)) prompt = state.log.length ? { de: 'Kein Zug mehr möglich. Nimm Züge zurück oder fang von vorn an.', en: 'No moves left. Undo some or restart.' } : { de: 'Kein Zug mehr möglich. Im Menü gibt es eine neue Partie.', en: 'No moves left. The menu has a new game.' };
      // Zellen und Ablagen stehen nebeneinander über den Reihen. Reicht die Breite nicht, liegen die Ablagen in einer eigenen Zeile
      const n = state.cols.length; const all = piles(state); const both = state.size + all.length > n; const row = both ? 1.06 : 0; const far = 2.25 + n; const across = all.length > 4 ? 4 : 2; const spare = n > 8 && across < 4 ? 0.4 : 0;   // etwas mehr Platz für die Knöpfe
      const zones = state.cells.map((c, k) => ({ id: `z${k}`, kind: 'stack', at: [k + (both ? (n - state.size) / 2 : 0), row], wide: [k % 2, Math.floor(k / 2)], empty: {}, label: { de: `Zelle ${k + 1}`, en: `Cell ${k + 1}` }, cards: c ? [kit.show(c)] : [] }));
      all.forEach((f, i) => zones.push({ id: `f${f}`, kind: 'stack', home: true, at: [both ? (n - all.length) / 2 + i : n - 4 + i, 0], wide: [far + (i % across), Math.floor(i / across)], empty: { icon: f[0] }, label: { de: 'Ablage', en: 'Pile' }, cards: state.found[f].slice(-2).map((c) => kit.show(c)) }));
      state.cols.forEach((c, k) => zones.push({ id: `t${k}`, kind: 'column', at: [k, 1.14 + row], wide: [2.125 + k, 0], empty: kings ? { text: letter(leadRank(state)) } : {}, label: { de: `Reihe ${k + 1}`, en: `Column ${k + 1}` }, cards: c.map((id) => kit.show(id)) }));
      const tip = base ? { de: `Die Ablagen beginnen hier mit ${RANK(base).de}, nach dem König kommt das Ass. In den Reihen legst du in derselben Farbe abwärts an.`, en: `The piles start with the ${RANK(base).en.toLowerCase()} here, and the ace follows the king. In the columns you build down in the same suit.` }
        : suit ? { de: 'Angelegt wird hier nur in derselben Farbe: die Herz-7 auf die Herz-8. In den Zellen parkt je eine Karte.', en: 'Here you only build in the same suit: the 7 of hearts on the 8 of hearts. Each cell holds one card.' }
          : { de: `Links sind die freien Zellen, dort parkt je eine Karte. Rechts sammelst du jede Farbe vom Ass bis zum König.`, en: 'The free cells on the left each hold one card. On the right you build each suit from ace to king.' };
      const doubt = !state.sure && !plainDeal(state) && { de: 'Für dieses Spiel ist kein sicherer Weg bekannt. Vielleicht geht es nicht auf.', en: 'No sure way to win is known for this deal. It may not work out.' };
      return {
        phase: state.over ? 'ende' : 'spiel', board: { cols: n, wide: far + across + spare, dock: [far, across + spare], colors: !suit, why: state.over || state.auto ? {} : reasons(state) }, dealer: null, prompt,
        tip: state.moves < 2 && !state.over ? doubt || tip : null,
        seats: [{ cards: 0 }], zones,
        facts: [{ label: { de: 'Punkte', en: 'Points' }, value: String(s.total) }, { label: { de: 'Züge', en: 'Moves' }, value: String(state.moves) }, ...(runs ? [] : [{ label: { de: 'Am Stück', en: 'At once' }, value: hole && !kings ? { de: `${max}, ins Leere ${Math.min(13, room(state, true))}`, en: `${max}, to empty ${Math.min(13, room(state, true))}` } : String(max) }]), { label: { de: 'Nr.', en: 'Game no.' }, value: String(state.deal) }],
      };
    },

    result(state) {
      if (!state.over) return null;
      const feats = state.won ? [state.back === 0 && 'glatt', state.size < 4 && 'drei', state.size < 3 && 'zwei', state.moves <= 60 && 'flink', state.art && 'fremd'].filter(Boolean) : [];   // besondere Erfolge (paket.json, feats)
      const s = score(state); const laid = laidCount(state); const pay = { 6: 20, 5: 25, 3: 40, 2: 50, 1: 60 }[plan(state).cells ? 4 : state.size] || (state.art === 'doppelt' ? 50 : 30);
      return {
        points: [s.total], winners: state.won ? [0] : [], pay: state.won ? pay + (state.art === 'baker' ? 10 : 0) : 0,
        title: state.won ? { de: `Alle Karten abgelegt in ${state.moves} Zügen`, en: `All cards placed in ${state.moves} moves` } : { de: 'Aufgegeben', en: 'Given up' },
        lines: [
          { label: { de: `${laid} Karten abgelegt`, en: `${laid} cards placed` }, value: String(s.home) },
          ...(state.won ? [{ label: { de: 'Wenige Züge', en: 'Few moves' }, value: `+${s.quick}` }] : []),
          ...factors(state).map(([f, label]) => ({ label, value: `× ${String(f).replace('.', ',')}` })),
        ],
        total: String(s.total), ...(feats.length ? { feats: [feats] } : {}),
        notes: state.won || !state.sure ? [] : [{ de: 'Dieses Spiel war lösbar. Beim nächsten Mal klappt es bestimmt.', en: 'This deal could be solved. You will get the next one.' }],
      };
    },

    /** Alles liegt offen, es gibt nichts zu verbergen. */
    determinize: (state) => kit.clone(state),
  };
};
