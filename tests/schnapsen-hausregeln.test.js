/* Schnapsen: Hausregeln zu zweit, der aussetzende Geber zu dritt, Bauernschnapsen und Talonschnapsen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions, goalOf, playerCounts, teamsOf } from '../core/runtime.js';
import makeGame from '../packs/games/schnapsen/game.js';
import makeBrain from '../packs/games/schnapsen/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/schnapsen/paket.json', import.meta.url), 'utf8'));
const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (options = {}, players = 2, seed = 1, dealer = players - 1) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, dealer });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`); const faces = (list) => list.map((c) => c.slice(0, 2)).join(' ');
const verbs = (t, seat) => t.legal(seat).map((a) => a.id.replace('play:', '').replace('.0', ''));
const go = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); }; const act = (t, seat, id) => { t.act(seat, id); go(t); }; const play = (t, seat, card) => act(t, seat, `play:${card}.0`);
/** Zu zweit (oder zu dritt mit aussetzendem Geber): talon zuerst die offene Trumpfkarte, zuletzt die oberste. */
function duo({ options = {}, haende, talon = '', trumpf = talon[0] || 'H', eyes = [0, 0], tricks = [0, 0], players = 2, sum }) {
  const t = newTable(options, players); const x = ids(talon); Object.assign(t.state, { hands: haende.map(ids), talon: x, up: x[0] || null, trump: trumpf, eyes: [...eyes], tricks: [...tricks], turn: 0 }); if (sum) { t.totals = sum; t.state.sum = sum.slice(); } return t;
}
/** Bauern- oder Talonschnapsen nach dem Austeilen, Sitz 0 ruft. */
function tisch({ options = {}, haende, trumpf = 'H', weg = '', eyes, tricks, sum }) {
  const n = haende.length; const t = newTable({ art: n === 3 ? 'talon' : 'bauern', ...options }, n); Object.assign(t.state, { hands: haende.map(ids), rest: [], talon: [], weg: ids(weg), trump: trumpf, up: null, phase: 'ansage', turn: 0, known: haende.map(() => []), ...(eyes ? { eyes } : {}), ...(tricks ? { tricks } : {}) }); if (sum) { t.totals = sum; t.state.sum = sum.slice(); } return t;
}
const quiet = (t) => { while (t.state.phase === 'ansage') t.act(t.turns()[0], 'passe'); return t; };
const A4 = ['HA HK HQ CJ SJ', 'HJ CA CK DA DT', 'HT CQ SQ SK DJ', 'CT ST SA DK DQ'];

test('Vorgaben: ohne Hausregeln bleibt alles beim Alten, auch in älteren Spielständen', () => {
  const t = newTable(); assert.equal(t.goal, 7); const { rules } = t.state; assert.deepEqual([rules.last, rules.mehr, rules.fixed, rules.needTrick, rules.scharf, rules.vorher], [0, false, true, false, false, false]);
  const old = t.snapshot(); for (const k of ['art', 'who', 'runter', 'bummerl', 'doppelt', 'saetze']) delete old.state[k]; for (const k of ['vorher', 'nachtausch', 'falsch', 'scharf', 'mehr']) delete old.state.rules[k]; delete old.state.rules.words.set; old.options = { ziel: 7, zaehlen: 'tisch' };
  const r = Table.restore(old, { game, manifest }); const rng = makeRng(3); let n = 0; while (!r.over && n++ < 3000) { if (r.roundOver) r.nextRound(); else if (r.auto()) r.runAuto(); else { const s = r.turns()[0]; r.view(s); r.act(s, think(r, s, brain, 1, rng)); } } assert.ok(r.over && Math.max(...r.totals) >= 7);
});

test('Spielarten: passende Spielerzahl, eigenes Ziel, Teams zu viert, Ausweichen bei falscher Zahl', () => {
  assert.deepEqual([playerCounts(manifest, {}), playerCounts(manifest, { art: 'talon' }), playerCounts(manifest, { art: 'bauern' })], [[2, 3], [3], [4]]); assert.deepEqual([goalOf(manifest, {}), goalOf(manifest, { art: 'bauern' }), goalOf(manifest, { art: 'talon', zielbauern: 12 })], [7, 24, 12]); assert.deepEqual(teamsOf(manifest, 4, { art: 'bauern' }), [0, 1, 0, 1]);
  const art = (o, n) => newTable({ art: o }, n).state.art; assert.deepEqual([art('bauern', 2), art('talon', 2), art('klassisch', 3), art('talon', 3), art('bauern', 3), art('klassisch', 4), art('talon', 4)], ['klassisch', 'klassisch', 'klassisch', 'talon', 'talon', 'bauern', 'bauern']);
});

