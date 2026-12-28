/* Hausregeln im Bauernskat: Handkarten, Trumpf bestimmen, Reizen, Null, Buben als normale Karten, Abrechnung, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions, validateManifest } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/offiziersskat/game.js';
import makeBrain from '../packs/games/offiziersskat/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/offiziersskat/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit);
/** Sitz 1 gibt, Sitz 0 ist Vorhand. */
const table = (options = {}, seed = 1, more = {}) => new Table({ game, manifest, players: 2, options, seed, dealer: 1, rounds: 1, ...more });
const ids = (t, s) => t.legal(s).map((a) => a.id);
const settle = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); };
const c = (text) => text.split(' ').filter(Boolean).map((x) => `${x}.0`);
/** Abrechnung eines ausgedachten Endstands. Sitz 0 ist Ansager, played nennt, wer welche Karten hatte. */
function end(options, { trump = 'H', eyes = [70, 50], tricks = [9, 7], kontra = 1, buben = 'CJ', bid, ...more }) {
  const t = table(options); const mine = c(buben); const all = kit.buildDeck(manifest.deck); const rest = all.filter((x) => !mine.includes(x) && x[1] !== 'J'); const jacks = all.filter((x) => !mine.includes(x) && x[1] === 'J');
  Object.assign(t.state, { phase: 'end', declarer: 0, trump, eyes, tricks, kontra, played: more.played ? more.played.map(c) : [[...mine, ...rest.slice(0, 16 - mine.length)], jacks], bid: bid ? { value: bid } : undefined }); return game.result(t.state);
}

test('Paket gültig, Texte vollständig, ohne Hausregeln wie bisher', () => {
  assert.deepEqual(validateManifest(manifest), []); assert.deepEqual(defaultOptions(manifest).ziel, 0); assert.equal(table().goal, null);
  for (const o of manifest.options) for (const lang of ['de', 'en']) { assert.ok(o.label[lang].length <= 40, o.id); assert.ok(o.help[lang].endsWith('.'), o.id); assert.doesNotMatch(o.help[lang], /[–—…]/); assert.ok(o.group[lang]); }
  const t = table(); assert.deepEqual(t.view(0).zones.find((z) => z.id === 'grid0').cards.filter((x) => x.face).length, 4); assert.deepEqual(ids(t, 0), ['trump:C', 'trump:S', 'trump:H', 'trump:D', 'trump:G']);
  const r = end({}, { trump: 'H', eyes: [70, 50] }); assert.deepEqual(r.points, [20, 0]); assert.deepEqual(end({}, { eyes: [60, 60] }).points, [-40, 0]); assert.equal(r.nextDealer, undefined);
});

test('Ältere Spielstände ohne die neuen Felder laufen weiter', () => {
  const t = table(); delete t.state.opt; t.act(0, 'trump:H'); t.act(1, 'weiter'); const rng = makeRng(1); while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, 2, rng)); } } assert.ok(t.result.points.some(Boolean));
});

test('Trumpf, wenn alles offen liegt: 16 Karten sichtbar, Re kommt gleich nach Kontra', () => {
  const t = table({ trumpf: 'acht' }); assert.equal(t.view(0).zones.filter((z) => z.kind === 'grid').flatMap((z) => z.cards).filter((x) => x.face).length, 16); t.act(0, 'trump:S'); t.act(1, 'kontra'); assert.equal(t.state.phase, 're'); assert.equal(t.auto(), null); t.act(0, 're'); assert.equal(t.state.kontra, 4); assert.equal(t.state.phase, 'play'); assert.deepEqual(t.turns(), [0]);
});

test('Umgedrehte Karte: Ihre Farbe ist Trumpf, ein Bube heißt Grand', () => {
  let jacks = 0;
  for (let seed = 1; seed < 60; seed++) {
    const t = table({ trumpf: 'karte' }, seed); const card = t.state.slots[0][0].top; assert.deepEqual(t.turns(), []); assert.equal(t.view(1).zones.flatMap((z) => z.cards).filter((x) => x.face).length, 1); assert.match(t.view(1).prompt.de, /liegt oben/); t.runAuto();
    assert.equal(t.state.trump, card[1] === 'J' ? 'G' : card[0]); jacks += card[1] === 'J'; assert.deepEqual(t.turns(), [1], 'der Geber darf Kontra sagen'); const u = table({ trumpf: 'karte', grand: false, kontra: false }, seed); u.runAuto(); assert.equal(u.state.trump, card[0]); settle(u); assert.equal(u.state.phase, 'play');
  } assert.ok(jacks > 2);
});

