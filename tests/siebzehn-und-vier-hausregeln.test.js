/*
 * Siebzehn und Vier: alle Hausregeln, einzeln in gebauten Lagen und gemischt in ganzen Partien.
 * Aufruf: node --test tests/siebzehn-und-vier-hausregeln.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, think, makeRng, validateManifest, playerCounts, clone, seatNames, defaultOptions, cleanOptions } from '../core/runtime.js';
import makeGame from '../packs/games/siebzehn-und-vier/game.js';
import makeBrain from '../packs/games/siebzehn-und-vier/ai.js';

const folder = new URL('../packs/games/siebzehn-und-vier/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = makeGame(kit);
const brain = makeBrain(kit);

/* ------------------------------------------------------------------ */
/* Hilfen                                                               */
/* ------------------------------------------------------------------ */
/** Tisch, an dem Sitz 0 zuerst die Bank hält. */
const newTable = (players = 2, options = {}, extra = {}) => new Table({ game, manifest, players, rounds: 1, seed: 3, dealer: 0, options, ...extra });
const ids = (table, seat) => table.legal(seat).map((a) => a.id);
const cards = (text) => text.split(' ').filter(Boolean).map((f) => `${f}.0`);
/** Legt fest, welche Karten kommen: je Sitz die ersten zwei, danach draws. Gegeben wird ab dem Nachbarn der Bank. */
function rig(table, hands, draws = '') {
  const s = table.state; const n = hands.length; const given = hands.map(cards); const order = Array.from({ length: n }, (_, k) => (s.bank + 1 + k) % n);
  const next = [...order.map((i) => given[i][1]).filter(Boolean), ...cards(draws)]; const first = order.map((i) => given[i][0]);
  const rest = kit.buildDeck(s.deck).filter((c) => !next.includes(c) && !first.includes(c));
  s.hands = given.map((h) => [h[0]]); s.stock = [...rest, ...next.reverse()];
  return table;
}
function flow(table, until) { const events = []; while (table.auto() && table.state.phase !== until) events.push(...table.runAuto()); return events; }
function stake(table, n = 10) { for (const s of table.turns().slice()) table.act(s, typeof n === 'number' ? `setze:${n}` : n); return flow(table); }
/** Ein Blatt zu zweit: Karten festlegen, 10 setzen, Aktionen des Spielers und dann der Bank ausführen. */
function duel(bank, mine, draws = '', actions = [], options = {}) {
  const table = rig(newTable(2, options), [bank, mine], draws); stake(table);
  for (const a of actions) { table.act(table.turns()[0], a); flow(table); }
  return table;
}
const won = (table) => table.state.delta[1];
const prompt = (table, s = 1) => table.view(s).prompt.de;

/* ------------------------------------------------------------------ */
/* Beschreibung                                                         */
/* ------------------------------------------------------------------ */
test('paket.json: Voreinstellungen wie bisher, Texte ohne Gedankenstriche', () => {
  assert.deepEqual(validateManifest(manifest), []);
  assert.deepEqual(defaultOptions(manifest), { karten: '32', ass: 'elf', guthaben: 50, blind: false, kaufen: 'aus', ganzebank: false, gleichstand: 'bank', feuer: 2, einundzwanzig: 'bank', fuenf: 0, sieben: 0, bank: 'reihum', regelbank: false, feuerbank: false });
  for (const o of manifest.options) { assert.ok(o.help?.de && o.help.en, o.id); assert.ok(!/[–—]/.test(JSON.stringify(o)), o.id); }
});

