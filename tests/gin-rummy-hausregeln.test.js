/* Gin Rommé: Hausregeln, zu dritt, zu viert. Hilfen wie in gin-rummy.test.js. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions, validateManifest } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/gin-rummy/game.js';
import makeBrain from '../packs/games/gin-rummy/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/gin-rummy/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit);
const table = (options = {}, players = 2, seed = 1, more = {}) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, dealer: 1, ...more });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`); const verbs = (t, s) => t.legal(s).map((a) => a.id.replace(/\.\d/, '')); const go = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); };
/** Vorgegebene Blätter, Sitz 0 zieht. */
function setup({ options = {}, haende, ablage = 'SK', stapel = 'C2 D9 H9 S9 CK DK', phase = 'ziehen', turn = 0, ...more }) { const t = table(options); Object.assign(t.state, { hands: haende.map(ids), pile: ids(ablage), stock: ids(stapel), phase, turn, first: false, known: [[], []], refused: [[], []], knock: null, taken: null, double: false, ...more }); return t; }
const KNOCK = ['C3 C4 C5 S8 H8 D8 HQ DQ SQ H4', 'CA SA H2 D6 C9 SJ DJ CT D2 S3']; const REST = 'C2 D9 H9 S9 CK';        // Klopfen mit 4 gegen 54, macht 50
/** Endstand ausdenken: seat klopft, left sind die übrigen Punkte je Platz am Duell. */
const ended = (sub, seat, left, more = {}) => Object.assign(sub, { phase: 'ende', turn: null, knock: { seat, gin: left[seat] === 0, big: false, melds: [], rest: [], laid: [], left, ...more } });
/** Spielt eine Runde mit ausgedachtem Ergebnis ab und liefert die Abrechnung. */
function round(t, winner, points) { ended(t.state, winner, winner ? [points + 5, 5] : [5, points + 5]); t._settle(); return t.result; }

test('Ohne geänderte Regeln wie bisher, Paket und Texte in Ordnung', () => {
  assert.deepEqual(validateManifest(manifest), []); for (const o of manifest.options) for (const lang of ['de', 'en']) { assert.ok(o.label[lang].length <= 40, o.id); assert.ok(o.help[lang].endsWith('.')); assert.ok(o.group[lang]); assert.doesNotMatch(o.help[lang] + o.label[lang], /[–—…]/); }
  const t = table(); assert.equal(t.goal, 100); assert.equal(t.state.limit, 10); assert.equal(t.view(0).log, undefined); const r = round(t, 0, 30); assert.deepEqual(r.points, [30, 0]); assert.equal(r.carry, undefined); assert.equal(r.nextDealer, undefined); assert.equal(r.matchOver, undefined);
});

test('Ältere Spielstände ohne opt und buch laufen weiter, auch in die nächste Runde', () => {
  const t = table(); for (const k of ['opt', 'buch', 'runde']) delete t.state[k]; for (const o of manifest.options) if (!['ziel', 'oklahoma'].includes(o.id)) delete t.options[o.id]; const rng = makeRng(3); for (let n = 0; n < 600 && t.round < 3; n++) { if (t.roundOver) t.nextRound(); else if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.view(s); t.act(s, think(t, s, brain, 2, rng)); } } assert.equal(t.round, 3); assert.equal(t.state.limit, 10);
});