test('Scharfes Schnapsen: erst ein Stich, dann zudrehen, tauschen und ansagen, Paare nur mit dem König', () => {
  const lage = { options: { scharf: true }, haende: ['HJ CK CQ', 'CA ST DT'], talon: 'HA DJ DQ SA' }; const ohne = duo(lage); assert.deepEqual(verbs(ohne, 0), ['HJ', 'CK', 'CQ']); play(ohne, 0, 'CK'); assert.equal(ohne.state.bonus[0], 0, 'ohne Stich kein Paar');
  const mit = duo({ ...lage, tricks: [1, 0] }); assert.deepEqual(verbs(mit, 0), ['HJ', 'CK', 'CQ', 'tauschen', 'zu']); const dame = duo({ ...lage, tricks: [1, 0] }); play(dame, 0, 'CQ'); assert.equal(dame.state.bonus[0], 0); play(mit, 0, 'CK'); assert.equal(mit.state.bonus[0], 20);
  assert.ok(!verbs(duo({ ...lage, tricks: [1, 0], talon: 'HA DJ' }), 0).includes('zu'), 'bei zwei Karten im Talon ist es zu spät');
  assert.match(think(duo({ ...lage, haende: ['CK CQ SJ', 'CA ST DT'], tricks: [2, 2], eyes: [46, 20] }), 0, brain, 3, makeRng(1)), /CK/, 'die KI nimmt den König');
});

test('Bummerl: mehrere in einer Partie, Schneiderbummerl zählt doppelt, danach alle wieder bei null', () => {
  const lage = { haende: ['HA', 'CJ'], trumpf: 'H', eyes: [60, 40], tricks: [4, 4] }; const over = (options, sum) => { const t = duo({ ...lage, options, sum }); play(t, 0, 'HA'); play(t, 1, 'CJ'); return t; };
  const one = over({ bummerl: 2 }, [6, 3]); assert.deepEqual(one.result.points, [1, 0]); assert.equal(one.over, false); assert.match(one.result.notes[0].de, /^Ein Bummerl: \{s1\}/); one.nextRound(); assert.deepEqual([one.totals, one.state.saetze], [[0, 0], [1, 0]]); assert.equal(one.view(1).facts.at(-1).value, '1 : 0', 'das Bummerl hat, wer verloren hat');
  const two = over({ bummerl: 2, schneider: true }, [6, 0]); assert.ok(two.over, 'zwei auf einmal'); assert.match(two.result.notes[0].de, /Schneiderbummerl/); assert.deepEqual(two.result.feats[0], ['zunull']);
  const plain = over({ bummerl: 2 }, [6, 0]); assert.equal(plain.over, false); assert.ok(over({}, [6, 0]).over); assert.equal(over({ bummerl: 2 }, [3, 0]).result.reset, undefined, 'das Ziel ist noch nicht erreicht');
  const t = newTable({ bummerl: 3, ziel: 3 }, 2, 5); const rng = makeRng(5); let sets = 0; while (!t.over) { if (t.roundOver) { if (t.result.reset) sets++; t.nextRound(); } else if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, 1, rng)); } }
  const done = t.result.carry.saetze; assert.equal(Math.max(...done), 3); assert.equal(sets, done[0] + done[1] - 1); assert.equal(done.indexOf(3), t.totals.indexOf(Math.max(...t.totals)), 'wer das letzte Bummerl gewinnt, gewinnt die Partie');
});

test('Herunter zählen: nur die Anzeige ändert sich', () => {
  const t = duo({ options: { runter: true }, haende: ['HA', 'CJ'], eyes: [60, 40], tricks: [4, 4], sum: [5, 2] }); assert.equal(t.view(0).facts.at(-1).value, '2 : 5'); assert.equal(t.view(1).facts.at(-1).value, '5 : 2'); assert.equal(t.view(0).down, 7);
  play(t, 0, 'HA'); play(t, 1, 'CJ'); assert.deepEqual(t.result.points, [1, 0]); assert.deepEqual(t.totals, [6, 2]); assert.equal(newTable().view(0).down, undefined);
});

test('Nach dem Zudrehen zählt der Stand am Ende', () => {
  for (const [wertung, pay] of [['moment', 3], ['ende', 2]]) { const t = duo({ options: { wertung }, haende: ['CJ SA', 'CQ SJ'], talon: 'HA DJ DQ DK', eyes: [56, 0], tricks: [3, 0] }); t.act(0, 'zu'); play(t, 0, 'CJ'); play(t, 1, 'CQ'); play(t, 1, 'SJ'); play(t, 0, 'SA'); assert.deepEqual(t.result.points, [pay, 0], wertung); }
});

