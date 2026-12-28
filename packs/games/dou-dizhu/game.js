/*
 * Dou Dizhu: Einer ist der Gutsherr, die anderen (die Bauern) spielen zusammen gegen ihn.
 * Zu dritt mit 54 Karten, zu viert mit zwei Kartenspielen (108).
 *
 * state.phase:  zeigen   → Hausregel: Wer mag, legt sein Blatt schon vor dem Bieten offen hin (alle gleichzeitig)
 *               bieten   → reihum 1, 2, 3 oder Rufen und Rauben
 *               neu      → niemand wollte, es wird neu gegeben (automatisch)
 *               nehmen   → der Gutsherr nimmt die Zusatzkarten (automatisch, mit Pause)
 *               offen    → Hausregel: Der Gutsherr darf sein Blatt offen hinlegen
 *               doppeln  → Hausregel: reihum verdoppeln
 *               spiel    → state.turn legt etwas Höheres oder passt
 *               raeumen  → niemand kommt darüber (automatisch)
 *               ende
 *
 * Eine Kombination ist { g, m, a, r, n, b }: m Ränge hintereinander mit je g gleichen Karten, ab Rang r (0 = Drei),
 * dazu Beigaben (a: 0 keine, 1 einzelne Karten, 2 Paare), zusammen n Karten. b ist die Kraft einer Bombe, sonst 0.
 * So sind Folge, Paarfolge und Flugzeug nur verschiedene g. read() erkennt sie, moves() findet alle, die eine Hand hergibt,
 * plan() zerlegt eine Hand in möglichst wenige und möglichst starke Kombinationen.
 */