test('Ass auch oben und rundherum: Reihen, übriges Ass, Anlegen in der richtigen Folge', () => {
  const [low, high, wrap] = ['unten', 'oben', 'rund'].map((m) => game.engine(m, 1)); const left = (e, text) => e.leftOf(ids(text)); assert.deepEqual([low, high, wrap].map((e) => left(e, 'CQ CK CA')), [21, 0, 0]); assert.deepEqual([low, high, wrap].map((e) => left(e, 'CK CA C2')), [13, 13, 0]); assert.deepEqual([low, high, wrap].map((e) => left(e, 'CA C2 C3')), [0, 0, 0]);
  assert.equal(game.engine('oben', 15).leftOf(ids('CA H4')), 19); assert.equal(left(high, 'CQ CK CA C2 C3'), 5, 'das Ass passt nur auf einer Seite'); assert.equal(left(wrap, 'CQ CK CA C2 C3'), 0);
  const lay = high.layOff(ids('CA CT H5'), [ids('CJ CQ CK')]); assert.deepEqual(lay.laid.map((x) => x.card).sort(), ids('CA CT')); assert.equal(lay.left, 5); assert.deepEqual(wrap.layOff(ids('C2 CA'), [ids('CJ CQ CK')]).laid.map((x) => x.card), ids('CA C2')); assert.equal(high.layOff(ids('C2 CA'), [ids('CJ CQ CK')]).left, 2); assert.deepEqual(wrap.order(ids('C2 CA CK CQ')), ids('CQ CK CA C2'));
  const t = setup({ options: { ass: 'oben' }, haende: ['CJ CQ CK S8 H8 D8 H3 D3 S3 H4', 'CA CT H2 D6 C9 SJ DJ C6 D2 S4'], stapel: 'C2 D9 H9 S9 SK' }); t.act(0, 'stapel'); t.act(0, 'klopfen'); t.runAuto(); assert.deepEqual(t.state.knock.melds.find((m) => m.includes('CK.0')), ids('C9 CT CJ CQ CK CA'));
  const rng = makeRng(5); const deck = kit.buildDeck(manifest.deck); const W = (c) => Math.min(10, 'A23456789TJQK'.indexOf(c[1]) + 1);
  for (let n = 0; n < 400; n++) { const e = n % 2 ? high : wrap; const cards = kit.shuffle(n % 4 < 2 ? deck.filter((c) => 'A23TJQK'.includes(c[1])) : deck, rng).slice(0, 11); const all = e.combos(cards); let best = 999; const walk = (i, rest) => { best = Math.min(best, kit.sum(rest, W)); for (let k = i; k < all.length; k++) if (all[k].every((c) => rest.includes(c))) walk(k + 1, rest.filter((c) => !all[k].includes(c))); }; walk(0, cards); assert.equal(e.leftOf(cards), best, cards.join(' ')); assert.equal(e.arrange(cards).left, best); }
});

test('Klopfgrenze 7, 5 und nur mit Gin', () => {
  for (const [klopfen, may] of [[10, true], [7, true], [5, true], [0, false]]) { const t = setup({ options: { klopfen }, haende: KNOCK, stapel: REST }); assert.equal(t.state.limit, klopfen); t.act(0, 'stapel'); assert.equal(verbs(t, 0).includes('klopfen'), may, `Rest 4 bei Grenze ${klopfen}`); }
  const s = setup({ options: { klopfen: 0 }, haende: KNOCK, stapel: REST }); assert.equal(s.view(0).facts.find((f) => f.label.de === 'Klopfen').value.de, 'nur mit Gin'); s.act(0, 'stapel'); assert.match(s.view(0).tip.de, /^Geklopft wird hier nicht/); const g = setup({ options: { klopfen: 0 }, haende: ['C3 C4 C5 S8 H8 D8 HQ DQ SQ C6', KNOCK[1]], stapel: REST }); g.act(0, 'stapel'); assert.ok(verbs(g, 0).includes('klopfen'));
});

test('Oklahoma: Ass erlaubt Klopfen mit 1, Pik muss nicht doppelt zählen', () => {
  let ace = 0; let spade = 0; for (let seed = 1; seed < 160; seed++) { const { state } = table({ oklahoma: true, oklaass: 'eins', oklapik: false, klopfen: 5 }, 2, seed); if (state.up[1] === 'A') { ace++; assert.equal(state.limit, 1); } if (state.up[0] === 'S') { spade++; assert.equal(state.double, false); } if (state.up[1] === 'K') assert.equal(state.limit, 10, 'die Karte geht vor'); } assert.ok(ace && spade);
});

test('Zuschläge: 20 für Gin, 10 fürs Unterbieten, Big Gin 50 oder wie Gin', () => {
  const o = { gin: 20, unter: 10, gross: 50 }; const g = table(o); ended(g.state, 0, [0, 30]); assert.deepEqual(game.result(g.state).points, [50, 0]); const u = table(o); ended(u.state, 0, [8, 3]); assert.deepEqual(game.result(u.state).points, [0, 15]); assert.match(game.result(u.state).notes[0].de, /10 Punkte dazu/); const b = table(o); ended(b.state, 0, [0, 30], { big: true }); assert.deepEqual(game.result(b.state).points, [80, 0]);
  const hand = ['C3 C4 C5 S8 H8 D8 HQ DQ SQ C6', KNOCK[1]]; const x = setup({ options: { gross: 50 }, haende: hand, stapel: 'C2 D9 H9 S9 C7' }); x.act(0, 'stapel'); assert.ok(verbs(x, 0).includes('gross')); const y = setup({ options: { gross: 0 }, haende: hand, stapel: 'C2 D9 H9 S9 C7' }); y.act(0, 'stapel'); assert.ok(!verbs(y, 0).includes('gross')); y.act(0, 'klopfen'); go(y); assert.equal(y.result.lines.find((l) => l.label.de === 'Gin').value, '+25');
});