test('Falsch gemeldet: zwei Punkte oder je nach Stand einer bis drei', () => {
  const pay = (falsch, eyes, tricks, zu) => { const t = duo({ options: { zaehlen: 'selbst', falsch }, haende: ['CJ SJ', 'CA HJ'], talon: 'HT DJ DQ SA', eyes, tricks }); if (zu) t.act(0, 'zu'); t.act(0, 'melden'); return t.result.points[1]; };
  assert.deepEqual([pay('zwei', [40, 20], [2, 1]), pay('stand', [40, 20], [2, 1]), pay('stand', [20, 20], [1, 1])], [2, 1, 2]); assert.equal(pay('stand', [40, 20], [2, 1], true), 2, 'zugedreht und falsch gemeldet ist nie billiger als gescheitert'); assert.equal(pay('stand', [40, 0], [2, 0], true), 3);
});

test('Niemand hat 66: letzter Stich, mehr Augen oder zehn für den letzten Stich', () => {
  const end = (schluss, eyes) => { const t = duo({ options: { schluss }, haende: ['CJ', 'CA'], eyes, tricks: [4, 4] }); play(t, 0, 'CJ'); play(t, 1, 'CA'); return t.result; };
  assert.deepEqual(end('stich', [60, 40]).points, [0, 1]); assert.deepEqual(end('augen', [60, 40]).points, [1, 0], '60 zu 53'); assert.deepEqual(end('zehn', [60, 40]).points, [0, 1], '60 zu 63'); assert.deepEqual(end('zehn', [60, 43]).points, [0, 1]); assert.match(end('zehn', [60, 43]).title.de, /66 geschafft/); assert.deepEqual(end('augen', [53, 40]).points, [0, 0], 'Gleichstand');
});

test('Vor dem Nachziehen zudrehen: Pause nach dem Stich, gespielt wird mit einer Karte weniger', () => {
  const lage = { options: { vorziehen: true }, haende: ['HA CA CT', 'CJ DJ SJ'], talon: 'HK DQ DK SQ', eyes: [20, 0], tricks: [1, 0] }; const t = duo(lage); play(t, 0, 'CT'); play(t, 1, 'CJ'); assert.equal(t.state.phase, 'vorher'); assert.deepEqual(verbs(t, 0), ['nachziehen', 'zu']); assert.deepEqual(t.legal(1), []);
  const zieh = duo(lage); play(zieh, 0, 'CT'); play(zieh, 1, 'CJ'); act(zieh, 0, 'nachziehen'); assert.equal(zieh.state.hands[0].length, 3); assert.equal(zieh.state.turn, 0);
  act(t, 0, 'zu'); assert.deepEqual(t.state.hands.map((h) => h.length), [2, 2]); play(t, 0, 'HA'); play(t, 1, 'DJ'); play(t, 0, 'CA'); play(t, 1, 'SJ'); assert.deepEqual(t.result.points, [0, 3], '32 + 13 + 13 sind nur 58, und der Gegner hatte keinen Stich');
  const verlierer = duo({ ...lage, haende: ['CJ CA', 'CT DJ'] }); play(verlierer, 0, 'CJ'); play(verlierer, 1, 'CT'); assert.deepEqual(verlierer.turns(), [1], 'gefragt wird der Sieger des Stichs');
  const stark = duo({ ...lage, haende: ['HA HT CA CT', 'CJ DJ SJ SQ'], talon: 'HK DQ DK DT ST SA', eyes: [22, 0] }); play(stark, 0, 'CT'); play(stark, 1, 'CJ'); assert.equal(think(stark, 0, brain, 3, makeRng(2)), 'zu', '34 Augen und drei sichere Stiche mit 32 und mehr');
});

test('Tauschen, wenn der Gegner zudreht: gefragt wird nur, wer den Trumpf-Buben hat', () => {
  const t = duo({ options: { nachtausch: true }, haende: ['SA ST CJ', 'HJ SQ CA'], talon: 'HA DJ DQ DK', eyes: [30, 0], tricks: [1, 0] }); t.act(0, 'zu'); assert.deepEqual([t.state.phase, t.turns()], ['nachtausch', [1]]); assert.deepEqual(verbs(t, 1), ['tauschen', 'weiter']); assert.deepEqual(t.state.known[1], ['HJ.0']);
  for (const s of [0, 1]) assert.deepEqual(game.view(game.determinize(t.state, s, makeRng(1)), s), game.view(t.state, s)); assert.equal(think(t, 1, brain, 3, makeRng(1)), 'tauschen');
  t.act(1, 'tauschen'); assert.equal(faces(t.state.hands[1]), 'SQ CA HA'); assert.deepEqual(t.turns(), [0]); assert.equal(t.state.closed.seat, 0);
  const ohne = duo({ options: { nachtausch: true }, haende: ['SA ST CJ', 'HQ SQ CA'], talon: 'HA DJ DQ DK' }); ohne.act(0, 'zu'); assert.deepEqual(ohne.turns(), [0]);
});

