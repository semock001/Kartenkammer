import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, think, makeRng, validateManifest, playerCounts, clone, seatNames, defaultOptions } from '../core/runtime.js';
import makeGame from '../packs/games/baccarat/game.js';
import makeBrain from '../packs/games/baccarat/ai.js';
import { runLesson } from '../tools/lektionen.mjs';

const folder = new URL('../packs/games/baccarat/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = makeGame(kit);
const brain = makeBrain(kit);

/* ------------------------------------------------------------------ */
/* Hilfen: eigene Zählweise, unabhängig vom Spiel                       */
/* ------------------------------------------------------------------ */
const cardsIn = (text) => text.match(/.{4}/g) || [];
const points = (cards) => cards.reduce((n, c) => n + (c[1] === 'A' ? 1 : /\d/.test(c[1]) ? Number(c[1]) : 0), 0) % 10;
const newTable = (players = 1, options = {}, extra = {}) => new Table({ game, manifest, players, rounds: 1, seed: 3, dealer: 0, options: { verbrennen: 'nein', ...options }, ...extra });
const ids = (table, seat = 0) => table.legal(seat).map((a) => a.id);
const say = (text) => seatNames(text.de, (i) => `S${i}`);

/** Legt fest, welche Karten als Nächstes kommen: Punto, Banco, Punto, Banco, dann die dritten Karten. */
function rig(table, faces) {
  const s = table.state; const top = faces.split(' ').filter(Boolean).map((f) => { const all = cardsIn(s.stock); const card = all.findLast((c) => c.startsWith(f)); assert.ok(card, f); s.stock = all.filter((c) => c !== card).join(''); return card; });
  s.stock += top.reverse().join(''); return table;
}
/** Führt alles aus, was der Tisch von selbst tut. until: vor dieser Phase anhalten. */
function flow(table, until) { const events = []; while (table.auto() && table.state.phase !== until) events.push(...table.runAuto()); return events; }
/** Setzt für einen Sitz, bets: { feld: münzen }, in Jetons zu 20. */
function bet(table, bets = {}, seat = 0) {
  if (!Object.keys(bets).length) { table.act(seat, 'aussetzen'); return table; }
  for (const [f, n] of Object.entries(bets)) { for (const c of [100, 40, 20]) { if (!ids(table, seat).includes(`chip:${c}`)) continue; while (n - (table.state.bets[seat][f] || 0) >= c) { table.act(seat, `chip:${c}`); table.act(seat, `auf:${f}`); } } assert.equal(table.state.bets[seat][f], n); }
  table.act(seat, 'fertig'); return table;
}
/** Ein Coup allein: Karten festlegen, setzen, aufdecken. */
function coup(bets, faces, options = {}, table = newTable(1, options)) { bet(rig(table, faces), bets); flow(table); return table; }
const delta = (bets, faces, options) => coup(bets, faces, options).state.delta[0];

/** Spielt eine Partie. pick(table, sitz) liefert die Aktion, watch(table, events) läuft nach jedem Schritt. */
function play(table, pick, watch = () => {}) {
  for (let guard = 0; !table.over; guard++) {
    assert.ok(guard < 20000, 'die Partie endet nicht'); let events = [];
    if (table.roundOver) table.nextRound(); else if (table.auto()) events = table.runAuto(); else { const seat = table.turns()[0]; events = table.act(seat, pick(table, seat)); }
    watch(table, events);
  }
  return table;
}
const randomly = (rng) => (table, seat) => rng.pick(ids(table, seat));
const anyOptions = (rng) => Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value]));

/* Häufige Ausgänge: Reihenfolge Punto, Banco, Punto, Banco, dritte Karten */
const P_WINS = 'S4 H2 D3 C4';                                       // 7 zu 6
const B_WINS = 'S4 H3 D2 C4';                                       // 6 zu 7
const TIE = 'S4 H3 D3 C4';                                          // 7 zu 7

/* ------------------------------------------------------------------ */
/* Beschreibung und Regeltexte                                          */
/* ------------------------------------------------------------------ */
test('paket.json ist gültig, Texte in beiden Sprachen, keine Gedankenstriche', async () => {
  assert.deepEqual(validateManifest(manifest), []); assert.deepEqual(playerCounts(manifest), [1, 2, 3, 4, 5, 6, 7]); assert.equal(kit.buildDeck(manifest.deck).length, 416);
  for (const file of ['paket.json', 'regeln.de.md', 'regeln.en.md', 'lektionen.json']) { const text = await readFile(new URL(file, folder), 'utf8'); assert.ok(text.length > 1000, file); assert.ok(!/[–—…]| - [a-zäöü]/.test(text), `${file}: Gedankenstrich oder Auslassung`); }
  const de = await readFile(new URL('regeln.de.md', folder), 'utf8'); assert.match(de, /Spielmünzen/); assert.match(de, /Die Karten wissen nicht, was vorher war/);
  for (const o of manifest.options) assert.ok(o.help.de.length > 30 && o.help.en.length > 30, o.id);
});

/* ------------------------------------------------------------------ */
/* Ablauf                                                               */
/* ------------------------------------------------------------------ */
test('Ablauf: gleichzeitig setzen, Karte für Karte aufdecken, dritte Karten nach fester Regel', () => {
  const table = rig(newTable(3), 'S2 D3 HK CJ H5 C6'); assert.deepEqual(table.turns(), [0, 1, 2]);
  assert.equal(ids(table).join(' '), 'auf:punto auf:gleich auf:banco chip:20 chip:40 chip:100 aussetzen');
  bet(table, { banco: 40 }, 2); bet(table, { punto: 20 }, 0); assert.deepEqual(table.turns(), [1], 'die Reihenfolge ist egal'); assert.deepEqual(table.state.coins, [980, 1000, 960]);
  bet(table, {}, 1); assert.equal(table.state.phase, 'geben'); table.runAuto();
  const seen = () => table.view(0).zones.map((z) => z.cards.map((c) => c.face ?? '?').join(' ')); assert.deepEqual(seen(), ['? ?', '? ?'], 'erst liegt alles verdeckt');
  const steps = []; while (table.auto() && table.state.phase !== 'abrechnen') { table.runAuto(); steps.push(`${table.state.phase} ${seen().join(' | ')}`); }
  assert.deepEqual(steps, ['decken S2 ? | ? ?', 'decken S2 HK | ? ?', 'decken S2 HK | D3 ?', 'zieht S2 HK | D3 CJ', 'decken S2 HK ? | D3 CJ', 'zieht S2 HK H5 | D3 CJ', 'decken S2 HK H5 | D3 CJ ?', 'abrechnen S2 HK H5 | D3 CJ C6']);
  assert.match(table.view(0).prompt.de, /Banco gewinnt 9 zu 7/); flow(table); assert.deepEqual(table.state.delta, [-20, 0, 38]); assert.deepEqual(table.state.coins, [980, 1000, 1038]);
  assert.match(table.view(0).prompt.de, /Banco gewinnt 9 zu 7\. Du verlierst 20 Münzen\. Was setzt du\?/); assert.match(table.view(1).prompt.de, /^Banco gewinnt 9 zu 7\. Was setzt du\?$/, 'wer ausgesetzt hat, gewinnt und verliert nichts');
  assert.equal(table.view(0).beads.row, 'B'); assert.deepEqual(table.view(0).fields.rows[0].map((f) => !!f.hit), [false, false, true]); assert.equal(table.state.coup, 2);
});

