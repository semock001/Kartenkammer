/*
 * KI für Cribbage.
 *
 * Ablegen: Für jede Möglichkeit wird ausgerechnet, was die behaltenen Karten im Schnitt über alle Starter zählen,
 * plus oder minus dem, was die weggelegten in der Krippe wert sind (Tabellen unten, in eigenen Probespielen gegen
 * Gegner ermittelt, die selbst nach diesen Tabellen ablegen). Stufe 3 spielt die besten Möglichkeiten danach in
 * gedachten Runden durch: Anlegen, Zählen in der richtigen Reihenfolge, Krippe. Bewertet wird die Aussicht auf den
 * Sieg nach dem Spielstand. So nimmt sie kurz vor dem Ziel das, was jetzt reicht, und nicht das, was im Schnitt mehr bringt.
 *
 * Anlegen: Stufe 3 denkt sich viele passende Gegnerblätter aus (wer etwas behält, behält eher Gutes) und spielt jede
 * eigene Karte darin zu Ende. Stufe 2 wägt sofortige Punkte gegen die Gefahr der nächsten Karte ab. Stufe 1 übersieht
 * manches, denkt nicht an die Krippe und verzählt sich.
 *
 * Stufe 4 rechnet zu zweit mit sechs Karten beides genau. Ablegen: die Hand über alle Starter, die Krippe über alle Ablagen des
 * anderen und alle Starter, das Anlegen aus einer Tabelle für jedes Blatt. Anlegen: Sie zählt alle Blätter auf, die der andere haben
 * kann, gewichtet sie danach, wie gern man so ein Blatt behält und wie gut die schon gelegten Karten dazu passen, und rechnet jede
 * Folge bis zur letzten Karte durch. Kurz vor dem Ziel und in den anderen Spielarten spielt sie wie Stufe 3, nur viel öfter.
 *
 * Karten sind Zahlen: Farbe × 13 + Höhe (Ass 0 … König 12), beim Anlegen zählt nur die Höhe.
 */