test('Zu dritt setzt der Geber aus: er bekommt dasselbe, gewinnt so aber nie die Partie', () => {
  const t = duo({ players: 3, haende: ['HA', 'CJ'], eyes: [60, 40], tricks: [4, 4], sum: [2, 0, 6] }); assert.deepEqual(t.state.who, [0, 1]); assert.equal(t.view(2).idle, true); assert.deepEqual(t.view(2).seats[2].badges[0].text.de, 'setzt aus'); assert.deepEqual(t.legal(2), []);
  play(t, 0, 'HA'); play(t, 1, 'CJ'); assert.deepEqual(t.result.points, [1, 0, 0], 'mit sechs Punkten muss der letzte selbst geholt werden'); assert.deepEqual(t.result.aside, [2]); assert.equal(t.over, false);
  const u = duo({ players: 3, haende: ['HA', 'CJ'], eyes: [60, 20], tricks: [4, 4], sum: [2, 0, 1] }); play(u, 0, 'HA'); play(u, 1, 'CJ'); assert.deepEqual(u.result.points, [2, 0, 2]); u.nextRound(); assert.deepEqual(u.state.who, [1, 2], 'der Geber wandert weiter'); assert.deepEqual(u.turns(), [1]);
  const rng = makeRng(8); const w = newTable({ ziel: 7, runter: true }, 3, 8); while (!w.over) { if (w.roundOver) { w.nextRound(); continue; } if (w.auto()) { w.runAuto(); continue; } const s = w.turns()[0]; assert.notEqual(s, w.dealer); const v = w.view(s); assert.ok(v.zones.some((z) => z.id === `hand${s}` && z.cards.every((c) => c.face))); w.act(s, think(w, s, brain, 1, rng)); } assert.ok(w.result.winners.some((s) => w.totals[s] >= 7));
});

test('Bauernschnapsen: drei Karten sehen, Trumpf rufen oder aufschlagen lassen, dann fünf Karten', () => {
  const t = newTable({ art: 'bauern' }, 4, 3); assert.deepEqual(t.state.hands.map((h) => h.length), [3, 3, 3, 3]); assert.deepEqual(t.turns(), [0]); assert.deepEqual(verbs(t, 0), ['ruf:C', 'ruf:S', 'ruf:H', 'ruf:D', 'auf']); const next = t.state.rest[0];
  t.act(0, 'auf'); assert.equal(t.state.trump, next[0]); assert.ok(JSON.stringify(t.view(1)).includes(next), 'die aufgeschlagene Karte sehen alle'); go(t); assert.deepEqual(t.state.hands.map((h) => h.length), [5, 5, 5, 5]); assert.equal(new Set(t.state.hands.flat()).size, 20); assert.ok(t.state.known[0].includes(next)); assert.deepEqual([t.state.phase, t.turns()], ['ansage', [0]]);
  const all = newTable({ art: 'bauern', rufen: 'alle' }, 4, 3); assert.equal(all.state.hands[0].length, 5); assert.ok(!verbs(all, 0).includes('auf')); all.act(0, 'ruf:S'); assert.equal(all.state.phase, 'ansage');
});

test('Ansagen: nur Höheres, Schnapser für den Rufer, Kontraschnapser für die Gegner', () => {
  const t = tisch({ haende: A4 }); const says = (s) => verbs(t, s).filter((x) => x.startsWith('ansage')).map((x) => x.slice(7)); assert.deepEqual(says(0), ['bettler', 'schnapser', 'land', 'bauernschnapser']);
  t.act(0, 'passe'); assert.deepEqual(says(1), ['bettler', 'land', 'kontraschnapser', 'kontrabauer']); t.act(1, 'ansage:land'); assert.deepEqual(t.state.spiel, { id: 'land', seat: 1 }); assert.deepEqual(says(2), [], 'der Partner des Rufers darf nichts Höheres'); assert.ok(verbs(t, 2).includes('kontra')); t.act(2, 'passe'); assert.deepEqual(says(3), ['kontraschnapser', 'kontrabauer']); t.act(3, 'passe'); assert.deepEqual(says(0), ['bauernschnapser']);
  t.act(0, 'passe'); assert.equal(t.state.phase, 'play'); assert.deepEqual(t.turns(), [1], 'wer ansagt, spielt aus'); assert.equal(t.view(0).facts[0].value.de, 'keiner');
  const ohne = tisch({ haende: A4, options: { bettler: 0, flecken: 'ohne' } }); assert.ok(!verbs(ohne, 0).includes('ansage:bettler')); ohne.act(0, 'ansage:schnapser'); assert.ok(!verbs(ohne, 1).includes('kontra'));
});