test('Acht oder neun mit zwei Karten beendet den Coup, sechs und sieben bleiben stehen', () => {
  for (const [faces, cards, text] of [['S9 D3 CQ C2', [2, 2], /Punto gewinnt 9 zu 5/], ['S2 D8 CQ CK', [2, 2], /Banco gewinnt 8 zu 2/], ['S9 D8 CQ CK', [2, 2], /9 zu 8/], ['S6 D5 CQ CK HA', [2, 3], /Gleichstand mit 6 zu 6/], ['S7 D6 CQ CK', [2, 2], /Punto gewinnt 7 zu 6/]]) {
    const t = coup({ punto: 20 }, faces); assert.deepEqual([t.state.punto.length, t.state.banco.length], cards, faces); assert.match(t.view(0).prompt.de, text);
  }
});

test('Viele Coups: Karten, Punkte und Ziehregel stimmen, nachgerechnet an den offenen Karten', () => {
  const rng = makeRng(8); let n = 0; const table = new Table({ game, manifest, players: 1, rounds: 60, seed: 5 });
  play(table, randomly(rng), (t) => {
    if (t.state.phase !== 'abrechnen') return; n += 1; const { punto, banco } = t.state; const p = points(punto.slice(0, 2)); const b = points(banco.slice(0, 2)); const third = punto[2] ? points([punto[2]]) : null;
    assert.equal(punto.length, p >= 8 || b >= 8 || p >= 6 ? 2 : 3); const limit = third === null ? 5 : { 0: 3, 1: 3, 2: 4, 3: 4, 4: 5, 5: 5, 6: 6, 7: 6, 8: 2, 9: 3 }[third]; assert.equal(banco.length, p < 8 && b < 8 && b <= limit ? 3 : 2, `${punto} ${banco}`);
    const all = [...punto, ...banco, ...cardsIn(t.state.stock + t.state.out + t.state.burnt)]; assert.equal(all.length, 416); assert.equal(new Set(all).size, 416, 'keine Karte doppelt, keine verloren');
  });
  assert.equal(n, 600);
});

/* ------------------------------------------------------------------ */
/* Setzen                                                               */
/* ------------------------------------------------------------------ */
test('Felder: Jetons dazulegen, zurücknehmen, wiederholen, von Punto zu Banco wandern', () => {
  const t = newTable(2); t.act(0, 'auf:punto'); t.act(0, 'chip:100'); t.act(0, 'auf:punto'); assert.deepEqual(t.state.bets[0], { punto: 120 }); assert.equal(t.view(0).seats[0].coins, 880); assert.equal(t.view(1).seats[0].coins, 1000, 'die anderen sehen es erst, wenn du fertig bist');
  assert.equal(t.view(0).fields.rows[0][0].stake, 120); assert.equal(t.view(1).fields.rows[0][0].stake, undefined); t.act(0, 'auf:banco'); assert.deepEqual(t.state.bets[0], { banco: 120 }, 'auf beide zugleich geht nicht, der Einsatz wandert mit');
  t.act(0, 'auf:gleich'); t.act(0, 'auf:gleich'); assert.equal(t.state.bets[0].gleich, 200); assert.ok(!ids(t).includes('auf:gleich'), 'mehr als der Höchsteinsatz geht nicht'); t.act(0, 'auf:banco'); assert.equal(t.state.bets[0].banco, 200, 'der Jeton füllt nur bis zur Grenze auf');
  t.act(0, 'leer'); assert.deepEqual(t.state.bets[0], {}); assert.equal(t.view(0).seats[0].coins, 1000); t.act(0, 'chip:40'); t.act(0, 'auf:banco'); t.act(0, 'fertig'); assert.equal(t.view(1).seats[0].badges[0].text.de, 'Banco 40'); assert.deepEqual(ids(t), []);
  t.act(1, 'aussetzen'); flow(t); assert.ok(ids(t).includes('wieder')); assert.ok(!ids(t, 1).includes('wieder')); t.act(0, 'wieder'); assert.deepEqual(t.state.bets[0], { banco: 40 });
});

test('Höchsteinsatz und Jetons je Tisch, mehr als man hat geht nicht', () => {
  for (const [grenze, chips] of [[100, [20, 40, 100]], [200, [20, 40, 100]], [500, [20, 100, 200]], [0, [20, 100, 500]]]) {
    const t = newTable(1, { grenze }); assert.deepEqual(ids(t).filter((x) => x.startsWith('chip')).map((x) => Number(x.slice(5))), chips); t.act(0, `chip:${chips.at(-1)}`); while (ids(t).includes('auf:punto')) t.act(0, 'auf:punto'); assert.equal(t.state.bets[0].punto, grenze || 1000);
  }
  const poor = newTable(1); poor.state.coins[0] = 59; poor.act(0, 'auf:banco'); poor.act(0, 'auf:banco'); assert.ok(!ids(poor).some((x) => /auf:(banco|gleich)/.test(x)), '19 Münzen reichen für keinen Jeton'); poor.act(0, 'fertig'); assert.equal(poor.state.coins[0], 19);
});

test('Nachschub: Unter 40 Münzen legt der Tisch nach, am Ende zählt es als Minus', () => {
  for (const [guthaben, more] of [[500, 200], [1000, 400], [2000, 800]]) {
    const t = newTable(1, { guthaben, coups: 5 }); assert.equal(t.state.coins[0], guthaben); t.state.coins[0] = 50; coup({ punto: 20 }, B_WINS, {}, t); assert.equal(t.state.coins[0], 30 + more); assert.equal(t.state.debt[0], more); assert.match(t.view(0).prompt.de, new RegExp(`legt dir ${more} nach`));
    for (let i = 0; i < 4; i++) { bet(t); flow(t); } t.act(0, 'weiter'); assert.ok(t.roundOver); assert.equal(t.result.points[0], 30 - guthaben); assert.ok(t.result.lines.some((l) => l.value === `−${more}`));
  }
});