test('Reizen: Geber bietet, Vorhand hält, der Gewinner wählt, Vorhand spielt aus', () => {
  const t = table({ trumpf: 'reizen' }); assert.deepEqual(t.turns(), [1]); assert.deepEqual(ids(t, 1), ['bid:18', 'passen']); t.act(1, 'bid:18'); assert.deepEqual(ids(t, 0), ['halten', 'weg']); assert.match(t.view(0).prompt.de, /bietet 18/); t.act(0, 'halten'); assert.deepEqual(ids(t, 1), ['bid:20', 'passen']); t.act(1, 'bid:20'); t.act(0, 'halten'); assert.equal(ids(t, 1)[0], 'bid:22'); t.act(1, 'bid:22'); t.act(0, 'halten'); assert.equal(ids(t, 1)[0], 'bid:24', '23 gibt es nur mit Null'); t.act(1, 'bid:24'); t.act(0, 'weg');
  assert.equal(t.state.declarer, 1); assert.deepEqual(t.turns(), [1]); t.act(1, 'trump:C'); assert.deepEqual(t.turns(), [0], 'Kontra sagt der andere'); t.act(0, 'kontra'); t.act(1, 'weiter'); assert.deepEqual(t.turns(), [0], 'Vorhand spielt aus'); assert.equal(t.view(0).facts.find((f) => f.label.de === 'Reizwert').value, '24'); assert.ok(t.view(0).seats[0].badges.some((b) => b.text.de === 'Kontra'));
  const p = table({ trumpf: 'reizen' }); p.act(1, 'passen'); assert.equal(p.state.declarer, 0); assert.equal(p.state.bid.value, 18);
  const n = table({ trumpf: 'reizen', nullspiel: true }); n.state.bid.value = 22; assert.equal(ids(n, 1)[0], 'bid:23'); n.act(1, 'bid:23'); n.act(0, 'weg'); assert.ok(ids(n, 1).includes('trump:N')); n.state.bid.value = 24; assert.ok(!ids(n, 1).includes('trump:N'));
});

test('Überreizt: gewonnen nach Augen, aber der Wert reicht nicht', () => {
  const o = { trumpf: 'reizen' }; const r = end(o, { trump: 'H', eyes: [70, 50], buben: 'CJ', bid: 24 });      // mit 1, Spiel 2, Herz 20
  assert.deepEqual(r.points, [-60, 0], '30 ist das nächste Vielfache von 10, verloren zählt doppelt'); assert.deepEqual(r.winners, [1]); assert.match(r.title.de, /überreizt/);
  assert.deepEqual(end(o, { trump: 'H', eyes: [92, 28], buben: 'CJ', bid: 24 }).points, [40, 0], 'mit Schneider reicht es'); assert.deepEqual(end({ ...o, wertung: 'einfach' }, { trump: 'H', eyes: [70, 50], buben: 'CJ', bid: 24 }).points, [0, 1]); assert.deepEqual(end({ ...o, wertung: 'augen' }, { trump: 'H', eyes: [70, 50], buben: 'CJ', bid: 24 }).points, [0, 120]);
  assert.deepEqual(end(o, { trump: 'H', eyes: [50, 70], buben: 'CJ', bid: 33 }).points, [-80, 0], 'auch sonst zählt mindestens das Gebot'); assert.deepEqual(end(o, { trump: 'H', eyes: [70, 50], buben: 'CJ SJ', bid: 30 }).points, [30, 0]);
});

