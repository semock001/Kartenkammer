/* Regeln von Speed und Spit: Anlegen, Nachziehen, neue Karten, Hausregeln, Echtzeit, abwechselnde Züge, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, Runner, LiveClock, livePace, kit, think, makeRng, defaultOptions } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/speed/game.js';
import makeBrain from '../packs/games/speed/ai.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../packs/games/speed/${f}`, import.meta.url)));
const manifest = read('paket.json'); const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (options = {}, seed = 1, rounds = 1) => new Table({ game, manifest, players: 2, options: { ...defaultOptions(manifest), ...options }, seed, rounds, dealer: 1 });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const all = (s) => [...s.hands.flat(2), ...s.zieh.flat(), ...s.reserve.flat(), ...s.mitte.flat()];
const settle = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); };
/** Lage bauen. Bei Speed ist hand[s] eine Liste einzelner Karten, bei Spit eine Liste von Reihen. */
function setup({ hand, zieh = ['', ''], mitte, reserve }, options = {}) {
  const t = newTable(options); const s = t.state; s.phase = 'play'; s.hands = hand.map((h) => (Array.isArray(h) ? h.map(ids) : h.split(' ').map((c) => (c === '-' ? [] : ids(c))))); s.zieh = zieh.map(ids); s.mitte = mitte.map(ids); if (reserve) s.reserve = reserve.map(ids); s.dran = 0;
  s.wer = s.ablauf === 'zugleich' ? null : 0; s.nichts = ![0, 1].some((x) => game.busy(s, x)); return t;
}
const plays = (t, s = 0) => t.legal(s).filter((a) => a.id.startsWith('leg:')).map((a) => a.id);
const begin = (t) => { t.act(0, 'los'); t.act(1, 'los'); settle(t); };

test('Geben bei Speed: fünf auf die Hand, 15 im Stapel, zweimal sechs daneben, dann werden zwei aufgedeckt', () => {
  const t = newTable(); const s = t.state; assert.equal(new Set(all(s)).size, 52); assert.deepEqual([game.inHand(s, 0), s.zieh[0].length, s.reserve[0].length, s.mitte.flat().length], [5, 15, 6, 0]);
  assert.deepEqual(t.turns(), [0, 1]); t.act(1, 'los'); assert.deepEqual(t.turns(), [0]); t.act(0, 'los'); assert.equal(t.auto().id, 'zaehlen'); t.runAuto(); assert.equal(t.view(0).prompt.de, 'Zwei'); t.runAuto(); t.runAuto(); assert.equal(s.phase, 'play'); assert.ok(s.mitte.every((m) => m.length >= 1));
  const v = newTable({ mitte: 4, hand: 7, joker: 4 }).state; assert.equal(all(v).length, 56); assert.deepEqual([v.mitte.length, v.reserve.length, v.zieh[1].length], [4, 4, 15]); assert.equal(newTable({ stapel: 10 }).state.zieh[0].length, 10);
});

test('Es passt genau eins höher oder niedriger, das Ass verbindet König und Zwei', () => {
  const lage = { hand: ['H6 S8 D2 CK H7', 'D3 HQ CT H8 S3'], zieh: ['C9', 'C8'], mitte: ['C7', 'SA'] };
  assert.deepEqual(plays(setup(lage)), ['leg:H6.0', 'leg:S8.0', 'leg:D2.0', 'leg:CK.0']);
  assert.deepEqual(plays(setup(lage, { kreis: false })), ['leg:H6.0', 'leg:S8.0', 'leg:D2.0'], 'ohne Kreislauf');
  assert.deepEqual(plays(setup(lage, { gleich: true })), ['leg:H6.0', 'leg:S8.0', 'leg:D2.0', 'leg:CK.0', 'leg:H7.0'], 'gleiche Werte');
  assert.equal(setup(lage).view(0).board.why['H7.0'].de, 'Passt nur auf 6 oder 8');
});

test('Joker passen immer, und auf sie passt alles', () => {
  const t = setup({ hand: ['X1 S8 D2 CK H7', 'D3 HQ CT H8 S3'], mitte: ['C4', 'S5'] }, { joker: 2 }); assert.deepEqual(plays(t), ['leg:X1.0', 'leg:X1.0>m1']); t.act(0, 'leg:X1.0>m1'); assert.equal(plays(t).filter((x) => !x.includes('>')).length, 4);
});