/* ------------------------------------------------------------------ */
/* Auszahlung                                                           */
/* ------------------------------------------------------------------ */
test('Punto und Banco: 1:1, bei Banco nach Hausregel weniger, Gleichstand gibt zurück', () => {
  assert.equal(delta({ punto: 40 }, P_WINS), 40); assert.equal(delta({ punto: 40 }, B_WINS), -40); assert.equal(delta({ punto: 40 }, TIE), 0); assert.equal(delta({ banco: 40 }, TIE), 0); assert.equal(delta({ banco: 40 }, P_WINS), -40);
  const six = 'S2 H2 D3 C4 HJ'; const dragon = 'S2 HK D2 C2 D2 C5';     // Banco 6 gegen 5, Banco 7 aus drei Karten gegen 6
  for (const [provision, seven, onSix, onDragon] of [['fuenf', 95, 95, 95], ['vier', 96, 96, 96], ['super6', 100, 50, 100], ['drache', 100, 100, 0], ['ohne', 100, 100, 100]]) {
    assert.equal(delta({ banco: 100 }, B_WINS, { provision }), seven, provision); assert.equal(delta({ banco: 100 }, six, { provision }), onSix, `${provision} mit 6`); assert.equal(delta({ banco: 100 }, dragon, { provision }), onDragon, `${provision} mit 7 aus drei Karten`);
  }
  assert.deepEqual([20, 40, 60].map((n) => delta({ banco: n }, B_WINS)), [19, 38, 57]); assert.deepEqual([20, 40, 60].map((n) => delta({ banco: n }, B_WINS, { provision: 'vier' })), [19, 38, 57], '4 % werden auf ganze Münzen aufgerundet');
});

test('Gleichstand zahlt 8:1 oder 9:1', () => { assert.equal(delta({ gleich: 20 }, TIE), 160); assert.equal(delta({ gleich: 20 }, TIE, { gleichquote: 9 }), 180); assert.equal(delta({ gleich: 20 }, P_WINS), -20); assert.equal(delta({ gleich: 20, punto: 40 }, TIE), 160); });

test('Paare: Punto, Banco, irgendeins und zweimal dieselbe Karte', () => {
  const o = { paare: 'alle' }; const both = 'S4 H3 D4 C3'; const twin = 'S4 H7 S4 CK'; const twins = 'S4 H3 S4 H3'; const none = 'S4 H3 D3 C4';
  for (const [f, wins] of [['ppaar', [220, 220, 220, -20]], ['bpaar', [220, -20, 220, -20]], ['paar', [100, 100, 100, -20]], ['perfekt', [-20, 500, 4000, -20]]]) assert.deepEqual([both, twin, twins, none].map((x) => delta({ [f]: 20 }, x, o)), wins, f);
  assert.equal(delta({ ppaar: 20 }, 'SK HQ DQ CJ H2 C2', o), -20, 'König und Dame zählen beide 0, sind aber kein Paar');
  assert.deepEqual(game.view(newTable(1, { paare: 'zwei' }).state, 0).fields.rows[1].map((f) => f.id), ['ppaar', 'bpaar']); assert.equal(newTable(1).view(0).fields.rows.length, 1, 'ohne Hausregel keine Nebenwetten');
});

test('Abstandswette: nach Vorsprung, mit zwei Karten 1:1, acht gegen acht gibt zurück', () => {
  const o = { drachenbonus: true }; const p = (faces) => delta({ pbonus: 20 }, faces, o); const b = (faces) => delta({ bbonus: 20 }, faces, o);
  assert.equal(p('S9 H2 DK C3'), 20, 'neun auf Anhieb'); assert.equal(p('S8 H4 DK C4'), 0, 'beide acht'); assert.equal(p('S9 H4 DK C4'), 20); assert.equal(b('S9 H4 DK C4'), -20); assert.equal(p('S7 H3 DK C3'), -20, '7 zu 6 ist zu knapp');
  // Punto 2 + 7 = 9, Banco mit 3 bis 6 zieht nach Regel: Vorsprung 9, 8, 7, 6, 5, 4 und 3
  for (const [bank, times] of [['H5 CK D5', 30], ['H5 CK D6', 10], ['H5 CK D7', 6], ['H5 CK D8', 4], ['H5 CK D9', 2], ['H5 CK DQ', 1], ['H5 CK DA', -1]]) { const [x, y, z] = bank.split(' '); assert.equal(p(`S2 ${x} DK ${y} H7 ${z}`), times * 20, bank); }
  assert.equal(b('S2 H3 DK C6 H4'), 20, 'Banco 9 auf Anhieb gegen 2'); assert.equal(b('S2 H3 DK C4 H9'), 80, 'Banco 7 gegen 1: sechs Punkte zahlen 4:1');
});

test('Groß und Klein, Banco 6, Banco-Sieben und Punto-Acht', () => {
  const gk = { grossklein: true }; const four = P_WINS; const five = 'S6 D5 CQ CK HA'; const sixCards = 'S2 D3 HK CJ H5 C6';
  assert.deepEqual([four, five, sixCards].map((f) => delta({ klein: 100 }, f, gk)), [150, -100, -100]); assert.deepEqual([four, five, sixCards].map((f) => delta({ gross: 100 }, f, gk)), [-100, 54, 54]); assert.equal(delta({ gross: 20 }, five, gk), 11, '10,8 wird gerundet');
  const two = 'S2 H2 D3 C4 HJ';
  assert.equal(delta({ sechs: 20 }, two, { sechs: 'zwoelf' }), 240); assert.equal(delta({ sechs: 20 }, two, { sechs: 'karten' }), 240); assert.equal(delta({ sechs: 20 }, B_WINS, { sechs: 'zwoelf' }), -20);
  assert.equal(points(['H2', 'C3', 'CA']), 6); assert.equal(delta({ sechs: 20 }, 'S2 H2 DK CA H4 C3', { sechs: 'karten' }), -20, '6 zu 6 ist kein Sieg'); assert.equal(delta({ sechs: 20 }, 'S2 H2 DK CA H3 C3', { sechs: 'karten' }), 400, 'mit drei Karten 20:1'); assert.equal(delta({ sechs: 20 }, 'S2 H2 DK CA H3 C3', { sechs: 'zwoelf' }), 240);
  const d = { provision: 'drache' }; const dragon = 'S2 HK D2 C2 D2 C5'; const panda = 'S2 H7 DK CK H6';
  assert.equal(delta({ drache7: 20 }, dragon, d), 800); assert.equal(delta({ drache7: 20 }, B_WINS, d), -20, 'sieben aus zwei Karten'); assert.equal(delta({ panda8: 20 }, panda, d), 500); assert.equal(delta({ panda8: 20 }, 'S8 H7 DK CK', d), -20, 'acht aus zwei Karten');
  assert.deepEqual(newTable(1, d).view(0).fields.rows[1].map((f) => f.id), ['drache7', 'panda8']);
});