test('Normales Spiel zu viert: bedienen, stechen auch über den Partner, Augen zählen zusammen', () => {
  const t = quiet(tisch({ haende: A4 })); assert.deepEqual(t.turns(), [0]); play(t, 0, 'CJ'); assert.deepEqual(verbs(t, 1), ['CA', 'CK']); play(t, 1, 'CK'); assert.deepEqual(verbs(t, 2), ['CQ'], 'höher geht nicht, bedienen muss er'); play(t, 2, 'CQ'); assert.deepEqual(verbs(t, 3), ['CT']); play(t, 3, 'CT');
  assert.deepEqual([t.state.turn, t.state.eyes, t.state.tricks], [3, [0, 0, 0, 19], [0, 0, 0, 1]]); assert.equal(game.points(t.state, 1), 19);
  play(t, 3, 'SA'); play(t, 0, 'SJ'); assert.deepEqual(verbs(t, 1), ['HJ'], 'ohne Pik muss Trumpf her, obwohl der Partner führt'); play(t, 1, 'HJ'); assert.deepEqual(verbs(t, 2), ['SQ', 'SK'], 'wer bedienen kann, muss nicht trumpfen'); assert.match(t.view(2).why['HT.0'].de, /Pik bedienen/); play(t, 2, 'SQ');
  play(t, 1, 'DA'); assert.deepEqual(verbs(t, 2), ['DJ']); play(t, 2, 'DJ'); play(t, 3, 'DQ'); assert.deepEqual(verbs(t, 0), ['HA', 'HK', 'HQ']); play(t, 0, 'HQ'); assert.equal(game.points(t.state, 0), 19); assert.equal(t.state.eyes[0], 19);
  t.act(0, 'play:HK.0'); assert.equal(t.state.bonus[0], 0, 'die Dame ist schon weg'); assert.deepEqual(t.view(0).meters.map((m) => m.value), [19, 37], '19 und 18 bei den Gegnern'); assert.deepEqual(verbs(t, 1), ['CA', 'DT']);
});

test('Übertrumpfen: höherer Trumpf, wenn möglich, sonst ein niedriger', () => {
  const lage = (h2) => { const t = quiet(tisch({ haende: ['CA SJ', 'HT DJ', h2, 'CJ DQ'] })); play(t, 0, 'CA'); play(t, 1, 'HT'); return t; };
  assert.deepEqual(verbs(lage('HA HJ'), 2), ['HA']); const u = lage('HJ SQ'); assert.deepEqual(verbs(u, 2), ['HJ'], 'zu klein, aber Trumpf ist Pflicht'); assert.match(u.view(2).why['SQ.0'].de, /Trumpf/); play(u, 2, 'HJ'); assert.equal(u.state.limit[2].H, 5, 'mehr als der König kann er nicht mehr haben'); assert.equal(u.state.limit[2].C, -1);
});

test('Wertung im normalen Spiel: 66 mit Paar, drei ohne Stich, eins ab 33, Kontra und Re', () => {
  const lage = { haende: ['HK HQ SJ', 'CA CT DA', 'CK DJ DQ', 'ST SA DK'] }; const go3 = (more, talk) => { const t = tisch({ ...lage, ...more }); if (talk) talk(t); quiet(t); play(t, 0, 'HK'); return t.result; };
  assert.deepEqual(go3({ eyes: [15, 0, 11, 0], tricks: [1, 0, 1, 0] }).points, [3, 0, 3, 0], '26 vom Paar der Partner und 40 sind 66'); assert.deepEqual(go3({ eyes: [15, 10, 11, 20], tricks: [1, 0, 0, 1] }).points, [2, 0, 2, 0]); assert.deepEqual(go3({ eyes: [15, 13, 11, 20], tricks: [1, 0, 0, 1] }).points, [1, 0, 1, 0]);
  const k = go3({ eyes: [15, 13, 11, 20], tricks: [1, 0, 0, 1] }, (t) => { t.act(0, 'passe'); t.act(1, 'kontra'); assert.deepEqual(verbs(t, 2).slice(0, 2), ['passe', 'kontra']); t.act(2, 'kontra'); assert.equal(t.state.kontra, 4); }); assert.deepEqual(k.points, [4, 0, 4, 0]); assert.equal(k.lines.at(-1).value, '× 4');
  const nur = tisch({ ...lage, options: { flecken: 'kontra' } }); nur.act(0, 'passe'); nur.act(1, 'kontra'); assert.ok(!verbs(nur, 2).includes('kontra'));
});

