/*
 * Baccarat: Punto Banco, Mini-Baccarat und Chemin de Fer. Lizenz: AGPL-3.0-only.
 *
 * Es gibt immer zwei Blätter in der Mitte, Punto und Banco. Ein Durchgang heißt Coup,
 * eine Runde der App besteht aus mehreren Coups.
 *
 * Ablauf eines Coups (state.phase):
 *   Punto Banco, Mini   setzen → (mischen) → (brennen → verbrannt) → geben → decken ⇄ zieht → abrechnen
 *   Chemin de Fer       halten → dagegen → (mischen …) → geben → wahlP → wahlB → decken → abrechnen
 *                       hält niemand dagegen: keiner
 *   setzen     alle setzen gleichzeitig; der vorige Coup bleibt so lange mit Ergebnis liegen
 *   decken     eine Karte nach der anderen wird umgedreht
 *   zieht      kurze Pause vor der dritten Karte (state.side: 0 Punto, 1 Banco)
 *   halten     die Bank legt ihren Betrag fest oder gibt ab
 *   dagegen    die anderen rufen Banco, setzen einen Teil oder passen, alle gleichzeitig
 *   wahlP/B    Punto und danach die Bank entscheiden über die dritte Karte
 *   fertig     nach dem letzten Coup bestätigen alle, dann ist die Runde vorbei: end
 *
 * state.punto, banco:  die Karten; state.open sagt je Blatt und Karte, ob sie offen liegt.
 * state.stock, burnt, out:  Schlitten, ungesehen verbrannte und offen gespielte Karten. Jede Karte hat vier Zeichen,
 *                      und die Stapel sind ein einziger Text, oberste Karte am Ende. Bis zu 416 Karten bei jedem
 *                      Schritt einzeln zu kopieren und zu speichern wäre auf alten Handys spürbar.
 * state.coins:         freies Guthaben, liegende Einsätze fehlen hier. state.debt: Nachschub. Gewertet wird coins − debt.
 * state.bets[sitz]:    { feld: münzen }. Solange der Sitz noch überlegt (wait), ist beides nur für ihn zu sehen.
 * state.bank:          Chemin de Fer: Sitz an der Bank oder HOUSE. state.pot: was in der Bank liegt.
 */
