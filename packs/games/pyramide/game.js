/*
 * Pyramide. Ein Spieler nimmt immer zwei freie Karten weg, die zusammen 13 ergeben.
 *
 * Zustand: pyr[0..27] = Karte oder null, Reihe für Reihe von der Spitze an. talon = alle
 * Karten aus Stapel und offenem Stapel, die ersten pos davon liegen offen (wie bei Solitär).
 * unseen = so viele Karten hinten im Stapel hat noch niemand gesehen. gone = weggenommene Karten. Orte: 'p5' Platz in der Pyramide, 'w' oberste offene Karte.
 *
 * Mit Hausregeln: rules nennt nur, was vom Üblichen abweicht: lid (Karte und Deckel zusammen), park (freie Zelle, Ort 'z',
 * die Karte darin steht in cell), next (die nächste Karte des Stapels ist auch offen, Ort 's'), all (alles muss weg),
 * draw (drei Karten auf einmal aufdecken). passes 0 heißt beliebig oft. side = acht offene Dreierreihen statt eines
 * Stapels (Giza), Orte 'g0' bis 'g7'. Die Zahl der Reihen ergibt sich aus der Länge von pyr.
 */
export default (kit) => {
  const VALUE = Object.fromEntries('A23456789TJQK'.split('').map((r, i) => [r, i + 1]));
  const val = (id) => VALUE[id[1]];
  /** Aufbau je Reihenzahl: Reihe jedes Platzes, was direkt auf ihm liegt (COVER), alles darüber (ABOVE, bei bis zu sieben Reihen auch als Bitmaske in ABOVE_BITS). */
  const GEO = {};
  function geo(size) {
    if (GEO[size]) return GEO[size];
    const ROW = []; for (let r = 0; ROW.length < size; r++) for (let i = 0; i <= r; i++) ROW.push(r); const rows = ROW[size - 1] + 1;
    const COVER = ROW.map((r, k) => (r < rows - 1 ? [k + r + 1, k + r + 2] : [])); const ABOVE = ROW.map(() => new Set()); const BITS = Array(size).fill(0);
    for (let k = size - 1; k >= 0; k--) for (const c of COVER[k]) { ABOVE[k].add(c); for (const x of ABOVE[c]) ABOVE[k].add(x); BITS[k] |= (1 << c) | BITS[c]; }
    GEO[size] = { ROW, COVER, ABOVE, BITS, rows }; return GEO[size];
  }
  const G = (state) => geo(state.pyr.length);
  const col = (state, k) => { const r = G(state).ROW[k]; return k - (r * (r + 1)) / 2; };
  const R = (state) => state.rules || {};             // ältere Spielstände kennen keine Hausregeln

  const free = (state, k) => state.pyr[k] !== null && G(state).COVER[k].every((c) => state.pyr[c] === null);
  const top = (state) => (state.pos > 0 ? state.talon[state.pos - 1] : null);
  const left = (state) => state.pyr.filter(Boolean).length;
  const canDeal = (state) => state.pos < state.talon.length || (state.talon.length > 0 && (!state.passes || state.pass < state.passes));
  const nextUp = (state) => (R(state).next && state.pos < state.talon.length ? state.talon[state.pos] : null);
  /** Was außer der Pyramide noch da ist: Stapel, Giza-Reihen, Zelle. */
  const rest = (state) => [...state.talon, ...(state.side || []).flat(), ...(state.cell ? [state.cell] : [])];
  /** Hat man gewonnen? In der Zelle darf dann auch nichts mehr warten. */
  const cleared = (state) => !left(state) && !state.cell && (!R(state).all || !rest(state).length);

  /** Alle Paare und Könige als [ort, ort2 oder null]. */
  function opened(state) {
    const open = state.pyr.map((_, k) => k).filter((k) => free(state, k)).map((k) => [`p${k}`, state.pyr[k]]);
    const t = top(state); if (t) open.push(['w', t]); const s = nextUp(state); if (s) open.push(['s', s]);
    (state.side || []).forEach((c, k) => { if (c.length) open.push([`g${k}`, c[c.length - 1]]); }); if (state.cell) open.push(['z', state.cell]);
    return open;
  }
  function pairs(state) {
    const open = opened(state);
    const out = []; if (R(state).lid) state.pyr.forEach((id, k) => {   // Karte und Deckel: Nur noch diese eine Karte liegt auf ihr
      if (!id) return; const lids = G(state).COVER[k].filter((c) => state.pyr[c]); if (lids.length === 1 && free(state, lids[0]) && val(id) + val(state.pyr[lids[0]]) === 13) out.push([`p${lids[0]}`, `p${k}`]);
    });
    open.forEach(([a, x], i) => { if (val(x) === 13) out.push([a, null]); for (const [c, y] of open.slice(i + 1)) if (val(x) + val(y) === 13) out.push([a, c]); });
    return out;
  }
  /** Karten, die in die freie Zelle dürfen. Ein König hat dort nichts verloren. */
  const parks = (state) => (R(state).park && !state.cell ? opened(state).filter(([, id]) => val(id) !== 13).map(([p]) => `${p}>z`) : []);
  const at = (state, place) => (place === 'w' ? top(state) : place === 's' ? nextUp(state) : place === 'z' ? state.cell : place[0] === 'g' ? state.side[+place[1]].at(-1) : state.pyr[+place.slice(1)]);
  /** Nimmt eine Karte von ihrem Ort weg oder legt sie zurück. */
  function lift(state, p) {
    const id = at(state, p); if (p === 'w') { state.talon.splice(state.pos - 1, 1); state.pos -= 1; } else if (p === 's') state.talon.splice(state.pos, 1); else if (p === 'z') state.cell = null; else if (p[0] === 'g') state.side[+p[1]].pop(); else state.pyr[+p.slice(1)] = null;
    return id;
  }
  function put(state, p, id) { if (p === 'w') { state.talon.splice(state.pos, 0, id); state.pos += 1; } else if (p === 's') state.talon.splice(state.pos, 0, id); else if (p === 'z') state.cell = id; else if (p[0] === 'g') state.side[+p[1]].push(id); else state.pyr[+p.slice(1)] = id; }
  /** Was jetzt offen liegt, hat man gesehen. */
  const look = (state) => { state.unseen = Math.min(state.unseen, Math.max(0, state.talon.length - state.pos - (R(state).next ? 1 : 0))); };

  function take(state, places) {
    const entry = []; const list = places.filter(Boolean); const ids = list.map((p) => at(state, p)); if (list[1] === 's') { list.reverse(); ids.reverse(); }   // erst die nächste, dann die offene, sonst verrutscht der Platz
    list.forEach((p, i) => { lift(state, p); entry.push([p, ids[i]]); state.gone.push(ids[i]); }); look(state);
    return entry;
  }
  /** Parkt eine Karte in der freien Zelle. */
  function park(state, p) { const id = lift(state, p); state.cell = id; look(state); return ['c', p, id]; }
  /** Aufdecken oder, wenn der Stapel leer ist, den nächsten Durchgang beginnen. */
  function deal(state) {
    const old = state.pos;
    if (old < state.talon.length) { state.pos = Math.min(state.talon.length, old + (R(state).draw || 1)); look(state); return ['d', old, 0]; }
    state.pos = 0; state.pass += 1; return ['d', old, 1];
  }
  function undo(state, entry) {
    if (entry[0] === 'd') { [, state.pos] = entry; state.pass -= entry[2]; return; }
    if (entry[0] === 'c') { state.cell = null; put(state, entry[1], entry[2]); return; }
    for (const [p, id] of entry.slice().reverse()) { state.gone.pop(); put(state, p, id); }
  }

  /**
   * Kann die Pyramide noch ganz weg? Nein, wenn eine Karte keinen Partner mehr hat: Alle vier sind
   * weg oder liegen so, dass einer den anderen festhält. Das sieht man mit bloßem Auge.
   */
  function hopeless(state) {
    const spare = {}; for (const id of rest(state)) spare[val(id)] = true; const { ABOVE, COVER } = G(state); const { lid, park: cell } = R(state); if (cell) return state.pyr.some((id) => id && val(id) !== 13 && !spare[13 - val(id)] && !state.pyr.some((y) => y && val(y) === 13 - val(id)));   // mit der Zelle hält keine Karte eine andere fest
    return state.pyr.some((id, k) => id && val(id) !== 13 && !spare[13 - val(id)] && !state.pyr.some((y, j) => y && val(y) === 13 - val(id) && ((!ABOVE[k].has(j) && !ABOVE[j].has(k)) || (lid && (COVER[k].includes(j) || COVER[j].includes(k))))));
  }

  /* ----------------------------------------------------------- Löser */
  /**
   * Sucht mit Kenntnis aller Karten einen Weg, die Pyramide abzuräumen, und liefert die Schritte
   * ([ort, ort2] oder 'geben'). null heißt: in budget Stellungen nichts gefunden.
   */
  function solve(state, budget) {
    if (state.rules || !state.passes || state.side || state.pyr.length !== 28) return search(state, budget);
    const { COVER, BITS: ABOVE } = G(state); const P = state.pyr.map((id) => (id ? val(id) : 0)); const T = state.talon.map(val); const n = T.length;
    let start = 0; P.forEach((v, k) => { if (v) start |= 1 << k; });
    const mate = P.map((v, k) => P.map((w, j) => (v && w && v + w === 13 && !(ABOVE[k] & (1 << j)) && !(ABOVE[j] & (1 << k)) ? 1 << j : 0)).reduce((a, x) => a | x, 0));
    const spare = P.map((v) => T.reduce((a, t, i) => (v && v + t === 13 ? a | (1 << i) : a), 0));
    const dead = (p, t) => { for (let k = 0; k < 28; k++) if (p & (1 << k) && P[k] !== 13 && !(mate[k] & p) && !(spare[k] & t)) return true; return false; };
    const bits = (x) => { let c = 0; while (x) { x &= x - 1; c += 1; } return c; };
    // Fächer nach Güte: wenige Karten in der Pyramide und wenig Blättern zuerst
    const heaps = Array.from({ length: 400 }, () => []); const nodes = []; const seen = new Set();
    const add = (p, t, pos, pass, parent, step, cost) => {
      const key = `${p}.${t}.${pos}.${pass}`; if (seen.has(key)) return; seen.add(key); if (dead(p, t)) return;
      nodes.push([p, t, pos, pass, parent, step, cost]); heaps[Math.min(399, bits(p) * 8 + pass * 14 + (cost >> 1))].push(nodes.length - 1);
    };
    add(start, n ? (1 << n) - 1 : 0, state.pos, state.pass, -1, null, 0);
    for (let left0 = budget; left0 > 0; left0--) {
      const heap = heaps.find((h) => h.length); if (!heap) return null; const id = heap.pop(); const [p, t, pos, pass, , , cost] = nodes[id];
      if (!p) { const path = []; for (let i = id; nodes[i][4] >= 0; [, , , , i] = nodes[i]) path.unshift(nodes[i][5]); return path; }
      const open = []; for (let k = 27; k >= 0; k--) if (p & (1 << k) && !COVER[k].some((c) => p & (1 << c))) open.push(k);
      const king = open.find((k) => P[k] === 13); if (king !== undefined) { add(p & ~(1 << king), t, pos, pass, id, [`p${king}`, null], cost); continue; }   // ein freier König darf immer weg
      let w = pos - 1; while (w >= 0 && !(t & (1 << w))) w -= 1;
      open.forEach((a, i) => { for (const c of open.slice(i + 1)) if (P[a] + P[c] === 13) add(p & ~(1 << a) & ~(1 << c), t, pos, pass, id, [`p${c}`, `p${a}`], cost); if (w >= 0 && P[a] + T[w] === 13) add(p & ~(1 << a), t & ~(1 << w), pos, pass, id, [`p${a}`, 'w'], cost); });
      if (w >= 0 && T[w] === 13) add(p, t & ~(1 << w), pos, pass, id, ['w', null], cost);
      let next = pos; while (next < n && !(t & (1 << next))) next += 1;
      if (next < n) add(p, t, next + 1, pass, id, 'geben', cost + 1); else if (t && pass < state.passes) add(p, t, 0, pass + 1, id, 'geben', cost + 1);
    }
    return null;
  }

  /**
   * Derselbe Löser für alle Hausregeln. Pyramide und Stapel sind hier Mengen in einer Zahl (Platz k zählt 2 hoch k), denn bei fünf
   * oder acht Reihen reichen 32 Bit nicht. Beim Giza sind die acht Dreierreihen der Stapel. Schritte wie oben, dazu 'p5>z' fürs Parken.
   */
  const POW = Array.from({ length: 53 }, (_, k) => 2 ** k); const has = (set, k) => Math.floor(set / POW[k]) % 2 === 1;
  let looked = 0;   // angesehene Stellungen seit dem Geben
  function search(state, budget) {
    const { COVER, ABOVE } = G(state); const { lid, park: cells, next: two, all, draw = 1 } = R(state); const { passes } = state; const giza = !!state.side; const size = state.pyr.length;
    const P = state.pyr.map((id) => (id ? val(id) : 0)); const T = []; const home = []; if (giza) state.side.forEach((c, k) => c.forEach((id) => { T.push(val(id)); home.push(k); })); else for (const id of state.talon) T.push(val(id)); const n = T.length;
    let start = 0; let count = 0; P.forEach((v, k) => { if (v) { start += POW[k]; count += 1; } });
    // Partner je Karte: in der Pyramide (hält keiner den anderen fest) und im Stapel
    const mate = P.map((v, k) => (v && v !== 13 ? P.map((w, j) => j).filter((j) => P[j] && v + P[j] === 13 && (cells || (!ABOVE[k].has(j) && !ABOVE[j].has(k)) || (lid && (COVER[k].includes(j) || COVER[j].includes(k))))) : []));
    const spare = P.map((v) => (v && v !== 13 ? T.map((_, i) => i).filter((i) => v + T[i] === 13) : []));
    const dead = (p, t, z) => {
      for (let k = 0; k < size; k++) if (P[k] && P[k] !== 13 && has(p, k) && z + P[k] !== 13 && !mate[k].some((j) => has(p, j)) && !spare[k].some((i) => has(t, i))) return true;
      if (all && !two && !cells && !giza) {   // Karten im Stapel finden dann nur in der Pyramide einen Partner
        const need = Array(14).fill(0); for (let i = 0; i < n; i++) if (has(t, i)) need[T[i]] += 1; for (let k = 0; k < size; k++) if (P[k] && has(p, k)) need[13 - P[k]] -= 1; for (let v = 1; v < 13; v++) if (need[v] > 0) return true;
      }
      return false;
    };
    const heaps = Array.from({ length: 900 }, () => []); const nodes = []; const seen = new Set(); let low = 0;
    const add = (p, t, pos, pass, z, np, nt, parent, step, cost) => {
      const key = `${p}.${t}.${pos}.${passes ? pass : 0}.${z}`; if (seen.has(key)) return; seen.add(key); if (dead(p, t, z)) return;
      const h = Math.min(899, np * 8 + pass * (passes ? 14 : 5) + (cost >> 1) + (z ? 5 : 0) + (all ? nt * 6 : 0)); nodes.push([p, t, pos, pass, z, np, nt, parent, step, cost]); heaps[h].push(nodes.length - 1); if (h < low) low = h;
    };
    let full = 0; for (let i = 0; i < n; i++) full += POW[i];
    add(start, full, state.pos, state.pass, state.cell ? val(state.cell) : 0, count, n, -1, null, 0);
    for (let more = budget; more > 0; more--) {
      looked += 1;
      while (low < 900 && !heaps[low].length) low += 1; if (low === 900) return null; const id = heaps[low].pop(); const [p, t, pos, pass, z, np, nt, , , cost] = nodes[id];
      if (!np && !z && (!all || !nt)) { const path = []; for (let i = id; nodes[i][7] >= 0; [, , , , , , , i] = nodes[i]) path.unshift(nodes[i][8]); return path; }
      // Alles Offene als [Ort, Wert, Platz]: Pyramide, dann Stapel oder Giza-Reihen, dann die Zelle
      const open = []; for (let k = size - 1; k >= 0; k--) if (P[k] && has(p, k) && !COVER[k].some((c) => has(p, c))) open.push([`p${k}`, P[k], k]);
      const lids = lid ? P.map((_, k) => k).filter((k) => P[k] && has(p, k)).map((k) => [k, COVER[k].filter((c) => has(p, c))]).filter(([k, c]) => c.length === 1 && P[k] + P[c[0]] === 13 && open.some(([, , x]) => x === c[0])) : [];
      if (giza) for (let i = n - 1, last = -1; i >= 0; i--) { if (has(t, i) && home[i] !== last) { open.push([`g${home[i]}`, T[i], i]); last = home[i]; } } else {
        let w = pos - 1; while (w >= 0 && !has(t, w)) w -= 1; if (w >= 0) open.push(['w', T[w], w]);
        if (two) { let s = pos; while (s < n && !has(t, s)) s += 1; if (s < n) open.push(['s', T[s], s]); }
      }
      if (z) open.push(['z', z, 0]);
      const without = ([place, , k], q) => (place === 'z' ? { ...q, z: 0 } : place[0] === 'p' ? { ...q, p: q.p - POW[k], np: q.np - 1 } : { ...q, t: q.t - POW[k], nt: q.nt - 1 });
      const here = { p, t, z, np, nt }; const go = (q, step, extra = 0) => add(q.p, q.t, pos, pass, q.z, q.np, q.nt, id, step, cost + extra);
      const king = open.find(([place, v]) => v === 13 && place !== 'w' && place !== 's'); if (king) { go(without(king, here), [king[0], null]); continue; }   // ein freier König darf immer weg
      for (let i = 0; i < open.length; i++) {
        const a = open[i]; if (a[1] === 13) go(without(a, here), [a[0], null]);
        for (let j = i + 1; j < open.length; j++) if (a[1] + open[j][1] === 13) go(without(open[j], without(a, here)), open[j][0][0] === 'p' ? [open[j][0], a[0]] : [a[0], open[j][0]]);
        if (cells && !z && a[1] !== 13) { const q = without(a, here); go({ ...q, z: a[1] }, `${a[0]}>z`, 4); }
      }
      for (const [k, [c]] of lids) go({ ...here, p: p - POW[k] - POW[c], np: np - 2 }, [`p${c}`, `p${k}`]);
      if (giza) continue;
      let to = pos; let got = 0; while (to < n && got < draw) { if (has(t, to)) got += 1; to += 1; } if (got) add(p, t, to, pass, z, np, nt, id, 'geben', cost + 1); else if (nt && (!passes ? pass < 40 : pass < passes)) add(p, t, 0, pass + 1, z, np, nt, id, 'geben', cost + 1);
    }
    return null;
  }

  /* --------------------------------------------------------- Spiel */
  function lay(state, cards) {
    const size = state.rows ? (state.rows * (state.rows + 1)) / 2 : 28; const after = cards.slice(size);
    Object.assign(state, { pyr: cards.slice(0, size), talon: state.giza ? [] : after, pos: 0, pass: 1, gone: [], log: [], unseen: state.giza ? 0 : state.unseen ?? after.length - (R(state).next ? 1 : 0) });
    if (state.giza) state.side = Array.from({ length: 8 }, (_, k) => after.slice(k * 3, k * 3 + 3)); if (R(state).park) state.cell = null;
    return state;
  }
  /** Was es schwerer oder leichter macht: [Faktor, Text]. */
  function factors(state) {
    const out = []; const { passes } = state; const { all } = R(state);
    if (!state.side && passes !== 3) out.push(passes ? passes === 1 ? [1.5, { de: 'Nur ein Durchgang', en: 'Only one pass' }] : [1.25, { de: 'Nur zwei Durchgänge', en: 'Only two passes' }] : [0.75, { de: 'Beliebig viele Durchgänge', en: 'As many passes as you like' }]);
    if (all) out.push([1.5, { de: 'Alles muss weg', en: 'Everything must go' }]);
    return out;
  }
  /** So viele Karten zählen: die der Pyramide, oder alle, wenn alles weg muss. */
  const taken = (state) => (R(state).all ? state.gone.length : state.pyr.length - left(state));
  /** 10 je Karte aus der Pyramide, beim Gewinn bis zu 500 für wenige Züge. Weniger Durchgänge zählen mehr. */
  function score(state) {
    const stones = taken(state) * 10; const quick = state.won ? Math.max(0, 500 - 4 * state.moves) : 0;
    return { stones, quick, total: Math.round((stones + quick) * factors(state).reduce((x, [f]) => x * f, 1)) };
  }
  const knowsStock = (state) => !state.unseen;

  /** Wie viele Züge muss man zurück, bis es wieder einen Weg gibt? null: Auch von vorn geht es nicht auf. */
  let memo = null;
  function wayBack(state) {
    const key = JSON.stringify([state.pyr, state.talon, state.side, state.cell, state.pos, state.pass, state.log.length]); if (memo?.key === key) return memo.k;
    const at = (k) => { const s = kit.clone(state); for (let i = 0; i < k; i++) undo(s, s.log.pop()); return !!solve(s, 8000); };
    let lo = 0; let hi = state.log.length;   // Wer später gewinnen kann, konnte es vorher auch: halbieren genügt
    if (!state.sure && !at(hi)) hi = null; else while (lo < hi) { const mid = (lo + hi) >> 1; if (at(mid)) hi = mid; else lo = mid + 1; }
    memo = { key, k: hi }; return hi;
  }
  /** Warum geht diese Karte gerade nicht? */
  function reasons(state) {
    const why = {}; const can = new Set(pairs(state).flat().filter(Boolean).map((p) => at(state, p)));
    const lone = (id) => { const r = kit.RANK_NAMES['A23456789TJQK'[12 - val(id)]]; const n = kit.cardName(id); return { de: `${n.de} + ${r.de} = 13. Gerade ist keine passende frei`, en: `${n.en} + ${r.en} = 13. None of them is free right now` }; }; for (const x of parks(state)) can.add(at(state, x.split('>')[0]));
    state.pyr.forEach((id, k) => { if (id && !can.has(id)) why[id] = free(state, k) ? lone(id) : { de: 'Darauf liegen noch Karten', en: 'There are still cards on top of it' }; });
    for (const id of [top(state), nextUp(state), state.cell]) if (id && !can.has(id)) why[id] = lone(id);
    for (const c of state.side || []) c.forEach((id, i) => { if (!can.has(id)) why[id] = i === c.length - 1 ? lone(id) : { de: 'Darauf liegen noch Karten', en: 'There are still cards on top of it' }; });
    return why;
  }
  const idOf = ([a, c]) => (c ? `${a}+${c}` : a);
  const zoneOf = (p) => ({ w: 'offen', s: 'naechste', z: 'zelle' }[p] || p);

  /** Stellungen je Verteilung und Zahl der Versuche beim Geben. Die Vorgabe bestimmt, welche Karten kommen, und bleibt deshalb fest. */
  const effort = (state) => (state.rules || state.rows || state.giza || !state.passes ? { budget: 3000, tries: 1500 } : { budget: 4000, tries: 500 });

  return {
    /* Für ai.js und Tests: die KI rechnet mit denselben Regeln. */
    solve, pairs, idOf, hopeless, knowsStock, wayBack, parks,
    after(state, step) { const s = kit.clone(state); if (step === 'geben') deal(s); else if (typeof step === 'string') s.log.push(park(s, step.split('>')[0])); else take(s, step); return s; },

    setup(ctx) {
      const o = ctx.options; const giza = o.art === 'giza'; const next = !giza && o.zwei; const draw = !giza && o.ziehen > 1 ? o.ziehen : 0; const rows = giza ? 7 : o.reihen;
      const rules = { ...(o.deckel && { lid: true }), ...(o.zelle && { park: true }), ...(next && { next: true }), ...(o.alles && { all: true }), ...(draw && { draw }) }; const extra = { ...(giza && { giza: true }), ...(rows !== 7 && { rows }), ...(Object.keys(rules).length && { rules }) };
      const state = { passes: o.runden, moves: 0, won: false, over: false, sure: false, ...(Object.keys(extra).length ? extra : { unseen: 24 }), back: 0 }; let cards; const { budget, tries } = effort(state);
      looked = 0;
      for (let n = 0; n < tries && looked < 15e4; n++) {   // mit nur einem Durchgang geht etwa jede fünfzigste Verteilung auf
        cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng);
        if (!ctx.options.loesbar) break;
        if (solve(lay(state, cards), budget)) { state.sure = true; break; }
      }
      if (o.loesbar && !state.sure) state.unsure = true;
      ctx.emit({ type: 'deal' });
      return Object.assign(lay(state, cards), { start: cards });
    },

    turn: () => 0,

    legal(state) {
      if (state.over) return [];
      const list = [];
      for (const [a, c] of pairs(state)) {
        if (!c) { list.push({ id: a, card: at(state, a) }); continue; }
        list.push({ id: `${a}+${c}`, card: at(state, a), zone: zoneOf(c) }, { id: `${c}+${a}`, card: at(state, c), zone: zoneOf(a) });
      }
      for (const id of parks(state)) list.push({ id, card: at(state, id.split('>')[0]), zone: 'zelle' });
      if (state.pos < state.talon.length) list.push({ id: 'geben', zone: 'stapel', title: { de: 'Karte vom Stapel aufdecken', en: 'Turn up from the stock' } });
      else if (canDeal(state)) list.push({ id: 'geben', zone: 'stapel', title: { de: 'Stapel umdrehen und noch einmal durchgehen', en: 'Turn the stock over and go through it again' } });
      if (state.log.length) list.push({ id: 'zurueck', label: { de: 'Zurück', en: 'Undo' }, tone: 'blue', quiet: true, undo: true });
      if (state.log.length) list.push({ id: 'neu', label: { de: 'Von vorn', en: 'Restart' }, tone: 'muted', quiet: true, confirm: { de: 'Alle Karten liegen dann wieder wie am Anfang. Deine Züge zählen weiter.', en: 'All cards go back to where they started. Your moves keep counting.' } });
      list.push({ id: 'aufgeben', label: { de: 'Aufgeben', en: 'Give up' }, tone: 'muted', quiet: true, confirm: { de: 'Die Partie endet und zählt als verloren.', en: 'The game ends and counts as lost.' } });
      return list;
    },

    apply(state, seat, id, ctx) {
      if (id === 'aufgeben') { state.over = true; return; }
      state.moves += 1; if (id === 'zurueck' || id === 'neu') state.back += 1;
      if (id === 'zurueck') { ctx.emit({ type: 'sound', name: 'undo' }); undo(state, state.log.pop()); return; }
      if (id === 'neu') { lay(state, state.start); ctx.emit({ type: 'deal' }); return; }
      if (id === 'geben') { state.log.push(deal(state)); ctx.emit({ type: 'flip' }); return; }
      if (id.endsWith('>z')) { state.log.push(park(state, id.slice(0, -2))); return; }
      state.log.push(take(state, id.split('+')));
      if (cleared(state)) { state.won = true; state.over = true; state.log = []; ctx.emit({ type: 'cheer', faces: state.gone.slice().reverse().map(kit.face) }); }
    },

    explain(state, seat, id) {
      if (id === 'geben') return state.pos < state.talon.length ? { de: 'ich würde weiter aufdecken', en: 'I would turn up another card' } : { de: 'im nächsten Durchgang passt mehr', en: 'more will fit on the next pass' };
      if (id === 'aufgeben') return { de: 'diese Pyramide geht auch von vorn nicht auf', en: 'this pyramid cannot be cleared, not even from the start' };
      if (id === 'neu') return { de: 'das ist kürzer, als alles einzeln zurückzunehmen', en: 'that is quicker than undoing move by move' };
      if (id === 'zurueck') { const k = knowsStock(state) || state.sure ? wayBack(state) : 1; return k > 1 ? { de: `nach ${k} Zügen zurück gibt es wieder einen Weg`, en: `${k} moves back there is a way again` } : { de: 'von hier aus finde ich keinen Weg zum Gewinn', en: 'I see no way to win from here' }; }
      const parked = id.endsWith('>z'); const places = parked ? [id.slice(0, -2)] : id.split('+'); const s = kit.clone(state); const before = s.pyr.filter((_, k) => free(s, k)).length; const gone = places.filter((p) => p[0] === 'p').length; if (parked) park(s, places[0]); else take(s, places);
      const opens = s.pyr.filter((_, k) => free(s, k)).length - before + gone;
      const what = parked ? { de: 'in die freie Zelle', en: 'to the free cell' } : places[1] ? { de: `mit ${kit.cardName(at(state, places[1])).de}`, en: `with the ${kit.cardName(at(state, places[1])).en}` } : { de: 'der König geht allein weg', en: 'the king goes on its own' };
      if (cleared(s)) return { de: `${what.de}, dann ist alles abgeräumt`, en: `${what.en}, and everything is cleared` };
      return opens ? { de: `${what.de}, das macht ${opens === 1 ? 'eine Karte' : `${opens} Karten`} frei`, en: `${what.en}, that frees ${opens === 1 ? 'a card' : `${opens} cards`}` } : what;
    },

    view(state) {
      const n = left(state); const s = score(state); const stuck = !pairs(state).length && !canDeal(state) && !parks(state).length; const { all, park: cell, next, draw, lid } = R(state); const more = rest(state).length; const { ROW, rows } = G(state); const giza = !!state.side;
      let prompt = !n && state.cell && !all ? { de: 'Die Pyramide ist weg. Jetzt noch die Karte aus der Zelle', en: 'The pyramid is gone. Now the card in the cell' } : n || !all ? { de: n === 1 ? 'Noch eine Karte in der Pyramide' : `Noch ${n} Karten in der Pyramide`, en: n === 1 ? 'One card left in the pyramid' : `${n} cards left in the pyramid` } : { de: more === 1 ? 'Noch eine Karte übrig' : `Die Pyramide ist weg. Noch ${more} Karten`, en: more === 1 ? 'One card left' : `The pyramid is gone. ${more} cards left` };
      if (state.won) prompt = { de: 'Alles abgeräumt!', en: 'All cleared!' };
      else if (!state.over && (stuck || hopeless(state))) {
        const why = stuck ? { de: 'Kein Paar mehr möglich.', en: 'No pairs left.' } : { de: 'Diese Pyramide geht nicht mehr auf.', en: 'This pyramid can no longer be cleared.' };
        prompt = state.log.length ? state.sure ? { de: `${why.de} Nimm Züge zurück oder fang von vorn an.`, en: `${why.en} Undo some moves or restart.` } : { de: `${why.de} Nimm Züge zurück oder gib im Menü neu.`, en: `${why.en} Undo some moves or deal again from the menu.` } : { de: `${why.de} Im Menü gibt es eine neue Partie.`, en: `${why.en} The menu has a new game.` };
      }
      // Pyramide in der Mitte, darunter Stapel, offene Karten, Zelle und Weggenommenes nebeneinander. Im Breitformat stehen sie links und rechts oben neben der Spitze
      const side = giza ? 1.9 : 0; const cols = giza ? 8 : Math.max(5, rows); const mid = (cols - 1) / 2; const fan = draw ? 0.7 : 0; const wmid = giza ? side + 3 : (rows + 1) / 2 + fan + (next ? 1 : 0); const wright = giza ? 2 * side + 7 : rows + 1.2 + fan + (next ? 1 : 0); const low = (rows - 1) * 0.5 + 1.25;
      const zones = state.pyr.map((id, k) => ({ id: `p${k}`, kind: 'stack', level: ROW[k], at: [mid - ROW[k] / 2 + col(state, k), ROW[k] * 0.5], wide: [wmid - ROW[k] / 2 + col(state, k), ROW[k] * 0.5], label: { de: `Reihe ${ROW[k] + 1}, Karte ${col(state, k) + 1}`, en: `Row ${ROW[k] + 1}, card ${col(state, k) + 1}` }, cards: id ? [kit.show(id, free(state, k) || state.over ? {} : { dim: true })] : [] }));
      const foot = []; const shut = state.talon.length - state.pos - (next ? 1 : 0); const near = nextUp(state);
      if (!giza) {
        foot.push([1, { id: 'stapel', kind: 'stack', wide: [0, 0], label: { de: 'Stapel', en: 'Stock' }, empty: { text: next && near ? '→' : canDeal(state) ? '↻' : '' }, count: Math.max(0, shut), cards: shut > 0 ? kit.hide(1, 'st') : [] }]);
        if (next) foot.push([1, { id: 'naechste', kind: 'stack', wide: [1, 0], empty: {}, label: { de: 'Nächste Karte', en: 'Next card' }, cards: near ? [kit.show(near, { from: 'stapel' })] : [] }]);
        foot.push([1 + fan, { id: 'offen', kind: draw ? 'row' : 'stack', wide: [1 + fan + (next ? 1 : 0), 0], empty: {}, label: { de: 'Offene Karte', en: 'Open card' }, cards: state.talon.slice(Math.max(0, state.pos - (draw ? 3 : 2)), state.pos).map((c) => kit.show(c, { from: next ? 'naechste' : 'stapel' })) }]);
      }
      if (cell) foot.push([1, { id: 'zelle', kind: 'stack', wide: giza ? [wright, 1.1] : [0, 1.1], empty: { text: { de: 'frei', en: 'free' } }, label: { de: 'Freie Zelle', en: 'Free cell' }, cards: state.cell ? [kit.show(state.cell)] : [] }]);
      foot.push([1, { id: 'weg', kind: 'stack', home: true, wide: [wright, 0], empty: {}, label: { de: 'Weggenommen', en: 'Removed' }, cards: state.gone.slice(-2).map((c) => kit.show(c, { dim: true })) }]);
      if (giza) {   // Die Ecken neben der Spitze sind frei
        foot.forEach(([, z], i) => zones.push({ ...z, at: i === foot.length - 1 ? [7, 0] : [0, 0] }));
        state.side.forEach((c, k) => zones.push({ id: `g${k}`, kind: 'row', step: 0.34, deep: 1.58, at: [k, low - 0.05, 'down'], wide: [k < 4 ? 0 : side + 7, (k % 4) * 1.03, 'right'], empty: {}, label: { de: `Dreierreihe ${k + 1}`, en: `Row of three ${k + 1}` }, cards: c.map((id, i) => kit.show(id, i === c.length - 1 || state.over ? {} : { dim: true })) }));
      } else { let x = mid - (kit.sum(foot, ([w]) => w) - 1) / 2; for (const [w, z] of foot) { zones.push({ ...z, at: [x + w - 1, low] }); x += w; } }
      const tip = { de: 'Tipp zwei helle Karten an, die zusammen 13 ergeben: Bube 11, Dame 12, Ass 1. Der König zählt 13 und geht allein.', en: 'Tap two bright cards that add up to 13: jack 11, queen 12, ace 1. The king counts 13 and goes on its own.' };
      const extra = giza ? { de: 'Unten liegen acht offene Dreierreihen statt eines Stapels. Die vorderste Karte jeder Reihe darfst du für deine Paare benutzen.', en: 'Eight open rows of three replace the stock. You may use the front card of each row for your pairs.' } : lid ? { de: 'Liegt auf einer Karte nur noch ihr Partner, nimmst du beide zusammen weg.', en: 'If only its partner is left on top of a card, you may take both together.' } : cell ? { de: 'In der freien Zelle darf eine Karte warten. Tipp die Karte an, dann die Zelle.', en: 'One card may wait in the free cell. Tap the card, then the cell.' } : null;
      const doubt = state.unsure && { de: 'Für diese Regeln ist gerade kein sicher lösbares Spiel zu finden. Dieses geht vielleicht nicht auf.', en: 'No deal that is sure to work out could be found for these rules. This one may not.' };
      return {
        phase: state.over ? 'ende' : 'spiel', board: { cols, wide: wright + 2 + (giza ? 0.2 : 0), dock: [wright, 2 + (giza ? 0.2 : 0)], source: 'stapel', pair: true, why: state.over ? {} : reasons(state) }, dealer: null, prompt,
        tip: state.over || state.moves > 2 ? null : state.moves === 0 && doubt ? doubt : state.moves === 0 && extra ? extra : tip,
        seats: [{ cards: 0 }], zones,
        facts: [{ label: { de: 'Punkte', en: 'Points' }, value: String(s.total) }, { label: { de: 'Züge', en: 'Moves' }, value: String(state.moves) }, ...(giza ? [] : [{ label: { de: 'Durchgang', en: 'Pass' }, value: state.passes ? { de: `${state.pass} von ${state.passes}`, en: `${state.pass} of ${state.passes}` } : String(state.pass) }])],
      };
    },

    result(state) {
      if (!state.over) return null;
      const feats = state.won ? [state.back === 0 && 'glatt', !state.side && state.pass === 1 && 'einmal', !state.side && state.pass === 1 && state.back === 0 && 'blind', !state.side && !state.rows && state.moves <= 60 && 'flink', state.giza && 'giza'].filter(Boolean) : [];   // besondere Erfolge (paket.json, feats)
      const s = score(state); const n = taken(state); const pay = (state.side ? 30 : { 3: 20, 2: 30, 1: 45, 0: 12 }[state.passes]) + (R(state).all ? 15 : 0);
      return {
        points: [s.total], winners: state.won ? [0] : [], pay: state.won ? pay : 0,
        title: state.won ? { de: `Pyramide abgeräumt in ${state.moves} Zügen`, en: `Pyramid cleared in ${state.moves} moves` } : { de: 'Aufgegeben', en: 'Given up' },
        lines: [
          { label: R(state).all ? { de: `${n} Karten weggenommen`, en: `${n} cards removed` } : { de: `${n} Karten aus der Pyramide`, en: `${n} cards from the pyramid` }, value: String(s.stones) },
          ...(state.won ? [{ label: { de: 'Wenige Züge', en: 'Few moves' }, value: `+${s.quick}` }] : []),
          ...factors(state).map(([f, label]) => ({ label, value: `× ${String(f).replace('.', ',')}` })),
        ],
        total: String(s.total), ...(feats.length ? { feats: [feats] } : {}),
        notes: !state.won && state.sure ? [{ de: 'Diese Pyramide war lösbar. Beim nächsten Mal klappt es bestimmt.', en: 'This pyramid could be cleared. You will get the next one.' }] : [],
      };
    },

    /** Unbekannt ist nur der Stapel im ersten Durchgang. Bei lösbaren Spielen darf der Tippgeber ihn kennen, siehe Solitär. */
    determinize(state, seat, rng) {
      const s = kit.clone(state); if (s.sure || knowsStock(s)) return s;
      const cut = s.talon.length - s.unseen; s.talon = [...s.talon.slice(0, cut), ...kit.shuffle(s.talon.slice(cut), rng)];
      return s;
    },
  };
};
