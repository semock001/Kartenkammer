/*
 * Watten: Rangfolge, Zugeben, Erhöhen, Spielarten, Hausregeln, Serie, KI.
 * Aufruf: node --test tests/watten.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, makeRng, validateManifest, defaultOptions, think, clone } from '../core/runtime.js';

const folder = new URL('../packs/games/watten/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = (await import(new URL('game.js', folder).href)).default(kit);
const brain = (await import(new URL('ai.js', folder).href)).default(kit);

/* ------------------------------------------------------------------ */
/* Helfer                                                               */
/* ------------------------------------------------------------------ */
const said = [];
const ctx = () => ({ rng: makeRng(5), emit: (e) => said.push(e), options: {}, manifest });
const setup = (options = {}, { players = 4, dealer = players - 1, totals, carry = null, goal = 15, seed = 1 } = {}) => game.setup({ players, dealer, round: 1, rounds: 99, goal, totals: totals || new Array(players).fill(0), carry, rng: makeRng(seed), manifest, options: { ...defaultOptions(manifest), ...options }, emit: (e) => said.push(e) });
const ids = (s, seat) => game.legal(s, seat).map((a) => a.id);
const faces = (s, seat) => game.legal(s, seat).filter((a) => a.id.startsWith('karte:')).map((a) => kit.face(a.card)).sort();
const act = (s, id, seat = game.turn(s)) => { assert.ok(ids(s, seat).includes(id), `Sitz ${seat} darf ${id}, erlaubt: ${ids(s, seat)}`); game.apply(s, seat, id, ctx()); return s; };
const cards = (text) => text.split(' ').filter(Boolean).map((f) => `${f}.0`);
/** Laufende Runde mit vorgegebenen Händen, Schlag und Farbe stehen fest. Vorhand ist Sitz 0. */
function playing(hands, schlag, farbe, options = {}, more = {}) {
  const s = setup(options, { players: hands.length, ...more }); s.hands = hands.map(cards); s.stock = game.deckOf(s.opt).filter((c) => !s.hands.flat().includes(c)); said.length = 0;
  for (const x of s.names) { s.turn = x.seat; if (s.opt.ansage === 'laut') act(s, x.what === 'schlag' ? `schlag:${schlag}` : `farbe:${farbe}`); else act(s, `zeig:${s.hands[x.seat].find((c) => (x.what === 'schlag' ? c[1] === schlag : c[0] === farbe))}`); }
  return s;
}
/** Legt Blätter der Reihe nach, volle Stiche werden eingesammelt. */
function go(s, text) { for (const f of text.split(' ')) { act(s, `karte:${f}.0`); if (game.auto(s)) game.apply(s, null, 'einsammeln', ctx()); } return s; }
/** Wer gewinnt den Stich? Die Karten liegen ab Sitz 0. */
const takes = (trick, schlag, farbe, options = {}) => { const s = setup(options, { players: 4 }); s.schlag = schlag; s.farbe = farbe; return game.winnerOf(s, cards(trick).map((card, seat) => ({ seat, card }))); };
const ends = (s) => { const r = game.result(s); assert.ok(r, 'Runde ist zu Ende'); return r; };

test('Manifest stimmt, und jede Hausregel hat eine Erklärung', () => {
  assert.deepEqual(validateManifest(manifest), []);
  for (const o of manifest.options) for (const l of ['de', 'en']) { assert.ok(o.help[l].length > 20, o.id); assert.ok(!/[–—…]/.test(JSON.stringify(o)), `${o.id} ohne Gedankenstriche`); }
});

test('Geben: fünf Karten für jeden, zu zweit, zu dritt und zu viert, Vorhand nennt zuerst', () => {
  for (const players of [2, 3, 4]) {
    const s = setup({}, { players }); assert.deepEqual(s.hands.map((h) => h.length), new Array(players).fill(5)); assert.equal(s.stock.length, 32 - 5 * players); assert.equal(new Set([...s.hands.flat(), ...s.stock]).size, 32);
    assert.equal(game.turn(s), 0); assert.equal(ids(s, 0).length, 8); assert.deepEqual(ids(s, 1), []);
  }
});

/* ------------------------------------------------------------------ */
/* Rangfolge                                                            */
/* ------------------------------------------------------------------ */
test('Bayerisch: Maxi, Belli, Spitz, der Rechte, Schläge, Trumpffarbe, dann nichts', () => {
  const s = setup(); s.schlag = 'Q'; s.farbe = 'S';
  const order = ['HK', 'D7', 'C7', 'SQ', 'CQ', 'SA', 'SK', 'SJ', 'ST', 'S9', 'S8', 'S7'];
  for (let i = 1; i < order.length; i++) assert.ok(game.power(s, `${order[i - 1]}.0`) > game.power(s, `${order[i]}.0`), `${order[i - 1]} über ${order[i]}`);
  assert.equal(game.power(s, 'CQ.0'), game.power(s, 'HQ.0')); assert.ok(game.power(s, 'S7.0') >= 20); assert.ok(game.power(s, 'HA.0') < 20);
  assert.equal(takes('CQ HQ DQ HA', 'Q', 'S'), 0, 'von gleichen Schlägen gewinnt der erste'); assert.equal(takes('S7 HA DA CA', 'Q', 'S'), 0); assert.equal(takes('HT DA HA CA', 'Q', 'S'), 2, 'sonst gilt die ausgespielte Farbe');
});