test('Schnapser: drei Stiche allein und 66 Augen', () => {
  const say = (haende) => { const t = tisch({ haende }); t.act(0, 'ansage:schnapser'); return quiet(t); };
  const t = say(['HA HT HK HQ SJ', 'CA CJ DK SK DQ', 'CK HJ DT SA DJ', 'ST CT DA CQ SQ']); play(t, 0, 'HA'); play(t, 1, 'DQ'); play(t, 2, 'HJ'); play(t, 3, 'SQ'); assert.equal(game.points(t.state, 0), 19); play(t, 0, 'HK'); assert.equal(game.points(t.state, 0), 59); play(t, 1, 'CJ'); play(t, 2, 'DJ'); play(t, 3, 'CQ'); assert.ok(t.roundOver, '59 und 4 + 2 + 2 + 3 sind 70'); assert.deepEqual(t.result.points, [6, 0, 6, 0]);
  const v = say(['HA HK DJ CJ SJ', 'HJ CA CK DA DT', 'HT CQ SQ SK DQ', 'CT ST SA DK HQ']); play(v, 0, 'HK'); play(v, 1, 'HJ'); play(v, 2, 'HT'); play(v, 3, 'HQ'); assert.ok(v.roundOver, 'auch ein Stich des Partners macht den Schnapser kaputt'); assert.deepEqual(v.result.points, [0, 6, 0, 6]);
  const w = say(['HA HT HK CA SJ', 'HJ CJ DJ DQ SQ', 'HQ CQ SK DK SA', 'CK CT ST DT DA']); for (const c of ['HA HJ HQ CK', 'HK CJ CQ CT']) c.split(' ').forEach((x, i) => play(w, i, x)); assert.equal(game.points(w.state, 0), 20 + 19); 'HT DJ SK DT'.split(' ').forEach((x, i) => play(w, i, x)); assert.deepEqual(w.result.points, [0, 6, 0, 6], 'nach drei Stichen sind es 65, eins zu wenig');
});

test('Land, Bauernschnapser, Bettler: alle Stiche oder keiner, Trumpf nur beim Bauernschnapser', () => {
  const solo = (id, haende, seat, cards) => { const t = tisch({ haende }); while (t.turns()[0] !== seat) t.act(t.turns()[0], 'passe'); t.act(seat, `ansage:${id}`); quiet(t); for (const c of cards.split(' ')) play(t, t.turns()[0], c); return t; };
  const land = solo('land', ['CA CT', 'HJ HA', 'DJ DQ', 'CK CQ'], 0, 'CA HJ DJ CK CT HA DQ CQ'); assert.deepEqual(land.result.points, [9, 0, 9, 0], 'ohne Trumpf sticht Herz hier nicht');
  const bauer = solo('bauernschnapser', ['CA CT', 'HJ SJ', 'DJ DQ', 'CK CQ'], 0, 'CA HJ DJ CK'); assert.deepEqual(bauer.result.points, [0, 12, 0, 12], 'dieselben Karten, aber Trumpf sticht'); assert.match(bauer.result.title.de, /Bauernschnapser verloren: \{s0\}/);
  const kontra = solo('kontrabauer', ['SJ DJ', 'HA HT', 'HJ SQ', 'CK CQ'], 1, 'HA HJ CK SJ HT SQ CQ DJ'); assert.deepEqual(kontra.result.points, [0, 24, 0, 24]); assert.ok(kontra.over);
  const bettler = solo('bettler', ['CJ SJ', 'CQ SQ', 'CK SK', 'DA DT'], 0, 'CJ CQ CK DA SK DT SJ SQ'); assert.deepEqual(bettler.result.points, [4, 0, 4, 0]); const pech = solo('bettler', ['CA SJ', 'CQ SQ', 'CK SK', 'DA DT'], 0, 'CA CQ CK DA'); assert.deepEqual(pech.result.points, [0, 4, 0, 4]);
});

test('Farbenringerl und Herrenschnapser: zeigen genügt', () => {
  const t = tisch({ haende: ['HA HT HK HQ HJ', 'CA CT CK CQ CJ', 'SA ST SK SQ SJ', 'DA DT DK DQ DJ'] }); assert.ok(verbs(t, 0).includes('ansage:herrenschnapser') && !verbs(t, 0).includes('ansage:farbenringerl')); const u = Table.restore(JSON.parse(JSON.stringify(t.snapshot())), { game, manifest });
  t.act(0, 'ansage:herrenschnapser'); assert.deepEqual(t.result.points, [24, 0, 24, 0]); assert.ok(t.over); u.act(0, 'passe'); assert.equal(think(u, 1, brain, 1, makeRng(1)), 'ansage:farbenringerl'); u.act(1, 'ansage:farbenringerl'); assert.deepEqual(u.result.points, [0, 18, 0, 18]);
});