test('Null: Zehn unter dem Buben, der erste Stich des Ansagers beendet das Spiel', () => {
  const t = table({ nullspiel: true, trumpf: 'acht', kontra: false }); assert.ok(ids(t, 0).includes('trump:N'));
  const put = (seat, cards) => { t.state.slots[seat] = c(cards).map((top) => ({ top, under: null, open: true })); }; put(0, 'HT H7 C7'); put(1, 'HJ CA D9'); t.act(0, 'trump:N'); assert.equal(t.view(0).facts[0].value.de, 'Null'); assert.deepEqual(t.view(0).meters, []);
  t.act(0, 'play:HT.0'); assert.deepEqual(ids(t, 1), ['play:HJ.0'], 'der Bube ist hier Herz'); t.act(1, 'play:HJ.0'); settle(t); assert.deepEqual(t.state.tricks, [0, 1], 'der Bube schlägt die Zehn'); t.act(1, 'play:D9.0'); t.act(0, 'play:H7.0'); settle(t); assert.ok(!t.roundOver);
  put(1, 'C7'); put(0, 'CA'); t.act(1, 'play:C7.0'); t.act(0, 'play:CA.0'); settle(t); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [-46, 0]); assert.match(t.result.title.de, /Null verloren$/);
  assert.deepEqual(end({ nullspiel: true }, { trump: 'N', eyes: [0, 120], tricks: [0, 16], kontra: 2 }).points, [46, 0]); assert.deepEqual(end({ nullspiel: true, wertung: 'einfach' }, { trump: 'N', eyes: [0, 120], tricks: [0, 16] }).points, [3, 0]); assert.deepEqual(end({ nullspiel: true, wertung: 'augen' }, { trump: 'N', eyes: [0, 120], tricks: [0, 16] }).points, [120, 0]);
});

test('Buben als normale Karten: Reihenfolge, Bedienen, Stufen ab dem Trumpf-Ass, Grand ohne Trumpf', () => {
  const t = table({ buben: 'farbe', trumpf: 'acht', kontra: false }); const put = (seat, cards) => { t.state.slots[seat] = c(cards).map((top) => ({ top, under: null, open: true })); }; put(0, 'CJ S7'); put(1, 'CQ HJ H7'); t.act(0, 'trump:H');
  t.act(0, 'play:CJ.0'); assert.deepEqual(ids(t, 1), ['play:CQ.0']); t.act(1, 'play:CQ.0'); settle(t); assert.deepEqual(t.state.tricks, [0, 1], 'die Dame steht über dem Buben');
  const r = end({ buben: 'farbe' }, { trump: 'H', played: ['HA HT HK C7', 'HQ HJ CJ'] }); assert.deepEqual(r.points, [40, 0], 'mit 3, Spiel 4'); assert.deepEqual(end({ buben: 'farbe' }, { trump: 'H', played: ['HK', 'HA HT CJ'] }).points, [30, 0], 'ohne 2, Spiel 3'); const g = end({ buben: 'farbe' }, { trump: 'G', played: ['CA', 'CJ'] }); assert.deepEqual(g.points, [48, 0]); assert.match(g.lines[1].label.de, /Ohne Trumpf/);
});

test('Mit Handkarten: acht auf der Hand, bedienen muss man auch daraus, der andere sieht sie nicht', () => {
  const t = table({ karten: 'hand' }); const { state } = t; assert.deepEqual([state.hand[0].length, state.slots[0].length], [8, 4]); assert.equal(new Set([...state.hand.flat(), ...state.slots.flat().flatMap((x) => [x.top, x.under])]).size, 32);
  const hand = (s, z) => t.view(s).zones.find((x) => x.id === z).cards.filter((x) => x.face).length; assert.deepEqual([hand(0, 'hand0'), hand(0, 'grid0'), hand(1, 'hand0'), hand(1, 'hand1')], [4, 0, 0, 0]); t.act(0, 'trump:C'); assert.equal(hand(1, 'hand1'), 4); t.act(1, 'weiter'); t.runAuto(); assert.deepEqual([hand(0, 'hand0'), hand(0, 'grid0'), hand(0, 'grid1'), hand(0, 'hand1')], [8, 4, 4, 0]);
  assert.equal(t.legal(0).length, 12); state.hand[1] = c('HA S7'); state.slots[1] = [{ top: 'D7.0', under: 'D8.0', open: true }]; state.hand[0][0] = 'H7.0'; t.act(0, 'play:H7.0'); assert.deepEqual(ids(t, 1), ['play:HA.0']); t.act(1, 'play:HA.0'); settle(t); assert.deepEqual(state.hand[1], c('S7')); assert.deepEqual(t.turns(), [1]);
});