/* ------------------------------------------------------------------ */
/* Karten und ihre Werte                                                */
/* ------------------------------------------------------------------ */
test('Bilder zählen 2, 3, 4 oder 10, das Blatt hat 32 oder 52 Karten', () => {
  const left = (karten, card) => rig(newTable(2, { karten }), ['S7 S8', `${card} D9`]).view(1).score.left;
  assert.deepEqual(['HJ', 'HQ', 'HK', 'HT', 'HA'].map((c) => left('32', c)), [2, 3, 4, 10, 11]); assert.deepEqual(['HJ', 'HQ', 'HK', 'HT', 'HA'].map((c) => left('52z', c)), [10, 10, 10, 10, 11]);
  assert.deepEqual([left('52', 'H2'), left('52', 'H6'), left('52', 'HK'), left('32z', 'HK')], [2, 6, 4, 10]);
  for (const [karten, n] of [['32', 32], ['32z', 32], ['52', 52], ['52z', 52]]) { const s = newTable(3, { karten }).state; assert.equal(s.stock.length + s.hands.flat().length, n); }
});
test('Ass 1 oder 11: Es zählt, was besser passt', () => {
  const on = { ass: 'einself' };
  const table = duel('ST S8', 'HA H7', 'CK CT', [], on);
  assert.match(prompt(table), /Du hast 8 oder 18\. Noch eine Karte/); assert.match(table.view(1).tip.de, /Dein Ass zählt 1 oder 11/);
  table.act(1, 'karte'); assert.match(prompt(table), /Du hast 12\./, '11 + 7 + 4 wären 22, also zählt das Ass 1');
  table.act(1, 'karte'); assert.equal(table.state.status[1], 'zuviel', '1 + 7 + 4 + 10 = 22');
  assert.equal(duel('ST S8', 'HA H7', 'CK', ['karte']).state.status[1], 'zuviel', 'ohne die Hausregel sind es 22');
  assert.equal(duel('ST S8', 'HA DA', '', [], on).state.status[1], 'feuer', 'zwei Asse bleiben Feuer');
  const bank = duel('SA S7', 'HT H9', 'DK CT', ['genug', 'karte', 'genug'], on); assert.equal(bank.state.phase, 'fertig'); assert.equal(won(bank), 10, 'die Bank steht mit 12');
});

/* ------------------------------------------------------------------ */
/* Wer gewinnt                                                          */
/* ------------------------------------------------------------------ */
test('Gleichstand: Die Bank gewinnt oder der Einsatz kommt zurück', () => {
  assert.equal(won(duel('ST S9', 'HT H9', '', ['genug', 'genug'])), -10);
  const table = duel('ST S9', 'HT H9', '', ['genug', 'genug'], { gleichstand: 'zurueck' });
  assert.equal(won(table), 0); assert.equal(table.state.phase, 'fertig'); assert.match(prompt(table), /19 gegen 19: Gleichstand, dein Einsatz kommt zurück/);
  assert.equal(won(duel('ST SA', 'HT HA', '', [], { gleichstand: 'zurueck' })), 0, '21 gegen 21'); assert.equal(won(duel('SA DA', 'HT HA', '', [], { gleichstand: 'zurueck' })), -10, 'Feuer der Bank schlägt 21');
});
test('Genau 21 wartet auf die Bank oder gewinnt sofort, einfach oder doppelt', () => {
  assert.equal(won(duel('ST SA', 'HT HA')), -10, 'die Bank hat auch 21');
  const table = duel('ST SA', 'HT HA', '', [], { einundzwanzig: 'sofort' }); assert.equal(won(table), 10); assert.equal(table.state.status[1], 'sofort'); assert.match(prompt(table), /Genau 21! Du gewinnst 10 Münzen/);
  assert.equal(won(duel('ST SA', 'HT H7', 'CK', ['karte'], { einundzwanzig: 'doppelt' })), 20);
});
test('Fünf Karten bis 21 gewinnen sofort, auch für die Bank', () => {
  const draws = 'CJ CQ CK'; const four = ['karte', 'karte', 'karte'];           // 2 + 3 + 2 + 3 + 4 = 14
  const plain = duel('ST SA', 'HJ HQ', draws, four); assert.deepEqual(plain.turns(), [1], 'ohne die Hausregel geht es weiter');
  assert.equal(won(duel('ST SA', 'HJ HQ', draws, four, { fuenf: 1 })), 10); assert.equal(won(duel('ST SA', 'HJ HQ', draws, four, { fuenf: 2 })), 20);
  assert.equal(duel('ST SA', 'H7 H8', 'CJ CQ CK', four, { fuenf: 1 }).state.status[1], 'zuviel', '7 + 8 + 2 + 3 + 4 = 24');
  const bank = duel('SJ SQ', 'HT HA', 'CJ CQ CK', ['karte', 'karte', 'karte'], { fuenf: 2 }); assert.equal(won(bank), -10, 'fünf Karten der Bank schlagen sogar 21'); assert.match(prompt(bank), /Fünf Karten bei der Bank/);
});
test('Drei Siebenen schlagen jede andere 21 und zahlen mehr', () => {
  assert.equal(won(duel('ST SA', 'H7 D7', 'C7', ['karte'])), -10, 'sonst eine gewöhnliche 21'); assert.equal(won(duel('ST SA', 'H7 D7', 'C7', ['karte'], { sieben: 2 })), 20); assert.equal(won(duel('ST SA', 'H7 D7', 'C7', ['karte'], { sieben: 3 })), 30);
  const bank = duel('S7 D7', 'HT HA', 'C7', ['karte'], { sieben: 3, gleichstand: 'zurueck' }); assert.equal(won(bank), -10, 'die Bank kassiert einfach'); assert.match(prompt(bank), /Drei Siebenen bei der Bank/);
});
test('Feuer der Bank kostet so viel, wie es sonst bringt, aber nie mehr als das Guthaben', () => {
  const play = (feuer, feuerbank, coins) => { const t = rig(newTable(2, { feuer, feuerbank }), ['SA DA', 'HT H9']); if (coins) t.state.coins[1] = coins; stake(t); t.act(1, 'genug'); flow(t); return won(t); };
  assert.equal(play(3, false), -10); assert.equal(play(3, true), -30); assert.equal(play(2, true), -20); assert.equal(play(3, true, 24), -24);
});