test('Kästen und Partie: erst am Ende, zu null verdoppelt ohne die Kästen', () => {
  const t = table({ boxen: 25, ziel: 100 }); round(t, 0, 60); assert.deepEqual(t.totals, [60, 0]); t.nextRound(); assert.equal(t.view(0).facts.find((f) => f.label.de === 'Kästen').value, '1 : 0'); round(t, 1, 30); t.nextRound(); round(t, 0, 45); assert.deepEqual(t.result.points, [45 + 100 + 50, 25]); assert.deepEqual(t.totals, [255, 55]); assert.ok(t.over);
  const z = table({ boxen: 20, zunull: true, ziel: 50 }); round(z, 0, 20); z.nextRound(); round(z, 0, 40); assert.equal(z.totals[0], (60 + 100) * 2 + 40); const only = table({ zunull: true, ziel: 50 }); round(only, 1, 55); assert.deepEqual(only.totals, [0, 110]); const not = table({ zunull: true, ziel: 50 }); round(not, 0, 10); not.nextRound(); round(not, 1, 55); assert.deepEqual(not.totals, [10, 55]);
  const k = table({ boxen: 25, kaesten: true, ziel: 50 }); ended(k.state, 0, [0, 30]); k._settle(); assert.deepEqual(k.result.points, [55 + 100 + 75, 0], 'Gin sind drei Kästen');
});

test('Kein Sieger: Kästen bleiben stehen, derselbe gibt', () => { const t = table({ boxen: 25 }); round(t, 0, 20); t.nextRound(); const { dealer } = t; Object.assign(t.state, { phase: 'ende', turn: null, knock: null }); t._settle(); assert.deepEqual(t.result.points, [0, 0]); t.nextRound(); assert.equal(t.dealer, dealer); assert.deepEqual(t.state.buch.kasten, [1, 0]); });

test('Hollywood: erster Sieg in einer Partie, zweiter in zweien, dann in allen, Schluss nach der dritten', () => {
  const t = table({ art: 'hollywood', ziel: 50, boxen: 20 }); round(t, 0, 20); assert.deepEqual(t.result.points, [20, 0]); assert.ok(!t.over); t.nextRound(); const facts = t.view(1).facts.filter((f) => f.log); assert.deepEqual(facts.map((f) => f.value), ['0 : 20', '0 : 0', '0 : 0'], 'der eigene Stand steht vorn'); assert.equal(t.view(0).log.cells.length, 6); assert.equal(t.view(0).round.de, 'Runde 2, je bis 50');
  round(t, 1, 10); assert.deepEqual(t.result.points, [0, 10]); t.nextRound(); round(t, 0, 10); assert.deepEqual(t.result.points, [20, 0], 'in Partie 1 und 2'); t.nextRound(); round(t, 0, 25); assert.equal(t.result.lines.find((l) => /Zählt in/.test(l.label.de)).value, '× 3');
  assert.deepEqual(t.result.points, [75 + 100 + 60, 20], 'Partie 1 ist mit 55 zu 10 fertig, drei Kästen gegen einen'); assert.ok(!t.over, 'das Punktziel allein beendet nichts'); t.nextRound(); assert.match(t.view(0).facts.filter((f) => f.log)[0].value.de, /fertig$/);
  round(t, 1, 15); assert.deepEqual(t.result.points, [0, 15], 'Partie 1 ist zu, also nur Partie 2'); t.nextRound(); round(t, 0, 40); assert.ok(t.over); assert.deepEqual(t.result.points, [80 + 200 + 20 * 3 + 20 * 2, 20], 'Partie 2 mit drei Kästen gegen einen, Partie 3 mit zweien'); assert.equal(t.result.matchOver, true);
});

