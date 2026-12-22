/*
 * KI für Quartett. Lizenz: AGPL-3.0-only.
 *
 * Sammeln
 *   1  merkt sich nur die letzten zwei Fragen, und das nicht immer. Sonst fragt sie aufs Geratewohl.
 *   2  merkt sich die letzten Fragen, holt Sicheres zuerst und bleibt bei der Gruppe, von der sie am meisten hat
 *   3  merkt sich alles. Sie denkt sich viele Verteilungen aus, die zu allen Fragen und Antworten passen, und zählt,
 *      wie oft eine Karte bei wem steckt. Sie wägt ab, wer nach einem Nein dran wäre und was die Person dann holen
 *      könnte, und verrät möglichst spät, welche Gruppen sie sammelt.
 * Trumpf-Quartett
 *   1  nennt meistens die größte Zahl oder irgendetwas und liegt nur manchmal richtig
 *   2  weiß, wie die Werte über alle Monster verteilt sind
 *   3  zählt dazu mit, welche Karten sie gesehen hat und bei wem sie gelandet sind
 *
 * Die KI sieht nie fremde Blätter: sample() würfelt alles Verdeckte neu aus, und gelesen werden daraus nur das eigene
 * Blatt und das, was alle wissen (state.wer, state.min, Kartenzahlen). Eine Frage besteht aus drei Schritten. Damit
 * alle zum selben Plan gehören, kommt der Zufall aus dem eigenen Blatt und dem Spielstand.
 */