/* ------------------------------------------------------------------ */
/* Schlitten                                                            */
/* ------------------------------------------------------------------ */
test('Zahl der Kartenspiele: üblich 8, beim Chemin de Fer 6', () => { for (const [o, n] of [[{}, 8], [{ art: 'chemin' }, 6], [{ spiele: 6 }, 6], [{ spiele: 4 }, 4], [{ spiele: 2, art: 'chemin' }, 2], [{ spiele: 8, art: 'chemin' }, 8]]) assert.equal(newTable(1, o).state.stock.length / 4, n * 52); });

test('Verbrennen: so viele, wie die erste Karte zählt, nur eine, eine je Coup oder keine', () => {
  for (const [face, n] of [['S7', 7], ['HA', 1], ['DQ', 10], ['CT', 10]]) {
    const t = rig(newTable(1, { verbrennen: 'karte' }), face); bet(t, { punto: 20 }); assert.equal(t.state.phase, 'brennen'); t.runAuto(); assert.equal(t.state.phase, 'verbrannt'); assert.equal(t.view(0).zones[0].cards[0].face, face); assert.match(t.view(0).prompt.de, new RegExp(`zählt ${n}\\.`)); assert.equal(t.state.burnt.length / 4, n); flow(t); assert.equal(t.state.coup, 2); bet(t, { punto: 20 }); assert.equal(t.state.phase, 'geben', 'nur einmal je Schlitten');
  }
  const one = newTable(1, { verbrennen: 'eine' }); bet(one, { punto: 20 }); flow(one, 'geben'); assert.equal(one.state.burnt.length / 4, 1); const each = newTable(1, { verbrennen: 'jedes' }); for (let i = 1; i < 4; i++) { bet(each, { punto: 20 }); flow(each); assert.equal(each.state.burnt.length / 4, i); } const no = coup({ punto: 20 }, P_WINS); assert.equal(no.state.burnt, '');
});

test('Schnittkarte: noch ein Coup, dann mischen; oder vor jedem Coup', () => {
  for (const schnitt of [14, 52]) {
    const t = newTable(1, { schnitt, verbrennen: 'karte' }); t.state.neu = false; const keep = cardsIn(t.state.stock); t.state.out = keep.slice(0, 416 - schnitt - 3).join(''); t.state.stock = keep.slice(416 - schnitt - 3).join('');
    bet(t, { punto: 20 }); flow(t); assert.equal(t.state.cut, 2); assert.match(t.view(0).tip.de, /letzte Coup/); bet(t, { punto: 20 }); assert.equal(t.state.phase, 'geben'); flow(t); assert.equal(t.state.cut, 3);
    bet(t, { punto: 20 }); assert.equal(t.state.phase, 'mischen'); assert.match(t.view(0).prompt.de, /Alle 8 Kartenspiele/); t.runAuto(); assert.equal(t.state.stock.length / 4, 416); assert.equal(t.state.phase, 'brennen', 'ein neuer Schlitten beginnt wieder mit dem Verbrennen'); assert.equal(t.state.cut, 0);
  }
  const t = newTable(1, { schnitt: 0, verbrennen: 'karte' }); bet(t, { punto: 20 }); assert.equal(t.state.phase, 'geben', 'verbrannt wird hier nicht'); flow(t); bet(t, { punto: 20 }); assert.equal(t.state.phase, 'mischen'); t.runAuto(); assert.equal(t.state.phase, 'geben'); assert.equal(t.state.stock.length / 4, 416);
});

test('Der Schlitten wird nie leer, auch mit zwei Kartenspielen', () => {
  for (const [seed, options] of [[1, { spiele: 2 }], [2, { spiele: 2, schnitt: 52, verbrennen: 'karte' }], [3, { spiele: 4, verbrennen: 'jedes' }], [4, { spiele: 2, verbrennen: 'jedes', art: 'chemin' }]]) {
    let mixed = 0; let low = 99; play(new Table({ game, manifest, players: 2, rounds: 12, seed, options }), randomly(makeRng(seed)), (t) => { low = Math.min(low, t.state.stock.length / 4); if (t.state.phase === 'mischen') mixed += 1; }); assert.ok(low > 0, `${low}`); assert.ok(mixed > 1);
  }
});

test('Aufdecken: der höchste Einsatz dreht um, oder alles auf einmal; Mini ist schneller', () => {
  const t = rig(newTable(3, { aufdecken: 'spieler' }), 'S2 D3 HK CJ H5 C6'); bet(t, { punto: 40 }, 0); bet(t, { punto: 100 }, 1); bet(t, { gleich: 20 }, 2); t.runAuto(); assert.equal(t.auto(), null); assert.deepEqual(t.turns(), [1]); assert.deepEqual(ids(t, 0), []); assert.equal(t.legal(1)[0].card, '?p0'); assert.ok(t.view(1).zones[0].cards.some((c) => c.id === '?p0'));
  t.act(1, 'umdrehen'); t.act(1, 'umdrehen'); assert.ok(t.auto(), 'auf Banco hat niemand gesetzt, das macht der Geber'); t.runAuto(); t.runAuto(); assert.equal(t.state.phase, 'zieht'); t.runAuto(); assert.deepEqual(t.turns(), [1]); assert.match(t.view(1).prompt.de, /dritte Karte von Punto/); t.act(1, 'umdrehen'); flow(t); assert.equal(t.state.delta[1], -100);
  const time = (options) => { const x = rig(newTable(1, options), 'S2 D3 HK CJ H5 C6'); bet(x, { punto: 20 }); let ms = 0; let n = 0; while (x.auto()) { ms += x.auto().delay; x.runAuto(); n += 1; } return [ms, n]; };
  const [slow, many] = time({}); const [fast, few] = time({ art: 'mini' }); const [, once] = time({ aufdecken: 'sofort' }); assert.ok(fast < slow / 3, `${fast} gegen ${slow} ms`); assert.ok(few === 4 && once === 4 && many === 10);
});

/* ------------------------------------------------------------------ */
/* Chemin de Fer                                                        */
/* ------------------------------------------------------------------ */
const CH = { art: 'chemin' };
/** Vier am Tisch, Sitz 0 hält die Bank mit n, die anderen antworten mit calls. */
function bank(n, calls, faces, options = {}, table = newTable(calls.length + 1, { ...CH, ...options })) { rig(table, faces); table.act(table.state.bank, `bank:${n}`); const from = table.state.bank; calls.forEach((c, i) => table.act((from + 1 + i) % table.players, c)); return table; }

