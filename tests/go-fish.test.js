import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, Runner, think, makeRng, validateManifest } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/go-fish/game.js';
import makeBrain from '../packs/games/go-fish/ai.js';

const manifest = JSON.parse(await readFile(new URL('../packs/games/go-fish/paket.json', import.meta.url), 'utf8'));
const game = makeGame(kit); const brain = makeBrain(kit);
const cs = (text) => (text ? text.trim().split(/\s+/).map((c) => `${c}.0`) : []);
/** Tisch mit genau diesen Blättern, Sitz 0 fragt zuerst. pond: die erste Karte wird mit angel:0 zuerst gezogen. */
function exact(hands, options = {}, pond = '') {
  const n = hands.length; const t = new Table({ game, manifest, players: n, dealer: n - 1, rounds: 1, seed: 1, options }); const s = t.state; s.hands = hands.map(cs); s.stock = cs(pond).reverse(); s.phase = 'frage'; s.turn = 0; s.wen = n === 2 ? 1 : null;
  const all = (1 << (s.stock.length ? n + 1 : n)) - 1; const live = [...s.hands.flat(), ...s.stock]; for (const c in s.wer) s.wer[c] = live.includes(c) ? all : 0; return t;
}
const settle = (t, until) => { const events = []; while (t.auto() && t.auto().id !== until) events.push(...t.runAuto()); return events; };
/** Sitz fragt to nach einem Wert, dann läuft alles bis zum nächsten Zug. */
function ask(t, seat, to, r, until, suit) { const events = []; if (t.state.wen !== to) events.push(...t.act(seat, `wen:${to}`)); events.push(...t.act(seat, `wert:${r}`)); if (suit) events.push(...t.act(seat, `farbe:${suit}`)); events.push(...settle(t, until)); return events; }
const ids = (t, seat) => t.legal(seat).map((a) => a.id);
const zone = (v, id) => v.zones.find((z) => z.id === id);
const SLOW = { angeln: false };