export default (kit) => {
  const { rank, show } = kit;
  const L = (de, en) => ({ de, en });
  const HOUSE = -1;
  const UNIT = 20;                                                  // kleinster Einsatz: 5 Prozent davon sind genau eine Münze
  const PURSE = { 500: 200, 1000: 400, 2000: 800 };                 // Startguthaben und so viel Nachschub
  const LOW = 40;                                                   // darunter legt der Tisch nach
  const CHIPS = { 100: [20, 40, 100], 200: [20, 40, 100], 500: [20, 100, 200], 0: [20, 100, 500] };
  const BANKS = [40, 100, 200, 500];                                // so viel kommt anfangs in die Bank

  /* ---------------------------------------------------------------- */
  /* Karten und Ziehregel                                               */
  /* ---------------------------------------------------------------- */
  const worth = (card) => { const r = rank(card); return r === 'A' ? 1 : Number(r) || 0; };
  const total = (cards) => kit.sum(cards, worth) % 10;
  const left = (stack) => stack.length / 4;
  function split(stack) { const cards = new Array(left(stack)); for (let i = 0; i < cards.length; i++) cards[i] = stack.slice(i * 4, i * 4 + 4); return cards; }

  // Zieht Banco? Zeile: Punkte von Banco. Spalte: So viel zählt Puntos dritte Karte (0 bis 9), zuletzt: Punto ist stehen geblieben.
  const TABLE = ['ZZZZZZZZZZZ', 'ZZZZZZZZZZZ', 'ZZZZZZZZZZZ', 'ZZZZZZZZ-ZZ', '--ZZZZZZ--Z', '----ZZZZ--Z', '------ZZ---', '-----------', '-----------', '-----------'];
  const bankDraws = (sum, third) => TABLE[sum][third ?? 10] === 'Z';
  const natural = (cards) => cards.length === 2 && total(cards) >= 8;
  const thirdOf = (state) => (state.punto.length > 2 ? worth(state.punto[2]) : null);

  /** Alles, was für die Auszahlung zählt: Punkte, Zahl der Karten, Paare und Paare in derselben Farbe. */
  function outcomeOf({ punto, banco }) {
    const pair = (h) => rank(h[0]) === rank(h[1]); const same = (h) => kit.face(h[0]) === kit.face(h[1]);
    return { p: total(punto), b: total(banco), np: punto.length, nb: banco.length, pp: pair(punto), bp: pair(banco), ps: same(punto), bs: same(banco) };
  }

  /* ---------------------------------------------------------------- */
  /* Wetten                                                             */
  /* ---------------------------------------------------------------- */
  const PERCENT = { fuenf: 5, vier: 4 };
  const fee = (n, percent) => Math.ceil(n * percent / 100);         // angefangene Münzen zählen ganz
  function bankPays(r, n, o) {
    if (PERCENT[o.provision]) return n - fee(n, PERCENT[o.provision]);
    if (o.provision === 'super6' && r.b === 6) return Math.floor(n / 2);
    return o.provision === 'drache' && r.b === 7 && r.nb === 3 ? 0 : n;
  }
  /** Bonus nach Vorsprung. Mit acht oder neun aus zwei Karten nur einfach, und ein Gleichstand dabei gibt den Einsatz zurück. */
  function margin(mine, other, r, n) {
    if (r.np + r.nb === 4 && mine >= 8 && mine >= other) return mine > other ? n : 0;
    return ({ 4: 1, 5: 2, 6: 4, 7: 6, 8: 10, 9: 30 }[mine - other] || -1) * n;
  }
  const side = (hit, times) => (r, n, o) => (hit(r, o) ? times * n : -n);

  /*
   * win liefert Gewinn oder Verlust für n Münzen. cost: So viele von 100 gesetzten Münzen verliert man im Schnitt mit
   * 8, 6, 4 und 2 Kartenspielen. Die Zahlen sind über alle Kartenfolgen ausgerechnet, tests/baccarat-quoten.test.js prüft sie nach.
   */
  const BETS = {
    punto: { name: L('Punto', 'Punto'), short: L('P', 'P'), tone: 'blue', rate: () => '1:1', cost: () => [1.2, 1.2, 1.2, 1.3], win: (r, n) => (r.p > r.b ? n : r.p === r.b ? 0 : -n) },
    gleich: { name: L('Gleich', 'Tie'), short: L('G', 'T'), tone: 'green', rate: (o) => `${o.gleich}:1`, cost: (o) => (o.gleich === 9 ? [4.8, 4.9, 5.1, 5.6] : [14.4, 14.4, 14.6, 15]), win: (r, n, o) => (r.p === r.b ? o.gleich * n : -n) },
    banco: {
      name: L('Banco', 'Banco'), short: L('B', 'B'), tone: 'red',
      rate: (o) => (PERCENT[o.provision] ? { de: `1:1 − ${PERCENT[o.provision]} %`, en: `1:1 − ${PERCENT[o.provision]}%` } : '1:1'),
      cost: (o) => ({ fuenf: [1.1, 1.1, 1.1, 1], vier: [0.6, 0.6, 0.6, 0.6], super6: [1.5, 1.5, 1.4, 1.4], drache: [1, 1, 1, 1], ohne: [-1.2, -1.2, -1.2, -1.3] })[o.provision],
      win: (r, n, o) => (r.b > r.p ? bankPays(r, n, o) : r.p === r.b ? 0 : -n),
    },
    ppaar: { name: L('Punto-Paar', 'Punto pair'), rate: () => '11:1', cost: () => [10.4, 11.3, 13, 18.4], win: side((r) => r.pp, 11), what: L('Die ersten zwei Karten von Punto haben denselben Rang.', 'The first two Punto cards have the same rank.') },
    bpaar: { name: L('Banco-Paar', 'Banco pair'), rate: () => '11:1', cost: () => [10.4, 11.3, 13, 18.4], win: side((r) => r.bp, 11), what: L('Die ersten zwei Karten von Banco haben denselben Rang.', 'The first two Banco cards have the same rank.') },
    paar: { name: L('Ein Paar', 'Either pair'), rate: () => '5:1', cost: () => [13.7, 14.5, 16.2, 21.2], win: side((r) => r.pp || r.bp, 5), what: L('Punto oder Banco beginnt mit einem Paar, egal wer.', 'Punto or Banco starts with a pair, no matter which.') },
    perfekt: { name: L('Zwilling', 'Perfect pair'), rate: () => '25:1', cost: () => [8, 12.5, 21.5, 48.1], win: (r, n) => (r.ps && r.bs ? 200 * n : r.ps || r.bs ? 25 * n : -n), what: L('Ein Paar auch in derselben Farbe. Haben es beide, gibt es 200:1.', 'A pair of the same suit as well. If both sides have one, it pays 200:1.') },
    pbonus: { name: L('Punto-Bonus', 'Punto bonus'), rate: () => '30:1', cost: () => [2.7, 2.7, 2.7, 2.8], win: (r, n) => margin(r.p, r.b, r, n), what: L('Punto muss hoch gewinnen oder gleich mit zwei Karten. 30:1 gibt es nur für 9 zu 0.', 'Punto has to win by a wide margin or straight away with two cards. Only 9 to 0 pays 30:1.') },
    bbonus: { name: L('Banco-Bonus', 'Banco bonus'), rate: () => '30:1', cost: () => [9.4, 9.4, 9.4, 9.5], win: (r, n) => margin(r.b, r.p, r, n), what: L('Banco muss hoch gewinnen oder gleich mit zwei Karten. 30:1 gibt es nur für 9 zu 0.', 'Banco has to win by a wide margin or straight away with two cards. Only 9 to 0 pays 30:1.') },
    klein: { name: L('Klein', 'Small'), rate: () => '3:2', cost: () => [5.3, 5.3, 5.2, 5.2], win: (r, n) => (r.np + r.nb === 4 ? n * 1.5 : -n), what: L('Es bleibt bei vier Karten, niemand zieht.', 'It stays at four cards, nobody draws.') },
    gross: { name: L('Groß', 'Big'), rate: () => '54:100', cost: () => [4.3, 4.4, 4.4, 4.4], win: (r, n) => (r.np + r.nb > 4 ? Math.round(n * 0.54) : -n), what: L('Am Ende liegen fünf oder sechs Karten.', 'Five or six cards are on the table in the end.') },
    sechs: { name: L('Banco 6', 'Banco 6'), rate: (o) => (o.sechs === 'karten' ? '12/20:1' : '12:1'), cost: (o) => (o.sechs === 'karten' ? [16.7, 16.7, 16.8, 17] : [30, 30, 30.1, 30.2]), win: (r, n, o) => (r.b === 6 && r.p < 6 ? (o.sechs === 'karten' && r.nb === 3 ? 20 : 12) * n : -n), what: L('Banco gewinnt mit genau sechs.', 'Banco wins with exactly six.') },
    drache7: { name: L('Banco-Sieben', 'Banco seven'), rate: () => '40:1', cost: () => [7.6, 7.6, 7.6, 7.6], win: side((r) => r.b === 7 && r.nb === 3 && r.p < 7, 40), what: L('Banco gewinnt mit sieben aus drei Karten.', 'Banco wins with seven from three cards.') },
    panda8: { name: L('Punto-Acht', 'Punto eight'), rate: () => '25:1', cost: () => [10.2, 10.2, 10.2, 10.4], win: side((r) => r.p === 8 && r.np === 3 && r.b < 8, 25), what: L('Punto gewinnt mit acht aus drei Karten.', 'Punto wins with eight from three cards.') },
  };
  const MAIN = ['punto', 'gleich', 'banco'];
  const costOf = (state, f) => BETS[f].cost(state.o)[[8, 6, 4, 2].indexOf(state.o.spiele)];
  /** Die Nebenwetten, die an diesem Tisch gelten. */
  const sidesOf = ({ o }) => [
    ...(o.paare === 'nein' ? [] : ['ppaar', 'bpaar']), ...(o.paare === 'alle' ? ['paar', 'perfekt'] : []), ...(o.bonus ? ['pbonus', 'bbonus'] : []),
    ...(o.grossklein ? ['klein', 'gross'] : []), ...(o.sechs === 'nein' ? [] : ['sechs']), ...(o.provision === 'drache' ? ['drache7', 'panda8'] : []),
  ];
  const chemin = (state) => state.o.art === 'chemin';
  const chipsOf = (state) => CHIPS[state.o.grenze];
  const placed = (state, seat) => kit.sum(Object.values(state.bets[seat]));
  const waiting = (state, seat) => state.wait.includes(seat);
  /** Was der Sitz noch frei hat. Während er überlegt, liegen seine Münzen schon auf den Feldern. */
  const free = (state, seat) => state.coins[seat] - (state.phase === 'setzen' && waiting(state, seat) ? placed(state, seat) : 0);
  /** So viel kommt mit einem Tipp auf dieses Feld: der gewählte Jeton oder das, was noch geht. */
  function addable(state, seat, f) {
    const room = (state.o.grenze || Infinity) - (state.bets[seat][f] || 0);
    return Math.min(state.chip[seat], room, Math.floor(free(state, seat) / UNIT) * UNIT);
  }
  const OTHER = { punto: 'banco', banco: 'punto' };
  const seatsOf = (state) => state.coins.map((_, i) => i);

  /* ---------------------------------------------------------------- */
  /* Schlitten                                                          */
  /* ---------------------------------------------------------------- */
  /** Oberste Karte. Erreicht der Schlitten die Schnittkarte, folgt noch genau ein Coup. Leer wird er so nie, die erste Zeile ist nur ein Netz. */
  function draw(state, ctx) {
    if (!state.stock) { state.stock = kit.shuffle(split(state.out + state.burnt), ctx.rng).join(''); state.out = ''; state.burnt = ''; }
    const card = state.stock.slice(-4); state.stock = state.stock.slice(0, -4);
    if (state.o.schnitt && !state.cut && left(state.stock) <= state.o.schnitt) state.cut = 1;
    return card;
  }
  const mustShuffle = (state) => state.cut === 3 || (!state.o.schnitt && !!(state.out || state.punto.length));
  /** Nach dem Setzen: erst mischen und verbrennen, wenn es sein muss, dann geben. */
  const toDeal = (state) => { state.phase = mustShuffle(state) ? 'mischen' : state.neu ? 'brennen' : 'geben'; };
  function sweep(state) { state.out += state.punto.join('') + state.banco.join('') + (state.brand || ''); state.brand = null; state.punto = []; state.banco = []; state.open = [[], []]; }

  /* ---------------------------------------------------------------- */
  /* Ablauf                                                             */
  /* ---------------------------------------------------------------- */
  const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
  function gain(state, who, n) { if (who === HOUSE) state.house += n; else state.delta[who] += n; }

  /** Der nächste Coup. Wer fast nichts mehr hat, bekommt Nachschub vom Tisch. */
  function open(state, ctx) {
    const each = (x) => state.coins.map(x);
    state.coup += 1; state.fresh = each(() => 0); state.wait = seatsOf(state); state.bets = each(() => ({}));
    state.coins.forEach((_, s) => {
      while (state.coins[s] + (s === state.bank ? state.pot : 0) < LOW) { state.coins[s] += PURSE[state.start]; state.debt[s] += PURSE[state.start]; state.fresh[s] += PURSE[state.start]; }
      if (state.fresh[s]) ctx.emit({ type: 'bonus', sound: 'stake', seat: s, text: L('Nachschub', 'Top-up'), value: state.fresh[s] });
    });
    if (!chemin(state)) { state.phase = 'setzen'; return; }
    state.said = each(() => null); state.passes = 0;
    if (state.bank === HOUSE) houseBank(state); else { state.phase = 'halten'; state.wait = [state.bank]; }
  }

  /* --------------------------------------------- Chemin de Fer: die Bank */
  const after = (state, seat) => (state.coins.length === 1 ? (seat === HOUSE ? 0 : HOUSE) : seat === HOUSE ? (state.holder + 1) % state.coins.length : (seat + 1) % state.coins.length);
  const order = (state) => { const n = state.coins.length; const from = state.bank === HOUSE ? state.holder : state.bank; return Array.from({ length: n }, (_, k) => (from + 1 + k) % n).filter((s) => s !== state.bank); };
  /** Das Haus hält die Bank: allein im Wechsel mit dir, in der Runde nur, wenn alle ablehnen. */
  function houseBank(state) {
    const most = state.o.grenze || 500; const rich = state.coins.length === 1 ? Math.floor(state.coins[0] / 2 / UNIT) * UNIT : 100;
    state.bank = HOUSE; state.pot = Math.max(LOW, Math.min(most, rich)); state.phase = 'dagegen'; state.wait = order(state);
  }
  const banksFor = (state, seat) => BANKS.filter((n) => n <= state.coins[seat] && (!state.o.grenze || n <= state.o.grenze));
  /** Die Bank gibt zurück, was in ihr liegt, und wandert weiter. */
  function empty(state) { if (state.bank !== HOUSE) { state.coins[state.bank] += state.pot; state.holder = state.bank; } state.pot = 0; }
  function moveBank(state) { empty(state); state.bank = after(state, state.bank); }

  /** Alle haben gesprochen: Wer Banco gerufen hat, spielt allein. Sonst zählen die Einsätze der Reihe nach, bis die Bank gedeckt ist. */
  function cover(state, ctx) {
    const row = order(state); const calls = row.filter((s) => state.said[s] === 'banco'); state.put = state.coins.map(() => 0); state.solo = false;
    if (state.coins.length === 1 && state.bank === 0) { state.cover = state.pot; state.ponte = HOUSE; state.solo = true; state.house -= state.pot; toDeal(state); return; }
    if (calls.length) { const s = state.o.suivi && calls.includes(state.loser) ? state.loser : calls[0]; state.put[s] = state.pot; state.solo = true; } else {
      let room = state.pot; for (const s of row) { const n = Math.min(room, state.said[s] || 0); state.put[s] = n; room -= n; }
    }
    state.cover = kit.sum(state.put); state.put.forEach((n, s) => { state.coins[s] -= n; });
    if (!state.cover) { state.phase = 'keiner'; return; }
    state.ponte = row.reduce((a, s) => (state.put[s] > state.put[a] ? s : a), row[0]);
    if (calls.length > 1) ctx.emit({ type: 'say', sound: 'announce', seat: state.ponte, text: L('Ich war zuerst!', 'I was first!') });
    toDeal(state);
  }

  const bankFree = (state) => state.bank !== HOUSE && state.o.bankzug !== 'tafel';
  /** Was darf Punto mit seinen zwei Karten tun? */
  function puntoMoves(state) {
    const p = total(state.punto);
    if (state.o.punto5 === 'frei' || (p === 5 && state.o.punto5 === 'wahl')) return ['karte', 'bleibt'];
    return [p <= 5 ? 'karte' : 'bleibt'];
  }
  /** Die Bank entscheidet nur, wo es etwas zu entscheiden gibt: Bis zwei zieht jeder, mit sieben niemand. */
  function bankMoves(state) {
    const b = total(state.banco); const third = thirdOf(state); const rule = bankDraws(b, third) ? 'karte' : 'bleibt';
    const close = (b === 3 && third === 9) || (b === 5 && third === 4) || (b === 6 && third === null);
    return bankFree(state) && b > 2 && b < 7 && (state.o.bankzug === 'frei' || close) ? ['karte', 'bleibt'] : [rule];
  }
  /*
   * Wird Punto gefragt? Hätte nur ein Fünfer eine Pause, wüsste die Bank sofort Bescheid. Deshalb fragt der Tisch
   * immer, solange die Bank danach noch selbst entscheiden darf.
   */
  const askPunto = (state) => state.ponte !== HOUSE && (puntoMoves(state).length > 1 || (bankFree(state) && state.o.punto5 !== 'zieht'));
  const askBank = (state) => bankMoves(state).length > 1;

  function decide(state, move, ctx) {
    if (state.phase === 'wahlP') {
      if (move === 'karte') { state.punto.push(draw(state, ctx)); state.open[0].push(true); ctx.emit({ type: 'flip' }); }
      state.stood = move === 'bleibt'; state.phase = 'wahlB';
    } else { if (move === 'karte') { state.banco.push(draw(state, ctx)); state.open[1].push(false); } state.phase = 'decken'; }
  }

  /* --------------------------------------------- Karten aufdecken */
  /** Welche Karte wird als Nächste umgedreht? [Blatt, Karte]: erst zwei von Punto, dann zwei von Banco, dann die dritten. */
  function nextFlip(state) {
    for (const from of [0, 2]) for (const s of [0, 1]) { const k = state.open[s].findIndex((x, i) => !x && (from ? i > 1 : i < 2)); if (k >= 0) return [s, k]; }
    return null;
  }
  /** Hausregel: Wer am meisten auf eine Seite gesetzt hat, dreht ihre Karten um. */
  function turner(state) {
    if (state.o.aufdecken !== 'spieler' || state.phase !== 'decken') return null;
    const at = nextFlip(state); if (!at) return null; const f = at[0] ? 'banco' : 'punto'; const most = Math.max(...state.bets.map((b) => b[f] || 0));
    return most ? state.bets.findIndex((b) => b[f] === most) : null;
  }
  function flip(state, ctx) {
    const [s, k] = nextFlip(state); state.open[s][k] = true; ctx.emit({ type: 'flip' });
    if (k === 1 && natural(s ? state.banco : state.punto)) ctx.emit({ type: 'sound', name: 'big' });
    if (!nextFlip(state)) judge(state);
  }
  /** Alle Karten liegen offen: Zieht noch jemand? */
  function judge(state) {
    const { punto, banco } = state; const p = total(punto); const b = total(banco); state.phase = 'abrechnen';
    if (chemin(state) || banco.length > 2 || (punto.length === 2 && (p > 7 || b > 7))) return;
    if (punto.length === 2 && p <= 5) { state.phase = 'zieht'; state.side = 0; } else if (bankDraws(b, thirdOf(state))) { state.phase = 'zieht'; state.side = 1; }
  }
  function deal(state, ctx) {
    sweep(state); if (state.o.verbrennen === 'jedes') state.burnt += draw(state, ctx);
    const quick = state.o.aufdecken === 'sofort';
    for (let k = 0; k < 2; k++) for (const h of [state.punto, state.banco]) h.push(draw(state, ctx));
    state.open = [[quick, quick], [quick, quick]]; ctx.emit({ type: 'deal' }); state.stood = false;
    if (chemin(state)) state.phase = natural(state.punto) || natural(state.banco) ? 'decken' : 'wahlP'; else if (quick) judge(state); else state.phase = 'decken';
  }

  /* --------------------------------------------- Abrechnen */
  function honour(state, s, id) { state.feats ||= state.coins.map(() => []); if (!state.feats[s].includes(id)) state.feats[s].push(id); }
  function settle(state, ctx) {
    const r = outcomeOf(state); const who = r.p > r.b ? 'P' : r.b > r.p ? 'B' : 'G'; const nine = who === 'G' ? null : who === 'P' ? natural(state.punto) && r.p === 9 : natural(state.banco) && r.b === 9;
    state.delta = state.coins.map(() => 0); state.won = state.coins.map(() => ({})); state.trail = (state.trail + who).slice(-40); state.tally['PBG'.indexOf(who)] += 1;
    const inGame = state.coins.map((_, s) => (chemin(state) ? s === state.bank || state.put[s] > 0 : placed(state, s) > 0));
    if (chemin(state)) settleBank(state, who); else state.bets.forEach((bets, s) => {
      for (const [f, n] of Object.entries(bets)) {
        const w = BETS[f].win(r, n, state.o); state.won[s][f] = w; state.coins[s] += n + w; state.delta[s] += w; state.house -= w;
        if (nine && w > 0 && f === (who === 'P' ? 'punto' : 'banco')) honour(state, s, 'neun'); if (w > 0 && f === 'gleich') honour(state, s, 'gleich');
      }
      if (placed(state, s)) state.last[s] = bets;
    });
    state.delta.forEach((d, s) => {
      if (!inGame[s]) return;
      ctx.emit({ type: 'bonus', seat: s, sound: d < 0 ? 'bust' : undefined, text: d ? signed(d) : L('Einsatz zurück', 'Stake back') });
      if (chemin(state) && nine && d > 0) honour(state, s, 'neun');
      state.streak[s] = d > 0 ? state.streak[s] + 1 : d < 0 ? 0 : state.streak[s]; if (state.streak[s] >= 6) honour(state, s, 'serie');
      if (d > state.best.n) state.best = { seat: s, n: d };
    });
    if (state.cut) state.cut = Math.min(3, state.cut + 1);          // 1 ist gerade gekommen, 2 noch ein Coup, 3 mischen
    next(state, ctx);
  }
  function settleBank(state, who) {
    const { bank, ponte, cover: sum } = state; state.loser = null;
    if (who === 'P') { state.put.forEach((n, s) => { state.coins[s] += 2 * n; state.delta[s] += n; }); if (ponte === HOUSE) state.house += 2 * sum; state.pot -= sum; gain(state, bank, -sum); }
    if (who === 'B') {
      const rake = state.o.abgabe && bank !== HOUSE ? fee(sum, 5) : 0; state.put.forEach((n, s) => { state.delta[s] -= n; }); state.pot += sum - rake; state.house += rake; gain(state, bank, sum - rake);
      if (state.solo && ponte !== HOUSE) state.loser = ponte;
    }
    if (who === 'G') { state.put.forEach((n, s) => { state.coins[s] += n; }); if (ponte === HOUSE) state.house += sum; }
    if (who === 'P' && state.solo && ponte !== HOUSE) honour(state, ponte, 'banco');
    const lost = who === 'P'; const { wandern } = state.o; const broke = state.pot < LOW;
    if (bank === HOUSE ? state.coins.length > 1 || lost || wandern === 'reihum' : wandern === 'reihum' || (wandern === 'verlust' && lost) || broke) moveBank(state);
  }
  function next(state, ctx) {
    if (state.coup < state.coups) { open(state, ctx); return; }
    if (chemin(state)) { const { bank } = state; if (bank !== HOUSE) state.coins[bank] += state.pot; state.pot = 0; }
    state.phase = 'fertig'; state.wait = seatsOf(state);
  }

  /* ---------------------------------------------------------------- */
  /* Texte                                                              */
  /* ---------------------------------------------------------------- */
  const coins = (n) => L(`${n} ${n === 1 ? 'Münze' : 'Münzen'}`, `${n} ${n === 1 ? 'coin' : 'coins'}`);
  const join = (...parts) => { const list = parts.filter((x) => x?.de); return L(list.map((x) => x.de).join(' '), list.map((x) => x.en).join(' ')); };
  const SIDES = [L('Punto', 'Punto'), L('Banco', 'Banco')];
  const over = (state) => ['setzen', 'halten', 'dagegen', 'keiner', 'mischen', 'brennen', 'fertig', 'end'].includes(state.phase);   // der Coup auf dem Tisch ist abgerechnet

  function verdict(state) {
    const { p, b } = outcomeOf(state);
    return p === b ? L(`Gleichstand mit ${p} zu ${b}.`, `A tie, ${p} to ${b}.`) : p > b ? L(`Punto gewinnt ${p} zu ${b}.`, `Punto wins ${p} to ${b}.`) : L(`Banco gewinnt ${b} zu ${p}.`, `Banco wins ${b} to ${p}.`);
  }
  /** Was der letzte Coup diesem Sitz gebracht hat. */
  function earned(state, seat) {
    const d = state.delta[seat]; const n = coins(Math.abs(d)); const fresh = state.fresh[seat] && L(`Der Tisch legt dir ${state.fresh[seat]} nach.`, `The table tops you up with ${state.fresh[seat]}.`);
    const played = chemin(state) ? state.was[seat] : Object.keys(state.won[seat]).length > 0;
    return join(d > 0 ? L(`Du gewinnst ${n.de}.`, `You win ${n.en}.`) : d < 0 ? L(`Du verlierst ${n.de}.`, `You lose ${n.en}.`) : played ? L('Dein Einsatz kommt zurück.', 'You get your stake back.') : null, fresh);
  }
  /** Warum zieht Banco oder warum nicht? */
  function rule(state) {
    const b = total(state.banco.slice(0, 2)); const t = thirdOf(state);
    if (t === null) return b <= 5 ? L(`Punto ist stehen geblieben. Dann zieht Banco von 0 bis 5, also auch mit ${b}.`, `Punto stood. Banco then draws on 0 to 5, so also with ${b}.`) : L(`Punto ist stehen geblieben. Dann bleibt Banco mit 6 und 7 auch stehen.`, `Punto stood. Banco then stands on 6 and 7 as well.`);
    if (b <= 2) return L('Mit 0, 1 oder 2 zieht Banco immer.', 'With 0, 1 or 2, Banco always draws.');
    if (b === 7) return L('Mit 7 bleibt Banco immer stehen.', 'With 7, Banco always stands.');
    const when = { 3: L('immer, außer Puntos dritte Karte zählt 8', 'unless Punto’s third card counts 8'), 4: L('nur, wenn Puntos dritte Karte 2 bis 7 zählt', 'only if Punto’s third card counts 2 to 7'), 5: L('nur, wenn Puntos dritte Karte 4 bis 7 zählt', 'only if Punto’s third card counts 4 to 7'), 6: L('nur, wenn Puntos dritte Karte 6 oder 7 zählt', 'only if Punto’s third card counts 6 or 7') }[b];
    return L(`Mit ${b} zieht Banco ${when.de}. Hier zählt sie ${t}.`, `With ${b}, Banco draws ${when.en}. Here it counts ${t}.`);
  }

  function flipText(state, seat) {
    const at = nextFlip(state); const who = turner(state); const [p, b] = [state.punto, state.banco].map((h, s) => total(h.filter((_, i) => state.open[s][i])));
    if (!at) return verdict(state); const [s, k] = at; const name = SIDES[s];
    if (who === seat && who !== null) return k > 1 ? L(`Dreh die dritte Karte von ${name.de} um!`, `Turn over ${name.en}’s third card!`) : L(`Du hast am meisten auf ${name.de} gesetzt. Dreh die Karte um!`, `You have the highest stake on ${name.en}. Turn the card over!`);
    if (who !== null) return L(`{s${who}} dreht für ${name.de} auf`, `{s${who}} turns the cards for ${name.en}`);
    if (k > 1) return s ? L(`${p} zu ${b}, jetzt kommt Bancos letzte Karte`, `${p} to ${b}, and now Banco’s last card`) : L(`Punto hat ${total(state.punto.slice(0, 2))} und bekommt noch eine dazu`, `Punto has ${total(state.punto.slice(0, 2))} and gets one more`);
    if (!s) return k ? L(`Punto beginnt mit ${p}`, `Punto starts with ${p}`) : L('Punto deckt zuerst auf', 'Punto shows first');
    if (k) return L(`Punto hat ${p}, Banco beginnt mit ${b}`, `Punto has ${p}, Banco starts with ${b}`);
    return natural(state.punto) ? L(`${p} mit zwei Karten für Punto! Und Banco?`, `${p} with two cards for Punto! And Banco?`) : L(`Punto hat ${p}. Jetzt deckt Banco auf.`, `Punto has ${p}. Now Banco shows.`);
  }

  const holds = (state) => (state.bank === HOUSE ? L('Das Haus', 'The house') : L(`{s${state.bank}}`, `{s${state.bank}}`));
  function promptFor(state, seat) {
    const { phase, coup, coups } = state; const me = seat >= 0; const nr = L(`Coup ${coup} von ${coups}`, `Coup ${coup} of ${coups}`); const lay = state.punto.length > 0 && state.trail.length > 0;
    if (phase === 'setzen') {
      if (!me) return L(`Einsätze für Coup ${coup} von ${coups}`, `Stakes for coup ${coup} of ${coups}`);
      if (!waiting(state, seat)) return L('Alles liegt. Die anderen überlegen noch.', 'All set. The others are still thinking.');
      const n = placed(state, seat); if (n) return L(`Du setzt ${n}. Mehr dazu oder fertig?`, `You stake ${n}. Add more or done?`);
      return lay ? join(verdict(state), earned(state, seat), L('Was setzt du?', 'What do you stake?')) : L(`${nr.de}: Wer kommt näher an 9? Setz ein paar Münzen!`, `${nr.en}: who gets closer to 9? Place some coins!`);
    }
    if (phase === 'halten') {
      const seen = lay && me ? join(verdict(state), earned(state, seat)) : null;
      if (!me || !waiting(state, seat)) return join(seen, L(`{s${state.bank}} hält die Bank und überlegt.`, `{s${state.bank}} holds the bank and is thinking.`));
      return join(seen, state.pot ? L(`In deiner Bank liegen ${state.pot}. Weiter?`, `Your bank holds ${state.pot}. Go on?`) : L('Du hältst die Bank. Wie viel legst du hinein?', 'You hold the bank. How much do you put in?'));
    }
    if (phase === 'dagegen') {
      if (seat === state.bank) return L(`Deine Bank hält ${state.pot}. Wer hält dagegen?`, `Your bank holds ${state.pot}. Who bets against it?`);
      if (!me || !waiting(state, seat)) return L('Wer hält gegen die Bank?', 'Who bets against the bank?');
      const seen = state.bank === HOUSE && lay ? join(verdict(state), earned(state, seat)) : null; const who = holds(state);
      return join(seen, L(`${who.de} hält ${state.pot}. Hältst du dagegen?`, `${who.en} holds ${state.pot}. Do you bet against it?`));
    }
    if (phase === 'keiner') return L('Niemand hält dagegen. Die Bank wandert weiter.', 'Nobody bets against it. The bank moves on.');
    if (phase === 'mischen') return state.o.schnitt ? L(`Die Schnittkarte war da. Alle ${state.o.spiele} Kartenspiele werden neu gemischt.`, `The cut card came up. All ${state.o.spiele} decks are being shuffled.`) : L('Vor jedem Coup wird neu gemischt', 'The cards are shuffled before every coup');
    if (phase === 'brennen') return state.o.verbrennen === 'karte' ? L('Neuer Schlitten: Die erste Karte wird umgedreht', 'A new shoe: the first card is turned over') : L('Neuer Schlitten: Eine Karte kommt ungesehen weg', 'A new shoe: one card is put aside unseen');
    if (phase === 'verbrannt') { const n = left(state.burnt); return L(`Sie zählt ${n}. So viele Karten kommen ungesehen weg.`, `It counts ${n}. That many cards are put aside unseen.`); }
    if (phase === 'geben') {
      if (!chemin(state)) return L('Nichts geht mehr. Die Karten kommen.', 'No more bets. Here come the cards.');
      if (state.ponte === HOUSE) return L('Das Haus ruft Banco und hält gegen deine Bank', 'The house calls banco against your bank');
      const mine = state.ponte === seat; if (state.solo) return mine ? L('Banco! Du spielst allein gegen die Bank.', 'Banco! You play the bank on your own.') : L(`Banco! {s${state.ponte}} spielt allein gegen die Bank.`, `Banco! {s${state.ponte}} plays the bank alone.`);
      return mine ? L('Dein Einsatz ist der höchste. Du spielst Punto für alle.', 'Yours is the highest stake. You play Punto for everyone.') : L(`{s${state.ponte}} hat am meisten gesetzt und spielt Punto`, `{s${state.ponte}} staked the most and plays Punto`);
    }
    if (phase === 'wahlP') {
      const p = total(state.punto);
      if (seat !== state.ponte || seat === HOUSE) return state.ponte === HOUSE ? L('Das Haus spielt Punto', 'The house plays Punto') : L(`{s${state.ponte}} sieht sich die Karten von Punto an`, `{s${state.ponte}} looks at Punto’s cards`);
      const [a, more] = puntoMoves(state); return more ? L(`Du hast ${p}. Karte oder bleiben?`, `You have ${p}. Card or stay?`) : a === 'karte' ? L(`Du hast ${p}. Damit musst du ziehen.`, `You have ${p}. You have to draw.`) : L(`Du hast ${p}. Damit bleibst du stehen.`, `You have ${p}. You have to stay.`);
    }
    if (phase === 'wahlB') {
      const b = total(state.banco); const t = thirdOf(state); const say = t === null ? L('Punto bleibt stehen.', 'Punto stays.') : L(`Puntos dritte Karte zählt ${t}.`, `Punto’s third card counts ${t}.`);
      if (seat === state.bank && seat !== HOUSE) return askBank(state) ? join(say, L(`Du hast ${b}. Karte oder bleiben?`, `You have ${b}. Card or stay?`)) : join(say, bankMoves(state)[0] === 'karte' ? L(`Du hast ${b} und ziehst.`, `You have ${b} and draw.`) : L(`Du hast ${b} und bleibst.`, `You have ${b} and stay.`));
      return join(say, L('Was macht die Bank?', 'What will the bank do?'));
    }
    if (phase === 'decken') return flipText(state, seat);
    if (phase === 'zieht') {
      const b = total(state.banco); const t = thirdOf(state);
      if (!state.side) { const p = total(state.punto); return L(`Punto hat ${p} und bekommt eine dritte Karte`, `Punto has ${p} and gets a third card`); }
      return t === null ? L(`Punto bleibt bei ${total(state.punto)}. Banco hat ${b} und zieht.`, `Punto stays on ${total(state.punto)}. Banco has ${b} and draws.`) : L(`Punto hat jetzt ${total(state.punto)}. Banco hat ${b} und zieht.`, `Punto now has ${total(state.punto)}. Banco has ${b} and draws.`);
    }
    if (phase === 'abrechnen') return verdict(state);
    if (!state.punto.length) return L('Niemand hat gegen die Bank gehalten', 'Nobody bet against the bank');
    return me ? join(verdict(state), earned(state, seat)) : L(`Coup ${coup} ist vorbei`, `Coup ${coup} is over`);
  }

  /** Wie oft hintereinander hat zuletzt dieselbe Seite gewonnen? Gleichstände dazwischen zählen nicht. */
  function runOf(state) { const list = state.trail.replaceAll('G', ''); const who = list.at(-1); let n = 0; while (who && list.at(-1 - n) === who) n += 1; return { who, n }; }
  /** „etwa 14 von 100 Münzen“ */
  function price(state, f) {
    const c = costOf(state, f); const n = Math.max(1, Math.round(Math.abs(c)));
    return c < 0 ? L(`Von 100 Münzen gewinnst du damit im Schnitt etwa ${n} dazu.`, `On average it earns you about ${n} per 100 coins.`) : L(`Von 100 Münzen kostet dich das im Schnitt etwa ${n}.`, `On average it costs you about ${n} per 100 coins.`);
  }

  /** Einsteigerhilfe: ein Satz zur Lage. Wer sie nicht braucht, schaltet sie in der App aus. */
  function tipFor(state, seat) {
    const { phase } = state; if (seat < 0) return null; const mine = waiting(state, seat);
    if (phase === 'setzen' && mine) {
      const f = state.touch[seat]; const bets = state.bets[seat];
      if (f && bets[f]) {
        if (f === 'gleich') return join(L('Gleichstand kommt etwa jedes zehnte Mal.', 'A tie comes about one time in ten.'), price(state, f));
        if (BETS[f].what) return join(BETS[f].what, price(state, f));
        return f === 'banco' ? join(state.o.provision === 'ohne' ? L('Banco gewinnt etwas öfter als Punto.', 'Banco wins slightly more often than Punto.') : { fuenf: L('Banco gewinnt etwas öfter, dafür gehen vom Gewinn 5 % ab.', 'Banco wins slightly more often, so 5% of the winnings are taken.'), vier: L('Banco gewinnt etwas öfter, dafür gehen vom Gewinn 4 % ab.', 'Banco wins slightly more often, so 4% of the winnings are taken.'), super6: L('Gewinnt Banco mit 6, gibt es nur die Hälfte.', 'If Banco wins with 6, it pays only half.'), drache: L('Gewinnt Banco mit 7 aus drei Karten, kommt nur der Einsatz zurück.', 'If Banco wins with 7 from three cards, you only get your stake back.') }[state.o.provision], price(state, f)) : join(L('Punto zahlt den vollen Einsatz noch einmal.', 'Punto pays your stake once more in full.'), price(state, f));
      }
      if (state.fresh[seat]) return L(`Der Tisch hat dir ${state.fresh[seat]} Münzen nachgelegt. Am Ende zählen sie als Minus.`, `The table topped you up with ${state.fresh[seat]} coins. They count as a loss in the end.`);
      if (state.cut === 3) return L('Der Schlitten ist gespielt. Vor diesem Coup wird neu gemischt.', 'The shoe is played out. The cards will be shuffled before this coup.');
      if (state.cut === 2) return L('Die Schnittkarte kam heraus. Das ist der letzte Coup mit diesem Schlitten.', 'The cut card came up. This is the last coup from this shoe.');
      const run = runOf(state); if (run.n >= 3) { const name = SIDES[run.who === 'P' ? 0 : 1].de; return L(`${run.n}-mal ${name} in Folge: Das sagt nichts über den nächsten Coup. Die Karten haben kein Gedächtnis.`, `${name} ${run.n} times in a row says nothing about the next coup. Cards have no memory.`); }
      if (!state.punto.length) return L('Punto und Banco sind nur Namen für zwei Blätter. Du darfst auf jedes setzen. Wer näher an 9 ist, gewinnt.', 'Punto and Banco are just names for two hands. You may bet on either. Whoever is closer to 9 wins.');
      return state.coup % 3 === 0 ? L('Wähl einen Jeton und tipp auf ein Feld. Jeder Tipp legt einen dazu.', 'Pick a chip and tap a field. Every tap adds one more.') : null;
    }
    if (phase === 'zieht') return state.side ? rule(state) : L('Punto zieht mit 0 bis 5 und bleibt mit 6 und 7 stehen.', 'Punto draws on 0 to 5 and stands on 6 and 7.');
    if (phase === 'abrechnen' && !chemin(state)) {
      if (state.punto.length === 2 && (natural(state.punto) || natural(state.banco))) return L('8 oder 9 mit zwei Karten beendet den Coup sofort.', '8 or 9 with two cards ends the coup at once.');
      return state.banco.length === 2 ? rule(state) : null;
    }
    if (phase === 'halten' && mine) return state.pot ? L('Verlierst du, ist weg, was die anderen dagegen setzen. Gibst du ab, gehört dir alles, was in der Bank liegt.', 'If you lose, whatever the others staked against it is gone. If you pass, everything in the bank is yours.') : L('Mehr als das, was in der Bank liegt, kannst du nicht verlieren. Gewinnst du, wächst sie.', 'You cannot lose more than what is in the bank. If you win, it grows.');
    if (phase === 'dagegen' && mine) return state.o.suivi && state.loser === seat ? L('Du hast gerade mit Banco verloren. Rufst du wieder Banco, hast du Vorrang.', 'You just lost a banco. If you call banco again, you come first.') : L('Banco heißt: Du hältst allein gegen die ganze Bank. Sonst setzt du nur einen Teil.', 'Banco means you alone take on the whole bank. Otherwise you stake just a part.');
    if (phase === 'wahlP' && seat === state.ponte) {
      if (puntoMoves(state).length > 1) return total(state.punto) === 5 ? L('Mit 5 ist es fast egal. Wichtig ist, dass die Bank es nicht erraten kann.', 'With 5 it hardly matters. What counts is that the bank cannot guess.') : L('Üblich ist: bis 4 ziehen, ab 6 bleiben, mit 5 mal so, mal so.', 'The usual way: draw up to 4, stay from 6, and mix it up with 5.');
      return L('Du wirst immer gefragt. So merkt die Bank nicht, wann du wirklich wählen darfst.', 'You are always asked, so the bank cannot tell when you really have a choice.');
    }
    if (phase === 'wahlB' && seat === state.bank && askBank(state)) { const t = thirdOf(state); const yes = bankDraws(total(state.banco), t); return yes ? L('Die übliche Tabelle sagt hier: ziehen.', 'The usual table says: draw.') : L('Die übliche Tabelle sagt hier: bleiben.', 'The usual table says: stay.'); }
    return null;
  }

  function badgesFor(state, i, seat) {
    const other = i !== seat; const small = other && state.coins.length > 4; const badges = []; const { phase } = state; const done = over(state) && phase !== 'mischen' && phase !== 'brennen';
    if (chemin(state)) {
      if (i === state.bank) badges.push({ text: L('Bank', 'Bank'), tone: 'red' }); else if (i === state.ponte && !over(state)) badges.push({ text: L('Punto', 'Punto'), tone: 'blue' });
      const said = state.said[i]; if (phase === 'dagegen' && said !== null && !waiting(state, i)) badges.push({ text: said === 'banco' ? L('Banco!', 'Banco!') : said ? String(said) : L('passt', 'passes'), tone: said === 'banco' ? 'gold' : said ? 'blue' : 'muted' });
    } else if (other && !waiting(state, i) && ['setzen', 'mischen', 'brennen', 'verbrannt', 'geben', 'decken', 'zieht', 'abrechnen'].includes(phase)) {
      const bets = Object.entries(state.bets[i]); const main = bets.find(([f]) => OTHER[f]) || bets.find(([f]) => f === 'gleich'); const extra = kit.sum(bets.filter((x) => x !== main), (x) => x[1]);
      if (main) { const b = BETS[main[0]]; const name = small ? b.short : b.name; badges.push({ text: L(`${name.de} ${main[1]}`, `${name.en} ${main[1]}`), tone: b.tone }); }
      if (extra && !(small && main)) badges.push({ text: `${main ? '+' : ''}${extra}`, tone: 'muted' });
      if (!bets.length) badges.push({ text: L('setzt aus', 'sits out'), tone: 'muted' });
    }
    if (done && state.punto.length && state.trail && !badges.length && (state.delta[i] || (state.won[i] && Object.keys(state.won[i]).length)) && !(phase === 'setzen' && !waiting(state, i))) badges.push({ text: signed(state.delta[i]), tone: state.delta[i] > 0 ? 'green' : state.delta[i] < 0 ? 'red' : 'muted' });
    return badges;
  }

  /** Die Setzfelder mit Quote und eigenen Münzen. Nach dem Coup leuchtet, was gewonnen hat. */
  function layout(state, seat) {
    const past = ['fertig', 'end'].includes(state.phase) || (state.phase === 'setzen' && (seat < 0 || (waiting(state, seat) && !placed(state, seat)))); const r = past && state.punto.length ? outcomeOf(state) : null;
    const cell = (f) => {
      const b = BETS[f]; const stake = seat < 0 || past ? 0 : state.bets[seat][f] || 0; const hit = r && b.win(r, 100, state.o) > 0;
      return { id: f, label: b.name, note: b.rate(state.o), tone: b.tone || 'muted', ...(stake ? { stake } : {}), ...(hit ? { hit: true } : {}) };
    };
    const extra = sidesOf(state);
    return { label: L('Setzfelder', 'Betting layout'), rows: [MAIN.map(cell), ...(extra.length ? [extra.map(cell)] : [])] };
  }
  const beads = (state) => ({
    label: L('Letzte Ergebnisse', 'Latest results'), row: state.trail,
    kinds: { P: { text: 'P', tone: 'blue', name: L('Punto', 'Punto') }, B: { text: 'B', tone: 'red', name: L('Banco', 'Banco') }, G: { text: L('G', 'T'), tone: 'green', name: L('Gleichstand', 'Tie') } },
    note: L('Rechts steht der letzte Coup. Ein Muster darin ist Zufall: Der nächste Coup hängt nicht davon ab, was vorher kam.', 'The last coup is on the right. Any pattern is pure chance: the next coup does not depend on what came before.'),
  });

  const CARD = { label: L('Karte', 'Card'), tone: 'green', pace: 1.4 };
  const STAY = { label: L('Bleiben', 'Stay'), tone: 'red', pace: 1.4 };

  return {
    /* 1. Runde beginnen. Guthaben, Nachschub, Schlitten, Verlauf und die Bank wandern über carry von Runde zu Runde mit. */
    setup(ctx) {
      const n = ctx.players; const opt = ctx.options; const start = PURSE[opt.guthaben] ? opt.guthaben : 1000; const old = ctx.carry && ctx.carry.coins.length === n ? ctx.carry : null;
      const each = (x) => Array.from({ length: n }, () => x()); const purse = old ? old.coins.slice() : each(() => start); const debt = old ? old.debt.slice() : each(() => 0);
      const spiele = opt.spiele || (opt.art === 'chemin' ? 6 : 8);
      // carry nennt nur offen gespielte Karten: Das Ergebnis sehen alle, die Reihenfolge im Schlitten geht niemanden etwas an.
      const out = old ? old.out : ''; const gone = new Set(split(out));
      const state = {
        phase: 'setzen', start, round: ctx.round, rounds: ctx.rounds, coup: 0, coups: opt.coups, coins: purse, debt, base: purse.map((c, i) => c - debt[i]), lent: debt.slice(),
        o: { art: opt.art, grenze: opt.grenze, provision: opt.provision, gleich: opt.gleichquote, paare: opt.paare, bonus: !!opt.drachenbonus, grossklein: !!opt.grossklein, sechs: opt.sechs, spiele, schnitt: opt.schnitt, verbrennen: opt.verbrennen, aufdecken: { punto: opt.aufdecken, mini: 'sofort' }[opt.art] || 'einzeln', punto5: opt.punto5, bankzug: opt.bankzug, abgabe: !!opt.abgabe, wandern: opt.wandern, suivi: !!opt.suivi },
        stock: kit.shuffle(kit.buildDeck({ ...ctx.manifest.deck, copies: spiele }).filter((c) => !gone.has(c)), ctx.rng).join(''), out, burnt: '', brand: null,
        cut: old ? old.cut : 0, neu: !old && !!opt.schnitt && ['karte', 'eine'].includes(opt.verbrennen),
        punto: [], banco: [], open: [[], []], side: 0, stood: false, wait: [], bets: each(() => ({})), won: each(() => ({})), last: old ? old.last.slice() : each(() => ({})), chip: old ? old.chip.slice() : each(() => 20), touch: each(() => null),
        delta: each(() => 0), fresh: each(() => 0), streak: old ? old.streak.slice() : each(() => 0), trail: old ? old.trail : '', tally: [0, 0, 0], best: { seat: null, n: 0 }, house: 0,
        style: old ? old.style.slice() : each(() => ctx.rng.int(1000)),     // Temperament jeder Figur, siehe ai.js
        ...(opt.art === 'chemin' ? { bank: old?.bank ?? ctx.dealer, holder: 0, pot: 0, put: each(() => 0), was: each(() => false), said: each(() => null), cover: 0, ponte: null, solo: false, loser: null, passes: 0 } : {}),
      };
      open(state, ctx);
      return state;
    },

    /* 2. Wer ist dran? Setzen, dagegen halten und bestätigen alle gleichzeitig: Dann ist es eine Liste. */
    turn(state) {
      if (['setzen', 'halten', 'dagegen', 'fertig'].includes(state.phase)) return state.wait;
      if (state.phase === 'decken') return turner(state);
      if (state.phase === 'wahlP') return askPunto(state) ? state.ponte : null;
      return state.phase === 'wahlB' && askBank(state) ? state.bank : null;
    },

    /* 3. Was macht der Tisch von selbst? Kleine Schritte, damit jede Karte ihren Auftritt hat. */
    auto(state) {
      const mini = state.o.art === 'mini';
      switch (state.phase) {
        case 'mischen': return { id: 'mischen', delay: state.o.schnitt ? 1800 : 800 };
        case 'brennen': return { id: 'brennen', delay: 1300 };
        case 'verbrannt': return { id: 'weg', delay: 1900 };
        case 'keiner': return { id: 'keiner', delay: 1500 };
        case 'geben': return { id: 'geben', delay: mini ? 350 : chemin(state) ? 1300 : 600 };
        case 'decken': { if (turner(state) !== null) return null; const at = nextFlip(state); return { id: 'decken', delay: at[1] > 1 ? 1300 : at[1] ? 950 : 750 }; }
        case 'zieht': return { id: 'ziehen', delay: mini ? 700 : 1150 };
        case 'wahlP': return askPunto(state) ? null : { id: 'punto', delay: 1200 };
        case 'wahlB': return askBank(state) ? null : { id: 'tafel', delay: 1400 };
        case 'abrechnen': return { id: 'abrechnen', delay: mini ? 900 : 1500 };
        default: return null;
      }
    },

    /* 4. Was darf dieser Sitz? */
    legal(state, seat) {
      const { phase } = state;
      if (phase === 'decken') { if (turner(state) !== seat) return []; const [s, k] = nextFlip(state); return [{ id: 'umdrehen', card: `?${s ? 'b' : 'p'}${k}`, tap: 'one', label: L('Umdrehen', 'Turn over'), tone: 'gold', pace: 0.9 }]; }
      if (phase === 'wahlP') return askPunto(state) && seat === state.ponte ? puntoMoves(state).map((id) => ({ id, ...(id === 'karte' ? CARD : STAY) })) : [];
      if (phase === 'wahlB') return askBank(state) && seat === state.bank ? bankMoves(state).map((id) => ({ id, ...(id === 'karte' ? CARD : STAY) })) : [];
      if (!waiting(state, seat)) return [];
      if (phase === 'fertig') return [{ id: 'weiter', label: L('Weiter', 'Continue'), tone: 'gold', pace: 0.2 }];
      if (phase === 'halten') {
        if (state.pot) return [{ id: 'halten', label: L(`Weiter mit ${state.pot}`, `Go on with ${state.pot}`), tone: 'gold', pace: 1.3 }, { id: 'abgeben', label: L('Bank abgeben', 'Pass the bank'), tone: 'blue', pace: 1.3 }];
        return [...banksFor(state, seat).map((n) => ({ id: `bank:${n}`, label: String(n), tone: 'gold', group: L('In die Bank', 'Into the bank'), pace: 1.2 })), { id: 'abgeben', label: L('Weitergeben', 'Pass it on'), tone: 'muted', quiet: true }];
      }
      if (phase === 'dagegen') {
        const most = Math.min(state.coins[seat], state.o.grenze || Infinity);
        return [
          ...(state.coins[seat] >= state.pot ? [{ id: 'banco', label: L(`Banco! ${state.pot}`, `Banco! ${state.pot}`), tone: 'gold', pace: 1.3 }] : []),
          ...chipsOf(state).filter((n) => n <= most && n < state.pot).map((n) => ({ id: `dagegen:${n}`, label: String(n), tone: 'blue', pace: 1.2 })), { id: 'passe', label: L('Passe', 'Pass'), tone: 'muted' },
        ];
      }
      if (phase !== 'setzen') return [];
      const bets = state.bets[seat]; const n = placed(state, seat); const old = kit.sum(Object.values(state.last[seat])); const out = [];
      for (const f of [...MAIN, ...sidesOf(state)]) {
        const move = bets[OTHER[f]]; const more = move || addable(state, seat, f); if (more < UNIT) continue;
        out.push({ id: `auf:${f}`, field: f, label: L(`${BETS[f].name.de}: ${more} setzen`, `${BETS[f].name.en}: stake ${more}`) });
      }
      for (const c of chipsOf(state)) if (c === UNIT || c <= state.coins[seat]) out.push({ id: `chip:${c}`, label: String(c), selected: state.chip[seat] === c, tone: 'paper', coin: c });
      if (n) out.push({ id: 'fertig', label: L(`Fertig: ${n}`, `Done: ${n}`), tone: 'gold', pace: 1.5 }, { id: 'leer', label: L('Zurücknehmen', 'Take back'), tone: 'muted', quiet: true, undo: true });
      else out.push(...(old && old <= state.coins[seat] ? [{ id: 'wieder', label: L(`Wie eben: ${old}`, `Same again: ${old}`), tone: 'gold', pace: 1.5 }] : []), { id: 'aussetzen', label: L('Aussetzen', 'Sit out'), tone: 'muted', quiet: true, pace: 1.5 });
      return out;
    },

    /* 5. Eine Aktion ausführen. state wird direkt geändert. */
    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':'); const few = state.coins.length < 5;
      const say = (de, en, sound) => ctx.emit({ type: 'say', seat, sound, text: L(de, en) });
      const ready = () => { state.wait = state.wait.filter((s) => s !== seat); return !state.wait.length; };
      /** Der Einsatz gilt: Die Münzen gehen aus dem Guthaben auf den Tisch, und alle sehen ihn. */
      const commit = () => {
        const bets = state.bets[seat]; const n = placed(state, seat); state.coins[seat] -= n;
        const main = MAIN.find((f) => OTHER[f] && bets[f]) || (bets.gleich && 'gleich'); const name = main && BETS[main].name;
        if (!n) say('Ich setze aus', 'I sit out', 'pass'); else if (main && few) say(`${bets[main]} auf ${main === 'gleich' ? 'Gleichstand' : name.de}`, `${bets[main]} on ${main === 'gleich' ? 'a tie' : name.en}`, 'stake'); else say(main ? name.de : String(n), main ? name.en : String(n), 'stake');
        if (!ready()) return;
        state.won = state.coins.map(() => ({})); state.delta = state.coins.map(() => 0); state.fresh = state.coins.map(() => 0); state.touch = state.coins.map(() => null); toDeal(state);
      };
      switch (verb) {
        case 'chip': state.chip[seat] = Number(arg); break;
        case 'auf': {
          const bets = state.bets[seat]; const from = OTHER[arg]; state.touch[seat] = arg;
          if (bets[from]) { bets[arg] = bets[from]; delete bets[from]; } else bets[arg] = (bets[arg] || 0) + addable(state, seat, arg);
          break;
        }
        case 'leer': state.bets[seat] = {}; state.touch[seat] = null; break;
        case 'wieder': state.bets[seat] = { ...state.last[seat] }; commit(); break;
        case 'fertig': case 'aussetzen': commit(); break;
        case 'mischen': sweep(state); state.stock = kit.shuffle(split(state.stock + state.out + state.burnt), ctx.rng).join(''); state.out = ''; state.burnt = ''; state.cut = 0; state.neu = !!state.o.schnitt && ['karte', 'eine'].includes(state.o.verbrennen); ctx.emit({ type: 'deal' }); toDeal(state); break;
        case 'brennen': {
          sweep(state); state.neu = false; const card = draw(state, ctx);
          if (state.o.verbrennen === 'eine') { state.burnt += card; state.phase = 'geben'; break; }
          state.brand = card; const n = worth(card) || 10; for (let k = 0; k < n; k++) state.burnt += draw(state, ctx);
          ctx.emit({ type: 'flip' }); state.phase = 'verbrannt'; break;
        }
        case 'weg': state.phase = 'geben'; break;
        case 'geben': deal(state, ctx); break;
        case 'decken': case 'umdrehen': flip(state, ctx); break;
        case 'ziehen': {
          const quick = state.o.aufdecken === 'sofort'; const s = state.side; (s ? state.banco : state.punto).push(draw(state, ctx)); state.open[s].push(quick);
          if (quick) { ctx.emit({ type: 'flip' }); judge(state); } else { ctx.emit({ type: 'sound', name: 'draw' }); state.phase = 'decken'; }
          break;
        }
        case 'abrechnen': if (chemin(state)) state.was = state.coins.map((_, s) => s === state.bank || state.put[s] > 0); settle(state, ctx); break;
        case 'weiter': if (ready()) state.phase = 'end'; break;

        /* Chemin de Fer */
        case 'bank': state.pot = Number(arg); state.coins[seat] -= state.pot; say(`Bank mit ${arg}`, `Bank of ${arg}`, 'stake'); state.phase = 'dagegen'; state.wait = order(state); if (!state.wait.length) cover(state, ctx); break;
        case 'halten': say('Weiter!', 'Go on!', 'announce'); state.phase = 'dagegen'; state.wait = order(state); if (!state.wait.length) cover(state, ctx); break;
        case 'abgeben':
          say('Die Bank wandert', 'The bank moves on', 'pass'); moveBank(state); state.passes += 1; state.loser = null;
          if (state.bank === HOUSE || state.passes >= state.coins.length) houseBank(state); else state.wait = [state.bank];
          break;
        case 'banco': case 'dagegen': case 'passe':
          state.said[seat] = verb === 'banco' ? 'banco' : Number(arg) || 0;
          if (verb === 'banco') say('Banco!', 'Banco!', 'double'); else if (verb === 'passe') say('Passe', 'Pass', 'pass'); else say(arg, arg, 'stake');
          if (ready()) cover(state, ctx);
          break;
        case 'keiner': sweep(state); state.delta = state.coins.map(() => 0); state.was = state.coins.map(() => false); moveBank(state); next(state, ctx); break;
        case 'punto': { const p = total(state.punto); decide(state, state.ponte === HOUSE && p === 5 && state.o.punto5 !== 'zieht' ? (ctx.rng() < 9 / 11 ? 'karte' : 'bleibt') : p <= 5 ? 'karte' : 'bleibt', ctx); break; }
        case 'karte': say('Karte!', 'Card!'); decide(state, verb, ctx); break;
        case 'bleibt': say('Ich bleibe', 'I stay', 'pass'); decide(state, verb, ctx); break;
        default: decide(state, bankMoves(state)[0], ctx);
      }
    },

    /* 6. Ist die Runde vorbei? Punkte sind gewonnene und verlorene Münzen. */
    result(state) {
      if (state.phase !== 'end') return null;
      const points = state.coins.map((c, i) => c - state.debt[i] - state.base[i]); const n = points.length;
      const top = Math.max(...points); const best = top > 0 ? points.map((_, i) => i).filter((i) => points[i] === top) : [];
      const winners = points.map((_, i) => i).filter((i) => points[i] > 0);   // wer im Plus ist, hat gewonnen
      const feats = points.map((p, i) => [...(state.feats?.[i] || []), ...(p * 4 >= state.start ? ['plus'] : [])]);
      const names = best.map((s) => `{s${s}}`).join(', '); const lost = coins(-top); const [p, b, g] = state.tally;
      const title = n === 1
        ? top > 0 ? L(`${coins(top).de} mehr als vorher`, `${coins(top).en} more than before`) : top < 0 ? L(`Diesmal ${lost.de} weniger`, `${lost.en} down this time`) : L('Genau auf null', 'Exactly even')
        : winners.length ? L(`${names} vorn mit +${top}`, `${names} ahead with +${top}`) : top < 0 ? L('Heute gewinnt nur das Haus', 'Only the house wins today') : L('Niemand hat etwas gewonnen', 'Nobody won anything');
      const lines = [{ label: L('Gespielte Coups', 'Coups played'), value: String(state.coups) }, { label: L('Punto, Banco, Gleichstand', 'Punto, Banco, tie'), value: `${p} / ${b} / ${g}` }];
      if (state.best.seat !== null) lines.push({ label: n === 1 ? L('Bester Coup', 'Best coup') : L(`Bester Coup: {s${state.best.seat}}`, `Best coup: {s${state.best.seat}}`), value: `+${state.best.n}` });
      if (state.house) lines.push({ label: L('Ergebnis des Hauses', 'Result of the house'), value: signed(state.house) });
      state.debt.forEach((d, i) => { if (d > state.lent[i]) lines.push({ label: n === 1 ? L('Nachschub, zählt als Minus', 'Top-up, counts as a loss') : L(`{s${i}}: Nachschub, zählt als Minus`, `{s${i}}: top-up, counts as a loss`), value: `−${d - state.lent[i]}` }); });
      return {
        points, winners, aside: points.map((_, i) => i).filter((i) => points[i] === 0), title, lines, ...(feats.some((f) => f.length) ? { feats } : {}),
        ...(n === 1 ? { total: signed(top), totalSeat: 0 } : best.length === 1 ? { total: `+${top}`, totalSeat: best[0] } : {}),
        carry: {
          coins: state.coins.slice(), debt: state.debt.slice(), last: state.last, chip: state.chip, streak: state.streak, trail: state.trail, style: state.style, cut: state.cut,
          out: split(state.out + state.punto.join('') + state.banco.join('')).sort().join(''), ...(chemin(state) ? { bank: state.bank } : {}),
        },
      };
    },

    /* 7. Was sieht dieser Sitz? Verdeckte Karten kennt beim Chemin de Fer nur, wer sie spielt, sonst niemand. */
    view(state, seat) {
      const { phase } = state; const bank = chemin(state); const done = over(state);
      const seen = (s, k) => state.open[s][k] || (bank && seat >= 0 && seat === (s ? state.bank : state.ponte) && !done);
      const zones = state.brand && phase === 'verbrannt' ? [{ id: 'brand', kind: 'row', big: true, label: L('Erste Karte', 'First card'), cards: [show(state.brand)] }] : [state.punto, state.banco].map((h, s) => {
        const some = h.filter((_, k) => seen(s, k)); const name = SIDES[s];
        return { id: s ? 'banco' : 'punto', kind: 'row', big: true, keep: true, room: 3, step: 0.52, label: some.length ? L(`${name.de}: ${total(some)}`, `${name.en}: ${total(some)}`) : name, cards: h.map((c, k) => (seen(s, k) ? show(c) : { id: `?${s ? 'b' : 'p'}${k}`, face: null })) };
      });
      const facts = [];
      if (bank && phase !== 'end' && phase !== 'fertig') facts.push(state.bank === HOUSE ? { label: L('Bank', 'Bank'), value: L('Haus', 'House') } : { label: L('Bank', 'Bank'), seat: state.bank });
      else if (seat >= 0 && state.debt[seat]) facts.push({ label: L('Nachschub', 'Top-up'), value: `−${state.debt[seat]}` });
      const sums = [state.punto, state.banco].map((h, s) => h.filter((_, k) => seen(s, k)));
      return {
        phase, dealer: null, round: state.rounds > 1 ? L(`Runde ${state.round} von ${state.rounds}, Coup ${state.coup} von ${state.coups}`, `Round ${state.round} of ${state.rounds}, coup ${state.coup} of ${state.coups}`) : L(`Coup ${state.coup} von ${state.coups}`, `Coup ${state.coup} of ${state.coups}`),
        prompt: promptFor(state, seat), tip: tipFor(state, seat), zones, facts, beads: beads(state),
        ...(state.punto.length ? { score: { left: sums[0].length ? total(sums[0]) : '?', op: ':', right: sums[1].length ? total(sums[1]) : '?', leftLabel: SIDES[0], rightLabel: SIDES[1] } } : {}),
        ...(bank ? (state.pot && phase !== 'fertig' && phase !== 'end' ? { pot: state.pot } : {}) : { fields: layout(state, seat) }),
        seats: state.coins.map((c, i) => ({
          cards: 0, coins: i === seat || !waiting(state, i) ? free(state, i) : c, badges: badgesFor(state, i, seat),
          ...(bank && state.put[i] && !done ? { bet: state.put[i] } : {}),
        })),
      };
    },

    /*
     * 8. Für die KI: alles neu mischen, was dieser Sitz nicht kennt, also Schlitten, verbrannte und verdeckte Karten.
     *    Beim Chemin de Fer weiß man mehr: Acht und neun wären schon gezeigt, und Punto hat sich mit seinem Zug verraten.
     */
    determinize(state, seat, rng) {
      const s = kit.clone(state); const hands = [s.punto, s.banco]; const bank = chemin(s); const mine = (h) => bank && !over(s) && seat >= 0 && seat === (h ? s.bank : s.ponte);
      const hidden = [0, 1].map((h) => (mine(h) ? [] : s.open[h].map((x, k) => (x ? -1 : k)).filter((k) => k >= 0)));
      const pool = kit.shuffle([...split(s.stock + s.burnt), ...hidden.flatMap((list, h) => list.map((k) => hands[h][k]))], rng);
      const choosing = ['wahlP', 'wahlB'].includes(s.phase); let at = 0;
      hidden.forEach((list, h) => {
        if (!list.length) return;
        const pick = (n) => Math.floor(rng() * n); const fits = (sum) => { if (!choosing) return true; if (sum > 7) return false; if (h || s.phase === 'wahlP' || s.o.punto5 === 'frei') return true; return s.stood ? sum > (s.o.punto5 === 'wahl' ? 4 : 5) : sum <= 5; };
        for (let i = 0; i < 400; i++) { const a = at + pick(pool.length - at); [pool[at], pool[a]] = [pool[a], pool[at]]; if (list.length > 1) { const b = at + 1 + pick(pool.length - at - 1); [pool[at + 1], pool[b]] = [pool[b], pool[at + 1]]; } if (fits(total([pool[at], pool[at + 1]]))) break; }
        for (const k of list) { hands[h][k] = pool[at]; at += 1; }
      });
      const rest = pool.slice(at); s.burnt = rest.splice(0, left(s.burnt)).join(''); s.stock = rest.join('');
      return s;
    },

    /* 9. Begründet den Tipp-Knopf in einem halben Satz. */
    explain(state, seat, actionId) {
      const [verb, arg] = actionId.split(':');
      if (verb === 'auf') {
        const c = costOf(state, arg); const n = Math.max(1, Math.round(Math.abs(c)));
        if (c < 0) return L('ohne Provision bist du hier sogar im Vorteil', 'without commission you even have the edge here');
        if (OTHER[arg]) return L(`das kostet im Schnitt nur etwa ${n} von 100 Münzen, weniger geht nicht`, `on average this costs only about ${n} in 100 coins, the least you can get`);
        return L('im Schlitten liegen dafür gerade besonders günstige Karten', 'the cards left in the shoe suit this bet right now');
      }
      if (verb === 'chip') return L('kleine Einsätze halten länger', 'small stakes last longer');
      if (verb === 'fertig' || verb === 'wieder') return L('mehr zu setzen macht die Chancen nicht besser', 'staking more does not improve your chances');
      if (verb === 'aussetzen') return L('wer nicht setzt, verliert auch nichts', 'no stake, no loss');
      if (verb === 'bank' || verb === 'halten') return L('die Bank gewinnt etwas öfter, aber setz nicht alles auf eine Serie', 'the bank wins slightly more often, but do not bet everything on a streak');
      if (verb === 'abgeben') return L('so sicherst du, was in der Bank liegt', 'this way you keep what is in the bank');
      if (verb === 'banco') return L('die Bank ist klein genug, um allein dagegen zu halten', 'the bank is small enough to take on alone');
      if (verb === 'dagegen') return L('ein kleiner Einsatz reicht, denn die Bank gewinnt etwas öfter', 'a small stake will do, as the bank wins slightly more often');
      if (verb === 'passe') return L('die Bank gewinnt etwas öfter', 'the bank wins slightly more often');
      if (verb !== 'karte' && verb !== 'bleibt') return null;
      if (state.phase === 'wahlP') { const p = total(state.punto); return p === 5 ? L('mit 5 mal ziehen, mal bleiben, dann kann die Bank nichts ablesen', 'mix it up with 5, so the bank learns nothing') : p < 5 ? L(`mit ${p} gewinnst du ohne dritte Karte selten`, `${p} rarely wins without a third card`) : L(`${p} wird mit einer dritten Karte meistens schlechter`, `a third card usually makes ${p} worse`); }
      const b = total(state.banco); const t = thirdOf(state); const seen = t === null ? L('Punto ist stehen geblieben und hat wohl 6 oder 7', 'Punto stayed and probably has 6 or 7') : L(`Puntos dritte Karte zählt ${t}`, `Punto’s third card counts ${t}`);
      return verb === 'karte' ? L(`${seen.de}, da ist ${b} zu wenig`, `${seen.en}, so ${b} is too little`) : L(`${seen.de}, da reicht ${b} oft genug`, `${seen.en}, so ${b} is often enough`);
    },

    /* Für die Prüfung der Quoten: Gewinn oder Verlust einer Wette bei gegebenem Ausgang. */
    odds: { bets: BETS, bankDraws, outcomeOf },
  };
};