test('Zu viert selbst zählen: melden für beide Partner, falsch melden kostet', () => {
  const lage = { options: { zaehlen: 'selbst' }, haende: ['HK HQ SJ', 'CA CT DA', 'CK DJ DQ', 'ST SA DK'], tricks: [1, 0, 0, 1] }; const t = quiet(tisch({ ...lage, eyes: [15, 13, 11, 20] })); assert.equal(t.view(0).meters, null); assert.ok(verbs(t, 0).includes('melden')); t.act(0, 'play:HQ.0'); assert.equal(t.state.phase, 'paar'); t.act(0, 'melden'); assert.deepEqual(t.result.points, [1, 0, 1, 0]);
  const f = quiet(tisch({ ...lage, eyes: [15, 13, 10, 20] })); f.act(0, 'melden'); assert.deepEqual(f.result.points, [0, 2, 0, 2]); const s = quiet(tisch({ ...lage, options: { zaehlen: 'selbst', falsch: 'stand' }, eyes: [25, 13, 10, 20] })); s.act(0, 'melden'); assert.deepEqual(s.result.points, [0, 1, 0, 1], '35 Augen waren es immerhin');
});

test('Talonschnapsen: aufnehmen, zwei weglegen, einer gegen zwei', () => {
  const t = newTable({ art: 'talon' }, 3, 2); assert.equal(t.state.talon.length, 2); act(t, 0, 'ruf:H'); assert.equal(t.state.phase, 'ablegen'); assert.deepEqual(t.state.hands.map((h) => h.length), [8, 6, 6]); assert.ok(!verbs(t, 0).includes('weglegen')); const [a, b, c] = t.state.hands[0]; t.act(0, `wahl:${a}`); t.act(0, `wahl:${b}`); assert.ok(!t.legal(0).some((x) => x.id === `wahl:${c}`)); t.act(0, 'weglegen'); assert.deepEqual(t.state.weg, [a, b]); assert.deepEqual(t.state.hands.map((h) => h.length), [6, 6, 6]);
  const lage = { options: { abgelegt: 'rufer' }, haende: ['HA HK HQ', 'CA CT DA', 'DK SA ST'], weg: 'CK SQ', eyes: [0, 0, 0], tricks: [0, 0, 0] }; const u = quiet(tisch(lage)); play(u, 0, 'HA'); play(u, 1, 'CT'); play(u, 2, 'DK'); assert.equal(game.points(u.state, 0), 11 + 10 + 4 + 7, 'die abgelegten sieben Augen zählen mit'); assert.deepEqual(u.view(0).meters.map((m) => m.value), [32, 0]); assert.deepEqual(u.view(1).meters.map((m) => m.value), [0, 25], 'die Gegner sehen sie nicht');
  play(u, 0, 'HK'); assert.deepEqual(u.result.points, [3, 0, 0], '32 und 40'); assert.match(u.result.lines[2].label.de, /abgelegten/);
  const v = quiet(tisch({ ...lage, haende: ['CJ SJ', 'CA DA', 'CT SA'], eyes: [0, 25, 11], tricks: [0, 2, 1] })); play(v, 0, 'CJ'); play(v, 1, 'CA'); play(v, 2, 'CT'); play(v, 1, 'DA'); play(v, 2, 'SA'); play(v, 0, 'SJ'); assert.deepEqual(v.result.points, [0, 3, 3], 'beide Gegner bekommen die Punkte');
  const k = tisch({ haende: ['CJ SJ DJ', 'HA HK HT', 'CT SA SK'] }); k.act(0, 'passe'); k.act(1, 'ansage:kontraschnapser'); quiet(k); play(k, 1, 'HA'); play(k, 2, 'SK'); play(k, 0, 'CJ'); play(k, 1, 'HK'); play(k, 2, 'SA'); play(k, 0, 'DJ'); play(k, 1, 'HT'); play(k, 2, 'CT'); play(k, 0, 'SJ'); assert.deepEqual(k.result.points, [6 * 2, 0, 12], '11 + 4 + 2, dann 4 + 11 + 2 und 10 + 10 + 2: 56 reichen nicht'); assert.equal(k.result.winners.length, 2);
});

test('Foul zu viert: das Spiel gehört den anderen, Ansagen mit vollem Wert', () => {
  const t = quiet(tisch({ haende: A4 })); game.foul(t.state, 1); assert.deepEqual(game.result(t.state).points, [2, 0, 2, 0]); const u = tisch({ haende: A4 }); u.act(0, 'ansage:schnapser'); quiet(u); game.foul(u.state, 2); assert.deepEqual(game.result(u.state).points, [0, 6, 0, 6]);
});

