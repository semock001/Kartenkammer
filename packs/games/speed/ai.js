/*
 * KI für Speed und Spit. Wie schnell sie ist, steht in game.live(). Hier geht es darum, was sie legt:
 *   1  irgendeine Karte, die passt
 *   2  am liebsten eine, nach der gleich noch eine passt
 *   3  die längste Folge, die sie im Blatt sieht. Bei Spit achtet sie auch darauf, was der andere danach legen könnte
 * Beim Spiel mit abwechselnden Zügen spielen 2 und 3 jede Karte in vielen gedachten Verteilungen zu Ende.
 *   4  Profi: spielt jede Karte in Hunderten gedachter Partien zu Ende, in Echtzeit auch mit der Uhr im Kopf: Wer ist wann so
 *      weit, und wem macht die Karte den Weg frei? Gerechnet wird in einem kleinen Nachbau aus Zahlen, denn in Echtzeit bleiben
 *      dafür keine 100 ms. Muss der andere beim abwechselnden Spiel aussetzen, weiß sie, was er alles nicht hat.
 */
export default (_, tune) => {
  const P = { ich: 760, er: 950, sehen: 0.36, live: 70, ruhe: 700, ...tune };   // ich, er: ms je Karte in der gedachten Partie, sehen: Anteil davon, um Neues zu bemerken
  /* ---------------------------------------------------------------- */
  /* Spiel mit abwechselnden Zügen: viele zufällige Verteilungen zu Ende spielen. Gerechnet wird nur mit Werten, 0 ist ein Joker. */
  /* ---------------------------------------------------------------- */
  function world(state, game) {
    const v = (c) => (game.joker(c) ? 0 : game.val(c));
    return { h: state.hands.map((h) => h.map((p) => p.map(v))), z: state.zieh.map((l) => l.map(v)), r: state.reserve.map((l) => l.map(v)), m: state.mitte.map((l) => v(game.last(l))), old: state.mitte.map((l) => l.slice(0, -1).map(v)).flat(), left: [0, 1].map((s) => state.hands[s].reduce((n, p) => n + p.length, 0)) };
  }
  function rollout(w, state, turn, rng) {
    const spit = state.art === 'spit'; const own = spit || state.eigen; const chain = state.ablauf === 'kette';
    const fits = (a, b) => { if (!a || !b) return true; const d = a > b ? a - b : b - a; return d === 1 || (state.kreis && d === 12) || (state.gleich && !d); };
    const rest = (s) => w.left[s] + (spit ? 0 : w.z[s].length); let s = turn; let flips = 0;
    for (let n = 0; n < 220; n++) {
      if (spit) for (const x of [0, 1]) { const rows = w.h[x]; const free = rows.findIndex((p) => !p.length); if (free >= 0) { let big = 0; rows.forEach((p, k) => { if (p.length > rows[big].length) big = k; }); if (rows[big].length > 1) rows[free].push(rows[big].pop()); } }
      let k = -1; let j = -1; let found = 0; let who = s;
      for (let t = 0; t < 2 && !found; t++, who = t < 2 ? 1 - who : who) {
        const rows = w.h[who]; for (let a = 0; a < rows.length; a++) { const p = rows[a]; if (!p.length) continue; const c = p[p.length - 1]; for (let b = 0; b < w.m.length; b++) if (w.m[b] !== undefined && fits(c, w.m[b])) { found += 1; if (rng() * found < 1) { k = a; j = b; } } }
        if (found) break;
      }
      if (!found) {
        if (++flips > 20) break; let any = false;
        if (own && !w.r.some((l) => l.length)) w.m.forEach((c, b) => { const x = w.z[b % 2].pop(); if (x !== undefined) { if (c !== undefined) w.old.push(c); w.m[b] = x; any = true; } });
        if (!any && !spit) { if (!w.r.some((l) => l.length)) { const pool = [...w.old, ...w.m.filter((x) => x !== undefined)]; w.old = []; w.m = w.m.map(() => undefined); while (pool.length) { const i = rng.int(pool.length); w.r[pool.length % w.r.length].push(pool[i]); pool[i] = pool[pool.length - 1]; pool.pop(); } } w.r.forEach((l, b) => { const x = l.pop(); if (x !== undefined) { if (w.m[b] !== undefined) w.old.push(w.m[b]); w.m[b] = x; any = true; } }); }
        if (!any) break; continue;
      }
      flips = 0; const p = w.h[who][k]; w.old.push(w.m[j]); w.m[j] = p.pop(); w.left[who] -= 1; if (!spit && w.z[who].length) { p.push(w.z[who].pop()); w.left[who] += 1; }
      if (!rest(who)) return who; s = chain ? who : 1 - who;
    }
    const d = rest(0) - rest(1); return d === 0 ? 0.5 : d < 0 ? 0 : 1;
  }
  /** Probiert jede Karte in gleich vielen Verteilungen und nimmt die, mit der man am öftesten gewinnt. */
  function ponder(state0, seat, list, level, game, sample, rng) {
    const end = performance.now() + (level === 3 ? 80 : 40); const most = level === 3 ? 400 : 60; const score = list.map(() => 0);
    for (let n = 0; n < most && performance.now() < end; n++) {
      const state = n ? sample() : state0; const base = world(state, game);
      list.forEach((a, i) => {
        const w = { h: base.h.map((h) => h.map((p) => p.slice())), z: base.z.map((l) => l.slice()), r: base.r.map((l) => l.slice()), m: base.m.slice(), old: base.old.slice(), left: base.left.slice() }; let turn = 1 - seat;
        if (a.id !== 'genug') {
          const [c, to] = a.id.slice(4).split('>m'); const j = to === undefined ? game.target(state, seat, c) : Number(to); const k = state.hands[seat].findIndex((p) => game.last(p) === c); const p = w.h[seat][k]; if (w.m[j] !== undefined) w.old.push(w.m[j]); w.m[j] = p.pop(); w.left[seat] -= 1;
          if (state.art !== 'spit' && w.z[seat].length) { p.push(w.z[seat].pop()); w.left[seat] += 1; } if (!w.left[seat] && (state.art === 'spit' || !w.z[seat].length)) { score[i] += 1; return; } if (state.ablauf === 'kette') turn = seat;
        }
        const r = rollout(w, state, turn, rng); score[i] += r === 0.5 ? 0.5 : r === seat ? 1 : 0;
      });
    }
    return list[score.indexOf(Math.max(...score))];
  }

  /* ---------------------------------------------------------------- */
  /* Profi: der kleine Nachbau. Je Sitz acht Plätze zu 48 Karten, Werte 1 bis 13, 0 ist ein Joker, 15 heißt leer. */
  /* ---------------------------------------------------------------- */
  const NONE = 15; const DEEP = 48; const LONG = 120;
  /** Eine leere Welt. at[] sind die Karten der Plätze, len[] ihre Zahl, top[] die oberste, z und r die verdeckten Stapel, m die Mitte. */
  const empty = () => ({ at: new Int8Array(16 * DEEP), len: new Int8Array(16), top: new Int8Array(16), z: [new Int8Array(LONG), new Int8Array(LONG)], zn: [0, 0], r: Array.from({ length: 4 }, () => new Int8Array(LONG)), rn: [0, 0, 0, 0], m: new Int8Array(4), mn: [0, 0, 0, 0], old: new Int8Array(LONG), on: 0, left: [0, 0] });
  const copy = (a, b) => { a.at.set(b.at); a.len.set(b.len); a.top.set(b.top); a.m.set(b.m); for (const s of [0, 1]) { a.zn[s] = b.zn[s]; a.left[s] = b.left[s]; a.z[s].set(b.z[s]); } for (let j = 0; j < 4; j++) { a.rn[j] = b.rn[j]; a.mn[j] = b.mn[j]; if (b.rn[j]) a.r[j].set(b.r[j]); } a.old.set(b.old); a.on = b.on; };
  const base = empty(); const work = empty();

  /** Alles, was die gedachten Partien brauchen: die Regeln als Tabelle und je Topf die Karten, die man nicht kennt. */
  function model(state, seat, game) {
    const spit = state.art === 'spit'; const v = (c) => (game.joker(c) ? 0 : game.val(c)); const fit = new Uint8Array(256);
    for (let a = 0; a < 14; a++) for (let b = 0; b < 14; b++) { const d = Math.abs(a - b); fit[a * 16 + b] = !a || !b || d === 1 || (state.kreis && d === 12) || (state.gleich && !d) ? 1 : 0; }
    const pots = []; const rows = state.hands.map((h) => h.map((p) => p.map(v))); const sum = (l) => l.reduce((a, b) => a + b, 0);
    if (spit) { const side = (x) => [...state.hands[x].flatMap((p) => p.slice(0, -1)), ...state.zieh[x]].map(v); if (state.lage > 1) pots.push(side(0), side(1)); else pots.push([...side(0), ...side(1)]); } else pots.push([...state.hands[1 - seat].flat(), ...state.zieh.flat(), ...state.reserve.flat()].map(v));
    const turn = state.ablauf === 'zugleich' ? null : state.ablauf; const stuck = turn && state.dran !== seat && !state.selbst ? state.mitte.map((l) => (l.length ? v(game.last(l)) : NONE)) : null;   // der andere wäre dran und kann nicht: Dann passt keine seiner Karten
    return { spit, fit, pots, rows, turn, stuck, seat, slots: state.hands[0].length, piles: state.mitte.length, zn: state.zieh.map((l) => l.length), rn: state.reserve.map((l) => l.length), mid: state.mitte.map((l) => l.map(v)), own: spit || state.eigen, kurz: state.kurz, rest: state.wertung === 'rest', selbst: state.selbst, size: sum(state.hands.map((h) => sum(h.map((p) => p.length)))) };
  }
  function mix(list, rng) { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const x = list[i]; list[i] = list[j]; list[j] = x; } }
  /** Legt die unbekannten Karten neu aus. */
  function deal(M, w, rng) {
    for (const p of M.pots) mix(p, rng); const at = M.pots.map((p) => p.length); const take = (s) => { const i = M.pots.length > 1 ? s : 0; at[i] -= 1; return M.pots[i][at[i]]; };
    if (M.stuck) { const p = M.pots[0]; let k = p.length - 1; const n = M.rows[1 - M.seat].reduce((a, r) => a + r.length, 0); if (!M.spit) for (let i = 0; i < n; i++, k--) { let j = k; while (j >= 0 && M.stuck.some((t) => M.fit[p[j] * 16 + t])) j -= 1; if (j < 0) break; const x = p[k]; p[k] = p[j]; p[j] = x; } }
    w.top.fill(NONE); w.len.fill(0); w.left[0] = 0; w.left[1] = 0;
    for (const s of [1 - M.seat, M.seat]) M.rows[s].forEach((row, k) => { const o = s * 8 + k; w.len[o] = row.length; w.left[s] += row.length; for (let d = 0; d < row.length; d++) w.at[o * DEEP + d] = (M.spit ? d === row.length - 1 : s === M.seat) ? row[d] : take(s); if (row.length) w.top[o] = w.at[o * DEEP + row.length - 1]; });
    for (const s of [0, 1]) { w.zn[s] = M.zn[s]; for (let i = 0; i < M.zn[s]; i++) w.z[s][i] = take(s); }
    for (let j = 0; j < 4; j++) { w.rn[j] = M.rn[j] || 0; for (let i = 0; i < w.rn[j]; i++) w.r[j][i] = take(0); }
    w.on = 0; w.m.fill(NONE); M.mid.forEach((l, j) => { w.mn[j] = l.length; l.forEach((x, i) => { if (i < l.length - 1) w.old[w.on++] = x; else w.m[j] = x; }); });
  }
  /** Legt die oberste Karte von Platz o auf Stapel j. */
  function put(M, w, s, o, j) {
    if (w.m[j] !== NONE) w.old[w.on++] = w.m[j]; w.m[j] = w.top[o]; w.mn[j] += 1; w.len[o] -= 1; w.left[s] -= 1;
    if (!M.spit && w.zn[s]) { w.at[o * DEEP] = w.z[s][--w.zn[s]]; w.len[o] = 1; w.left[s] += 1; }
    w.top[o] = w.len[o] ? w.at[o * DEEP + w.len[o] - 1] : NONE;
  }
  function shift(w, o, to) { w.at[to * DEEP + w.len[to]] = w.top[o]; w.len[to] += 1; w.top[to] = w.top[o]; w.len[o] -= 1; w.top[o] = w.len[o] ? w.at[o * DEEP + w.len[o] - 1] : NONE; }
  /** Faustregel in den gedachten Partien: folge: danach geht noch etwas, mehr: für jede weitere, tief: hohe Reihen zuerst, joker: ein Joker weniger, sperre: jeder Wert, der dem anderen offen steht, wirr: Zufall. */
  const F = { folge: 1, mehr: 0.3, tief: 0.3, joker: 1, sperre: 0, wirr: 0.9, ...tune?.faust };
  const FS = { ...F, folge: 0, mehr: 0.45, tief: 0.35, sperre: 0.85, ...tune?.faust };   // bei Spit sieht man, worauf der andere wartet
  let pickO = -1; let pickJ = -1;
  /** Die Karte, nach der man selbst am besten weiterkommt. Liefert false, wenn nichts passt. */
  function pick(M, w, s, rng, k = M.spit ? FS : F) {
    const { fit } = M; const from = s * 8; const to = from + M.slots; const n = M.piles; let best = -1e9; pickO = -1;
    for (let o = from; o < to; o++) {
      const c = w.top[o]; if (c === NONE) continue;
      for (let j = 0; j < n; j++) {
        if (!fit[c * 16 + w.m[j]]) continue; let more = 0;
        for (let x = from; x < to; x++) { const d = w.top[x]; if (x === o || d === NONE) continue; if (fit[d * 16 + c]) { more += 1; continue; } for (let i = 0; i < n; i++) if (i !== j && fit[d * 16 + w.m[i]]) { more += 1; break; } }
        let v = (more ? k.folge + more * k.mehr : 0) + (M.spit ? w.len[o] * k.tief : 0) - (c ? 0 : k.joker) + rng() * k.wirr;
        if (k.sperre) { let door = 0; if (M.spit) { const e = (1 - s) * 8; for (let x = e; x < e + M.slots; x++) { const d = w.top[x]; if (d === NONE) continue; if (fit[d * 16 + c]) { door += 1.5; continue; } for (let i = 0; i < n; i++) if (i !== j && fit[d * 16 + w.m[i]]) { door += 1.5; break; } } } else for (let d = 1; d < 14; d++) { if (fit[d * 16 + c]) { door += 1; continue; } for (let i = 0; i < n; i++) if (i !== j && fit[d * 16 + w.m[i]]) { door += 1; break; } } v -= door * k.sperre; }
        if (v > best) { best = v; pickO = o; pickJ = j; }
      }
    }
    return pickO >= 0;
  }
  /** Spit: ein freier Platz und darunter etwas aufzudecken. */
  function gap(M, w, s) { if (!M.spit) return false; const from = s * 8; let free = -1; let big = -1; for (let o = from; o < from + M.slots; o++) if (!w.len[o]) free = o; else if (w.len[o] > 1 && (big < 0 || w.len[o] > w.len[big])) big = o; if (free < 0 || big < 0) return false; pickO = big; pickJ = -1 - free; return true; }
  function flip(M, w, rng) {
    let any = false; const drop = (j, c) => { if (w.m[j] !== NONE) w.old[w.on++] = w.m[j]; w.m[j] = c; w.mn[j] += 1; any = true; }; const full = () => w.rn[0] + w.rn[1] + w.rn[2] + w.rn[3] > 0;
    if (M.own && !full()) for (let j = 0; j < M.piles; j++) if (w.zn[j % 2]) drop(j, w.z[j % 2][--w.zn[j % 2]]);
    if (any || M.spit) return any;
    if (!full()) { for (let j = 0; j < M.piles; j++) { if (w.m[j] !== NONE) w.old[w.on++] = w.m[j]; w.m[j] = NONE; w.mn[j] = 0; } for (let i = w.on - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); const x = w.old[i]; w.old[i] = w.old[k]; w.old[k] = x; } for (let i = 0; i < w.on; i++) { const j = i % M.piles; w.r[j][w.rn[j]++] = w.old[i]; } w.on = 0; }
    for (let j = 0; j < M.piles; j++) if (w.rn[j]) drop(j, w.r[j][--w.rn[j]]);
    return any;
  }
  /** Was ein Ende wert ist, von 0 (verloren) bis 1 (gewonnen). Bei Spit bis zum letzten Stapel zählt, wer mit wie vielen Karten in die nächste Auslage geht. */
  function worth(M, w, winner) {
    const me = M.seat; const all = (s) => w.left[s] + w.zn[s];
    if (M.spit && !M.kurz) { const small = Math.min(w.mn[0], w.mn[1]); const big = Math.max(w.mn[0], w.mn[1]); const mine = all(me) + (winner === me ? small : winner < 0 ? (small + big) / 2 : big); const his = all(1 - me) + (winner === me ? big : winner < 0 ? (small + big) / 2 : small); if (!mine) return 1; if (!his) return 0; return 0.5 + 0.48 * Math.tanh((his - mine) / 14); }
    const d = M.spit ? w.left[1 - me] - w.left[me] : all(1 - me) - all(me); const win = winner === me ? 1 : winner >= 0 ? 0 : d > 0 ? 1 : d < 0 ? 0 : 0.5;
    return M.rest ? 0.5 + (win > 0.5 ? Math.max(1, d) : win < 0.5 ? Math.min(-1, d) : 0) / 40 : win * 0.97 + 0.015 + Math.max(-15, Math.min(15, d)) / 1000;
  }
  const spread = (rng) => 0.6 + rng() * 0.9;                                    // so streuen die Zeiten in etwa
  /** Spielt die Welt zu Ende. In Echtzeit legt, wessen Wecker zuerst klingelt, sonst geht es reihum. turn: wer als Nächstes dran ist. */
  function run(M, w, turn, rng, faust = null) {
    const me = M.seat; const over = (s) => !w.left[s] && (M.spit || !w.zn[s]); let flips = 0; let now = 0; const speed = [0, 0]; speed[me] = P.ich; speed[1 - me] = P.er; let a = speed[0] * spread(rng) * (me ? 0.5 : 1); let b = speed[1] * spread(rng) * (me ? 1 : 0.5); let s = turn;
    if (over(me)) return worth(M, w, me);
    for (let n = 0; n < 260; n++) {
      let ok = false;
      if (M.turn) { for (let t = 0; t < 2 && !ok; t++) { if (t) s = 1 - s; ok = pick(M, w, s, rng, faust?.[s]) || gap(M, w, s); } } else {
        s = a <= b ? 0 : 1; ok = pick(M, w, s, rng, faust?.[s]) || gap(M, w, s); if (!ok) { s = 1 - s; ok = pick(M, w, s, rng, faust?.[s]) || gap(M, w, s); }
      }
      if (!ok) { if (++flips > 24 || !flip(M, w, rng)) return worth(M, w, -1); now = Math.max(now, Math.min(a, b)) + 900; a = now + speed[0] * P.sehen * spread(rng); b = now + speed[1] * P.sehen * spread(rng); continue; }
      const moved = pickJ >= 0; if (moved) { put(M, w, s, pickO, pickJ); flips = 0; if (over(s)) return worth(M, w, s); } else shift(w, pickO, -1 - pickJ);
      if (M.turn) { if (M.turn === 'wechsel' && moved) s = 1 - s; continue; }
      const t = s ? b : a; now = Math.max(now, t); const next = now + speed[s] * spread(rng); const see = now + speed[1 - s] * P.sehen * spread(rng); if (s) { b = next; if (moved) a = Math.max(a, see); } else { a = next; if (moved) b = Math.max(b, see); }
    }
    return worth(M, w, -1);
  }
  /** Profi: alle Karten in denselben gedachten Partien. Wer deutlich zurückliegt, scheidet aus. */
  function master(state, seat, legal, game, rng, ms) {
    const M = model(state, seat, game); const end = performance.now() + (M.turn ? Math.min(P.ruhe, ms * 0.9) : Math.min(P.live, ms * 0.9)); const most = P.most || 20000; const v = (c) => (game.joker(c) ? 0 : game.val(c)); const twice = new Set();
    let arms = []; for (const a of legal) {
      const [kind, rest] = a.id.split(':'); if (kind === 'genug') { arms.push({ id: a.id, turn: 1 - seat, go() {} }); continue; } if (kind !== 'leg' && kind !== 'rueck') continue;
      const [c, to] = rest.split('>m'); const o = seat * 8 + state.hands[seat].findIndex((p) => game.last(p) === c); const j = kind === 'rueck' ? seat * 8 + Number(a.zone.split('.')[1]) : to === undefined ? game.target(state, seat, c) : Number(to);
      const mark = M.spit || kind === 'rueck' ? a.id : `${v(c)}>${M.mid[j].at(-1)}`; if (twice.has(mark)) continue; twice.add(mark);     // gleicher Wert auf gleichen Wert: einmal genügt
      arms.push(kind === 'rueck' ? { id: a.id, turn: seat, go: (w) => shift(w, o, j) } : { id: a.id, turn: M.turn === 'wechsel' ? 1 - seat : seat, go: (w) => put(M, w, seat, o, j) });
    }
    if (arms.length < 2) return arms[0]?.id; for (const x of arms) { x.sum = 0; x.sq = 0; }
    for (let n = 1; n <= most && arms.length > 1; n++) {
      if ((n & 3) === 0 && performance.now() > end) break; deal(M, base, rng);
      for (const x of arms) { copy(work, base); x.go(work); const got = run(M, work, x.turn, rng); x.sum += got; x.sq += got * got; }
      if (n >= 48 && n % 16 === 0) { const top = arms.reduce((p, q) => (q.sum > p.sum ? q : p)); const err = (x) => (x.sq / n - (x.sum / n) ** 2) / n; arms = arms.filter((x) => x === top || (top.sum - x.sum) / n < 3 * Math.sqrt(err(x) + err(top) + 1e-9)); }
    }
    return arms.reduce((p, q) => (q.sum > p.sum ? q : p)).id;
  }

  return {
    top: 4, arena: { model, deal, run, copy, empty, F },                // für Tests und zum Einstellen der Faustregel
    choose({ legal, seat, level, rng, game, sample, ms = 1200 }) {
      const state = sample(); const other = 1 - seat; const lay = legal.filter((a) => a.id.startsWith('leg:')); const has = (id) => legal.find((a) => a.id === id);
      for (const id of ['los', 'rufen']) if (has(id)) return id;
      const grab = legal.filter((a) => a.id.startsWith('klopf:')); if (grab.length) { const small = grab.reduce((a, b) => (state.mitte[b.id.slice(6)].length < state.mitte[a.id.slice(6)].length ? b : a)); return (level === 1 && rng() < 0.3 ? rng.pick(grab) : small).id; }
      if (has('ziehen') && (!lay.length || game.holes(state, seat) > 1)) return 'ziehen';
      const move = legal.filter((a) => a.id.startsWith('rueck:'));
      if (!lay.length) return (move[0] || legal.find((a) => a.id !== 'nichts') || legal[0]).id;
      if (level === 1) return rng.pick(lay.filter((a) => !a.drag)).id;
      if (level === 4) return master(state, seat, legal, game, rng, ms) || lay[0].id;
      if (state.ablauf !== 'zugleich') return ponder(state, seat, legal.filter((a) => a.id.startsWith('leg:') || a.id === 'genug'), level, game, sample, rng).id;

      const spit = state.art === 'spit'; const mine = state.hands[seat].map((p) => p.slice()); const top = state.mitte.map(game.last);
      /** Länge der längsten Folge ab hier. Verdeckte Karten zählen nicht, die kennt man nicht. */
      const run = (rows, mid, deep) => { let most = 0; if (!deep) return 0; rows.forEach((c, k) => { if (!c) return; mid.forEach((t, j) => { if (!t || !game.fits(state, c, t)) return; const r2 = rows.slice(); r2[k] = null; const m2 = mid.slice(); m2[j] = c; most = Math.max(most, 1 + run(r2, m2, deep - 1)); }); }); return most; };
      const theirs = spit ? game.tops(state, other) : []; const unknown = spit ? 0 : state.hands[other].filter((p) => p.length).length;
      const danger = (mid) => { if (spit) return theirs.filter((c) => mid.some((t) => t && game.fits(state, c, t))).length * 0.35; const ranks = new Set(mid.filter(Boolean).map((t) => (game.joker(t) ? 0 : game.val(t)))); return unknown ? ranks.size * 0.25 : 0; };
      let best = null; let value = -99;
      for (const a of lay) {
        const [c, to] = a.id.slice(4).split('>m'); const j = to === undefined ? game.target(state, seat, c) : Number(to); const rows = mine.map(game.last); const k = rows.indexOf(c); rows[k] = null; const mid = top.slice(); mid[j] = c;
        let v = run(rows, mid, level === 3 ? 4 : 1); if (level === 3) { v = v - danger(mid) * 0.3 + (spit ? state.hands[seat][k].length * 0.25 : 0) - (game.joker(c) ? 1.2 : 0); }
        v += rng() * 0.2; if (v > value) { value = v; best = a; }
      }
      if (level === 3 && spit && move.length && rng() < 0.3) return move[0].id;
      return best.id;
    },
  };
};