export default (kit, tune) => {
  const W = {
    deals: 80,                       // so viele ausgedachte Verteilungen
    wide: 9,                         // so viele Fragen werden darin durchgespielt
    trust: 0.1,                      // ein wenig zählt auch die Trefferaussicht selbst, das glättet den Zufall
    step: [0, 0.1, 0.24, 0.45, 1],   // was eins, zwei, drei, vier Karten einer Gruppe wert sind
    fresh: 4, whim: 0.45,            // so viele Fragen lang erinnert sich Stufe 2, so sehr fragt sie nach Laune
    ...tune,
  };
  const bit = (i) => 1 << i;
  const bits = (m) => { let n = 0; for (let x = m; x; x &= x - 1) n++; return n; };

  /* ---------------------------------------------------------------- */
  /* Sammeln                                                           */
  /* ---------------------------------------------------------------- */
  /** Alles, was für die Entscheidung zählt, ohne ein fremdes Blatt anzusehen. */
  function table(state, seat, game) {
    const n = state.hands.length; const hand = state.hands[seat].slice().sort(); const own = Array(8).fill(0); for (const c of hand) own[game.groupOf(c)]++;
    const gone = state.laid.flat(); const people = state.hands.map((_, i) => i).filter((i) => i !== seat && state.hands[i].length);
    const mine = own.map((k, g) => g).filter((g) => own[g] > 0 && own[g] < 4 && !gone.includes(g));
    return { n, hand, own, people, mine, sizes: [...state.hands.map((h) => h.length), state.stock.length], exact: state.regeln.genau, mask: game.denken(state, seat), index: (c) => state.cards.indexOf(c), left: (seat + 1) % n };
  }

  /** Eine zufällige Verteilung, die zu allem passt, was seat weiß: erst, was jemand durch Fragen verraten hat, dann der Rest. */
  function deal(state, t, seat, dice, game) {
    const { n, mask, sizes } = t; const room = sizes.slice(); const where = mask.map((m) => (m && bits(m) === 1 ? Math.log2(m) : -1)); where.forEach((p) => { if (p >= 0) room[p]--; });
    const open = mask.map((m, i) => i).filter((i) => mask[i] && where[i] < 0);
    for (let p = 0; p < n; p++) {
      if (p === seat) continue;
      for (let g = 0; g < 8; g++) {
        let need = state.min[p][g]; if (!need) continue; const free = []; for (let k = 0; k < 4; k++) { const i = state.platz[g * 4 + k]; if (i < 0) continue; if (where[i] === p) need--; else if (where[i] < 0 && mask[i] & bit(p)) free.push(i); }
        while (need > 0 && free.length && room[p] > 0) { const [i] = free.splice(dice.int(free.length), 1); where[i] = p; room[p]--; need--; }
      }
    }
    // Karten mit wenigen Möglichkeiten zuerst, sonst bleibt am Ende eine übrig
    const rest = kit.shuffle(open.filter((i) => where[i] < 0), dice).sort((a, b) => bits(mask[a]) - bits(mask[b]));
    for (const i of rest) {
      let all = 0; for (let p = 0; p <= n; p++) if (mask[i] & bit(p)) all += Math.max(0, room[p]);
      if (all > 0) { let x = dice() * all; for (let p = 0; p <= n; p++) if (mask[i] & bit(p) && room[p] > 0) { x -= room[p]; if (x < 0) { where[i] = p; room[p]--; break; } } }
      if (where[i] < 0) for (let p = 0; p <= n; p++) if (mask[i] & bit(p)) { where[i] = p; room[p]--; break; }
    }
    return where;
  }

  /**
   * Spielt eine ausgedachte Verteilung zügig zu Ende: Alle holen, was sie sicher wissen, und raten sonst vernünftig.
   * first ist die erste Frage von seat. Liefert die Quartette von seat minus den Schnitt der anderen.
   */
  function playOut(state, where0, seat, first, dice) {
    const n = state.hands.length; const { platz, regeln } = state; const where = where0.slice(); const wer = state.wer.slice(); const all = bit(n); const room = Array(n + 1).fill(0); const own = Array(n * 8).fill(0); const min = state.min.flat(); const score = Array(n).fill(0);
    let stock = 0; let left = 0; for (let g = 0; g < 8; g++) for (let k = 0; k < 4; k++) { const i = platz[g * 4 + k]; if (i < 0 || !wer[i]) continue; if (!k) left++; room[where[i]]++; if (where[i] < n) own[where[i] * 8 + g]++; else stock++; }
    const move = (i, g, to) => { room[where[i]]--; if (where[i] < n) own[where[i] * 8 + g]--; where[i] = to; room[to]++; own[to * 8 + g]++; };
    const lay = (p, g) => { score[p]++; left--; room[p] -= 4; own[p * 8 + g] = 0; for (let k = 0; k < 4; k++) wer[platz[g * 4 + k]] = 0; for (let q = 0; q < n; q++) min[q * 8 + g] = 0; };
    const draw = (p) => {
      let x = dice.int(stock); for (let at = 0; at < 32; at++) { const i = platz[at]; if (i < 0 || !wer[i] || where[i] !== n || x--) continue; const g = at >> 2; stock--; for (let j = 0; j < wer.length; j++) if (wer[j] & all) wer[j] = (wer[j] | bit(p)) & (stock ? ~0 : ~all); move(i, g, p); if (own[p * 8 + g] === 4) lay(p, g); return; }
    };
    let turn = seat; let ask = first;
    for (let q = state.fragen; q < state.grenze && left; q++) {
      while (stock && room.some((r, p) => p < n && !r)) draw(room.findIndex((r, p) => p < n && !r));
      if (!left) break; if (!room[turn]) { do turn = (turn + 1) % n; while (!room[turn]); }
      if (!ask) {
        let best = -1; let bi = 0; let bg = 0; let bp = 0; let people = 0; for (let p = 0; p < n; p++) if (p !== turn && room[p]) people |= bit(p); if (!people) break;
        for (let g = 0; g < 8; g++) {
          const have = own[turn * 8 + g]; if (!have) continue;
          for (let k = 0; k < 4; k++) {
            const i = platz[g * 4 + k]; if (where[i] === turn) continue; const m = wer[i] & people; if (!m) continue; const sure = (wer[i] & ~bit(turn)) === m && !(m & (m - 1)); let sum = 0; for (let p = 0; p < n; p++) if (m & bit(p)) sum += room[p];
            for (let p = 0; p < n; p++) if (m & bit(p)) { const v = (sure ? 1.5 : room[p] / sum + (min[p * 8 + g] ? 0.2 : 0)) + W.step[have + 1] * 0.5 + dice() * 0.1; if (v > best) { best = v; bi = i; bg = g; bp = p; } }
          }
        }
        if (best < 0) { const g = own.findIndex((x, at) => x && Math.floor(at / 8) === turn) % 8; bg = g; bi = platz[g * 4 + [0, 1, 2, 3].find((k) => where[platz[g * 4 + k]] !== turn)]; bp = 0; while (!(people & bit(bp))) bp++; }
        ask = { i: bi, g: bg, p: bp };
      }
      const { i, g, p } = ask; ask = null; const cards = regeln.genau ? [i] : [0, 1, 2, 3].map((k) => platz[g * 4 + k]); let hit = 0; min[turn * 8 + g] = Math.max(1, min[turn * 8 + g]);
      for (const c of cards) if (where[c] === p) { move(c, g, turn); wer[c] = bit(turn); hit++; } else { wer[c] &= ~bit(p); if (regeln.genau) wer[c] &= ~bit(turn); }
      min[turn * 8 + g] = Math.min(4, min[turn * 8 + g] + hit); min[p * 8 + g] = regeln.genau ? Math.max(0, min[p * 8 + g] - hit) : 0;
      if (!hit && stock) draw(turn); if (own[turn * 8 + g] === 4) lay(turn, g);
      if (!hit) turn = regeln.danach === 'gefragt' ? p : (turn + 1) % n; else if (!regeln.weiter) turn = (turn + 1) % n;
    }
    // Notbremse: Offene Gruppen bekommt, wer die meisten Karten davon hat
    if (left) for (let g = 0; g < 8; g++) { let best = 0; let who = -1; for (let p = 0; p < n; p++) { const k = own[p * 8 + g]; if (k > best) { best = k; who = p; } else if (k === best) who = -1; } if (who >= 0) score[who]++; }
    return score[seat] - (kit.sum(score) - score[seat]) / (n - 1);
  }

  /** Stufe 3: die aussichtsreichsten Fragen auswählen und jede in denselben Verteilungen zu Ende spielen. */
  function plan3(state, seat, t, dice, game) {
    const deals = Array.from({ length: W.deals }, () => deal(state, t, seat, dice, game)); const list = [];
    for (const g of t.mine) {
      const cards = game.cardsOf(g).filter((c) => !t.hand.includes(c)).map(t.index);
      for (const i of t.exact ? cards : cards.slice(0, 1)) for (const p of t.people) { let hit = 0; for (const w of deals) if (t.exact ? w[i] === p : cards.some((x) => w[x] === p)) hit++; const q = hit / deals.length; if (q) list.push({ g, i, p, q, value: q * (1 + W.step[t.own[g] + 1]) }); }
    }
    if (!list.length) return plan12(state, seat, t, dice, game, 2);                  // alles Fehlende liegt im Stapel
    list.sort((a, b) => b.value - a.value || a.i - b.i || a.p - b.p); let best = null; const seeds = deals.map(() => dice());
    for (const o of list.slice(0, W.wide)) { let sum = 0; deals.forEach((w, k) => { sum += playOut(state, w, seat, o, kit.makeRng(Math.floor(seeds[k] * 1e9))); }); const value = sum / deals.length + o.value * W.trust; if (!best || value > best.value) best = { value, g: o.g, to: o.p, card: t.exact ? state.cards[o.i] : null }; }
    return best;
  }

  /** Stufe 1 und 2: ein Gedächtnis mit Lücken, ohne um die Ecke zu denken. fresh sagt, wie viele Fragen eine Erinnerung hält. */
  function plan12(state, seat, t, dice, game, level) {
    const fresh = level === 1 ? 2 : W.fresh; const knows = (i) => state.fragen - state.wann[i] < fresh && (level === 2 || dice() < 0.5);
    const all = t.people.reduce((m, p) => m | bit(p), 0); const mask = state.wer.map((m, i) => (!m ? 0 : knows(i) ? m & all || all : all));
    const list = [];
    for (const g of t.mine) for (const c of game.cardsOf(g).filter((x) => !t.hand.includes(x))) {
      const m = mask[t.index(c)];
      for (const p of t.people) if (m & bit(p)) {
        const asked = level === 2 && state.min[p][g] > 0 ? 1.4 : 1;
        list.push({ g, card: t.exact ? c : null, to: p, value: level === 1 ? (bits(m) === 1 ? 2 : 0) + dice() * 2.4 : (asked * t.sizes[p]) / t.people.reduce((s, x) => s + (m & bit(x) ? t.sizes[x] : 0), 0) + W.step[t.own[g] + 1] * 0.5 + dice() * W.whim });
      }
    }
    return list.reduce((a, b) => (b.value > a.value ? b : a));
  }

  let last = { key: '', plan: null };      // der Plan für die drei Schritte einer Frage, nur um nicht dreimal dasselbe zu rechnen
  function ask({ legal, seat, level, state, game }) {
    const has = (id) => legal.some((a) => a.id === id); const t = table(state, seat, game); const key = [t.hand.join(''), seat, level, state.fragen, state.laid.flat().length, state.wer.join()].join('|');
    const dice = kit.makeRng(key); const mood = dice();
    const done = legal.find((a) => a.id.startsWith('quartett:')); if (done && (level > 1 || mood < 0.75 || legal.length === 1)) return done.id;      // Stufe 1 vergisst das Ansagen manchmal
    if (!t.mine.length) return legal[0].id;
    if (last.key !== key) last = { key, plan: level === 3 ? plan3(state, seat, t, dice, game) : plan12(state, seat, t, dice, game, level) }; const { plan } = last;
    // Schritt für Schritt: Gruppe, Karte, Person
    if (state.wahl !== plan.g) return `wahl:${t.hand.find((c) => game.groupOf(c) === plan.g)}`;
    if (plan.card && state.karte !== plan.card) return `karte:${plan.card}`;
    return has(`frag:${plan.to}`) ? `frag:${plan.to}` : legal[0].id;
  }

  /* ---------------------------------------------------------------- */
  /* Trumpf-Quartett                                                   */
  /* ---------------------------------------------------------------- */
  function name({ legal, seat, level, state, game }) {
    const card = state.hands[seat][0]; const keys = legal.map((a) => Number(a.id.split(':')[1])); const val = (c, k) => game.value(c, k);
    const dice = kit.makeRng([card, seat, level, state.stiche].join('|'));
    if (level === 1 && dice() < 0.65) { const top = keys.reduce((a, b) => (val(card, b) > val(card, a) ? b : a)); return `wert:${dice() < 0.5 ? top : dice.pick(keys)}`; }      // sonst liegt auch Stufe 1 mal richtig
    const rivals = (state.duell || state.hands.map((_, i) => i)).filter((i) => i !== seat && state.hands[i].length);
    // Ungesehen ist alles, was nicht seit dem Geben schon einmal offen lag. Stufe 2 zählt nicht mit.
    const seen = new Set(level === 3 ? [card, ...state.hands.flatMap((h, i) => h.slice(state.alt[i])), ...state.haufen.slice(state.blind)] : [card]); const pool = state.cards.filter((c) => !seen.has(c));
    let best = null;
    for (const k of keys) {
      let win = 1; let tie = 0;
      for (const i of rivals) {
        const known = level === 3 && state.alt[i] === 0 ? [state.hands[i][0]] : pool; let w = 0; let e = 0; for (const c of known) { if (game.better(state, k, val(card, k), val(c, k))) w++; else if (val(c, k) === val(card, k)) e++; }
        const p = known.length ? w / known.length : 1; const q = known.length ? e / known.length : 0; tie = tie * (p + q) + win * q; win *= p;
      }
      const value = win + tie * (state.regeln.gleich === 'ansager' ? 1 : 0.4) + dice() * 1e-3; if (!best || value > best.value) best = { k, value };
    }
    return `wert:${best.k}`;
  }

  return {
    choose({ legal, seat, level, game, sample }) {
      const state = sample(); const job = { legal, seat, level, state, game };
      return state.phase === 'wahl' ? name(job) : ask(job);
    },
  };
};