test('Nachgezogen wird sofort auf denselben Platz', () => {
  const t = setup({ hand: ['H6 S9 D2', 'D3 HQ CT'], zieh: ['C9 DJ', 'C8'], mitte: ['C7', 'S4'] }); t.act(0, 'leg:H6.0'); assert.deepEqual(t.state.hands[0].map((p) => p[0]), ['DJ.0', 'S9.0', 'D2.0']); assert.deepEqual(t.state.mitte[0], ['C7.0', 'H6.0']);
  const s = setup({ hand: ['H6 S9 D2', 'D3 HQ CT'], zieh: ['C9 DJ', 'C8'], mitte: ['C7', 'S4'] }, { nachziehen: 'selbst' }); assert.ok(!s.legal(0).some((a) => a.id === 'ziehen')); s.act(0, 'leg:H6.0'); assert.deepEqual(s.state.hands[0][0], []); s.act(0, 'ziehen'); assert.deepEqual(s.state.hands[0][0], ['DJ.0']);
});

test('Beide dürfen jederzeit, und ein Tipp meint die Karte, nicht den Stand', () => {
  const t = setup({ hand: ['H6 S9 D2', 'D8 HQ CT'], mitte: ['C7', 'S5'] }); assert.deepEqual(t.turns(), [0, 1]); const tip = t.legal(0).find((a) => a.card === 'H6.0').id;
  t.act(1, 'leg:D8.0'); t.act(0, tip); assert.deepEqual(t.state.mitte[1], ['S5.0', 'H6.0'], 'der andere Stapel tut es auch'); assert.throws(() => t.act(0, tip));
});

test('Passt eine Karte auf beide Stapel, wählt der Tipp den mit der besseren Folge, ziehen darf man selbst', () => {
  const t = setup({ hand: ['H6 H8 D2', 'D8 HQ CT'], mitte: ['C7', 'S5'] }); assert.equal(t.legal(0)[0].zone, 'm1', 'auf der Sieben bleibt Platz für die Acht'); assert.equal(t.legal(0)[1].id, 'leg:H6.0>m0'); assert.equal(t.legal(0)[1].drag, true); t.act(0, 'leg:H6.0>m0'); assert.equal(t.state.mitte[0].length, 2);
});

test('Geht nichts mehr, kommen neue Karten, ist der Nachschub leer, wird die Mitte neu verteilt', () => {
  const t = setup({ hand: ['H6 H9', 'S6 S9'], mitte: ['CK', 'SQ'], reserve: ['C2 C5', 'D2 DT'] }); assert.equal(t.auto().id, 'neu'); assert.equal(t.view(0).prompt.de, 'Nichts passt. Gleich kommen neue Karten'); t.runAuto(); assert.deepEqual(t.state.mitte.map((m) => m.at(-1)), ['C5.0', 'DT.0']);
  const u = setup({ hand: ['H6 H9', 'S6 S9'], mitte: ['CK C2', 'SQ D2'], reserve: ['', ''] }); u.runAuto(); assert.equal(all(u.state).length, 8); assert.ok(u.state.mitte.every((m) => m.length === 1)); assert.ok(u.state.reserve.every((r) => r.length === 1));
  const v = setup({ hand: ['H6 H9', 'S6 S9'], zieh: ['C5', 'D8 DT'], mitte: ['CK', 'SQ'], reserve: ['', ''] }, { nachschub: 'eigen' }); v.runAuto(); assert.deepEqual(v.state.mitte.map((m) => m.at(-1)), ['C5.0', 'DT.0'], 'vom eigenen Stapel'); assert.deepEqual(v.state.zieh.map((z) => z.length), [0, 1]);
  const w = newTable({ nachschub: 'eigen' }).state; assert.deepEqual([w.zieh[0].length, w.reserve[0].length], [20, 1]);
});

test('Wer nichts mehr hat, gewinnt sofort', () => {
  const lage = { hand: ['H6 -', 'S6 S9 D2'], zieh: ['', 'D8 DT'], mitte: ['C7', 'SQ'] }; const t = setup(lage); t.act(0, 'leg:H6.0'); assert.deepEqual(t.result.points, [1, 0]); assert.equal(t.result.title.de, 'Alle Karten weg: {s0}');
  const p = setup(lage, { wertung: 'rest' }); p.act(0, 'leg:H6.0'); assert.deepEqual(p.result.points, [5, 0]);
  const r = setup(lage, { rufen: true }); r.act(0, 'leg:H6.0'); assert.equal(r.roundOver, false); assert.ok(r.turns().includes(0)); assert.equal(r.legal(0)[0].id, 'rufen'); r.act(0, 'rufen'); assert.deepEqual(r.result.winners, [0]);
});