test('Geheim bleibt geheim: gedachte Verteilungen passen zu allem, was der Sitz weiß', () => {
  for (const [art, n] of [['bauern', 4], ['talon', 3]]) for (let seed = 1; seed <= 25; seed++) {
    const t = newTable({ art, zaehlen: seed % 3 ? 'tisch' : 'selbst' }, n, seed); const rng = makeRng(seed);
    while (!t.roundOver) {
      if (t.auto()) { t.runAuto(); continue; }
      for (let s = 0; s < n; s++) {
        const json = JSON.stringify(t.view(s)); const secret = [...t.state.hands.flatMap((h, i) => (i === s ? [] : h)), ...t.state.rest, ...t.state.talon, ...t.state.weg].filter((c) => c !== t.state.up); for (const c of secret) assert.ok(!json.includes(`"${c}"`), `Sitz ${s} sieht ${c}`);
        const d = game.determinize(t.state, s, rng); assert.ok(!d.loose); assert.deepEqual(game.view(clone(d), s), game.view(t.state, s)); assert.deepEqual(game.legal(d, s), game.legal(t.state, s)); assert.deepEqual([d.hands, d.rest, d.talon, d.weg].flat(2).sort(), [t.state.hands, t.state.rest, t.state.talon, t.state.weg].flat(2).sort());
        for (let o = 0; o < n; o++) { assert.equal(d.hands[o].length, t.state.hands[o].length); for (const c of t.state.known[o]) assert.ok(d.hands[o].includes(c)); for (const c of t.state.hands[o]) assert.ok('789JQKTA'.indexOf(c[1]) <= t.state.limit[o][c[0]], 'die echten Karten passen zum Wissen'); }
        if (s === t.state.caller) assert.deepEqual(d.weg, t.state.weg);
      }
      const s = t.turns()[0]; const id = rng.pick(t.legal(s)).id; assert.ok(game.explain(t.state, s, id).de); t.act(s, id);
    }
  }
});

test('KI: ruft vernünftig, sagt Sicheres an, bleibt sonst still und legt Schwaches weg', () => {
  const rng = makeRng(4); const ruf = newTable({ art: 'bauern' }, 4); ruf.state.hands = ['HA HT CJ', 'CA CK DK', 'DT DA SQ', 'SA SJ CQ'].map(ids); ruf.state.rest = ids('HK HQ HJ CT DQ DJ SK ST'); assert.equal(think(ruf, 0, brain, 3, rng), 'ruf:H');
  assert.match(think(tisch({ haende: ['HA HT HK HQ CA', 'CJ CK DK SK DQ', 'CT HJ DT SA DJ', 'ST CQ DA SJ SQ'] }), 0, brain, 3, rng), /bauernschnapser/, 'alle fünf Stiche sind sicher'); assert.match(think(tisch({ haende: ['CJ SJ DJ CQ SQ', 'HA CK DK SK DQ', 'CT HJ DT SA HT', 'ST CA DA HK HQ'] }), 0, brain, 3, rng), /bettler/); assert.equal(think(tisch({ haende: ['HT CK SK DQ SQ', 'HA HK CJ DK DT', 'CT HJ CA SA HQ', 'ST CQ DA SJ DJ'] }), 0, brain, 3, rng), 'passe');
  const wins = quiet(tisch({ haende: ['HK HQ SJ', 'CA CT DA', 'CK DJ DQ', 'ST SA DK'], eyes: [15, 13, 11, 20], tricks: [1, 0, 0, 1] })); for (const level of [1, 2, 3]) assert.match(think(wins, 0, brain, level, rng), /H[KQ]/);
  const t = newTable({ art: 'talon' }, 3); Object.assign(t.state, { phase: 'ablegen', trump: 'S', hands: ['SA ST SJ HA HK HQ DJ CJ', 'SK CA CK DT DQ CQ', 'SQ DA DK CT HT HJ'].map(ids), rest: [], talon: [] }); const weg = [think(t, 0, brain, 3, rng)]; t.act(0, weg[0]); weg.push(think(t, 0, brain, 3, rng)); t.act(0, weg[1]); assert.ok(weg[0] !== weg[1] && weg.every((x) => /J\.0$/.test(x)), `zwei Buben, nicht ${weg}`); assert.equal(think(t, 0, brain, 3, rng), 'weglegen');
});

test('KI spielt ganze Partien in allen Spielarten zu Ende', () => {
  for (const [options, n] of [[{ art: 'bauern', zielbauern: 12 }, 4], [{ art: 'talon', zielbauern: 12, zaehlen: 'selbst', bummerl: 2 }, 3], [{ scharf: true, vorziehen: true, nachtausch: true, schluss: 'zehn', ziel: 3 }, 2]]) for (const level of [1, 2]) {
    const t = newTable(options, n, 6); const rng = makeRng(6); while (!t.over) { if (t.roundOver) t.nextRound(); else if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; const id = think(t, s, { choose: (x) => { const a = brain.choose(x); assert.ok(x.legal.some((l) => l.id === a), a); return a; } }, level, rng); t.act(s, id); } }
    assert.ok(Math.max(...t.totals) >= t.goal);
  }
});
