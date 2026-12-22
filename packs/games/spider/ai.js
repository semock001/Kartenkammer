/*
 * Tippgeber für Spider: Suche mit begrenzter Breite. Bewertet wird, wie geordnet der
 * Tisch ist. Lässt sich nichts mehr verbessern, wird gegeben; vorher werden leere
 * Reihen gefüllt. Reihen werden beim Rechnen geteilt und nur bei Änderungen kopiert.
 */
export default () => {
  const VALUE = Object.fromEntries('A23456789TJQK'.split('').map((r, i) => [r, i + 1]));
  const SUIT = { S: 0, H: 1, C: 2, D: 3 };
  const num = (id) => SUIT[id[0]] * 16 + VALUE[id[1]];
  const v = (c) => c & 15;

  /** Reihe mit gemerkter Bewertung: { d, u, start, worth, key } */
  function column(d, u) {
    let start = u.length - 1; while (start > 0 && u[start - 1] === u[start] + 1) start -= 1;
    let worth = d.length ? -14 * d.length + (d.length < 3 ? 6 : 0) : 0;
    if (!u.length) return { d, u, start: 0, worth: 34, key: '-' };
    for (let i = 1; i < u.length; i++) worth += u[i - 1] === u[i] + 1 ? 7 + (i >= start ? 1 : 0) : v(u[i - 1]) === v(u[i]) + 1 ? 2 : -7;
    if (!d.length && v(u[0]) === 13) worth += 8;
    return { d, u, start, worth, key: `${d.length}:${u.join(',')}` };
  }
  const total = (cols, done) => { let n = done * 260; for (const c of cols) n += c.worth; return n; };
  const keyOf = (cols) => cols.map((c) => c.key).sort().join('|');

  function step(node, from, i, to) {
    const a = node.cols[from]; const b = node.cols[to]; const cards = a.u.slice(i); let u = a.u.slice(0, i); let { d } = a;
    if (!u.length && d.length) { u = [d[d.length - 1]]; d = d.slice(0, -1); }
    let bu = b.u.concat(cards); let bd = b.d; let { done } = node; let col = column(bd, bu);
    if (bu.length - col.start >= 13 && v(bu[bu.length - 1]) === 1) { bu = bu.slice(0, -13); done += 1; if (!bu.length && bd.length) { bu = [bd[bd.length - 1]]; bd = bd.slice(0, -1); } col = column(bd, bu); }
    const cols = node.cols.slice(); cols[from] = column(d, u); cols[to] = col;
    return { cols, done, score: total(cols, done), first: node.first || `${from}.${i}>${to}`, depth: node.depth + 1 };
  }
  function* next(node) {
    let freeUsed = false; const { cols } = node;
    for (let from = 0; from < 10; from++) {
      const a = cols[from]; if (!a.u.length) continue;
      for (let i = a.start; i < a.u.length; i++) {
        freeUsed = false;
        for (let to = 0; to < 10; to++) {
          if (to === from) continue; const b = cols[to];
          if (!b.u.length) { if (freeUsed || (i === 0 && !a.d.length)) continue; freeUsed = true; } else if (v(b.u[b.u.length - 1]) !== v(a.u[i]) + 1) continue;
          yield step(node, from, i, to);
        }
      }
    }
  }

  return {
    choose({ legal, sample, game, level = 3 }) {
      const has = (id) => legal.some((a) => a.id === id); const state = sample();
      const root = { cols: state.cols.map((c) => column(c.down.map(num), c.up.map(num))), done: state.done.length, depth: 0, first: null }; root.score = total(root.cols, root.done);

      // Stellungen seit dem letzten Geben nicht wiederholen, sonst dreht man sich im Kreis
      const seen = new Set([keyOf(root.cols)]); const back = state; let top = root.score; let steps = 0;
      for (; steps < 120 && back.log.length && back.log.at(-1)[0] === 'm'; steps++) { game.apply(back, 0, 'zurueck', { emit() {} }); const cols = back.cols.map((c) => column(c.down.map(num), c.up.map(num))); seen.add(keyOf(cols)); top = Math.max(top, total(cols, root.done)); }

      const wide = level > 2 ? 70 : 25; const deep = 26; const end = performance.now() + (level > 2 ? 350 : 80);
      let best = root; let beam = [root];
      for (let d = 0; d < deep && beam.length && performance.now() < end; d++) {
        const all = [];
        for (const node of beam) for (const n of next(node)) { const k = keyOf(n.cols); if (seen.has(k)) continue; seen.add(k); all.push(n); if (n.score > best.score) best = n; }
        all.sort((a, b) => b.score - a.score); beam = all.slice(0, wide);
      }
      // Nur was besser ist als alles seit dem letzten Geben, lohnt sich. Sonst sortiert man ewig hin und her.
      if (best.score > top && has(best.first)) return best.first;
      if (has('geben')) return 'geben';
      // Vor dem Geben leere Reihen füllen, möglichst ohne Schaden
      const free = root.cols.findIndex((c) => !c.u.length);
      if (free >= 0 && legal.some((a) => a.zone === `t${free}`) && (sample().stock.length > 0)) {
        let pick = null; for (const n of next(root)) { const to = Number(n.first.split('>')[1]); if (root.cols[to].u.length) continue; if (!pick || n.score > pick.score) pick = n; }
        if (pick && has(pick.first)) return pick.first;
      }
      // Nichts wird besser: irgendein neuer Zug, sonst zurück
      const any = steps < 40 && [...next(root)].filter((n) => !seen.has(keyOf(n.cols))).sort((a, b) => b.score - a.score)[0];
      return any && has(any.first) ? any.first : has('zurueck') ? 'zurueck' : 'aufgeben';
    },
  };
};