test('Erfolge: vier Karten am Stück und ein überrannter Gegner', () => {
  const t = setup({ hand: ['H6 H5 H4 H3', 'S9 ST SJ SQ SK'], zieh: ['', 'D8 DT DJ DQ DK'], mitte: ['C7', 'C2'] }); for (const c of ['H6', 'H5', 'H4', 'H3']) t.act(0, plays(t).find((x) => x.startsWith(`leg:${c}`))); assert.deepEqual(t.result.feats, [['vier', 'ueberrannt'], []]); t.state.lauf = [8, 0]; assert.deepEqual(game.result(t.state).feats[0], ['vier', 'acht', 'ueberrannt']);
  const u = setup({ hand: ['H6', 'S9'], mitte: ['C7', 'C2'] }); u.act(0, 'leg:H6.0'); assert.deepEqual(u.result.feats, [['knapp'], []]);
});

test('Vier Stapel in der Mitte', () => { const t = newTable({ mitte: 4 }, 3); begin(t); assert.equal(t.view(0).zones.filter((z) => /^m\d/.test(z.id)).length, 4); assert.ok(t.state.mitte.every((m) => m.length)); });

const SPIT = { hand: [['H5', 'C9 S6', 'D8'], ['HJ', 'C3 S8', 'H2']], zieh: ['C2 H4', 'H6 CT'], mitte: ['H7', 'SK'] };
test('Spit: fünf Reihen mit einer bis fünf Karten, nur die oberste ist offen', () => {
  const t = newTable({ art: 'spit' }); assert.deepEqual(t.state.hands[0].map((p) => p.length), [1, 2, 3, 4, 5]); assert.deepEqual(t.state.zieh.map((z) => z.length), [11, 11]); begin(t); assert.equal(all(t.state).length, 52);
  const v = t.view(0); const open = v.zones.filter((z) => /^h/.test(z.id)).flatMap((z) => z.cards).filter((c) => c.face); assert.equal(open.length, 10, 'auch die offenen Karten des anderen sind zu sehen'); assert.ok(!JSON.stringify(v).includes(t.state.hands[0][4][0]));
});
test('Spit: Unter jeder Karte kommt die nächste hervor, auf freie Plätze darf man rücken', () => {
  const t = setup(SPIT, { art: 'spit' }); assert.ok(!t.legal(0).some((a) => a.id.startsWith('rueck'))); t.act(0, 'leg:S6.0'); assert.ok(plays(t).includes('leg:H5.0')); t.act(0, 'leg:H5.0'); assert.deepEqual(t.state.hands[0].map((p) => p.length), [0, 1, 1], 'nichts zum Rücken, alle Reihen haben nur eine Karte');
  const u = setup({ ...SPIT, hand: [['', 'C9 SQ', 'D3'], SPIT.hand[1]] }, { art: 'spit' }); const a = u.legal(0).find((x) => x.id === 'rueck:SQ.0'); assert.equal(a.zone, 'h0.0'); assert.equal(a.drag, true, 'die Dame passt auf den König, also legt der Tipp sie dorthin'); u.act(0, 'rueck:SQ.0'); assert.deepEqual(u.state.hands[0].map((p) => p.map((c) => c.slice(0, 2)).join(' ')), ['SQ', 'C9', 'D3']);
});
test('Spit: gleiche Karten zusammenlegen', () => {
  const lage = { ...SPIT, hand: [['H5', 'C9 S5', 'D3'], SPIT.hand[1]] }; assert.ok(!setup(lage, { art: 'spit' }).legal(0).some((a) => a.id.startsWith('rueck'))); const t = setup(lage, { art: 'spit', zusammen: true }); t.act(0, 'rueck:H5.0'); assert.deepEqual(t.state.hands[0].map((p) => p.length), [0, 3, 1]); assert.ok(!t.legal(0).some((a) => a.id === 'rueck:H5.0'), 'nicht gleich wieder zurück');
});
test('Spit: Wer leer ist, greift nach einem Stapel, der andere bekommt den Rest, dann wird neu ausgelegt', () => {
  const lage = { hand: [['H6'], ['HJ', 'C3 S8']], zieh: ['C2 H4', 'H9 CT'], mitte: ['H7', 'SK SQ SJ'] }; const t = setup(lage, { art: 'spit' }); t.act(0, 'leg:H6.0'); assert.equal(t.state.phase, 'klopf'); assert.deepEqual(t.turns(), [0, 1]); assert.equal(t.legal(0)[0].title.de, 'Stapel mit 2 Karten nehmen');
  t.act(1, 'klopf:0'); assert.equal(t.state.lage, 2); assert.equal(game.left(t.state, 1), 7, 'der Schnellere hat den kleinen'); assert.equal(game.left(t.state, 0), 5); assert.equal(t.state.phase, 'bereit');
  const z = setup({ hand: [['H6'], ['HJ']], zieh: ['', 'H9 CT'], mitte: ['', 'H7'] }, { art: 'spit' }); z.act(0, 'leg:H6.0'); z.act(0, 'klopf:0'); assert.deepEqual(z.result.winners, [0], 'keine einzige Karte mehr'); assert.equal(z.result.lines[1].value.de, '5 Karten');
  const k = setup(lage, { art: 'spit', spitende: 'eins' }); k.act(0, 'leg:H6.0'); assert.deepEqual(k.result.winners, [0]);
  const beide = setup({ hand: [['H6'], ['HJ']], zieh: ['', ''], mitte: ['H2', 'S4'] }, { art: 'spit' }); beide.runAuto(); assert.equal(beide.state.phase, 'klopf', 'niemand hat noch etwas zum Aufdecken');
});