test('Ist die Sieben Schlag oder Herz-König der Rechte, bleiben die Kritischen oben', () => {
  assert.equal(takes('S7 D7 HK C7', '7', 'S'), 2); assert.equal(takes('S7 C7 D7 H7', '7', 'S'), 2); assert.equal(takes('CK HK SK DK', 'K', 'H'), 1);
});

test('Ohne Kritische sind Herz-König, Schellen- und Eichel-Sieben gewöhnliche Karten', () => {
  const o = { spielart: 'ohne' }; assert.equal(takes('HK S7 D7 C7', 'Q', 'S', o), 1); assert.equal(takes('HK CQ SQ D7', 'Q', 'S', o), 2);
});

test('Tirol: 33 Karten, der Weli liegt gleich unter dem Rechten', () => {
  const s = setup({ spielart: 'tirol' }); assert.equal(s.stock.length, 13); assert.ok([...s.hands.flat(), ...s.stock].includes('D6.0'));
  assert.equal(takes('CQ D6 HQ SA', 'Q', 'S', { spielart: 'tirol' }), 1); assert.equal(takes('CQ D6 SQ SA', 'Q', 'S', { spielart: 'tirol' }), 2);
});

test('Südtirol: der Gute über dem Rechten, der Weli ist der kleinste Trumpf', () => {
  const o = { spielart: 'suedtirol' }; assert.equal(takes('SQ SK CQ SA', 'Q', 'S', o), 1, 'Gras-König ist der Gute'); assert.equal(takes('SA S7 S8 S9', 'A', 'S', o), 1, 'über dem Ass steht die Sieben');
  assert.equal(takes('HA D6 HK DA', 'Q', 'S', o), 1); assert.equal(takes('HA D6 S7 DA', 'Q', 'S', o), 2);
});

test('Guter und Weli einzeln: mit Kritischen, als kleinste Schellen, ohne', () => {
  assert.equal(takes('SQ SK D7 SA', 'Q', 'S', { guter: 'mit' }), 2); assert.equal(takes('SQ SK SA S7', 'Q', 'S', { guter: 'mit' }), 1);
  assert.equal(takes('D6 D8 HA S9', 'Q', 'C', { weli: 'schellen' }), 1); assert.equal(takes('HA D6 CA S9', 'Q', 'S', { weli: 'schellen' }), 3);
  assert.equal(setup({ spielart: 'tirol', weli: 'kein' }).stock.length, 12); assert.equal(takes('SQ SK SA S7', 'Q', 'S', { spielart: 'suedtirol', guter: 'ohne' }), 0);
});

/* ------------------------------------------------------------------ */
/* Zugeben                                                              */
/* ------------------------------------------------------------------ */
const HANDS = ['SQ SA C8 C9 CT', 'S8 HK DQ HA D9', 'S9 H8 H9 HT HJ', 'D8 DT DJ DK DA'];
test('Trumpf oder Kritisch: nur wenn der Rechte ausgespielt wird, andere Schläge zählen nicht', () => {
  let s = playing(HANDS, 'Q', 'S'); assert.equal(game.turn(s), 0); go(s, 'SQ'); assert.deepEqual(faces(s, 1), ['HK', 'S8']); const v = game.view(s, 1); assert.ok(v.why['DQ.0'].de.includes('Schläge')); assert.ok(v.prompt.de.includes('Kritisch'));
  go(s, 'S8 S9'); assert.equal(faces(s, 3).length, 5, 'wer nichts davon hat, ist frei'); go(s, 'D8'); assert.deepEqual(s.none[3], ['T']);
  s = playing(HANDS, 'Q', 'S'); go(s, 'SA'); assert.equal(faces(s, 1).length, 5);
});
test('Zugeben als Hausregel: erster Stich, jeder Trumpf, Farbzwang, nie', () => {
  let s = playing(HANDS, 'Q', 'S', { zugeben: 'erster' }); go(s, 'SA HA S9 DK SQ'); assert.equal(faces(s, 1).length, 4, 'im zweiten Stich nicht mehr');
  s = playing(HANDS, 'Q', 'S', { zugeben: 'trumpf' }); go(s, 'SA'); assert.deepEqual(faces(s, 1), ['HK', 'S8']);
  s = playing(['SA C8 C9 CT CJ', 'SQ HK DQ HA D9', 'S9 H8 H9 HT HJ', 'D8 DT DJ DK DA'], 'Q', 'S', { zugeben: 'trumpf' }); go(s, 'SA'); assert.equal(faces(s, 1).length, 5, 'Rechten und Kritische darf man zurückhalten');
  s = playing(['H7 C8 C9 CT CJ', 'SQ HK DQ HA D9', 'S9 H8 H9 HT HJ', 'D8 DT DJ DK DA'], 'Q', 'S', { zugeben: 'farbe' }); go(s, 'H7'); assert.deepEqual(faces(s, 1), ['DQ', 'HA', 'HK', 'SQ']); go(s, 'HA'); assert.deepEqual(faces(s, 2), ['H8', 'H9', 'HJ', 'HT', 'S9']); go(s, 'H8 D8'); assert.deepEqual(s.none[3], ['H']);
  s = playing(HANDS, 'Q', 'S', { zugeben: 'nie' }); go(s, 'SQ'); assert.equal(faces(s, 1).length, 5);
  s = playing(HANDS, 'Q', 'S', { spielart: 'suedtirol' }); go(s, 'SA'); assert.deepEqual(faces(s, 1), ['S8'], 'in Südtirol gilt es bei jedem Trumpf');
});