test('Sofort aufdecken: Der andere sieht die neue Karte schon, bevor er zugibt', () => {
  for (const [aufdecken, want] of [['stich', false], ['sofort', true]]) { const t = table({ aufdecken, trumpf: 'acht', kontra: false }); const { top, under } = t.state.slots[0][0]; t.act(0, 'trump:G'); t.act(0, `play:${top}`); assert.equal(t.view(1).zones.find((z) => z.id === 'grid0').cards.some((x) => x.id === under), want); t.act(1, ids(t, 1)[0]); settle(t); assert.ok(t.view(1).zones.find((z) => z.id === 'grid0').cards.some((x) => x.id === under)); }
});

test('Abrechnung: Augen als Punkte, verlorene Spiele, Unentschieden, wer gibt', () => {
  const a = end({ wertung: 'augen' }, { eyes: [72, 48], kontra: 2 }); assert.deepEqual(a.points, [144, 96]); assert.deepEqual(a.winners, [0]); assert.deepEqual(end({ wertung: 'augen' }, { eyes: [60, 60] }).winners, [1]);
  assert.deepEqual(end({ verloren: 'einfach' }, { eyes: [50, 70] }).points, [-20, 0]); assert.deepEqual(end({ verloren: 'gegner' }, { eyes: [50, 70] }).points, [0, 20]); assert.deepEqual(end({ verloren: 'gegner' }, { eyes: [25, 95], kontra: 2 }).points, [0, 80]);
  const d = end({ remis: true }, { eyes: [60, 60] }); assert.deepEqual([d.points, d.winners], [[0, 0], []]); assert.deepEqual(end({ remis: true, wertung: 'augen' }, { eyes: [60, 60] }).points, [60, 60]);
  assert.equal(end({ geber: 'verlierer' }, { eyes: [50, 70] }).nextDealer, 0); assert.equal(end({ geber: 'gewinner' }, { eyes: [50, 70] }).nextDealer, 1); assert.equal(end({ geber: 'gewinner' }, { eyes: [70, 50] }).nextDealer, 0);
});

test('Punktziel: Die Partie endet, sobald jemand es erreicht', () => {
  const t = table({ ziel: 500, wertung: 'augen' }, 4, { rounds: 2 }); const rng = makeRng(4); assert.equal(t.goal, 500); while (!t.over) { if (t.roundOver) t.nextRound(); else if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, 1, rng)); } } assert.ok(Math.max(...t.totals) >= 500); assert.ok(t.round > 2);
});

test('Alle Regeln zusammen: Zufallspartien, nichts Geheimes sichtbar, gedachte Verteilungen passen', () => {
  assert.deepEqual(checkGame({ game, manifest }, { rounds: 90, seed: 40 }).errors, []); const rng = makeRng(8);
  for (let seed = 1; seed <= 8; seed++) { const t = table({ karten: 'hand', trumpf: ['vier', 'reizen'][seed % 2] }, seed); while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } for (const s of [0, 1]) { const json = JSON.stringify(t.view(s)); for (const x of [...t.state.hand[1 - s], ...t.state.slots.flat().map((y) => y.under)]) if (x) assert.ok(!json.includes(`"${x}"`)); const d = game.determinize(clone(t.state), s, rng); assert.deepEqual(game.view(d, s), game.view(t.state, s)); } const s = t.turns()[0]; t.act(s, rng.pick(t.legal(s)).id); } }
});