test('Abwechselnd: eine Karte je Zug, wer nicht kann, setzt aus', () => {
  const t = setup({ hand: ['H6 S9 D2', 'D3 HQ CT'], zieh: ['', ''], mitte: ['C7', 'S4'] }, { ablauf: 'wechsel' }); assert.deepEqual(t.turns(), [0]); assert.deepEqual(t.legal(1), []); t.act(0, 'leg:H6.0'); assert.deepEqual(t.turns(), [1]); assert.equal(t.live(0), null); assert.equal(t.view(0).live, undefined);
  t.act(1, 'leg:D3.0'); assert.deepEqual(t.turns(), [0]); t.act(0, 'leg:D2.0'); assert.equal(t.auto().id, 'neu', 'keiner kann'); const n = newTable({ ablauf: 'wechsel' }); assert.equal(n.auto().id, 'zaehlen', 'ohne „Los!“');
});
test('In Folgen: weiterlegen, solange es passt, oder aufhören', () => {
  const t = setup({ hand: ['H6 S5 D8', 'D7 HQ CT'], zieh: ['', ''], mitte: ['C7', 'S2'] }, { ablauf: 'kette' }); assert.ok(!t.legal(0).some((a) => a.id === 'genug')); t.act(0, 'leg:H6.0'); assert.deepEqual(t.turns(), [0]); assert.ok(t.legal(0).some((a) => a.id === 'genug')); t.act(0, 'genug'); assert.deepEqual(t.turns(), [1]);
  const u = setup({ hand: ['H6 S5 D9', 'S4 HQ CT'], zieh: ['', ''], mitte: ['C7', 'S2'] }, { ablauf: 'kette' }); u.act(0, 'leg:H6.0'); u.act(0, 'leg:S5.0'); assert.deepEqual(u.turns(), [1]);
});

test('Ohne Spielhilfe: „Bei mir geht nichts“, falsche Karten kosten beim Foul eine Karte', () => {
  const lage = { hand: ['H6 S9 D2', 'D3 HQ CT'], zieh: ['C2', 'D4 D5 D6'], mitte: ['C7', 'S4'] }; const t = setup(lage); assert.equal(t.legal(0).at(-1).plain, true); t.act(0, 'nichts'); assert.deepEqual(t.turns(), [1]); t.act(1, 'leg:D3.0'); assert.ok(t.turns().includes(0), 'neue Lage, neuer Versuch');
  const f = setup(lage); f.setHelp(0, 'faul'); assert.deepEqual(f.tries(0).map((a) => a.card), ['S9.0', 'D2.0'], 'nur eigene Karten'); const e = f.attempt(0, '?S9.0'); assert.equal(e[0].type, 'foul'); assert.deepEqual(f.state.zieh.map((z) => z.length), [2, 2]);
});