test('Chemin de Fer: Bank füllen, dagegen halten der Reihe nach, der höchste Einsatz spielt Punto', () => {
  const t = bank(100, ['dagegen:40', 'dagegen:40', 'dagegen:40'], 'S4 H2 DK C4 H5'); assert.deepEqual(t.state.put, [0, 40, 40, 20], 'gedeckt wird bis zur Höhe der Bank'); assert.equal(t.state.ponte, 1); assert.deepEqual(t.state.coins, [900, 960, 960, 980]); assert.equal(t.view(0).pot, 100);
  flow(t); assert.deepEqual(t.turns(), [1]); assert.deepEqual(t.view(1).zones.map((z) => z.cards.map((c) => c.face)), [['S4', 'DK'], [null, null]]); assert.deepEqual(t.view(0).zones.map((z) => z.cards.map((c) => c.face)), [[null, null], ['H2', 'C4']]); assert.deepEqual(t.view(2).zones.map((z) => z.cards.map((c) => c.face)), [[null, null], [null, null]]);
  assert.deepEqual(ids(t, 1), ['karte'], 'mit vier muss Punto ziehen'); t.act(1, 'karte'); assert.equal(t.view(0).zones[0].cards[2].face, 'H5', 'die dritte Karte liegt offen'); assert.deepEqual(t.turns(), [0]); assert.deepEqual(ids(t, 0), ['karte', 'bleibt']); t.act(0, 'bleibt'); flow(t);
  assert.deepEqual(t.state.delta, [-100, 40, 40, 20]); assert.equal(t.state.bank, 1, 'die Bank hat verloren und wandert'); assert.deepEqual(t.state.coins, [900, 1040, 1040, 1020]); assert.deepEqual(t.turns(), [1]);
});

test('Banco: einer übernimmt alles, der Erste nach der Bank, nach einer Niederlage mit Vorrang', () => {
  const t = bank(100, ['dagegen:40', 'banco', 'banco'], 'S2 H3 D3 C4'); assert.deepEqual(t.state.put, [0, 0, 100, 0]); assert.equal(t.state.ponte, 2); assert.equal(t.state.coins[1], 1000, 'der kleinere Einsatz verfällt nicht'); flow(t); t.act(2, 'karte'); flow(t); if (t.state.phase === 'wahlB') { t.act(0, 'bleibt'); flow(t); }
  const again = (suivi) => { const x = bank(100, ['passe', 'passe', 'banco'], 'S6 H3 DK C4', { suivi }); flow(x); x.act(3, 'bleibt'); flow(x); assert.equal(x.state.pot, 195, '100 dazu, davon 5 % Abgabe'); assert.equal(x.state.loser, 3); x.act(0, 'halten'); for (const s of [1, 2, 3]) x.act(s, 'banco'); return x.state.ponte; };
  assert.equal(again(true), 3); assert.equal(again(false), 1);
});

test('Die Bank gewinnt und wächst, mit und ohne Abgabe; abgeben zahlt sie aus', () => {
  for (const [abgabe, pot] of [[true, 138], [false, 140]]) { const t = bank(100, ['dagegen:40', 'passe'], 'S6 H3 DK C4', { abgabe }); flow(t); t.act(1, 'bleibt'); flow(t); assert.equal(t.state.pot, pot, 'gedeckt waren nur 40'); assert.equal(t.state.house, abgabe ? 2 : 0); assert.equal(t.state.bank, 0); assert.deepEqual(ids(t), ['halten', 'abgeben']); t.act(0, 'abgeben'); assert.equal(t.state.coins[0], 900 + t.state.delta[0] + 100); assert.equal(t.state.bank, 1); assert.deepEqual(t.turns(), [1]); }
});

test('Gleichstand: alle Einsätze zurück, die Bank bleibt', () => { const t = bank(100, ['dagegen:40', 'dagegen:20'], 'S6 H2 DK C4'); flow(t); t.act(1, 'bleibt'); if (t.turns().includes(0)) t.act(0, 'bleibt'); flow(t); assert.deepEqual(t.state.delta, [0, 0, 0]); assert.deepEqual(t.state.coins, [900, 1000, 1000]); assert.equal(t.state.pot, 100); assert.equal(t.state.bank, 0); assert.match(t.view(1).prompt.de, /Gleichstand/); });

test('Wann die Bank wandert: bei Niederlage, erst wenn sie leer ist, nach jedem Coup', () => {
  const lose = (wandern) => { const t = bank(100, ['dagegen:40', 'passe'], 'S9 H2 DK C4', { wandern }); flow(t); return [t.state.bank, t.state.pot]; }; const win = (wandern) => { const t = bank(100, ['dagegen:40', 'passe'], 'S2 H9 DK CK', { wandern }); flow(t); return [t.state.bank, t.state.pot]; };
  assert.deepEqual(lose('verlust'), [1, 0]); assert.deepEqual(lose('leer'), [0, 60]); assert.deepEqual(lose('reihum'), [1, 0]); assert.deepEqual(win('verlust'), [0, 138]); assert.deepEqual(win('leer'), [0, 138]); assert.deepEqual(win('reihum'), [1, 0]);
  const t = bank(100, ['banco', 'passe'], 'S9 H2 DK C4', { wandern: 'leer' }); flow(t); assert.equal(t.state.bank, 1, 'leere Bank'); assert.equal(t.state.coins[0], 900);
});

test('Niemand hält dagegen, oder alle geben ab: Es geht trotzdem weiter', () => {
  const t = bank(100, ['passe', 'passe'], ''); assert.equal(t.state.phase, 'keiner'); flow(t); assert.equal(t.state.coup, 2); assert.equal(t.state.bank, 1); assert.deepEqual(t.state.coins, [1000, 1000, 1000]);
  for (const s of [1, 2, 0]) t.act(s, 'abgeben'); assert.equal(t.state.bank, -1); assert.equal(t.view(0).facts[0].value.de, 'Haus'); assert.deepEqual([...t.turns()].sort(), [0, 1, 2], 'jetzt spielen alle gegen das Haus'); rig(t, 'S9 H2 DK C4'); t.act(0, 'dagegen:20'); t.act(1, 'passe'); t.act(2, 'passe'); flow(t); assert.equal(t.state.coins[0], 1020); assert.equal(t.state.house, -20); assert.ok(t.state.bank >= 0, 'danach hält sie wieder jemand vom Tisch');
});