export default (kit) => {
  /* Wert von zwei Karten in der Krippe zu zweit, in Zehnteln: A-A, A-2, … A-K, 2-2, 2-3, … K-K */
  const OWN = '55 42 45 56 55 38 38 37 34 35 37 35 35 58 70 44 55 38 38 36 37 36 38 36 36 60 48 60 38 37 39 38 36 39 37 37 58 65 38 38 38 37 36 39 36 37 89 65 60 55 55 68 71 68 68 58 48 45 52 31 34 32 32 60 66 40 32 35 32 33 55 46 38 34 33 33 53 42 40 31 32 50 46 35 30 55 49 41 50 36 50';
  const FOE = '63 51 52 59 62 49 50 49 47 46 49 45 45 66 75 54 63 50 50 50 48 47 50 47 46 69 61 69 50 51 50 49 47 50 47 46 68 74 54 49 50 48 46 49 46 45 97 76 70 63 62 76 79 76 75 71 63 57 63 43 46 43 42 72 78 52 44 47 44 43 67 57 50 47 44 43 64 55 50 42 42 62 56 47 40 67 56 50 61 46 59';
  /* Dasselbe für eine einzelne Karte zu dritt und zu viert */
  const ONE = { 3: ['42 43 43 43 66 45 46 47 45 41 44 40 40', '44 45 46 46 68 47 47 47 45 43 47 43 42'], 4: ['43 44 45 44 67 42 42 42 41 40 46 42 43', '44 47 48 46 68 45 46 46 43 42 47 44 44'] };
  const list = (t) => t.split(' ').map((x) => x / 10); const square = (t) => { const v = list(t); const m = Array.from({ length: 13 }, () => []); let i = 0; for (let a = 0; a < 13; a++) for (let b = a; b < 13; b++) m[a][b] = m[b][a] = v[i++]; return m; };
  const PAIR = { own: square(OWN), foe: square(FOE) }; const SINGLE = Object.fromEntries(Object.entries(ONE).map(([n, [a, b]]) => [n, { own: list(a), foe: list(b) }]));
  const W = (r) => (r > 8 ? 10 : r + 1); const joker = (c) => c[0] === 'X'; const clock = () => performance.now();

  /** Alle Teilmengen mit k Karten: [gewählt, Rest]. */
  function picks(cards, k) { const out = []; const walk = (i, take, rest) => { if (take.length === k) { out.push([take, [...rest, ...cards.slice(i)]]); return; } if (cards.length - i < k - take.length) return; walk(i + 1, [...take, cards[i]], rest); walk(i + 1, take, [...rest, cards[i]]); }; walk(0, [], []); return out; }

  /* ------------------------------------------------------------ Was weiß der Sitz? */
  function look(state, seat, game) {
    const mine = [...state.hands[seat], ...state.blatt[seat], ...state.gelegt[seat], ...state.zweit[seat], ...state.reihe.map((x) => x.card), ...state.alt.map((x) => x.card), ...(state.starter ? [state.starter] : [])];
    const seen = new Set(mine.filter((c) => !joker(c)).map(game.num)); const unseen = []; for (let c = 0; c < 52; c++) if (!seen.has(c)) unseen.push(c);
    const { side, rules, goal, krippe, dealer } = state; const n = side.length; const mates = (a, b) => side[a] === side[b];
    return { state, seat, game, n, side, rules, goal, krippe, dealer, unseen, seen, sign: rules.lowball ? -1 : 1, ours: mates(krippe, seat), mates };
  }
  const cribValue = (w, cards) => { if (w.rules.nurAnlegen) return 0; const t = w.ours ? 'own' : 'foe'; const v = cards.length === 2 ? PAIR[t][cards[0] % 13][cards[1] % 13] : kit.sum(cards, (c) => (SINGLE[w.n] || SINGLE[3])[t][c % 13]); return w.ours ? v : -v; };
  /** Schnitt über alle Starter. Joker sind vorher durch passende Karten ersetzt. */
  function mean(w, cards) { let s = 0; let n = 0; for (const c of w.unseen) { s += w.game.points(cards, c, false, w.rules); n++; } return s / Math.max(1, n); }
  /** Setzt für Joker nacheinander die Karte ein, die am meisten bringt. */
  function fillIn(w, cards) { const out = cards.filter((c) => !joker(c)).map(w.game.num); for (const c of cards) if (joker(c)) { let best = -1; let pick = 4; for (let k = 0; k < 52; k++) if (!out.includes(k)) { const p = w.game.points([...out, k], -1, false, w.rules) + (k % 13 === 4 ? 0.5 : 0); if (p > best) { best = p; pick = k; } } out.push(pick); } return out; }
  /** Wie gut lässt sich mit diesen Karten anlegen? Klein und verschieden ist gut. */
  const nimble = (cards) => { let s = 0; for (const c of cards) { const r = c % 13; s += r < 4 ? 0.32 : r === 4 ? -0.12 : r > 8 ? -0.08 : 0.04; } return s; };

  /* ------------------------------------------------------------ Aussicht auf den Sieg */
  /** Chance auf den Sieg nach dieser Runde: Wer als Nächster gibt, ist etwa sechs Punkte im Vorteil. Je weiter das Ziel, desto mehr Zufall. */
  function chance(w, stand) {
    const { goal, side } = w; const me = side[w.seat]; const next = side[(w.dealer + 1) % w.n]; const need = stand.map((s, i) => goal - s + (i === next ? -2.6 : 2.6)); const wide = 4.7 * Math.sqrt(Math.max(1.3, kit.sum(need) / need.length / 6.6)); let sum = 0; let mine = 0;
    need.forEach((d, i) => { const e = Math.exp(-w.sign * d / wide); sum += e; if (i === me) mine = e; }); return mine / sum;
  }
  function value(w, stand, won) {
    const me = w.side[w.seat]; if (won >= 0) { if (w.sign > 0) return won === me ? 1 : 0; const low = Math.min(...stand); return stand[me] === low ? 1 : 0; }
    if (w.goal) return chance(w, stand); let o = 0; stand.forEach((s, i) => { if (i !== me) o += s; }); return 0.5 + w.sign * (stand[me] - o / (stand.length - 1)) / 100;
  }
  /** Steckt Punkte im gedachten Spiel. true: jemand ist am Ziel. */
  function add(w, stand, seat, p, peg) { const k = w.side[seat]; if (w.goal) { const room = w.goal - stand[k]; if (w.rules.linie === 'genau' && p > room) return false; if (w.rules.linie === 'anlegen' && !peg) p = Math.min(p, Math.max(0, room - 1)); } stand[k] += p; return w.goal > 0 && stand[k] >= w.goal; }

  /* ------------------------------------------------------------ Anlegen */
  /** Schnelle Spielweise: sofortige Punkte gegen das, was der Nächste daraus machen könnte. Liefert den Platz in der Hand oder -1. */
  function choose(w, hand, seq, sum, seat, noise = 0, rng = null) {
    let best = -1; let top = -1e9; const last = seq.length ? seq[seq.length - 1] : -9;
    for (let i = 0; i < hand.length; i++) {
      const r = hand[i]; const s = sum + W(r); if (s > 31) continue; if (hand.indexOf(r) < i) continue; seq.push(r); const g = w.game.gain(seq, s); seq.pop();
      const partner = w.n === 4; let v = g; if (s < 31) { v -= s === 5 || s === 21 ? 0.95 : s < 5 ? 0 : s < 15 ? 0.34 : s === 15 ? 0.1 : s > 21 ? 0.12 : 0.22; if (seq.length && Math.abs(r - last) < 3 && r !== last) v -= 0.38; if (r === last) v -= 0.25; }
      if (!seq.length) { if (hand.indexOf(r, i + 1) > 0) v += 0.45; if (r === 4) v -= 0.4; } else if (r < 4 && s < 26) v -= 0.22; if (partner && !seq.length) v += r > 5 && r < 9 ? 0.1 : 0;
      v = v * w.sign + (w.sign < 0 ? s * 0.004 : W(r) * 0.012) + (noise ? (rng() - 0.5) * noise : 0); if (v > top) { top = v; best = i; }
    }
    return best;
  }
  /** Spielt das Anlegen zu Ende. S: { hands (Höhen), seq, sum, go, last, turn, stand }. Liefert die Seite am Ziel oder -1. */
  function play(w, S) {
    const { n, side, rules } = w; let { sum, go, last, turn } = S; const { hands, seq, stand } = S; let left = 0; for (const h of hands) left += h.length; if (!left) return -1;
    const lead = () => { seq.length = 0; sum = 0; go = 0; for (let k = 1; k <= n; k++) { const s = (last + k) % n; if (hands[s].length) { turn = s; return; } } };
    for (let guard = 0; guard < 200; guard++) {
      const h = hands[turn]; const i = go >> turn & 1 || !h.length ? -1 : choose(w, h, seq, sum, turn);
      if (i < 0) {
        go |= 1 << turn; if (go === (1 << n) - 1) { if (rules.letzte && last >= 0 && add(w, stand, last, 1, true)) return side[last]; if (rules.einmal) return -1; lead(); continue; }
        turn = (turn + 1) % n; continue;
      }
      const [r] = h.splice(i, 1); left -= 1; sum += W(r); seq.push(r); last = turn; const g = w.game.gain(seq, sum) + (!left && sum < 31 && rules.letzte ? 1 : 0); if (g && add(w, stand, turn, g, true)) return side[turn];
      if (!left) return -1; if (sum === 31) { if (rules.einmal) return -1; lead(); continue; } turn = (turn + 1) % n;
    }
    return -1;
  }
  const order = (w) => { const o = Array.from({ length: w.n }, (_, i) => (w.dealer + 1 + i) % w.n); return w.n === 4 && w.rules.paarweise ? [...o.filter((s) => !w.mates(s, w.dealer)), ...o.filter((s) => w.mates(s, w.dealer))] : o; };
  /** Zählt nach dem Anlegen alle Blätter der Reihe nach: Wer zuerst zählt, ist zuerst am Ziel. */
  function tally(w, stand, scores, crib) { if (w.rules.nurAnlegen) return -1; for (const s of order(w)) if (scores[s] && add(w, stand, s, scores[s], false)) return w.side[s]; return crib && add(w, stand, w.krippe, crib, false) ? w.side[w.krippe] : -1; }

  /* ------------------------------------------------------------ Gedachte Gegner */
  const draw = (pool, rng) => { const i = (rng() * pool.length) | 0; const c = pool[i]; pool[i] = pool[pool.length - 1]; pool.pop(); return c; };
  /** Grobe Ablage der anderen: Was behalten sie wohl? */
  function keepOf(w, cards, away, own) {
    let best = null; let top = -1e9; for (const [out, stay] of cards.length > 7 ? picks(cards.slice(0, 6), 2) : picks(cards, away)) { let v = w.game.points(stay, -1, false, w.rules) * w.sign; for (const c of stay) v += c % 13 === 4 ? 0.9 * w.sign : 0.02; const t = out.length === 2 ? PAIR[own ? 'own' : 'foe'][out[0] % 13][out[1] % 13] : (SINGLE[w.n] || SINGLE[3])[own ? 'own' : 'foe'][out[0] % 13]; v += (own ? t : -t) * w.sign; if (v > top) { top = v; best = [out, stay]; } }
    return best;
  }

  /** Ablegen in gedachten Runden messen. cands: [{ out, stay }]. */
  function trial(w, cands, rng, worlds, ms) {
    const { n, seat, state, rules } = w; const sum = cands.map(() => 0); const end = clock() + ms; const { plan } = state; let done = 0;
    for (let k = 0; k < worlds && (k < 12 || clock() < end); k++) {
      const pool = w.unseen.slice(); const held = []; const laid = []; for (let s = 0; s < n; s++) if (s !== seat) { const cards = []; for (let i = 0; i < Math.min(7, plan.n); i++) cards.push(draw(pool, rng)); const [out, stay] = keepOf(w, cards, plan.weg, w.mates(w.krippe, s)); held[s] = stay; laid.push(...out); }
      if (n === 3) laid.push(draw(pool, rng)); const start = draw(pool, rng); const scores = held.map((h) => (h ? w.game.points(h, start, false, rules) : 0));
      cands.forEach((c, i) => {
        const stand = state.stand.slice(); let won = -1; if (start % 13 === 10 && rules.heels && add(w, stand, w.dealer, 2, false)) won = w.side[w.dealer];
        if (won < 0) { const hands = Array.from({ length: n }, (_, s) => (s === seat ? c.stay : held[s]).map((x) => x % 13)); won = play(w, { hands, seq: [], sum: 0, go: 0, last: -1, turn: (w.dealer + 1) % n, stand }); }
        if (won < 0) { scores[seat] = w.game.points(c.stay, start, false, rules) + (c.more ? w.game.points(c.more, start, false, rules) : 0); won = tally(w, stand, scores, w.game.points([...laid, ...c.out], start, true, rules)); }
        sum[i] += value(w, stand, won);
      }); done += 1;
    }
    return sum.map((x) => x / Math.max(1, done));
  }

  /* ------------------------------------------------------------ Stufe 4 */
  /*
   * Drei Tabellen über den Höhen, in einem Durchlauf über alle Blätter aus sechs Karten so lange gerechnet, bis sie zueinander passten,
   * je zuerst für den Gegner des Gebers, dann für den Geber. Ein Zeichen je Eintrag.
   * GONE  wie gern jemand dieses Paar weglegt (A-A, A-2 … K-K), KEEP  wie gern er diese vier behält (A-A-A-A, A-A-A-2 …),
   * PEG   was diese vier beim Anlegen im Schnitt mehr bringen als dem anderen, wenn beide gut spielen.
   */
  const DIGIT = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'; const code = (text, f) => Float64Array.from(text, (x) => f(DIGIT.indexOf(x)));
  const GONE = [
    'otrleruusssvwoiresvvurruvmncsrtsqqsukbksrqppstYaaffddedlososqtvnmuuruxssptvwrmpuwnqtzoqtpwr',
    'vstskmoonoopqwwplorpnklnpvqknnnmkmnqtjhlljjlmoslomkqstsvtutjlklxxtknnoxuqlllwtollxvtqywvyxz',
  ].map((t) => code(t, (k) => 2 ** ((k - 61) * 0.25)));
  const KEEP = [
    'zlvwwlostnsqlux888ahohoi8v8a888Zrspmvri8Zouwvtuj8uyprohrtws88a8ysa88a8si8aa8thhe8se88sk8s8tvxki88Z8turoxkpilgsnqna8888ok888888aa88888plee88a8lh888a8ee8aa88ehe8ie88h88m8mrpjamqmeke8Vn8pm888888ka888888oia888a8oia8ie88888a888888ea88h88i8lvsumd8uwurrv88eqsqlm8oralheta88888i8kge8mofZdvsqkwsowowqaZ8sZiZ8Zh8l8888q888888888888vnnmhmea8mhaialneui8aa8pua8aa8volliijeie88888888888ysjknjfjg8aa8e8888a888e88h8il88888hg888e888a88a88heee8ega8k88i8kook8ij8i8anm8mlnq8hsyvtwnpiusrpmwyqVZoasusrupatnvjlgZutnw8qrmfswao8888rra8ee8s8ehe8pee8Xsmh8siZs8sxyr8ralruroxvuirtirokuajV8qsqmrl8n8888ii8Zhd8m8eZZ8mli8Zvplawnhvhvtumoavhle8ak8hj8888nlapaee8le88888eha8a8ujkgflha8i88m8ng88s8jlaa8r8888888n88888w8kih888888k888j88m8jquan8aa8usnhghd888888ia8888888888888ki888a8rj8ia8888888888a88a8hrghi888m888eaa8a88e8klkka8lma8888a88nlh8ml8l88mh8hhio8hryuvumoynqkjvzmjvqlogZwiwirpqmixa8t8888rshdia8qlhee8xpqjhtme8tk8t8tvxlqvgemefxnpodqokZsh8m8888ln88h88ukjlifihea8kee8i88m8nq8t88mkkitn888888vm8lli888888888888peaaphapaoyljvilhdeeh88a88a8888nlmiZe888a88e8esqj8ea8nqaea8e88888a88888888Zheea8klea8iea8a88a8isnneZnmh8na8l8ooml8nk8o8eqh8ilkq8iqyvsykmoqmjvyq8Zrpljtmareee8xtdllifr88888qiea8ule8ui8u8trz888onnlyoiurtplaa88888e8888888888reherhiriquikr8ea8mle8aa8la8aa8raea8h888i88i8llkigeaZppeha8a88888888888a8en888888a888h888888a8enaa88eaa8888888lhe8ih8h88la8eeam8anzrpgkyyxwrx8lpooopk8lnomn8kmffnmjihywvtywtytytwfupomhxulonh8i88888wmnmeqlkhrnkrkstuhoomhutkoi888888jf88olapaqvlqppl8r888pZ88kf8l8lvpqnltugeokenjnywwtxyqvsuyxvvwvyvuyxtsyiokiswtama8sthke8yrqkjte88t88t8tvysjledyumojit8ea8e888888a88tqmlh8trea88888888888yssnlss88t88t8toia8hj8888oh8hlap8aqyxtlrmkyxpqnjtileZsa88t88t8swyqrokxrojjr888r88r8rq88888i88888888lg88el8888ne8ekan88myvtqnlsxoi8tni8taZu8utvlh8wlhhe88a88uki8oq8i88rm8hoas8atytsmjswm8te8s8uvxiZwrjn8kuheoqlra8syvtluwlu8uvx8wqmv8koyuruxvvwwvysvuy',
    'zsxuartuoooqtvxj8npkkilnrvjVdVbVtqsuqcZVVpxwwy888aw888apswoeVZfwjaV8cflaV8Vgo8bVdnafgh8hpkswye8VbVeurtvxrcV8frtqsuZ888anjjjm88888aaaaplnne88fpehe8aheja88eja8VZe8aac8ckcqta8nlsrlghjfc8kc8llln8888Va8aapeoie88fmkee8ahnhcVZfh888Vh8eaa8akhpteomVVwtuwjm88Vjklm88V8cVVcj88Zeee8888VV8aVZZwstrvstwtwj888jgiiica8l8888c888888888888vljfjkgjhlkkmkormxpc88etuof88ewsnbbkpjZVZa88888888fyvrmehiroc88clc888a88888888hpjj888jk888h88888888anjV88ie88888888mkj8jk8h88nmfmnlommqzwvioppxrnqqwzVVVqgtrsusaorlxgegk8c8v88888puhpcVZfqnnfZfhoiaVZfqadbdi8eee88kaovy8Zjcptrsuxepgquqoosg88888fii8888888888888VV88VVVV8VVVVrlmmsmnsotsppplwgbdi8d88Va8aaommrbddipnoeVbfkmcVVfvkieka888888V8jj88n8gijj8p8888888c88888vaebff88888jhjglmlmlmqvmrc8Vexutjffklmc88asgZZZa88888888fqqnc88fqsc88apaVVVa888888a8hsng888op888f88888888aqnbVVfk88888888lif8hi8g88okikmjpllqytpvppzmhhltymnwqiggjh8t8VeehfwjiuZVZhlmneVbfopeZZfwlkdih8eea88f8lwwnqvjddikvqrq8hiopsmnlbZbhpmjeZgiujhdgjh888Va888888cainVq88gjlloq888888ub8VVhk88888888888ifiilljlllyqpuidgjnrkc88comc88apeVVVa88888888fppjc8afrsc88ci8888a888888aahroj88Von888f8V888888apfV88ff88888888lih8hj8j88nlkmmlpnmqypuzonlilojynVVZegjtslpgddjwsnieklleaVVfi88VVa888a88helqy888nnnnzsitprsr888888888888888888ihjjlllmmntmnqgddgpmneVZfljc88cmeZZZe888888a8fssnc88fsoc88cna888a888888a8hpmi888mj888f88888888aofV88fe88888888lkf8km8h88mljmnjpmmqzqnhjyxwxhvaanonna88llll88kiji8klkkyvvuxuuyuyqwaoccccvopgglmaaaa88mheeejjjjkkklkmom8aaaanla888aaaaakjjhjjjkjliae888al888mjlkkiikkkhca88ouggojjmimzvvtuwrwttzuuvvvzvvzxsryjffjtxthffhsteVZfznjkm888888888cvzqgddgyvkehlvjeZZ888888888cvsncfguteeeh88888888aysnkmqsVVe88888oja8ek8a88of8fkao8cpxwtmjlnyxmiimra888888888888fwxqkknxsiklf88888888auniVVpk88a88888mkc8lj8888ma8cm8naaoyvsjlntxeeer8V888888auxiffxoih888888qkk8nl8888mf8jm8n88nyvqkmsxhgq88888vykgxrkV88rjkjlcoVfozvusuxpue8vyqxt8upiqzvuuxuvyxvzwvwz',
  ].map((t) => code(t, (k) => 2 ** ((k - 61) * 0.25)));
  const PEG = [
    'HNOTOPRSSMNNMUQWSPTUWQPPOWVRPTSVSRQQabaVVUTVVUUTUUVQPPPUUTXNPPPRSTNOPPQWPQQQQQQQQNLMMMMNMMMKTWPPUTOSSRRYRRTNMOMONNcUUWSSOPPPPMNRIKMKJMOLMHHHHHMKHIJJNPIJKKGKJJIHFEFGFFGEGSXYUWTUTSRRdTWXTQOOPPQOQKKKNMKROIMGIHHNNNILKKHMHJIIJIHIIHGDFIGFGEHWdcbaZUVVVRXUTPPPPPUXUXRSSSQSROQQQQWSRRSQSRRSKMLLLMMMLMNNNNJKKKKPKGGKLJMGJHKKKKLKMMLLJMLMKNKJJLKJJILLKJMKKKKHJKJJJJILKKLLKMMMMJGFFHGFGEHGJHHGGGJJJKKKKKJJKJGGGIHGHGIELLKKKKLKKKIJGGJJHIGIEKJKKKGIHIIGKHJEKIJJHHHGIEJIIFIFGHGCWQOKQIITPQQgabdZZaUXWWYWQXVOTSRRVSWNPSRPPSSOMOONNPVSQRRQNNOPOOKPNNNMQOOLNNLMLfcegceaYZZZbVVUTWQRRRQZSQSOPPPVUWZPRRRPUTPQQQSUPPQPSSRRSKMLLMMMMLNTYWVUTXUTTVMPPKMLLLNMJFMKJJMLIMKKKLKMLLKJLIHHKLJJHHHHGHBKMILKLKKLHFIKKJJFIIKJKJKJKKJIJNLKLMIIJKIHKHKMJKNMLLLIHGIIHHJJJJJIIKIIIIIHHHFGGFGHKIHGGGOKKKKKHJHHHHJHIHGHGGHFLMNMMILJJJHJIIJIHHGIDMIIIKJJJGHHHHIDIHHIHIHGHDHGGEGEFGFLTVPPQNQONNbaWUTTWUUTbYXYUUUUUORRQTRQQOUPTSRRRRUTSSPSRRRRTRSRRRRQRWcYWWZUUUULHJKNNLKKNLFOLJJIKJMLLJJNMMLKJMQOOOJLJJHIIHHHDJGINLLKKLGHMJIIJLILKJIHINMLKJMMKKKLJIIKJIKHLJLMOLLKJLJLJIHHINJHHHMPNNNJIHHHGGGGHKNMLKJILMMLKKLNLLKGKJJGHHFGFCLLMKKNONNNKKJJKJIJHJKOMLLONNNLMLLLLEJIHJIIIHIFHHHFHFGGFHNOLMNPONNUONPQVTSSMOPPSQPPKPPSQQQPSRRQQQTRRQQSRRPQPPPPDEKLJLKLLOLJJIIHIMKKMKLKQLIMKJLJILJOJIKMJIMILPOONLJIIMLMNLKKMJIJHHLJHIHIGFGHEEGDGKOMMLKKMNNMLLMNKKJILKKHIIHIHEMLMLLIIIHHIJIIHHGGFHDJGGFJIIIFGGFGGBGFEIFGGFGDFFFCFCEEC0EDBCECDDHDFHIHHHGGGIJJIJGIJIHJHGJHMHGIKGGKGLKLMPLJJILLHJHFFMJIKJJPLKLKNLKLMLKNKNHNJJJGGQIJLJIIHIJHLJIJLLJLILENMLKLIFIJHLJHIKKIKHKEIHHHNHJKKKIMJLINLMMIJKIMIMKMHLJKKJEMMOKKJIKLQMLKKLQMMLLPPNNOJKJJJIIIHJLPLLJJIOIJJHHNIHIHHFEEEDDEBEGNMMKKOJIIIFGEEHGEFCFIOLLLJIHIGGGGFGDIGHHDDFDGDHFFCECEECEOKIIHIOMPNMMKKJKJFIGGFFFFEFJOPPNOHHHGGIJHIIHGFFFEHGHGIGDDFEDFCEDIGGHEDFCFCHFGCECEDC8IGFEEKLOMMKNLLHKJGIHFIHKJHGEEIHGHEGFKIIMIHHEHFLIIFGEGGF8GEDDJILKFHGEHEHKIJIGGIGJEIHKFHEHGF7HDDJIKFGFHIIGDIEFGE8HEHGFGGEE9EFEA',
    'ZlnkkqrtjlmlnnlonlkknllmmmoonlnmmlmnkqonlnnnmnqommpklllkllkkjijlkkiijjhkjhikijigjehhgegjfhgflmmjljllklllppkinnlklmjmmnjokijkonjiolklmgkhmjhhjghkihhicnighikijkkceddbdgceegoqjjnllkklonspoomlmnnniollllnhkmjjiijgmjjiijkolkmmhhihicffecfgdfebnmmhigfggnspmmnnnojomnnmmnmnnkkkkhkihhigjiiidggedfheffhtljkjjkkonmnllmnmlkmllmikkijkikkjkehigfhighhbnighhhhqnnommnhkkiikijigieggedegcfebkkhhhhjkljjkhkjijeggedfgdfdajgeefjjiiidffecffcedYfecdddedcddacbVaZWZYYZXWVYZYYZVYXWbkjsghgkiiiilpqknqrihiiiqnploiiijrqompklmljmlmghhhmlmkkllipiijjmjkkkbeeccdfcedknqkmpoiijjoroqpumlmnrqlqqjklliooohhhilnnjijjmqllmmmkkkkbcdcbdecdcaommjlhhhhrqrornoooqrqtlnnnonommnnhokkkklnnnndggeefhegelvqoqjllkpqqrmnnnpnpllmmkrkjkkomnnneghgfhhggfbpklhihhsqslmmmkqkkllmkkkkceedcdececemmjjjjjpjjjknlllleggfeggegecngfffnmmmmefgfdffefeejjiiefgfeggefeWYXWYYYXXWWYYYXYWXXWVhmfdfccccbqstqsonnootpmonmnookmmkjkkkjmkkklkkoklmmeghfgdggeefgefehrstnplmnmruttrnoqptvvpooppspqoopomrnnnnjkllldfgfeggggepwssolmnmrssrnnooprnkkmmpsnnookjkkkeghgfhhghfernijkjjuvonoonmomlmmiiiiidffeeffefeclljkkjnpllnmijjjjeghgfhhghffnjiiimmmmmgijigiihigcgfffdeeedefdedWZYXZaZZYXWZZZYZXYYXUhjdeebcccsrtrpmnnnsvonlmmmopnkllkilhhhhghhhhbddccdecdcszwsrnppoxvtrprrqvtspqqqmqonnnllmnnfiihijiiihjvpmnponwqprrrqjmkklliijkkfhhgghhghfgppmnmmnomnnnlllllfhhgghhggfcjhgggjjiijeffeeffeedcfefeefffdffeeeXbZYabaZZYXaaaZaYZZYYupmliiiiwvtspqppqrpnoonmpmmnmmklkkfhhgghhgggksromonmqqpopppornnooolmmmhjjiijjiiikqolmllpqnoppomlmmgiihhiiihhgokijjnlkllhiihgghhggfiihhfhggfggfffacbZcccbaabbbbbbbbbaVgcdaaZZlnkjjjihhfgggfeeeebccbccdcccilklllkjjiijjihhiighhggghggfdifeffjhgggefeeddedddbedddcdcccccbbbXaYXaaZYXWYZZZYZXYYXTccZaaZgfggggfgfffcddcddddccahgfgghgghhefeeeeedddbgfedfefeddecdcWbZXbZaZZXWZaZZZWYYWQbZXXXhgfeecdcbYZaYZZcgfeeeeedcddbcbYcbZcabaaYWZaZZZWYYWScZWXedccaabXZYacbacbbaaZZaaZZZWYYXRZYWZYYWWSZaYXXVWWVUUZZWXWYXWYVXVYV',
  ].map((t) => code(t, (k) => -3.278 + k * 0.117));
  const some = (k) => { const out = []; const go = (from, a) => { if (a.length === k) { out.push(a.slice()); return; } for (let r = from; r < 13; r++) { if (a.length > 3 && a[a.length - 4] === r) continue; a.push(r); go(r, a); a.pop(); } }; go(0, []); return out; };
  const PAIRS = some(2); const FOURS = some(4); const keyOf = (a) => a.reduce((x, r) => x * 14 + r + 1, 0); const AT = new Map(FOURS.map((m, i) => [keyOf(m), i])); const OVER = [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1], [1, 4, 6, 4, 1]];
  /** Auf wie viele Arten lassen sich diese Höhen aus den Karten ziehen, die noch fehlen? */
  function ways(m, left) { let w = 1; for (let i = 0; i < m.length;) { let k = i; while (k < m.length && m[k] === m[i]) k++; const n = left[m[i]]; if (n < k - i) return 0; w *= OVER[n][k - i]; i = k; } return w; }
  const unseenRanks = (w) => { const left = new Uint8Array(13); for (const c of w.unseen) left[c % 13] += 1; return left; };

  /** Was bringt es dem anderen, diese Höhe zu legen? Dieselbe Faustregel wie in choose(), für alle Höhen auf einmal. */
  function appeal(w, seq, sum, out) {
    const last = seq.length ? seq[seq.length - 1] : -9;
    for (let r = 0; r < 13; r++) { const s = sum + W(r); if (s > 31) { out[r] = -1e9; continue; } seq.push(r); let v = w.game.gain(seq, s); seq.pop(); if (s < 31) { v -= s === 5 || s === 21 ? 0.95 : s < 5 ? 0 : s < 15 ? 0.34 : s === 15 ? 0.1 : s > 21 ? 0.12 : 0.22; if (seq.length && Math.abs(r - last) < 3 && r !== last) v -= 0.38; if (r === last) v -= 0.25; } if (!seq.length) { if (r === 4) v -= 0.4; } else if (r < 4 && s < 26) v -= 0.22; out[r] = v + W(r) * 0.012; }
    return out;
  }
  const PADS = Array.from({ length: 48 }, () => new Float64Array(13)); let pad = 0;
  /**
   * Genaue Aussicht beim Anlegen: meine Punkte minus seine, über alle Blätter, die der andere haben kann. Er legt nach appeal(), jede seiner Karten
   * verrät etwas über den Rest, und ich nehme jedes Mal das Beste. B: { n, h, w }, je Blatt n Höhen und ein Gewicht. mine: Bin ich dran?
   */
  function walk(w, mine, my, B, seq, sum, goMe, goFoe, last) {
    let all = 0; for (const x of B.w) all += x; if (all < 1e-9) return 0; const outMe = goMe || !my.length; const outFoe = goFoe || !B.n;
    if (outMe && outFoe) { const v = sum && w.rules.letzte ? (last ? all : -all) : 0; if (!my.length && !B.n) return v; return v + walk(w, last ? !B.n : my.length > 0, my, B, [], 0, false, false, last); }
    if (mine) {
      if (outMe) return walk(w, false, my, B, seq, sum, goMe, goFoe, last); let best = -1e9; for (let i = 0; i < my.length; i++) if ((!i || my[i - 1] !== my[i]) && sum + W(my[i]) < 32) best = Math.max(best, laid(w, i, my, B, seq, sum, goFoe, all)); return best > -1e8 ? best : walk(w, false, my, B, seq, sum, true, goFoe, last);
    }
    if (outFoe) return walk(w, true, my, B, seq, sum, goMe, goFoe, last); const to = appeal(w, seq, sum, PADS[pad++]); const { n, h } = B; const m = B.w.length; const pick = new Int8Array(m); const size = new Int32Array(14);
    for (let i = 0; i < m; i++) { let best = -1e8; let at = -1; for (let k = 0; k < n; k++) { const r = h[i * n + k]; let v = to[r]; if (!seq.length && ((k && h[i * n + k - 1] === r) || (k + 1 < n && h[i * n + k + 1] === r))) v += 0.45; if (v > best) { best = v; at = r; } } pick[i] = at; size[at + 1] += 1; }
    let v = 0;
    for (let r = -1; r < 13; r++) {
      const c = size[r + 1]; if (!c) continue; const less = r < 0 ? 0 : 1; const S = { n: n - less, h: new Uint8Array(c * (n - less)), w: new Float64Array(c) }; let j = 0; let part = 0;
      for (let i = 0; i < m; i++) if (pick[i] === r) { S.w[j] = B.w[i]; part += B.w[i]; let p = j * S.n; let gone = r < 0; for (let k = 0; k < n; k++) { const x = h[i * n + k]; if (x === r && !gone) { gone = true; continue; } S.h[p++] = x; } j++; }
      if (r < 0) { v += walk(w, true, my, S, seq, sum, goMe, true, last); continue; } const s = sum + W(r); seq.push(r); v -= w.game.gain(seq, s) * part; if (s < 31) v += walk(w, true, my, S, seq, s, goMe, false, false); else if (my.length || S.n) v += walk(w, my.length > 0, my, S, [], 0, false, false, false); seq.pop();
    }
    pad -= 1; return v;
  }
  /** Ich lege die i-te Karte aus my. */
  function laid(w, i, my, B, seq, sum, goFoe, all) { const r = my[i]; const s = sum + W(r); const rest = my.slice(); rest.splice(i, 1); seq.push(r); let v = w.game.gain(seq, s) * all; if (s < 31) v += walk(w, false, rest, B, seq, s, false, goFoe, true); else if (rest.length || B.n) v += walk(w, !B.n, rest, B, [], 0, false, false, true); seq.pop(); return v; }

  /** Gilt die genaue Rechnung? Zu zweit mit sechs Karten, ohne Joker, und wenn das Ziel noch weit weg ist. */
  const exact = (w) => w.n === 2 && w.state.plan.n === 6 && !w.rules.lowball && !w.rules.nurAnlegen && !w.state.gelegt.some((l) => l.some(joker)) && !w.state.hands[w.seat].some(joker);
  /** Ablegen: Hand über alle Starter, Krippe über alle Ablagen des anderen und alle Starter, Anlegen aus der Tabelle. */
  function worthOf(w, x) {
    const left = unseenRanks(w); const role = w.krippe === w.seat ? 1 : 0; const mine = x.out.map((c) => c % 13); let s = 0; let n = 0; const { suit: same } = x;
    PAIRS.forEach((p, j) => { const k = ways(p, left) * GONE[1 - role][j]; if (!k) return; for (const r of p) left[r] -= 1; const four = [...mine, ...p]; for (let r = 0; r < 13; r++) if (left[r]) { s += k * left[r] * w.game.core(four, r); n += k * left[r]; } for (const r of p) left[r] += 1; });
    let crib = s / n; if (w.rules.nob) { for (const c of x.out) if (c % 13 === 10) crib += w.unseen.filter((u) => ((u / 13) | 0) === ((c / 13) | 0)).length / w.unseen.length; crib += left[10] * 0.0085; } if (same && w.rules.farbe !== 'keine') crib += 0.03;
    return mean(w, x.stay) + (role ? crib : -crib) + PEG[role][AT.get(keyOf(x.stay.map((c) => c % 13).sort((a, b) => a - b)))];
  }

  /** Was der andere noch haben kann: wie gern er so ein Blatt behält, und wie gut seine bisherigen Karten dazu passen. */
  function guess(w) {
    const { state, seat } = w; const foe = 1 - seat; const left = unseenRanks(w); const role = w.krippe === foe ? 1 : 0; const n = state.hands[foe].length; const low = state.min[foe]; const all = [...state.alt, ...state.reihe]; const played = all.filter((x) => x.seat === foe).map((x) => w.game.num(x.card) % 13);
    // Die einzelnen Reihen noch einmal der Reihe nach: was lag, als er sich entschied?
    const seen = []; { let seq = []; let sum = 0; for (const x of all) { const r = w.game.num(x.card) % 13; if (sum === 31 || sum + W(r) > 31) { seq = []; sum = 0; } if (x.seat === foe) seen.push({ r, first: !seq.length, to: appeal(w, seq, sum, new Float64Array(13)) }); seq.push(r); sum += W(r); } }
    const list = []; const hands = n === 4 ? FOURS : some(n);
    for (const hide of hands) {
      if (low && hide.some((r) => W(r) < low)) continue; let p = ways(hide, left); if (!p) continue; const full = [...hide, ...played].sort((a, b) => a - b); const at = AT.get(keyOf(full)); if (at === undefined) continue; p *= KEEP[role][at];
      const have = full.slice(); for (const e of seen) { let sum = 0; let own = 0; for (let k = 0; k < have.length; k++) if (!k || have[k] !== have[k - 1]) { const v = Math.exp((e.to[have[k]] + (e.first && have[k + 1] === have[k] ? 0.45 : 0)) / 0.35); sum += v; if (have[k] === e.r) own = v; } p *= 0.04 + own / (sum || 1); have.splice(have.indexOf(e.r), 1); }
      list.push([hide, p]);
    }
    const sum = kit.sum(list, (x) => x[1]); const B = { n, h: new Uint8Array(list.length * n), w: new Float64Array(list.length) }; list.forEach(([m, p], i) => { B.h.set(m, i * n); B.w[i] = p / sum; }); return B;
  }

  /* ------------------------------------------------------------ Ablegen */
  /** Alle Möglichkeiten mit ihrem Schnitt, die beste zuerst. */
  function options(w, hand, away) {
    const all = picks(hand, away).map(([out, stay]) => { const f = fillIn(w, stay); const o = fillIn(w, out); const jokers = kit.sum(out, (c) => (joker(c) ? 1 : 0)); return { ids: out, out: o, stay: f, v: (w.rules.nurAnlegen ? 0 : mean(w, f)) * w.sign + cribValue(w, o) * w.sign + (nimble(f) * (w.rules.nurAnlegen ? 4 : 1) - jokers * 4) * w.sign }; });
    return all.sort((a, b) => b.v - a.v);
  }
  /** Zehn Karten: zwei in die Krippe, vier zum Ausspielen, vier ins zweite Blatt. */
  function halves(w, hand) {
    const p = (c) => w.game.points(c, -1, false, w.rules) + kit.sum(c, (x) => (x % 13 === 4 ? 0.7 : 0)); const rough = []; const as = new Map(); const nums = hand.map((c) => { const [k] = joker(c) ? [4 + 13 * as.size] : [w.game.num(c)]; as.set(k, c); return k; });
    for (const [out, rest] of picks(nums, hand.length > 8 ? 2 : 0)) { const crib = out.length ? cribValue(w, out) : 0; const [first, ...others] = rest; for (const [three, more] of picks(others, 3)) { const a = [first, ...three]; rough.push({ out, a, b: more, v: (p(a) + p(more) + crib) * w.sign }); } }
    rough.sort((x, y) => y.v - x.v); const best = rough.slice(0, 40).map((x) => ({ ...x, v: (mean(w, x.a) + mean(w, x.b) + (x.out.length ? cribValue(w, x.out) : 0)) * w.sign })).sort((x, y) => y.v - x.v)[0]; const swap = nimble(best.a) * w.sign < nimble(best.b) * w.sign;
    const id = (l) => l.map((x) => as.get(x)); return { out: id(best.out), second: id(swap ? best.a : best.b) };
  }
  const MEMO = new Map();
  function discard(w, level, rng, ms) {
    const { state, seat } = w; const hand = state.hands[seat]; const step = state.schritt[seat]; const key = [level, hand.join(), step, state.stand.join(), seat, w.krippe, w.dealer, JSON.stringify(w.rules), w.goal].join('|'); if (MEMO.has(key)) return MEMO.get(key); let out;   // jede Karte ist ein eigener Zug, gerechnet wird nur einmal
    if (state.plan.zweit) { const h = halves(w, hand); out = step ? h.second : h.out; if (level === 1 && rng() < 0.5) out = kit.shuffle(hand, rng).slice(0, out.length); } else if (level < 3) {
      // Beide sehen nur, was schon auf der Hand liegt, und schätzen. Stufe 2 denkt mit einer Faustregel an die Krippe, Stufe 1 gar nicht
      const thumb = (o) => (w.rules.nurAnlegen ? 0 : (kit.sum(o, (c) => (c % 13 === 4 ? 1.6 : 0)) + (o.length > 1 ? (o[0] % 13 === o[1] % 13 ? 1.6 : Math.abs((o[0] % 13) - (o[1] % 13)) < 3 ? 0.6 : 0) : 0)) * (w.ours ? 1 : -1));
      const all = picks(hand, state.plan.weg).map(([o, stay]) => { const f = fillIn(w, stay); const v = (w.rules.nurAnlegen ? nimble(f) * 3 : w.game.points(f, -1, false, w.rules)) + (level > 1 ? thumb(fillIn(w, o)) + kit.sum(f, (c) => (c % 13 === 4 ? 0.7 : 0)) : 0) - kit.sum(o, (c) => (joker(c) ? 9 : 0)); return { ids: o, v: v * w.sign + rng() * (level === 1 ? 4.6 : 1.5) }; }).sort((x, y) => y.v - x.v); out = all[0].ids;
    } else if (level > 3 && exact(w) && (!w.goal || state.goal - Math.max(...state.stand) > 34)) {
      let top = -1e9; for (const [o, stay] of picks(hand, 2)) { const x = { out: o.map(w.game.num), stay: stay.map(w.game.num), suit: o[0][0] === o[1][0] }; const v = worthOf(w, x); if (v > top) { top = v; out = o; } }
    } else {
      const all = level > 3 && exact(w) ? options(w, hand, 2).map((x) => ({ ...x, v: worthOf(w, { ...x, suit: x.ids[0][0] === x.ids[1][0] }) })).sort((a, b) => b.v - a.v) : options(w, hand, state.plan.weg); out = all[0].ids; const last = !!w.goal && state.goal - Math.max(...state.stand) < 35;   // im Endspiel zählt, was jetzt reicht
      const near = w.rules.nurAnlegen ? all.slice(0, 8) : all.filter((x, i) => i < 6 && x.v > all[0].v - (last ? 5 : 1.6)); if (near.length > 1) { const t = level > 3 ? trial(w, near, rng, 6000, ms * 0.85) : trial(w, near, rng, 160, 90); const flat = (w.goal ? 0.0062 : 0.01) * (last ? 0.15 : 1); let top = -9; near.forEach((x, i) => { const v = t[i] + x.v * flat; if (v > top) { top = v; out = x.ids; } }); }
    }
    if (MEMO.size > 200) MEMO.clear(); MEMO.set(key, out); return out;
  }

  /* ------------------------------------------------------------ Ausspielen */
  function layout(w, level, legal, rng, ms) {
    const { state, seat, n } = w; const seq = state.reihe.map((x) => x.r); const rankOf = (id) => { const [c, as] = id.slice(5).split('='); return as ? w.game.RANKS.indexOf(as) : w.game.num(c) % 13; };
    const cards = legal.map((a) => ({ id: a.id, r: rankOf(a.id), card: a.card })); if (cards.length === 1) return cards[0].id; const ranks = cards.map((c) => c.r);
    if (level < 3) { if (level === 1 && rng() < 0.35) return rng.pick(cards).id; return cards[choose(w, ranks, seq, state.count, seat, level === 1 ? 3 : 1.5, rng)].id; }
    const sure = level > 3 && exact(w); const B = sure ? guess(w) : null;
    if (sure && B.w.length && (!w.goal || w.goal - Math.max(...state.stand) > 34)) {   // weit vor dem Ziel zählt jeder Punkt gleich viel
      const my = ranks.concat(state.hands[seat].map((c) => w.game.num(c) % 13).filter((r) => state.count + W(r) > 31)).sort((a, b) => a - b); let best = -1e9; let id = cards[0].id;
      my.forEach((r, i) => { if ((i && my[i - 1] === r) || state.count + W(r) > 31) return; const v = laid(w, i, my, B, seq.slice(), state.count, state.go[1 - seat], 1); if (v > best + 1e-9) { best = v; id = cards.find((c) => c.r === r).id; } }); return id;
    }
    const rest = (card) => { const l = state.hands[seat].slice(); l.splice(l.indexOf(card), 1); return l.map((c) => (joker(c) ? 0 : w.game.num(c) % 13)); }; const seen = new Set(); const cands = cards.filter((c) => { const k = `${c.r}${joker(c.card)}`; return !seen.has(k) && seen.add(k); }).map((c) => ({ ...c, rest: rest(c.card), sum: 0, now: w.game.gain([...seq, c.r], state.count + W(c.r)) }));
    const played = state.hands.map((_, s) => [...state.alt, ...state.reihe].filter((x) => x.seat === s && !joker(x.card)).map((x) => w.game.num(x.card))); const start = w.game.num(state.starter); const own = fillIn(w, state.blatt[seat]); const mine = w.game.points(own, start, false, w.rules); const bonus = state.zweit[seat].length ? w.game.points(fillIn(w, state.zweit[seat]), start, false, w.rules) : 0; const put = fillIn(w, state.gelegt[seat]);
    const go0 = state.go.reduce((m, g, i) => m | (g ? 1 << i : 0), 0); const others = Array.from({ length: n }, (_, s) => s).filter((s) => s !== seat).sort((a, b) => state.min[b] - state.min[a]); const end = clock() + (level > 3 ? ms * 0.9 : 60); const most = level > 3 ? 6000 : 220; let k = 0;
    for (; k < most && (k < 20 || clock() < end); k++) {
      const pool = w.unseen.slice(); const held = []; const scores = []; scores[seat] = mine + bonus;
      for (const s of others) {
        const m = state.hands[s].length; const low = state.min[s]; let pick = null; let best = -1; const fit = low ? pool.filter((c) => W(c % 13) >= low) : pool;
        if (sure && B.w.length) { let x = rng(); let i = 0; while (i < B.w.length - 1 && (x -= B.w[i]) > 0) i++; const got = []; for (let j = 0; j < m; j++) { const fit2 = pool.filter((c) => c % 13 === B.h[i * m + j] && !got.includes(c)); got.push(fit2[Math.floor(rng() * fit2.length)]); } pick = got; }
        else for (let t = 0; t < (m ? 3 : 1); t++) { const bag = fit.slice(); const got = []; for (let i = 0; i < m && bag.length; i++) got.push(draw(bag, rng)); const v = (w.game.core([...played[s], ...got]) * w.sign + kit.sum(got, (c) => (c % 13 === 4 ? 1 : 0)) + 6) * (0.35 + rng()); if (v > best || !pick) { best = v; pick = got; } }   // wer sein Blatt ausgesucht hat, hält eher etwas Passendes
        for (const c of pick) pool.splice(pool.indexOf(c), 1); held[s] = pick.map((c) => c % 13); scores[s] = w.game.points([...played[s], ...pick], start, false, w.rules) + (state.zweit[s].length ? 7 : 0);
      }
      const crib = put.slice(); while (crib.length < 4) crib.push(draw(pool, rng)); const fromCrib = w.game.points(crib, start, true, w.rules);
      for (const c of cands) {
        const stand = state.stand.slice(); const hands = held.map((h) => (h ? h.slice() : null)); hands[seat] = c.rest.slice(); const sum = state.count + W(c.r); let left = 0; for (const h of hands) left += h.length; const g = c.now + (!left && sum < 31 && w.rules.letzte ? 1 : 0); let won = g && add(w, stand, seat, g, true) ? w.side[seat] : -1;
        if (won < 0 && left) { const full = sum === 31; if (!(full && w.rules.einmal)) { let turn = (seat + 1) % n; if (full) while (!hands[turn].length) turn = (turn + 1) % n; won = play(w, { hands, seq: full ? [] : [...seq, c.r], sum: full ? 0 : sum, go: full ? 0 : go0, last: seat, turn, stand }); } }
        if (won < 0) won = tally(w, stand, scores, fromCrib); c.sum += value(w, stand, won);
      }
    }
    cands.sort((a, b) => b.sum - a.sum || a.r - b.r); return cands[0].id;
  }

  return {
    top: 4,
    choose({ seat, level = 2, rng, legal, sample, game, ms = 400 }) {
      const state = sample(); const w = look(state, seat, game); const { phase } = state; const has = (id) => legal.some((a) => a.id === id);
      if (phase === 'ablegen') {
        const want = discard(w, level, rng, ms); const now = state.wahl[seat]; const wrong = now.find((c) => !want.includes(c)); if (wrong) return `wahl:${wrong}`;
        const next = want.find((c) => !now.includes(c)); return next ? `wahl:${next}` : 'legen';
      }
      if (phase === 'anlegen') return layout(w, level, legal, rng, ms);
      if (phase === 'bieten') {
        // Eigene Krippe gegen fremde: Die Hälfte des Unterschieds ist sie wert, den Rest hätte man selbst vom Gebot des Gegners
        const best = (ours) => { const x = { ...w, ours }; return state.plan.zweit ? (ours ? 4.6 : -5) : options(x, state.hands[seat], state.plan.weg)[0].v; }; const diff = best(true) - best(false); const next = state.gebot.hoch + 1; const rival = Math.max(...state.stand.filter((_, i) => i !== w.side[seat]));
        const most = Math.floor(diff / 2 + (level === 1 ? rng() * 4 - 2 : -0.2)); if (state.goal && rival + next >= state.goal) return 'passen'; if (state.gebot.seat != null && w.mates(state.gebot.seat, seat)) return 'passen'; return next <= most && has(`biet:${next}`) ? `biet:${next}` : 'passen';
      }
      const { z } = state;
      if (phase === 'ansagen') { let n = z.sum; if (z.steps.length > 1 && rng() < [0, 0.34, 0.09, 0, 0][level]) n -= rng.pick(z.steps).p; return has(`zahl:${n}`) ? `zahl:${n}` : legal[0].id; }
      if (phase === 'muggins') return z.sum > z.said && rng() < [0, 0.45, 0.85, 1, 1][level] ? `mehr:${z.sum}` : 'stimmt';
      return legal[0].id;
    },
    chance, look,
  };
};
