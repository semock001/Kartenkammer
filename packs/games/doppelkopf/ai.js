/*
 * KI für Doppelkopf.
 *
 * Aufbau
 *  1. Rechenkern auf Zahlen: 24 Blätter (0 bis 23), Stückzahlen je Hand, Parteien,
 *     öffentliches Wissen. Ein ganzes Spiel zu Ende zu spielen dauert Mikrosekunden.
 *  2. Faustregeln (judge): bewerten jede Karte so, wie ein geübter Spieler denkt.
 *     Hält der Stich? Gehört er dem Partner? Was kostet mich die Karte?
 *     Jeder Spieler weiß dabei nur, was er am echten Tisch auch wüsste.
 *  3. Vorausrechnung: viele mögliche Verteilungen, jede Karte wird mit den
 *     Faustregeln zu Ende gespielt und nach den echten Abrechnungsregeln bewertet.
 *  4. Partnersuche: Verteilungen, in denen die Mitspieler unverständlich gespielt
 *     hätten, zählen weniger.
 *
 * Alles Wissen stammt aus sample(). Dort ist Verborgenes neu gemischt.
 */
export default (kit) => {
  /* ---------------------------------------------------------------- */
  /* Karten als Zahlen                                                  */
  /* ---------------------------------------------------------------- */
  const SUITS = 'CSHD';
  const RANKS = '9JQKTA';
  const CODE = {};
  for (let t = 0; t < 24; t++) for (const c of [0, 1]) CODE[`${SUITS[t / 6 | 0]}${RANKS[t % 6]}.${c}`] = t;
  const code = (id) => CODE[id];
  const EYE = Uint8Array.from({ length: 24 }, (_, t) => [0, 2, 3, 4, 10, 11][t % 6]);
  const CJ = 1;
  const CQ = 2;
  const HT = 16;
  const DA = 23;
  const TRUMP = 4;
  /** Wahrscheinlichkeit, dass eine von drei Händen keine von n Karten hat. */
  const NONE = Float64Array.from({ length: 49 }, (_, n) => (2 / 3) ** n);

  const tables = new Map();
  /** Gruppe (0 bis 3 Fehlfarbe, 4 Trumpf) und Stärke je Blatt für eine Trumpfart. */
  function table(mode, dullen, pigs) {
    const key = `${mode}${dullen}${pigs}`;
    if (tables.has(key)) return tables.get(key);
    const grp = new Uint8Array(24);
    const pow = new Uint8Array(24);
    for (let t = 0; t < 24; t++) {
      const s = t / 6 | 0;
      const r = RANKS[t % 6];
      const fehl = t % 6;
      let p = -1;
      if (mode === 'Q' || mode === 'J') { if (r === mode) p = 60 + 3 - s; } else if (mode !== 'N') {
        if (t === HT && dullen) p = 80;
        else if (t === DA && pigs && mode === 'D') p = 90;
        else if (r === 'Q') p = 70 + 3 - s;
        else if (r === 'J') p = 60 + 3 - s;
        else if (SUITS[s] === mode) p = 50 + fehl;
      }
      grp[t] = p >= 0 ? TRUMP : s;
      pow[t] = p >= 0 ? p : fehl;
    }
    const list = (g) => Uint8Array.from(Array.from({ length: 24 }, (_, t) => t).filter((t) => grp[t] === g).sort((a, b) => pow[b] - pow[a]));
    const made = { grp, pow, lists: [0, 1, 2, 3, 4].map(list), special: mode === 'D' };
    tables.set(key, made);
    return made;
  }

  /* ---------------------------------------------------------------- */
  /* Laufende Welt (ein Satz Felder, wird immer wieder überschrieben)   */
  /* ---------------------------------------------------------------- */
  let grp; let pow; let lists; let foxes = false; let second = false;
  const cnt = new Uint8Array(24);     // Stückzahl im Spiel
  let size = 12;
  const has = new Uint8Array(96);   // Stückzahl je Sitz und Blatt
  const inGroup = new Uint8Array(20); // Karten je Sitz und Gruppe
  const party = new Int8Array(4);   // 1 Re, -1 Kontra, 0 offen (Hochzeit)
  const pub = new Int8Array(4);     // öffentlich bekannte Partei
  const rel = new Int8Array(16);    // was Sitz p über Sitz q weiß: 1 Partner, -1 Gegner, 0 unbekannt
  const queens = new Uint8Array(4); // Kreuz-Damen zu Beginn
  const shown = new Uint8Array(4);  // davon gespielt
  const gone = new Uint8Array(24);  // schon gespielt
  const none = new Uint8Array(20);  // öffentlich blank
  const runs = new Uint8Array(5);   // wie oft eine Gruppe ausgespielt wurde
  const trick = new Uint8Array(4);
  // tn: Karten im Stich, leader: Ausspieler, best: Platz der höchsten Karte, pot: Augen im Stich,
  // nr: fertige Stiche, solo: Alleinspieler, pending: Hochzeit ohne Partner, normal: Normalspiel
  const lean = new Float64Array(4); // öffentliche Vermutung über die Partei, -1 bis 1
  const early = new Uint8Array(4);  // Füchse, die vor der Klärung einer Hochzeit verloren gingen
  let tn = 0; let leader = 0; let best = 0; let pot = 0; let nr = 0;
  let eyesRe = 0; let eyesKo = 0; let tricksRe = 0; let tricksKo = 0; let bonus = 0;
  let solo = -1; let pending = -1; let normal = true; let karlchen = true;

  const nBytes = 181;
  /** Merkt sich die laufende Welt. */
  function save(slot) {
    const b = slot.b;
    b.set(has, 0); b.set(inGroup, 96); b.set(queens, 116); b.set(shown, 120); b.set(gone, 124); b.set(none, 148); b.set(runs, 168); b.set(trick, 173); b.set(early, 177);
    slot.i.set(party, 0); slot.i.set(pub, 4); slot.i.set(rel, 8);
    const v = slot.v;
    v[0] = tn; v[1] = leader; v[2] = best; v[3] = pot; v[4] = nr; v[5] = eyesRe; v[6] = eyesKo; v[7] = tricksRe; v[8] = tricksKo; v[9] = bonus; v[10] = solo; v[11] = pending; v[12] = normal ? 1 : 0; v[13] = lean[0]; v[14] = lean[1]; v[15] = lean[2]; v[16] = lean[3];
    slot.table = current;
    return slot;
  }
  const slotOf = () => ({ b: new Uint8Array(nBytes), i: new Int8Array(24), v: new Float64Array(17), table: null });
  let current = null;
  function use(made) { current = made; grp = made.grp; pow = made.pow; lists = made.lists; foxes = made.special; }
  function load(slot) {
    const b = slot.b;
    for (let i = 0; i < 96; i++) has[i] = b[i];
    for (let i = 0; i < 20; i++) { inGroup[i] = b[96 + i]; none[i] = b[148 + i]; }
    for (let i = 0; i < 4; i++) { queens[i] = b[116 + i]; shown[i] = b[120 + i]; trick[i] = b[173 + i]; early[i] = b[177 + i]; party[i] = slot.i[i]; pub[i] = slot.i[4 + i]; }
    for (let i = 0; i < 24; i++) gone[i] = b[124 + i];
    for (let i = 0; i < 5; i++) runs[i] = b[168 + i];
    for (let i = 0; i < 16; i++) rel[i] = slot.i[8 + i];
    const v = slot.v;
    tn = v[0]; leader = v[1]; best = v[2]; pot = v[3]; nr = v[4]; eyesRe = v[5]; eyesKo = v[6]; tricksRe = v[7]; tricksKo = v[8]; bonus = v[9]; solo = v[10]; pending = v[11]; normal = v[12] === 1; lean[0] = v[13]; lean[1] = v[14]; lean[2] = v[15]; lean[3] = v[16];
    use(slot.table);
  }

  const beats = (a, b) => (grp[a] === grp[b] ? pow[a] > pow[b] || (second && a === HT && b === HT && grp[a] === TRUMP) : grp[a] === TRUMP);

  /** Folgerungen aus öffentlichem Wissen und was jeder für sich weiß. */
  function learn() {
    if (normal) {
      let re = 0; let ko = 0; let alone = -1;
      for (let s = 0; s < 4; s++) {
        if (shown[s] === 2) alone = s;
        if (shown[s]) pub[s] = 1;
        else if (!pub[s] && none[s * 5 + TRUMP]) pub[s] = -1;
        if (pub[s] === 1) re++; else if (pub[s] === -1) ko++;
      }
      if (alone >= 0) for (let s = 0; s < 4; s++) pub[s] = s === alone ? 1 : -1;
      else if (re === 2) { for (let s = 0; s < 4; s++) if (!pub[s]) pub[s] = -1; } else if (ko === 3) for (let s = 0; s < 4; s++) if (!pub[s]) pub[s] = 1;
    }
    for (let p = 0; p < 4; p++) {
      let found = -1;
      if (normal && party[p] === 1) for (let q = 0; q < 4; q++) if (q !== p && pub[q] === 1) found = q;
      for (let q = 0; q < 4; q++) {
        let r = 0;
        if (q === p || pending === p) r = 1; // vor der Klärung gehört jeder Stich der Hochzeit
        else if (!party[p]) r = 0;
        else if (pub[q]) r = party[p] * pub[q];
        else if (queens[p] === 2 || found >= 0) r = -1;
        rel[p * 4 + q] = r;
      }
    }
  }

  /** Was der Tisch aus einer Karte über die Partei von p vermutet. */
  const HINT = { smear: 0.45, over: 0.35, leadTrump: 0.12, leadFehl: -0.12, low: -0.1 };
  function suspect(p, t) {
    let d = 0;
    if (tn === 0) d = grp[t] === TRUMP ? HINT.leadTrump : EYE[t] < 11 ? HINT.leadFehl : 0;
    else {
      const side = pub[(leader + best) & 3];
      if (!side) return;
      if (beats(t, trick[best])) d = -side * HINT.over;
      else if (EYE[t] >= 10) d = side * HINT.smear;
      else if (tn === 3) d = side * HINT.low;
    }
    const x = lean[p] + d;
    lean[p] = x > 0.9 ? 0.9 : x < -0.9 ? -0.9 : x;
  }

  function play(p, t) {
    if (normal && !pub[p]) suspect(p, t);
    const g = grp[t];
    has[p * 24 + t]--; inGroup[p * 5 + g]--; gone[t]++;
    let news = false;
    if (tn === 0) { leader = p; best = 0; trick[0] = t; pot = EYE[t]; runs[g]++; } else {
      const lg = grp[trick[0]];
      if (g !== lg && !none[p * 5 + lg]) { none[p * 5 + lg] = 1; if (lg === TRUMP) news = true; }
      trick[tn] = t; pot += EYE[t];
      if (beats(t, trick[best])) best = tn;
    }
    tn++;
    if (t === CQ && normal) { shown[p]++; news = true; }
    if (news && normal) learn();
    if (tn === 4) finish();
  }

  function finish() {
    const w = (leader + best) & 3;
    nr++;
    if (pending >= 0) {
      eyesRe += pot; tricksRe++;
      if (w === pending) {
        if (pot >= 40) bonus++;
        for (let i = 0; i < 4; i++) if (trick[i] === DA && i !== best) early[(leader + i) & 3]++;
      }
      if (w !== pending || nr === 3) {
        for (let s = 0; s < 4; s++) { party[s] = s === w || s === pending ? 1 : -1; pub[s] = party[s]; }
        if (w === pending) solo = w;
        else if (foxes) for (let s = 0; s < 4; s++) if (party[s] < 0) bonus += early[s];
        pending = -1;
        learn();
      }
    } else if (party[w] === 1) { eyesRe += pot; tricksRe++; } else { eyesKo += pot; tricksKo++; }
    if (pending < 0 && solo < 0) {
      if (pot >= 40) bonus += party[w];
      if (foxes) for (let i = 0; i < 4; i++) if (trick[i] === DA && party[(leader + i) & 3] !== party[w]) bonus += party[w];
      if (karlchen && nr === size && trick[best] === CJ) bonus += party[w];
    }
    leader = w; tn = 0; pot = 0; best = 0;
  }

  /* ---------------------------------------------------------------- */
  /* Faustregeln                                                        */
  /* ---------------------------------------------------------------- */
  /**
   * Gewichte der Faustregeln in Augen, durch Selbstspiel eingestellt.
   * later: erwartete Augen je Mitspieler · will/unknown/partnerTakes: wie wahrscheinlich
   * andere stechen · trump*, ace*, blank: was eine Karte später noch wert ist ·
   * fox*, catchFox, doko, charlie: Sonderpunkte · lead*: Ausspielen · showQueen: sich als
   * Re zeigen · bride: Partner einer Hochzeit werden · trust: Vertrauen in die Partnervermutung
   */
  const NAMES = ['later', 'will', 'unknown', 'partnerTakes', 'trumpCost', 'trumpFade', 'trumpFlat', 'aceCost', 'blank', 'foxHome', 'foxLost', 'doko', 'leadTrumpRe', 'leadTrumpKo', 'leadFehl', 'leadAgain', 'leadPartnerBlank', 'leadGegnerBlank', 'showQueen', 'bride', 'highLead', 'trust', 'catchFox', 'charlie', 'leadLong'];
  const weights = (list) => {
    const W = {};
    NAMES.forEach((name, i) => { W[name] = list[i]; });
    return prepare(W);
  };
  /** Wert hoher Trümpfe: fällt mit der Zahl der noch höheren fremden Trümpfe. */
  const prepare = (W) => { W.fade = Float64Array.from({ length: 49 }, (_, i) => Math.exp(-W.trumpFade * i)); return W; };
  const TUNED = weights([1.7, 0.92, 0.53, 0.98, 33.98, 0.52, 2, 0.38, 4.96, 8.34, 15.76, 4.49, 0.04, -7.24, 0.56, -4.69, 9.02, 3.06, 10.71, 25, 3.67, 0.5, 5.5, 3, 0]);
  const SOLO = {
    color: { alone: weights([1.7, 1, 0.53, 0.79, 43.38, 0.52, 2, 0.38, 5.59, 8.34, 15.76, 4.49, 0.04, -3.45, 1, -4.69, 9.02, -0.44, 11.57, 3.6, 3.6, 0.5, 6, 1, -1.22]), team: weights([1.37, 0.92, 0.53, 1, 28.38, 0.83, 1.24, -0.37, 2.63, 8.34, 15.76, 4.49, -0.35, -9.94, -8.92, 0.8, 32.18, 0.33, 11.57, 3.6, 1.52, 0.5, 6, 1, 6.31]) },
    court: { alone: weights([1.81, 0.54, 0.53, 1, 18.84, 0.51, -1.6, 6.07, 0.61, 8.34, 15.76, 4.49, 2.88, -3.45, 2.36, -4.07, -0.14, 2.18, 11.57, 3.6, 4.59, 0.5, 6, 1, -2.02]), team: weights([-0.7, 0.92, 0.53, 0.5, 12.66, 0.43, -2.58, 1.89, 4.96, 8.34, 15.76, 4.49, 1.55, -4.28, -1.96, -1.28, 21.77, 14.12, 11.57, 3.6, 0.92, 0.5, 6, 1, -0.87]) },
    none: { alone: weights([-1.18, 0.92, 0.53, 0.93, 54.19, 1, -2.16, 0.38, 9.26, 8.34, 15.76, 4.49, 0.18, -3.45, -6.18, 4.12, 9.68, 1.84, 11.57, 3.6, -1.4, 0.5, 6, 1, -0.06]), team: weights([5.25, 0.67, 0.53, 0.84, 25.48, 0.24, 2.36, 15.85, 0.9, 8.34, 15.76, 4.49, 1.35, -6, -0.37, 4.19, -3.38, 1.24, 11.57, 3.6, 1.19, 0.5, 6, 1, 0]) },
  };
  const brain = [TUNED, TUNED, TUNED, TUNED];

  const higher = new Uint8Array(24); // höhere Karten derselben Gruppe, die p nicht sieht
  const open = new Uint8Array(5);    // fremde, noch nicht gespielte Karten je Gruppe
  function count(p, g) {
    let c = 0;
    const l = lists[g];
    for (let i = 0; i < l.length; i++) {
      const t = l[i];
      higher[t] = c;
      c += cnt[t] - gone[t] - has[p * 24 + t];
    }
    open[g] = c;
  }

  /** Chance, dass Sitz q (noch nicht gespielt) die Karte t übernimmt. lg = ausgespielte Gruppe. */
  function overtake(q, t, lg, will) {
    const dry = none[q * 5 + TRUMP] || open[TRUMP] === 0;
    if (lg === TRUMP) return dry ? 0 : (1 - NONE[higher[t]]) * will;
    const free = none[q * 5 + lg] ? 1 : NONE[open[lg]];
    if (grp[t] === TRUMP) return dry ? 0 : free * (1 - NONE[higher[t]]) * will;
    return (1 - free) * (1 - NONE[higher[t]]) + (dry ? 0 : free * 0.9);
  }

  /** Bewertet Blatt t für Sitz p in Augen. */
  function judge(p, t, W) {
    const g = grp[t];
    const e = EYE[t];
    const lg = tn === 0 ? g : grp[trick[0]];
    const rest = 3 - tn;
    const wins = tn === 0 || beats(t, trick[best]);
    const sum = pot + e + rest * W.later;
    let ours; // Chance, dass der Stich an meine Partei geht
    if (wins) {
      ours = 1;
      for (let i = 1; i <= rest; i++) {
        const q = (p + i) & 3;
        const a = rel[p * 4 + q];
        if (a === 1) continue;
        ours *= 1 - overtake(q, t, lg, W.will) * (a === 0 ? Math.max(0, W.unknown * (1 - W.trust * party[p] * lean[q])) : 1);
      }
    } else {
      const holder = (leader + best) & 3;
      const a = rel[p * 4 + holder];
      let mine = a === 1 ? 1 : a === -1 ? 0 : 0.4 + 0.45 * W.trust * party[p] * lean[holder];
      for (let i = 1; i <= rest; i++) {
        const q = (p + i) & 3;
        const b = rel[p * 4 + q];
        const o = overtake(q, trick[best], lg, W.will);
        if (b === -1) mine *= 1 - o;
        else if (b === 1) mine += (1 - mine) * o * W.partnerTakes;
        else mine += (0.45 - mine) * o * 0.6;
      }
      ours = mine;
    }
    let v = sum * (2 * ours - 1);
    if (foxes && t === DA && pow[t] < 60) v += ours * W.foxHome - (1 - ours) * W.foxLost;
    if (foxes && wins && tn > 0) for (let i = 0; i < tn; i++) if (trick[i] === DA && rel[p * 4 + ((leader + i) & 3)] !== 1) v += W.catchFox * ours;
    if (t === CJ && karlchen && nr >= size - 3) v -= W.charlie;
    if (pot + e + rest * 4 >= 40) v += (2 * ours - 1) * W.doko * (rest === 0 ? 1 : 0.4);
    if (pending >= 0 && p !== pending && wins) v += W.bride * ours;

    // Was die Karte später noch wert wäre
    if (nr < size - 1) {
      if (g === TRUMP) v -= W.trumpFlat + W.trumpCost * W.fade[higher[t]];
      else {
        if (higher[t] === 0 && open[g] > 0) v -= W.aceCost * (1 - NONE[open[g]]);
        if (inGroup[p * 5 + g] === 1 && inGroup[p * 5 + TRUMP] > 0) v += W.blank;
      }
    }
    if (tn === 0) {
      if (g === TRUMP) {
        v += party[p] === 1 ? W.leadTrumpRe : W.leadTrumpKo;
        v += W.leadLong * (inGroup[p * 5 + TRUMP] - open[TRUMP] / 3);
        if (t === CQ && normal && !shown[p]) v += W.showQueen;
        if (higher[t] === 0) v += W.highLead;
      } else {
        if (higher[t] > 0) v += W.leadFehl;
        v += runs[g] * W.leadAgain;
        for (let i = 1; i < 4; i++) {
          const q = (p + i) & 3;
          if (!none[q * 5 + g] || none[q * 5 + TRUMP]) continue;
          const a = rel[p * 4 + q];
          v += a === 1 ? W.leadPartnerBlank : a === -1 ? W.leadGegnerBlank : 0;
        }
      }
    }
    return v;
  }

  const options = new Uint8Array(24);
  const marks = new Float64Array(24);
  /** Bewertet alle erlaubten Blätter von p; Rückgabe = Anzahl. */
  function weighAll(p, W) {
    let n = 0;
    const lg = tn === 0 ? -1 : grp[trick[0]];
    const must = lg >= 0 && inGroup[p * 5 + lg] > 0;
    count(p, TRUMP);
    if (must) { if (lg !== TRUMP) count(p, lg); } else for (let g = 0; g < 4; g++) if (tn === 0 || g === lg || inGroup[p * 5 + g]) count(p, g);
    for (let g = must ? lg : 0; g <= (must ? lg : 4); g++) {
      if (!inGroup[p * 5 + g]) continue;
      const l = lists[g];
      for (let i = 0; i < l.length; i++) if (has[p * 24 + l[i]]) options[n++] = l[i];
    }
    if (n > 1) for (let i = 0; i < n; i++) marks[i] = judge(p, options[i], W);
    return n;
  }
  function pick(p) {
    const n = weighAll(p, brain[p]);
    let b = 0;
    for (let i = 1; i < n; i++) if (marks[i] > marks[b]) b = i;
    return options[b];
  }
  function finishGame() {
    const cards = size * 4;
    while (nr * 4 + tn < cards) { const p = (leader + tn) & 3; play(p, pick(p)); }
  }

  /* ---------------------------------------------------------------- */
  /* Abrechnung (gleiche Regeln wie game.js, aus Sicht von Re)          */
  /* ---------------------------------------------------------------- */
  const LIMIT = [0, 90, 60, 30, 0];
  function made(own, their, eyes, oppEyes, tricks, oppTricks, need) {
    if (own === 4) return oppTricks === 0;
    if (own > 0) return oppEyes < LIMIT[own];
    if (their === 4) return tricks > 0;
    if (their > 0) return eyes >= LIMIT[their];
    return eyes >= need;
  }
  /** reCall/koCall: -1 keine Ansage, 0 Re/Kontra, 1 bis 4 Absage. */
  function points(eRe, eKo, tRe, tKo, extra, alone, reCall, koCall) {
    const only = koCall >= 0 && reCall < 0;
    const re = made(reCall, koCall, eRe, eKo, tRe, tKo, only ? 120 : 121);
    const ko = !re && made(koCall, reCall, eKo, eRe, tKo, tRe, only ? 121 : 120);
    const w = re ? 1 : ko ? -1 : 0;
    let v = 0;
    const under = (e, t) => (t === 0 ? 4 : e < 30 ? 3 : e < 60 ? 2 : e < 90 ? 1 : 0);
    const uKo = under(eKo, tKo);
    const uRe = under(eRe, tRe);
    let overRe = 0; let overKo = 0;
    for (let l = 1; l <= koCall; l++) if (eRe >= 150 - 30 * l) overRe++;
    for (let l = 1; l <= reCall; l++) if (eKo >= 150 - 30 * l) overKo++;
    if (w) {
      v = 1 + uKo + uRe + overRe + overKo;
      if (reCall >= 0) v += 2 + reCall;
      if (koCall >= 0) v += 2 + koCall;
      if (w < 0 && !alone) v += 1;
      v *= w;
    } else v = uKo - uRe + overRe - overKo;
    return alone ? v : v + extra;
  }

  /* ---------------------------------------------------------------- */
  /* Vom Spielzustand zur Zahlenwelt                                    */
  /* ---------------------------------------------------------------- */
  const LEVEL = { 90: 1, 60: 2, 30: 3, 0: 4 };
  /**
   * heat, trust: wie streng Züge der anderen auf ihr Blatt schließen lassen · claim,
   * doubt: wie ernst eine Ansage zu nehmen ist (Spielraum in Augen, Rest an Zweifel) ·
   * eye: Wert eines Auges in Punkten · prior: Gewicht der Faustregel bei knappen Fragen ·
   * fox: Mindestgewinn, bevor ein Fuchs in den Stich der Gegner darf
   */
  const BELIEF = { heat: 5, trust: 1, claim: 12, doubt: 0.1, eye: 0.012, prior: 0.01, fox: 0.5 };
  /** Augen, die eine Ansage verspricht. */
  const PROMISE = [121, 151, 181, 211, 240];

  /**
   * Baut aus einer Stichprobe die Welt am Rundenanfang auf und spielt den bisherigen
   * Verlauf nach. Rückgabe: wie gut die Züge der anderen zu dieser Verteilung passen
   * (Logarithmus der Wahrscheinlichkeit), oder 0 ohne Bewertung.
   * soloMode: so tun, als spielte soloSeat dieses Solo oder 'hochzeit' (für die Vorbehaltsrunde).
   */
  function build(state, me, judgeOthers, soloMode, soloSeat) {
    const g = soloMode === 'hochzeit' ? { type: 'hochzeit', seat: soloSeat } : soloMode ? { type: 'solo', solo: soloMode, seat: soloSeat } : state.game || { type: 'normal' };
    const mode = g.type === 'solo' ? g.solo : 'D';
    const { log, opt } = state;
    size = state.size;
    second = opt.zweiteDulle;
    karlchen = opt.karlchen;
    for (let t = 0; t < 24; t++) cnt[t] = size === 10 && t % 6 === 0 ? 0 : 2;
    has.fill(0); inGroup.fill(0); queens.fill(0); shown.fill(0); gone.fill(0); none.fill(0); runs.fill(0); early.fill(0); lean.fill(0); pub.fill(0); rel.fill(0);
    for (let s = 0; s < 4; s++) for (const c of state.hands[s]) has[s * 24 + code(c)]++;
    for (const x of log) has[x.seat * 24 + code(x.card)]++;
    let pigs = false;
    if (opt.schweinchen && mode === 'D') {
      const early = log.find((x) => x.card[0] === 'D' && x.card[1] === 'A');
      for (let s = 0; s < 4; s++) if (has[s * 24 + DA] === 2) pigs = state.pigs !== null || !early;
    }
    use(table(mode, opt.dullen, pigs));
    for (let s = 0; s < 4; s++) {
      for (let t = 0; t < 24; t++) inGroup[s * 5 + grp[t]] += has[s * 24 + t];
      queens[s] = has[s * 24 + CQ];
    }
    tn = 0; best = 0; pot = 0; nr = 0; eyesRe = 0; eyesKo = 0; tricksRe = 0; tricksKo = 0; bonus = 0;
    leader = state.first; solo = -1; pending = -1; normal = g.type === 'normal';
    for (let s = 0; s < 4; s++) {
      if (normal) { party[s] = queens[s] ? 1 : -1; if (queens[s] === 2) solo = s; } else if (g.type === 'solo') { party[s] = pub[s] = s === g.seat ? 1 : -1; solo = g.seat; } else { party[s] = pub[s] = s === g.seat ? 1 : 0; pending = g.seat; }
    }
    for (let s = 0; s < 4; s++) brain[s] = g.type === 'solo' ? SOLO[mode === 'N' ? 'none' : mode === 'Q' || mode === 'J' ? 'court' : 'color'][s === g.seat ? 'alone' : 'team'] : TUNED;
    learn();
    let fit = 0;
    for (let i = 0; i <= log.length; i++) {
      for (let s = 0; s < 4; s++) if (state.saidAt[s] === i && normal) { pub[s] = state.said[s] === 're' ? 1 : -1; learn(); }
      if (i === log.length) break;
      const p = log[i].seat;
      const t = code(log[i].card);
      if (judgeOthers && p !== me) {
        const n = weighAll(p, brain[p]);
        if (n > 1) {
          let top = -1e9;
          for (let k = 0; k < n; k++) if (marks[k] > top) top = marks[k];
          let all = 0; let own = 0;
          for (let k = 0; k < n; k++) { const x = Math.exp((marks[k] - top) / BELIEF.heat); all += x; if (options[k] === t) own = x; }
          fit += Math.log(0.9 * own / all + 0.1 / n);
        }
      }
      play(p, t);
    }
    return fit * BELIEF.trust;
  }

  const pool = Array.from({ length: 1200 }, slotOf);
  const heavy = new Float64Array(1200);

  /** Zieht mögliche Verteilungen und gewichtet sie danach, wie gut sie zum Verlauf passen. */
  function imagine(sample, me, tries, keep, rng, until) {
    const states = [];
    const fits = [];
    let top = -1e9;
    for (let i = 0; i < tries; i++) {
      const state = sample();
      let fit = build(state, me, tries > keep, null, 0);
      save(pool[i]);
      if (tries > keep) {
        // Wer ansagt, glaubt daran: Verteilungen, in denen die Ansage scheitern würde, zählen weniger.
        let re = -1; let ko = -1;
        for (let s = 0; s < 4; s++) {
          if (s === me || !state.said[s]) continue;
          if (state.said[s] === 're') re = Math.max(re, state.last[s]); else ko = Math.max(ko, state.last[s]);
        }
        if (re >= 0 || ko >= 0) {
          finishGame();
          if (re >= 0) fit += Math.log(BELIEF.doubt + 1 / (1 + Math.exp((PROMISE[re] - eyesRe) / BELIEF.claim)));
          if (ko >= 0) fit += Math.log(BELIEF.doubt + 1 / (1 + Math.exp((PROMISE[ko] - eyesKo) / BELIEF.claim)));
        }
      }
      states.push(i); fits.push(fit);
      if (fit > top) top = fit;
      if (i >= 20 && Date.now() > until) break;
    }
    if (tries <= keep) { heavy.fill(1, 0, states.length); return states; }
    // Ziehen mit Gewicht, gleichmäßig gestaffelt; Mehrfachtreffer werden zu einem höheren Gewicht
    let all = 0;
    for (let i = 0; i < fits.length; i++) all += fits[i] = Math.exp(fits[i] - top);
    const out = [];
    let x = rng() * all / keep; let c = 0;
    for (let i = 0; i < fits.length; i++) {
      c += fits[i];
      let n = 0;
      while (x < c) { n++; x += all / keep; }
      if (n) { heavy[i] = n; out.push(i); }
    }
    return kit.shuffle(out, rng);
  }

  /* ---------------------------------------------------------------- */
  /* Endspiel: die letzten Karten genau ausrechnen                      */
  /* ---------------------------------------------------------------- */
  let endRe = -1; let endKo = -1;
  /** Ab so vielen offenen Karten (alle Hände zusammen) wird genau gerechnet. */
  const EXACT = 14;
  /** Bester Ausgang für Re, wenn alle vier die Karten kennen (Alpha-Beta). */
  function solve(alpha, beta) {
    if (nr === size) return points(eyesRe, eyesKo, tricksRe, tricksKo, bonus, solo >= 0, endRe, endKo) + (eyesRe - 120) * BELIEF.eye;
    const p = (leader + tn) & 3;
    const max = party[p] === 1;
    const lg = tn === 0 ? -1 : grp[trick[0]];
    const must = lg >= 0 && inGroup[p * 5 + lg] > 0;
    let value = max ? -1e9 : 1e9;
    for (let g = must ? lg : 4; g >= (must ? lg : 0); g--) {
      const k = p * 5 + g;
      if (!inGroup[k]) continue;
      const l = lists[g];
      for (let i = 0; i < l.length; i++) {
        const t = l[i];
        const h = p * 24 + t;
        if (!has[h]) continue;
        const wasLeader = leader; const wasBest = best; const wasPot = pot; const wasTn = tn;
        const a = trick[0]; const b = trick[1]; const c = trick[2]; const d = trick[3];
        const x1 = eyesRe; const x2 = eyesKo; const x3 = tricksRe; const x4 = tricksKo; const x5 = bonus;
        has[h]--; inGroup[k]--;
        if (tn === 0) { best = 0; pot = EYE[t]; trick[0] = t; } else { trick[tn] = t; pot += EYE[t]; if (beats(t, trick[best])) best = tn; }
        tn++;
        if (tn === 4) finish();
        const v = solve(alpha, beta);
        if (wasTn === 3) { nr--; eyesRe = x1; eyesKo = x2; tricksRe = x3; tricksKo = x4; bonus = x5; trick[0] = a; trick[1] = b; trick[2] = c; trick[3] = d; }
        leader = wasLeader; best = wasBest; pot = wasPot; tn = wasTn;
        has[h]++; inGroup[k]++;
        if (max) { if (v > value) value = v; if (v > alpha) alpha = v; } else { if (v < value) value = v; if (v < beta) beta = v; }
        if (alpha >= beta) return value;
      }
    }
    return value;
  }

  const callOf = (calls, side) => (calls[side] ? calls[side].level : -1);
  /** Punkte der laufenden (fertig gespielten) Welt für mich. */
  function mine(me, reCall, koCall) {
    const v = points(eyesRe, eyesKo, tricksRe, tricksKo, bonus, solo >= 0, reCall, koCall);
    return party[me] * v * (solo === me ? 3 : 1);
  }

  /**
   * Steht schon fest, wem der Stich gehört, gelten Grundsätze, die keine Stichprobe umwirft:
   * Einen fetten Stich der Gegner nimmt man mit der billigsten Karte, die reicht. Einem Gegner
   * schenkt man keine Vollen, dem Partner gibt man sie. Und von zwei Karten, die dasselbe
   * bewirken, behält man die bessere. Liefert die Blätter, die in Frage kommen.
   * share: Chance, dass der Führende im Stich mein Partner ist (zählt, solange es offen ist).
   */
  function sensible(me, list, share) {
    if (tn === 0 || pending >= 0 || list.length < 2) return list;
    const last = tn === 3;
    let holder = rel[me * 4 + ((leader + best) & 3)];
    // Unbekannt, aber eher Gegner: wie einen Gegner behandeln
    if (holder === 0 && last && (share < 0.5 || (share < 0.75 && pot >= 14 && list.some((o) => beats(o.t, trick[best]))))) holder = -1;
    let foes = 0;
    for (let i = 1; i <= 3 - tn; i++) if (rel[me * 4 + ((me + i) & 3)] === -1) foes++;
    const wins = (o) => beats(o.t, trick[best]);
    const full = (o) => EYE[o.t] >= 10;
    const court = (o) => grp[o.t] === TRUMP && pow[o.t] >= 70; // Damen, Dullen, Schweinchen
    const fox = (o) => foxes && o.t === DA && pow[DA] < 60;
    /** Streicht b, wenn eine schwächere Karte derselben Gruppe bei den Augen mindestens so gut passt. */
    const thrift = (taking, fits) => {
      list = list.filter((b) => wins(b) !== taking || (b.t === CQ && normal && !pub[me]) || !list.some((a) => wins(a) === taking && grp[a.t] === grp[b.t] && pow[a.t] < pow[b.t] && fits(EYE[a.t], EYE[b.t])));
    };
    if (last) thrift(true, (a, b) => a >= b);

    if (holder === -1 && foes === 3 - tn) {
      const taking = last ? list.filter(wins) : [];
      let own = false; // Fuchs der eigenen Seite im Stich
      if (foxes) for (let i = 0; i < tn; i++) if (trick[i] === DA && rel[me * 4 + ((leader + i) & 3)] === 1) own = true;
      if (taking.length) {
        const low = Math.min(...taking.map((o) => pow[o.t]));
        const cheap = taking.some((o) => !court(o)) ? taking.filter((o) => !court(o)) : taking.filter((o) => pow[o.t] === low);
        const dear = grp[cheap[0].t] === TRUMP && pow[cheap[0].t] >= 80; // nur mit der Dulle zu haben
        if (own || pot >= (dear ? 14 : 12)) return cheap;
        list = list.filter((o) => !wins(o) || cheap.includes(o));
      }
      thrift(false, (a, b) => a <= b);
      // Keine Volle, solange etwas Kleines geht; beim Bedienen von Trumpf zählen dazu auch Herz- und Karo-Dame
      const small = list.filter((o) => !wins(o) && !full(o) && (!court(o) || pow[o.t] < 72));
      list = list.filter((o) => wins(o) || !full(o) || !small.some((a) => !court(a) || grp[a.t] === grp[o.t]));
      // Den Fuchs erst recht nicht, außer es bliebe nur die Dulle
      if (list.some((o) => !fox(o) && (grp[o.t] !== TRUMP || pow[o.t] < 80))) list = list.filter((o) => !fox(o) || wins(o));
    } else if (holder === 1 && last) {
      if (list.some(fox)) return list.filter(fox);
      // Den Partner nur überstechen, wenn damit eine Volle nach Hause kommt
      const under = list.filter((o) => !wins(o) || (full(o) && !court(o)));
      if (under.length) list = under;
      thrift(false, (a, b) => a >= b);
      if (list.some((o) => EYE[o.t] === 10 && !court(o))) list = list.filter((o) => full(o) && !court(o));
    }
    return list;
  }

  /** Spielt jede erlaubte Karte in allen Verteilungen aus. */
  function explore(me, worlds, calls, until) {
    const re = callOf(calls, 're');
    const ko = callOf(calls, 'kontra');
    load(pool[worlds[0]]);
    const n = weighAll(me, brain[me]);
    let list = Array.from(options.subarray(0, n), (t, i) => ({ t, sum: 0, w: 0, hint: n > 1 ? marks[i] : 0, ends: [] }));
    // Ein Fuchs im Stich der Gegner muss sich deutlich lohnen, nicht nur im Mittel der Stichproben
    const risky = foxes && tn > 0 && rel[me * 4 + ((leader + best) & 3)] === -1 && !beats(DA, trick[best]);
    const open_ = size * 4 - nr * 4 - tn;
    const exact = open_ <= EXACT && pending < 0;
    const holder = (leader + best) & 3;
    let mates = 0; let all = 0;
    for (const i of worlds) { all += heavy[i]; if (pool[i].i[holder] === party[me]) mates += heavy[i]; }
    const calm = sensible(me, list, mates / all);
    if (open_ > 12) list = calm; // in den letzten drei Stichen darf die genaue Rechnung widersprechen
    endRe = re; endKo = ko;
    if (exact && open_ > 12) worlds = worlds.slice(0, 250);
    const cut = Math.max(12, worlds.length / 4 | 0);
    for (let i = 0; i < worlds.length; i++) {
      const slot = pool[worlds[i]];
      const w = heavy[worlds[i]];
      for (const o of list) {
        load(slot);
        play(me, o.t);
        if (exact) {
          o.sum += party[me] * solve(-1e9, 1e9) * (solo === me ? 3 : 1) * w; o.w += w;
          continue;
        }
        finishGame();
        const v = mine(me, re, ko) + party[me] * (eyesRe - 120) * BELIEF.eye;
        o.sum += v * w; o.w += w;
        o.ends.push([w, eyesRe, eyesKo, tricksRe, tricksKo, bonus, solo, party[me]]);
      }
      // Nach einem Teil der Welten nur noch die aussichtsreichen Karten weiterverfolgen
      if (list.length > 3 && (i + 1) % cut === 0) {
        list.sort((a, b) => b.sum / b.w - a.sum / a.w);
        const lead = list[0].sum / list[0].w;
        list = list.filter((o, k) => k < 3 || lead - o.sum / o.w < 0.5 * cut / (i + 1) * 2);
      }
      if ((i & 7) === 7 && Date.now() > until) break;
    }
    // Bei fast gleichem Ergebnis entscheidet die Faustregel, nicht der Zufall der Stichprobe
    const score = (o) => o.sum / o.w + BELIEF.prior * o.hint - (risky && o.t === DA ? BELIEF.fox : 0);
    list.sort((a, b) => score(b) - score(a));
    // Gegen die Grundsätze nur mit deutlichem Vorteil
    const plain = list.findIndex((o) => calm.includes(o));
    if (plain > 0 && score(list[0]) - score(list[plain]) < 0.5) list.unshift(...list.splice(plain, 1));
    return list;
  }

  /** Was brächte die nächste Ansage im Mittel, wenn ich danach so weiterspiele? */
  function callGain(ends, me, calls, action) {
    const re = callOf(calls, 're');
    const ko = callOf(calls, 'kontra');
    const next = action === 're' || action === 'kontra' ? 0 : LEVEL[action];
    let sum = 0; let all = 0;
    for (const [w, eRe, eKo, tRe, tKo, extra, alone, side] of ends) {
      const f = side * (alone === me ? 3 : 1);
      const before = points(eRe, eKo, tRe, tKo, extra, alone >= 0, re, ko);
      const after = points(eRe, eKo, tRe, tKo, extra, alone >= 0, side > 0 ? next : re, side > 0 ? ko : next);
      sum += w * f * (after - before); all += w;
    }
    return sum / all;
  }

  /**
   * Gegen eine Absage der anderen Seite sagt man nur an, wenn schon etwas dafür spricht:
   * die Hälfte der nötigen Augen liegt bei mir und bekannten Partnern, oder das Restblatt
   * hat drei der höchsten Trümpfe.
   */
  function backed(state, me, action) {
    const theirs = action === 're' ? state.calls.kontra : action === 'kontra' ? state.calls.re : null;
    if (!theirs || theirs.level < 1) return true;
    load(pool[0]);
    let eyes = 0; let high = 0;
    for (let s = 0; s < 4; s++) if (rel[me * 4 + s] === 1) eyes += state.eyes[s];
    for (let t = 0; t < 24; t++) if (grp[t] === TRUMP && pow[t] >= 72) high += has[me * 24 + t];
    if (theirs.level === 4) return eyes > 0;
    return eyes >= LIMIT[theirs.level] / 2 || (theirs.level === 1 && high >= 3);
  }

  /** Mittlere Punkte in der Vorbehaltsrunde für ein Solo (oder das Normalspiel mit mode = null). */
  function forecast(states, me, mode) {
    let sum = 0; let wins = 0;
    for (const state of states) {
      build(state, me, false, mode, me);
      finishGame();
      sum += mine(me, -1, -1);
      if (eyesRe > 120) wins++;
    }
    return { mean: sum / states.length, wins: wins / states.length };
  }

  const SKILL = {
    1: { ms: 60 },
    2: { tries: 9, keep: 9, ms: 110, bid: 24, call: 0.9, solo: 3 },
    3: { tries: 1200, keep: 600, ms: 330, bid: 150, call: 0.3, solo: 0.5 },
  };

  return {
    choose({ view, legal, seat, level, rng, sample }) {
      const skill = SKILL[level] || SKILL[2];
      const until = Date.now() + skill.ms;

      if (view.phase === 'vorbehalt') {
        const can = (id) => legal.some((a) => a.id === id);
        const plain = can('hochzeit') ? 'hochzeit' : 'gesund';
        if (level === 1 && !can('zurueck')) return plain;
        const states = Array.from({ length: skill.bid || 12 }, () => sample());
        let top = null;
        for (const m of ['Q', 'J', 'C', 'S', 'H', 'D', 'N']) {
          const f = forecast(states, seat, m);
          if (!top || f.mean > top.mean) top = { ...f, m };
        }
        if (can('zurueck')) return `solo:${top.m}`;
        const base = forecast(states, seat, can('hochzeit') ? 'hochzeit' : null).mean;
        if (top.wins >= 0.6 && top.mean > base + skill.solo) return 'solo';
        if (level === 3 && can('hochzeit')) {
          // Stilles Solo nur mit einem Blatt, das auch allein klar gewinnt
          const quiet = forecast(states, seat, null);
          if (quiet.wins >= 0.75 && quiet.mean > base + 2) return 'gesund';
        }
        return plain;
      }

      const cards = legal.filter((a) => a.card);
      const call = legal.find((a) => a.id.startsWith('sagen:'));
      const chosen = (t) => cards.find((a) => code(a.card) === t).id;
      const state = sample();

      if (level === 1) {
        if (rng() < 0.2) return rng.pick(cards).id;
        build(state, seat, false, null, 0);
        const n = weighAll(seat, brain[seat]);
        if (n === 1) return cards[0].id;
        let b = 0; let top = -1e9;
        for (let i = 0; i < n; i++) { const v = marks[i] + (rng() + rng() - 1) * 14; if (v > top) { top = v; b = i; } }
        return chosen(options[b]);
      }

      const worlds = imagine(sample, seat, skill.tries, skill.keep, rng, until - skill.ms * 0.6);
      const found = explore(seat, worlds, state.calls, until);
      if (call && found[0].ends.length) {
        const what = call.id.slice(6);
        let gain = callGain(found[0].ends, seat, state.calls, what);
        if (!backed(state, seat, what)) gain = Math.min(gain, 0);
        const left = state.hands[seat].length;
        const last = state.game.type === 'hochzeit' ? left <= state.size - 1 - (state.game.clarified - 1) - (LEVEL[what] || 0) : left <= state.size - 1 - (LEVEL[what] || 0);
        if (gain > (last ? skill.call : skill.call + 0.9)) return call.id;
      }
      return chosen(found[0].t);
    },
    /** Nur für tests/doppelkopf.test.js: prüft, dass der Rechenkern wie game.js abrechnet. */
    _lab: { build, mine },
  };
};
