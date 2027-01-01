/*
 * Kontrakt-Bridge. Sitz 0 und 2 spielen gegen 1 und 3.
 *
 * state.phase:  ansage   → state.turn bietet, passt oder kontriert
 *               kontrakt → Minibridge: Der Stärkere sieht den Dummy und wählt den Kontrakt
 *               spiel    → state.turn ist die Hand, die legt. Wer für sie spielt, sagt player()
 *               stich    → der Stich wird eingesammelt (automatisch)
 *               rest     → Alle übrigen Stiche sind sicher (automatisch)
 *               neu      → es wird neu gegeben (automatisch), state.why nennt den Grund
 *               ende
 * Was über eine Austeilung hinaus gilt (Vollspiele im Rubber, angefangene Teilkontrakte, Gefahr), steht in state.match
 * und wandert über result().carry in die nächste Runde.
 *
 * Rufe heißen 'P' (passe), 'X' (Kontra), 'XX' (Rekontra) und '1C' bis '7N'. Farben als Zahl: 0 Treff, 1 Karo, 2 Coeur, 3 Pik, 4 ohne Trumpf.
 */
export default (kit) => {
  const { suit, rank, show, hide } = kit;
  const SEATS = [0, 1, 2, 3]; const SUITS = 'CDHS'; const LETTER = 'CDHSN'; const RANKS = '23456789TJQKA'; const height = (c) => RANKS.indexOf(rank(c)); const strainOf = (c) => SUITS.indexOf(suit(c));
  const NAME = [{ de: 'Treff', en: 'clubs' }, { de: 'Karo', en: 'diamonds' }, { de: 'Coeur', en: 'hearts' }, { de: 'Pik', en: 'spades' }, { de: 'Ohne Trumpf', en: 'no trump' }];
  const ONE = ['club', 'diamond', 'heart', 'spade', 'no trump']; const CARD = { A: { de: 'Ass', en: 'ace' }, K: { de: 'König', en: 'king' }, Q: { de: 'Dame', en: 'queen' }, J: { de: 'Bube', en: 'jack' }, T: { de: 'Zehn', en: 'ten' } };
  const s = (i) => `{s${i}}`; const side = (seat) => seat % 2; const mate = (seat) => (seat + 2) % 4; const pair = (t, word = 'und') => `${s(t)} ${word} ${s(t + 2)}`; const cap = (t) => t[0].toUpperCase() + t.slice(1);
  const minus = (n) => String(n).replace('-', '−'); const both = (de, en) => ({ de, en }); const mapped = (t, fn) => ({ de: fn(t.de), en: fn(t.en) });

  /* ---------------------------------------------------------------- */
  /* Gebote                                                            */
  /* ---------------------------------------------------------------- */
  const isBid = (c) => c >= '1' && c < '8'; const bid = (c) => ({ level: +c[0], strain: LETTER.indexOf(c[1]), num: num(c) }); const num = (c) => (+c[0] - 1) * 5 + LETTER.indexOf(c[1]);
  const callName = (c) => {
    if (c === 'P') return both('Passe', 'Pass'); if (c === 'X') return both('Kontra', 'Double'); if (c === 'XX') return both('Rekontra', 'Redouble');
    const { level, strain } = bid(c); return both(`${level} ${NAME[strain].de}`, `${level} ${level === 1 ? ONE[strain] : NAME[strain].en}`);
  };
  /** Was darf der Sitz am Zug rufen? */
  function allowed(state) {
    const { calls, dealer, opt } = state; const seat = state.turn; if (state.stumm[seat]) return ['P'];
    const last = calls.findLastIndex(isBid); const out = ['P']; const n = last < 0 ? -1 : num(calls[last]);
    if (last >= 0 && opt.kontra) { const theirs = side(dealer + last) !== side(seat); const after = calls.slice(last + 1).filter((c) => c !== 'P').at(-1); if (theirs && !after) out.push('X'); if (!theirs && after === 'X') out.push('XX'); }
    for (let i = n + 1; i < 35; i++) out.push(`${Math.floor(i / 5) + 1}${LETTER[i % 5]}`); return out;
  }
  /** Das Ergebnis der Reizung: Kontrakt oder null, wenn alle gepasst haben. */
  function settled(calls, dealer) {
    const last = calls.findLastIndex(isBid); if (last < 0) return null; const { level, strain } = bid(calls[last]); const team = side(dealer + last); const first = calls.findIndex((c, i) => isBid(c) && bid(c).strain === strain && side(dealer + i) === team);
    const after = calls.slice(last + 1); return { level, strain, x: after.includes('XX') ? 2 : after.includes('X') ? 1 : 0, seat: (dealer + first) % 4 };
  }

  /* ---------------------------------------------------------------- */
  /* Wertung                                                           */
  /* ---------------------------------------------------------------- */
  const perTrick = (strain) => (strain < 2 ? 20 : 30);
  /** Punkte für die gebotenen Stiche. Ab 100 ist es ein Vollspiel. */
  const trickPoints = (c) => (c.level * perTrick(c.strain) + (c.strain === 4 ? 10 : 0)) * 2 ** c.x;
  /** Strafe für n Faller. */
  function penalty(n, x, vul) {
    if (!x) return n * (vul ? 100 : 50); let sum = 0; for (let i = 1; i <= n; i++) sum += vul ? (i === 1 ? 200 : 300) : i === 1 ? 100 : i < 4 ? 200 : 300; return sum * x;
  }
  /**
   * Zählt einen Kontrakt aus. made: Stiche des Alleinspielers. style: 'turnier' | 'chicago' | 'rubber'.
   * Ergebnis: { below (gebotene Stiche), steps: [{ label, value }], points } für die Seite, die etwas bekommt, dazu won.
   */
  function count(c, made, vul, { rubber = false, partial = true } = {}) {
    const steps = []; const add = (value, de, en) => { steps.push({ label: { de, en }, value }); }; const over = made - 6 - c.level; const { x } = c;
    if (over < 0) { const n = -over; add(penalty(n, x, vul), `${n === 1 ? 'Ein Faller' : `${n} Faller`}${vul ? ' in Gefahr' : ''}${x ? x > 1 ? ', Rekontra' : ', Kontra' : ''}`, `${n === 1 ? 'One undertrick' : `${n} undertricks`}${vul ? ', vulnerable' : ''}${x ? x > 1 ? ', redoubled' : ', doubled' : ''}`); return { won: false, below: 0, steps, points: steps[0].value }; }
    const below = trickPoints(c); const each = perTrick(c.strain);
    add(below, c.strain === 4 ? `Geboten: ${c.level} Ohne Trumpf, 40${c.level > 1 ? ` + ${c.level - 1} × 30` : ''}${x ? `, mal ${2 ** x}` : ''}` : `Geboten: ${c.level} × ${each}${x ? `, mal ${2 ** x}` : ''}`, c.strain === 4 ? `Bid: ${c.level} no trump, 40${c.level > 1 ? ` + ${c.level - 1} × 30` : ''}${x ? `, times ${2 ** x}` : ''}` : `Bid: ${c.level} × ${each}${x ? `, times ${2 ** x}` : ''}`);
    if (over) { const v = x ? 100 * x * (vul ? 2 : 1) : each; add(over * v, `${over === 1 ? 'Ein Überstich' : `${over} Überstiche`}${over > 1 ? ` × ${v}` : ''}`, `${over === 1 ? 'One overtrick' : `${over} overtricks`}${over > 1 ? ` × ${v}` : ''}`); }
    if (!rubber) { if (below >= 100) add(vul ? 500 : 300, `Vollspiel${vul ? ' in Gefahr' : ''}`, `Game${vul ? ', vulnerable' : ''}`); else if (partial) add(50, 'Teilkontrakt', 'Part-score'); }
    if (c.level === 6) add(vul ? 750 : 500, `Kleinschlemm${vul ? ' in Gefahr' : ''}`, `Small slam${vul ? ', vulnerable' : ''}`); if (c.level === 7) add(vul ? 1500 : 1000, `Großschlemm${vul ? ' in Gefahr' : ''}`, `Grand slam${vul ? ', vulnerable' : ''}`);
    if (x) add(50 * x, x > 1 ? 'Rekontra erfüllt' : 'Kontra erfüllt', x > 1 ? 'Made redoubled' : 'Made doubled');
    return { won: true, below, steps, points: kit.sum(steps, (l) => l.value) };
  }
  /** Honneurs: vier oder fünf hohe Trümpfe auf einer Hand, ohne Trumpf alle vier Asse. */
  function honours(hands, strain) {
    for (const seat of SEATS) {
      const n = hands[seat].filter((c) => (strain === 4 ? rank(c) === 'A' : strainOf(c) === strain && height(c) > 7)).length;
      if (strain === 4 ? n === 4 : n > 3) return { seat, value: strain === 4 || n === 5 ? 150 : 100, n };
    } return null;
  }
  /** Turnierplan der Gefahr nach Nummer der Austeilung. Nord ist die Seite, die zuerst gegeben hat. */
  const PLAN = ['', 'N', 'O', 'NO', 'N', 'O', 'NO', '', 'O', 'NO', '', 'N', 'NO', '', 'N', 'O'];
  function danger(opt, match, nr, dealer) {
    if (opt.wertung === 'rubber') return match.games.map((n) => n > 0);
    if (opt.wertung === 'chicago') { const k = (nr - 1) % 4; if (k === 0) return [false, false]; if (k === 3) return [true, true]; const t = side(dealer + (opt.chicagogefahr === 'gegner' ? 1 : 0)); return [t === 0, t === 1]; }
    if (opt.gefahr !== 'plan') return [opt.gefahr === 'immer', opt.gefahr === 'immer']; const north = side(match.north); const p = PLAN[(nr - 1) % 16]; const v = [false, false]; if (p.includes('N')) v[north] = true; if (p.includes('O')) v[1 - north] = true; return v;
  }
  /** Punktausgleich: So viel ist ein Blatt mit so vielen Figurenpunkten im Schnitt wert, sonst und in Gefahr. */
  const PAR = [[0, 0], [50, 50], [70, 70], [110, 110], [200, 290], [300, 440], [350, 520], [400, 600], [430, 630], [460, 660], [490, 690], [600, 900], [700, 1050], [900, 1350], [1000, 1500], [1100, 1650], [1200, 1800], [1300, 1950]];
  const parOf = (hcp, vul) => PAR[Math.min(17, hcp - 20)][vul ? 1 : 0];
  const IMP = [20, 50, 90, 130, 170, 220, 270, 320, 370, 430, 500, 600, 750, 900, 1100, 1300, 1500, 1750, 2000, 2250, 2500, 3000, 3500, 4000]; const imps = (d) => IMP.filter((x) => Math.abs(d) >= x).length * Math.sign(d);

  /* ================================================================ */
  /* Bietsystem                                                         */
  /* ================================================================ */
  /*
   * Eine Regel sagt, wann ein Gebot passt, und zugleich, was es den anderen erzählt:
   *   { call, hcp | pts | fit, len, bal, stop, if, force, art, ask }
   * rules(x) liefert für eine Lage alle Regeln, die beste zuerst. Der Bieter nimmt die erste, die zu seinem Blatt passt.
   * Die Lage x hängt nur von dem ab, was der ganze Tisch gehört hat. Deshalb kann jeder jedes Gebot genauso zurückübersetzen,
   * auch die der Menschen. Alles in read() ist öffentlich.
   *
   * Punkte: hcp Figurenpunkte, pts dazu 1 je Karte ab der fünften einer Farbe, fit: [Farbe, von, bis] mit Zuschlag für kurze Farben.
   */
  const NUMBER = { de: ['keine', 'eine', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht'], en: ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'] };

  /** Bewertet ein Blatt. */
  const looked = new Map();
  function look(hand) {
    const key = hand.join(); let h = looked.get(key); if (h) return h; if (looked.size > 4000) looked.clear();
    const by = [[], [], [], []]; for (const c of hand) by[SUITS.indexOf(c[0])].push(RANKS.indexOf(c[1])); for (const l of by) l.sort((a, b) => b - a);
    const len = by.map((l) => l.length); const hc = by.map((l) => kit.sum(l, (r) => Math.max(0, r - 8))); const hcp = kit.sum(hc); const long = kit.sum(len, (n) => Math.max(0, n - 4)); const short = kit.sum(len, (n) => [5, 3, 1][n] || 0);
    const pairs = len.filter((n) => n === 2).length; const thin = len.some((n) => n < 2);
    h = {
      by, len, hc, hcp, long, pts: hcp + long, fit: hcp + Math.max(long, short), bal: !thin && pairs < 2, even: !thin && pairs < 3, aces: by.filter((l) => l[0] === 12).length, kings: by.filter((l) => l.includes(11)).length,
      stop: by.map((l) => l[0] === 12 || (l[0] === 11 && l.length > 1) || (l[0] === 10 && l.length > 2) || (l[0] === 9 && l.length > 3)), top: by.map((l) => l.filter((r) => r > 9).length), five: by.map((l) => l.filter((r) => r > 7).length),
    };
    looked.set(key, h); return h;
  }

  const within = (v, [a, b]) => v >= a && v <= b;
  /** Passt die Regel zum Blatt? */
  function suits(rule, h) {
    if (rule.hcp && !within(h.hcp, rule.hcp)) return false; if (rule.pts && !within(h.pts, rule.pts)) return false; if (rule.fit && !within(h.fit, rule.fit)) return false;
    if (rule.bal && !h.bal) return false; if (rule.len) for (const s in rule.len) if (!within(h.len[s], rule.len[s])) return false;
    if (rule.stop && !rule.stop.every((s) => h.stop[s])) return false; return !rule.if || rule.if(h);
  }

  const ALLES = { lo: 0, hi: 37, min: [0, 0, 0, 0], max: [13, 13, 13, 13], bal: false };
  const points = (rule) => rule.hcp || rule.pts || rule.fit || null;

  /** Fasst alle Regeln zu einem Gebot zusammen: Was weiß der Tisch danach? */
  function meaning(list, call, x) {
    const fits = list.filter((r) => r.call === call); if (!fits.length) return loose(x, call); const same = fits.some((r) => !r.rare) ? fits.filter((r) => !r.rare) : fits;   // rare: Notlösungen, die das Versprechen nicht ändern
    const m = { call, lo: 40, hi: 0, min: [13, 13, 13, 13], max: [0, 0, 0, 0], bal: true, force: same[0].force || 0, art: same[0].art || null, ask: same[0].ask || null, stop: same[0].stop || null, set: same[0].set ?? null, named: same[0].named ?? null, rules: same };
    for (const r of same) { const p = points(r) || [0, 37]; m.lo = Math.min(m.lo, p[0]); m.hi = Math.max(m.hi, p[1]); if (!r.bal) m.bal = false; for (let s = 0; s < 4; s++) { const l = r.len?.[s] || [0, 13]; m.min[s] = Math.min(m.min[s], l[0]); m.max[s] = Math.max(m.max[s], l[1]); } }
    m.hi = Math.min(m.hi, 37); return m;
  }
  /** Ein Gebot, das im System nicht vorkommt: so lesen, wie es klingt. */
  function loose(x, call) {
    const m = { call, lo: 0, hi: 37, min: [0, 0, 0, 0], max: [13, 13, 13, 13], bal: false, force: 0, art: null, ask: null, stop: null, set: null, named: null, rules: null, odd: true };
    if (call === 'P') { m.hi = Math.max(0, Math.min(37, 24 - x.P.lo)); if (x.forced) m.hi = 37; return m; }
    if (call === 'X') { m.lo = 10; m.art = { de: 'Kontra', en: 'Double' }; return m; }
    if (call === 'XX') { m.lo = 10; return m; }
    const { level, strain } = bid(call); m.lo = Math.max(0, Math.min(16, [0, 17, 20, 22, 24, 27, 32, 36][level] - Math.max(x.P.lo, 0))); if (!x.ours && !x.his.length) m.lo = Math.min(m.lo, 6 + level * 2);
    if (strain === 4) { m.bal = true; return m; } m.named = strain; const known = x.P.min[strain]; m.min[strain] = known >= 3 ? Math.max(2, 8 - known) : Math.max(x.M.min[strain] + 1, x.M.min[strain] ? 6 : level > 2 ? 5 : 4); if (m.min[strain] > 7) m.min[strain] = 7; return m;
  }
  /** Neues Wissen über einen Sitz mit dem alten verrechnen. Widersprüche: Das Neuere gilt. */
  function learn(k, m) {
    const lo = Math.max(k.lo, m.lo); const hi = Math.min(k.hi, m.hi); if (lo <= hi) { k.lo = lo; k.hi = hi; } else { k.lo = m.lo; k.hi = m.hi; }
    for (let s = 0; s < 4; s++) { const a = Math.max(k.min[s], m.min[s]); const b = Math.min(k.max[s], m.max[s]); if (a <= b) { k.min[s] = a; k.max[s] = b; } }
    const sum = kit.sum(k.min); for (let s = 0; s < 4; s++) k.max[s] = Math.min(k.max[s], 13 - (sum - k.min[s])); if (m.bal) k.bal = true; if (m.named != null && !k.named.includes(m.named)) k.named.push(m.named);
  }

  /** Die Lage vor dem nächsten Ruf, aus Sicht von seat. */
  function scene(calls, dealer, opt, sense, know) {
    const n = calls.length; const seat = (dealer + n) % 4; const pard = (seat + 2) % 4; const last = calls.findLastIndex(isBid); const top = last < 0 ? null : { ...bid(calls[last]), seat: (dealer + last) % 4, at: last };
    let dbl = 0; for (let i = last + 1; i < n; i++) if (calls[i] === 'X') dbl = 1; else if (calls[i] === 'XX') dbl = 2;
    const of = (s) => calls.map((c, i) => ({ call: c, at: i, m: sense[i] })).filter((c) => (dealer + c.at) % 4 === s); const said = (s) => of(s).filter((c) => c.call !== 'P'); const first = calls.findIndex(isBid); const opener = first < 0 ? null : (dealer + first) % 4;
    const mine = said(seat); const his = said(pard); const ours = opener !== null && opener % 2 === seat % 2; const rho = n ? calls[n - 1] : null; const lho = n > 2 ? calls[n - 3] : null; const partner = n > 1 ? calls[n - 2] : null; const pm = n > 1 ? sense[n - 2] : null;
    const x = { calls, dealer, opt, seat, pard, top, dbl, opener, first: first < 0 ? null : bid(calls[first]), mine, his, theirs: [...said((seat + 1) % 4), ...said((seat + 3) % 4)].sort((a, b) => a.at - b.at), ours, rho, lho, partner, pm, know, P: know[pard], M: know[seat], turns: of(seat).length, passes: n };
    x.their = !!top && top.seat % 2 !== seat % 2; x.gf = [...mine, ...his].some((c) => c.m.force === 2) && !(top && !x.their && (top.level > 4 || top.num >= num('3N')));
    x.forced = rho === 'P' && ((pm?.force === 1 && partner !== 'P') || x.gf); x.wait = x.gf || (pm?.force === 1 && partner !== 'P');
    x.may = (c) => legalCall(x, c); x.at = (strain) => { const level = !top ? 1 : top.strain < strain ? top.level : top.level + 1; return `${level}${LETTER[strain]}`; };   // 8 heißt: geht nicht mehr, legalCall() wirft es heraus
    return x;
  }
  function legalCall(x, c) {
    if (c === 'P') return true; if (c === 'X') return x.opt.kontra && x.their && x.dbl === 0; if (c === 'XX') return x.opt.kontra && !!x.top && !x.their && x.dbl === 1; return num(c) < 35 && (!x.top || num(c) > x.top.num);
  }

  /** Liest die ganze Reizung. Liefert je Ruf die Bedeutung, dazu das Wissen über jeden Sitz und die Lage für den Nächsten. */
  const readings = new Map();
  function read(state) {
    const { calls, dealer, opt } = state; const key = `${dealer}${opt.stark ? 's' : ''}${opt.transfer ? 't' : ''}${opt.kontra ? '' : 'k'}|${calls.join()}`; let r = readings.get(key); if (r) return r; if (readings.size > 600) readings.clear();
    const know = SEATS.map(() => ({ ...ALLES, min: [0, 0, 0, 0], max: [13, 13, 13, 13], named: [] })); const sense = [];
    for (let i = 0; i < calls.length; i++) { const x = scene(calls.slice(0, i), dealer, opt, sense, know); const m = meaning(rules(x), calls[i], x); sense.push(m); learn(know[x.seat], m); }
    const x = scene(calls, dealer, opt, sense, know); r = { sense, know, x, rules: rules(x) }; readings.set(key, r); return r;
  }

  /** Alle Regeln für die Lage, die beste zuerst. Was gerade nicht erlaubt ist, fällt heraus. */
  function rules(x) {
    let list;
    if (!x.top) list = opening(x);
    else if (x.pm?.ask && x.partner !== 'P') list = answer(x);
    else if (x.mine.length && x.mine.at(-1).m.ask && x.his.at(-1)?.at > x.mine.at(-1).at) list = followUp(x);
    else if (x.ours && x.opener === x.pard && !x.mine.length && x.his.length === 1) list = response(x);
    else if (x.ours && x.opener === x.seat && x.mine.length === 1) list = rebid(x);
    else if (!x.ours && !x.mine.length && !x.his.length) list = overcall(x);
    else if (!x.ours && !x.mine.length && x.his.length === 1) list = advance(x);
    else list = later(x);
    return list.filter((r) => r && x.may(r.call));
  }

  /* ------------------------------------------------------- Eröffnen */
  const STARK = { de: 'Sehr starkes Blatt. Sagt nichts über Treff', en: 'A very strong hand. It says nothing about clubs' };
  function opening(x) {
    const fourth = x.passes === 3; const solid = (h) => h.hcp >= 10; const top = x.opt.stark ? 19 : 21;
    const list = [
      { call: '2C', pts: [22, 40], art: STARK, force: 1, ask: 'stark' }, { call: '2N', hcp: [20, 21], bal: true }, { call: '1N', hcp: [15, 17], bal: true },
    ];
    if (x.opt.stark) for (const s of [3, 2, 1]) list.push({ call: `2${LETTER[s]}`, pts: [20, 21], len: { [s]: [5, 13] }, force: 1, named: s, if: (h) => h.len[s] === Math.max(...h.len) });
    list.push(
      { call: '1S', pts: [12, top], len: { 3: [5, 13] }, named: 3, if: (h) => solid(h) && h.len[3] >= Math.max(...h.len) }, { call: '1H', pts: [12, top], len: { 2: [5, 13] }, named: 2, if: (h) => solid(h) && h.len[2] >= Math.max(...h.len) },
      { call: '1D', pts: [12, top], len: { 1: [4, 13] }, named: 1, if: (h) => solid(h) && h.len[1] >= h.len[0] }, { call: '1C', pts: [12, top], len: { 0: [3, 13] }, named: 0, if: (h) => solid(h) && h.len[0] >= h.len[1] },
      { call: '1D', pts: [12, top], len: { 1: [3, 13] }, named: 1, if: solid },
    );
    if (!fourth) {
      for (const s of [3, 2]) list.push({ call: `4${LETTER[s]}`, hcp: [5, 10], len: { [s]: [8, 13] }, named: s, art: SPERRE });
      for (const s of [3, 2, 1, 0]) list.push({ call: `3${LETTER[s]}`, hcp: [5, 10], len: { [s]: [7, 13] }, named: s, art: SPERRE, if: (h) => h.top[s] > 0 });
      if (!x.opt.stark) for (const s of [3, 2, 1]) list.push({ call: `2${LETTER[s]}`, hcp: [6, 10], len: { [s]: [6, 6] }, named: s, art: { de: 'Schwach mit langer Farbe', en: 'Weak with a long suit' }, if: (h) => h.hc[s] >= 4 && !h.len.some((n, i) => i > 1 && i !== s && n > 3) });
    }
    list.push({ call: 'P', pts: [0, 11] }); return list;
  }
  const SPERRE = { de: 'Sperrgebot: schwach mit sehr langer Farbe', en: 'A blocking bid: weak with a very long suit' };

  /* ------------------------------------------------------- Antworten */
  function response(x) {
    const o = x.first; const s = o.strain; const by = x.rho; const L = (c) => c;
    if (s === 4) return by === 'P' ? overNoTrump(x, x.P.lo, x.P.hi) : overNoTrumpBusy(x);
    if (o.level >= 2) return overWeak(x);
    const busy = by !== 'P'; const their = busy && isBid(by) ? bid(by) : null; const stop = their && their.strain < 4 ? [their.strain] : null; const list = []; const major = s > 1; const bare = LETTER[s];
    if (their?.strain === 4) {
      list.push({ call: 'X', hcp: [9, 40], art: STRAF }); for (const t of [3, 2, 1, 0]) list.push({ call: x.at(t), pts: [4, 9], len: { [t]: [t === s ? 3 : 5, 13] }, named: t }); list.push({ call: 'P', pts: [0, 9] }); return list;
    }
    const best = (t) => (h) => h.len[t] === Math.max(...h.len.filter((_, i) => i !== s)) || h.len[t] >= 5;
    if (by === 'X') list.push({ call: 'XX', hcp: [10, 40], len: major ? { [s]: [0, 2] } : {}, art: { de: 'Stark, die Punkte gehören uns', en: 'Strong, we have the points' } });
    if (major) {
      list.push({ call: '4N', ...ace(), fit: [19, 40], len: { [s]: [4, 13] }, set: s, if: (h) => h.aces > 0 });
      if (!busy) for (const t of [0, 1, 2]) if (t !== s) list.push({ call: `2${LETTER[t]}`, pts: [11, 40], len: { [t]: [t === 2 ? 5 : 4, 13] }, named: t, force: 1, if: (h) => h.len[s] > 2 && h.fit > 16 && h.len[t] > (t === 2 ? 4 : 3) });
      list.push({ call: `4${bare}`, fit: [13, 18], len: { [s]: [3, 13] } }, { call: `3${bare}`, fit: [10, 12], len: { [s]: [3, 13] } }, { call: `2${bare}`, fit: [6, 9], len: { [s]: [3, 13] } });
    }
    if (their) {   // Kontra nach einer Zwischenreizung zeigt die Farben, die noch keiner genannt hat
      const open = [3, 2].filter((t) => t !== s && t !== their.strain); const many = { [open[0]]: [4, 13] }; if (open.length > 1) many[open[1]] = [4, 13]; if (!open.length) { many[0] = [4, 13]; many[1] = [4, 13]; }
      if (their.level < 3 || (their.level === 3 && their.strain < 2)) list.push({ call: 'X', pts: [their.level > 1 ? 8 : 7, 40], len: many, art: NEGATIV, force: 1, if: (h) => !open.some((t) => h.len[t] >= 5 && num(x.at(t)) < 5 && h.pts > 5) && !(open.length === 1 && h.len[open[0]] >= 5 && h.pts > 10) });
    }
    for (const t of [3, 2]) if (t !== s && (!their || t !== their.strain)) {
      const c = x.at(t); const lv = +c[0]; const need = lv === 1 ? 6 : lv === 2 ? 11 : 13; const n = lv > 1 ? 5 : their && t === 3 && their.strain === 2 && !major ? 5 : 4;
      list.push({ call: c, pts: [by === 'X' && lv > 1 ? 6 : need, by === 'X' && lv > 1 ? 9 : 40], len: { [t]: [n, 13] }, named: t, force: by === 'X' && lv > 1 ? 0 : 1, if: (h) => h.len[t] === Math.max(h.len[2], h.len[3]) && (h.len[2] !== h.len[3] || (h.len[t] > 4 ? t === 3 || s === 3 : t === 2 || s === 2)) && !(lv > 1 && h.bal && h.len[t] < 5) });
    }
    if (!major) {
      if (s === 0) list.push({ call: x.at(1), pts: [+x.at(1)[0] === 1 ? 6 : 11, 40], len: { 1: [4, 13] }, named: 1, force: 1, if: (h) => !(h.bal && h.hcp > 5 && !busy && h.len[1] < 5) }); else list.push({ call: x.at(0), pts: [+x.at(0)[0] === 2 ? 11 : 13, 40], len: { 0: [5, 13] }, named: 0, force: 1 });
    } else for (const t of [1, 0]) if (!their || t !== their.strain) { const c = x.at(t); const lv = +c[0]; const quiet = by === 'X'; list.push({ call: c, pts: quiet ? [6, 9] : [lv > 2 ? 13 : 11, 40], len: { [t]: [busy ? 5 : 4, 13] }, named: t, force: quiet ? 0 : 1, if: (h) => best(t)(h) && !(h.bal && h.len[t] < 5 && h.hcp < 16) }); }
    if (!major) {
      const n = s === 0 ? 5 : 4; list.push({ call: '4N', ...ace(), fit: [21, 40], len: { [s]: [5, 13] }, set: s, if: (h) => h.aces > 0 }, { call: `5${bare}`, fit: [16, 20], len: { [s]: [5, 13] }, if: (h) => !h.even });
      list.push({ call: '3N', hcp: [13, 18], stop }, { call: '2N', hcp: [11, 12], bal: true, stop }, { call: `3${bare}`, fit: [10, 12], len: { [s]: [n, 13] } }, { call: `2${bare}`, fit: [6, 9], len: { [s]: [n, 13] }, if: (h) => !h.bal || !!stop }, { call: '1N', hcp: [6, 10], stop }, { call: `2${bare}`, fit: [6, 9], len: { [s]: [n, 13] } });
    } else list.push({ call: '3N', hcp: [13, 16], bal: true, stop }, { call: '2N', hcp: [11, 12], bal: true, stop }, { call: '1N', hcp: [6, 10], stop });
    if (!busy) list.push({ call: major ? '2C' : s ? '3N' : '1D', pts: [11, 40], force: major || !s ? 1 : 0, len: major ? { 0: [3, 13] } : {}, if: (h) => h.pts > 12, rare: true }, { call: '1N', pts: [6, 40], rare: true });
    list.push({ call: 'P', pts: [0, busy ? 10 : 5] }); return list.map(L);
  }
  const STRAF = { de: 'Strafkontra: Das verliert ihr', en: 'Penalty double: you will go down' };
  const NEGATIV = { de: 'Kontra zur Auskunft: Ich habe die Farben, die noch niemand genannt hat', en: 'Takeout double: I hold the suits nobody has named' };
  const INFO = { de: 'Kontra zur Auskunft: Partner, nenn deine längste Farbe', en: 'Takeout double: partner, name your longest suit' };
  const ace = () => ({ ask: 'asse', force: 1, art: { de: 'Assfrage (Blackwood)', en: 'Asks for aces (Blackwood)' } });

  /** Antworten auf 1 oder 2 Ohne Trumpf. lo und hi: Punkte des Partners. */
  function overNoTrump(x, lo, hi) {
    const L = x.top.level + 1; const g = 25 - lo; const wide = hi - lo >= 2 && L === 2; const inv = wide ? g - 2 : g; const list = []; const next = L + 1; const both = { de: 'Stayman: Hast du vier Karten in Coeur oder Pik?', en: 'Stayman: do you hold four cards in hearts or spades?' };
    if (x.opt.transfer) for (const t of [3, 2]) list.push({ call: `${L}${LETTER[t - 1]}`, pts: [0, 40], len: { [t]: [5, 13] }, ask: 'transfer', set: t, force: 1, art: t === 3 ? { de: 'Transfer: Partner, biete Pik', en: 'Transfer: partner, bid spades' } : { de: 'Transfer: Partner, biete Coeur', en: 'Transfer: partner, bid hearts' }, if: (h) => h.len[t] >= h.len[5 - t] });
    list.push({ call: '6N', hcp: [33 - lo, 36 - lo], bal: true }, { call: '4N', hcp: [33 - hi, 32 - lo], bal: true, art: { de: 'Schlemmfrage: Mit dem Höchstwert weiter', en: 'Slam try: go on with a maximum' }, ask: 'mehr' });
    list.push({ call: `${L}C`, pts: [inv, 40], len: {}, ask: 'stayman', force: 1, art: both, if: (h) => (h.len[2] === 4 || h.len[3] === 4 || (inv < g && h.pts < g && (h.len[2] === 5 || h.len[3] === 5))) && !(h.len[2] === 3 && h.len[3] === 4 && h.bal && h.len[0] === 3 && h.len[1] === 3) });
    if (!x.opt.transfer) {
      for (const t of [3, 2]) list.push({ call: `4${LETTER[t]}`, pts: [g, 32 - lo], len: { [t]: [6, 13] }, named: t }, { call: `3${LETTER[t]}`, pts: [g, 40], len: { [t]: [5, 13] }, named: t, force: 2 });
      if (L === 2) for (const t of [3, 2, 1]) list.push({ call: `2${LETTER[t]}`, pts: [0, inv - 1], len: { [t]: [5, 13] }, named: t, art: { de: 'Schwach, will hier spielen', en: 'Weak, wants to play here' }, if: (h) => h.len[t] === Math.max(...h.len) });
    }
    list.push({ call: '3N', hcp: [Math.max(0, g - 1), 32 - hi], if: (h) => h.pts >= g }); if (wide) list.push({ call: `${L}N`, hcp: [inv - 1, g - 1], if: (h) => h.pts >= inv });
    if (next < 4) list.push({ call: '4N', ...ace(), pts: [34 - lo, 40], if: (h) => !h.bal }); list.push({ call: '3N', pts: [g, 40] }, { call: 'P', pts: [0, inv - 1] }); return list;
  }
  /** Der Gegner hat über unser Ohne Trumpf geboten. */
  function overNoTrumpBusy(x) {
    const g = 25 - x.P.lo; const list = []; const t = x.their ? x.top.strain : 4; if (x.rho === 'X') list.push({ call: 'XX', hcp: [g - 2, 40], art: { de: 'Stark, die Punkte gehören uns', en: 'Strong, we have the points' } }); else list.push({ call: 'X', hcp: [g - 2, 40], len: t < 4 ? { [t]: [3, 13] } : {}, art: STRAF, if: (h) => t > 3 || h.top[t] > 0 || h.len[t] > 3 });
    for (const s of [3, 2]) if (s !== t) list.push({ call: `4${LETTER[s]}`, pts: [g, 40], len: { [s]: [6, 13] }, named: s }); if (t < 4) list.push({ call: '3N', hcp: [g, 32 - x.P.lo], stop: [t] });
    for (const s of [3, 2, 1, 0]) if (s !== t) { const c = x.at(s); if (c) list.push({ call: c, pts: +c[0] < 3 ? [4, g - 1] : [g - 2, 40], len: { [s]: [5, 13] }, named: s, force: +c[0] < 3 ? 0 : 1 }); }
    list.push({ call: 'P', pts: [0, g + 2] }); return list;
  }
  /** Antworten auf 2 Treff, schwache Zweier (oder starke) und Sperrgebote. */
  function overWeak(x) {
    const { level, strain: s } = x.first; const L = LETTER[s]; const list = []; const busy = x.rho !== 'P'; const strong = x.pm.lo >= 18;
    if (strong) { list.push({ call: '4N', ...ace(), fit: [12, 40], len: { [s]: [3, 13] }, set: s }, { call: x.at(s), fit: [4, 40], len: { [s]: [3, 13] }, force: 2 }, { call: `4${L}`, fit: [0, 4], len: { [s]: [3, 13] }, if: () => s > 1 }); for (const t of [3, 2, 1, 0]) if (t !== s) list.push({ call: x.at(t), pts: [7, 40], len: { [t]: [5, 13] }, named: t, force: 2 }); list.push({ call: '2N', pts: [0, 40], force: 0, art: { de: 'Nichts Besonderes', en: 'Nothing special' } }, { call: 'P', pts: [0, 5] }); return list; }
    const need = level === 2 ? 16 : 15; const few = level === 2 ? 2 : 1;
    if (level < 4) {
      if (s > 1) list.push({ call: `4${L}`, fit: [need, 40], len: { [s]: [few + (level === 2 ? 1 : 0), 13] } }); else list.push({ call: `5${L}`, fit: [18, 40], len: { [s]: [3, 13] }, if: (h) => !h.even });
      if (level === 2 && !busy) list.push({ call: '2N', pts: [15, 40], art: { de: 'Frage: Bist du stark oder schwach für dein Gebot?', en: 'Asks: are you strong or weak for your bid?' }, ask: 'zwei', force: 1 });
      list.push({ call: '3N', hcp: [16, 40], if: (h) => h.stop.filter(Boolean).length > 2 && (h.len[s] > 1) }); for (const t of [3, 2]) if (t !== s && x.at(t)) list.push({ call: x.at(t), pts: [16, 40], len: { [t]: [5, 13] }, named: t, force: 1 });
      if (s > 1) list.push({ call: `4${L}`, fit: [0, 10], len: { [s]: [4, 13] }, art: SPERRE }); if (level === 2) list.push({ call: `3${L}`, fit: [0, 14], len: { [s]: [3, 13] }, art: SPERRE });
    }
    if (busy && x.their) list.push({ call: 'X', hcp: [14, 40], art: STRAF, if: (h) => x.top.strain === 4 || h.len[x.top.strain] > 2 }); list.push({ call: 'P', pts: [0, 15] }); return list;
  }

  /* ------------------------------------------- Fragen beantworten */
  function answer(x) {
    const { ask, set } = x.pm; const list = []; const free = x.rho === 'P'; const at = x.top.level;
    if (!free && ask !== 'asse') return x.mine.length ? later(x) : ask === 'stark' || ask === 'zwei' ? overWeak(x) : later(x);
    if (ask === 'asse' || ask === 'koenige') {
      const what = ask === 'asse' ? { de: ['0 oder 4 Asse', '1 Ass', '2 Asse', '3 Asse'], en: ['0 or 4 aces', '1 ace', '2 aces', '3 aces'] } : { de: ['0 oder 4 Könige', '1 König', '2 Könige', '3 Könige'], en: ['0 or 4 kings', '1 king', '2 kings', '3 kings'] };
      for (let n = 0; n < 4; n++) list.push({ call: `${ask === 'asse' ? 5 : 6}${LETTER[n]}`, count: n, art: { de: `Antwort: ${what.de[n]}`, en: `Answer: ${what.en[n]}` }, if: (h) => (ask === 'asse' ? h.aces : h.kings) % 4 === n }); return list.concat({ call: 'P' });
    }
    if (ask === 'mehr') { const m = x.M; return [{ call: '6N', hcp: [m.hi, 40], art: { de: 'Höchstwert, Schlemm', en: 'Maximum, slam' } }, { call: 'P', hcp: [m.lo, m.hi - 1] }]; }
    if (ask === 'stayman') return [{ call: `${at}H`, len: { 2: [4, 13] }, named: 2 }, { call: `${at}S`, len: { 3: [4, 13], 2: [2, 3] }, named: 3 }, { call: `${at}D`, len: { 2: [2, 3], 3: [2, 3] }, art: { de: 'Keine vier Karten in Coeur oder Pik', en: 'No four cards in hearts or spades' } }].map((r) => ({ hcp: [x.M.lo, x.M.hi], ...r }));
    if (ask === 'transfer') return [{ call: x.at(set), art: { de: 'Führt den Transfer aus', en: 'Completes the transfer' } }];
    if (ask === 'zwei') return [{ call: '3N', hcp: [9, 10], art: { de: 'Stark für das Gebot', en: 'Strong for the bid' } }, { call: `3${LETTER[x.first.strain]}`, hcp: [6, 8], art: { de: 'Schwach für das Gebot', en: 'Weak for the bid' } }];
    if (ask === 'stark') {
      for (const t of [3, 2]) list.push({ call: `2${LETTER[t]}`, pts: [8, 40], len: { [t]: [5, 13] }, named: t, force: 2 }); for (const t of [1, 0]) list.push({ call: `3${LETTER[t]}`, pts: [8, 40], len: { [t]: [5, 13] }, named: t, force: 2 });
      list.push({ call: '2N', hcp: [8, 40], bal: true, force: 2 }, { call: '2D', pts: [0, 40], art: { de: 'Abwarten. Sagt nichts über Karo', en: 'Waiting. It says nothing about diamonds' }, force: 1 }); return list;
    }
    return later(x);
  }
  /** Der Partner hat auf eine Frage geantwortet. */
  function followUp(x) {
    const mine = x.mine.at(-1).m; const { ask, set } = mine; const got = x.pm; const { P } = x; const list = []; if (x.rho !== 'P') return later(x);
    if (ask === 'asse' || ask === 'koenige') {
      const s = set ?? agreed(x) ?? 4; const L = LETTER[s]; const said = got.rules?.[0].count; if (said === undefined) return later(x);
      const all = (h) => { const n = ask === 'asse' ? h.aces : 4; return said === 0 ? (n === 0 ? 0 : n + (P.lo + h.fit > 34 || n === 0 ? 0 : 0)) : n + said; };
      const strong = (h) => (s === 4 ? h.hcp : h.fit) + P.lo; const own = s === 4 ? 'hcp' : 'fit';
      list.push({ call: `7${L}`, [own]: [37 - P.lo, 40], if: (h) => all(h) >= 4 }, { call: `6${L}`, [own]: [0, 40], if: (h) => all(h) >= 3 && strong(h) >= 31 }, { call: `5${L}`, [own]: [0, 40] }, { call: 'P', if: () => x.top.strain === s }, { call: `6${L}`, [own]: [0, 40] }); return list;
    }
    if (ask === 'stayman') {
      const lv = x.top.level; const g = 25 - P.lo; const wide = P.hi - P.lo >= 2 && lv === 2; const hearts = P.min[2] >= 4; const spades = P.min[3] >= 4 && !hearts; const s = hearts ? 2 : spades ? 3 : null;
      if (s !== null) { const F = LETTER[s]; list.push({ call: '4N', ...ace(), fit: [33 - P.lo, 40], len: { [s]: [4, 13] }, set: s }, { call: `4${F}`, fit: [g, 32 - P.lo], len: { [s]: [4, 13] } }); if (wide) list.push({ call: `3${F}`, fit: [g - 2, g - 1], len: { [s]: [4, 13] } }); }
      for (const t of [3, 2]) if (t !== s) { if (wide) list.push({ call: `2${LETTER[t]}`, pts: [g - 2, g - 1], len: { [t]: [5, 13] }, named: t }); list.push({ call: `3${LETTER[t]}`, pts: [g, 40], len: { [t]: [5, 13] }, named: t, force: 2 }); }
      list.push({ call: '6N', hcp: [33 - P.lo, 40] }, { call: '4N', hcp: [33 - P.hi, 32 - P.lo], ask: 'mehr', art: { de: 'Schlemmfrage: Mit dem Höchstwert weiter', en: 'Slam try: go on with a maximum' }, if: (h) => h.bal }, { call: '3N', pts: [g, 40], art: hearts ? { de: 'Kein Fit in Coeur, dafür vier Pik', en: 'No fit in hearts, but four spades' } : null, len: hearts ? { 3: [4, 13] } : {} }, { call: '3N', pts: [g, 40] });
      if (wide) list.push({ call: '2N', pts: [g - 2, g - 1], art: hearts ? { de: 'Kein Fit in Coeur, dafür vier Pik', en: 'No fit in hearts, but four spades' } : null, len: hearts ? { 3: [4, 13] } : {} }); list.push({ call: 'P', pts: [0, g - 1] }); return list;
    }
    if (ask === 'transfer') {
      const lv = x.top.level; const g = 25 - P.lo; const wide = P.hi - P.lo >= 2 && lv === 2; const F = LETTER[set];
      list.push({ call: '4N', ...ace(), fit: [34 - P.lo, 40], len: { [set]: [6, 13] }, set }, { call: `4${F}`, pts: [g, 33 - P.lo], len: { [set]: [6, 13] } }); if (wide) list.push({ call: `3${F}`, pts: [g - 2, g - 1], len: { [set]: [6, 13] } });
      list.push({ call: '3N', pts: [g, 40], len: { [set]: [5, 5] }, art: { de: 'Such dir aus: Ohne Trumpf oder die lange Farbe', en: 'Your choice: no trump or the long suit' } }); if (wide) list.push({ call: '2N', pts: [g - 2, g - 1], len: { [set]: [5, 5] } }); list.push({ call: 'P', pts: [0, g - 1] }); return list;
    }
    if (ask === 'zwei') { const s = x.first.strain; const F = LETTER[s]; const max = got.lo >= 9; return [{ call: s > 1 ? `4${F}` : '3N', fit: [max ? 15 : 17, 40], len: s > 1 ? { [s]: [2, 13] } : {} }, { call: '3N', hcp: [17, 40] }, { call: 'P', pts: [0, 40] }]; }
    if (ask === 'stark') {   // zweites Gebot des Eröffners nach 2 Treff
      list.push({ call: x.at(4)[0] === '2' ? '2N' : '3N', hcp: [22, 24], bal: true }, { call: '3N', hcp: [25, 40], bal: true });
      for (const t of [3, 2, 1, 0]) list.push({ call: x.at(t), pts: [22, 40], len: { [t]: [5, 13] }, named: t, force: 2, if: (h) => h.len[t] === Math.max(...h.len) }); list.push({ call: x.at(4), pts: [22, 40], force: 2 }, { call: x.at(0), pts: [22, 40], force: 2 }); return list;
    }
    return later(x);
  }
  /** Gemeinsame Trumpffarbe nach dem, was beide erzählt haben: mindestens acht Karten, Oberfarben zuerst. */
  function agreed(x) { let best = null; let most = 7; for (const s of [3, 2, 1, 0]) { const n = x.P.min[s] + x.M.min[s]; if (n > most && x.P.min[s] > 1) { best = s; most = n; } if (best !== null && best > 1 && s < 2) break; } return best; }

  /* --------------------------------------- Zweites Gebot des Eröffners */
  function rebid(x) {
    const o = x.first; const s = o.strain; const L = LETTER[s]; const { P } = x; const own = x.partner; const list = []; const stop = x.their && x.top.strain < 4 ? [x.top.strain] : null; const free = x.rho === 'P';
    if (s === 4 || o.level > 1) return later(x);
    if (!x.his.length) {   // der Partner hat gepasst, die Gegner reizen
      if (x.their && x.top.level < 3 && x.top.strain < 4) list.push({ call: 'X', hcp: [15, 40], len: { [x.top.strain]: [0, 2] }, art: INFO, force: 1 }); const c = x.at(s); const lv = c && +c[0];
      if (lv < 4) list.push({ call: c, pts: [lv === 2 ? 14 : 16, 21], len: { [s]: [6, 13] }, named: s }); for (const t of [3, 2, 1, 0]) if (t !== s && x.at(t) && +x.at(t)[0] < 3) list.push({ call: x.at(t), pts: [16, 21], len: { [t]: [4, 13] }, named: t }); list.push({ call: 'P' }); return list;
    }
    if (own === 'P') return later(x);
    if (own === 'XX') { if (x.their && x.top.strain < 4) list.push({ call: 'X', len: { [x.top.strain]: [4, 13] }, art: STRAF }); list.push({ call: 'P' }); return list; }
    const major = s > 1; const g = 25 - P.lo;
    if (own === 'X') {   // Partner hat vier Karten in den Farben, die noch keiner genannt hat
      for (const t of [3, 2]) if (P.min[t] >= 4) { const c = x.at(t); if (!c) continue; const lv = +c[0]; if (lv < 4) list.push({ call: `4${LETTER[t]}`, fit: [19, 40], len: { [t]: [4, 13] } }); if (lv < 3) list.push({ call: `${lv + 1}${LETTER[t]}`, fit: [16, 18], len: { [t]: [4, 13] } }); list.push({ call: c, fit: [12, lv < 3 ? 15 : 18], len: { [t]: [4, 13] } }); }
      list.push({ call: '3N', hcp: [18, 40], stop }); if (x.at(s) && +x.at(s)[0] < 3) list.push({ call: `${+x.at(s)[0] + 1}${L}`, pts: [16, 40], len: { [s]: [6, 13] } }); list.push({ call: x.at(4), hcp: [12, 17], stop, if: () => +x.at(4)[0] < 3 }); for (const t of [1, 0]) if (t !== s && t !== x.top.strain && x.at(t)) list.push({ call: x.at(t), pts: [12, 40], len: { [t]: [4, 13] }, named: t });
      list.push({ call: x.at(s), pts: [12, 21], len: { [s]: [5, 13] } }, { call: 'P', if: (h) => !x.forced || h.len[x.top.strain] > 3, stay: true }, { call: x.at(s), pts: [12, 40], rare: true }); return list;
    }
    const r = bid(own); const t = r.strain;
    if (t === s || t === 4) {   // gehoben oder Ohne Trumpf: Der Partner ist jetzt gut bekannt
      if (t === s && major) {
        list.push({ call: '4N', ...ace(), fit: [33 - P.lo, 40], len: { [s]: [5, 13] }, set: s, if: (h) => h.aces > 0 }, { call: `4${L}`, fit: [Math.min(g - 1, 17), 32 - P.lo] }); if (r.level === 2) list.push({ call: `3${L}`, fit: [15, 16], if: () => free || !x.their }, { call: `3${L}`, fit: [12, 17], len: { [s]: [6, 13] }, art: x.their ? MIT : null, if: () => x.their }); list.push({ call: 'P' }); return list;
      }
      if (t === s) { list.push({ call: '3N', hcp: [Math.min(g, 18), 40], stop, if: (h) => h.stop.filter(Boolean).length > 2 }, { call: `5${L}`, fit: [29 - P.lo, 40], if: (h) => !h.even }); if (r.level === 2) list.push({ call: '2N', hcp: [16, 18], stop, if: (h) => h.stop.filter(Boolean).length > 2 }, { call: `3${L}`, fit: [16, 40] }); list.push({ call: 'P' }); return list; }
      if (r.level === 1) {
        list.push({ call: '3N', hcp: [19, 21], bal: true, stop }, { call: '2N', hcp: [17, 18], bal: true, stop }); if (major) list.push({ call: `4${L}`, pts: [19, 21], len: { [s]: [6, 13] } }); list.push({ call: `3${L}`, pts: [16, 19], len: { [s]: [6, 13] } });
        for (const u of [2, 1, 0]) if (u < s) list.push({ call: `3${LETTER[u]}`, pts: [19, 21], len: { [u]: [4, 13] }, named: u, force: 2 }); list.push({ call: `2${L}`, pts: [12, 15], len: { [s]: [6, 13] } });
        for (const u of [2, 1, 0]) if (u < s) list.push({ call: x.at(u), pts: [12, 18], len: { [u]: [4, 13] }, named: u, if: (h) => !h.bal }); for (const u of [3, 2]) if (u > s) list.push({ call: x.at(u), pts: [17, 21], len: { [u]: [4, 13] }, named: u, force: 1, if: (h) => !h.bal && h.len[s] > h.len[u] }); if (!major) list.push({ call: `2${L}`, pts: [12, 17], len: { [s]: [5, 13] }, if: (h) => !h.even }); list.push({ call: 'P' }); return list;
      }
      return later(x);
    }
    /* Der Partner hat eine neue Farbe genannt */
    const T = LETTER[t]; const c = x.at(t); const lv = c && +c[0]; const need = Math.max(2, 8 - P.min[t]);
    if (P.lo >= 11) {   // stark, ab der Zweierstufe
      if (t > 1) list.push({ call: `4${T}`, fit: [14, 21], len: { [t]: [need, 13] } }, { call: `3${T}`, fit: [12, 13], len: { [t]: [need, 13] }, force: 1 }); list.push({ call: `4${L}`, pts: [16, 21], len: { [s]: [7, 13] }, if: () => major }, { call: `3${L}`, pts: [16, 21], len: { [s]: [6, 13] }, force: 2 });
      list.push({ call: '3N', hcp: [15, 21], bal: true, stop }, { call: '2N', hcp: [12, 14], bal: true, stop }); for (const u of [2, 1, 0]) if (u < s && u !== t && x.at(u)) { const l = +x.at(u)[0]; list.push({ call: x.at(u), pts: [l > 2 ? 15 : 12, 21], len: { [u]: [4, 13] }, named: u, force: l > 2 ? 2 : 1 }); } for (const u of [3, 2]) if (u > s && u !== t && x.at(u) && +x.at(u)[0] === 2) list.push({ call: x.at(u), pts: [16, 21], len: { [u]: [4, 13] }, named: u, force: 2 });
      if (t < 2) list.push({ call: `${lv}${T}`, pts: [12, 21], len: { [t]: [4, 13] }, force: 1 }); list.push({ call: x.at(s), pts: [12, 21], len: { [s]: [5, 13] } }, { call: x.at(4), pts: [12, 21], rare: true }, { call: 'P', if: () => !x.forced }, { call: x.at(s), pts: [12, 21], rare: true }); return list;
    }
    if (t > 1) list.push({ call: `4${T}`, fit: [19, 24], len: { [t]: [need, 13] } }); if (lv < 3) list.push({ call: `${lv + 1}${T}`, fit: [16, 18], len: { [t]: [need, 13] } }); list.push({ call: c, fit: [12, lv < 3 ? 15 : 18], len: { [t]: [need, 13] }, if: () => t > 1 || !free });
    list.push({ call: '2N', hcp: [18, 19], bal: true, stop }); if (major) list.push({ call: `4${L}`, pts: [19, 21], len: { [s]: [6, 13] } });
    for (const u of [3, 2]) if (u !== t && u > s && x.at(u) === `1${LETTER[u]}`) list.push({ call: `2${LETTER[u]}`, pts: [19, 21], len: { [u]: [4, 13] }, named: u, force: 2 }, { call: `1${LETTER[u]}`, pts: [12, 18], len: { [u]: [4, 13] }, named: u, if: (h) => !h.bal || u === 3 || h.len[3] < 4 });
    for (const u of [2, 1, 0]) if (u < s && u !== t && x.at(u)) list.push({ call: `3${LETTER[u]}`, pts: [19, 21], len: { [u]: [4, 13] }, named: u, force: 2 });
    for (const u of [3, 2, 1]) if (u > s && u !== t && x.at(u) === `2${LETTER[u]}`) list.push({ call: `2${LETTER[u]}`, pts: [17, 21], len: { [u]: [4, 13] }, named: u, force: 1, if: (h) => h.len[s] > h.len[u] });
    if (x.at(s) && +x.at(s)[0] < 3) list.push({ call: `3${L}`, pts: [16, 18], len: { [s]: [6, 13] } }); list.push({ call: x.at(s), pts: [12, 15], len: { [s]: [6, 13] }, if: () => +x.at(s)[0] < 3 });
    for (const u of [2, 1, 0]) if (u < s && u !== t && x.at(u) === `2${LETTER[u]}`) list.push({ call: `2${LETTER[u]}`, pts: [12, 18], len: { [u]: [4, 13] }, named: u, if: (h) => !h.bal });
    if (t === 1) list.push({ call: c, fit: [12, 15], len: { 1: [4, 13] }, if: (h) => !h.bal });
    list.push({ call: '1N', hcp: [12, 14], bal: true }, { call: x.at(s), pts: [12, 17], len: { [s]: [5, 13] }, if: () => x.at(s)[0] === '2' }); if (t > 1) list.push({ call: c, fit: [12, 17], len: { [t]: [3, 13] }, if: () => lv < 3, rare: true }); list.push({ call: x.at(4), pts: [12, 17], if: () => x.at(4) === '1N', rare: true }, { call: 'P', if: () => !x.forced }, { call: x.at(s), pts: [12, 21], rare: true }, { call: x.at(4), pts: [12, 21], rare: true }); return list;
  }
  const MIT = { de: 'Will nur mitbieten, nicht mehr', en: 'Only competing, not inviting' };

  /* ----------------------------------------------- Gegenreizung */
  function overcall(x) {
    const { top } = x; const t = top.strain; const list = []; const theirs = [...new Set(x.theirs.filter((c) => isBid(c.call) && bid(c.call).strain < 4 && !(c.m.art && c.m.force)).map((c) => bid(c.call).strain))]; const late = x.rho === 'P' && x.partner === 'P' && top.level < 3 ? 3 : 0; const lv = top.level;
    const two = theirs.length > 1; const foreign = [3, 2, 1, 0].filter((u) => !theirs.includes(u));
    if (t === 4 && x.first.strain === 4) {
      if (lv < 3) list.push({ call: 'X', hcp: [lv === 1 ? 16 : 18, 40], art: STRAF }); for (const u of [3, 2, 1, 0]) if (x.at(u) && +x.at(u)[0] < 4) list.push({ call: x.at(u), pts: [lv === 1 ? 11 : 13, 17], len: { [u]: [lv === 1 ? 5 : 6, 13] }, named: u, if: (h) => h.top[u] > 1 || h.len[u] > 5 }); list.push({ call: 'P', pts: [0, 16] }); return list;
    }
    if (x.first.call === '2C') { for (const u of [3, 2, 1, 0]) if (x.at(u) && +x.at(u)[0] < 4) list.push({ call: x.at(u), pts: [9, 17], len: { [u]: [6, 13] }, named: u, if: (h) => h.top[u] > 1 }); list.push({ call: 'P', pts: [0, 21] }); return list; }
    const base = [0, 12, 13, 15, 16, 18][Math.min(lv, 5)] - late; const takeout = lv < 4 || (lv === 4 && t < 4);
    if (takeout && t < 4) list.push({ call: 'X', hcp: [18, 40], art: INFO, force: 1 });
    if (t < 4) { if (lv === 1) list.push({ call: '1N', hcp: late ? [11, 14] : [15, 17], bal: true, stop: theirs }); if (lv === 2) list.push({ call: '2N', hcp: [15, 18], bal: true, stop: theirs }); if (lv === 3) list.push({ call: '3N', hcp: [16, 21], stop: theirs, if: (h) => h.even }); }
    for (const u of foreign) {
      const c = x.at(u); if (!c) continue; const l = +c[0]; if (u < 2 && takeout) list.push({ call: 'X', hcp: [base, 17], len: shape(theirs), art: INFO, force: 1 });
      if (l === 1) list.push({ call: c, pts: [8 - (late ? 1 : 0), 17], len: { [u]: [5, 13] }, named: u, if: (h) => h.top[u] > 0 && h.len[u] === Math.max(...foreign.map((v) => h.len[v])) });
      if (l === 2) list.push({ call: c, pts: [11 - (late ? 2 : 0) + (two ? 1 : 0), 17], len: { [u]: [5, 13] }, named: u, if: (h) => (h.top[u] > 1 || h.len[u] > 5) && h.len[u] === Math.max(...foreign.map((v) => h.len[v])) });
      if (l === 3) list.push({ call: c, pts: [13, 18], len: { [u]: [lv === 2 && top.num < 9 && x.first.level > 1 ? 5 : 6, 13] }, named: u, if: (h) => h.top[u] > 1 }); if (l < 5 && u > 1 && lv > 1) list.push({ call: `4${LETTER[u]}`, pts: [15, 21], len: { [u]: [7, 13] }, named: u });
      if (!late && l < 3) list.push({ call: `${l + 1}${LETTER[u]}`, hcp: [5, 10], len: { [u]: [l === 1 ? 6 : 7, 13] }, named: u, art: SPERRE, if: (h) => h.top[u] > 1 || h.hc[u] > 4 });
    }
    if (takeout) list.push({ call: 'X', hcp: [base, 17], len: shape(theirs), art: INFO, force: 1 }); list.push({ call: 'P', pts: [0, 17 - late] }); return list;
  }
  /** Verteilung für ein Auskunftskontra: kurz in ihrer Farbe, mindestens drei Karten überall sonst. */
  const shape = (theirs) => Object.fromEntries([0, 1, 2, 3].map((s) => [s, theirs.includes(s) ? [0, theirs.length > 1 ? 3 : 2] : [theirs.length > 1 ? 4 : 3, 13]]));

  /** Der Partner hat gegengereizt oder kontriert. */
  function advance(x) {
    const his = x.his[0]; const list = []; const free = x.rho === 'P'; const theirs = [...new Set(x.theirs.filter((c) => isBid(c.call) && bid(c.call).strain < 4 && !(c.m.art && c.m.force)).map((c) => bid(c.call).strain))]; const { P } = x;
    if (his.call === 'X') {
      if (his.m.art !== INFO) return later(x); const t = theirs.at(-1) ?? 4; const open = [3, 2, 1, 0].filter((u) => !theirs.includes(u)); const longest = (u) => (h) => h.len[u] === Math.max(...open.map((v) => h.len[v] + (v > 1 && u < 2 ? 0.5 : 0))) || (u > 1 && h.len[u] >= 4 && h.len[u] + 1 >= Math.max(...open.map((v) => h.len[v])));
      if (free && t < 4) list.push({ call: 'P', hcp: [6, 40], len: { [t]: [5, 13] }, if: (h) => h.top[t] > 1 && h.five[t] > 2, stay: true, art: { de: 'Lässt das Kontra stehen, weil ihre Farbe lang ist', en: 'Leaves the double in, with length in their suit' } });
      for (const u of open.filter((v) => v > 1)) list.push({ call: `4${LETTER[u]}`, pts: [10, 40], len: { [u]: [6, 13] } }, { call: `4${LETTER[u]}`, fit: [12, 40], len: { [u]: [4, 13] }, if: longest(u) });
      if (t < 4) list.push({ call: '3N', hcp: [13, 40], stop: [t] });
      for (const u of open) { const c = x.at(u); if (!c) continue; const l = +c[0]; const low = free ? 0 : 6; if (l < 3 || (l === 3 && u < 2)) list.push({ call: `${l + 1}${LETTER[u]}`, pts: [9, 11], len: { [u]: [4, 13] }, if: longest(u) }); list.push({ call: c, pts: [l > 3 ? 10 : low, l < 3 ? 8 : 11], len: { [u]: [l > 3 ? 5 : 4, 13] }, if: longest(u) }); if (u === 2 && t < 4) list.push({ call: '2N', hcp: [11, 12], stop: [t] }, { call: '1N', hcp: [6, 10], stop: [t] }); }
      if (free) { for (const u of open) list.push({ call: x.at(u), pts: [0, 40], len: { [u]: [3, 13] }, rare: true, if: (h) => h.len[u] === Math.max(...open.map((v) => h.len[v])) }); for (const u of open) list.push({ call: x.at(u), pts: [0, 40], rare: true }); } list.push({ call: 'P', pts: [0, 9] }); return list;
    }
    const b = bid(his.call); const u = b.strain; if (u === 4) return free ? overNoTrump(x, P.lo, P.hi) : later(x);
    const F = LETTER[u]; const weak = P.hi <= 10; const c = x.at(u); const l = c ? +c[0] : 9; const stop = theirs;
    if (weak) { if (u > 1) list.push({ call: `4${F}`, fit: [15, 40], len: { [u]: [2, 13] } }); if (l < 4) list.push({ call: c, fit: [4, 14], len: { [u]: [b.level === 2 ? 3 : 2, 13] }, art: SPERRE, if: (h) => h.len[u] + b.level > 4 }); list.push({ call: '3N', hcp: [16, 40], stop }, { call: 'P' }); return list; }
    if (u > 1) list.push({ call: '4N', ...ace(), fit: [22, 40], len: { [u]: [3, 13] }, set: u, if: (h) => h.aces > 0 }, { call: `4${F}`, fit: [14, 21], len: { [u]: [3, 13] } }, { call: `4${F}`, fit: [6, 11], len: { [u]: [5, 13] }, art: SPERRE });
    if (l < 3) list.push({ call: `${l + 1}${F}`, fit: [11, 13], len: { [u]: [3, 13] } }); list.push({ call: c, fit: [l < 3 ? 6 : 8, l < 3 ? 10 : 13], len: { [u]: [3, 13] }, if: () => l < 4 });
    list.push({ call: '3N', hcp: [15, 40], stop }, { call: '2N', hcp: [12, 14], stop }); for (const v of [3, 2, 1, 0]) if (v !== u && !theirs.includes(v) && x.at(v)) { const k = +x.at(v)[0]; list.push({ call: x.at(v), pts: [k === 1 ? 7 : k === 2 ? 10 : 13, 40], len: { [v]: [5, 13] }, named: v, if: (h) => k < 4 && (h.top[v] > 0 || h.len[v] > 5) }); }
    list.push({ call: '1N', hcp: [8, 11], stop }, { call: 'P', pts: [0, 11] }); return list;
  }

  /* ------------------------------------------------ Alles Weitere */
  /** Beide haben etwas erzählt. Jetzt wird zusammengerechnet: 25 Punkte reichen fürs Vollspiel, 33 für den Schlemm. */
  function later(x) {
    const { P, M, top } = x; const list = []; const { lo } = P; const hi = Math.min(P.hi, lo + 7); const g = 25 - lo; const named = new Set([...P.named, ...M.named]); const theirs = [...new Set(x.theirs.filter((c) => isBid(c.call) && bid(c.call).strain < 4).map((c) => bid(c.call).strain))].filter((s) => !named.has(s)); const their = x.their && top.strain < 4 ? [top.strain] : theirs.length ? [theirs[0]] : null; const F = agreed(x);
    const need = (s) => Math.max(M.min[s], 8 - P.min[s], 2); const low = Math.max(M.lo, hi - lo > 1 ? Math.min(g - 1, 24 - hi) : g - 1); const done = !x.their && (top.num >= num('4H') || top.num === num('3N')); const tl = top.level;
    const sound = (h) => [0, 1, 2, 3].every((s) => h.stop[s] || P.named.includes(s) || P.bal) || h.stop.filter(Boolean).length > 2;   // Ohne Trumpf: keine offene Flanke
    const told = M.hi < 37 || M.lo > 0; const cap = told ? M.hi : 40;
    if (x.mine.length === 1 && x.mine[0].m.art === INFO && x.his.length === 1 && P.hi < 12) {   // erst kontriert, jetzt noch einmal: das zeigt richtig viel
      for (const s of P.named.length ? P.named : [0, 1, 2, 3].filter((u) => P.min[u] > 3)) { const c = x.at(s); const l = +c[0]; list.push({ call: `4${LETTER[s]}`, fit: [21, 40], len: { [s]: [4, 13] }, if: () => s > 1 }, { call: `${l + 1}${LETTER[s]}`, fit: [18, 20], len: { [s]: [4, 13] }, if: () => l < 3 }, { call: c, fit: [16, 17], len: { [s]: [4, 13] }, if: () => l < 4 }); }
      if (their) list.push({ call: '3N', hcp: [22, 40], stop: their }, { call: x.at(4), hcp: [18, 21], bal: true, stop: their, if: () => +x.at(4)[0] < 3 }); for (const s of [3, 2, 1, 0]) if (P.min[s] < 4 && !(their || []).includes(s)) list.push({ call: x.at(s), pts: [18, 40], len: { [s]: [5, 13] }, named: s, if: () => +x.at(s)[0] < 4 });
    }
    /* Schlemm */
    if (cap + lo >= 32) for (const s of [3, 2, 1, 0]) if (P.min[s] >= 3 || F === s) list.push({ call: '4N', ...ace(), fit: [Math.max(33 - lo, 12), 40], len: { [s]: [need(s), 13] }, set: s, if: (h) => h.aces > 0 && (F === null || F === s || h.len[s] + P.min[s] > 8) });
    if (cap + lo >= 33) list.push({ call: '6N', hcp: [33 - lo, 40], if: (h) => h.even }); if (cap + hi >= 34 && P.bal && top.strain === 4 && !x.their) list.push({ call: '4N', hcp: [34 - hi, 32 - lo], bal: true, ask: 'mehr', art: { de: 'Schlemmfrage: Mit dem Höchstwert weiter', en: 'Slam try: go on with a maximum' } });
    /* Vollspiel */
    for (const s of [3, 2]) if (P.min[s] >= 2 || M.min[s] >= 5) {
      const n = need(s); if (n > 7) continue; const c4 = `4${LETTER[s]}`;
      if (top.num === num('3N') && !x.their) { if (P.min[s] >= 5 || (P.bal && M.min[s] < 6)) list.push({ call: c4, len: { [s]: [P.min[s] >= 5 ? 3 : 6, 13] } }); } else if (!done) list.push({ call: c4, fit: [hi - lo < 4 ? g - 1 : g - 2, 33 - lo], len: { [s]: [n, 13] } });   // mit Fit genügt etwas weniger
    }
    if (!done && num('3N') > top.num) list.push({ call: '3N', hcp: [Math.max(0, g), 33 - lo], stop: their, if: (h) => sound(h) && (h.even || !M.named.some((s) => s > 1 && h.len[s] > 6)) });
    /* Einladung */
    if (!done && hi - lo > 1 && 25 - hi < g) {
      const inv = [Math.max(0, 25 - hi, g - 3), g - 1];
      for (const s of [3, 2]) if (P.min[s] >= 3 || F === s) list.push({ call: `3${LETTER[s]}`, fit: [Math.max(0, inv[0] - 1), Math.max(inv[0], inv[1] - 1)], len: { [s]: [need(s), 13] }, if: () => x.at(s) !== `3${LETTER[s]}` || !x.their });
      list.push({ call: '2N', hcp: inv, stop: their, if: (h) => sound(h) && h.even }); for (const s of M.named) if (s > 1 && P.min[s] < 3) list.push({ call: `3${LETTER[s]}`, pts: inv, len: { [s]: [6, 13] }, if: () => !x.their });
    }
    /* Stark, aber noch ohne Ziel: weitererzählen */
    if (!done && (x.gf || cap + lo >= 25) && tl < 4) {
      for (const s of [3, 2, 1, 0]) if (x.at(s) && num(x.at(s)) < num('3N') && !(their || []).includes(s)) {
        if (!named.has(s)) list.push({ call: x.at(s), pts: [Math.max(g, M.lo), 40], len: { [s]: [s > 1 ? 4 : 4, 13] }, named: s, force: 1 }); else if (M.named.includes(s) && M.min[s] < 6) list.push({ call: x.at(s), pts: [Math.max(g, M.lo), 40], len: { [s]: [M.min[s] + 1, 13] }, force: 1, if: () => x.gf || +x.at(s)[0] > 2 }); else if (P.named.includes(s)) list.push({ call: x.at(s), pts: [Math.max(g, M.lo), 40], len: { [s]: [need(s), 13] }, force: x.gf ? 1 : 0, if: () => x.gf });
      }
      for (const s of [1, 0]) if (P.min[s] >= 3) list.push({ call: `5${LETTER[s]}`, fit: [Math.max(28 - lo, 10), 33 - lo], len: { [s]: [need(s), 13] }, if: (h) => !h.even || !sound(h) });
      if (num('3N') > top.num) list.push({ call: '3N', pts: [Math.max(g + 1, 0), 33 - lo], stop: their });
    }
    /* Mitbieten und Strafkontra */
    if (x.their) {
      if (F !== null) { const c = x.at(F); const l = c && +c[0]; if (l && l < (F > 1 ? 5 : 4) && l > 1) list.push({ call: c, fit: [Math.max(M.lo, 17 + (l - 2) * 2 - Math.round((lo + hi) / 2), 0), cap], len: { [F]: [Math.max(need(F), l + 6 - P.min[F]), 13] }, art: MIT }); }
      if (tl > 2 && top.strain < 5 && x.dbl === 0) { const t = top.strain; list.push({ call: 'X', hcp: [Math.max(8, 27 - 2 * tl - lo), 40], art: STRAF, if: (h) => (h.hcp + lo) / 3 + (t < 4 ? Math.max(0, h.len[t] - 3) + h.top[t] * 0.4 : 0.6) >= 8 - tl + 1 }); }
      if (x.ours && x.opener === x.seat && x.partner === 'P' && tl < 3 && top.strain < 4) list.push({ call: 'X', hcp: [17, 40], len: { [top.strain]: [0, 2] }, art: INFO, force: 1 });
    }
    /* Schwach: die beste gemeinsame Farbe auf niedriger Stufe */
    if (!done && !x.gf) {
      const here = !x.their && top.strain < 4 ? P.min[top.strain] : 0; const room = (s) => x.at(s) && +x.at(s)[0] < 3;
      for (const s of P.named) if (s !== top.strain && room(s)) list.push({ call: x.at(s), pts: [M.lo, low], len: { [s]: [Math.max(2, 7 - P.min[s]), 13] }, art: { de: 'Schwach, mag deine Farbe lieber', en: 'Weak, prefers your suit' }, if: (h) => x.their || x.top.strain === 4 ? h.len[s] + P.min[s] > 7 : h.len[s] + P.min[s] > h.len[top.strain] + here });
      for (const s of M.named) if (room(s) && P.min[s] < 3) list.push({ call: x.at(s), pts: [M.lo, low], len: { [s]: [Math.max(6, M.min[s]), 13] }, if: (h) => M.min[s] < 6 && (top.strain === 4 || h.len[top.strain] + here < 8) });
      if (x.at(4) === '1N' && !x.their) list.push({ call: '1N', hcp: [Math.max(6, M.lo), 10], if: (h) => h.len[top.strain] + here < 8 }); if (x.partner !== 'P' && x.forced) list.push({ call: x.at(4), hcp: [M.lo, 40], if: () => +x.at(4)[0] < 3 });
    }
    list.push({ call: 'P', pts: [M.lo, Math.max(M.lo, Math.min(M.hi, x.their ? 40 : g))] }); return list;
  }

  /** Welcher Ruf passt zu diesem Blatt? x und die Regeln kommen aus read(). */
  function pick(reading, hand, skew = 0) {   // skew: so viele Punkte verzählt sich die leichte KI
    let h = look(hand); if (skew) h = { ...h, hcp: h.hcp + skew, pts: h.pts + skew, fit: h.fit + skew }; const { x, rules: list } = reading; for (const r of list) if (!(x.forced && r.call === 'P' && !r.stay) && suits(r, h)) return r.call;
    if (!x.forced) return 'P'; return bail(x, h);
  }
  /** Passen darf man nicht, und keine Regel greift: das kleinste Übel. */
  function bail(x, h) {
    const { P, top } = x; const both = h.pts + P.lo; if (top.num < num('3N') && both > 24 && h.stop.filter(Boolean).length > 1) return '3N';
    let best = null; let most = -99; for (let s = 0; s < 5; s++) { const c = x.at(s); const l = +c[0]; if (l > 7) continue; const n = s === 4 ? 6.4 : h.len[s] + P.min[s]; const v = n * 2 - l * 3 - (l > 4 ? 6 : 0) + (s > 1 ? 0.5 : 0); if (v > most) { most = v; best = c; } } return best || 'P';
  }

  /* ---------------------------------------------------------------- */
  /* Karten                                                            */
  /* ---------------------------------------------------------------- */
  /** Reihenfolge der Farben auf der Hand: Trumpf links, sonst möglichst abwechselnd schwarz und rot. */
  const rows = {};
  function rowOf(has, strain) {
    const key = `${has}|${strain}`; if (rows[key]) return rows[key]; let best = null; let least = 9; const dark = (t) => t % 3 === 0;
    const go = (done, rest) => { if (!rest.length) { const n = done.filter((t, i) => i && dark(t) === dark(done[i - 1])).length; if (n < least) { least = n; best = done; } return; } for (const t of rest) go([...done, t], rest.filter((x) => x !== t)); };
    go(has.filter((t) => t === strain), has.filter((t) => t !== strain)); rows[key] = best; return best;
  }
  const sorted = (hand, strain = 4) => rowOf([3, 2, 0, 1].filter((t) => hand.some((c) => strainOf(c) === t)), strain).flatMap((t) => hand.filter((c) => strainOf(c) === t).sort((a, b) => height(b) - height(a)));
  function winner(trick, strain) { let best = trick[0]; for (const t of trick) { const a = strainOf(t.card); const b = strainOf(best.card); if (a === b ? height(t.card) > height(best.card) : a === strain) best = t; } return best.seat; }
  const follows = (hand, trick) => { if (!trick.length) return hand; const same = hand.filter((c) => suit(c) === suit(trick[0].card)); return same.length ? same : hand; };
  const dummy = (state) => (state.contract ? mate(state.contract.seat) : null);
  /** Wer legt für diese Hand? Der Alleinspieler auch für den Dummy, außer der Dummy hat beide Hände übernommen. */
  const player = (state, hand) => { const c = state.contract; return c && side(hand) === side(c.seat) ? (state.fuer ? dummy(state) : c.seat) : hand; };
  const tricksOf = (state, t) => state.tricks[t] + state.tricks[t + 2];
  /** Die Hände, wie sie gegeben wurden. */
  const dealt = (state) => state.hands.map((h, i) => [...h, ...state.log.filter((x) => x.seat === i).map((x) => x.card), ...state.trick.filter((x) => x.seat === i).map((x) => x.card)]);
  /** Farben, die jemand nicht bedient hat. */
  function voids(state) {
    const out = SEATS.map(() => ({})); const scan = (list) => list.forEach((x, i) => { const lead = suit(list[i - i % 4].card); if (suit(x.card) !== lead) out[x.seat][lead] = true; }); scan(state.log); scan(state.trick); return out;
  }
  /** Gehören alle übrigen Stiche sicher dem, der ausspielt? Das kann er selbst nachzählen, es verrät also nichts. */
  function sure(state) {
    const lead = state.turn; const hand = state.hands[lead]; const { strain } = state.contract; const others = SEATS.filter((i) => i !== lead).flatMap((i) => state.hands[i]); if (hand.some((c) => others.some((o) => suit(o) === suit(c) && height(o) > height(c)))) return false;
    if (strain === 4) return true; const theirs = SEATS.filter((i) => side(i) !== side(lead)).flatMap((i) => state.hands[i]).filter((c) => strainOf(c) === strain).length; return theirs === 0 || hand.filter((c) => strainOf(c) === strain).length >= theirs;
  }

  /* ---------------------------------------------------------------- */
  /* Ablauf                                                            */
  /* ---------------------------------------------------------------- */
  const hcpOf = (hand) => kit.sum(hand, (c) => Math.max(0, height(c) - 8));
  function deal(state, ctx, goulash) {
    let cards;
    if (goulash) {   // nicht gemischt: Jeder sortiert sein Blatt, dann geht es in Fünferpäckchen wieder heraus
      const piles = SEATS.map((i) => sorted(state.hands[(state.dealer + i) % 4])).flat(); const cut = 1 + ctx.rng.int(51); cards = [...piles.slice(cut), ...piles.slice(0, cut)]; const hands = SEATS.map(() => []); let at = 0; for (const n of [5, 5, 3]) for (let i = 1; i < 5; i++) { hands[(state.dealer + i) % 4].push(...cards.slice(at, at + n)); at += n; } state.hands = hands.map((h) => sorted(h));
    } else { cards = kit.shuffle(kit.buildDeck(state.deck), ctx.rng); state.hands = SEATS.map((i) => sorted(cards.filter((_, k) => k % 4 === i))); }
    state.hcp = state.hands.map(hcpOf); state.calls = []; state.stumm = [false, false, false, false]; state.turn = state.dealer; state.why = null; ctx.emit({ type: 'deal' });
    const poor = state.opt.nullblatt ? state.hcp.indexOf(0) : -1; if (poor >= 0) { state.phase = 'neu'; state.why = { id: 'null', seat: poor }; state.turn = null; return; }
    if (!state.opt.mini) { state.phase = 'ansage'; return; }
    const sum = [state.hcp[0] + state.hcp[2], state.hcp[1] + state.hcp[3]]; if (sum[0] === sum[1]) { state.phase = 'neu'; state.why = { id: 'gleich' }; state.turn = null; return; }
    const t = sum[0] > sum[1] ? 0 : 1; const first = side(state.dealer) === t ? state.dealer : (state.dealer + 1) % 4; const strong = state.hcp[mate(first)] > state.hcp[first] ? mate(first) : first; state.contract = { level: 1, strain: 4, x: 0, seat: strong }; state.open = true; state.phase = 'kontrakt'; state.turn = strong;
  }
  function start(state) {
    const c = state.contract; state.phase = 'spiel'; state.turn = (c.seat + 1) % 4; state.fuer = state.opt.dummy === 'wahl' && !!state.match.fuer[dummy(state)]; state.hands = state.hands.map((h) => sorted(h, c.strain));
  }
  function ruf(state, seat, call, ctx) {
    state.calls.push(call); state.stumm[seat] = false; ctx.emit({ type: 'say', seat, sound: call === 'P' ? 'pass' : call === 'X' ? 'double' : call === 'XX' ? 'redouble' : 'bid', text: call.startsWith('X') ? mapped(callName(call), (t) => `${t}!`) : callName(call) });
    const { calls } = state; state.turn = (seat + 1) % 4; if (calls.length < 4 || calls.slice(-3).some((c) => c !== 'P')) return;
    state.contract = settled(calls, state.dealer); if (state.contract) { start(state); ctx.emit({ type: 'sound', name: 'announce' }); return; }
    state.turn = null; if (state.opt.durch === 'null') state.phase = 'ende'; else { state.phase = 'neu'; state.why = { id: 'pass' }; }
  }
  function collect(state, ctx) {
    const w = winner(state.trick, state.contract.strain); state.tricks[w] += 1; state.winners.push(w); state.log.push(...state.trick); state.trick = []; state.turn = w; state.phase = 'spiel'; ctx.emit({ type: 'trick', seat: w, value: 0 });
    if (state.log.length === 52) { state.phase = 'ende'; state.turn = null; } else if (state.opt.kurz && state.log.length < 48 && sure(state)) { state.phase = 'rest'; ctx.emit({ type: 'say', sound: 'done', seat: w, text: both('Der Rest gehört uns', 'The rest is ours') }); }
  }

  /* ---------------------------------------------------------------- */
  /* Texte                                                             */
  /* ---------------------------------------------------------------- */
  const list = (parts, word) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} ${word} ${parts.at(-1)}`);
  /** Punkte und Farben eines Gebots in Worten: „12 bis 21 Punkte und mindestens fünf Pik“. */
  function shown(m) {
    const de = []; const en = []; const hi = Math.min(m.hi, 37); const lo = Math.max(0, m.lo);
    if (lo > 0 && hi >= 27) { de.push(`ab ${lo} ${lo === 1 ? 'Punkt' : 'Punkte'}`); en.push(`${lo} or more points`); } else if (lo > 0) { de.push(lo === hi ? `${lo} Punkte` : `${lo} bis ${hi} Punkte`); en.push(lo === hi ? `${lo} points` : `${lo} to ${hi} points`); } else if (hi < 27) { de.push(`höchstens ${hi} Punkte`); en.push(`at most ${hi} points`); }
    if (m.bal) { de.push('ein gleichmäßig verteiltes Blatt'); en.push('an evenly spread hand'); }
    for (const t of [3, 2, 1, 0]) { const a = m.min[t]; const b = m.max[t]; if (m.bal && a < 4) continue; if (a > 2 && a === b) { de.push(`genau ${NUMBER.de[a]} ${NAME[t].de}`); en.push(`exactly ${NUMBER.en[a]} ${NAME[t].en}`); } else if (a > 2) { de.push(`mindestens ${NUMBER.de[Math.min(a, 8)]} ${NAME[t].de}`); en.push(`at least ${NUMBER.en[Math.min(a, 8)]} ${NAME[t].en}`); } else if (b < 3) { de.push(`höchstens ${NUMBER.de[b]} ${NAME[t].de}`); en.push(`at most ${NUMBER.en[b]} ${NAME[t].en}`); } }
    if (m.stop?.length) { de.push(`Schutz in ${list(m.stop.map((t) => NAME[t].de), 'und')}`); en.push(`a guard in ${list(m.stop.map((t) => NAME[t].en), 'and')}`); }
    return both(list(de, 'und'), list(en, 'and'));
  }
  /** Ganze Erklärung eines Rufs, ohne Namen. */
  function sense(m) {
    const t = m.call === 'P' && (m.hi > 26 || m.odd) ? both('', '') : shown(m.call === 'P' ? { ...m, lo: 0 } : m); const end = (x) => (/[.?!]$/.test(x) ? x : `${x}.`); const force = m.force === 1 ? both('Der Partner muss antworten.', 'Partner must answer.') : m.force === 2 ? both('Geboten wird jetzt bis zum Vollspiel.', 'The bidding goes on until game.') : null;
    const make = (l) => [m.art && end(m.art[l]), t[l] && end(cap(t[l])), force?.[l]].filter(Boolean).join(' ') || (l === 'de' ? (m.call === 'P' ? 'Nichts weiter zu sagen.' : 'Kein festes Versprechen.') : m.call === 'P' ? 'Nothing more to say.' : 'No firm promise.'); return { de: make('de'), en: make('en') };
  }
  const made = (c) => { const n = callName(`${c.level}${LETTER[c.strain]}`); return c.x ? { de: `${n.de} im ${c.x > 1 ? 'Rekontra' : 'Kontra'}`, en: `${n.en} ${c.x > 1 ? 'redoubled' : 'doubled'}` } : n; };
  const cardName = (c) => { const r = rank(c); const n = NAME[strainOf(c)]; return both(`${n.de}-${CARD[r]?.de || r}`, `${CARD[r]?.en || r} of ${n.en}`); };

  /** Wie viele Stiche braucht der Kontrakt noch, und wie viele dürfen verloren gehen? */
  const goalOf = (c) => 6 + c.level;
  function prompt(state, seat) {
    const { phase, turn, contract: c, trick } = state;
    if (phase === 'ende') return both('Austeilung beendet', 'Deal over');
    if (phase === 'neu') { const { id, seat: who } = state.why; return id === 'pass' ? both('Alle passen. Es wird neu gegeben', 'Everyone passed. The cards are dealt again') : id === 'null' ? who === seat ? both('Du hast keinen einzigen Punkt. Es wird neu gegeben', 'You hold no points at all. The cards are dealt again') : both(`${s(who)} hat keinen einzigen Punkt. Es wird neu gegeben`, `${s(who)} holds no points at all. The cards are dealt again`) : both('Beide Seiten haben 20 Punkte. Es wird neu gegeben', 'Both sides hold 20 points. The cards are dealt again'); }
    if (phase === 'ansage') {
      if (turn !== seat) return both(`${s(turn)} überlegt`, `${s(turn)} is thinking`); if (state.stumm[seat]) return both('Nach dem Fehler deines Partners musst du einmal passen', 'After your partner’s mistake you must pass once');
      const x = scene(state.calls, state.dealer, state.opt, read(state).sense, read(state).know); if (!x.top) return both('Eröffnest du, oder passt du?', 'Do you open, or do you pass?');
      return x.their ? both(`${s(x.top.seat)} bietet ${callName(state.calls[x.top.at]).de}. Was sagst du?`, `${s(x.top.seat)} bids ${callName(state.calls[x.top.at]).en}. What do you say?`) : both(`Ihr habt ${callName(state.calls[x.top.at]).de}. Was sagst du?`, `Your side has ${callName(state.calls[x.top.at]).en}. What do you say?`);
    }
    if (phase === 'kontrakt') return turn === seat ? both('Du bist Alleinspieler. Welchen Kontrakt spielst du?', 'You are the declarer. Which contract do you play?') : both(`${s(turn)} ist Alleinspieler und wählt den Kontrakt`, `${s(turn)} is the declarer and chooses the contract`);
    if (phase === 'rest') return turn === seat ? both('Der Rest gehört dir: Deine Karten sind alle hoch', 'The rest is yours: all your cards are high') : both(`Der Rest gehört ${s(turn)}: Die Karten sind alle hoch`, `The rest goes to ${s(turn)}: all the cards are high`);
    if (phase === 'stich') { const w = winner(trick, c.strain); return w === seat ? both('Der Stich geht an dich', 'You take the trick') : both(`Der Stich geht an ${s(w)}`, `${s(w)} takes the trick`); }
    if (state.frage) return seat === c.seat ? both(`${s(dummy(state))} möchte für euch beide spielen`, `${s(dummy(state))} would like to play for both of you`) : seat === dummy(state) ? both(`${s(c.seat)} überlegt, ob du übernehmen darfst`, `${s(c.seat)} considers letting you play`) : both(`${s(dummy(state))} fragt den Partner etwas`, `${s(dummy(state))} asks the partner something`);
    const who = player(state, turn); if (who !== seat) return turn === seat ? both(`${s(who)} spielt eine Karte von dir`, `${s(who)} plays one of your cards`) : turn !== who ? both(`${s(who)} spielt für ${s(turn)}`, `${s(who)} plays for ${s(turn)}`) : both(`${s(turn)} ist dran`, `${s(turn)} to play`);
    const hand = state.hands[turn]; const other = turn !== seat; const lead = trick.length ? strainOf(trick[0].card) : null; const own = lead !== null && hand.some((k) => strainOf(k) === lead); const table = other ? both(`Karte für ${s(turn)}`, `Card for ${s(turn)}`) : null;
    if (lead === null) return other ? both(`${table.de}: Spiel aus`, `${table.en}: lead`) : both('Du spielst aus', 'You lead');
    if (own) return other ? both(`${table.de}: ${NAME[lead].de} bedienen`, `${table.en}: follow ${NAME[lead].en}`) : both(`Du bist dran: ${NAME[lead].de} bedienen`, `Your turn: follow ${NAME[lead].en}`);
    const can = c.strain < 4 && c.strain !== lead && hand.some((k) => strainOf(k) === c.strain); const text = can ? both(`Kein ${NAME[lead].de}: Trumpf oder abwerfen`, `No ${NAME[lead].en}: trump or discard`) : both(`Kein ${NAME[lead].de}: Wirf etwas ab`, `No ${NAME[lead].en}: discard something`); return other ? both(`${table.de}. ${text.de}`, `${table.en}. ${text.en}`) : text;
  }

  /** Einsteigerhilfe: der Gedanke hinter der Lage. */
  function tip(state, seat) {
    const { phase, turn, contract: c, trick, opt } = state; if (seat < 0) return null; const hand = state.hands[seat];
    if (phase === 'ansage' && turn === seat) {
      const h = look(hand); const { sense: said, x, know } = read(state); const p = x.partner && x.partner !== 'P' ? x.pm : null; const mine = both(`Du hast ${h.pts} Punkte${h.long ? ` (${h.hcp} Figuren, ${h.long} Länge)` : ''}.`, `You have ${h.pts} points${h.long ? ` (${h.hcp} for honours, ${h.long} for length)` : ''}.`);
      if (!opt.hilfe) return mine; if (!x.top) return mapped(mine, (t) => t + (t === mine.de ? ' Ab 12 wird eröffnet: mit fünf Pik oder Coeur in dieser Farbe, sonst mit Karo oder Treff.' : ' Open with 12 or more: with five spades or hearts bid that suit, otherwise diamonds or clubs.'));
      if (p) { const t = sense(p); const sum = know[x.pard].lo + h.pts; return both(`${s(x.pard)}: ${t.de} ${sum > 24 ? `Zusammen sind es mindestens ${sum} Punkte, das reicht für ein Vollspiel.` : `Zusammen sind es mindestens ${sum} Punkte. Ein Vollspiel braucht etwa 25.`}`, `${s(x.pard)}: ${t.en} ${sum > 24 ? `Together that is at least ${sum} points, enough for game.` : `Together that is at least ${sum} points. Game needs about 25.`}`); }
      const last = x.theirs.at(-1); if (last && x.their && !x.mine.length) { const t = sense(said[last.at]); return both(`${s((x.dealer + last.at) % 4)}: ${t.de} ${mine.de}`, `${s((x.dealer + last.at) % 4)}: ${t.en} ${mine.en}`); } return mine;
    }
    if (phase === 'kontrakt' && turn === seat) { const d = dummy(state); const sum = state.hcp[seat] + state.hcp[d]; const len = [0, 1, 2, 3].map((t) => [...hand, ...state.hands[d]].filter((k) => strainOf(k) === t).length); const t = len.indexOf(Math.max(...len)); return both(`Zusammen habt ihr ${sum} Punkte und ${len[t]} Karten in ${NAME[t].de}. Ab 25 Punkten lohnt sich ein Vollspiel, ab acht Karten ein Trumpf.`, `Together you hold ${sum} points and ${len[t]} ${NAME[t].en}. Game is worth it from 25 points, a trump suit from eight cards.`); }
    if (phase !== 'spiel') return null; const team = side(c.seat); const ours = side(seat) === team; const need = goalOf(c) - tricksOf(state, team);
    if (state.frage) return seat === c.seat ? both('Sagst du ja, legt dein Partner die Karten für euch beide.', 'If you say yes, your partner plays the cards for both of you.') : null;
    if (player(state, turn) !== seat) return seat === dummy(state) && !state.fuer ? opt.dummy === 'wahl' ? both('Du bist der Dummy: Dein Partner spielt dein Blatt mit. Auf Wunsch übernimmst du beide Hände.', 'You are the dummy: your partner plays your hand too. If you like, you can take over both hands.') : both('Du bist der Dummy: Dein Partner spielt dein Blatt mit.', 'You are the dummy: your partner plays your hand too.') : null;
    const lead = trick.length ? strainOf(trick[0].card) : null; const count = state.log.length / 4;
    if (ours) {
      if (need <= 0) return both('Der Kontrakt ist erfüllt. Jeder weitere Stich ist ein Überstich.', 'The contract is made. Every further trick is an overtrick.');
      if (count < 1 && turn === dummy(state)) return both(`Mach erst einen Plan: Du brauchst ${goalOf(c)} Stiche. Zähl die sicheren in beiden Händen und such dir die fehlenden.`, `Make a plan first: you need ${goalOf(c)} tricks. Count the sure ones in both hands, then look for the missing ones.`);
      if (lead === null && c.strain < 4) { const seen = [...state.log.map((k) => k.card), ...hand, ...state.hands[mate(seat)]].filter((k) => strainOf(k) === c.strain).length; if (seen < 13) return both(`Die Gegner haben noch ${13 - seen} ${NAME[c.strain].de}. Meist zieht man ihnen zuerst die Trümpfe.`, `The opponents still hold ${13 - seen} ${NAME[c.strain].en}. Usually you draw their trumps first.`); return both(`Die Gegner haben keinen Trumpf mehr. Noch ${need} ${need === 1 ? 'Stich' : 'Stiche'}: Spiel jetzt deine hohen und langen Farben.`, `The opponents have no trumps left. ${need} more ${need === 1 ? 'trick' : 'tricks'}: play your high and long suits now.`); }
      if (lead === null) return both(`Noch ${need} ${need === 1 ? 'Stich' : 'Stiche'}. Ohne Trumpf bringt meist die längste gemeinsame Farbe die fehlenden Stiche.`, `${need} more ${need === 1 ? 'trick' : 'tricks'}. Without trumps the longest shared suit usually brings what is missing.`);
      return trick.length === 1 ? both('Als Zweiter legt man meist klein. Die vierte Karte kommt ja noch von euch.', 'Second hand usually plays low, your side still plays last.') : null;
    }
    const fall = 14 - goalOf(c) - tricksOf(state, 1 - team); const left = fall > 0 ? both(`Noch ${fall} ${fall === 1 ? 'Stich' : 'Stiche'}, dann fällt der Kontrakt.`, `${fall} more ${fall === 1 ? 'trick' : 'tricks'} and the contract fails.`) : both('Der Kontrakt ist gefallen. Jeder weitere Stich bringt mehr Punkte.', 'The contract has failed. Every further trick brings more points.'); const add = (de, en) => both(`${de} ${left.de}`, `${en} ${left.en}`);
    if (!state.open) return c.strain === 4 ? both('Gegen Ohne Trumpf spielst du deine längste Farbe aus, davon die vierthöchste Karte. Am besten die Farbe des Partners, wenn er eine genannt hat.', 'Against no trump lead your longest suit, the fourth highest card. If your partner named a suit, that one is best.') : both('Gute erste Karten: die höchste einer Folge wie König und Dame, die Farbe des Partners oder eine einzelne Karte zum Trumpfen.', 'Good opening leads: the top of a sequence such as king and queen, your partner’s suit, or a single card so you can ruff.');
    if (lead === null) return add('Spiel gern die Farbe noch einmal, mit der dein Partner begonnen hat.', 'Returning the suit your partner led is often right.'); if (trick.length === 1) return add('Als Zweiter klein.', 'Second hand low.');
    if (trick.length === 2) return add('Als Dritter hoch, aber nur so hoch wie nötig.', 'Third hand high, but no higher than needed.'); return left;
  }

  function why(state, hand) {
    const { trick } = state; if (!trick.length) return {}; const lead = strainOf(trick[0].card); const ok = follows(state.hands[hand], trick); return Object.fromEntries(state.hands[hand].filter((c) => !ok.includes(c)).map((c) => [c, both(`${NAME[lead].de} muss bedient werden`, `You must follow ${NAME[lead].en}`)]));
  }

  /** Begründet einen Tipp in einem halben Satz. */
  function explain(state, seat, id) {
    const [verb, arg] = id.split(':');
    if (verb === 'ruf') { const { x, rules: list } = read(state); if (arg === 'P') return state.calls.some(isBid) ? both('dein Blatt gibt nicht mehr her', 'your hand is not worth more') : both('zum Eröffnen fehlen dir Punkte', 'you are short of points to open'); const m = meaning(list, arg, x); const t = shown(m); const lead = m.art ? mapped(m.art, (y) => y.split(/[.:?]/)[0]) : null; return lead ? both(lead.de[0].toLowerCase() === lead.de[0] ? lead.de : `das heißt: ${lead.de}`, `it means: ${lead.en[0].toLowerCase()}${lead.en.slice(1)}`) : t.de ? both(`das zeigt ${t.de}`, `it shows ${t.en}`) : null; }
    if (verb === 'kontrakt') { const d = dummy(state); const c = parse(arg); const sum = state.hcp[seat] + state.hcp[d]; const n = c.strain < 4 ? [...state.hands[seat], ...state.hands[d]].filter((k) => strainOf(k) === c.strain).length : 0; return n ? both(`mit ${n} gemeinsamen Trümpfen und ${sum} Punkten`, `with ${n} trumps between you and ${sum} points`) : both(`mit ${sum} Punkten und ohne lange gemeinsame Farbe`, `with ${sum} points and no long shared suit`); }
    if (verb === 'ja' || verb === 'uebernehmen') return both('dann hast du alles selbst in der Hand', 'then everything is in your own hands'); if (verb !== 'karte') return null;
    const { trick, contract: c, turn } = state; const hand = state.hands[turn]; const t = strainOf(arg); const same = hand.filter((k) => strainOf(k) === t); const ours = side(turn) === side(c.seat); const legal = follows(hand, trick); if (legal.length === 1) return both('etwas anderes geht nicht', 'nothing else is allowed');
    const gone = new Set([...state.log, ...trick].map((k) => k.card)); const seen = new Set([...gone, ...hand, ...(ours ? state.hands[mate(turn)] : state.open ? state.hands[dummy(state)] : [])]); const out = (from) => RANKS.slice(from + 1).split('').filter((r) => !seen.has(`${SUITS[t]}${r}.0`)).length;   // höhere Karten bei Unbekannten
    if (!trick.length) {
      if (ours && t === c.strain) return both('so ziehst du den Gegnern die Trümpfe', 'this draws the opponents’ trumps'); if (!out(height(arg)) && (!ours || !state.hands[mate(turn)].some((k) => strainOf(k) === t && height(k) > height(arg)))) return both('die Karte ist die höchste, die noch draußen ist', 'nothing higher is left outside');
      if (!ours && !state.log.length) { if (c.strain === 4 && same.length > 3 && same.indexOf(arg) === 3) return both('die vierthöchste der längsten Farbe', 'the fourth highest of your longest suit'); if (same.length === 1) return both('danach kannst du diese Farbe trumpfen', 'after that you can ruff this suit'); if (same.length > 1 && height(arg) > 7 && height(same[0]) === height(arg) && height(same[1]) === height(arg) - 1) return both('die höchste einer Folge ist ein sicherer Anfang', 'the top of a sequence is a safe start'); return both('damit gibst du am wenigsten preis', 'this gives the least away'); }
      return ours ? both('von dieser Seite aus hat die Farbe die besten Aussichten', 'the suit has its best chances from this side') : both('damit gibst du dem Alleinspieler am wenigsten', 'this helps the declarer least');
    }
    const lead = strainOf(trick[0].card); const w = winner(trick, c.strain); const after = winner([...trick, { seat: turn, card: arg }], c.strain); const friend = side(w) === side(turn);
    if (after === turn) { if (t === c.strain && lead !== t) return both('mit Trumpf holst du den Stich', 'a trump wins the trick'); if (trick.length === 3) return both('damit gewinnst du den Stich so günstig wie möglich', 'this wins the trick as cheaply as possible'); return out(height(arg)) ? both('das kann den Stich schon halten', 'this may well hold the trick') : both('damit gehört der Stich dir', 'this makes the trick yours'); }
    if (friend) return both('der Stich gehört schon deiner Seite', 'your side is already winning the trick'); if (t !== lead) return both('die Karte brauchst du am wenigsten', 'you need this card least'); return trick.length === 1 ? both('als Zweiter erst einmal klein', 'second hand low to begin with') : both('höher lohnt sich hier nicht', 'going higher does not pay here');
  }

  /* ---------------------------------------------------------------- */
  /* Minibridge: Kontrakt wählen                                       */
  /* ---------------------------------------------------------------- */
  const GAME = [5, 5, 4, 4, 3]; const LEVELS = [both('Teilkontrakt', 'Part-score'), both('Vollspiel', 'Game'), both('Kleinschlemm', 'Small slam'), both('Großschlemm', 'Grand slam')];
  /** Kürzel aus dem Raster: a bis d für Teilkontrakt, Vollspiel, Klein- und Großschlemm, dann die Farbe ('bS'), oder genau '3N'. */
  function parse(arg) { const strain = LETTER.indexOf(arg.at(-1)); return { level: arg[0] === 'a' ? 1 : arg[0] === 'b' ? GAME[strain] : arg[0] === 'c' ? 6 : arg[0] === 'd' ? 7 : +arg[0], strain }; }
  const wahl = (state) => (state.opt.stufe === 'genau' ? [1, 2, 3, 4, 5, 6, 7].map(String) : ['a', 'b', 'c', 'd']);
  const cells = (state, row, i, group) => [0, 1, 2, 3, 4].map((t) => { const arg = `${row}${LETTER[t]}`; const c = parse(arg); const n = callName(`${c.level}${LETTER[t]}`); return { id: `${group}:${arg}`, label: n, cell: [i, t], info: both(`${n.de}: ${6 + c.level} Stiche nötig`, `${n.en}: needs ${6 + c.level} tricks`) }; });
  const COLUMNS = [0, 1, 2, 3, 4].map((t) => (t < 4 ? { label: NAME[t], icon: SUITS[t] } : { label: NAME[4], short: both('OT', 'NT') }));

  /* ---------------------------------------------------------------- */
  /* Abrechnung                                                        */
  /* ---------------------------------------------------------------- */
  /** Alles, was am Ende herauskommt: Punkte je Seite, Zeilen, Sätze und der Stand für die nächste Austeilung. */
  function settle(state) {
    const { contract: c, opt, vul, nr } = state; const match = kit.clone(state.match); const points = [0, 0]; const lines = []; const notes = []; const rubber = opt.wertung === 'rubber'; const chicago = opt.wertung === 'chicago'; const last = chicago ? nr % 4 === 0 : false; let end = !rubber && nr >= (chicago ? 4 * opt.chicagos : opt.austeilungen); let r = null; let taken = 0; const team = c ? side(c.seat) : 0; const sign = (n) => minus(n);
    if (c) {
      taken = tricksOf(state, team) + (state.rest?.team === team ? state.rest.n : 0); for (const t of [0, 1]) { const from = t === team ? taken : 13 - taken; const n = Math.min(state.strafe[t], from); if (n) { taken += t === team ? -n : n; notes.push(both(`Falsche Karte: ${pair(t)} geben ${n === 1 ? 'einen Stich' : `${n} Stiche`} ab.`, `Wrong card: ${pair(t, 'and')} hand over ${n === 1 ? 'one trick' : `${n} tricks`}.`)); } }
      const saved = chicago && opt.teil; r = count(c, taken, vul[team], { rubber: rubber || saved, partial: true }); const t = r.won ? team : 1 - team; points[t] += r.points; for (const l of r.steps) lines.push({ label: l.label, value: `${lines.length ? '+' : ''}${l.value}` });
      if ((rubber || saved) && r.won) {   // unter dem Strich sammeln
        match.below[team] += r.below; const had = match.below[team] - r.below;
        if (match.below[team] >= 100) {
          match.below = [0, 0]; if (rubber) { match.games[team] += 1; if (match.games[team] === 2) { const v = match.games[1 - team] ? 500 : 700; points[team] += v; lines.push({ label: both(`Rubber mit 2 zu ${match.games[1 - team]}`, `Rubber won 2 to ${match.games[1 - team]}`), value: `+${v}` }); end = true; } else notes.push(both(`${had ? 'Zusammen mit dem früheren Teilkontrakt ist das' : 'Das ist'} ein Vollspiel. ${pair(team)} sind jetzt in Gefahr.`, `${had ? 'Together with the earlier part-score that is' : 'That is'} a game. ${pair(team, 'and')} are now vulnerable.`)); } else { const v = vul[team] ? 500 : 300; points[team] += v; lines.push({ label: had ? both('Vollspiel, mit dem früheren Teilkontrakt', 'Game, with the earlier part-score') : both('Vollspiel', 'Game'), value: `+${v}` }); }
        } else if (saved && last) { points[team] += 100; lines.push({ label: both('Teilkontrakt in der letzten Austeilung', 'Part-score on the last deal'), value: '+100' }); }
      }
      if (rubber && !end) { const [a, b] = match.below; if (a || b) notes.push(both(`Unter dem Strich: ${pair(0)} ${a}, ${pair(1)} ${b}. Bei 100 ist ein Vollspiel erreicht.`, `Below the line: ${pair(0, 'and')} ${a}, ${pair(1, 'and')} ${b}. 100 makes a game.`)); }
      const hon = opt.honneurs && (rubber || chicago) ? honours(dealt(state), c.strain) : null; if (hon) { points[side(hon.seat)] += hon.value; lines.push({ label: c.strain === 4 ? both(`Honneurs, alle vier Asse: ${s(hon.seat)}`, `Honours, all four aces: ${s(hon.seat)}`) : both(`Honneurs, ${hon.n} von 5 hohen Trümpfen: ${s(hon.seat)}`, `Honours, ${hon.n} of the 5 top trumps: ${s(hon.seat)}`), value: `+${hon.value}` }); }
    } else notes.push(both('Alle haben gepasst. Dafür gibt es keine Punkte.', 'Everyone passed. That scores nothing.'));
    if (chicago && last) match.below = [0, 0];
    if (opt.wertung === 'imp') {   // Ausgleich: Was wäre mit diesen Karten zu erwarten gewesen?
      const sum = [state.hcp[0] + state.hcp[2], state.hcp[1] + state.hcp[3]]; const strong = sum[0] > sum[1] ? 0 : 1; const par = parOf(sum[strong], vul[strong]); const got = points[strong] - points[1 - strong]; const n = imps(got - par); lines.push({ label: both(`Erwartet mit ${sum[strong]} Punkten: ${pair(strong)}`, `Expected with ${sum[strong]} points: ${pair(strong, 'and')}`), value: String(par) }, { label: both('Unterschied', 'Difference'), value: `${got >= par ? '+' : ''}${sign(got - par)}` }); points[strong] = Math.max(0, n); points[1 - strong] = Math.max(0, -n);
      if (!n) notes.push(both('Der Unterschied ist zu klein für einen IMP.', 'The difference is too small for an IMP.'));
    }
    return { r, taken, points, lines, notes, match, end };
  }

  function result(state) {
    if (state.phase !== 'ende') return null; const { contract: c, opt } = state; const { r, taken, points, lines, notes, match, end } = settle(state); const net = points[0] - points[1]; const best = net > 0 ? 0 : net < 0 ? 1 : -1; const imp = opt.wertung === 'imp';
    const total = SEATS.map((i) => state.sum[i] + points[side(i)]); const pay = SEATS.map((i) => { const d = total[i] - total[(i + 1) % 4]; return Math.round(imp ? d * 1.5 : d / 20); });
    const out = { points: SEATS.map((i) => points[side(i)]), winners: best < 0 ? [] : [best, best + 2], lines, notes, carry: match, pay, ...(end ? { matchOver: true } : {}), ...(best < 0 ? {} : { totalSeat: best, total: imp ? both(`${Math.abs(net)} IMP`, `${Math.abs(net)} IMP`).de : String(points[best]) }) };
    if (!c) return { ...out, title: both('Durchgepasst', 'Passed out') };
    const team = side(c.seat); const n = taken - goalOf(c); const name = made(c); out.title = r.won ? both(`${s(c.seat)}: ${name.de}, erfüllt mit ${taken} Stichen`, `${s(c.seat)}: ${name.en}, made with ${taken} tricks`) : both(`${s(c.seat)}: ${name.de}, ${n === -1 ? 'ein Faller' : `${-n} Faller`}`, `${s(c.seat)}: ${name.en}, ${n === -1 ? 'one down' : `${-n} down`}`);
    out.heads = SEATS.map((i) => (side(i) === team ? (r.won ? c.level > 5 ? both('Schlemm!', 'Slam!') : both('Kontrakt erfüllt!', 'Contract made!') : both('Kontrakt gefallen', 'Contract down')) : r.won ? both('Der Kontrakt stand', 'The contract made') : both('Ihr habt ihn geschlagen!', 'You beat it!')));
    if (state.fuer) notes.push(both(`Beide Hände gespielt: ${s(dummy(state))}.`, `Played both hands: ${s(dummy(state))}.`));
    const hand = player(state, c.seat); const feats = SEATS.map(() => []); if (!opt.mini) { if (r.won && trickPoints({ ...c, x: 0 }) >= 100) feats[hand].push('vollspiel'); if (r.won && c.level > 5) for (const i of [c.seat, mate(c.seat)]) feats[i].push('schlemm'); if (!r.won && c.x) for (const i of [(c.seat + 1) % 4, (c.seat + 3) % 4]) feats[i].push('kontra'); if (r.won && !n) feats[hand].push('genau'); if (n < -1) for (const i of [(c.seat + 1) % 4, (c.seat + 3) % 4]) feats[i].push('abwehr'); } if (feats.some((f) => f.length)) out.feats = feats;
    return out;
  }

  /* ---------------------------------------------------------------- */
  return {
    explain, result,
    /* Für ai.js und Tests */
    read, pick, look, meaning, sense, shown, player, dummy, sorted, settled, count, honours, danger, penalty, trickPoints, parOf, imps, parse, voids, tricksOf, goalOf, isBid, bid, SUITS, LETTER, RANKS,

    setup(ctx) {
      const o = ctx.options; const match = ctx.carry || { north: ctx.dealer, games: [0, 0], below: [0, 0], fuer: [false, false, false, false] };
      const opt = { wertung: o.wertung, mini: o.mini, austeilungen: o.austeilungen, chicagos: o.chicagos, gefahr: o.gefahr, chicagogefahr: o.chicagogefahr, teil: o.teil, honneurs: o.honneurs, durch: o.durch, nullblatt: o.nullblatt, kontra: o.kontra, punkte: o.punkte, hilfe: o.hilfe, dummy: o.dummy, kurz: o.kurz && !ctx.guided, stark: o.zweier === 'stark', transfer: o.transfer, stufe: o.stufe };
      const state = {
        phase: 'ansage', dealer: ctx.dealer, nr: ctx.round, opt, match, sum: ctx.totals.slice(), deck: ctx.manifest.deck, vul: danger(opt, match, ctx.round, ctx.dealer), hands: [], hcp: [], calls: [], stumm: [], turn: null, why: null,
        contract: null, open: false, fuer: false, frage: false, trick: [], log: [], winners: [], tricks: [0, 0, 0, 0], strafe: [0, 0], rest: null,
      };
      deal(state, ctx); return state;
    },

    turn(state) { const { phase } = state; if (phase === 'ansage' || phase === 'kontrakt') return state.turn; return phase === 'spiel' && state.log.length < 48 ? (state.frage ? state.contract.seat : player(state, state.turn)) : null; },

    auto(state) {
      const { phase } = state; if (phase === 'neu') return { id: 'neu', delay: 2600 }; if (phase === 'stich') return { id: 'stich', delay: 1100 }; if (phase === 'rest') return { id: 'rest', delay: 2400 };
      return phase === 'spiel' && state.log.length === 48 ? { id: 'letzte', delay: 420 } : null;   // im letzten Stich gibt es nichts mehr zu entscheiden
    },

    legal(state, seat) {
      const { phase, turn, opt, contract: c } = state;
      if (phase === 'ansage') {
        if (seat !== turn) return []; const { x, rules: list } = read(state);
        return allowed(state).map((call) => {
          const a = { id: `ruf:${call}`, label: callName(call) }; if (opt.hilfe && !state.stumm[seat]) a.info = sense(meaning(list, call, x));
          if (isBid(call)) { const b = bid(call); a.cell = [b.level - 1, b.strain]; a.pace = 1.2; } else { a.tone = call === 'P' ? 'muted' : call === 'X' ? 'red' : 'blue'; a.pace = call === 'P' ? 0.8 : 1.4; if (call === 'P') a.sure = true; } return a;
        });
      }
      if (phase === 'kontrakt') return seat === turn ? wahl(state).flatMap((row, i) => cells(state, row, i, 'kontrakt')) : [];
      if (phase !== 'spiel' || state.log.length >= 48) return [];
      if (state.frage) return seat === c.seat ? [{ id: 'ja', label: both('Ja, spiel du', 'Yes, you play'), tone: 'gold', pace: 0.5 }, { id: 'nein', label: both('Nein, ich spiele selbst', 'No, I play myself'), tone: 'muted', pace: 0.5 }] : [];
      const out = player(state, turn) === seat ? follows(state.hands[turn], state.trick).map((card) => ({ id: `karte:${card}`, card, title: cardName(card) })) : [];
      if (opt.dummy === 'wahl' && seat === dummy(state)) out.push(state.fuer ? { id: 'abgeben', label: both(`${s(c.seat)} spielen lassen`, `Let ${s(c.seat)} play`), quiet: true, tone: 'muted' } : { id: 'uebernehmen', label: both('Selbst spielen', 'Play it myself'), quiet: true, tone: 'blue' });
      return out;
    },

    /** Falsche Gebote für die Spielhilfen „Aus“ und „Foul“. */
    tempting(state, seat) {
      if (state.phase !== 'ansage' || seat !== state.turn) return []; const ok = new Set(allowed(state)); const low = (c) => (state.stumm[seat] ? both('Du musst einmal passen', 'You must pass once') : isBid(c) ? both('Das Gebot ist nicht höher als das letzte', 'That bid is not higher than the last one') : c === 'X' ? both('Kontra geht nur gegen ein Gebot der Gegner', 'You can only double a bid of your opponents') : both('Rekontra geht nur nach einem Kontra der Gegner', 'You can only redouble after your opponents doubled'));
      const all = [...(state.opt.kontra ? ['X', 'XX'] : []), ...Array.from({ length: 35 }, (_, i) => `${Math.floor(i / 5) + 1}${LETTER[i % 5]}`)]; return all.filter((c) => !ok.has(c)).map((c) => ({ id: `ruf:${c}`, label: callName(c), why: low(c), ...(isBid(c) ? { cell: [bid(c).level - 1, bid(c).strain] } : { tone: c === 'X' ? 'red' : 'blue' }) }));
    },

    /** Spielhilfe „Foul“: Ein unerlaubtes Gebot verurteilt den Partner zum Passen, eine falsche Karte kostet am Ende einen Stich. */
    foul(state, seat) { if (state.phase === 'ansage') state.stumm[mate(seat)] = true; else if (state.phase === 'spiel') state.strafe[side(seat)] += 1; },

    apply(state, seat, id, ctx) {
      const [verb, arg] = id.split(':');
      if (verb === 'ruf') ruf(state, seat, arg, ctx);
      else if (verb === 'kontrakt') { Object.assign(state.contract, parse(arg)); ctx.emit({ type: 'say', seat, sound: 'announce', text: callName(`${state.contract.level}${LETTER[state.contract.strain]}`) }); start(state); } else if (verb === 'uebernehmen') { state.frage = true; ctx.emit({ type: 'say', seat, text: both('Darf ich spielen?', 'May I play it?') }); } else if (verb === 'abgeben') { state.fuer = false; state.match.fuer[seat] = false; } else if (verb === 'ja' || verb === 'nein') {
        state.frage = false; ctx.emit({ type: 'say', seat, text: verb === 'ja' ? both('Gern, spiel du!', 'Sure, go ahead!') : both('Lieber nicht', 'Rather not') }); if (verb === 'ja') { state.fuer = true; state.match.fuer[dummy(state)] = true; }
      } else if (verb === 'karte' || verb === 'letzte') {
        const card = arg || state.hands[state.turn][0]; const hand = state.turn; state.hands[hand] = state.hands[hand].filter((c) => c !== card); state.trick.push({ seat: hand, card });
        if (!state.open) { state.open = true; ctx.emit({ type: 'flip' }); } if (state.trick.length === 4) state.phase = 'stich'; else state.turn = (hand + 1) % 4;
      } else if (verb === 'stich') collect(state, ctx);
      else if (verb === 'rest') { const n = state.hands[state.turn].length; state.rest = { seat: state.turn, team: side(state.turn), n }; state.phase = 'ende'; state.turn = null; } else if (verb === 'neu') deal(state, ctx, state.why.id === 'pass' && state.opt.durch === 'goulash');
    },

    view(state, seat) {
      const { phase, contract: c, trick, opt, vul, match } = state; const over = phase === 'ende'; const d = c ? dummy(state) : null; const bidding = phase === 'ansage'; const strain = c && phase !== 'kontrakt' ? c.strain : 4;
      const sees = (i) => i === seat || over || phase === 'rest' || (state.open && i === d) || (state.fuer && seat === d && i === c.seat);
      const zones = state.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: sees(i) ? sorted(h, strain).map((x) => show(x)) : hide(h.length, `h${i}-`), ...(i !== seat && sees(i) && !over && phase !== 'rest' ? { open: true } : {}) }));
      zones.push({ id: 'stich', kind: 'trick', cards: trick.map((t) => show(t.card, { by: t.seat })) });
      const all = opt.punkte === 'alle' || opt.mini; const team = c ? side(c.seat) : 0; const playing = c && phase !== 'kontrakt';
      const seats = state.hands.map((h, i) => {
        const badges = []; if (playing) { if (i === c.seat) badges.push({ text: both('Alleinspieler', 'Declarer'), tone: 'gold' }); else if (i === d) badges.push({ text: both('Dummy', 'Dummy'), tone: 'gold' }); if (c.x && side(i) !== team && state.calls.findLastIndex((k) => k === 'X') >= 0 && (state.dealer + state.calls.findLastIndex((k) => k === 'X')) % 4 === i) badges.push({ text: both('Kontra', 'Double'), tone: 'red' }); } else if (phase === 'kontrakt' && i === c.seat) badges.push({ text: both('Alleinspieler', 'Declarer'), tone: 'gold' });
        if ((all || (i === seat && opt.punkte === 'eigene' && !playing)) && !over) badges.push({ text: both(`${state.hcp[i]} ${state.hcp[i] === 1 ? 'Punkt' : 'Punkte'}`, `${state.hcp[i]} ${state.hcp[i] === 1 ? 'point' : 'points'}`), tone: 'green' });
        if ((bidding || phase === 'kontrakt') && vul[side(i)]) badges.push({ text: both('Gefahr', 'Vulnerable'), tone: 'red' }); return { cards: h.length, ...(playing ? { tricks: state.tricks[i] } : {}), badges, ...(phase === 'spiel' && i === state.turn ? { on: true } : {}) };
      });
      const facts = []; const me = seat < 0 ? 0 : side(seat);
      if (playing) { facts.push({ label: both(`Kontrakt ${c.level}`, `Contract ${c.level}`), value: NAME[c.strain], log: true, ...(c.strain < 4 ? { icon: SUITS[c.strain] } : {}) }); if (c.x) facts.push({ label: c.x > 1 ? both('Rekontra', 'Redoubled') : both('Kontra', 'Doubled'), value: `× ${2 ** c.x}` }); }
      const danger = vul[0] && vul[1] ? both('alle', 'both') : vul[me] ? both('ihr', 'you') : vul[1 - me] ? both('die Gegner', 'opponents') : both('niemand', 'nobody'); if (playing && !over && (vul[0] || vul[1])) facts.push({ label: both('Gefahr', 'Vulnerable'), value: seat < 0 && vul[0] !== vul[1] ? both(`${pair(vul[0] ? 0 : 1)}`, `${pair(vul[0] ? 0 : 1, 'and')}`) : danger });
      const line = (opt.wertung === 'rubber' || (opt.wertung === 'chicago' && opt.teil)); if (opt.wertung === 'rubber' && !playing) facts.push({ label: both('Vollspiele', 'Games'), value: `${match.games[me]} : ${match.games[1 - me]}` });
      let meters = []; const us = seat < 0 ? [both(pair(0), pair(0, 'and')), both(pair(1), pair(1, 'and'))] : [both('Ihr', 'You'), both('Gegner', 'Opponents')];
      if (playing && !over) meters = [me, 1 - me].map((t, i) => ({ label: both(`${us[i].de}, Ziel ${t === team ? goalOf(c) : 14 - goalOf(c)}`, `${us[i].en}, goal ${t === team ? goalOf(c) : 14 - goalOf(c)}`), value: tricksOf(state, t), max: 13, goal: t === team ? goalOf(c) : 14 - goalOf(c), mine: i === 0 && seat >= 0 })); else if (line && !playing) meters = [me, 1 - me].map((t, i) => ({ label: us[i], value: match.below[t], max: 100, goal: 100, mine: i === 0 && seat >= 0 }));
      const mine = phase === 'spiel' && !state.frage && player(state, state.turn) === seat; const reasons = mine ? why(state, state.turn) : null; const n = state.winners.length;
      const out = { phase: playing ? 'play' : phase, prompt: prompt(state, seat), tip: tip(state, seat), seats, zones, facts, meters, round: title(state), ...(playing ? { dealer: null } : {}), ...(reasons && Object.keys(reasons).length ? { why: reasons } : {}), ...(phase === 'spiel' && seat === d && !state.fuer && !state.frage ? { idle: true } : {}) };
      if (n) out.lastTrick = { winner: state.winners[n - 1], cards: state.log.slice((n - 1) * 4, n * 4).map((x) => show(x.card, { by: x.seat })) };
      if (bidding || (phase === 'kontrakt' && seat === state.turn)) { const minis = phase === 'kontrakt'; if (seat === state.turn) out.box = { label: minis ? both('Kontrakt wählen', 'Choose the contract') : both('Bietkasten', 'Bidding box'), cols: COLUMNS, rows: minis && opt.stufe !== 'genau' ? LEVELS.map((label) => ({ label })) : [1, 2, 3, 4, 5, 6, 7].map((k) => ({ label: String(k) })) }; }
      if (!opt.mini) { const said = opt.hilfe ? read(state).sense : null; out.log = { title: both('Reizung', 'The bidding'), first: state.dealer, live: bidding, cells: state.calls.map((k, i) => { const b = isBid(k) ? bid(k) : null; return { seat: (state.dealer + i) % 4, name: callName(k), text: b ? (b.strain < 4 ? String(b.level) : both(`${b.level} OT`, `${b.level} NT`)) : callName(k), ...(k === 'P' ? { short: 'P' } : k === 'X' ? { short: both('Ktr.', 'Dbl') } : k === 'XX' ? { short: both('Rek.', 'Rdbl') } : {}), ...(b && b.strain < 4 ? { icon: SUITS[b.strain] } : {}), tone: k === 'P' ? 'muted' : k === 'X' ? 'red' : k === 'XX' ? 'blue' : '', ...(said ? { info: sense(said[i]) } : {}) }; }) }; }
      return out;
    },

    /** Mischt neu, was seat nicht sehen kann. Beachtet Farben, die jemand nicht hat, und offen angesagte Punkte. */
    determinize(state, seat, rng) {
      const x = kit.clone(state); const { contract: c, opt } = state; if (state.phase === 'ende' || state.phase === 'rest') return x;
      const d = c ? dummy(state) : null; const seen = (i) => i === seat || (state.open && i === d) || (state.fuer && seat === d && i === c.seat); const hidden = SEATS.filter((i) => !seen(i)); if (hidden.length < 2) return x;
      const none = voids(state); const pool = hidden.flatMap((i) => state.hands[i]); const got = spread(pool, hidden.map((i) => state.hands[i].length), (k, card) => !none[hidden[k]][suit(card)], rng);
      if (opt.mini || opt.punkte === 'alle') {   // tauschen, bis die angesagten Punkte stimmen
        const worth = (k) => Math.max(0, height(k) - 8); const want = hidden.map((i) => hcpOf(state.hands[i])); const have = got.map(hcpOf); const off = () => kit.sum(want, (w, k) => w) && have.reduce((a, v, k) => a + Math.abs(v - want[k]), 0);
        for (let n = 0; n < 900 && off(); n++) { const a = rng.int ? rng.int(got.length) : Math.floor(rng() * got.length); const b = (a + 1 + Math.floor(rng() * (got.length - 1))) % got.length; const i = Math.floor(rng() * got[a].length); const j = Math.floor(rng() * got[b].length); const p = got[a][i]; const q = got[b][j]; if (!p || !q || none[hidden[a]][suit(q)] || none[hidden[b]][suit(p)]) continue; const diff = worth(q) - worth(p); const old = Math.abs(have[a] - want[a]) + Math.abs(have[b] - want[b]); const now = Math.abs(have[a] + diff - want[a]) + Math.abs(have[b] - diff - want[b]); if (now > old || (now === old && diff)) { if (now > old + 1 || rng() > 0.1) continue; } got[a][i] = q; got[b][j] = p; have[a] += diff; have[b] -= diff; }
      }
      hidden.forEach((i, k) => { x.hands[i] = sorted(got[k], c && state.phase !== 'kontrakt' ? c.strain : 4); }); if (!(opt.mini || opt.punkte === 'alle')) x.hcp = dealt(x).map(hcpOf); return x;
    },
  };

  /** Überschrift der Austeilung statt „Runde 3 von 99“. */
  function title(state) {
    const { opt, nr } = state; if (opt.wertung === 'rubber') return both(`${nr}. Austeilung`, `Deal ${nr}`); const all = opt.wertung === 'chicago' ? 4 * opt.chicagos : opt.austeilungen; return both(`Austeilung ${nr} von ${all}`, `Deal ${nr} of ${all}`);
  }
  /** Verteilt Karten zufällig auf Plätze: need[i] Karten für Platz i, may(i, karte) sagt, ob er sie haben kann. */
  function spread(cards, need, may, rng) {
    const n = need.length; const left = need.slice(); const out = need.map(() => []); const order = kit.shuffle(cards, rng).map((c) => { const who = []; for (let i = 0; i < n; i++) if (may(i, c)) who.push(i); return { c, who }; }).sort((a, b) => a.who.length - b.who.length);
    for (const { c, who } of order) {
      let sum = 0; for (const i of who) sum += left[i];
      if (sum > 0) { let r = rng() * sum; let k = -1; for (const i of who) { if (!left[i]) continue; k = i; r -= left[i]; if (r < 0) break; } out[k].push(c); left[k] -= 1; continue; }
      let done = false; for (const i of who) for (let j = 0; j < n && !done; j++) if (left[j]) { const at = out[i].findIndex((y) => may(j, y)); if (at >= 0) { out[j].push(out[i][at]); out[i][at] = c; left[j] -= 1; done = true; } }
      if (!done) { const j = left.findIndex((y) => y > 0); out[j].push(c); left[j] -= 1; }
    }
    return out;
  }
};