test('Hollywood: Wer Partie 1 ohne Sieg verpasst, fängt in Partie 2 an, zu null zählt je Partie', () => {
  const t = table({ art: 'hollywood', ziel: 50, zunull: true }); round(t, 0, 60); assert.deepEqual(t.result.points, [120, 0]); t.nextRound(); round(t, 1, 10); assert.deepEqual(t.result.points, [0, 10]); assert.deepEqual(t.result.carry.partien.map((x) => x.p), [[120, 0], [0, 10], [0, 0]]); t.nextRound(); round(t, 1, 10); assert.deepEqual(t.result.points, [0, 20], 'der zweite zählt dann in 2 und 3');
});

test('Zu Beginn: gleich losziehen oder elf Karten', () => {
  const f = table({ start: 'frei' }); assert.deepEqual(verbs(f, 0), ['stapel', 'ablage']); const t = table({ start: 'elf' }); assert.deepEqual(t.state.hands.map((h) => h.length), [11, 10]); assert.deepEqual(t.state.pile, []); assert.equal(t.state.phase, 'abwerfen'); assert.equal(t.legal(0).filter((a) => a.card).length, 11); const card = t.state.hands[0].at(-1); t.act(0, `ab:${card}`); assert.equal(t.state.pile.at(-1), card); assert.deepEqual(verbs(t, 1), ['stapel', 'ablage']);
  const o = table({ start: 'elf', oklahoma: true }); assert.equal(o.state.pile.length, 1); assert.equal(new Set([...o.state.hands.flat(), ...o.state.stock, ...o.state.pile]).size, 52);
});

test('Wer gibt: Verlierer oder Gewinner', () => { for (const [geber, want] of [['verlierer', 1], ['gewinner', 0], ['abwechselnd', undefined]]) assert.equal(round(table({ geber }), 0, 20).nextDealer, want); });

test('Zu dritt: Der Geber setzt aus, links von ihm geht es los, danach pausiert der Verlierer', () => {
  const t = table({}, 3); assert.equal(t.state.pause, 1); assert.deepEqual(t.state.sitze, [[0, 2]]); assert.deepEqual(t.turns(), [2]); assert.deepEqual(t.legal(1), []); assert.equal(t.view(1).idle, true); assert.match(t.view(1).prompt.de, /^Du setzt aus/); assert.equal(t.view(0).seats[1].badges[0].text.de, 'setzt aus'); assert.ok(t.view(1).zones.filter((z) => z.kind === 'hand').every((z) => z.cards.every((c) => c.face === null)));
  t.act(2, 'passen'); assert.deepEqual(t.turns(), [0]); ended(t.state.tische[0], 1, [35, 5]); t._settle(); assert.deepEqual(t.result.points, [0, 0, 30]); assert.deepEqual(t.result.winners, [2]); assert.deepEqual(t.result.aside, [1]); assert.equal(t.result.title.de, 'Geklopft: {s2}'); t.nextRound(); assert.equal(t.state.pause, 0); assert.deepEqual(t.state.sitze[0].slice().sort(), [1, 2]);
});

test('Zu viert: zwei Duelle, wechselnde Gegner, das bessere Paar bekommt den Unterschied', () => {
  const t = table({}, 4); assert.deepEqual(t.teams, [0, 1, 0, 1]); assert.deepEqual(t.state.sitze, [[0, 1], [2, 3]]); assert.deepEqual(t.turns(), [0, 2], 'das Paar des Gebers gibt an beiden Tischen'); assert.equal(new Set(t.state.tische.flatMap((x, k) => [...x.hands.flat(), ...x.stock, ...x.pile].map((c) => c + k))).size, 104);
  const mine = t.view(2).zones.find((z) => z.id === 'hand2').cards; assert.ok(mine.every((c) => c.id.endsWith('.1') && c.face)); assert.ok(t.legal(2).some((a) => a.card?.endsWith('.1'))); t.act(2, 'passen'); t.act(0, 'nehmen'); assert.deepEqual(t.turns().slice().sort(), [0, 3]); assert.throws(() => t.act(2, 'passen'));
  ended(t.state.tische[0], 0, [5, 35]); assert.equal(t.roundOver, false); const v = t.view(0); assert.equal(v.idle, true); assert.match(v.prompt.de, /^Dein Duell ist vorbei/); assert.equal(v.seats[0].badges[0].text, '+30'); ended(t.state.tische[1], 1, [47, 5]); t._settle();
  assert.deepEqual(t.result.points, [0, 12, 0, 12]); assert.deepEqual(t.result.winners, [1, 3]); assert.equal(t.result.title.de, 'Die Runde geht an {s1} und {s3}'); assert.deepEqual(t.result.lines.map((l) => l.value.de ?? l.value), ['+30 {s0}', '+42 {s3}', '12']); t.nextRound(); assert.deepEqual(t.state.sitze, [[0, 3], [2, 1]]);
  ended(t.state.tische[0], 0, [5, 35]); ended(t.state.tische[1], 1, [35, 5]); t._settle(); assert.deepEqual(t.result.points, [0, 0, 0, 0]); assert.deepEqual(t.result.winners, []);
});