test('Beschreibung ist gültig, Regeltexte kurz genug und ohne Gedankenstriche', async () => {
  assert.deepEqual(validateManifest(manifest), []);
  for (const file of Object.values(manifest.rules)) { const text = await readFile(new URL(`../packs/games/go-fish/${file}`, import.meta.url), 'utf8'); const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; assert.ok(words >= 200 && words <= 550, `${file}: ${words}`); assert.doesNotMatch(text, /[–—]/); assert.match(text, /## (Hausregeln|House rules)/); }
  for (const o of manifest.options) { assert.ok(o.label.de.length <= 40 && o.label.en.length <= 40, o.id); assert.ok(o.help.de && o.help.en && o.group.de, o.id); }
});

test('Geben: sieben Karten, ab vier Personen fünf, auf Wunsch anders', () => {
  const deal = (players, options = {}) => { const s = new Table({ game, manifest, players, options, seed: 3 }).state; return [s.hands[0].length, s.stock.length]; };
  assert.deepEqual(deal(2), [7, 38]); assert.deepEqual(deal(3), [7, 31]); assert.deepEqual(deal(4), [5, 32]); assert.deepEqual(deal(6), [5, 22]); assert.deepEqual(deal(2, { start: 5 }), [5, 42]); assert.deepEqual(deal(6, { start: 7 }), [7, 10]); assert.deepEqual(deal(6, { start: 7, blatt: 32 }), [5, 2], 'es bleibt etwas im Teich');
});

test('Erst die Person, dann der Wert, oder umgekehrt. Zu zweit fällt die Person weg', () => {
  const t = exact(['H7 D7 HQ', 'S7 C8', 'SQ C9'], {}, 'CK'); assert.deepEqual(ids(t, 0), ['wen:1', 'wen:2', 'karte:D7.0', 'karte:H7.0', 'karte:HQ.0']); assert.deepEqual(ids(t, 1), []); t.act(0, 'wen:1'); assert.ok(ids(t, 0).includes('wert:7') && ids(t, 0).includes('wert:Q')); assert.ok(!ids(t, 0).includes('wert:8')); assert.ok(!ids(t, 0).includes('wen:2')); t.act(0, 'zurueck'); assert.equal(t.state.wen, null, 'doch jemand anderes'); t.act(0, 'wen:2'); assert.equal(t.state.wen, 2); t.act(0, 'wert:Q'); assert.deepEqual(t.state.frage, { by: 0, to: 2, r: 'Q', card: null });
  const u = exact(['H7 D7 HQ', 'S7 C8', 'SQ C9'], {}, 'CK'); u.act(0, 'karte:H7.0'); assert.equal(u.view(0).prompt.de, 'Wen fragst du nach Siebenen?'); u.act(0, 'wen:1'); assert.equal(u.state.phase, 'gefragt'); const v = exact(['H7 HQ', 'S7 C8'], {}, 'CK'); assert.deepEqual(ids(v, 0), ['karte:H7.0', 'karte:HQ.0', 'wert:7', 'wert:Q']);
});

test('Treffer: alle Karten wandern, es geht weiter, ein Vierling kommt auf den Tisch', () => {
  const t = exact(['H7 D7 HQ', 'S7 C7 C8', 'SQ C9'], {}, 'CK DK'); const events = ask(t, 0, 1, '7', 'ablegen'); assert.equal(t.state.phase, 'vierling'); assert.ok(events.some((e) => e.type === 'say' && e.text.de === 'Hast du Siebenen?')); assert.equal(zone(t.view(2), 'satz').cards.length, 4); settle(t); assert.deepEqual(t.state.abgelegt[0], cs('H7')); assert.equal(t.state.turn, 0); assert.deepEqual(t.state.hands, [cs('HQ'), cs('C8'), cs('SQ C9')]);
});

test('Kein Treffer: fischen, die Karte sieht nur, wer sie angelt, dann ist links dran', () => {
  const t = exact(['H7 HQ', 'C8 S8', 'SQ C9'], {}, 'CK DK HK'); const events = ask(t, 0, 1, '7'); assert.ok(events.some((e) => e.type === 'say' && e.text.de === 'Geh fischen!')); assert.deepEqual(ids(t, 0), ['angel:0', 'angel:1', 'angel:2']); t.act(0, 'angel:0'); assert.ok(zone(t.view(0), 'angel').cards.some((c) => c.id === 'CK.0')); assert.ok(!JSON.stringify(t.view(1)).includes('CK')); assert.equal(zone(t.view(1), 'gefischt').cards[0].face, null); settle(t); assert.equal(t.state.turn, 1); assert.deepEqual(t.state.hands[0], cs('H7 HQ CK'));
  const u = exact(['H7 HQ', 'C8 S8', 'SQ C9'], { danach: 'gefragt', ...SLOW }, 'CK DK'); ask(u, 0, 2, '7'); assert.equal(u.state.turn, 2); assert.equal(u.state.stock.length, 1);
});

test('Glücksfang: Die gefragte Karte sehen alle, und man fragt noch einmal', () => {
  const t = exact(['H7 HQ', 'C8 S8', 'SQ C9'], SLOW, 'D7 DK'); ask(t, 0, 1, '7', 'gefischt'); assert.equal(zone(t.view(2), 'gefischt').cards[0].id, 'D7.0'); settle(t); assert.equal(t.state.turn, 0); assert.equal(t.state.min[0][7], 2); assert.equal(t.state.glueck[0], true); const u = exact(['H7 HQ', 'C8 S8', 'SQ C9'], { ...SLOW, glueck: false }, 'D7 DK'); ask(u, 0, 1, '7'); assert.equal(u.state.turn, 1);
});

test('Hausregeln beim Fragen: nur eine Karte, eine bestimmte Karte, ohne Weiterfragen', () => {
  const one = exact(['H7 HQ', 'S7 C7 C8', 'SQ C9'], { frage: 'eine' }, 'CK DK'); ask(one, 0, 1, '7'); assert.deepEqual(one.state.hands[1], cs('C7 C8')); assert.equal(one.state.turn, 0);
  const card = exact(['H7 HQ', 'S7 C7 C8', 'SQ C9'], { frage: 'karte', ...SLOW }, 'CK DK'); card.act(0, 'wen:1'); card.act(0, 'wert:7'); assert.deepEqual(ids(card, 0), ['farbe:C', 'farbe:S', 'zurueck'], 'Karo-Sieben ist nicht im Spiel'); card.act(0, 'zurueck'); assert.equal(card.state.wert, null); card.act(0, 'wen:1'); card.act(0, 'wert:7'); card.act(0, 'farbe:S'); settle(card); assert.deepEqual(card.state.hands[0], cs('H7 HQ S7')); assert.equal(card.state.turn, 0); ask(card, 0, 2, '7', 'weiter'); assert.equal(card.view(1).prompt.de, '{s2} hat Kreuz-7 nicht', 'nur eine Karte fehlt noch, dann entfällt die Farbe');
  const stop = exact(['H7 HQ', 'S7 C7 C8', 'SQ C9'], { weiter: false }, 'CK DK'); ask(stop, 0, 1, '7'); assert.equal(stop.state.turn, 1);
});

test('Paare: zwei gleiche genügen', () => { const t = exact(['H7 HQ', 'S7 C8', 'SQ C9'], { sammeln: 'paar' }, 'CK DK'); const events = ask(t, 0, 1, '7', 'ablegen'); assert.equal(t.view(1).prompt.de, '{s0} legt ein Paar Siebenen ab'); assert.ok(events.some((e) => e.type === 'say' && e.text.de === 'Ein Paar!')); settle(t); assert.equal(t.view(1).seats[0].badges[0].text.de, '1 Paar'); });

test('Leere Hand: eine neue, so viele wie am Anfang oder fertig', () => {
  const run = (leer) => { const t = exact(['H7 D7 HQ', 'S7 C7', 'SQ C9'], { leer }, 'CK DK HK SK C2 C3 C4 C5 C6 D2'); ask(t, 0, 1, '7'); return t; };
  assert.equal(run('eine').state.hands[1].length, 1); assert.equal(run('neu').state.hands[1].length, 3, 'sieben gezogen, vier Könige gleich abgelegt'); const out = run('raus'); assert.equal(out.state.hands[1].length, 0); assert.deepEqual(ids(out, 0).filter((x) => x.startsWith('wen')), [], 'nur noch eine Person zum Fragen'); assert.equal(out.state.wen, 2); assert.equal(out.view(1).idle, true); assert.equal(out.view(0).seats[1].badges[0].text.de, 'fertig');
});

test('Ende und Punkte: alles gesammelt, Teich leer, der Erste ist fertig, nach Wert', () => {
  const t = exact(['H7 D7', 'S7 C7'], {}); ask(t, 0, 1, '7'); assert.equal(t.roundOver, true); assert.deepEqual(t.result.points, [1, 0]); assert.equal(t.result.title.de, 'Die meisten Vierlinge: {s0}'); assert.equal(t.result.lines[0].value.de, '1 (7)');
  const w = exact(['HQ DQ', 'SQ CQ'], { wertung: 'wert' }); ask(w, 0, 1, 'Q'); assert.deepEqual(w.result.points, [10, 0]); const a = exact(['HA DA', 'SA CA'], { wertung: 'wert' }); ask(a, 0, 1, 'A'); assert.deepEqual(a.result.points, [1, 0]);
  const pond = exact(['H7 HQ', 'C8 S8', 'SQ C9'], { ende: 'teich', ...SLOW }, 'CK'); ask(pond, 0, 1, '7'); assert.equal(pond.roundOver, true); assert.match(pond.result.notes[1].de, /Teich ist leer/); const first = exact(['H7 HQ', 'S7', 'SQ C9'], { ende: 'erster' }, 'CK DK'); ask(first, 0, 1, '7'); assert.equal(first.roundOver, true);
});

test('Siegel: Glücksfang, fünf Treffer hintereinander, die Hälfte aller Vierlinge', () => {
  const t = exact(['H7 D7 C7', 'C8 S8', 'D8 H8'], SLOW, 'S7'); ask(t, 0, 1, '7'); assert.equal(t.roundOver, false); ask(t, t.state.turn, t.state.turn === 1 ? 2 : 1, '8'); assert.equal(t.roundOver, true); assert.deepEqual(t.result.feats[0], ['angler']);
  const u = exact(['H7 D7 C7 H8 D8 C8 H9 D9 C9 HT DT CT', 'S7 S8 S9 ST SJ', 'HJ DJ CJ'], { blatt: 32 }); for (const r of ['7', '8', '9', 'T']) ask(u, 0, 1, r); assert.equal(u.state.spuer[0], false); ask(u, u.state.turn, u.state.turn === 1 ? 2 : 1, 'J'); assert.equal(u.roundOver, true); assert.deepEqual(u.result.feats[0], ['fang', 'netz'], 'vier Vierlinge in einem Zug');
  const v = exact(['H7 H8 H9 HT HJ HQ', 'S7 S8 S9 ST SJ', 'SQ'], { sammeln: 'paar' }); for (const r of ['7', '8', '9', 'T', 'J']) ask(v, 0, 1, r); assert.equal(v.state.wen, 2, 'nur noch eine Person hat Karten'); ask(v, 0, 2, 'Q'); assert.deepEqual(v.result.feats[0], ['spuernase']);
});

test('Notbremse: Offenes bekommt, wer die meisten Karten davon hat', () => {
  const t = exact(['H7 D7 HQ', 'S7 C8 S8', 'SQ C9'], SLOW, 'CK DK'); t.state.fragen = 149; ask(t, 0, 1, 'Q'); assert.equal(t.roundOver, true); assert.deepEqual(t.result.points, [2, 1, 1], 'Siebenen und der geangelte König, Achten, Neunen. Die Damen sind strittig'); assert.match(t.result.notes[1].de, /Nach 150 Fragen/);
});

test('Was man gehört hat: Merkzettel, Tipp und Masken', () => {
  const t = exact(['H7 HQ', 'S7 C8 CK', 'SQ C9 H8'], SLOW, 'C2 C3 C4 C5'); ask(t, 0, 1, 'Q'); assert.equal(t.state.turn, 1); assert.deepEqual(game.known(t.state, 2), [{ r: 'Q', who: 0 }]); assert.equal(game.mask(t.state, 2, 'HQ.0') & 0b0010, 0, 'Sitz 1 hatte keine Damen'); ask(t, 1, 2, '8'); assert.deepEqual(t.state.hands[1], cs('S7 C8 CK H8')); assert.equal(t.state.turn, 1); assert.equal(t.state.min[1][8], 2); assert.equal(t.state.min[2][8], 0); ask(t, 1, 0, 'K'); assert.equal(t.state.turn, 2);
  const note = t.view(2).facts.find((f) => f.assist); assert.equal(note.value.de, 'Dame {s0}'); assert.match(t.view(2).tip.de, /\{s0\} hat Damen/); assert.match(game.explain(t.state, 2, 'wen:0').de, /gibt es Damen/); assert.equal(think(t, 2, brain, 3, makeRng(1)), 'wen:0');
});

test('Ohne Spielhilfe: ein Wert, den man nicht hat, kostet bei Foul den Zug', () => {
  const t = exact(['H7 HQ', 'S7 C8', 'SQ C9'], {}, 'CK DK'); t.setHelp(0, 'faul'); t.act(0, 'wen:1'); const wrong = t.tries(0).map((a) => a.id); assert.ok(wrong.includes('!wert:8') && !wrong.includes('!wert:7') && !wrong.includes('!wert:2'), wrong.join()); t.attempt(0, '!wert:8'); assert.equal(t.state.phase, 'foul'); assert.equal(t.view(0).prompt.de, 'Foul! Dein Zug ist vorbei'); settle(t); assert.equal(t.state.turn, 1);
});

test('Gedachte Verteilungen passen zu allem, was der Sitz gehört hat', () => {
  const rng = makeRng(8); let moved = 0; let checked = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const t = new Table({ game, manifest, players: 2 + (seed % 5), rounds: 1, seed, options: { frage: ['alle', 'eine', 'karte'][seed % 3], sammeln: seed % 4 ? 'vier' : 'paar', blatt: seed % 2 ? 32 : 52 } }); let k = 0;
    while (!t.over) {
      if (t.auto()) { t.runAuto(); continue; } const seat = t.turns()[0];
      if (k++ % 4 === 0) for (let v = 0; v < t.players; v++) { const x = game.determinize(t.state, v, rng); checked++; assert.deepEqual(x.hands[v], t.state.hands[v]); assert.deepEqual([...x.hands.flat(), ...x.stock].sort(), [...t.state.hands.flat(), ...t.state.stock].sort()); x.hands.forEach((h, i) => { for (const c of h) if (i !== v) assert.ok(game.mask(t.state, v, c) & (1 << i)); for (const r of game.ranksOf(h)) assert.ok(game.count(h, r) < t.state.regeln.satz); for (const r in t.state.min[i]) assert.ok(game.count(h, r) >= t.state.min[i][r], `mindestens ${t.state.min[i][r]} mal ${r}`); }); if (JSON.stringify(x.hands) !== JSON.stringify(t.state.hands)) moved++; }
      t.act(seat, think(t, seat, brain, 1 + (seed % 2), rng));
    }
    if (t.state.grund === 'alle') assert.equal(kit.sum(t.state.abgelegt, (l) => l.length) * t.state.regeln.satz, t.state.zahl);
  }
  assert.ok(checked > 300 && moved > checked / 2, `${moved} von ${checked}`);
});

test('Zufallspartien mit allen Hausregeln ohne Auffälligkeit', () => { const { errors, steps } = checkGame({ game, manifest }, { rounds: 20, seed: 700 }); assert.deepEqual(errors, []); assert.ok(steps > 5000); });

/** Eine Stufe gegen zwei andere, auf jedem Platz mit denselben Karten. Vorsprung in Standardfehlern. */
function match(a, b, games, options = {}) {
  const diffs = []; const rng = makeRng(4); for (let i = 0; i < games; i++) { const t = new Table({ game, manifest, players: 3, rounds: 1, seed: 40 + Math.floor(i / 3), dealer: 0, options }); while (!t.over) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, s === i % 3 ? a : b, rng)); } } const p = t.result.points; diffs.push(p[i % 3] - (kit.sum(p) - p[i % 3]) / 2); }
  const mean = kit.sum(diffs) / games; return mean / Math.sqrt(kit.sum(diffs, (x) => (x - mean) ** 2) / (games - 1) / games);
}
test('Stärkere Stufen gewinnen öfter', () => { assert.ok(match(2, 1, 90) > 1.5); assert.ok(match(3, 2, 60) > 2); });