/* ------------------------------------------------------------------ */
/* Wertung und Erhöhen                                                  */
/* ------------------------------------------------------------------ */
const STRONG = ['HK D7 C7 S8 S9', 'H8 H9 HT HJ C8', 'C9 CT CJ SK SA', 'D8 D9 DT DJ DK'];
test('Drei Stiche beenden die Runde und bringen beiden Partnern zwei Punkte, die Maschin wird gemerkt', () => {
  const s = playing(STRONG, 'Q', 'S'); go(s, 'HK H8 C9 D8 D7 H9 CT D9 C7 HT CJ DT'); const r = ends(s); assert.deepEqual(r.points, [2, 0, 2, 0]); assert.deepEqual(r.winners, [0, 2]); assert.equal(r.total, '2');
  assert.ok(r.feats[0].includes('maschin')); assert.ok(!r.feats[2].includes('maschin')); assert.ok(!r.feats[0].includes('hoch')); const zero = structuredClone(s); zero.tricks = [2, 0, 1, 0]; assert.ok(game.result(zero).feats[2].includes('nullzu')); zero.tricks = [2, 1, 1, 0]; assert.ok(!(game.result(zero).feats[2] || []).includes('nullzu')); assert.deepEqual(ids(s, 0), []);
});
test('Erhöhen und mitgehen: danach darf nur die andere Seite erhöhen', () => {
  const s = playing(STRONG, 'Q', 'S'); act(s, 'mehr'); assert.equal(s.phase, 'antwort'); assert.equal(game.turn(s), 1); act(s, 'eher'); assert.equal(game.turn(s), 3, 'erst der Partner entscheidet'); act(s, 'mit');
  assert.equal(s.value, 3); assert.equal(game.turn(s), 0); assert.ok(!ids(s, 0).includes('mehr')); go(s, 'HK'); assert.ok(ids(s, 1).includes('mehr')); act(s, 'mehr'); assert.equal(s.ask.value, 4); assert.equal(game.turn(s), 2); act(s, 'mit'); assert.equal(s.value, 4);
  go(s, 'H8 C9 D8 D7 H9 CT D9 C7 HT CJ DT'); const r = ends(s); assert.deepEqual(r.points, [4, 0, 4, 0]); assert.equal(r.lines.length, 3); for (const seat of [0, 2]) assert.ok(r.feats[seat].includes('hoch') && r.feats[seat].includes('nullzu') === !(s.tricks[1] + s.tricks[3])); assert.ok(r.feats[0].includes('erhoeht')); assert.ok(!r.feats[2].includes('erhoeht'));
});
test('Gleich zurück erhöhen, dann aufgeben: Es zählt, was schon galt', () => {
  const s = playing(STRONG, 'Q', 'S'); act(s, 'mehr'); act(s, 'mehr', 1); assert.equal(s.value, 3); assert.equal(s.ask.value, 4); act(s, 'eher', 2); assert.ok(!ids(s, 0).includes('eher')); act(s, 'auf', 0);
  const r = ends(s); assert.deepEqual(r.points, [0, 3, 0, 3]); assert.ok(r.title.de.includes('Aufgegeben'));
});
test('Bluff: gewonnen, weil die anderen aufgeben, ohne Schlag und Kritischen', () => {
  const weak = ['H8 H9 HT HJ C8', 'D8 D9 DT DJ DK', 'HK D7 C7 S8 S9', 'C9 CT CJ SK SA']; const s = playing(weak, 'Q', 'S'); act(s, 'mehr'); act(s, 'eher'); act(s, 'auf'); const r = ends(s); assert.deepEqual(r.points, [2, 0, 2, 0]); assert.deepEqual(r.feats[0], ['bluff']);
  assert.equal(game.view(s, 1).zones[0].cards[0].face, null, 'die Karten bleiben verdeckt'); const t = playing(weak, 'Q', 'S', { aufdecken: true }); act(t, 'mehr'); act(t, 'eher'); act(t, 'auf'); assert.equal(game.view(t, 1).zones[0].cards.every((c) => c.face), true);
  const u = playing(STRONG, 'Q', 'S'); act(u, 'mehr'); act(u, 'eher'); act(u, 'auf'); assert.ok(!(ends(u).feats?.[0] || []).includes('bluff'), 'mit Kritischen war es keiner');
});
test('Einer antwortet allein, Grenze, gar nicht und jederzeit', () => {
  let s = playing(STRONG, 'Q', 'S', { antwort: 'einer' }); act(s, 'mehr'); assert.deepEqual(ids(s, 1), ['mit', 'auf', 'mehr']); act(s, 'auf'); assert.deepEqual(ends(s).points, [2, 0, 2, 0]);
  s = playing(STRONG, 'Q', 'S', { grenze: 3 }); act(s, 'mehr'); assert.ok(!ids(s, 1).includes('mehr')); act(s, 'mit'); go(s, 'HK'); assert.ok(!ids(s, 1).includes('mehr'));
  s = playing(STRONG, 'Q', 'S', { erhoehen: 'nie' }); assert.ok(!ids(s, 0).includes('mehr'));
  s = playing(STRONG, 'Q', 'S'); assert.deepEqual(ids(s, 3), []); s = playing(STRONG, 'Q', 'S', { erhoehen: 'jederzeit' }); assert.deepEqual(ids(s, 3), ['mehr']); act(s, 'mehr', 3); assert.equal(game.turn(s), 0); act(s, 'mit', 0); assert.equal(game.turn(s), 0); assert.equal(s.phase, 'play');
});
test('Gespannt: nicht erhöhen, um drei spielen, wählen oder ohne Folgen', () => {
  const totals = [13, 5, 13, 5]; let s = playing(STRONG, 'Q', 'S', {}, { totals }); assert.ok(!ids(s, 0).includes('mehr')); assert.equal(game.tempting(s, 0)[0].id, 'mehr'); go(s, 'HK'); assert.ok(ids(s, 1).includes('mehr')); assert.ok(game.view(s, 1).seats[0].badges.some((b) => b.text.de === 'Gespannt'));
  s = playing(STRONG, 'Q', 'S', { gespannt: 'drei' }, { totals }); assert.equal(s.value, 3); go(s, 'HK'); assert.ok(!ids(s, 1).includes('mehr')); go(s, 'H8 C9 D8 D7 H9 CT D9 C7 HT CJ DT'); assert.equal(ends(s).points[0], 3);
  s = playing(STRONG, 'Q', 'S', { gespannt: 'wahl' }, { totals }); assert.equal(s.phase, 'antwort'); assert.equal(game.turn(s), 0); assert.deepEqual(ids(s, 0), ['mit', 'eher']); act(s, 'eher'); act(s, 'auf', 2); assert.deepEqual(ends(s).points, [0, 2, 0, 2]);
  s = playing(STRONG, 'Q', 'S', { gespannt: 'wahl' }, { totals }); act(s, 'mit'); assert.equal(s.value, 3); assert.equal(game.turn(s), 0); assert.ok(!ids(s, 0).includes('mehr'));
  s = playing(STRONG, 'Q', 'S', { gespannt: 'wahl' }, { totals: [13, 14, 13, 14] }); assert.equal(s.phase, 'play', 'sind beide gespannt, wird einfach gespielt');
  s = playing(STRONG, 'Q', 'S', { gespannt: 'frei' }, { totals }); assert.ok(ids(s, 0).includes('mehr'));
  s = playing(STRONG, 'Q', 'S', {}, { totals: [8, 0, 8, 0], goal: 11 }); assert.ok(ids(s, 0).includes('mehr'), 'mit 8 von 11 noch nicht gespannt'); s = playing(STRONG, 'Q', 'S', {}, { totals: [9, 0, 9, 0], goal: 11 }); assert.ok(!ids(s, 0).includes('mehr'));
});
test('Foul: falsche Karte oder gespannt erhöht, die Runde geht an die anderen', () => {
  const t = new Table({ game, manifest, players: 4, seed: 3, help: ['faul', 'faul', 'faul', 'faul'], dealer: 3 }); t.state = playing(HANDS, 'Q', 'S'); t.act(0, 'karte:SQ.0'); assert.ok(t.tries(1).some((x) => x.id === '?DQ.0')); t.attempt(1, '?DQ.0'); assert.deepEqual(t.result.points, [2, 0, 2, 0]);
  const u = new Table({ game, manifest, players: 4, seed: 3, help: ['faul', 'faul', 'faul', 'faul'], dealer: 3 }); u.state = playing(STRONG, 'Q', 'S', {}, { totals: [13, 0, 13, 0] }); u.attempt(0, '!mehr'); assert.deepEqual(u.result.points, [0, 2, 0, 2]);
});