test('Echtzeit: Jede Stärke hat ihr Tempo, und wer schon lauert, ist schneller', () => {
  const t = setup({ hand: ['H6 S9 D2', 'D3 HQ CT'], mitte: ['C7', 'S4'] }); const [a, b, c] = [1, 2, 3].map((l) => t.live(1, l).wait); assert.ok(a > b && b > c); t.state.lauert[1] = false; assert.ok(t.live(1, 2).wait > b); assert.ok(setup({ hand: ['H6', 'D3'], mitte: ['C7', 'S4'] }, { tempo: 'ruhig' }).live(1, 2).wait > b * 1.5); assert.equal(livePace(4), 2); assert.equal(livePace(0.25), 1);
  const clock = new LiveClock(makeRng(2)); const only = (s) => (s === 1 ? 2 : null); const first = clock.next(t, only, 0); t.act(0, 'leg:H6.0'); const after = clock.next(t, only, 200); assert.ok(after.at >= first.at, 'der Zug des anderen stellt den Wecker nicht vor'); assert.ok(after.at < first.at + 2000, 'und nicht von vorn');
  const near = clock.next(t, only, first.at - 10).at; t.state.mitte[0].push('CK.0'); const late = clock.next(t, only, first.at - 5).at; assert.ok(late >= near + 100, 'auf eine neue Lage muss auch die KI erst reagieren');
});

test('Runner: Die KI legt, während der Mensch nichts tut, und das Menü hält alles an', async () => {
  const table = newTable({ tempo: 'blitz' }, 4); const seats = [{ kind: 'human' }, { kind: 'ai', level: 3, brain }]; const r = new Runner({ table, seats, pace: 1 }); r.start(); await new Promise((ok) => { setTimeout(ok, 1900); }); assert.deepEqual(table.state.bereit, [false, true]); r.act(0, 'los'); r.halt(true); const n = table.moves; await new Promise((ok) => { setTimeout(ok, 700); }); assert.equal(table.moves, n); r.halt(false);
  await new Promise((ok) => { setTimeout(ok, 1800); }); assert.equal(table.state.phase, 'play'); const before = table.state.taten[1]; const busy = table.turns().includes(1); await new Promise((ok) => { setTimeout(ok, 2500); }); r.stop(); assert.ok(table.state.taten[1] > before || !busy);
});

test('Gedachte Verteilungen: Hand bleibt, Verdecktes wird gemischt', () => {
  const rng = makeRng(2); const t = newTable({}, 4); begin(t); for (let i = 0; i < 10; i++) { const d = t.sample(0, rng); assert.deepEqual(d.hands[0], t.state.hands[0]); assert.deepEqual(d.mitte, t.state.mitte); assert.equal(new Set(all(d)).size, 52); }
  const s = newTable({ art: 'spit' }, 4); begin(s); const d = s.sample(0, rng); assert.deepEqual(d.hands.map((h) => h.map((p) => p.at(-1))), s.state.hands.map((h) => h.map((p) => p.at(-1))));
});

test('KI: nur Erlaubtes mit allen Hausregeln, kommt immer zum Ende', () => {
  const rng = makeRng(3); const sets = [{}, { art: 'spit' }, { nachziehen: 'selbst', rufen: true, nachschub: 'eigen' }, { mitte: 4, hand: 7, joker: 4, gleich: true, kreis: false }, { art: 'spit', zusammen: true, joker: 2, spitende: 'eins' }, { ablauf: 'wechsel' }, { ablauf: 'kette', art: 'spit' }];
  sets.forEach((o, g) => { const t = newTable(o, g + 2); const clock = new LiveClock(rng); let now = 0; let n = 0; while (!t.over && n++ < 6000) { if (t.auto()) { t.runAuto(); continue; } const x = t.live() ? clock.next(t, () => 1 + (g % 3), now) : { seat: t.turns()[0], at: now }; now = x.at; clock.done(x.seat); const id = think(t, x.seat, brain, 1 + (g % 3), rng); assert.ok(t.legal(x.seat).some((a) => a.id === id)); t.act(x.seat, id); } assert.ok(t.over, JSON.stringify(o)); });
});
test('KI: plant Folgen, greift nach dem kleineren Stapel', () => {
  const rng = makeRng(3); for (let i = 0; i < 10; i++) { const t = setup({ hand: ['H8 H6 H5 H4', 'D3 HQ CT'], mitte: ['C7', 'SQ'] }); assert.equal(think(t, 0, brain, 3, rng), 'leg:H6.0'); assert.equal(think(t, 0, brain, 2, rng), 'leg:H6.0'); }
  const k = setup({ hand: [['H6'], ['HJ', 'C3 S8']], zieh: ['C2 H4', 'H9 CT'], mitte: ['H7', 'SK SQ SJ'] }, { art: 'spit' }); k.act(0, 'leg:H6.0'); assert.equal(think(k, 1, brain, 3, rng), 'klopf:0');
});
test('KI im Wettstreit: Die schnellere Stufe gewinnt meistens', () => {
  const rng = makeRng(6); let won = 0; for (let g = 0; g < 30; g++) { const t = newTable({}, 10 + (g >> 1)); const strong = (s) => (s + g) % 2 === 0; const clock = new LiveClock(rng); let now = 0; while (!t.over) { const a = t.auto(); if (a) { now += a.delay; t.runAuto(); continue; } const x = clock.next(t, (s) => (strong(s) ? 3 : 2), now); now = Math.max(now, x.at); clock.done(x.seat); t.act(x.seat, think(t, x.seat, brain, strong(x.seat) ? 3 : 2, rng)); } if (strong(t.result.winners[0])) won += 1; } assert.ok(won >= 21, `${won} von 30`);
});