/* ------------------------------------------------------------------ */
/* Einsätze                                                             */
/* ------------------------------------------------------------------ */
test('Karte kaufen: Der erste Einsatz kommt noch einmal dazu, einmal oder vor jeder Karte', () => {
  const table = duel('ST S8', 'HJ HQ', 'CT CK C9', [], { kaufen: 'immer' });
  assert.deepEqual(ids(table, 1), ['karte', 'kaufen', 'genug']); assert.equal(table.legal(1)[1].label.de, 'Kaufen: +10');
  table.act(1, 'kaufen'); assert.equal(table.state.stakes[1], 20); assert.ok(ids(table, 1).includes('kaufen')); table.act(1, 'kaufen'); assert.equal(table.state.stakes[1], 30);
  table.act(1, 'genug'); flow(table); table.act(0, 'genug'); flow(table); assert.equal(won(table), 30, '2 + 3 + 10 + 4 = 19 schlägt 18');
  const once = duel('ST S8', 'HJ HQ', 'CT CK', ['kaufen'], { kaufen: 'einmal' }); assert.deepEqual(ids(once, 1), ['karte', 'genug']);
  const bust = duel('ST S8', 'HT H9', 'CT', ['kaufen'], { kaufen: 'einmal' }); assert.equal(won(bust), -20, 'überkauft kostet alles');
  assert.ok(!ids(duel('ST S8', 'HJ HQ'), 1).includes('kaufen'));
});
test('Karte kaufen nur, wenn eigenes Guthaben und Bank reichen', () => {
  const look = (mine, bank) => { const t = rig(newTable(3, { kaufen: 'immer' }), ['ST S8', 'HJ HQ', 'DT D8']); t.state.coins = [bank, mine, 50]; stake(t); return ids(t, 1).includes('kaufen'); };
  assert.equal(look(50, 50), true); assert.equal(look(19, 50), false, '20 Einsatz bei 19 Münzen'); assert.equal(look(50, 30), true, '30 offene Einsätze'); assert.equal(look(50, 29), false);
});
test('Um die ganze Bank: Einer spielt um alles, die anderen setzen aus', () => {
  const table = rig(newTable(4, { ganzebank: true, feuer: 3 }), ['ST S8', 'HT H7', 'DA DT', 'C9 C8']);
  table.state.hands[2] = cards('DA'); assert.ok(ids(table, 1).includes('bankspiel')); assert.equal(table.legal(2).at(-1).label.de, 'Um die ganze Bank: 50');
  // Gegeben wird nur noch an Sitz 2 und die Bank: Seine Zehn, dann die Acht der Bank.
  table.state.stock.push(...cards('S8 DT'));
  table.state.stock = [...new Set(table.state.stock.reverse())].reverse();
  table.act(3, 'bankspiel'); table.act(1, 'setze:5'); table.act(2, 'bankspiel'); flow(table);
  assert.equal(table.state.allein, 2, 'der Erste nach der Bank'); assert.deepEqual(table.state.stakes, [0, 0, 50, 0]); assert.deepEqual(table.state.status.filter((x) => x === 'aus').length, 2);
  assert.equal(table.view(1).idle, 'turn'); assert.match(table.view(1).seats[3].badges[0].text.de, /setzt aus/);
  assert.equal(table.state.hands[1].length, 1, 'wer aussetzt, bekommt keine zweite Karte');
  while (table.state.phase !== 'fertig') { if (table.auto()) table.runAuto(); else table.act(table.turns()[0], 'genug'); }
  assert.deepEqual(table.state.delta, [-50, 0, 50, 0], '21 schlägt 18, und mehr als die Bank gibt es nie'); assert.match(prompt(table), /Du hast ausgesetzt/);
  const poor = newTable(3, { ganzebank: true }); poor.state.coins[1] = 49; assert.ok(!ids(poor, 1).includes('bankspiel')); assert.ok(ids(poor, 2).includes('bankspiel'));
});
test('Um die ganze Bank mit Feuer zahlt einfach', () => {
  const table = rig(newTable(2, { ganzebank: true, feuer: 3 }), ['ST S8', 'HA DA']); stake(table, 'bankspiel'); assert.equal(table.state.status[1], 'feuer'); assert.equal(won(table), 50); assert.equal(table.state.coins[0], 0);
});