/* ------------------------------------------------------------------ */
/* Schlag, Trumpf, Zeichen                                              */
/* ------------------------------------------------------------------ */
test('Wer nennt: getauscht oder Vorhand beides', () => {
  let s = setup({ nennt: 'getauscht' }); assert.deepEqual(ids(s, 0), ['farbe:C', 'farbe:S', 'farbe:H', 'farbe:D']); act(s, 'farbe:H'); assert.equal(game.turn(s), 3); act(s, 'schlag:9'); assert.equal(game.chief(s), 'H9.0'); assert.equal(game.turn(s), 0);
  s = setup({ nennt: 'vorhand' }); act(s, 'schlag:9'); assert.equal(game.turn(s), 0); act(s, 'farbe:H'); assert.equal(s.phase, 'play');
});
test('Karte zeigen: Nur was man hat, und alle merken sie sich', () => {
  const s = setup({ ansage: 'zeigen' }); assert.deepEqual(ids(s, 0), s.hands[0].map((c) => `zeig:${c}`)); const shown = s.hands[0][2]; act(s, `zeig:${shown}`); assert.equal(s.schlag, shown[1]); act(s, `zeig:${s.hands[3][0]}`);
  for (let i = 0; i < 20; i++) assert.ok(game.determinize(s, 1, makeRng(i)).hands[0].includes(shown));
});
test('Blind watten: Die Partner kennen Schlag und Trumpf nicht, zugeben muss niemand', () => {
  const s = setup({ ansage: 'blind' }); act(s, `zeig:${s.hands[0].find((c) => c !== 'D6.0')}`); act(s, `zeig:${s.hands[3][0]}`);
  const text = (seat) => JSON.stringify(game.view(s, seat).facts); assert.ok(text(1).includes('geheim')); assert.ok(!text(0).includes('geheim')); assert.ok(!text(3).includes('geheim')); assert.ok(!game.view(s, 1).zones[1].cards.some((c) => c.mark));
  const found = new Set(); for (let i = 0; i < 40; i++) { const x = game.determinize(s, 1, makeRng(i)); found.add(x.schlag + x.farbe); assert.ok([...x.hands[0]].some((c) => c[1] === x.schlag)); assert.ok(x.hands[3].some((c) => c[0] === x.farbe)); } assert.ok(found.size > 8, 'gedachte Trümpfe wechseln');
  act(s, ids(s, 0)[0]); assert.equal(faces(s, 1).length, 5); const three = setup({ ansage: 'blind' }, { players: 3 }); assert.equal(three.opt.blind, false);
});
test('Schönere Karten: Der Geber entscheidet, höchstens zweimal', () => {
  let s = setup({ schoener: true }); act(s, 'schoener'); assert.equal(game.turn(s), 3); const before = s.hands[0].join(); act(s, 'ja'); assert.notEqual(s.hands[0].join(), before); act(s, 'schoener'); act(s, 'ja'); assert.ok(!ids(s, 0).includes('schoener'));
  s = setup({ schoener: true }); const same = s.hands[0].join(); act(s, 'schoener'); act(s, 'nein'); assert.equal(s.hands[0].join(), same); assert.equal(game.turn(s), 0); assert.ok(!ids(s, 0).includes('schoener')); assert.ok(!ids(setup(), 0).includes('schoener'));
});
test('Abheben: Der Kritische unten gehört dem Abhebenden, und alle wissen es', () => {
  const deck = kit.buildDeck(manifest.deck).filter((c) => !['HK.0', 'D7.0'].includes(c)); const rng = makeRng(1); rng.stack = [...deck, 'D7.0', 'HK.0'];
  const s = game.setup({ players: 4, dealer: 3, round: 1, rounds: 99, goal: 15, totals: [0, 0, 0, 0], carry: null, rng, manifest, options: { ...defaultOptions(manifest), abheben: true }, emit() {} });
  assert.deepEqual(s.cut, ['HK.0', 'D7.0']); assert.ok(s.hands[2].includes('HK.0') && s.hands[2].includes('D7.0')); assert.deepEqual(s.hands.map((h) => h.length), [5, 5, 5, 5]);
  for (let i = 0; i < 20; i++) assert.ok(game.determinize(s, 0, makeRng(i)).hands[2].includes('HK.0'));
});
test('Zeichen: einmal je Stich, für alle hörbar, abschaltbar, nur mit Partner', () => {
  let s = playing(STRONG, 'Q', 'S'); assert.equal(ids(s, 0).filter((x) => x.startsWith('sag')).length, 3); act(s, 'sag:hab'); assert.equal(game.turn(s), 0); assert.ok(!ids(s, 0).some((x) => x.startsWith('sag'))); assert.ok(game.view(s, 1).seats[0].badges.some((b) => b.text.de === 'Hab was')); assert.ok(said.some((e) => e.type === 'say' && e.text.de === 'Hab was!'));
  s = playing(STRONG, 'Q', 'S', { signale: false }); assert.ok(!ids(s, 0).some((x) => x.startsWith('sag'))); s = playing(STRONG.slice(0, 2), 'Q', 'S'); assert.ok(!ids(s, 0).some((x) => x.startsWith('sag')));
});
test('Zu dritt spielt Vorhand allein: nennt beides, zahlt an beide', () => {
  const s = playing(STRONG.slice(0, 3), 'Q', 'S'); assert.deepEqual(s.names.map((x) => x.seat), [0, 0]); assert.equal(game.partnerOf(s, 0), null); assert.equal(game.partnerOf(s, 1), 2); act(s, 'mehr'); act(s, 'eher', 1); act(s, 'mit', 2);
  go(s, 'HK H8 C9 D7 H9 CT C7 HT CJ'); assert.deepEqual(ends(s).points, [3, 0, 0]);
  const t = playing(['H8 H9 HT HJ C8', 'HK D7 C7 S8 S9', 'C9 CT CJ SK SA'], 'Q', 'S'); go(t, 'H8 HK C9 D7 CT H9 C7 CJ HT'); assert.deepEqual(ends(t).points, [0, 2, 2]);
});