export default (kit) => {
  const { show, hide } = kit;
  const ORDER = '3456789TJQKA2'; const ACE = 11; const TWO = 12; const BLACK = 13; const RED = 14;
  const BRAKE = 160;                                               // Notbremse: So oft tippt niemand in einer Runde vergeblich Karten an
  const WORDS = [
    ['Drei', 'Dreien', 'three', 'threes'], ['Vier', 'Vieren', 'four', 'fours'], ['Fünf', 'Fünfen', 'five', 'fives'], ['Sechs', 'Sechsen', 'six', 'sixes'], ['Sieben', 'Siebenen', 'seven', 'sevens'],
    ['Acht', 'Achten', 'eight', 'eights'], ['Neun', 'Neunen', 'nine', 'nines'], ['Zehn', 'Zehnen', 'ten', 'tens'], ['Bube', 'Buben', 'jack', 'jacks'], ['Dame', 'Damen', 'queen', 'queens'],
    ['König', 'Könige', 'king', 'kings'], ['Ass', 'Asse', 'ace', 'aces'], ['Zwei', 'Zweien', 'two', 'twos'], ['schwarzer Joker', 'schwarze Joker', 'black joker', 'black jokers'], ['roter Joker', 'rote Joker', 'red joker', 'red jokers'],
  ];
  const COUNT = { de: ['', 'eine', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf'], en: ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'] };
  const num = (n, l) => COUNT[l][n] || String(n);
  const up = (text) => text[0].toUpperCase() + text.slice(1);
  const s = (i) => `{s${i}}`;

  /** Rang einer Karte: 0 = Drei … 11 = Ass, 12 = Zwei, 13 = schwarzer, 14 = roter Joker. */
  const at = (c) => (c[0] === 'X' ? (c[1] === '1' ? RED : BLACK) : ORDER.indexOf(c[1]));
  const isWild = (R, c) => R.weich.length > 0 && R.weich.includes(at(c));
  const drop = (list, cards) => list.filter((c) => !cards.includes(c));
  const arrange = (R, hand) => hand.slice().sort((a, b) => isWild(R, b) - isWild(R, a) || at(a) - at(b) || (a < b ? -1 : 1));   // weiche Karten links, dann von niedrig nach hoch
  /** Anzahl je Rang und weiche Karten für sich. */
  function tally(R, cards) { const c = new Array(15).fill(0); let w = 0; for (const x of cards) { const i = at(x); if (R.weich.length && R.weich.includes(i)) w += 1; else c[i] += 1; } return { c, w }; }

  /* ------------------------------------------------------- Kombinationen */
  /** Kraft einer Bombe: erst die Größe, dann rein weich vor echt vor weich gemischt, dann der Rang. */
  const power = (n, hard, r) => n * 1000 + hard * 100 + r + 1;
  const ROCKET = 1e9; const CHAIN = 1e6;

  /** Passt das Muster ab Rang r? c und w sind genau die ausgewählten Karten, die Anzahl stimmt schon. */
  function fits(R, c, w, g, m, a, r) {
    let need = 0; for (let i = r; i < r + m; i++) { if (c[i] > g) return false; need += g - c[i]; }
    if (need > w || (need && r > TWO)) return false;                // Joker kann niemand ersetzen
    if (m === 1 && need === g && !R.weich.includes(r)) return false; // lauter weiche Karten zählen als sie selbst
    if (!a) return true;
    let odd = 0;
    for (let j = 0; j < 15; j++) {
      if (!c[j] || (j >= r && j < r + m)) continue;
      if (a === 1) { if (!R.gleich && c[j] > 1) return false; } else { if (c[j] > 2 || (c[j] === 1 && j > TWO)) return false; odd += c[j] % 2; }
    }
    if (a === 1) return R.beide || !c[BLACK] || !c[RED];
    return odd <= w - need;
  }

  /** Was können diese Karten sein? Je Art das Höchste. Leer heißt: keine Kombination. */
  function read(R, cards) {
    const n = cards.length; if (!n) return []; const { c, w } = tally(R, cards); const out = [];
    if (c[BLACK] === R.decks && c[RED] === R.decks && n === 2 * R.decks) return [{ g: 0, m: 1, a: 0, r: RED, n, b: ROCKET }];
    const ranks = c.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
    if (n >= 4 && (n === 4 || R.lang) && ranks.length < 2 && (ranks[0] ?? 0) <= TWO) { const r = ranks.length ? ranks[0] : Math.max(...cards.map(at)); out.push({ g: 4, m: 1, a: 0, r, n, b: power(n, ranks.length ? (w ? 0 : 1) : 2, r) }); }
    const add = (g, m, a) => { for (let r = m > 1 ? TWO - m : g < 3 ? RED : TWO; r >= 0; r--) if (fits(R, c, w, g, m, a, r)) { out.push(g === 4 && !a ? { g, m, a, r, n, b: CHAIN * m + r } : { g, m, a, r, n, b: 0 }); return; } };
    if (R.kette && n >= 8 && n % 4 === 0) add(4, n / 4, 0);
    if (n === 1 || (n >= 5 && n <= 12)) add(1, n, 0);
    if (n === 2 || (n >= 6 && n % 2 === 0 && n <= 24)) add(2, n / 2, 0);
    if (n % 3 === 0) add(3, n / 3, 0);
    if (R.drei & 1 && n % 4 === 0) add(3, n / 4, 1);
    if (R.drei & 2 && n % 5 === 0) add(3, n / 5, 2);
    if (R.vier & 1 && n === 6) add(4, 1, 1);
    if (R.vier & 2 && n === 8) add(4, 1, 2);
    return out;
  }
  const same = (x, y) => x.g === y.g && x.m === y.m && x.a === y.a && !x.b === !y.b;
  /** Kürzel der Art. Dieselben Karten können mit weichen Karten vieles sein, aber jede Art nur einmal. */
  const kindOf = (x) => (x.b >= ROCKET ? 'r' : x.b >= CHAIN ? 'k' : x.b ? 'b' : `${x.g}${x.a}`);
  const beats = (x, top) => (x.b ? !top.b || x.b > top.b : !top.b && same(x, top) && x.r > top.r);
  /** Womit könnten diese Karten jetzt gelegt werden? Was genau zur Frage passt, steht vorn. */
  function match(R, cards, top) { const all = read(R, cards); return top ? all.filter((x) => beats(x, top)).sort((x, y) => same(y, top) - same(x, top)) : all; }

  /**
   * Alle Kombinationen, die in einer Hand stecken und top schlagen (ohne top: alle). Zu jedem Kern nur die billigsten
   * Beigaben. cost(rang) sagt, wie ungern eine einzelne Karte (oder mit true ein Paar) hergegeben wird.
   * use nennt, was gebraucht wird: Karten je Rang und weiche Karten.
   */
  function moves(R, c, w, top, cost) {
    const out = []; const total = kit.sum(c) + w;
    const push = (x, use, wild) => { if (!top || beats(x, top)) out.push({ ...x, use, wild }); };
    const core = (g, m, r, wild) => { const use = new Array(15).fill(0); for (let i = r; i < r + m; i++) use[i] = Math.min(c[i], g); return { use, wild }; };
    const lack = (g, m, r) => { let need = 0; for (let i = r; i < r + m; i++) if (c[i] < g) need += g - c[i]; return need; };
    const kind = (g, m, a) => {
      const extra = a ? (g === 3 ? m : 2) : 0; const n = g * m + extra * a; if (n > total) return;
      for (let r = top && !top.b && same(top, { g, m, a, b: 0 }) ? top.r + 1 : 0; r <= (m > 1 ? TWO - m : g < 3 ? RED : TWO); r++) {
        const need = lack(g, m, r); if (need > w || (need && r > TWO) || (m === 1 && need === g && !R.weich.includes(r))) continue;
        const x = core(g, m, r, need); if (a && !wings(R, c, w, x, r, m, extra, a, cost)) continue;
        push({ g, m, a, r, n, b: 0 }, x.use, x.wild);
      }
    };
    if (top && !top.b) kind(top.g, top.m, top.a);
    else if (!top) {
      kind(1, 1, 0); kind(2, 1, 0); for (let m = 5; m <= 12; m++) kind(1, m, 0); for (let m = 3; m <= 12; m++) kind(2, m, 0);
      for (let m = 1; m <= 12 && 3 * m <= total; m++) { kind(3, m, 0); if (R.drei & 1) kind(3, m, 1); if (R.drei & 2) kind(3, m, 2); }
      if (R.vier & 1) kind(4, 1, 1); if (R.vier & 2) kind(4, 1, 2);
    }
    for (let r = 0; r <= TWO; r++) {
      const most = c[r] + w; if (most < 4 || (!c[r] && !R.weich.includes(r))) continue;
      for (let n = 4; n <= (R.lang ? most : 4); n++) { const own = Math.min(c[r], n); const use = new Array(15).fill(0); use[r] = own; push({ g: 4, m: 1, a: 0, r, n, b: power(n, own ? (own < n ? 0 : 1) : 2, r) }, use, n - own); }
    }
    if (R.kette) for (let m = 2; m <= 6 && 4 * m <= total; m++) for (let r = 0; r <= TWO - m; r++) { const need = lack(4, m, r); if (need <= w) push({ g: 4, m, a: 0, r, n: 4 * m, b: CHAIN * m + r }, core(4, m, r, need).use, need); }
    if (c[BLACK] === R.decks && c[RED] === R.decks) { const use = new Array(15).fill(0); use[BLACK] = use[RED] = R.decks; push({ g: 0, m: 1, a: 0, r: RED, n: 2 * R.decks, b: ROCKET }, use, 0); }
    return out;
  }
  /** Sucht die billigsten Beigaben und trägt sie in x.use ein. false, wenn es nicht genug gibt. */
  function wings(R, c, w, x, r, m, extra, a, cost) {
    const free = w - x.wild; const list = []; const price = (j, pair) => (cost ? cost(j, pair) : j);
    for (let j = 0; j < 15; j++) {
      if (j >= r && j < r + m) continue;
      if (a === 1) for (let k = 0; k < (R.gleich ? c[j] : Math.min(1, c[j])); k++) list.push({ j, p: price(j, false) + k * 0.5, own: 1, wild: 0 });
      else if (c[j] > 1) list.push({ j, p: price(j, true), own: 2, wild: 0 }); else if (c[j] === 1 && j <= TWO && free) list.push({ j, p: price(j, false) + 40, own: 1, wild: 1 });
    }
    for (let k = 0; k < Math.floor(free / a); k++) list.push({ j: -1, p: 60 + k, own: 0, wild: a });
    list.sort((y, z) => y.p - z.p); let left = extra; let wild = x.wild; let joker = -1;
    for (const y of list) {
      if (!left) break; if (wild + y.wild > w) continue; if (a === 1 && y.j > TWO && !R.beide) { if (joker >= 0 && joker !== y.j) continue; joker = y.j; }
      if (y.j >= 0) x.use[y.j] += y.own; wild += y.wild; left -= 1;
    }
    x.wild = wild; return !left;
  }
  /** Die Karten einer Hand zu einem Zug aus moves(). */
  function pickCards(R, hand, x) { const left = x.use.slice(); let { wild } = x; return hand.filter((c) => { if (isWild(R, c)) { if (!wild) return false; wild -= 1; return true; } const i = at(c); if (!left[i]) return false; left[i] -= 1; return true; }); }

  /* ------------------------------------------------------------ Zerlegen */
  /*
   * Eine gute Hand braucht wenige Züge und hat hohe Karten, mit denen man wieder nach vorn kommt. Jede Gruppe zählt deshalb
   * ihren Rang (die Zehn ist null) und kostet sieben für den Zug.
   */
  const TURN = 7; const worth = (g, m, r) => (m > 1 ? (g === 3 ? (r + m - 1) / 2 : Math.max(0, r + m - 8)) : r - 7);
  const bombWorth = (n, r) => 9 + r * 0.4 + (n - 4) * 3;
  let book = { sig: '', map: new Map() };
  /** Zerlegt c (ohne weiche Karten) in Gruppen: { v, groups }. x nennt die Ränge der Beigaben. Ergebnisse werden gemerkt. */
  function plan(R, c) {
    const sig = `${R.drei}${R.gleich}${R.decks}`; if (book.sig !== sig || book.map.size > 60000) book = { sig, map: new Map() };
    let key = 0; for (let i = 0; i < 15; i++) key = key * 9 + c[i]; const old = book.map.get(key); if (old) return old;
    const left = c.slice(); const runs = []; let best = null; let nodes = 0; const one = []; const two = [];
    const leaf = () => {
      let v = 0; let three = 0; one.length = two.length = 0; const jokers = left[BLACK] === R.decks && left[RED] === R.decks;
      for (let i = 0; i < 15; i++) {
        const k = left[i]; if (!k || (jokers && i > TWO)) continue;
        if (k === 1) { one.push(i); v += i - 7 - TURN; } else if (k === 2) { two.push(i); v += i - 7 - TURN; } else if (k === 3) { three += 1; v += i - 7 - TURN; } else v += bombWorth(k, i) - TURN;
      }
      if (jokers) v += 20 - TURN;
      for (const x of runs) v += worth(x.g, x.m, x.r) - TURN;
      // Beigaben: die niedrigsten einzelnen Karten und Paare verschwinden bei den Drillingen
      let p = 0; let q = 0; const gain = (i) => (i <= 10 ? 14 - i : 0); const extra = [];
      const hang = (m) => {
        let a1 = 0; let a2 = 0; if (R.drei & 1 && p + m <= one.length) for (let k = 0; k < m; k++) { const x = gain(one[p + k]); if (!x) { a1 = 0; break; } a1 += x; }
        if (R.drei & 2 && q + m <= two.length) for (let k = 0; k < m; k++) { const x = gain(two[q + k]); if (!x) { a2 = 0; break; } a2 += x; }
        if (!a1 && !a2) return null; if (a1 >= a2) { v += a1; p += m; return { a: 1, x: one.slice(p - m, p) }; } v += a2; q += m; return { a: 2, x: two.slice(q - m, q) };
      };
      for (const x of runs) extra.push(x.g === 3 ? hang(x.m) : null); const loose = []; for (let k = 0; k < three; k++) loose.push(hang(1));
      if (best && v <= best.v) return;
      const groups = runs.map((x, k) => ({ g: x.g, m: x.m, r: x.r, a: extra[k]?.a || 0, n: x.g * x.m + (extra[k] ? extra[k].a * x.m : 0), b: 0, x: extra[k]?.x || null })); let t = 0;
      for (let i = 0; i < 15; i++) {
        const k = left[i]; if (!k || (jokers && i > TWO)) continue;
        if (k === 1) { if (one.indexOf(i) >= p) groups.push({ g: 1, m: 1, r: i, a: 0, n: 1, b: 0, x: null }); } else if (k === 2) { if (two.indexOf(i) >= q) groups.push({ g: 2, m: 1, r: i, a: 0, n: 2, b: 0, x: null }); } else if (k === 3) { const e = loose[t++]; groups.push({ g: 3, m: 1, r: i, a: e?.a || 0, n: 3 + (e?.a || 0), b: 0, x: e?.x || null }); } else groups.push({ g: 4, m: 1, r: i, a: 0, n: k, b: power(k, 1, i), x: null });
      }
      if (jokers) groups.push({ g: 0, m: 1, r: RED, a: 0, n: 2 * R.decks, b: ROCKET, x: null });
      best = { v, groups };
    };
    const walk = (i) => {
      while (i < ACE && !left[i]) i += 1; if (i >= ACE) { leaf(); return; }
      nodes += 1;
      if (nodes < 500) for (const [g, least] of [[1, 5], [3, 2], [2, 3]]) {
        let m = 0; while (i + m <= ACE && left[i + m] >= g) m += 1;
        for (; m >= least; m--) { for (let k = i; k < i + m; k++) left[k] -= g; runs.push({ g, m, r: i }); walk(i); runs.pop(); for (let k = i; k < i + m; k++) left[k] += g; }
      }
      walk(i + 1);
    };
    walk(0); book.map.set(key, best); return best;
  }
  /** Gibt weiche Karten dahin, wo sie der Hand am meisten helfen. */
  function settle(R, c, w) {
    const d = c.slice();
    for (; w > 4; w--) { let to = TWO; for (let r = 0; r <= TWO; r++) if (d[r] < 4 && (d[to] > 3 || d[r] >= d[to])) to = r; d[to] += 1; }   // sehr viele: erst Bomben auffüllen, das geht schnell
    for (; w > 0; w--) { let best = -1e9; let to = TWO; for (let r = 0; r <= TWO; r++) { if (d[r] > 7 || (d[r] > 3 && !R.lang)) continue; d[r] += 1; const { v } = plan(R, d); d[r] -= 1; if (v > best) { best = v; to = r; } } d[to] += 1; }
    return d;
  }
  /** Wie ungern gibt eine Hand eine Karte (oder ein Paar) eines Rangs her? Für Beigaben. */
  function costs(R, c, w) {
    const one = c.map((_, i) => 60 + i); const two = one.slice(); const high = (r) => (r >= TWO ? 30 : 0);
    for (const x of plan(R, w ? settle(R, c, w) : c).groups) {
      const deep = x.m > 1 ? 34 : x.b ? 50 : 0;
      for (let r = x.r; r < x.r + x.m; r++) if (x.g) { one[r] = Math.min(one[r], (deep || [0, 0, 15, 24][x.g]) + r + high(r)); if (x.g > 1) two[r] = Math.min(two[r], (deep || [0, 0, 0, 28][x.g]) + r + high(r)); }
      for (const r of x.x || []) { one[r] = Math.min(one[r], (x.a > 1 ? 15 : 0) + r + high(r)); if (x.a > 1) two[r] = r + high(r); }
    }
    return (r, pair) => (pair ? two[r] : one[r]);
  }
  /** Vorschläge, die besten zuerst: Was lässt die beste Hand übrig? Bomben stehen hinten. */
  function ideas(R, hand, top) {
    const { c, w } = tally(R, hand); const cost = costs(R, c, w); let list = moves(R, c, w, top, cost); const whole = hand.length;
    if (!top) {
      const groups = plan(R, settle(R, c, w)).groups; const fit = (x) => groups.some((y) => same(x, y) && x.r === y.r && x.n === y.n) || (x.b === 0 && x.n === whole); const some = list.filter(fit); if (some.length) list = some;
    }
    const after = (x) => { const d = c.map((k, i) => k - x.use[i]); return x.n === whole ? 1e6 : plan(R, settle(R, d, w - x.wild)).v - (x.b ? 1000 : 0); };
    return (top ? list.map((x) => ({ x, v: after(x) })).sort((y, z) => z.v - y.v) : list.map((x) => ({ x, v: x.n === whole ? 1e6 : (x.b ? -1000 : 0) - x.r + x.n * 0.3 })).sort((y, z) => z.v - y.v)).map(({ x }) => x);
  }
  const canBeat = (R, hand, top) => { const { c, w } = tally(R, hand); return moves(R, c, w, top).length > 0; };
  /** Welche Karten kommen für eine Antwort auf top überhaupt in Frage? Als Beigabe geht fast alles. */
  function useful(R, hand, top) {
    const { c, w } = tally(R, hand); const ok = new Set(); for (const x of moves(R, c, w, top)) { if (x.a) return new Set(hand); for (let r = x.r; r < x.r + x.m; r++) ok.add(r); if (!x.g) ok.add(BLACK); }
    return new Set(hand.filter((h) => isWild(R, h) || ok.has(at(h))));
  }

  /* -------------------------------------------------------------- Namen */
  const short = (r, l) => (r < 8 ? String(r + 3) : up(WORDS[r][l === 'de' ? 0 : 2]));
  const span = (x, l) => `${short(x.r, l)} ${l === 'de' ? 'bis' : 'to'} ${short(x.r + x.m - 1, l)}`;
  /** „Paar Neunen“, „Folge 5 bis 9“, „Flugzeug 7 bis 8 mit 2 Karten“ */
  function nameOf(x) {
    const many = { de: WORDS[x.r][1], en: WORDS[x.r][3] }; const k = x.g === 3 ? x.m : 2;
    if (x.b >= ROCKET) return { de: 'Rakete', en: 'Rocket' };
    if (x.b >= CHAIN) return { de: `Bombenkette ${span(x, 'de')}`, en: `Bomb chain ${span(x, 'en')}` };
    if (x.b) return x.n === 4 ? { de: `Bombe aus ${many.de}`, en: `Bomb of ${many.en}` } : { de: `Bombe aus ${num(x.n, 'de')} ${many.de}`, en: `Bomb of ${num(x.n, 'en')} ${many.en}` };
    if (x.m > 1) { const wing = x.a ? { de: ` mit ${k} ${x.a > 1 ? 'Paaren' : 'Karten'}`, en: ` with ${k} ${x.a > 1 ? 'pairs' : 'cards'}` } : { de: '', en: '' }; const kind = [null, ['Folge', 'Straight'], ['Paarfolge', 'Pair run'], ['Flugzeug', 'Plane']][x.g]; return { de: `${kind[0]} ${span(x, 'de')}${wing.de}`, en: `${kind[1]} ${span(x, 'en')}${wing.en}` }; }
    if (x.g === 1) return { de: up(WORDS[x.r][0]), en: up(WORDS[x.r][2]) };
    if (x.g === 2) return { de: `Paar ${many.de}`, en: `Pair of ${many.en}` };
    if (x.g === 3) return { de: `Drilling ${many.de}${['', ' mit Karte', ' mit Paar'][x.a]}`, en: `Three ${many.en}${['', ' with a card', ' with a pair'][x.a]}` };
    return { de: `Vierling ${many.de} mit 2 ${x.a > 1 ? 'Paaren' : 'Karten'}`, en: `Four ${many.en} with 2 ${x.a > 1 ? 'pairs' : 'cards'}` };
  }
  /** Was muss man legen, um top zu schlagen? */
  function wanted(x) {
    const many = { de: WORDS[x.r][1], en: WORDS[x.r][3] }; const wing = x.a ? (x.g === 3 && x.m === 1 ? { de: x.a > 1 ? ' mit Paar' : ' mit Karte', en: x.a > 1 ? ' with a pair' : ' with a card' } : { de: ` mit ${x.g === 3 ? x.m : 2} ${x.a > 1 ? 'Paaren' : 'Karten'}`, en: ` with ${x.g === 3 ? x.m : 2} ${x.a > 1 ? 'pairs' : 'cards'}` }) : { de: '', en: '' };
    if (x.b >= ROCKET) return { de: 'Die Rakete schlägt niemand', en: 'Nothing beats the rocket' };
    if (x.b) return { de: 'Nur eine höhere Bombe oder die Rakete', en: 'Only a higher bomb or the rocket' };
    if (x.m > 1) return { de: `${[null, 'Folge', 'Paarfolge', 'Flugzeug'][x.g]}${x.a ? wing.de : ` aus ${x.m} ${[null, 'Karten', 'Paaren', 'Drillingen'][x.g]}`}, höher als ${span(x, 'de')}`, en: `${[null, 'Straight', 'Pair run', 'Plane'][x.g]}${x.a ? wing.en : ` of ${x.m} ${[null, 'cards', 'pairs', 'triplets'][x.g]}`}, above ${span(x, 'en')}` };
    if (x.g === 1) return { de: `Eine Karte, höher als ${x.r > TWO ? 'der schwarze Joker' : up(WORDS[x.r][0])}`, en: `One card, higher than ${x.r > TWO ? 'the black joker' : `${x.r === 5 || x.r === ACE ? 'an' : 'a'} ${WORDS[x.r][2]}`}` };
    return { de: `${[null, null, 'Ein Paar', 'Ein Drilling', 'Ein Vierling'][x.g]}${wing.de}, höher als ${many.de}`, en: `${[null, null, 'A pair', 'A triplet', 'Four of a kind'][x.g]}${wing.en}, higher than ${many.en}` };
  }

  /** Warum geht diese Auswahl nicht? */
  function fault(state) {
    const { pick, top, regel: R } = state; const no = (de, en) => ({ de, en }); const all = read(R, pick);
    if (all.length) {
      if (top.b) return all.some((x) => x.b) ? no('Die Bombe ist zu niedrig', 'That bomb is too low') : no('Eine Bombe schlägt nur eine höhere Bombe oder die Rakete', 'Only a higher bomb or the rocket beats a bomb');
      const x = all.find((y) => same(y, top)); if (x) return no(`Zu niedrig: ${wanted(top).de}`, `Too low: ${wanted(top).en}`);
      const run = all.find((y) => y.g === top.g && y.a === top.a && y.m > 1 && top.m > 1); if (run) return no(`Es müssen genauso viele Karten sein: ${top.n}`, `It takes the same number of cards: ${top.n}`);
      return no(`Andere Art. Gefragt: ${wanted(top).de}`, `Wrong kind. Needed: ${wanted(top).en}`);
    }
    const { c, w } = tally(R, pick); const n = pick.length; const ranks = c.map((x, i) => (x ? i : -1)).filter((i) => i >= 0); const most = Math.max(...c); const least = Math.min(...ranks.map((i) => c[i])); const low = ranks[0]; const high = ranks.at(-1); const inner = ranks.filter((i) => i <= ACE);
    if (most + w >= 4 && ranks.length > 1) { if (!R.vier) return no('Ein Vierling geht hier nur allein, als Bombe', 'Four of a kind can only be played on its own here, as a bomb'); if (n < 6 || n > 8) return no(R.vier === 2 ? 'Zu einem Vierling gehören zwei Paare' : 'Zu einem Vierling gehören genau zwei Beigaben, sonst leg ihn allein als Bombe', R.vier === 2 ? 'Four of a kind takes two pairs' : 'Four of a kind takes exactly two extras, or play it alone as a bomb'); }
    if (c[BLACK] && c[RED] && n > 2) return R.decks > 1 ? no('Die Rakete sind alle vier Joker zusammen', 'The rocket is all four jokers together') : no('Beide Joker zusammen gehen nur als Rakete, ohne andere Karten', 'Both jokers together only go as a rocket, without other cards');
    if (R.decks > 1 && ranks.length && low > TWO) return no('Ein Paar Joker braucht zwei gleiche. Die Rakete sind alle vier', 'A pair of jokers must match. The rocket is all four');
    if (most === 3 && ranks.length > 1) {
      if (!(R.drei & 3)) return no('Drillinge gehen hier nur ohne Beigabe', 'Triplets go without extras here');
      const three = ranks.filter((i) => c[i] === 3); if (three.some((i) => i === TWO) && three.length > 1) return no('Zweien passen in kein Flugzeug', 'Twos do not fit into a plane');
      const row = three.at(-1) - three[0] === three.length - 1; const rest = n - 3 * three.length; if (three.length > 1 && !row) return no('Diese Drillinge liegen nicht hintereinander', 'These triplets are not in sequence');
      if (R.drei === 2) return no('Zu jedem Drilling gehört hier genau ein Paar', 'Each triplet takes exactly one pair here'); if (R.drei === 1) return no('Zu jedem Drilling gehört hier genau eine Karte', 'Each triplet takes exactly one card here');
      if (rest === three.length && !R.gleich) return no('Die Beigaben müssen verschieden sein', 'The extras must all be different');
      return three.length > 1 ? no(`Es fehlt oder stört eine Beigabe: ${three.length} Karten oder ${three.length} Paare`, `The extras do not fit: ${three.length} cards or ${three.length} pairs`) : no('Zu einem Drilling passt eine Karte oder ein Paar', 'A triplet takes one card or one pair');
    }
    if (n === 2) return no('Zwei verschiedene Karten sind kein Paar', 'Two different cards are not a pair');
    const row = high - low === ranks.length - 1; const even = least === most;
    if (inner.length < ranks.length && ranks.length > 2) return no('Zweien und Joker gehören in keine Folge', 'Twos and jokers never go into a run');
    if (!w && row && even && most === 1) return no('Eine Folge braucht mindestens fünf Karten', 'A straight needs at least five cards');
    if (!w && row && even && most === 2) return no('Eine Paarfolge braucht mindestens drei Paare', 'A pair run needs at least three pairs');
    if (!w && row && ranks.length > 4) return no('In einer Folge kommt jeder Wert nur einmal vor', 'In a straight, each rank appears only once');
    if (!w && !row && ranks.length > 3) { const hole = ranks.find((i) => !ranks.includes(i + 1)) + 1; return no(`Da fehlt etwas: ${up(WORDS[hole][0])}`, `Something is missing: ${WORDS[hole][2]}`); }
    return no('Diese Karten passen nicht zusammen', 'These cards do not go together');
  }

  /* ------------------------------------------------------------ Geben */
  const start = (state, dealer) => (dealer + 1) % state.n;
  function deal(state, ctx) {
    const { n, regel: R } = state; const per = n === 4 ? 25 : 17; const { dealer } = state; let deck = kit.shuffle(kit.buildDeck({ ...ctx.manifest.deck, copies: R.decks }), ctx.rng); let seats = null;
    if (state.haus.mischen) {
      // Kaum gemischt: Viele gleiche Karten hängen noch zusammen, und gegeben wird in Packen
      const loose = []; const lump = {}; for (const c of deck) if (ctx.rng() < 0.75) (lump[at(c)] ||= []).push(c); else loose.push(c);
      deck = Object.keys(lump).sort((x, y) => deck.indexOf(lump[x][0]) - deck.indexOf(lump[y][0])).flatMap((r) => lump[r]); for (const c of loose) deck.splice(ctx.rng.int(deck.length + 1), 0, c);
      seats = []; for (let k = 0; k < per;) { const size = Math.min(6, per - k); for (let i = 0; i < n; i++) for (let j = 0; j < size; j++) seats.push((dealer + 1 + i) % n); k += size; }
    }
    const hands = Array.from({ length: n }, () => []); deck.slice(0, per * n).forEach((c, i) => hands[seats ? seats[i] : (dealer + 1 + i) % n].push(c));
    Object.assign(state, { hands: hands.map((h) => arrange(R, h)), zusatz: arrange(R, deck.slice(per * n)), turn: null, hoch: null, gebote: hands.map(() => null), reihe: [], boni: [], karte: null, offen: state.offen || hands.map(() => false) });
    ctx.emit({ type: 'deal' });
    if (state.haus.bieten === 'karte' || state.haus.anfang === 'karte') { const seat = ctx.rng.int(n); state.karte = { seat, card: hands[seat][ctx.rng.int(per)] }; } else if (state.haus.anfang === 'herzdrei') { const seat = hands.findIndex((h) => h.includes('H3.0')); if (seat >= 0) state.karte = { seat, card: 'H3.0' }; }
    if (state.haus.offen === 'frueh') { state.phase = 'zeigen'; state.reihe = hands.map((_, i) => i); } else auction(state, ctx);
  }
  function auction(state, ctx) {
    const { n, haus } = state; if (haus.bieten === 'karte') { crown(state, state.karte.seat, ctx); return; }
    const first = state.karte ? state.karte.seat : haus.anfang === 'gewinner' && state.sieger != null ? state.sieger : start(state, state.dealer);
    state.phase = 'bieten'; state.reihe = Array.from({ length: n }, (_, i) => (first + i) % n); state.erster = first; state.turn = state.reihe.shift();
  }
  /** Mit beiden Jokern oder vier Zweien muss man bieten (Hausregel). */
  const mustBid = (state, seat) => { const h = state.hands[seat]; const all = (r) => h.filter((c) => at(c) === r).length; return state.haus.pflicht && ((all(BLACK) >= state.regel.decks && all(RED) >= state.regel.decks) || all(TWO) >= 4 * state.regel.decks); };

  /** Nach einer Ansage: der Nächste, oder das Bieten ist vorbei. */
  function further(state, ctx) {
    const { hoch, haus } = state;
    if (haus.bieten === 'rauben' && hoch) state.reihe = state.reihe.filter((x) => state.gebote[x] === null);
    if (state.reihe.length && !(haus.bieten === 'punkte' && hoch?.wert === 3)) { state.turn = state.reihe.shift(); return; }
    if (haus.bieten === 'rauben' && hoch && hoch.seat !== state.rufer && !state.zurueck) { state.zurueck = true; state.turn = state.rufer; return; }
    if (hoch) { crown(state, hoch.seat, ctx); return; }
    if (haus.niemand === 'muss') { ctx.emit({ type: 'say', seat: state.erster, text: { de: 'Ich muss', en: 'I have to' }, sound: 'announce' }); state.hoch = { seat: state.erster, wert: 1 }; crown(state, state.erster, ctx); return; }
    state.phase = 'neu'; state.turn = null;
  }
  /** Der Gutsherr steht fest: Zusatzkarten aufdecken, weichen Rang ziehen. */
  function crown(state, seat, ctx) {
    const { regel: R, haus } = state; state.herr = seat; state.wert = state.hoch?.wert || 1; state.phase = 'nehmen'; state.turn = null; state.reihe = [];
    if (haus.weich !== 'aus' && R.weich.length < (haus.weich === 'zwei' ? 2 : 1)) soften(state, ctx);
    if (haus.zusatz && state.n === 3) { const x = lucky(state.zusatz); if (x) state.boni.push({ t: 'zusatz', f: x.f, text: x.text }); }
    ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: 'Ich bin Gutsherr', en: 'I am the landlord' } });
  }
  function soften(state, ctx) { const { regel: R } = state; let r = ctx.rng.int(13); if (R.weich.includes(r)) r = (r + 1 + ctx.rng.int(12)) % 13; R.weich = [...R.weich, r]; state.hands = state.hands.map((h) => arrange(R, h)); }
  /** Besondere Zusatzkarten (Hausregel). */
  function lucky(cards) {
    const r = cards.map(at).sort((x, y) => x - y); const jokers = r.filter((x) => x > TWO).length; const plain = !jokers; const row = plain && r[2] <= ACE && r[1] === r[0] + 1 && r[2] === r[1] + 1; const suit = plain && cards.every((c) => c[0] === cards[0][0]);
    if (jokers === 2) return { f: 4, text: { de: 'beide Joker', en: 'both jokers' } }; if (row && suit) return { f: 4, text: { de: 'Folge in einer Farbe', en: 'a straight in one suit' } }; if (plain && r[0] === r[2]) return { f: 4, text: { de: 'drei Gleiche', en: 'three of a kind' } };
    if (row) return { f: 3, text: { de: 'eine Folge', en: 'a straight' } }; if (suit) return { f: 3, text: { de: 'eine Farbe', en: 'one suit' } }; if (jokers) return { f: 2, text: { de: 'ein Joker', en: 'one joker' } }; if (r[0] === r[1] || r[1] === r[2]) return { f: 2, text: { de: 'ein Paar', en: 'a pair' } };
    return null;
  }
  /** Nach den Zusatzkarten: offenes Blatt, Verdoppeln, dann geht es los. */
  function onward(state, from) {
    const { herr, n, haus } = state; const farmers = Array.from({ length: n - 1 }, (_, i) => (herr + 1 + i) % n);
    if (from === 'nehmen' && haus.offen !== 'aus' && !state.offen[herr]) { state.phase = 'offen'; state.turn = herr; return; }
    if (from !== 'doppeln' && haus.doppeln !== 'aus') { state.phase = 'doppeln'; state.reihe = [...farmers, herr]; state.turn = state.reihe.shift(); return; }
    lead(state, herr);
  }

  /* ------------------------------------------------------------ Spiel */
  function lead(state, seat) { state.phase = 'spiel'; state.top = null; state.pile = []; state.passed = state.hands.map(() => false); give(state, seat); }
  function give(state, seat) { state.turn = seat; state.pick = []; state.idee = -1; state.kann = !state.top || canBeat(state.regel, state.hands[seat], state.top); }
  function advance(state) { const next = (state.turn + 1) % state.n; if (next === state.top.seat) { state.phase = 'raeumen'; state.turn = null; } else give(state, next); }
  const ally = (state, x, y) => (x === state.herr) === (y === state.herr);

  function put(state, seat, cards, x, ctx) {
    const hand = state.hands[seat] = drop(state.hands[seat], cards); if (state.top) state.pile.push(...state.top.cards); state.weg.push(...cards); state.zuege[seat] += 1; state.steps -= cards.length; state.pick = [];
    state.top = { seat, cards: layout(state.regel, cards, x), g: x.g, m: x.m, a: x.a, r: x.r, n: x.n, b: x.b }; state.passed = state.passed.map(() => false); const { haus } = state; let f = 1;
    if (x.b && (x.b >= ROCKET || x.n >= state.ab)) {
      f = haus.bomben === 'aus' ? 1 : haus.bomben === 'plus' ? 0 : x.b >= ROCKET && haus.bomben === 'rakete4' ? 4 : x.b >= CHAIN && x.b < ROCKET ? 2 ** x.m : 2;
      state.boni.push({ t: x.b >= ROCKET ? 'rakete' : 'bombe', f, seat });
    }
    if (!hand.length) { state.phase = 'ende'; state.turn = null; state.sieger = seat; ctx.emit({ type: 'say', sound: 'done', seat, text: { de: 'Fertig!', en: 'Out!' } }); return; }
    if (x.b) { ctx.emit({ type: 'say', sound: 'fire', seat, text: x.b >= ROCKET ? { de: 'Rakete!', en: 'Rocket!' } : x.b >= CHAIN ? { de: 'Bombenkette!', en: 'Bomb chain!' } : { de: 'Bombe!', en: 'Bomb!' } }); if (f > 1) ctx.emit({ type: 'bonus', sound: 'fire', seat, text: `× ${f}` }); } else if (hand.length < 3) ctx.emit({ type: 'say', sound: 'last', seat, text: hand.length > 1 ? { de: 'Noch zwei Karten!', en: 'Two cards left!' } : { de: 'Letzte Karte!', en: 'Last card!' } });
    else if (x.g === 3 && x.m > 1) ctx.emit({ type: 'say', sound: 'big', seat, text: { de: 'Flugzeug!', en: 'Plane!' } });
    if (x.b >= ROCKET) { state.phase = 'raeumen'; state.turn = null; } else advance(state);
  }
  /** So liegen die Karten auf dem Tisch: erst das Muster, weiche Karten an ihrem Platz, dann die Beigaben. */
  function layout(R, cards, x) {
    const own = cards.filter((c) => !isWild(R, c)).sort((y, z) => at(y) - at(z) || (y < z ? -1 : 1)); const wild = cards.filter((c) => isWild(R, c)); const out = []; if (!x.g) return own;
    for (let r = x.r; r < x.r + x.m; r++) for (let k = 0; k < (x.b && x.b < CHAIN ? x.n : x.g); k++) { const i = own.findIndex((c) => at(c) === r); out.push(i >= 0 ? own.splice(i, 1)[0] : wild.shift()); }
    for (const c of own) { out.push(c); if (x.a > 1 && own.filter((y) => at(y) === at(c)).length < 2) out.push(wild.shift()); }
    return [...out, ...wild].filter(Boolean);
  }

  /**
   * Karte antippen. Beim Bedienen nimmt der erste Tipp gleich so viele Karten mit, wie gefragt sind (das ganze Paar, die ganze Folge),
   * und ein Tipp auf einen anderen Wert beginnt neu. Im Tutorial bleibt es beim einzelnen An- und Abwählen.
   */
  function tap(state, seat, card, guided) {
    const { pick, top, regel: R } = state; const hand = state.hands[seat]; if (pick.includes(card)) { state.pick = drop(pick, [card]); return; }
    const r = at(card); const rocket = r > TWO && pick.length > 0 && pick.every((c) => at(c) > TWO);                    // der zweite Joker ergänzt den ersten
    const fresh = !pick.length || (top && !rocket && !top.a && !top.b && !pick.some((c) => at(c) === r) && match(R, pick, top).some((x) => !x.b));
    if (guided || isWild(R, card) || !top || top.b || !fresh) { state.pick = [...pick, card]; return; }
    const like = (i) => hand.filter((c) => at(c) === i && !isWild(R, c)); const group = (i) => (i === r ? [card, ...like(i).filter((c) => c !== card)] : like(i)).slice(0, top.g);
    if (top.m === 1) { state.pick = r > top.r ? group(r) : [card]; return; }
    for (let from = Math.min(r, TWO - top.m); from > top.r && from > r - top.m; from--) { const run = Array.from({ length: top.m }, (_, k) => group(from + k)); if (run.every((x) => x.length === top.g)) { state.pick = run.flat(); return; } }
    state.pick = [card];
  }

  /** Die Auswahl ohne doppelte Werte, wenn daraus eine gültige Folge wird. */
  function plainRun({ pick, regel: R, top }) { const once = pick.filter((c, i) => pick.findIndex((x) => at(x) === at(c)) === i); return once.length > 4 && once.length < pick.length && match(R, once, top).some((x) => x.g === 1 && !x.b) ? once : null; }

  /* -------------------------------------------------------- Abrechnung */
  /** Vervielfachung für alle: gemeinsame Boni, dazu gezählte Bomben, Frühling. */
  const factor = (state) => state.boni.reduce((x, b) => x * (b.f || 1), 1) * (1 + state.boni.filter((b) => !b.f).length);
  function spring(state) {
    if (state.phase !== 'ende' || state.haus.fruehling === 'aus') return 0; const { herr } = state;
    if (state.sieger === herr) return state.zuege.every((z, i) => i === herr || !z) ? 1 : 0; return state.haus.fruehling === 'beide' && state.zuege[herr] <= 1 ? 2 : 0;
  }
  /** Was dieser Bauer mit dem Gutsherrn ausmacht. */
  function stake(state, i) { const all = factor(state) * (spring(state) ? 2 : 1) * state.doppel[i] * (state.haus.doppeln === 'kontra' && state.doppel[i] === 1 ? 1 : state.doppel[state.herr] ?? 1); return state.wert * (state.haus.grenze ? Math.min(state.haus.grenze, all) : all); }

  /* ------------------------------------------------------------- Texte */
  function prompt(state, seat) {
    const { phase, turn, top, herr, pick, regel: R, haus } = state; const me = turn === seat;
    if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'zeigen') return state.reihe.includes(seat) ? { de: 'Spielst du mit offenem Blatt?', en: 'Will you play with your hand open?' } : { de: 'Wer spielt mit offenem Blatt?', en: 'Who plays with an open hand?' };
    if (phase === 'bieten') {
      if (!me) return { de: `${s(turn)} überlegt`, en: `${s(turn)} is thinking` };
      if (haus.bieten === 'rauben') return state.hoch ? { de: `${s(state.hoch.seat)} will Gutsherr werden. Raubst du?`, en: `${s(state.hoch.seat)} wants to be landlord. Will you rob?` } : { de: 'Willst du Gutsherr werden?', en: 'Do you want to be the landlord?' };
      return state.hoch ? { de: `${s(state.hoch.seat)} bietet ${state.hoch.wert}. Bietest du mehr?`, en: `${s(state.hoch.seat)} bids ${state.hoch.wert}. Will you go higher?` } : { de: 'Willst du Gutsherr werden? Biete 1, 2 oder 3', en: 'Do you want to be landlord? Bid 1, 2 or 3' };
    }
    if (phase === 'neu') return { de: 'Niemand will. Es wird neu gegeben', en: 'Nobody wants it. The cards are dealt again' };
    if (phase === 'nehmen') { const k = num(state.zusatz.length, 'de'); const e = num(state.zusatz.length, 'en'); return herr === seat ? { de: `Du bist Gutsherr und bekommst ${k} Karten dazu`, en: `You are the landlord and get ${e} more cards` } : { de: `${s(herr)} ist Gutsherr und nimmt ${k} Karten`, en: `${s(herr)} is the landlord and takes ${e} cards` }; }
    if (phase === 'offen') return me ? { de: 'Legst du dein Blatt offen hin? Dann zählt alles doppelt', en: 'Lay your hand open? Then everything counts double' } : { de: `${s(herr)} überlegt, offen zu spielen`, en: `${s(herr)} may play with an open hand` };
    if (phase === 'doppeln') return me ? (seat === herr && haus.doppeln === 'kontra' ? { de: 'Die Bauern haben verdoppelt. Hältst du dagegen?', en: 'The farmers have doubled. Will you redouble?' } : { de: 'Willst du verdoppeln?', en: 'Will you double?' }) : { de: `${s(turn)} überlegt, ob verdoppelt wird`, en: `${s(turn)} may double` };
    if (phase === 'raeumen') { const why = top.b >= ROCKET ? { de: 'Die Rakete schlägt alles', en: 'The rocket beats everything' } : { de: 'Alle passen', en: 'Everyone passes' }; return top.seat === seat ? { de: `${why.de}. Du beginnst neu`, en: `${why.en}. You start afresh` } : { de: `${why.de}. ${s(top.seat)} beginnt neu`, en: `${why.en}. ${s(top.seat)} starts afresh` }; }
    if (!me) return { de: `${s(turn)} ist dran`, en: `${s(turn)} to play` };
    if (top && !state.kann) return { de: 'Da kommst du nicht drüber', en: 'You cannot beat that' };
    if (pick.length) { const ways = match(R, pick, top); return ways.length > 1 ? { de: 'Als was willst du das legen?', en: 'What do you want to play these as?' } : ways.length ? nameOf(ways[0]) : fault(state); }
    if (!top) return { de: 'Du beginnst: Leg eine Kombination', en: 'You lead: play any combination' };
    const x = wanted(top); return top.m > 1 ? x : { de: `${x.de}, oder passen`, en: `${x.en}, or pass` };
  }
  /** Warum eine Karte gerade gesperrt ist. */
  function reasons(state, seat) {
    const { top, regel: R } = state; const hand = state.hands[seat]; const good = useful(R, hand, top); const out = {}; if (good.size === hand.length) return out; const need = wanted(top); const low = { de: `Zu niedrig. ${need.de}`, en: `Too low. ${need.en}` }; const few = { de: `Damit geht es nicht auf. ${need.de}`, en: `That does not work out. ${need.en}` };
    for (const c of hand) if (!good.has(c)) out[c] = !top.b && top.m === 1 && at(c) <= top.r ? low : few; return out;
  }
  function tip(state, seat) {
    const { phase, turn, top, herr, pick, regel: R, haus } = state;
    if (phase === 'bieten' && turn === seat) return mustBid(state, seat) && !state.hoch ? { de: 'Mit diesem Blatt musst du bieten: Du hast beide Joker oder alle Zweien.', en: 'With this hand you must bid: you hold both jokers or all the twos.' } : { de: `Der Gutsherr bekommt ${num(state.zusatz.length, 'de')} Karten dazu und spielt allein gegen alle. Gut dafür: Joker, Zweien, Asse und vier Gleiche.`, en: `The landlord gets ${num(state.zusatz.length, 'en')} more cards and plays alone against everyone. Good for it: jokers, twos, aces and four of a kind.` };
    if (phase === 'nehmen' && R.weich.length) return { de: `Weiche Karten: ${R.weich.map((r) => WORDS[r][1]).join(' und ')} können jeden Wert von Drei bis Zwei ersetzen.`, en: `Wild cards: ${R.weich.map((r) => WORDS[r][3]).join(' and ')} can stand for any rank from three to two.` };
    if (phase === 'doppeln' && turn === seat) return { de: 'Nur mit einem starken Blatt: Verdoppelt wird, was du gewinnst, aber auch, was du verlierst.', en: 'Only with a strong hand: it doubles what you win, but also what you lose.' };
    if (phase === 'offen' && turn === seat) return { de: 'Alle sehen dann deine Karten. Das lohnt sich nur, wenn du kaum zu schlagen bist.', en: 'Everyone will see your cards. Only worth it if you can hardly be beaten.' };
    if (phase !== 'spiel' || turn !== seat || !state.kann) return null; const near = Math.min(...state.hands.map((h, i) => (ally(state, i, seat) ? 99 : h.length)));
    if (!top) {
      if (near === 1) return { de: seat === herr ? 'Ein Bauer hat nur noch eine Karte. Leg lieber Paare oder Folgen als eine einzelne niedrige Karte.' : 'Der Gutsherr hat nur noch eine Karte. Leg lieber Paare oder Folgen als eine einzelne niedrige Karte.', en: seat === herr ? 'One farmer has a single card left. Play pairs or runs rather than a low single card.' : 'The landlord has a single card left. Play pairs or runs rather than a low single card.' };
      return state.zuege[herr] || seat !== herr ? { de: 'Wer beginnt, bestimmt die Art. Werde niedrige Karten los, am besten viele auf einmal.', en: 'Whoever leads chooses the kind. Get rid of low cards, ideally many at once.' } : { de: 'Leg eine Karte, gleiche Karten oder eine Folge ab fünf Karten. „Vorschlag“ zeigt dir, was passt.', en: 'Play one card, equal cards or a straight of five or more. “Suggest” shows you what fits.' };
    }
    if (pick.length) return null;
    if (ally(state, top.seat, seat)) return { de: 'Diese Karten sind von deinem Mitspieler. Ihr gewinnt zusammen, also lass ihm oft den Vortritt.', en: 'These cards are from your partner. You win together, so often let them have it.' };
    if (near < 4) return seat === herr ? { de: 'Ein Bauer ist fast fertig. Jetzt lohnen sich hohe Karten und Bomben.', en: 'One farmer is almost out. High cards and bombs are worth it now.' } : { de: 'Der Gutsherr ist fast fertig. Jetzt lohnen sich hohe Karten und Bomben.', en: 'The landlord is almost out. High cards and bombs are worth it now.' };
    if (top.b) return null;
    return haus.bomben === 'aus' ? { de: 'Vier Gleiche und beide Joker schlagen jede andere Kombination. Heb sie auf, bis es zählt.', en: 'Four of a kind and both jokers beat any other combination. Save them until it matters.' } : { de: 'Passen kostet nichts, du darfst später wieder mitlegen. Tipp eine Karte an, passende kommen gleich mit.', en: 'Passing is free, you may join in again later. Tap a card and the matching ones come along.' };
  }

  return {
    /* Für ai.js: die KI rechnet mit denselben Regeln. */
    at, tally, read, match, moves, pickCards, plan, settle, costs, ideas, beats, same, kindOf, nameOf, power, ROCKET, CHAIN, TWO, ACE, BLACK, RED, factor, mustBid, ally,

    setup(ctx) {
      const n = ctx.players; const o = ctx.options; const none = (x, three, four) => (x === 'ueblich' ? (n === 4 ? four : three) : { beides: 3, karte: 1, karten: 1, paar: 2, paare: 2, nichts: 0 }[x]);
      const state = {
        phase: 'bieten', n, dealer: ctx.dealer, hands: [], zusatz: [], turn: null, steps: 0,
        regel: { decks: n === 4 ? 2 : 1, drei: none(o.drilling, 3, 2), vier: none(o.vierling, 3, 0), gleich: !o.verschieden, beide: o.jokerpaar, kette: o.kette, lang: n === 4 || o.weich === 'zwei', weich: [] },
        haus: { bieten: o.bieten, anfang: o.anfang, niemand: o.niemand, pflicht: o.pflicht, bomben: o.bomben, fruehling: o.fruehling, doppeln: o.doppeln, offen: o.offen, zusatz: o.zusatz, grenze: o.grenze, weich: o.weich, mischen: o.mischen, geheim: o.geheim },
        ab: n === 4 ? o.gross : 4,                                  // ab so vielen Karten verdoppelt eine Bombe
        reihe: [], gebote: [], hoch: null, rufer: null, zurueck: false, erster: null, karte: null, sieger: ctx.carry?.sieger ?? null,
        herr: null, wert: 1, boni: [], doppel: Array(n).fill(1), sagte: Array(n).fill(null), offen: null,
        top: null, pile: [], weg: [], passed: Array(n).fill(false), zuege: Array(n).fill(0), pick: [], idee: -1, kann: true, neu: [],
      };
      if (o.weich === 'zwei') soften(state, ctx);                    // die erste weiche Karte kennt man schon beim Bieten
      deal(state, ctx); return state;
    },

    turn: (state) => (state.phase === 'zeigen' ? state.reihe.slice() : state.turn),

    auto(state) {
      if (state.phase === 'neu') return { id: 'geben', delay: 1700 };
      if (state.phase === 'nehmen') return { id: 'nehmen', delay: 2600 };
      if (state.phase === 'raeumen') return { id: 'weg', delay: 1100 };
      if (state.phase === 'spiel' && !state.kann) return { id: 'passen', delay: 900 };   // wer nicht kann, muss nicht drücken
      if (state.phase === 'spiel' && state.steps > BRAKE) return { id: 'notbremse', delay: 300 };
      return null;
    },

    legal(state, seat) {
      const { phase, haus, hoch, pick, regel: R, top } = state;
      if (phase === 'zeigen') return state.reihe.includes(seat) ? [{ id: 'verdeckt', label: { de: 'Verdeckt spielen', en: 'Keep it hidden' }, tone: 'gold' }, { id: 'offen', label: { de: 'Offen (dreifach)', en: 'Open (triple)' }, tone: 'red', pace: 1.4 }] : [];
      if (seat !== state.turn || seat == null) return [];
      if (phase === 'bieten') {
        const must = mustBid(state, seat) && !hoch;
        if (haus.bieten === 'rauben') return [{ id: hoch ? 'rauben' : 'rufen', label: hoch ? { de: 'Rauben (doppelt)', en: 'Rob (double)' } : { de: 'Ich will', en: 'I want it' }, tone: 'gold' }, ...(must ? [] : [{ id: 'passen', label: hoch ? { de: 'Lassen', en: 'Leave it' } : { de: 'Passen', en: 'Pass' }, tone: 'muted' }])];
        return [...(must ? [] : [{ id: 'passen', label: { de: 'Passen', en: 'Pass' }, tone: 'muted', order: 0 }]), ...[1, 2, 3].filter((k) => k > (hoch?.wert || 0)).map((k) => ({ id: `bieten:${k}`, label: k === 1 ? { de: '1 Punkt', en: '1 point' } : { de: `${k} Punkte`, en: `${k} points` }, tone: k === 3 ? 'gold' : 'blue', order: k }))];
      }
      if (phase === 'offen') return [{ id: 'verdeckt', label: { de: 'Verdeckt spielen', en: 'Keep it hidden' }, tone: 'gold' }, { id: 'offen', label: { de: 'Offen (doppelt)', en: 'Open (double)' }, tone: 'red' }];
      if (phase === 'doppeln') { const back = haus.doppeln === 'kontra' && seat === state.herr; return [{ id: 'doppeln:1', label: { de: 'Nein', en: 'No' }, tone: 'muted' }, { id: 'doppeln:2', label: back ? { de: 'Dagegenhalten', en: 'Redouble' } : { de: 'Verdoppeln', en: 'Double' }, tone: 'gold' }, ...(haus.doppeln === 'super' ? [{ id: 'doppeln:4', label: { de: 'Vervierfachen', en: 'Quadruple' }, tone: 'red' }] : [])]; }
      if (phase !== 'spiel') return [];
      const good = top && state.kann ? useful(R, state.hands[seat], top) : null;
      const list = state.hands[seat].map((card) => ({ id: `wahl:${card}`, card, selected: pick.includes(card), ...(good && !good.has(card) && !pick.includes(card) ? { plain: true } : {}) }));   // mit Spielhilfe sind Karten gesperrt, die in keine Antwort passen
      const ways = pick.length ? match(R, pick, top) : [];
      ways.forEach((x, i) => list.push({ id: i ? `legen:${kindOf(x)}` : 'legen', label: ways.length > 1 ? nameOf(x) : pick.length === state.hands[seat].length ? { de: 'Legen und fertig', en: 'Play and go out' } : { de: 'Legen', en: 'Play' }, tone: i ? 'blue' : 'gold', order: 1 + i / 10, ...(i ? {} : { zone: 'oben' }) }));
      if (top) list.push({ id: 'passen', label: { de: 'Passen', en: 'Pass' }, tone: 'muted', order: 0, pace: 0.9 });
      list.push({ id: 'vorschlag', label: { de: 'Vorschlag', en: 'Suggest' }, tone: 'green', quiet: true, assist: true, order: 5 });
      if (!ways.length && plainRun(state)) list.push({ id: 'folge', label: { de: 'Doppelte weg', en: 'Drop doubles' }, tone: 'blue', quiet: true, assist: true, order: 4 });   // nach dem Wischen über 5 6 6 7 8 9
      if (pick.length > 1) list.push({ id: 'leeren', label: { de: 'Auswahl weg', en: 'Clear' }, tone: 'muted', quiet: true, order: 6 });
      return list;
    },

    /** Ohne Spielhilfe stehen „Legen“ und zu niedrige Gebote bereit, auch wenn sie nicht gehen. */
    tempting(state, seat) {
      if (seat !== state.turn) return []; const { phase, hoch, haus } = state;
      if (phase === 'bieten') { if (mustBid(state, seat) && !hoch) return [{ id: 'passen', label: { de: 'Passen', en: 'Pass' }, tone: 'muted', order: 0, why: { de: 'Mit beiden Jokern oder allen Zweien musst du bieten', en: 'With both jokers or all the twos you must bid' } }]; return haus.bieten === 'punkte' && hoch ? [1, 2].filter((k) => k <= hoch.wert).map((k) => ({ id: `bieten:${k}`, label: k === 1 ? { de: '1 Punkt', en: '1 point' } : { de: `${k} Punkte`, en: `${k} points` }, tone: 'blue', order: k, why: { de: `Du musst höher bieten als ${hoch.wert}`, en: `You must bid more than ${hoch.wert}` } })) : []; }
      return phase === 'spiel' && state.pick.length && !match(state.regel, state.pick, state.top).length ? [{ id: 'legen', label: { de: 'Legen', en: 'Play' }, tone: 'gold', order: 1, why: fault(state) }] : [];
    },

    apply(state, seat, id, ctx) {
      const [verb, arg] = id.split(':'); const { regel: R } = state;
      if (verb === 'geben') { deal(state, ctx); return; }
      if (verb === 'nehmen') { state.neu = state.zusatz.slice(); state.hands[state.herr] = arrange(R, [...state.hands[state.herr], ...state.zusatz]); ctx.emit({ type: 'flip' }); onward(state, 'nehmen'); return; }
      if (verb === 'weg') { lead(state, state.top.seat); ctx.emit({ type: 'sound', name: 'sweep' }); return; }
      if (verb === 'notbremse') { const x = ideas(R, state.hands[state.turn], state.top)[0]; const cards = pickCards(R, state.hands[state.turn], x); put(state, state.turn, cards, match(R, cards, state.top)[0], ctx); return; }
      if (state.phase === 'zeigen') {
        state.reihe = state.reihe.filter((x) => x !== seat);
        if (verb === 'offen') { state.offen[seat] = true; if (!state.boni.some((b) => b.t === 'offen')) state.boni.push({ t: 'offen', f: 3 }); ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: 'Ich spiele offen!', en: 'I play open!' } }); }
        if (!state.reihe.length) auction(state, ctx); return;
      }
      if (state.phase === 'offen') { if (verb === 'offen') { state.offen[seat] = true; state.boni.push({ t: 'offen', f: 2 }); ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: 'Ich spiele offen!', en: 'I play open!' } }); } onward(state, 'offen'); return; }
      if (state.phase === 'bieten') {
        if (verb === 'passen') { state.gebote[seat] = 0; ctx.emit({ type: 'say', seat, sound: 'pass', text: state.haus.bieten === 'rauben' && state.hoch ? { de: 'Nein', en: 'No' } : { de: 'Ich passe', en: 'I pass' } }); } else if (verb === 'bieten') { state.gebote[seat] = +arg; state.hoch = { seat, wert: +arg }; ctx.emit({ type: 'say', seat, sound: 'bid', text: { de: `Ich biete ${arg}`, en: `I bid ${arg}` } }); } else {
          if (verb === 'rufen') state.rufer = seat; else state.boni.push({ t: 'raub', f: 2, seat });
          state.gebote[seat] = 1; state.hoch = { seat, wert: 1 }; ctx.emit({ type: 'say', seat, sound: verb === 'rufen' ? 'bid' : 'double', text: verb === 'rufen' ? { de: 'Ich will!', en: 'I want it!' } : { de: 'Geraubt!', en: 'I rob!' } });
        }
        further(state, ctx); return;
      }
      if (state.phase === 'doppeln') {
        state.doppel[seat] = +arg; state.sagte[seat] = +arg; ctx.emit({ type: 'say', seat, sound: +arg > 1 ? 'double' : 'pass', text: +arg > 2 ? { de: 'Vierfach!', en: 'Quadruple!' } : +arg > 1 ? (state.haus.doppeln === 'kontra' && seat === state.herr ? { de: 'Ich halte dagegen!', en: 'Redouble!' } : { de: 'Doppelt!', en: 'Double!' }) : { de: 'Nein', en: 'No' } });
        if (state.haus.doppeln === 'kontra' && state.reihe[0] === state.herr && state.doppel.every((x) => x === 1)) state.reihe = [];
        if (state.reihe.length) state.turn = state.reihe.shift(); else onward(state, 'doppeln'); return;
      }
      if (verb === 'passen') { state.passed[state.turn] = true; state.pick = []; ctx.emit({ type: 'sound', name: 'pass' }); advance(state); return; }
      if (verb === 'wahl') { state.steps += 1; state.idee = -1; tap(state, seat, arg, ctx.guided); return; }
      if (verb === 'leeren') { state.pick = []; state.idee = -1; state.steps += 1; return; }
      if (verb === 'folge') { state.pick = plainRun(state); state.steps += 1; return; }
      if (verb === 'vorschlag') { const list = ideas(R, state.hands[seat], state.top); state.idee = (state.idee + 1) % list.length; state.pick = pickCards(R, state.hands[seat], list[state.idee]); return; }
      const ways = match(R, state.pick, state.top); put(state, seat, state.pick, arg ? ways.find((x) => kindOf(x) === arg) : ways[0], ctx);
    },

    /** goal: was die KI vorhat, { cards, move } aus goal() in ai.js. */
    explain(state, seat, id, goal) {
      const [verb, arg] = id.split(':'); const { top } = state;
      if (verb === 'wahl') { if (state.pick.includes(arg)) return { de: 'wieder abwählen, die passt hier nicht dazu', en: 'deselect it, it does not belong here' }; if (!goal?.move) return null; const x = nameOf(goal.move); return goal.cards.length > 1 ? { de: `für: ${x.de}`, en: `for: ${x.en}` } : top ? { de: 'gerade hoch genug', en: 'just high enough' } : { de: 'niedrige Karten wirst du nur am Anfang los', en: 'low cards only go when you lead' }; }
      if (verb === 'vorschlag') return goal?.move ? nameOf(goal.move) : null;
      if (verb === 'folge') return { de: 'dann bleibt eine gültige Folge', en: 'that leaves a valid straight' };
      if (verb === 'leeren') return { de: 'fang mit der Auswahl neu an', en: 'start your selection again' };
      if (verb === 'legen') { const x = match(state.regel, state.pick, top)[0]; return state.pick.length === state.hands[seat].length ? { de: 'damit hast du gewonnen', en: 'that wins the round' } : x.b ? { de: 'jetzt lohnt sich die Bombe', en: 'the bomb is worth it now' } : { de: 'das ist der beste Zug', en: 'that is the best move' }; }
      if (state.phase === 'bieten') return verb === 'passen' ? { de: 'dafür ist dein Blatt zu schwach', en: 'your hand is too weak for it' } : { de: 'dein Blatt ist stark genug', en: 'your hand is strong enough' };
      if (state.phase === 'doppeln') return arg === '1' ? { de: 'das wäre zu riskant', en: 'that would be too risky' } : { de: 'du wirst wahrscheinlich gewinnen', en: 'you will probably win' };
      if (verb === 'verdeckt') return { de: 'so verrätst du nichts', en: 'that gives nothing away' }; if (verb === 'offen') return { de: 'dein Blatt ist kaum zu schlagen', en: 'your hand can hardly be beaten' };
      if (verb === 'passen') return top && ally(state, top.seat, seat) ? { de: 'dein Mitspieler liegt vorn, lass ihn weitermachen', en: 'your partner is ahead, let them carry on' } : { de: 'heb dir deine guten Karten auf', en: 'save your good cards' };
      return null;
    },

    view(state, seat) {
      const { phase, top, hands, herr, regel: R, haus, n } = state; const over = phase === 'ende'; const zones = []; const fresh = (c) => !state.zuege[herr] && state.neu.includes(c); const known = herr !== null && (!haus.geheim || seat === herr || over);
      const mine = (c) => ({ ...(isWild(R, c) ? { set: 1 } : {}), ...(fresh(c) ? { mark: n === 4 ? '+' : { de: 'neu', en: 'new' } } : {}) });
      const shown = hands.map((_, i) => i).filter((i) => i !== seat && state.offen[i]); const wide = !over && shown.length === 1 ? shown[0] : -1;   // ein offenes Blatt liegt über die ganze Breite, für zwei ist kein Platz
      hands.forEach((h, i) => zones.push({ id: `hand${i}`, kind: 'hand', owner: i, ...(i === seat ? { sweep: phase === 'spiel' } : wide === i ? { open: true } : {}), cards: i === seat || over || state.offen[i] ? h.map((c) => show(c, i === seat ? mine(c) : {})) : hide(h.length, `h${i}-`) }));
      const early = phase === 'spiel' && !top && !state.zuege[herr];
      if (['zeigen', 'bieten', 'neu', 'nehmen', 'offen', 'doppeln'].includes(phase) || early) zones.push({ id: 'zusatz', kind: 'row', label: { de: 'Zusatzkarten', en: 'Extra cards' }, cards: known ? state.zusatz.map((c) => ({ ...show(c), id: phase === 'nehmen' ? c : `${c.split('.')[0]}.z${c.split('.')[1]}` })) : hide(state.zusatz.length, 'z-') });
      if (phase === 'spiel' || phase === 'raeumen' || over) {
        if (state.pile.length) zones.push({ id: 'alt', kind: 'stack', count: state.pile.length, cards: state.pile.slice(-1).map((c) => show(c, { dim: true })) });
        const t = top && nameOf(top); zones.push({ id: 'oben', kind: 'row', cards: top ? top.cards.map((c) => show(c, { by: top.seat })) : [], ...(top ? { label: top.seat === seat ? { de: `Du: ${t.de}`, en: `You: ${t.en}` } : { de: `${s(top.seat)}: ${t.de}`, en: `${s(top.seat)}: ${t.en}` } } : {}) });
      }
      const seats = hands.map((h, i) => {
        const badges = []; const bid = state.gebote[i];
        if (herr === i) badges.push({ text: { de: 'Gutsherr', en: 'Landlord' }, tone: 'gold' }); else if (herr !== null && !over && !state.passed[i]) badges.push({ text: { de: 'Bauer', en: 'Farmer' }, tone: 'green' });
        if (herr === null && bid !== null && bid !== undefined) badges.push(haus.bieten === 'rauben' ? { text: bid ? (state.hoch?.seat === i ? { de: 'will Gutsherr sein', en: 'wants it' } : { de: 'überboten', en: 'robbed' }) : { de: 'passt', en: 'passed' }, tone: bid && state.hoch?.seat === i ? 'gold' : 'muted' } : { text: bid ? { de: `bietet ${bid}`, en: `bids ${bid}` } : { de: 'passt', en: 'passed' }, tone: bid && state.hoch?.seat === i ? 'gold' : 'muted' });
        if (state.karte?.seat === i && herr === null && phase === 'bieten' && bid === null) badges.push({ text: { de: 'beginnt', en: 'starts' }, tone: 'blue' });
        if (state.doppel[i] > 1 && !over) badges.push({ text: `× ${state.doppel[i]}`, tone: 'red' });
        if (state.passed[i] && !over && herr !== null) badges.push({ text: { de: 'passt', en: 'passed' }, tone: 'muted' });
        return { cards: h.length, badges };
      });
      const facts = [];
      if (state.karte && phase === 'bieten') facts.push({ label: { de: 'Offene Karte', en: 'Face-up card' }, value: kit.cardName(state.karte.card) });
      if (R.weich.length) facts.push({ label: { de: 'Weich', en: 'Wild' }, value: { de: R.weich.map((r) => WORDS[r][1]).join(', '), en: up(R.weich.map((r) => WORDS[r][3]).join(', ')) } });
      const held = phase === 'spiel' && !early && known && seat !== herr && !state.offen[herr] && n === 3 ? state.zusatz.filter((c) => !state.weg.includes(c)) : [];   // diese Zusatzkarten hat der Gutsherr noch
      if (held.length) { const list = (l) => held.map((c) => (at(c) > TWO ? 'Joker' : short(at(c), l))).join(', '); facts.push({ label: { de: 'Gutsherr hat noch', en: 'Landlord still has' }, value: { de: list('de'), en: list('en') } }); }
      if (phase === 'spiel' && seat >= 0) { const seen = (r) => hands[seat].filter((c) => at(c) === r).length + state.weg.filter((c) => at(c) === r).length; const two = 4 * R.decks - seen(TWO); const jok = 2 * R.decks - seen(BLACK) - seen(RED); facts.push({ label: { de: 'Bei anderen', en: 'Others hold' }, value: { de: `${jok} Joker, ${two} ${two === 1 ? 'Zwei' : 'Zweien'}`, en: `${jok} ${jok === 1 ? 'joker' : 'jokers'}, ${two} ${two === 1 ? 'two' : 'twos'}` }, assist: true }); }
      const x = factor(state); const mineX = seat >= 0 && herr !== null && seat !== herr ? state.doppel[seat] * (haus.doppeln === 'kontra' && state.doppel[seat] === 1 ? 1 : state.doppel[herr]) : 1; const times = haus.grenze ? Math.min(haus.grenze, x * mineX) : x * mineX;
      return {
        phase, prompt: prompt(state, seat), tip: tip(state, seat), ...(phase === 'spiel' && seat === state.turn && top && state.kann ? { why: reasons(state, seat) } : {}), ...(haus.anfang === 'reihum' && phase === 'bieten' ? {} : { dealer: null }), counts: true, seats, zones, facts,
        ...(herr !== null ? { score: { left: state.wert, right: times, op: '×', total: state.wert * times, leftLabel: haus.bieten === 'punkte' ? { de: 'Gebot', en: 'Bid' } : { de: 'Grundwert', en: 'Base' }, rightLabel: { de: 'Mal', en: 'Times' } } } : {}),
      };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const { n, herr, sieger, wert, boni, haus } = state; const won = sieger === herr; const points = Array(n).fill(0); const lines = [];
      for (let i = 0; i < n; i++) if (i !== herr) { const x = stake(state, i) * (won ? 1 : -1); points[i] -= x; points[herr] += x; }
      const line = (de, en, value) => lines.push({ label: { de, en }, value: typeof value === 'string' ? value : `× ${value}` });
      line(haus.bieten === 'punkte' ? 'Gebot' : 'Grundwert', haus.bieten === 'punkte' ? 'Bid' : 'Base value', String(wert));
      const of = (t) => boni.filter((b) => b.t === t); const times = (list) => list.reduce((x, b) => x * b.f, 1); const rob = of('raub'); if (rob.length) line(rob.length === 1 ? 'Einmal geraubt' : `${rob.length}-mal geraubt`, rob.length === 1 ? 'Robbed once' : `Robbed ${rob.length} times`, times(rob));
      for (const b of of('offen')) line('Offenes Blatt', 'Open hand', b.f); for (const b of of('zusatz')) line(`Zusatzkarten: ${b.text.de}`, `Extra cards: ${b.text.en}`, b.f);
      const bombs = of('bombe'); const rockets = of('rakete'); const plus = boni.filter((b) => !b.f).length;
      if (plus) line(plus === 1 ? 'Eine Bombe zählt den Wert noch einmal' : `${plus} Bomben zählen den Wert je noch einmal`, plus === 1 ? 'One bomb adds the value once more' : `${plus} bombs each add the value once more`, 1 + plus);
      else { if (bombs.length && times(bombs) > 1) line(bombs.length === 1 ? 'Eine Bombe' : `${bombs.length} Bomben`, bombs.length === 1 ? 'One bomb' : `${bombs.length} bombs`, times(bombs)); if (rockets.length && times(rockets) > 1) line('Rakete', 'Rocket', times(rockets)); }
      const sp = spring(state); if (sp) line(sp === 1 ? 'Frühling: Kein Bauer konnte etwas legen' : 'Gegenfrühling: Der Gutsherr legte nur einmal', sp === 1 ? 'Spring: no farmer played a card' : 'Anti-spring: the landlord played only once', 2);
      state.doppel.forEach((x, i) => { if (x > 1) line(`Verdoppelt: ${s(i)}`, `Doubled by ${s(i)}`, x); });
      const all = factor(state) * (sp ? 2 : 1) * Math.max(...points.map((_, i) => (i === herr ? 1 : state.doppel[i] * (haus.doppeln === 'kontra' && state.doppel[i] === 1 ? 1 : state.doppel[herr])))); if (haus.grenze && all > haus.grenze) line('Obergrenze: zusammen höchstens', 'Upper limit: at most', haus.grenze);
      for (let i = 0; i < n; i++) if (i !== herr) line(won ? `${s(i)}: an den Gutsherrn` : `${s(i)}: vom Gutsherrn`, won ? `${s(i)}: to the landlord` : `${s(i)}: from the landlord`, String(Math.abs(points[i])));
      const side = points.map((_, i) => (i === herr) === won); const notes = [];
      if (sp === 1) notes.push({ de: 'Frühling heißt: Der Gutsherr war fertig, bevor ein Bauer eine einzige Karte legen konnte.', en: 'Spring means the landlord went out before any farmer could play a single card.' }); if (sp === 2) notes.push({ de: 'Gegenfrühling heißt: Nach seinem ersten Zug kam der Gutsherr nie wieder dran.', en: 'Anti-spring means the landlord never got to play again after the first turn.' });
      const laid = (t, i) => boni.some((b) => b.t === t && b.seat === i);   // besondere Erfolge (paket.json, feats)
      const feats = points.map((_, i) => (side[i] ? [won && i === herr && 'gutsherr', sp > 0 && 'fruehling', laid('rakete', i) && 'rakete', !won && i === sieger && 'bauer', laid('bombe', i) && 'bombe'].filter(Boolean) : []));
      return {
        points, winners: side.map((x, i) => (x ? i : -1)).filter((i) => i >= 0), carry: { sieger }, title: won ? { de: `Der Gutsherr gewinnt: ${s(herr)}`, en: `The landlord wins: ${s(herr)}` } : { de: 'Die Bauern gewinnen', en: 'The farmers win' },
        lines, total: `${points[herr] > 0 ? '+' : '−'}${Math.abs(points[herr])}`, totalSeat: herr, notes,
        ...(feats.some((f) => f.length) ? { feats } : {}),
      };
    },

    /** Fremde Karten neu verteilen. Bekannt bleiben offene Blätter, die offene Karte und die Zusatzkarten beim Gutsherrn. */
    determinize(state, seat, rng) {
      const x = kit.clone(state); const { regel: R } = x; const taken = x.phase !== 'nehmen' && x.herr !== null; const known = x.herr !== null && (!x.haus.geheim || seat === x.herr); const sure = new Set();
      if (x.karte) sure.add(x.karte.card); if (known && taken) for (const c of x.zusatz) sure.add(c);
      const others = x.hands.map((_, i) => i).filter((i) => i !== seat && !x.offen[i]); const keep = others.map((i) => x.hands[i].filter((c) => sure.has(c))); const size = others.map((i) => x.hands[i].length);
      const loose = !known && !taken; const pool = kit.shuffle([...others.flatMap((i, k) => drop(x.hands[i], keep[k])), ...(loose ? x.zusatz : [])], rng);
      others.forEach((i, k) => { x.hands[i] = arrange(R, [...keep[k], ...pool.splice(0, size[k] - keep[k].length)]); }); if (loose) x.zusatz = pool;
      if (!known && taken) { x.zusatz = kit.shuffle([...x.hands[x.herr], ...x.weg], rng).slice(0, x.zusatz.length); x.neu = []; }
      if (x.turn !== seat) { x.pick = []; x.idee = -1; if (x.phase === 'spiel') x.kann = !x.top || canBeat(R, x.hands[x.turn], x.top); }
      return x;
    },
  };
};