/* ------------------------------------------------------------------ */
/* Die Bank                                                             */
/* ------------------------------------------------------------------ */
test('Bank nach festen Regeln: Bis 16 zieht sie von selbst, ab 17 steht sie', () => {
  const on = { regelbank: true };
  const table = duel('S9 S7', 'HT H9', 'CK', ['genug'], on); assert.equal(table.state.phase, 'fertig'); assert.deepEqual(table.state.hands[0], cards('S9 S7 CK')); assert.equal(won(table), -10, '16 zieht: 20 schlägt 19');
  assert.equal(duel('S9 S8', 'HT H9', 'CK', ['genug'], on).state.hands[0].length, 2, '17 steht');
  const wait = rig(newTable(2, on), ['S9 S7', 'HT H9']); stake(wait); wait.act(1, 'genug'); flow(wait, 'bank'); assert.deepEqual(wait.turns(), []); assert.deepEqual(ids(wait, 0), []); assert.match(prompt(wait, 0), /Die Bank hat 16 und muss ziehen/);
});
test('Die Bank wandert zu Feuer und 21 oder bleibt die ganze Runde', () => {
  const after = (bank, mine) => { const t = rig(newTable(3, { bank }), ['ST S8', 'H9 H8', mine]); stake(t, 5); while (t.state.phase !== 'fertig') { if (t.auto()) t.runAuto(); else t.act(t.turns()[0], 'genug'); } return t.state.next; };
  assert.equal(after('feuer', 'DT DA'), 2); assert.equal(after('feuer', 'DT D9'), 0, 'niemand hat 21'); assert.equal(after('fest', 'DA CA'), 0); assert.equal(after('reihum', 'DT DA'), 1);
  const rng = makeRng(6); const table = newTable(3, { bank: 'fest' }, { rounds: 2 }); const banks = new Set();
  while (table.round === 1) { if (table.roundOver) { table.nextRound(); break; } banks.add(table.state.bank); if (table.auto()) table.runAuto(); else { const s = table.turns()[0]; table.act(s, rng.pick(ids(table, s))); } }
  assert.deepEqual([...banks], [0]); assert.equal(table.state.bank, 1, 'in der nächsten Runde hält sie der Nächste');
});