/* ------------------------------------------------------------------ */
/* Partie                                                               */
/* ------------------------------------------------------------------ */
test('Guter und Bummerl: Nach einem gewonnenen Spiel geht es bei null weiter, erst der zweite Gute entscheidet', () => {
  const t = new Table({ game, manifest, players: 4, dealer: 3, seed: 1, options: { serie: 2, ziel: 11 } }); const win = () => { t.state.phase = 'play'; t.state.schlag = 'Q'; t.state.farbe = 'S'; t.state.hands = STRONG.map(cards); t.state.turn = 0; for (const f of 'HK H8 C9 D8 D7 H9 CT D9 C7 HT CJ DT'.split(' ')) { t.act(t.turns()[0], `karte:${f}.0`); if (t.auto()) t.runAuto(); } };
  t.totals = [9, 4, 9, 4]; t.state.sum = [9, 4, 9, 4]; win(); assert.equal(t.roundOver, true); assert.deepEqual(t.totals, [11, 4, 11, 4]); assert.equal(t.over, false, 'die Partie geht weiter'); assert.ok(t.result.notes.at(-1).de.includes('Bummerl'));
  t.nextRound(); assert.deepEqual(t.totals, [0, 0, 0, 0]); assert.deepEqual(t.state.gute, [1, 0, 1, 0]); assert.ok(game.view(t.state, 1).facts.some((f) => f.value === '0 : 1')); t.totals = [9, 4, 9, 4]; t.state.sum = [9, 4, 9, 4]; win(); assert.equal(t.over, true);
});
test('Ohne Serie endet die Partie am Punktziel', () => { const t = new Table({ game, manifest, players: 4, dealer: 3, seed: 1 }); t.totals = [13, 0, 13, 0]; t.state = playing(STRONG, 'Q', 'S'); for (const f of 'HK H8 C9 D8 D7 H9 CT D9 C7 HT CJ DT'.split(' ')) { t.act(t.turns()[0], `karte:${f}.0`); if (t.auto()) t.runAuto(); } assert.equal(t.over, true); });