test('KI: spielt alle Fassungen zu Ende, reizt nur mit gutem Blatt und sagt fast nie Null an', () => {
  const rng = makeRng(3); let high = 0; const picked = [];
  for (let seed = 1; seed <= 14; seed++) {
    const options = { karten: ['tisch', 'hand'][seed % 2], trumpf: ['reizen', 'acht', 'karte'][seed % 3], buben: seed % 4 ? 'trumpf' : 'farbe', nullspiel: true, wertung: ['skat', 'augen', 'einfach'][seed % 3] }; const t = table(options, seed);
    while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; const id = think(t, s, brain, 1 + ((s + seed) % 2), rng); assert.ok(game.explain(t.state, s, id).de); t.act(s, id); } } high = Math.max(high, t.state.bid?.value || 0); picked.push(t.state.trump);
  } assert.ok(high >= 20 && high <= 60, String(high)); assert.ok(!picked.includes('N'));
  // Mit vier Buben und lauter Assen wird geboten. Mit nichts passt Stufe 2 sofort (Stufe 3 darf auch teuer stören)
  const t = table({ trumpf: 'reizen', wertung: 'einfach' }); const deck = kit.buildDeck(manifest.deck); const strong = c('CJ SJ HJ DJ CA SA HA DA'); const weak = c('C7 S7 H7 D7 C8 S8 H8 D8'); const rest = deck.filter((x) => !strong.includes(x) && !weak.includes(x)); const fill = (seat, cards, k) => { t.state.slots[seat] = cards.map((top, i) => ({ top, under: rest[k + i], open: true })); };
  fill(1, strong, 0); fill(0, weak, 8); assert.equal(think(t, 1, brain, 3, makeRng(1)), 'bid:18'); fill(1, weak, 0); fill(0, strong, 8); assert.equal(think(t, 1, brain, 2, makeRng(1)), 'passen');
  // Gegen Null spielt sie die Karte aus, die der Ansager nehmen muss
  const n = table({ nullspiel: true, trumpf: 'acht', kontra: false }); n.act(0, 'trump:N'); const lay = (seat, cards) => { n.state.slots[seat] = c(cards).map((top) => ({ top, under: null, open: true })); }; lay(0, 'HK C7 S9'); lay(1, 'H7 CA SA'); n.state.turn = 1; assert.equal(think(n, 1, brain, 3, makeRng(1)), 'play:H7.0');
});

test('KI Profi: gültige Züge in allen Fassungen, zieht den letzten Trumpf zuerst, hält sich an die Bedenkzeit', () => {
  brain.PROFI.fix = 3; const warnings = []; const warn = console.warn; console.warn = (...x) => warnings.push(x.join(' '));   // fix: feste Stückzahl statt Uhr
  try {
    for (let seed = 1; seed <= 10; seed++) {
      const options = { karten: ['tisch', 'hand'][seed % 2], trumpf: ['vier', 'reizen', 'acht', 'karte'][seed % 4], buben: seed % 3 ? 'trumpf' : 'farbe', nullspiel: seed % 5 === 0, wertung: ['skat', 'einfach', 'augen'][seed % 3], aufdecken: seed % 2 ? 'stich' : 'sofort' }; const t = table(options, seed); const rng = makeRng(seed);
      while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; const id = think(t, s, brain, 4, rng, { ms: 30 }); assert.ok(t.legal(s).some((a) => a.id === id)); t.act(s, id); } }
    }
  } finally { console.warn = warn; } assert.deepEqual(warnings, []);
  // Herz ist Trumpf, der andere hat nur noch die Sieben. Wer zuerst das Kreuz-Ass spielt, verliert es an sie.
  const end_ = table({ trumpf: 'acht', kontra: false }); end_.act(0, 'trump:H'); const lay = (seat, cards) => { end_.state.slots[seat] = c(cards).map((top) => ({ top, under: null, open: true })); }; lay(0, 'HA CA'); lay(1, 'H7 S9'); end_.state.turn = 0; end_.state.eyes = [45, 53];
  for (let i = 1; i < 6; i++) assert.equal(think(end_, 0, brain, 4, makeRng(i)), 'play:HA.0');
  // Der wertlose Stich darf weg, der letzte Trumpf wartet auf das Ass
  lay(0, 'C8 SA'); lay(1, 'HJ S7'); end_.act(0, 'play:C8.0'); for (let i = 1; i < 6; i++) assert.equal(think(end_, 1, brain, 4, makeRng(i)), 'play:S7.0');
  brain.PROFI.fix = 0; const slow = table({}, 5); while (slow.auto()) slow.runAuto(); const from = performance.now(); think(slow, 0, brain, 4, makeRng(1), { ms: 60 }); assert.ok(performance.now() - from < 2500);
});
