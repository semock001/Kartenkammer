/*
 * Schlafmütze (Pig, Löffeln): Karten nach links geben, bis jemand vier gleiche hat. Dann Finger an die Nase.
 *
 * Zwei Arten zu geben:
 *   ohne Ziehstapel   Alle legen gleichzeitig eine Karte in die Mitte (state.gab), und sobald die letzte liegt, wandern alle weiter.
 *   mit Ziehstapel    Der Erste zieht vom Stapel und gibt weiter, jeder nimmt aus seinem Eingang (state.eingang), der Letzte wirft ab.
 *                     Hier wartet niemand auf den ganzen Tisch.
 *
 * state.oben sind die Sitze, die schon das Zeichen machen, in der Reihenfolge, in der sie es gemerkt haben.
 * Echtzeit: Alle dürfen jederzeit handeln. Wie schnell die KI ist, steht in live().
 */
export default (kit) => {
  const { rank, clone } = kit;
  const ORDER = '23456789TJQKA';
  const MAX = 90;                    // Notbremse: nach so vielen Runden Karten ohne Vierling verliert niemand
  const FULL = 8;                    // so viele Karten dürfen sich vor einem Nachbarn stapeln
  const WORT = { 3: { de: 'SAU', en: 'PIG' }, 4: { de: 'ESEL', en: 'MULE' }, 6: { de: 'LÖFFEL', en: 'SPOONS' }, 11: { de: 'SCHLAFMÜTZE', en: 'SLEEPYHEADS' } };
  /* tun: Knopf, kurz: Schild, finte: Schild beim Antäuschen */
  const ZEICHEN = {
    nase: { tun: { de: 'Finger an die Nase', en: 'Finger on your nose' }, kurz: { de: 'Nase', en: 'Nose' }, finte: { de: 'Ohr', en: 'Ear' } },
    loeffel: { tun: { de: 'Löffel greifen', en: 'Grab a spoon' }, kurz: { de: 'Löffel', en: 'Spoon' }, finte: { de: 'zuckt', en: 'twitch' } },
    zunge: { tun: { de: 'Zunge raus', en: 'Tongue out' }, kurz: { de: 'Zunge', en: 'Tongue' }, finte: { de: 'grinst', en: 'grin' } },
    hand: { tun: { de: 'Hand auf den Tisch', en: 'Hand on the table' }, kurz: { de: 'Hand', en: 'Hand' }, finte: { de: 'winkt', en: 'wave' } },
  };
  /** Bedenkzeiten der KI in Millisekunden, je Stärke. Der Faktor gehört zur Hausregel „Tempo der Gegner“. */
  const TEMPO = { ruhig: 1.8, normal: 1, flott: 0.7, blitz: 0.48 };
  const GEBEN = [1700, 1150, 800, 620]; const MERKEN = [2500, 1650, 1050, 780]; const SELBST = [1500, 950, 650, 500];   // Stufe 4: hellwach, aber ein Mensch
  const SICHT = { leise: 1.3, leuchten: 1, rufen: 0.85 };                    // ein stilles Zeichen sieht auch die KI später
  const LEICHTGLAEUBIG = [0.45, 0.2, 0.06, 0.02];

  const isJoker = (c) => c[0] === 'X';
  const at = (c) => ORDER.indexOf(rank(c));

  /* ---------------------------------------------------------------- */
  /* Was zählt als voll?                                               */
  /* ---------------------------------------------------------------- */
  /** Die größte Sammlung im Blatt: Karten, die zusammengehören, Joker inbegriffen. need: so viele braucht man. */
  function best(cards, need, folge) {
    const jokers = cards.filter(isJoker); const real = cards.filter((c) => !isJoker(c)); let top = [];
    if (folge) {
      for (let from = -1; from <= 13 - need; from++) {                        // -1: Das Ass steht auch vor der Zwei
        const run = []; for (let k = 0; k < need; k++) { const i = from + k < 0 ? 12 : from + k; const c = real.find((x) => at(x) === i); if (c) run.push(c); }
        if (run.length > top.length) top = run;
      }
    } else for (const r of new Set(real.map(rank))) { const same = real.filter((c) => rank(c) === r); if (same.length > top.length) top = same; }
    return [...top, ...jokers].slice(0, need);
  }
  const voll = (state, seat) => best(state.hands[seat], state.karten, state.folge).length >= state.karten;

  /* ---------------------------------------------------------------- */
  /* Wer gibt wem?                                                     */
  /* ---------------------------------------------------------------- */
  const inGame = (state, seat) => !state.raus.includes(seat);
  const seats = (state) => state.hands.map((_, i) => i).filter((i) => inGame(state, i));
  function step(state, seat, dir) { const n = state.hands.length; let s = seat; do s = (s + dir + n) % n; while (!inGame(state, s)); return s; }
  const target = (state, seat) => step(state, seat, state.richtung);
  const source = (state, seat) => step(state, seat, -state.richtung);
  const isUp = (state, seat) => state.oben.includes(seat);
  /** Darf der Sitz gerade eine Karte geben? */
  function canGive(state, seat) {
    if (isUp(state, seat) || !inGame(state, seat)) return false;
    if (!state.ziehen) return state.gab[seat] === null;
    return state.hands[seat].length > state.karten && (seat === state.letzter || state.eingang[target(state, seat)].length < FULL);
  }

  /** Der Erste zieht vom Stapel, alle anderen nehmen aus ihrem Eingang. */
  function take(state, seat, ctx) {
    if (state.hands[seat].length > state.karten) return;
    if (seat === state.erster && !state.stapel.length) { state.stapel = kit.shuffle(state.ablage, ctx.rng); state.ablage = []; }
    const card = seat === state.erster ? state.stapel.pop() : state.eingang[seat].shift();
    if (card) { state.hands[seat].splice(state.luecke[seat], 0, card); state.neu[seat] = card; }
  }

  function give(state, seat, card, ctx) {
    const hand = state.hands[seat]; const i = hand.indexOf(card); hand.splice(i, 1);
    state.luecke[seat] = i; state.runde[seat] += 1; if (state.finte?.seat === seat) state.finte = null;
    if (state.ziehen) {
      const to = target(state, seat); state.neu[seat] = null; state.gave[seat].push(rank(card));
      if (seat === state.letzter) { state.ablage.push(card); take(state, state.erster, ctx); } else { state.eingang[to].push(card); take(state, to, ctx); }
      take(state, seat, ctx); if (state.runde[seat] >= MAX) finish(state, []);
      return;
    }
    state.gab[seat] = card;
    const all = seats(state); if (all.some((s) => state.gab[s] === null)) return;
    for (const s of all) { const to = target(state, s); state.hands[to].splice(state.luecke[to], 0, state.gab[s]); state.neu[to] = state.gab[s]; state.bekam[to].push(rank(state.gab[s])); }
    for (const s of all) state.gave[s].push(rank(state.gab[s]));
    state.gab = state.gab.map(() => null); if (state.runde[seat] >= MAX) finish(state, []);
  }

  /* ---------------------------------------------------------------- */
  /* Das Zeichen                                                       */
  /* ---------------------------------------------------------------- */
  function signal(state, seat, ctx) {
    const z = ZEICHEN[state.art];
    if (!state.oben.length && !voll(state, seat)) {                           // Fehlalarm
      state.fehler[seat] += 1; const tricked = state.finte && state.finte.seat !== seat ? state.finte.seat : null;
      ctx.emit({ type: 'say', seat, sound: 'bust', text: tricked === null ? { de: 'Fehlalarm!', en: 'False alarm!' } : { de: 'Reingefallen!', en: 'Fooled!' } });
      if (tricked !== null) { state.gefoppt[tricked] += 1; state.finte = null; }
      if (state.fehlgriff === 'punkt') ctx.emit({ type: 'bonus', seat, sound: 'pass', text: { de: 'Strafpunkt', en: 'penalty point' } });
      if (state.fehlgriff === 'runde') { state.grund = 'fehler'; finish(state, [seat]); } else if (kit.sum(state.fehler) >= 40) finish(state, []);
      return;
    }
    state.oben.push(seat); state.zeit.push(ctx.now || 0); state.lag = ctx.lag || 0; state.finte = null;
    const all = seats(state);
    if (state.oben.length === 1 && state.sicht === 'rufen') ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: `${z.kurz.de}!`, en: `${z.kurz.en}!` } });
    const lost = Math.min(state.verlierer, all.length - 1); if (all.length - state.oben.length > lost) return;
    const last = all.filter((s) => !isUp(state, s)); for (const s of last) ctx.emit({ type: 'say', seat: s, sound: 'lose', text: { de: 'Zu spät!', en: 'Too late!' } });
    state.grund = 'zuletzt'; finish(state, last);
  }
  function finish(state, last) { state.phase = 'ende'; state.schlaf = last; }

  /* ---------------------------------------------------------------- */
  /* Punkte und Buchstaben                                             */
  /* ---------------------------------------------------------------- */
  /** Strafpunkte bisher, mit denen dieser Runde. */
  const strikes = (state, seat) => state.vorher[seat] + (state.fehlgriff === 'punkt' ? state.fehler[seat] : 0) + (state.schlaf.includes(seat) ? 1 : 0);
  /** Die Buchstaben, die jemand schon hat: „E S“. */
  function letters(state, seat, lang) { const w = WORT[state.ziel]; return w ? w[lang].slice(0, strikes(state, seat)).split('').join(' ') : ''; }
  const isOut = (state, seat) => state.scheidet && strikes(state, seat) >= state.ziel;

  function prompt(state, seat) {
    const z = ZEICHEN[state.art]; const n = state.karten;
    const what = state.folge ? { de: n === 4 ? 'vier in Folge' : 'drei in Folge', en: n === 4 ? 'four in a row' : 'three in a row' } : { de: n === 4 ? 'vier gleiche' : 'drei gleiche', en: n === 4 ? 'four of a kind' : 'three of a kind' };
    if (state.phase === 'ende') return { de: 'Runde vorbei', en: 'Round over' };
    if (seat < 0) return { de: `Alle sammeln ${what.de}`, en: `Everyone is after ${what.en}` };
    if (!inGame(state, seat)) return { de: 'Du bist raus. Die anderen spielen weiter.', en: 'You are out. The others play on.' };
    if (isUp(state, seat)) return { de: 'Geschafft! Wer schläft noch?', en: 'Safe! Who is still asleep?' };
    if (voll(state, seat)) return { de: `${up(what.de)}: ${z.tun.de}!`, en: `${up(what.en)}: ${z.tun.en.toLowerCase()}!` };
    if (state.oben.length && state.sicht !== 'leise') return { de: `Schnell: ${z.tun.de}!`, en: `Quick: ${z.tun.en.toLowerCase()}!` };
    if (canGive(state, seat)) return state.richtung > 0 ? { de: 'Gib eine Karte nach links weiter', en: 'Pass a card to your left' } : { de: 'Gib eine Karte nach rechts weiter', en: 'Pass a card to your right' };
    if (state.ziehen && state.hands[seat].length > n) return { de: 'Dein Nachbar kommt nicht nach', en: 'Your neighbour cannot keep up' };
    return state.ziehen ? { de: 'Gleich kommt die nächste Karte', en: 'The next card is on its way' } : { de: 'Gleich wandern alle Karten weiter', en: 'All cards are about to move on' };
  }

  const up = (text) => text[0].toUpperCase() + text.slice(1);
  const secs = (ms) => { const t = (Math.max(0, ms) / 1000).toFixed(1); return { de: `${t.replace('.', ',')} s`, en: `${t} s` }; };

  return {
    best, ZEICHEN, TEMPO, LEICHTGLAEUBIG,

    setup(ctx) {
      const o = ctx.options; const n = ctx.players; const karten = o.karten; const folge = o.sammeln === 'folge'; const ziel = ctx.goal || 0; const scheidet = ziel === 1 || (ziel > 1 && o.ausscheiden);
      const vorher = ctx.totals.map((p) => 0 - p); const raus = vorher.map((p, i) => i).filter((i) => scheidet && vorher[i] >= ziel); const alive = vorher.map((_, i) => i).filter((i) => !raus.includes(i));
      const pick = (at0) => { let s = at0; while (raus.includes(s)) s = (s + 1) % n; return s; };
      let cards;
      if (o.ziehen) cards = kit.buildDeck({ ...ctx.manifest.deck, jokers: o.joker });
      else {
        // Je Person ein Vierling. Für Folgen liegen die Werte nebeneinander, und es braucht mindestens so viele Werte wie Karten.
        const values = folge ? Math.max(alive.length, karten) : alive.length; const suits = kit.SUITS.slice(0, folge ? alive.length * karten / values : karten);
        const ranks = ORDER.slice(-values).split(''); cards = ranks.flatMap((r) => suits.map((s) => `${s}${r}.0`));
        for (let j = 1; j <= o.joker; j++) cards[(j - 1) * suits.length] = `X${j}.0`;                // jeder Joker ersetzt eine Karte eines anderen Werts
      }
      const deck = kit.shuffle(cards, ctx.rng); const hands = Array.from({ length: n }, () => []);
      for (let k = 0; k < karten; k++) for (const s of alive) hands[s].push(deck.shift());
      const richtung = o.richtung === 'rechts' || (o.richtung === 'wechsel' && ctx.round % 2 === 0) ? -1 : 1;
      const state = {
        phase: 'play', nr: ctx.round, art: o.art, karten, folge, ziehen: !!o.ziehen, richtung, fehlgriff: o.fehlgriff, sicht: o.zeichen, tempo: o.tempo, verlierer: o.verlierer, taeuschen: !!o.taeuschen, ziel, scheidet,
        hands, raus, vorher, gab: hands.map(() => null), eingang: hands.map(() => []), stapel: o.ziehen ? deck : [], ablage: [], neu: hands.map(() => null), luecke: hands.map(() => karten - 1),
        runde: hands.map(() => 0), gave: hands.map(() => []), bekam: hands.map(() => []), oben: [], zeit: [], lag: 0, schlaf: [], grund: null, fehler: hands.map(() => 0),
        finte: null, finten: 0, impuls: hands.map(() => 1), gefoppt: hands.map(() => 0), erster: null, letzter: null,
        zuvor: ctx.round > 1 ? ctx.carry?.zuerst ?? null : null, schluss: !ziel && ctx.round === ctx.rounds,
      };
      if (o.ziehen) { state.erster = pick(ctx.dealer); state.letzter = source(state, state.erster); take(state, state.erster, ctx); }
      ctx.emit({ type: 'deal' });
      return state;
    },

    /** Bei einem stillen Zeichen sind alle immer dran. Sonst verriete der Tisch, dass etwas passiert ist. */
    turn(state) {
      if (state.phase === 'ende') return null;
      return seats(state).filter((s) => !isUp(state, s) && (state.sicht === 'leise' || state.oben.length || canGive(state, s) || voll(state, s)));
    },

    legal(state, seat) {
      if (state.phase === 'ende' || !inGame(state, seat) || isUp(state, seat)) return [];
      const z = ZEICHEN[state.art]; const bright = voll(state, seat) || (state.oben.length && state.sicht !== 'leise');
      const out = canGive(state, seat) ? state.hands[seat].map((c) => ({ id: `gib:${c}`, card: c })) : [];
      out.push({ id: 'zeichen', label: z.tun, tone: bright ? 'gold' : 'muted', big: true, key: ' ' });
      if (state.taeuschen && !state.oben.length && !state.finte && state.finten < 3 * state.hands.length) out.push({ id: 'finte', label: { de: 'Antäuschen', en: 'Bluff' }, tone: 'muted', quiet: true });
      return out;
    },

    live(state, seat, level) {
      if (state.phase === 'ende') return null;
      const f = TEMPO[state.tempo]; const l = level - 1; const s = inGame(state, seat) && !isUp(state, seat);
      if (s && state.oben.length) return { key: 'nach', wait: MERKEN[l] * f * SICHT[state.sicht] };
      if (s && voll(state, seat)) return { key: 'voll', wait: SELBST[l] * f };
      if (s && state.finte && state.finte.seat !== seat && state.impuls[seat] < LEICHTGLAEUBIG[l]) return { key: `finte${state.finten}`, wait: MERKEN[l] * f * 0.8 };
      if (s && canGive(state, seat)) return { key: `gib${state.runde[seat]}`, wait: GEBEN[l] * f * (state.eingang[seat].length > 1 ? 0.6 : 1) };   // staut es sich, beeilt sie sich
      return { key: 'warten', wait: 1e6 };                                     // gerade nichts zu tun
    },

    apply(state, seat, id, ctx) {
      if (id === 'zeichen') { signal(state, seat, ctx); return; }
      if (id === 'finte') { state.finten += 1; state.finte = { seat }; state.impuls = state.impuls.map(() => Math.round(ctx.rng() * 1000) / 1000); return; }
      give(state, seat, id.slice(4), ctx);
    },

    explain(state, seat, id) {
      const hand = state.hands[seat];
      if (id === 'zeichen') return voll(state, seat) ? { de: 'du hast alles zusammen', en: 'your set is complete' } : state.oben.length ? { de: 'jemand hat schon das Zeichen gemacht', en: 'someone has already given the sign' } : null;
      if (!id.startsWith('gib:')) return null;
      const keep = best(hand, state.karten, state.folge); const c = id.slice(4); if (keep.includes(c)) return { de: 'eine davon muss weg, und die anderen helfen dir mehr', en: 'one has to go, and the others help you more' };
      if (keep.length < 2) return { de: 'noch passt nichts zusammen, da ist jede gleich gut', en: 'nothing matches yet, so any card will do' };
      return { de: 'die gehört nicht zu dem, was du sammelst', en: 'it is not part of what you are collecting' };
    },

    view(state, seat) {
      const over = state.phase === 'ende'; const z = ZEICHEN[state.art]; const mine = seat >= 0 && inGame(state, seat);
      const zones = [];
      state.hands.forEach((hand, i) => {
        const group = i === seat || over ? best(hand, state.karten, state.folge) : []; const own = i === seat && !over;
        zones.push({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat || over ? hand.map((c) => kit.show(c, { by: own && state.neu[i] === c ? source(state, i) : undefined, ...(group.length > 1 && group.includes(c) ? { set: 1 } : {}) })).map((c) => { if (c.by === undefined) delete c.by; return c; }) : kit.hide(hand.length, `h${i}-`) });
      });
      if (state.ziehen) {
        zones.push({ id: 'stapel', kind: 'stack', label: { de: 'Ziehstapel', en: 'Stock' }, count: state.stapel.length, keep: true, cards: kit.hide(Math.min(1, state.stapel.length), 'st') });
        zones.push({ id: 'ablage', kind: 'stack', label: { de: 'Weggelegt', en: 'Discards' }, count: state.ablage.length, keep: true, cards: kit.hide(Math.min(1, state.ablage.length), 'ab') });
        if (mine && state.eingang[seat].length) zones.push({ id: 'eingang', kind: 'stack', owner: seat, count: state.eingang[seat].length, cards: kit.hide(1, 'e') });
      } else zones.push({ id: 'mitte', kind: 'trick', cards: state.gab.map((c, i) => (c === null ? null : i === seat ? kit.show(c, { by: i }) : { id: `?g${i}`, face: null, by: i })).filter(Boolean) });
      const spoons = seats(state).length - Math.min(state.verlierer, seats(state).length - 1);
      const badges = (i) => {
        const out = [];
        if (!inGame(state, i)) return [{ text: { de: 'raus', en: 'out' }, tone: 'muted' }];
        if (over && state.schlaf.includes(i)) out.push({ text: { de: 'schläft', en: 'asleep' }, tone: 'red' }); else if (isUp(state, i)) out.push({ text: z.kurz, tone: 'gold' }); else if (state.finte?.seat === i) out.push({ text: z.finte, tone: 'blue' });
        if (WORT[state.ziel] && strikes(state, i)) out.push({ text: { de: letters(state, i, 'de'), en: letters(state, i, 'en') }, tone: 'red' });
        return out;
      };
      const facts = []; const word = WORT[state.ziel];
      if (word) facts.push({ label: { de: 'Wort', en: 'Word' }, value: { de: word.de, en: word.en } });
      if (state.art === 'loeffel') facts.push({ label: { de: 'Löffel', en: 'Spoons' }, value: { de: `${spoons - state.oben.length} von ${spoons}`, en: `${spoons - state.oben.length} of ${spoons}` } });
      if (state.sicht === 'leise' && state.art === 'loeffel' && !over && !(mine && isUp(state, seat))) facts.pop();   // sonst verriete die Zahl das stille Zeichen
      const same = state.karten === 4 ? { de: 'vier gleiche Karten', en: 'four cards of the same rank' } : { de: 'drei gleiche Karten', en: 'three cards of the same rank' }; const run = { de: `${state.karten === 4 ? 'vier' : 'drei'} Karten in Folge`, en: `${state.karten === 4 ? 'four' : 'three'} cards in a row` }; const aim = state.folge ? run : same;
      return {
        phase: state.phase, prompt: prompt(state, seat), dealer: state.ziehen ? undefined : null,
        tip: !mine || over || state.nr > 1 ? null : { de: `Sammle ${aim.de}. Sieh dabei zu den anderen: Trägt jemand das Schild „${z.kurz.de}“, drück sofort den großen Knopf.`, en: `Collect ${aim.en}. Keep an eye on the others: when someone shows the sign “${z.kurz.en}”, hit the big button at once.` },
        seats: state.hands.map((h, i) => ({ cards: h.length, badges: badges(i), ...(inGame(state, i) ? {} : { idle: 'over' }) })),
        zones, ...(facts.length ? { facts } : {}), ...(seat >= 0 && !inGame(state, seat) && !over ? { idle: 'over' } : {}),
        ...(mine ? { merk: { gab: state.gave[seat], bekam: state.bekam[seat], impuls: state.finte && state.finte.seat !== seat ? state.impuls[seat] : 1 } } : {}),   // was dieser Sitz selbst gesehen hat, für die KI
      };
    },

    result(state) {
      if (state.phase !== 'ende') return null;
      const lost = state.schlaf; const points = state.vorher.map((v, i) => v - strikes(state, i)); const lines = []; const all = seats(state);
      state.oben.forEach((s, k) => { const ms = state.zeit[k] - state.zeit[0] - (k ? state.lag : 0); lines.push({ label: { de: `${k + 1}. {s${s}}`, en: `${k + 1}. {s${s}}` }, value: !k ? (state.folge ? { de: 'Folge', en: 'Run' } : { de: state.karten === 4 ? 'Vierling' : 'Drilling', en: state.karten === 4 ? 'Four of a kind' : 'Three of a kind' }) : ms > 0 && ms < 20000 ? { de: `nach ${secs(ms).de}`, en: `after ${secs(ms).en}` } : { de: 'rechtzeitig', en: 'in time' } }); });
      if (state.grund === 'zuletzt') for (const s of lost) lines.push({ label: `{s${s}}`, value: { de: 'zu spät', en: 'too late' } });
      if (state.fehlgriff === 'punkt') state.fehler.forEach((f, s) => { if (f) lines.push({ label: { de: `{s${s}}: ${f === 1 ? 'ein Fehlalarm' : `${f} Fehlalarme`}`, en: `{s${s}}: ${f === 1 ? 'one false alarm' : `${f} false alarms`}` }, value: `+${f}` }); });
      const notes = []; if (WORT[state.ziel]) for (const s of all) if (points[s]) notes.push({ de: `{s${s}}: jetzt ${letters(state, s, 'de')}${strikes(state, s) >= state.ziel ? ', das Wort ist voll' : ''}`, en: `{s${s}}: now ${letters(state, s, 'en')}${strikes(state, s) >= state.ziel ? ', the word is complete' : ''}` });
      if (state.scheidet) for (const s of all) if (isOut(state, s)) notes.push({ de: `Ausgeschieden: {s${s}}`, en: `Out of the game: {s${s}}` });
      const names = (lang) => lost.map((s) => `{s${s}}`).join(lang === 'de' ? ' und ' : ' and ');
      const title = !lost.length ? { de: 'Kein Vierling weit und breit, neue Karten', en: 'No set in sight, new cards' } : state.grund === 'fehler' ? { de: `Fehlalarm von ${names('de')}`, en: `False alarm by ${names('en')}` } : lost.length > 1 ? { de: `Geschlafen: ${names('de')}`, en: `Asleep: ${names('en')}` } : { de: `Schlafmütze: ${names('de')}`, en: `Sleepyhead: ${names('en')}` };
      // Ende der Partie: bei fester Rundenzahl entscheidet der Tisch, sonst zählt das volle Wort
      let ends = {}; if (state.ziel) { const left = all.filter((s) => !isOut(state, s)); ends = { matchOver: state.scheidet ? left.length < 2 : all.some((s) => strikes(state, s) >= state.ziel) }; }
      const feats = state.hands.map((_, s) => { const k = state.oben.indexOf(s); const ms = state.zeit[k] - state.zeit[0] - state.lag; return [...(k === 0 ? ['vierling'] : []), ...(k > 0 && ms > 0 && ms <= 500 ? ['flink'] : []), ...(state.gefoppt[s] ? ['finte'] : []), ...(k === 0 && state.zuvor === s ? ['zweimal'] : []), ...(state.schluss && state.nr >= 5 && !strikes(state, s) ? ['wach'] : [])]; });
      return {
        points: points.map((p) => p || 0), winners: lost.length ? all.filter((s) => !lost.includes(s)) : all, aside: state.raus.slice(), title, lines, ...(feats.some((f) => f.length) ? { feats } : {}), ...(notes.length ? { notes } : {}), ...ends, carry: { zuerst: state.oben[0] ?? null },
        heads: state.hands.map((_, s) => (!inGame(state, s) ? { de: 'Du siehst zu', en: 'You are watching' } : !lost.length ? { de: 'Niemand verliert', en: 'Nobody loses' } : lost.includes(s) ? (state.grund === 'fehler' ? { de: 'Fehlalarm!', en: 'False alarm!' } : { de: 'Du bist die Schlafmütze', en: 'You are the sleepyhead' }) : state.oben[0] === s ? { de: 'Du warst zuerst da!', en: 'You were first!' } : state.grund === 'fehler' ? { de: 'Glück gehabt', en: 'Lucky you' } : { de: 'Rechtzeitig aufgewacht', en: 'Awake in time' })),
      };
    },

    /** Fremde Blätter, Eingänge und Stapel neu mischen. Bekannt bleibt, was der Sitz selbst gerade weitergegeben hat. */
    determinize(state, seat, rng) {
      const s = clone(state); if (s.phase === 'ende' || seat < 0) return s;
      const fixed = new Set(); if (s.oben.length) s.hands[s.oben[0]].forEach((c) => fixed.add(c));    // Der Vierling steht fest, zu entscheiden gibt es dann nichts mehr
      const next = inGame(s, seat) ? target(s, seat) : null;
      if (next !== null && !s.ziehen && s.gab[next] === null && s.neu[next] && s.runde[seat] > 0) fixed.add(s.neu[next]);
      const lists = [...s.hands.filter((_, i) => i !== seat), ...s.eingang, s.stapel, s.ablage]; const loose = [];
      for (const l of lists) for (const c of l) if (!fixed.has(c)) loose.push(c);
      s.gab.forEach((c, i) => { if (c !== null && i !== seat) loose.push(c); });
      const mixed = kit.shuffle(loose, rng); const swap = (c) => (fixed.has(c) ? c : mixed.pop());
      const before = s.neu.slice(); for (const l of lists) for (let i = 0; i < l.length; i++) l[i] = swap(l[i]);
      s.gab = s.gab.map((c, i) => (c === null || i === seat ? c : mixed.pop()));
      s.neu = before.map((c, i) => (i === seat || !c || fixed.has(c) ? c : s.hands[i][0] || null)); s.gave = s.gave.map((g, i) => (i === seat ? g : g.map(() => '?'))); s.bekam = s.bekam.map((g, i) => (i === seat ? g : g.map(() => '?')));
      return s;
    },
  };
};
