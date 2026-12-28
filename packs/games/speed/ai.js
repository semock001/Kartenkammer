/*
 * KI für Speed und Spit. Wie schnell sie ist, steht in game.live(). Hier geht es darum, was sie legt:
 *   1  irgendeine Karte, die passt
 *   2  am liebsten eine, nach der gleich noch eine passt
 *   3  die längste Folge, die sie im Blatt sieht. Bei Spit achtet sie auch darauf, was der andere danach legen könnte
 * Beim Spiel mit abwechselnden Zügen spielen 2 und 3 jede Karte in vielen gedachten Verteilungen zu Ende.
 */
export default () => {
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

  return {
    choose({ legal, seat, level, rng, game, sample }) {
      const state = sample(); const other = 1 - seat; const lay = legal.filter((a) => a.id.startsWith('leg:')); const has = (id) => legal.find((a) => a.id === id);
      for (const id of ['los', 'rufen']) if (has(id)) return id;
      const grab = legal.filter((a) => a.id.startsWith('klopf:')); if (grab.length) { const small = grab.reduce((a, b) => (state.mitte[b.id.slice(6)].length < state.mitte[a.id.slice(6)].length ? b : a)); return (level === 1 && rng() < 0.3 ? rng.pick(grab) : small).id; }
      if (has('ziehen') && (!lay.length || game.holes(state, seat) > 1)) return 'ziehen';
      const move = legal.filter((a) => a.id.startsWith('rueck:'));
      if (!lay.length) return (move[0] || legal.find((a) => a.id !== 'nichts') || legal[0]).id;
      if (level === 1) return rng.pick(lay.filter((a) => !a.drag)).id;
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