test('Läuft im Taktgeber von allein durch', async () => {
  const table = new Table({ game, manifest, players: 5, rounds: 1, seed: 12 }); await new Promise((done, fail) => { const timer = setTimeout(() => fail(new Error('hängt')), 20000); const runner = new Runner({ table, pace: 0, seats: Array.from({ length: 5 }, () => ({ kind: 'ai', level: 2, brain, delay: 0 })), onUpdate: () => { if (table.over) { clearTimeout(timer); runner.stop(); done(); } } }); runner.start(); }); assert.ok(table.over);
});

/* ------------------------------------------------------------ Profi (Stufe 4) */
/** Fragt Profi direkt, mit fester Zahl gedachter Verteilungen statt Uhr. Fehler im Gehirn fallen so auf. */
const fixed = (most) => makeBrain(kit, { most, least: most });
const ask4 = (t, mind, seed = 1, ms = 20, s = t.turns()[0]) => { const legal = t.legal(s); const rng = makeRng(seed); const id = legal.length < 2 ? legal[0].id : mind.choose({ legal, seat: s, level: 4, rng, ms, view: t.view(s), game, options: t.options, sample: () => t.sample(s, rng) }); assert.ok(legal.some((a) => a.id === id), `${id} ist nicht erlaubt`); return id; };
/** Die ganze Frage von Profi: [Person, Wert]. */
const question = (t, seed, most = 160) => { const mind = fixed(most); const s = t.turns()[0]; for (let i = 0; i < 8; i++) { t.act(s, ask4(t, mind, seed)); if (t.state.phase !== 'frage') return [t.state.frage.to, t.state.frage.r]; } return null; };
test('Profi: spielt mit allen Hausregeln nur Erlaubtes und kommt zu Ende', () => {
  const mind = fixed(4); const rng = makeRng(8); for (let n = 0; n < 14; n++) { const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); const t = new Table({ game, manifest, players: 2 + n % 5, options, rounds: 1, seed: 80 + n }); for (let k = 0; !t.over; k++) { assert.ok(k < 2500, JSON.stringify(options)); if (t.auto()) t.runAuto(); else t.act(t.turns()[0], ask4(t, mind, k)); } }
});
test('Profi: holt Sicheres, am liebsten das, was einen Vierling voll macht', () => {
  for (const seed of [1, 2, 3]) {
    const t = exact(['H7 D7 C7 HQ', 'S7 DQ C2', 'D9 S9 C9'], {}, 'H2 S2 D2 H9 SQ CQ'); t.state.min[1][7] = 1; assert.deepEqual(question(t, seed), [1, '7']);
    const u = exact(['H7 HQ DQ', 'SQ C2 D3', 'D9 S9 C7'], {}, 'H2 S2 D2 H9 CQ S7 D7 H3 S3 C3'); u.state.wer['SQ.0'] = 1 << 1; u.state.min[1].Q = 1; assert.deepEqual(question(u, seed), [1, 'Q']);
  }
});
test('Profi: hält sich an die Uhr', () => { const t = new Table({ game, manifest, players: 3, rounds: 1, seed: 6 }); while (t.auto()) t.runAuto(); const start = performance.now(); ask4(t, makeBrain(kit), 1, 40); assert.ok(performance.now() - start < 1500); });
