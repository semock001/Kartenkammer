/*
 * KI für Quartett. Lizenz: AGPL-3.0-only.
 *
 * Sammeln
 *   1  merkt sich nur die letzten zwei Fragen, und das nicht immer. Sonst fragt sie aufs Geratewohl.
 *   2  merkt sich die letzten Fragen, holt Sicheres zuerst und bleibt bei der Gruppe, von der sie am meisten hat
 *   3  merkt sich alles. Sie denkt sich viele Verteilungen aus, die zu allen Fragen und Antworten passen, und zählt,
 *      wie oft eine Karte bei wem steckt. Sie wägt ab, wer nach einem Nein dran wäre und was die Person dann holen
 *      könnte, und verrät möglichst spät, welche Gruppen sie sammelt.
 *   4  („Profi“) spielt alle Fragen in viel mehr Verteilungen zu Ende, mit Mitspielern, die selbst möglichst wenig verraten.
 *      Sie schließt auch aus dem, was jemand nicht gefragt hat: Wer eine sichere Karte liegen lässt, hat nichts aus der Gruppe.
 * Quartette ziehen: Ab Stufe 3 zieht sie dort, wo nach allem Gesehenen am ehesten liegt, was ihr fehlt, Stufe 1 irgendwo.
 * Trumpf-Quartett
 *   1  nennt meistens die größte Zahl oder irgendetwas und liegt nur manchmal richtig
 *   2  weiß, wie die Werte über alle Monster verteilt sind
 *   3  zählt dazu mit, welche Karten sie gesehen hat und bei wem sie gelandet sind. Mehr ist nicht zu wissen, Stufe 4 spielt genauso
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
    most: 5000, least: 8, broad: 16, cut: 2.6, thrift: 0.3, doubt: 0.4,      // Profi: Verteilungen höchstens und mindestens, Fragen zur Auswahl, ab wann eine ausscheidet und wie viel ein sicherer Treffer zusätzlich zählt
    ...tune,
  };
  /** So fragen die Mitspieler in der ausgedachten Partie. asked: hat selbst danach gefragt, step: nahe am Quartett, tell: verrät eine neue Gruppe. OLD spielt für Stufe 3, PRO hat sich im Selbstspiel durchgesetzt. */
  const OLD = { asked: 0.2, step: 0.5, noise: 0.1, tell: 0 };
  const PRO = { asked: 0.59, step: 0.03, noise: 0.19, tell: 0.65 };
  const bit = (i) => 1 << i;
  const bits = (m) => { let n = 0; for (let x = m; x; x &= x - 1) n++; return n; };

  /* ---------------------------------------------------------------- */
  /* Sammeln                                                           */
  /* ---------------------------------------------------------------- */
  /** Alles, was für die Entscheidung zählt, ohne ein fremdes Blatt anzusehen. */
  function table(state, seat, game) {
    const n = state.hands.length; const hand = state.hands[seat].slice().sort(); const own = Array(8).fill(0); for (const c of hand) own[game.groupOf(c)]++;
    const gone = state.laid.flat(); const people = state.hands.map((_, i) => i).filter((i) => i !== seat && state.hands[i].length);
    const mine = own.map((k, g) => g).filter((g) => (own[g] > 0 || state.regeln.jede) && own[g] < 4 && !gone.includes(g) && state.platz[g * 4] >= 0);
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
  function playOut(state, where0, seat, first, dice, V = OLD) {
    const n = state.hands.length; const { platz, regeln } = state; const where = where0.slice(); const wer = state.wer.slice(); const all = bit(n); const room = Array(n + 1).fill(0); const own = Array(n * 8).fill(0); const min = state.min.flat(); const score = Array(n).fill(0);
    let stock = 0; let left = 0; for (let g = 0; g < 8; g++) for (let k = 0; k < 4; k++) { const i = platz[g * 4 + k]; if (i < 0 || !wer[i]) continue; if (!k) left++; room[where[i]]++; if (where[i] < n) own[where[i] * 8 + g]++; else stock++; }
    const move = (i, g, to) => { room[where[i]]--; if (where[i] < n) own[where[i] * 8 + g]--; where[i] = to; room[to]++; own[to * 8 + g]++; };
    const empty = () => regeln.ende === 'leer' && !stock && room.some((r, p) => p < n && !r); const lay = (p, g) => { score[p]++; left--; room[p] -= 4; own[p * 8 + g] = 0; for (let k = 0; k < 4; k++) wer[platz[g * 4 + k]] = 0; for (let q = 0; q < n; q++) min[q * 8 + g] = 0; };
    const draw = (p) => {
      let x = dice.int(stock); for (let at = 0; at < 32; at++) { const i = platz[at]; if (i < 0 || !wer[i] || where[i] !== n || x--) continue; const g = at >> 2; stock--; for (let j = 0; j < wer.length; j++) if (wer[j] & all) wer[j] = (wer[j] | bit(p)) & (stock ? ~0 : ~all); move(i, g, p); if (own[p * 8 + g] === 4) lay(p, g); return i; }
    };
    let turn = seat; let ask = first;
    for (let q = state.fragen; q < state.grenze && left; q++) {
      while (stock && room.some((r, p) => p < n && !r)) draw(room.findIndex((r, p) => p < n && !r));
      if (!left || empty()) break; if (!room[turn]) { do turn = (turn + 1) % n; while (!room[turn]); }
      if (!ask) {
        let best = -1; let bi = 0; let bg = 0; let bp = 0; let people = 0; for (let p = 0; p < n; p++) if (p !== turn && room[p]) people |= bit(p); if (!people) break; const Q = V[turn] || V;
        for (let g = 0; g < 8; g++) {
          const have = own[turn * 8 + g]; if (have ? have > 3 : !regeln.jede || platz[g * 4] < 0 || !wer[platz[g * 4]]) continue;
          for (let k = 0; k < 4; k++) {
            const i = platz[g * 4 + k]; if (where[i] === turn) continue; const m = wer[i] & people; if (!m) continue; const sure = (wer[i] & ~bit(turn)) === m && !(m & (m - 1)); let sum = 0; for (let p = 0; p < n; p++) if (m & bit(p)) sum += room[p];
            for (let p = 0; p < n; p++) if (m & bit(p)) { const hope = sure ? 1 : room[p] / sum; const v = (sure ? 1.5 : hope + (min[p * 8 + g] ? Q.asked : 0)) + W.step[have + 1] * Q.step + dice() * Q.noise - (1 - hope) * (min[turn * 8 + g] ? 0 : Q.tell); if (v > best) { best = v; bi = i; bg = g; bp = p; } }
          }
        }
        if (best < 0) { const g = own.findIndex((x, at) => x && Math.floor(at / 8) === turn) % 8; bg = g; bi = platz[g * 4 + [0, 1, 2, 3].find((k) => where[platz[g * 4 + k]] !== turn)]; bp = 0; while (!(people & bit(bp))) bp++; }
        ask = { i: bi, g: bg, p: bp };
      }
      const { i, g, p } = ask; ask = null; const cards = regeln.genau ? [i] : [0, 1, 2, 3].map((k) => platz[g * 4 + k]); let hit = 0; if (!regeln.jede) min[turn * 8 + g] = Math.max(1, min[turn * 8 + g]);
      for (const c of cards) if (where[c] === p) { if (hit && regeln.eine) continue; move(c, g, turn); wer[c] = bit(turn); hit++; } else { wer[c] &= ~bit(p); if (regeln.genau && !regeln.bluff) wer[c] &= ~bit(turn); }
      min[turn * 8 + g] = Math.min(4, min[turn * 8 + g] + hit); min[p * 8 + g] = regeln.genau ? Math.max(0, min[p * 8 + g] - hit) : 0;
      if (!hit && stock) { const got = draw(turn); if (regeln.glueck && cards.includes(got)) hit = 1; } if (own[turn * 8 + g] === 4) lay(turn, g);
      if (!hit) turn = regeln.danach === 'gefragt' ? p : (turn + 1) % n; else if (!regeln.weiter) turn = (turn + 1) % n;
    }
    // Notbremse: Offene Gruppen bekommt, wer die meisten Karten davon hat
    if (left && !empty()) for (let g = 0; g < 8; g++) { let best = 0; let who = -1; for (let p = 0; p < n; p++) { const k = own[p * 8 + g]; if (k > best) { best = k; who = p; } else if (k === best) who = -1; } if (who >= 0) score[who]++; }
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

  /**
   * Was der letzte Fragende wohl nicht hat: Gruppen, in denen für alle sichtbar war, wo eine Karte steckt. Hätte er selbst eine daraus, hätte er sie sich
   * geholt, statt auf ein Nein zu raten. Man erkennt ihn an der jüngsten Frage nach einer Karte, die ich nicht habe. Liefert { p, groups } oder null.
   */
  function without(state, t, seat, game) {
    if (!t.exact || state.regeln.bluff) return null; let last = 0; let at = -1; state.cards.forEach((c, i) => { if (state.wer[i] && !t.hand.includes(c) && state.wann[i] > last) { last = state.wann[i]; at = i; } }); if (at < 0) return null;
    const g = game.groupOf(state.cards[at]); const by = t.people.filter((p) => state.min[p][g] > 0 && !(state.wer[at] & bit(p))); if (by.length !== 1) return null; const [p] = by;
    const groups = [0, 1, 2, 3, 4, 5, 6, 7].filter((h) => h !== g && !state.min[p][h] && [0, 1, 2, 3].some((k) => { const i = state.platz[h * 4 + k]; return i >= 0 && state.wer[i] && bits(state.wer[i]) === 1 && !(state.wer[i] & bit(p)) && state.wann[i] < last; })); return groups.length ? { p, groups } : null;
  }
  /** Eine Verteilung, die eher auch dazu passt. Nachgezählt kommt so eine Gruppe dann 0,4-mal so oft vor, wie der Zufall sagt. */
  function likely(state, t, seat, dice, game, none) {
    let w = deal(state, t, seat, dice, game); if (!none) return w; for (let k = 0; k < 5; k++) { let odd = 0; for (const g of none.groups) if ([0, 1, 2, 3].some((j) => w[state.platz[g * 4 + j]] === none.p)) odd += 1; if (!odd || dice() < W.doubt ** odd) return w; w = deal(state, t, seat, dice, game); } return w;
  }

  /**
   * Profi: alle Fragen, die etwas bringen können, in denselben Verteilungen zu Ende spielen, so lange die Zeit reicht. Wer deutlich zurückliegt, scheidet
   * aus. So zählt mit, was eine Frage den anderen verrät und wer nach einem Nein dran ist.
   */
  function plan4(state, seat, t, dice, game, ms) {
    const until = performance.now() + ms; const none = W.doubt < 1 ? without(state, t, seat, game) : null; const deals = Array.from({ length: W.deals }, () => likely(state, t, seat, dice, game, none)); let arms = [];
    for (const g of t.mine) {
      const cards = game.cardsOf(g).filter((c) => !t.hand.includes(c)).map(t.index);
      for (const i of t.exact ? cards : cards.slice(0, 1)) for (const p of t.people) { let hit = 0; for (const w of deals) if (t.exact ? w[i] === p : cards.some((x) => w[x] === p)) hit++; const q = hit / deals.length; if (q) arms.push({ g, i, p, q, value: q * (1 + W.step[t.own[g] + 1]), got: [] }); }
    }
    if (!arms.length) return plan12(state, seat, t, dice, game, 2); arms.sort((a, b) => b.value - a.value || a.i - b.i || a.p - b.p);
    // Sicheres kostet nichts, wenn die Gruppe ohnehin verraten ist: Erst holen, dann raten, denn nach einem Nein ist die Reihe weg
    const answer = (o) => ({ g: o.g, to: o.p, card: t.exact ? state.cards[o.i] : null }); const safe = arms.filter((o) => o.q === 1 && (!t.exact || t.mask[o.i] === bit(o.p))); const free = safe.find((o) => state.min[seat][o.g] > 0); if (free && state.regeln.weiter) return answer(free);
    arms = arms.slice(0, W.broad); let n = 0; const bonus = (o) => o.value * W.trust * W.thrift;
    const gap = (a, b) => { let m = 0; let q = 0; for (let k = 0; k < n; k++) { const d = a.got[k] - b.got[k]; m += d; q += d * d; } m /= n; return { m: m + bonus(a) - bonus(b), se: Math.sqrt(Math.max(1e-9, q / n - m * m) / n) }; }; const best = () => arms.reduce((a, b) => (gap(b, a).m > 0 ? b : a));
    while (n < W.most && arms.length > 1 && (n < W.least || performance.now() < until)) {
      const w = n < deals.length ? deals[n] : likely(state, t, seat, dice, game, none); const seed = Math.floor(dice() * 1e9); for (const o of arms) o.got.push(playOut(state, w, seat, o, kit.makeRng(seed), PRO)); n += 1;
      if (n >= 40 && n % 20 === 0) { const top = best(); arms = arms.filter((o) => { if (o === top) return true; const g = gap(top, o); return g.m < W.cut * g.se; }); }
    }
    const top = arms.length > 1 ? best() : arms[0]; return answer((state.regeln.weiter && top.q < 1 && safe.find((o) => o.g === top.g)) || top);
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

  /** „Nur eine Karte je Gruppe“: am liebsten eine hergeben, von der ohnehin schon alle wissen. */
  function give(legal, state, level, dice) {
    const open = legal.filter((a) => bits(state.wer[state.cards.indexOf(a.card)]) === 1); return (level > 1 && open[0] ? open[0] : dice.pick(legal)).id;
  }
  /** Quartette ziehen: Bei wem steckt am ehesten, was fehlt? Welche verdeckte Karte es dann wird, ist Glück. */
  function reach(legal, seat, state, t, level, dice, game, many = 60) {
    if (state.opfer !== null || level === 1 || (level === 2 && dice() < 0.4)) return dice.pick(legal).id;
    const deals = Array.from({ length: many }, () => deal(state, t, seat, dice, game)); let best = null;
    for (const p of t.people) {
      let sum = 0; for (const w of deals) for (const g of t.mine) for (let k = 0; k < 4; k++) if (w[state.platz[g * 4 + k]] === p) sum += W.step[t.own[g] + 1] - W.step[t.own[g]];
      const value = sum / t.sizes[p]; if (!best || value > best.value) best = { p, value };
    }
    return `bei:${best.p}`;
  }

  let last = { key: '', plan: null };      // der Plan für die drei Schritte einer Frage, nur um nicht dreimal dasselbe zu rechnen
  function ask({ legal, seat, level: strength, state, game, ms }) {
    const level = Math.min(3, strength);
    const has = (id) => legal.some((a) => a.id === id); const t = table(state, seat, game); const key = [t.hand.join(''), seat, strength, state.fragen, state.laid.flat().length, state.wer.join(), state.danke ? 1 : 0].join('|');
    const dice = kit.makeRng(key); const mood = dice();
    if (state.phase === 'geben') return give(legal, state, level, dice);
    if (state.phase === 'ziehen') return reach(legal, seat, state, t, level, dice, game, strength > 3 ? 400 : 60);
    if (has('danke') && mood > [0.2, 0.04, 0][level - 1]) return 'danke';                    // Stufe 1 vergisst gern einmal das Danke, seltener das Bitte
    const done = legal.find((a) => a.id.startsWith('quartett:')); if (done && (level > 1 || mood < 0.75 || !t.mine.length)) return done.id;      // Stufe 1 vergisst das Ansagen manchmal
    if (!t.mine.length) return legal.find((a) => a.id !== 'bitte').id;      // „Bitte“ allein führt nirgendwohin
    if (last.key !== key) last = { key, plan: strength > 3 ? plan4(state, seat, t, dice, game, ms) : level === 3 ? plan3(state, seat, t, dice, game) : plan12(state, seat, t, dice, game, level) }; const { plan } = last;
    // Schritt für Schritt: Gruppe, Karte, Person
    if (state.wahl !== plan.g) { const own = t.hand.find((c) => game.groupOf(c) === plan.g); if (own) return `wahl:${own}`; if (has(`gruppe:${plan.g}`)) return `gruppe:${plan.g}`; const now = t.hand.find((c) => game.groupOf(c) === state.wahl); return now ? `wahl:${now}` : `gruppe:${state.wahl}`; }      // erst die jetzige Gruppe abwählen
    if (has('bitte') && !state.bitte && dice() > [0.12, 0.02, 0][level - 1]) return 'bitte';
    if (plan.card && state.karte !== plan.card) return `karte:${plan.card}`;
    return has(`frag:${plan.to}`) ? `frag:${plan.to}` : legal[0].id;
  }

  /* ---------------------------------------------------------------- */
  /* Trumpf-Quartett                                                   */
  /* ---------------------------------------------------------------- */
  /**
   * Wie gut stehen die eigenen Karten gegen einen Mitspieler? Liefert zu jeder Karte und jedem Wert (oder Wertepaar) die Aussicht zu
   * gewinnen und die, dass der Stich liegen bleibt. Ein Mitspieler mit drei Karten auf der Hand legt vermutlich seine beste.
   */
  function outlook({ seat, level, state, game }, mine, calls) {
    const { regeln } = state; const top = regeln.auswahl || 1; const rivals = (state.duell || state.hands.map((_, i) => i)).filter((i) => i !== seat && state.hands[i].length);
    // Ungesehen ist alles, was nicht seit dem Geben schon einmal offen lag. Stufe 2 zählt nicht mit.
    const own = state.hands[seat].slice(0, top); const seen = new Set(level === 3 ? [...own, ...state.hands.flatMap((h, i) => h.slice(state.alt[i])), ...state.haufen.slice(state.blind), ...(state.beute || []).flat()] : own); const pool = state.cards.filter((c) => !seen.has(c));
    const front = rivals.map((i) => (level === 3 ? { known: state.hands[i].slice(0, top).filter((_, k) => k >= state.alt[i]), fresh: Math.min(top, state.alt[i]) } : { known: [], fresh: Math.min(top, state.hands[i].length) }));
    return mine.flatMap((card) => {
      // Wie viel ist die Karte sonst noch wert? Nur wichtig, wenn man sie auch behalten könnte.
      const keep = top > 1 ? Math.max(...game.VALUES.map((_, k) => 1 - game.beatenBy(state, card, k) / (state.cards.length - 1))) : 0;
      return calls.map((ks) => {
        const against = (x) => { const r = game.judge(state, [card, x], ks); return r.clear && r.best.length === 1 ? (r.best[0] === card ? 1 : -1) : 0; };
        let worse = 0; let even = 0; for (const x of pool) { const a = against(x); if (a > 0) worse++; else if (!a) even++; } const n = Math.max(1, pool.length); let win = 1; let calm = 1;
        for (const { known, fresh } of front) { const list = known.map(against); win *= (list.every((a) => a > 0) ? 1 : 0) * (worse / n) ** fresh; calm *= (list.every((a) => a >= 0) ? 1 : 0) * ((worse + even) / n) ** fresh; }
        return { card, ks, win, tie: Math.max(0, calm - win), keep };
      });
    });
  }

  function name(job) {
    const { legal, seat, level, state, game } = job; const { regeln } = state; const top = regeln.auswahl || 1; const hand = state.hands[seat].slice(0, top); const val = (c, k) => game.value(c, k);
    const keys = legal.filter((a) => a.id.startsWith('wert:')).map((a) => Number(a.id.split(':')[1])); const dice = kit.makeRng([hand.join(), seat, level, state.stiche].join('|'));
    const calls = regeln.zwei ? keys.flatMap((a, i) => keys.slice(i + 1).map((b) => [a, b])) : keys.map((k) => [k]); let best;
    if (level === 1 && dice() < 0.65) {                                                       // sonst liegt auch Stufe 1 mal richtig
      const card = dice.pick(hand); const big = keys.reduce((a, b) => (val(card, b) > val(card, a) ? b : a)); const ks = regeln.zwei ? dice.pick(calls) : [dice() < 0.5 ? big : dice.pick(keys)]; best = { card, ks };
    } else for (const x of outlook(job, hand, calls)) { const v = x.win + x.tie * (regeln.gleich === 'ansager' ? 1 : 0.4) - x.keep * 0.15 + dice() * 1e-3; if (!best || v > best.v) best = { ...x, v }; }
    if (hand.indexOf(best.card) !== (state.gewaehlt || 0)) return `nimm:${best.card}`;
    const next = best.ks.find((k) => k !== state.vor); return `wert:${next}`;
  }

  /** Drei Karten zur Auswahl: Der Wert ist genannt, jetzt eine passende dagegenlegen. */
  function answer(job) {
    const { legal, seat, level, state, game, rng } = job; if (level === 1 && rng() < 0.5) return rng.pick(legal).id;
    const ks = [state.wert, state.wert2].filter((k) => k != null); const called = state.hands[state.turn][state.gewaehlt || 0]; let best = null;
    for (const x of outlook(job, legal.map((a) => a.card), [ks])) {
      const r = game.judge(state, [called, x.card], ks); const good = r.clear && r.best.length === 1 && r.best[0] === x.card; const even = r.best.length > 1;
      const v = (good ? 0.5 + x.win * 0.5 : even ? 0.3 : 0) - x.keep * (good ? 0.15 : 0.3); if (!best || v > best.v) best = { card: x.card, v };
    }
    return `leg:${best.card}`;
  }

  return {
    top: 4,
    choose({ legal, seat, level, game, sample, rng, ms = 400 }) {
      const state = sample(); const job = { legal, seat, level: Math.min(3, level), state, game, rng };
      return state.phase === 'wahl' ? name(job) : state.phase === 'legen' ? answer(job) : ask({ ...job, level, ms });
    },
  };
};