/* ------------------------------------------------------------------ */
/* Alte Spielstände, gemischte Regeln, KI                               */
/* ------------------------------------------------------------------ */
test('Ein Spielstand aus der Zeit vor den Hausregeln läuft weiter', () => {
  const rng = makeRng(2);
  for (let k = 1; k < 30; k += 4) {
    const table = newTable(4); for (let i = 0; i < k; i++) { if (table.auto()) table.runAuto(); else { const s = table.turns()[0]; table.act(s, rng.pick(ids(table, s))); } }
    const old = JSON.parse(JSON.stringify(table.snapshot())); for (const key of ['regeln', 'settled', 'allein', 'call', 'first', 'bought']) delete old.state[key];
    const back = Table.restore(old, { game, manifest }); while (!back.over) { if (back.auto()) back.runAuto(); else { const s = back.turns()[0]; back.act(s, think(back, s, brain, 2, rng)); } }
    assert.equal(kit.sum(back.totals), 0);
  }
});
const mixed = (rng) => cleanOptions(manifest, Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])));
test('Gemischte Hausregeln: Nullsumme, nichts Geheimes, stimmige Texte, die KI spielt nur Erlaubtes', () => {
  const rng = makeRng(33); const warn = console.warn; console.warn = (...x) => { throw new Error(x.map((y) => y?.stack || y).join(' ')); }; const seen = new Set();
  const texts = (v, out = []) => { if (v && typeof v === 'object') { if ('de' in v) { assert.ok(v.de && v.en, JSON.stringify(v)); out.push(v); } else Object.values(v).forEach((x) => texts(x, out)); } return out; };
  try {
    for (let n = 0; n < 60; n++) {
      const players = playerCounts(manifest)[n % 6]; const table = newTable(players, mixed(rng), { seed: 400 + n, dealer: n % players }); const all = kit.buildDeck(table.state.deck).sort(); let guard = 0;
      while (!table.over) {
        assert.ok(++guard < 3000);
        let events; if (table.auto()) events = table.runAuto(); else { const s = table.turns()[0]; const id = n % 3 ? think(table, s, brain, 1 + ((n + s) % 3), rng) : rng.pick(ids(table, s)); seen.add(id.split(':')[0]); events = table.act(s, id); }
        const s = table.state; s.status.forEach((x) => seen.add(x)); assert.equal(kit.sum(s.coins) - kit.sum(s.debt), players * s.start, 'Nullsumme'); assert.deepEqual(s.hands.flat().concat(s.stock).sort(), all, 'alle Karten sind da');
        if (guard % 3) continue;
        for (let k = -1; k < players; k++) {
          const d = game.determinize(clone(s), k, rng); assert.deepEqual(game.view(d, k), game.view(s, k)); assert.deepEqual(game.legal(d, k), game.legal(s, k));
          const v = table.view(k); if (v.tip) assert.ok(v.tip.de.length <= 112 && v.tip.en.length <= 112, `${v.tip.de.length}/${v.tip.en.length} ${v.tip.de}`); assert.ok(v.prompt.de.length <= 90, v.prompt.de);
          const legal = table.auto() || table.over ? [] : table.legal(k); const why = legal.filter((a) => a.id !== 'weiter').map((a) => game.explain(s, k, a.id)); why.forEach((w) => assert.ok(w && w.de.length < 90, 'Tipp ohne Begründung'));
          for (const x of texts([v.prompt, v.tip, v.seats, v.facts, legal, why, events])) { const de = seatNames(x.de, (i) => (i === k ? 'Du' : 'Erna')); const en = seatNames(x.en, (i) => (i === k ? 'You' : 'Erna')); assert.ok(!/undefined|NaN|\{s|\[object|null [CSHD]/.test(de + en), de); assert.ok(!/\bDu (ist|hat|deckt|zieht|spielt)\b|\bfür Du\b|\b1 Münzen/.test(de), de); assert.ok(!/\bYou (is|has|plays|went)\b|\b1 coins/.test(en), en); }
        }
      }
    }
  } finally { console.warn = warn; }
  for (const x of ['bankspiel', 'kaufen', 'aus', 'sofort', 'fuenf', 'feuer']) assert.ok(seen.has(x), `${x} kam nie vor`);
});
test('Stufe 3 passt sich den Regeln an', () => {
  const rng = makeRng(3); const ask = (bank, mine, options, draws = '', first = []) => think(duel(bank, mine, draws, first, options), 1, brain, 3, rng);
  assert.equal(ask('S7 S8', 'H9 HK', {}), 'karte', 'mit 13 helfen acht Karten'); assert.equal(ask('S7 S8', 'H9 H4', { karten: '52z' }), 'genug', 'mit vielen Zehnen überkauft man sich zu oft'); assert.equal(ask('S7 S8', 'HT H6', { karten: '52' }), 'karte', 'mit vielen kleinen Karten zieht man weiter');
  assert.equal(ask('S7 S8', 'HA H6', { karten: '52', ass: 'einself' }), 'karte', '7 oder 17 kann nicht schaden'); assert.equal(ask('S7 S8', 'H9 H8', {}), 'genug', 'feste 17');
  const four = ['karte', 'karte']; assert.equal(ask('S7 S8', 'H4 H5', { karten: '52z' }, 'C3 C2', four), 'genug', '14 aus vier Karten'); assert.equal(ask('S7 S8', 'H4 H5', { karten: '52z', fuenf: 2 }, 'C3 C2', four), 'karte', 'die fünfte Karte gewinnt doppelt');
  assert.equal(ask('S7 S8', 'HJ HT', { kaufen: 'immer' }), 'karte', '12 ist kein Blatt zum Kaufen'); assert.equal(ask('S7 S8', 'H5 H6', { karten: '52z', kaufen: 'immer' }), 'kaufen', 'mit 11 und vielen Zehnen lohnt es sich');
  const calls = (card, options) => { let n = 0; for (let i = 0; i < 20; i++) if (think(rig(newTable(2, { ganzebank: true, ...options }), ['S7 S8', `${card} D9`]), 1, brain, 3, rng) === 'bankspiel') n += 1; return n; };
  assert.ok(calls('HA') > 5, 'mit einem Ass um alles'); assert.equal(calls('HK'), 0, 'mit einem König nie');
});