test('Zu viert und zu dritt mit Hollywood und Kästen: gezählt wird je Paar oder je Kopf', () => {
  const t = table({ art: 'hollywood', ziel: 50 }, 4); ended(t.state.tische[0], 0, [5, 65]); ended(t.state.tische[1], 0, [5, 15]); t._settle(); assert.deepEqual(t.result.points, [70, 0, 70, 0]); assert.equal(t.result.carry.partien[0].zu, true); assert.ok(!t.over); const d = table({ boxen: 25, ziel: 50 }, 3); ended(d.state.tische[0], 0, [5, 65]); d._settle(); assert.deepEqual(d.result.points, [60 + 100 + 25, 0, 0]); assert.ok(d.over);
});

test('Zufallspartien mit allen Regeln zu zweit, zu dritt und zu viert, nichts Geheimes sichtbar', () => {
  assert.deepEqual(checkGame({ game, manifest }, { rounds: 60, seed: 300 }).errors, []); const rng = makeRng(6);
  for (const players of [3, 4]) for (let seed = 1; seed <= 4; seed++) { const t = table({ ass: ['oben', 'rund'][seed % 2] }, players, seed); for (let n = 0; n < 250 && !t.roundOver; n++) { if (t.auto()) { t.runAuto(); continue; } if (n % 6 === 0) for (let s = 0; s < players; s++) { const json = JSON.stringify(t.view(s)); t.state.tische.forEach((x, k) => { if (x.knock || x.phase === 'ende') return; x.hands.forEach((h, i) => { if (t.state.sitze[k][i] !== s) for (const c of h) if (!x.pile.includes(c)) assert.ok(!json.includes(`"${c.replace('.0', `.${k}`)}"`)); }); }); const d = game.determinize(clone(t.state), s, rng); assert.deepEqual(game.view(d, s), game.view(t.state, s)); } const s = rng.pick(t.turns()); const id = think(t, s, brain, 1 + (n % 3), rng); const why = game.explain(t.state, s, id); assert.ok(why.de && why.en); t.act(s, id); } }
});

test('KI: wählt nur Erlaubtes, macht Reihen über das Ass, klopft bei Hollywood nach dem Stand der Partien', () => {
  const rng = makeRng(12); for (let seed = 1; seed <= 12; seed++) { const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); const t = table(options, 2 + (seed % 3), seed); while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns()); const legal = t.legal(s); const id = brain.choose({ legal, seat: s, level: 1 + (seed % 3), rng, game, sample: () => t.sample(s, rng) }); assert.ok(legal.some((a) => a.id === id), id); t.act(s, id); } }
  const a = setup({ options: { ass: 'oben' }, haende: ['CQ CK S8 H8 D8 H3 D3 S3 H6 D5', KNOCK[1].replace('CA', 'C7')], ablage: 'CA' }); assert.equal(think(a, 0, brain, 3, makeRng(1)), 'ablage'); const b = setup({ haende: ['CQ CK S8 H8 D8 H3 D3 S3 H6 D5', KNOCK[1].replace('CA', 'C7')], ablage: 'S9' }); assert.equal(think(b, 0, brain, 3, makeRng(1)), 'stapel');
  const t = table({ art: 'hollywood', boxen: 25 }); round(t, 0, 20); t.nextRound(); round(t, 0, 20); t.nextRound(); const p = game.part(t.state, 1); assert.deepEqual([p.mine, p.his, p.box], [1, 3, 25]);
});