test('Gedachte Verteilungen passen zu allem, was der Sitz weiß', () => {
  const s = playing(HANDS, 'Q', 'S'); go(s, 'SQ S8 S9 D8'); const all = game.deckOf(s.opt).slice().sort(); let differs = 0;
  for (let i = 0; i < 60; i++) { const x = game.determinize(s, 0, makeRng(i)); assert.deepEqual(x.hands[0], s.hands[0]); assert.deepEqual([...x.hands.flat(), ...x.stock, ...x.log.map((y) => y.card)].sort(), all); assert.ok(!x.hands[3].some((c) => game.isTrump(s, c)), 'Sitz 3 hat weder Trumpf noch Kritischen'); differs += x.hands[1].join() !== s.hands[1].join(); }
  assert.ok(differs > 50);
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
const pick = (s, seat, level = 3, seed = 1) => { const legal = game.legal(s, seat); const rng = makeRng(seed); const id = brain.choose({ view: game.view(s, seat), legal, seat, level, rng, options: {}, game, sample: () => game.determinize(s, seat, rng) }); assert.ok(legal.some((a) => a.id === id), id); return id; };
/** Ohne Zeichen und Erhöhen: nur die Karte. */
const card = (s, seat, level) => { const x = clone(s); x.opt.signale = false; x.opt.erhoehen = 'nie'; return pick(x, seat, level); };

test('KI: Der Rechenkern kennt dieselben Regeln fürs Zugeben wie das Spiel', () => {
  const { lab } = brain; const rng = makeRng(9);
  for (let i = 0; i < 400; i++) {
    const s = setup({ zugeben: rng.pick(['hauptschlag', 'erster', 'trumpf', 'farbe', 'nie']), spielart: rng.pick(['bayern', 'ohne', 'tirol', 'suedtirol']), guter: rng.pick(['mit', 'ohne']) }, { seed: i }); s.schlag = rng.pick([...'789TJQKA']); s.farbe = rng.pick([...'CSHD']); s.phase = 'play'; s.turn = 0;
    game.apply(s, 0, `karte:${rng.pick(s.hands[0])}`, ctx()); lab.useRules(game, s.opt); const hands = s.hands.map((h) => h.map((c) => lab.CODE[c])); const t = lab.tableOf(s.schlag, s.farbe); lab.load(t, hands); const mask = lab.legalMask(1, lab.CODE[s.trick[0].card]); const order = hands[1].slice().sort((a, b) => t.pw[a] - t.pw[b]);
    assert.deepEqual(order.filter((_, k) => mask >> k & 1).sort(), game.playable(s, 1).map((c) => lab.CODE[c]).sort(), `${JSON.stringify(s.opt)} ${s.schlag}${s.farbe} ${s.trick[0].card}`);
  }
});
test('KI: sticht als Letzte mit der kleinsten Karte, die reicht, und lässt dem Partner seinen Stich', () => {
  let s = playing(['HK D7 HA C8 C9', 'H8 H9 HT HJ D8', 'D9 DT DJ DK DA', 'SA S7 H7 CT CK'], 'Q', 'S'); go(s, 'HK H8 D9 H7 D7 H9 DT CT HA HT DJ'); assert.equal(card(s, 3), 'karte:S7.0'); for (const level of [2, 3]) assert.ok(['karte:S7.0', 'karte:SA.0'].includes(card(s, 3, level)), 'der dritte Stich der anderen wäre das Ende');
  s = playing(['H8 H9 HT HJ D8', 'HA C8 C9 CT CJ', 'D9 DT DJ DK DA', 'HK SA S7 H7 CK'], 'Q', 'S'); go(s, 'H8 HA D9'); assert.ok(!['karte:HK.0', 'karte:SA.0'].includes(card(s, 3)), 'die hohen Trümpfe bleiben auf der Hand');
});
test('KI: nennt den Wert, den sie zweimal hat, und als Geber die Farbe des eigenen Schlags', () => {
  let s = setup(); s.hands = ['ST DT C8 H9 DJ', 'H8 HJ C9 D9 CQ', 'HA D8 SJ DK CA', 'S8 SK HT S9 H7'].map(cards); s.stock = game.deckOf(s.opt).filter((c) => !s.hands.flat().includes(c)); assert.equal(pick(s, 0), 'schlag:T');
  s = setup(); s.hands = ['H8 HJ C9 D9 CQ', 'ST DT C8 H9 DJ', 'HA D8 SJ DK CA', 'SQ SK S8 S9 H7'].map(cards); s.stock = game.deckOf(s.opt).filter((c) => !s.hands.flat().includes(c)); act(s, 'schlag:Q'); assert.equal(pick(s, 3), 'farbe:S');
});
test('KI: gibt mit den drei Kritischen nie auf und ohne jede Aussicht schon', () => {
  let s = playing(['H8 H9 HT HJ C8', 'HK D7 C7 S8 S9', 'C9 CT CJ SK SA', 'D8 D9 DT DJ DK'], 'Q', 'S', { antwort: 'einer' }); act(s, 'mehr'); for (const level of [2, 3]) assert.ok(['mit', 'mehr'].includes(pick(s, 1, level)));
  s = playing(['HK D7 C7 S8 S9', 'H8 H9 HT HJ C8', 'C9 CT CJ SK SA', 'D8 D9 DT DJ DK'], 'Q', 'S', { antwort: 'einer' }); go(s, 'HK H8 C9 D8 D7 H9 CT D9'); act(s, 'mehr'); for (const level of [1, 2, 3]) assert.equal(pick(s, 1, level), 'auf');
});
test('KI: erhöht mit einem sicheren Sieg und bleibt unter der Zeitgrenze', () => {
  let raised = 0; for (let i = 0; i < 6; i++) { const s = playing(STRONG, 'Q', 'S', { signale: false }); go(s, 'HK H8 C9 D8'); const a = performance.now(); raised += pick(s, 0, 3, i) === 'mehr'; assert.ok(performance.now() - a < 600); } assert.ok(raised >= 3, `${raised} von 6`);
});
test('KI: spielt jede Stufe, jede Spielerzahl und bunte Hausregeln ohne Fehler zu Ende', () => {
  const rng = makeRng(4); let n = 0;
  for (const players of [2, 3, 4]) for (const level of [1, 2]) for (const o of [{}, { ansage: 'blind', schoener: true, abheben: true }, { spielart: 'suedtirol', nennt: 'getauscht', gespannt: 'wahl', ziel: 11 }, { spielart: 'tirol', ansage: 'zeigen', zugeben: 'farbe', erhoehen: 'jederzeit' }]) {
    const t = new Table({ game, manifest, players, seed: ++n, options: o }); let guard = 0;
    while (!t.roundOver && ++guard < 200) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, think(t, s, brain, level, rng)); } assert.ok(t.roundOver);
  }
});