test('Punto entscheidet: nur bei fünf, immer frei oder nie', () => {
  const at = (punto5, faces) => { const t = bank(100, ['banco'], faces, { punto5 }); flow(t, 'wahlP'); return t.turns().length ? ids(t, 1).join(' ') : 'von selbst'; }; const five = 'S5 H2 DK C4'; const three = 'S3 H2 DK C4'; const seven = 'S7 H2 DK C4';
  assert.deepEqual([five, three, seven].map((f) => at('wahl', f)), ['karte bleibt', 'karte', 'bleibt']); assert.deepEqual([five, three, seven].map((f) => at('frei', f)), ['karte bleibt', 'karte bleibt', 'karte bleibt']); assert.deepEqual([five, three, seven].map((f) => at('zieht', f)), ['von selbst', 'von selbst', 'von selbst']);
  const t = bank(100, ['banco'], `${five} H4`, { punto5: 'zieht' }); flow(t); assert.equal(t.state.punto.length, 3, 'mit fünf wird gezogen');
});

test('Kein Zögern verrät etwas: Punto wird immer gefragt, solange die Bank noch wählen darf', () => {
  for (const faces of ['S5 H2 DK C4', 'S3 H2 DK C4', 'S7 H2 DK C4']) { const t = bank(100, ['banco'], faces); flow(t); assert.equal(t.state.phase, 'wahlP'); assert.deepEqual(t.turns(), [1]); const v = t.view(0); assert.deepEqual(v.zones[0].cards.map((c) => c.face), [null, null]); assert.ok(!/\d/.test(say(v.prompt).replace(/S\d/, '')), v.prompt.de); assert.equal(v.score.left, '?'); }
  const fixed = bank(100, ['banco'], 'S3 H2 DK C4', { bankzug: 'tafel' }); flow(fixed, 'wahlP'); assert.deepEqual(fixed.turns(), [], 'wählt die Bank nicht, gibt es nichts zu verraten'); const five = bank(100, ['banco'], 'S5 H2 DK C4', { bankzug: 'tafel' }); flow(five); assert.deepEqual(ids(five, 1), ['karte', 'bleibt']);
});

test('Die Bank entscheidet: frei, nur in Grenzfällen oder nach der Tabelle', () => {
  const at = (bankzug, faces, third) => { const t = bank(100, ['banco'], faces, { bankzug, punto5: 'frei' }); flow(t); t.act(1, third ? 'karte' : 'bleibt'); return t.state.phase !== 'wahlB' || !t.turns().length ? 'von selbst' : ids(t, 0).join(' '); };
  const close = [['S4 H3 DK CK H9', true], ['S4 H5 DK CK H4', true], ['S6 H6 DK CK', false]]; const clear = [['S4 H3 DK CK H8', true], ['S4 H6 DK CK H6', true]]; const never = [['S4 H7 DK CK H6', true], ['S4 H2 DK CK H8', true]];
  for (const [f, t] of close) assert.deepEqual(['frei', 'grenz', 'tafel'].map((x) => at(x, f, t)), ['karte bleibt', 'karte bleibt', 'von selbst'], f); for (const [f, t] of clear) assert.deepEqual(['frei', 'grenz', 'tafel'].map((x) => at(x, f, t)), ['karte bleibt', 'von selbst', 'von selbst'], f); for (const [f, t] of never) assert.equal(at('frei', f, t), 'von selbst', `${f}: da gibt es nichts zu überlegen`);
  const t = bank(100, ['banco'], 'S4 H6 DK CK H6 H3', { bankzug: 'tafel' }); flow(t); if (t.turns().includes(1)) { t.act(1, 'karte'); } flow(t); assert.equal(t.state.tally[1] + t.state.tally[0] + t.state.tally[2], 1); assert.equal(t.view(0).beads.row, 'B', '6 zieht gegen eine 6: 9 zu 0');
});

test('Allein: Die Bank wechselt zwischen dir und dem Haus', () => {
  const t = newTable(1, CH); assert.equal(t.state.bank, 0); rig(t, 'S9 H2 DK C4'); t.act(0, 'bank:100'); assert.match(t.view(0).prompt.de, /Das Haus ruft Banco/); flow(t); assert.equal(t.state.coins[0], 900); assert.equal(t.state.house, 100); assert.equal(t.state.bank, -1); assert.equal(t.state.pot, 200, 'das Haus hält höchstens die Hälfte deiner Münzen und nie mehr als den Höchsteinsatz'); assert.deepEqual(ids(t), ['banco', 'dagegen:20', 'dagegen:40', 'dagegen:100', 'passe']);
  rig(t, 'S9 H2 DK C4'); t.act(0, 'banco'); flow(t); assert.equal(t.state.coins[0], 1100); assert.equal(t.state.house, -100); assert.equal(t.state.bank, 0, 'das Haus hat verloren, jetzt hältst du sie');
  rig(t, 'S2 H9 DK CK'); t.act(0, 'bank:100'); flow(t); assert.equal(t.state.pot, 195); assert.equal(t.state.bank, 0);
});

test('Münzen gehen nie verloren: Alle Punkte und das Haus ergeben zusammen null', () => {
  const rng = makeRng(21); for (let k = 0; k < 40; k++) {
    const players = 1 + k % 7; const options = { ...anyOptions(rng), coups: 5, art: ['punto', 'mini', 'chemin'][k % 3] }; const table = new Table({ game, manifest, players, options, rounds: 2, seed: k + 1 });
    play(table, randomly(rng), (t) => {
      if (!t.roundOver) { const s = t.state; assert.ok(s.coins.every((c) => c >= 0 && Number.isInteger(c)), JSON.stringify(options)); return; }
      assert.equal(kit.sum(t.result.points) + t.state.house, 0, JSON.stringify(options)); assert.deepEqual(t.result.winners, t.result.points.map((p, i) => (p > 0 ? i : -1)).filter((i) => i >= 0));
    });
  }
});

/* ------------------------------------------------------------------ */
/* Wissen und KI                                                        */
/* ------------------------------------------------------------------ */
test('Gedachte Verteilungen passen zu allem, was ein Sitz weiß', () => {
  const rng = makeRng(4); let checked = 0; const sum2 = (h) => points(h.slice(0, 2));
  for (let k = 0; k < 10; k++) {
    const options = { ...anyOptions(rng), art: k % 2 ? 'chemin' : 'punto', coups: 5 }; play(new Table({ game, manifest, players: 3, options, rounds: 1, seed: k + 1 }), randomly(rng), (t) => {
      if (t.roundOver) return; const real = t.state; for (const seat of [-1, 0, 1, 2]) {
        const s = game.determinize(clone(real), seat, rng); assert.deepEqual(game.view(s, seat), game.view(real, seat)); const all = [...s.punto, ...s.banco, ...cardsIn(s.stock + s.out + s.burnt + (s.brand || ''))]; assert.equal(new Set(all).size, real.o.spiele * 52); assert.equal(s.stock.length, real.stock.length);
        if (['wahlP', 'wahlB'].includes(real.phase)) { checked += 1; assert.ok(sum2(s.punto) < 8 && sum2(s.banco) < 8, 'acht und neun wären schon gezeigt'); if (real.phase === 'wahlB' && options.punto5 === 'wahl') assert.ok(real.stood ? sum2(s.punto) >= 5 : sum2(s.punto) <= 5); }
      }
    });
  }
  assert.ok(checked > 25, `${checked}`);
});