/* Stufe 4 mit fester Zahl gedachter Partien, damit nichts an der Rechenzeit hängt. */
const profi = makeBrain(kit, { most: 60, live: 1e6, ruhe: 1e6 });
test('Profi: zieht in jeder Spielart richtig, hängt nicht und bleibt menschlich schnell', async () => {
  const rng = makeRng(4); const sets = [{}, { art: 'spit' }, { nachziehen: 'selbst', rufen: true, nachschub: 'eigen' }, { mitte: 4, hand: 7, joker: 4, gleich: true }, { art: 'spit', zusammen: true, joker: 2, spitende: 'eins' }, { ablauf: 'wechsel' }, { ablauf: 'kette', art: 'spit' }, { ablauf: 'kette', wertung: 'rest' }]; const quick = makeBrain(kit, { most: 4, live: 1e6, ruhe: 1e6 });
  sets.forEach((o, g) => { const t = newTable(o, g + 20); const clock = new LiveClock(rng); let now = 0; let n = 0; while (!t.over && n++ < 6000) { if (t.auto()) { t.runAuto(); continue; } const x = t.live() ? clock.next(t, () => 4, now) : { seat: t.turns()[0], at: now }; now = x.at; clock.done(x.seat); const id = think(t, x.seat, quick, 4, rng, { ms: 1e6 }); assert.ok(t.legal(x.seat).some((a) => a.id === id)); t.act(x.seat, id); } assert.ok(t.over, JSON.stringify(o)); });
  const t = setup({ hand: ['H6 S9 D2', 'D3 HQ CT'], mitte: ['C7', 'S4'] }); const l = t.live(0, 4); assert.ok(l.wait < t.live(0, 3).wait && l.wait >= 450 && l.react >= 200, 'schneller als stark, aber kein Automat');
  const r = newTable({}, 9); await new Promise((done) => { const run = new Runner({ table: r, pace: 0, seats: [0, 1].map(() => ({ kind: 'ai', level: 4, brain: quick })), onUpdate: () => { if (r.roundOver) { run.stop(); done(); } } }); run.start(); }); assert.ok(r.over);
});
test('Profi: sieht die lange Folge und nimmt dem anderen bei Spit den Stapel weg', () => {
  const rng = makeRng(3); const t = setup({ hand: ['H6 H9 H8', 'D3 HQ CT D5'], zieh: ['', 'C4 C8'], mitte: ['C7', 'S5'] }, { ablauf: 'kette' }); while (!t.roundOver && t.turns()[0] === 0) t.act(0, think(t, 0, profi, 4, rng, { ms: 1e6 })); assert.deepEqual(t.result?.winners, [0], 'die Sechs muss auf die Fünf, sonst bleiben Acht und Neun liegen');
  const s = setup({ hand: [['H8', 'S3'], ['D6']], zieh: ['C2 C9 S5', 'H9'], mitte: ['H7', 'S2'] }, { art: 'spit', spitende: 'eins', ablauf: 'wechsel' }); assert.equal(think(s, 0, profi, 4, rng, { ms: 1e6 }), 'leg:H8.0', 'sonst legt der andere seine letzte Karte auf die Sieben');
});

test('Lektionen laufen durch', () => { for (const l of read('lektionen.json').lessons) assert.deepEqual(runLesson({ game, manifest, brain }, l), []); });