/* ---------------------------------------------------------------- Profi (Stufe 4) */
/** Feste Zahl von Verteilungen und Runden statt Uhr, damit ein voller Rechner nichts ändert. Fehler im Gehirn fängt think() ab, deshalb werden sie hier gesammelt. */
const makeBrain = (await import(new URL('ai.js', folder).href)).default; const profi = makeBrain(kit); Object.assign(profi.lab.PROFI, { rounds: 200, most: 60 }); const failed = [];
const steady = { top: 4, choose(x) { try { const id = profi.choose(x); if (!x.legal.some((a) => a.id === id)) failed.push(`unerlaubt: ${id}`); return id; } catch (e) { failed.push(e.stack); throw e; } } };
const pro = (t, seat = t.turns()[0], seed = 5) => think(t, seat, steady, 4, makeRng(seed), { ms: 60000 });

test('Profi: spielt in jeder Spielart erlaubt zu Ende', () => {
  for (const [players, options] of [[4, {}], [3, {}], [2, {}], [4, { ansage: 'blind' }], [4, { spielart: 'suedtirol', antwort: 'einer' }]]) {
    const t = new Table({ game, manifest, players, options, rounds: 1, single: true, seed: 11 }); let steps = 0;
    while (!t.roundOver) { assert.ok(steps++ < 600, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, pro(t, s, steps)); } assert.deepEqual(failed, [], JSON.stringify(options));
  }
});