test('KI: spielt nur Erlaubtes, mit allen Hausregeln und in allen drei Stärken', () => {
  const rng = makeRng(6); let slowest = 0; for (let k = 0; k < 30; k++) { const options = { ...anyOptions(rng), coups: 5 }; play(new Table({ game, manifest, players: 1 + k % 7, options, rounds: 1, seed: k + 50 }), (t, seat) => { const at = performance.now(); const id = brain.choose({ legal: t.legal(seat), seat, level: 1 + (seat + k) % 3, rng, game, options: t.options, view: t.view(seat), sample: () => t.sample(seat, rng) }); slowest = Math.max(slowest, performance.now() - at); assert.ok(ids(t, seat).includes(id), `${id} in ${t.state.phase}`); return id; }); }
  assert.ok(slowest < 600, `${slowest} ms`);
});

/** Erwarteter Verlust je Coup nach den nachgerechneten Kosten jeder Wette. */
function spend(level, options = {}, rounds = 12) {
  let sum = 0; let n = 0; const rng = makeRng(3); play(new Table({ game, manifest, players: 4, options: { coups: 5, ...options }, rounds, seed: 9 }), (t, s) => think(t, s, brain, level, rng), (t) => { if (t.state.phase !== 'geben') return; for (const b of t.state.bets) { n += 1; for (const [f, x] of Object.entries(b)) sum += x * game.odds.bets[f].cost(t.state.o)[0] / 100; } }); return sum / n;
}
test('KI: Je stärker, desto weniger kosten ihre Wetten im Schnitt', () => { const [a, b, c] = [1, 2, 3].map((l) => spend(l)); assert.ok(a > 2 * b && b > 1.5 * c && c > 0.1, `${a} ${b} ${c}`); const [x, z] = [1, 3].map((l) => spend(l, { paare: 'alle', drachenbonus: true, sechs: 'zwoelf' })); assert.ok(x > a && z < 0.5, `${x} ${z}`); });
test('KI: Stufe 3 setzt auf Banco, ohne Abzug sogar hoch', () => {
  const plan = (options) => { const t = newTable(2, options); t.state.style = [1, 1]; for (let i = 0; i < 12 && t.turns().includes(0); i++) t.act(0, think(t, 0, brain, 3, makeRng(1))); return t.state.bets[0]; }; assert.deepEqual(plan({}), { banco: 20 }); assert.deepEqual(plan({ provision: 'ohne' }), { banco: 120 }); assert.deepEqual(plan({ paare: 'alle', grossklein: true }), { banco: 20 });
});
test('KI: Eine Wette lohnt sich, wenn der Schlitten danach ist', () => {
  const t = newTable(1, { provision: 'drache', spiele: 4 }); const all = cardsIn(t.state.stock); const rich = all.filter((c) => !'89'.includes(c[1])); t.state.stock = rich.slice(0, 100).join(''); t.state.out = all.filter((c) => !rich.slice(0, 100).includes(c)).join(''); t.act(0, 'chip:20'); let id; for (let i = 0; i < 12 && id !== 'fertig'; i++) { id = think(t, 0, brain, 3, makeRng(1)); if (id !== 'fertig') t.act(0, id); } assert.ok(t.state.bets[0].drache7 >= 20, 'ohne Achten und Neunen endet kaum ein Coup vorzeitig'); assert.ok(!t.state.bets[0].gleich);
});
test('KI als Bank: entscheidet wie die Tabelle, außer wo es knapp ist', () => {
  let same = 0; for (let b = 3; b < 7; b++) for (const third of [null, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    if ((b === 3 && third === 9) || (b === 5 && third === 4) || (b === 6 && third === null)) continue; const t = newTable(2, CH); const f = (n) => ({ 0: 'K', 1: 'A' }[n] || n); rig(t, `S${third === null ? 6 : 4} H${b} DK CK${third === null ? '' : ` H${f(third)}`}`); t.act(0, 'bank:100'); t.act(1, 'banco'); flow(t); t.act(1, third === null ? 'bleibt' : 'karte'); assert.equal(t.state.phase, 'wahlB'); const id = think(t, 0, brain, 3, makeRng(1)); assert.equal(id, game.odds.bankDraws(b, third) ? 'karte' : 'bleibt', `Bank ${b}, dritte Karte ${third}`); same += 1;
  }
  assert.equal(same, 41);
});
test('KI als Punto: zieht mit fünf meistens, aber nicht immer', () => { const t = newTable(2, CH); rig(t, 'S5 H2 DK C4'); t.act(0, 'bank:100'); t.act(1, 'banco'); flow(t); const rng = makeRng(2); let n = 0; for (let i = 0; i < 1100; i++) if (think(t, 1, brain, 3, rng) === 'karte') n += 1; assert.ok(Math.abs(n / 1100 - 9 / 11) < 0.04, `${n}`); });

/* ------------------------------------------------------------------ */
/* Anzeige, Ergebnis, Erfolge                                           */
/* ------------------------------------------------------------------ */
test('Verlauf: P, B und G mit Farbe, und die Hilfe sagt, dass er nichts vorhersagt', () => {
  const t = newTable(1); for (const f of [B_WINS, TIE, B_WINS, B_WINS]) coup({ punto: 20 }, f, {}, t); const { beads, tip } = t.view(0); assert.equal(beads.row, 'BGBB'); assert.deepEqual(Object.entries(beads.kinds).map(([k, x]) => [k, x.text.en || x.text, x.tone]), [['P', 'P', 'blue'], ['B', 'B', 'red'], ['G', 'T', 'green']]); assert.match(beads.note.de, /hängt nicht davon ab/); assert.match(tip.de, /3-mal Banco in Folge: Das sagt nichts über den nächsten Coup/);
});
test('Hilfe: sagt zu jedem Feld, was es im Schnitt kostet', () => {
  const t = newTable(1, { paare: 'alle', drachenbonus: true, grossklein: true, sechs: 'karten', provision: 'drache' }); for (const f of t.view(0).fields.rows.flat()) { t.act(0, `auf:${f.id}`); assert.match(t.view(0).tip.de, /(kostet dich das im Schnitt etwa \d+|gewinnst du damit)/, f.id); assert.ok(t.view(0).tip.de.length < 190, `${f.id}: ${t.view(0).tip.de.length}`); t.act(0, 'leer'); }
  const free = newTable(1, { provision: 'ohne' }); free.act(0, 'auf:banco'); assert.match(free.view(0).tip.de, /gewinnst du damit im Schnitt etwa 1 dazu/);
});
test('Tipp-Knopf begründet jede Wahl', () => { const rng = makeRng(3); for (const art of ['punto', 'chemin']) play(new Table({ game, manifest, players: 2, options: { art, coups: 5 }, rounds: 3, seed: 2 }), (t, s) => { const id = think(t, s, brain, 3, rng); if (id !== 'weiter') { const why = game.explain(t.state, s, id); assert.ok(why?.de && why.en, id); } return id; }); });

test('Zustand: als Text speicherbar, eine zweite Runde nimmt Schlitten und Verlauf mit', () => {
  const t = new Table({ game, manifest, players: 2, rounds: 3, seed: 4 }); const rng = makeRng(1); while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, 1, rng)); } }
  const { carry, points: won } = t.result; assert.equal(carry.trail.length, 10); const played = cardsIn(carry.out).length; assert.ok(played >= 40 && played <= 61); assert.deepEqual(cardsIn(carry.out), cardsIn(carry.out).slice().sort(), 'die Reihenfolge verrät nichts'); t.nextRound(); assert.equal(t.state.stock.length / 4, 416 - played, 'die verbrannten Karten bleiben unbekannt'); assert.equal(t.view(0).beads.row, carry.trail); assert.deepEqual(t.state.coins.map((c, i) => c - t.state.debt[i] - 1000), won); assert.deepEqual(JSON.parse(JSON.stringify(t.state)), t.state);
});

test('Erfolge: Neun auf Anhieb, Banco und Glückssträhne', () => {
  const feats = (t) => { while (t.state.phase !== 'fertig') { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, ids(t, s).find((x) => /aussetzen|abgeben|passe|bleibt/.test(x)) || ids(t, s)[0]); } } for (const s of t.turns().slice()) t.act(s, 'weiter'); return t.result.feats || []; };
  assert.deepEqual(feats(coup({ punto: 20 }, 'S9 H2 DK C4')), [['neun']]); assert.deepEqual(feats(coup({ banco: 20 }, 'S9 H2 DK C4')), [], 'verloren'); assert.deepEqual(feats(coup({ punto: 20 }, P_WINS)), []);
  const b = bank(100, ['passe', 'banco'], 'S7 H2 DK C4'); flow(b); b.act(2, 'bleibt'); if (b.state.phase === 'wahlB' && b.turns().includes(0)) b.act(0, 'bleibt'); flow(b); assert.deepEqual(b.state.feats, [[], [], ['banco']]);
  const s = newTable(1); for (let i = 0; i < 6; i++) { assert.equal(s.state.feats, undefined); coup({ punto: 20 }, P_WINS, {}, s); if (i === 2) { bet(s); flow(s); } } assert.deepEqual(s.state.feats, [['serie']], 'Aussetzen unterbricht die Strähne nicht');
});

test('Lektionen: laufen durch, sind kurz genug und nennen richtige Zahlen', async () => {
  const { lessons } = JSON.parse(await readFile(new URL('lektionen.json', folder), 'utf8')); assert.equal(lessons.length, 2);
  for (const l of lessons) { assert.deepEqual(runLesson({ game, manifest, brain }, l), []); for (const s of l.steps) for (const t of [s.say, s.ask, s.free, s.end, ...(s.answers || []).map((a) => a.say)].filter(Boolean)) for (const lang of ['de', 'en']) assert.ok(t[lang].length <= 170, `${l.id}: ${t[lang].length} Zeichen: ${t[lang]}`); }
});
test('Ohne Angaben gilt Punto Banco mit 5 %', () => { const o = defaultOptions(manifest); assert.equal(o.art, 'punto'); assert.equal(o.provision, 'fuenf'); assert.equal(o.gleichquote, 8); });

/* ------------------------------------------------------------------ */
/* Stufe 4                                                              */
/* ------------------------------------------------------------------ */
test('Profi: setzt nach dem Stand, groß zum Einholen, vorsichtig in Führung, und nie auf teure Nebenwetten', () => {
  const plan = (coins, change = () => {}, options = {}) => { const t = newTable(3, options); const s = t.state; s.coins = coins; change(s); return brain.plan4({ state: s, seat: 0, fields: [...new Set(game.view(s, 0).fields.rows.flat().map((f) => f.id))], odds: game.odds, frame: { round: 1, rounds: 1, totals: [0, 0, 0] } }); }; const last = (s) => { s.coup = s.coups; }; const sum = (x) => kit.sum(Object.values(x));
  const behind = plan([870, 1000, 990], last); assert.ok(behind.banco >= 140 || behind.punto >= 140, JSON.stringify(behind)); assert.ok(sum(plan([1400, 1000, 990], last)) <= 20, 'weit vorn'); const even = plan([900, 1000, 990], (s) => { s.last = s.last.map(() => ({ banco: 20 })); }); assert.ok(even.punto >= 20 || even.banco > 20, 'mit demselben Einsatz auf demselben Feld holt niemand auf'); const far = plan([300, 1000, 990], last); assert.ok(far.gleich, 'nur der Gleichstand reicht noch');
  const sides = plan([1000, 1000, 1000], () => {}, { paare: 'alle', drachenbonus: true, sechs: 'zwoelf', grossklein: true }); assert.deepEqual(Object.keys(sides).filter((f) => !['punto', 'banco'].includes(f)), []); const one = newTable(1); let n = 0; while (one.state.phase === 'setzen' && one.turns().length && n++ < 9) one.act(0, think(one, 0, brain, 4, makeRng(1))); assert.deepEqual(one.state.bets[0], { banco: 20 }, 'allein zählt nur der Schnitt');
});
test('Profi: gültige Züge in allen drei Spielarten', () => {
  const rng = makeRng(8); const sets = [{}, { art: 'mini', provision: 'super6', grenze: 0, spiele: 2 }, { art: 'chemin' }, { art: 'chemin', punto5: 'frei', bankzug: 'grenz', wandern: 'leer', abgabe: false, suivi: false, grenze: 500 }, { provision: 'ohne', gleichquote: 9, paare: 'zwei', drachenbonus: true, coups: 5, grenze: 500 }];
  sets.forEach((o, i) => { for (const players of [1, 3 + (i % 2)]) { const t = newTable(players, { coups: 5, ...o }, { seed: 30 + i }); let n = 0; while (!t.over && n++ < 3000) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const id = think(t, s, brain, 4, rng, { ms: 300 }); assert.ok(t.legal(s).some((a) => a.id === id)); t.act(s, id); } assert.ok(t.over, JSON.stringify(o)); } });
});