test('Profi: hält die Zeit ein', (ctx) => {
  // Eine erfundene Uhr, die bei jedem Blick weiterläuft: So hängt nichts daran, wie schnell der Rechner ist.
  let clock = 0; ctx.mock.method(performance, 'now', () => (clock += 0.5)); const own = makeBrain(kit); const t = new Table({ game, manifest, players: 4, rounds: 1, single: true, seed: 12 }); const rng = makeRng(3); let steps = 0;
  while (!t.roundOver && steps++ < 60) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const from = clock; const id = think(t, s, own, 4, rng, { ms: 40 }); assert.ok(clock - from <= 44, `${id}: ${clock - from}`); t.act(s, id); }
});

test('Profi: gibt den sicheren Sieg nicht auf, erhöht damit und lässt sich von nichts halten, wenn alles verloren ist', () => {
  const top = (s, seat, seed = 1) => { const t = new Table({ game, manifest, players: 4, seed: 1 }); t.state = s; return pro(t, seat, seed); };
  let s = playing(['H8 H9 HT HJ C8', 'HK D7 C7 S8 S9', 'C9 CT CJ SK SA', 'D8 D9 DT DJ DK'], 'Q', 'S', { antwort: 'einer' }); act(s, 'mehr'); assert.ok(['mit', 'mehr'].includes(top(s, 1)));
  s = playing(['HK D7 C7 S8 S9', 'H8 H9 HT HJ C8', 'C9 CT CJ SK SA', 'D8 D9 DT DJ DK'], 'Q', 'S', { antwort: 'einer' }); go(s, 'HK H8 C9 D8 D7 H9 CT D9'); act(s, 'mehr'); assert.equal(top(s, 1), 'auf');
  let raised = 0; for (let i = 0; i < 8; i++) { const x = playing(STRONG, 'Q', 'S', { signale: false }); go(x, 'HK H8 C9 D8'); raised += top(x, 0, i) === 'mehr'; } assert.ok(raised >= 2, `${raised} von 8`);
  s = playing(['H8 H9 HT HJ D8', 'HA C8 C9 CT CJ', 'D9 DT DJ DK DA', 'HK SA S7 H7 CK'], 'Q', 'S', { signale: false, erhoehen: 'nie' }); go(s, 'H8 HA D9'); assert.ok(!['karte:HK.0', 'karte:SA.0'].includes(top(s, 3)), 'die hohen Trümpfe bleiben auf der Hand');
});
