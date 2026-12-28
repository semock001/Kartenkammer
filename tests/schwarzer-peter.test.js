import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, Runner, think, makeRng, clone, validateManifest } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/schwarzer-peter/game.js';
import makeBrain from '../packs/games/schwarzer-peter/ai.js';

const manifest = JSON.parse(await readFile(new URL('../packs/games/schwarzer-peter/paket.json', import.meta.url), 'utf8'));
const game = makeGame(kit); const brain = makeBrain(kit);
const cs = (text) => (text ? text.trim().split(/\s+/).map((c) => `${c}.0`) : []);
const settle = (t, until) => { const events = []; while (t.auto() && t.auto().id !== until) events.push(...t.runAuto()); return events; };
/** Tisch mit genau diesen Blättern, Sitz 0 zieht zuerst. Die Paare sind noch nicht abgelegt. */
function exact(hands, options = {}, { stock = '', weg } = {}) {
  const n = hands.length; const t = new Table({ game, manifest, players: n, dealer: n - 1, rounds: 1, seed: 1, options }); const s = t.state;
  s.hands = hands.map(cs); s.stock = cs(stock); s.kennt = s.hands.map((h, i) => h.map(() => 1 << i)); s.dabei = clone(s.kennt); if (weg) s.weg = `${weg}.0`; settle(t); return t;
}
const ids = (t, seat) => t.legal(seat).map((a) => a.id);
const zone = (v, id) => v.zones.find((z) => z.id === id);
/** Der Sitz hält hin, der nächste zieht die Karte an Platz k, alles läuft bis zum nächsten Zug. */
function pull(t, k, until) { if (t.state.phase === 'halten') t.act(t.state.opfer, 'hinhalten'); const events = t.act(t.state.turn, `zieh:${k}`); events.push(...settle(t, until)); return events; }
const NO = { umstecken: false };

test('Beschreibung ist gültig, Regeltexte kurz genug und ohne Gedankenstriche', async () => {
  assert.deepEqual(validateManifest(manifest), []);
  for (const file of Object.values(manifest.rules)) { const text = await readFile(new URL(`../packs/games/schwarzer-peter/${file}`, import.meta.url), 'utf8'); const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; assert.ok(words >= 200 && words <= 550, `${file}: ${words}`); assert.doesNotMatch(text, /[–—]/); assert.match(text, /## (Hausregeln|House rules)/); }
  for (const o of manifest.options) { assert.ok(o.label.de.length <= 40 && o.label.en.length <= 40, o.id); assert.ok(o.help.de && o.help.en && o.group.de, o.id); }
});

test('Geben: Je nach Schwarzem Peter fehlt die richtige Karte, alles wird verteilt', () => {
  const deal = (options, players = 4) => { const s = new Table({ game, manifest, players, dealer: 0, options, seed: 3 }).state; return { s, all: [...s.hands.flat(), ...s.stock] }; };
  const pik = deal({}); assert.equal(pik.all.length, 31); assert.ok(pik.all.includes('SJ.0') && !pik.all.includes('CJ.0')); assert.deepEqual(pik.s.hands.map((h) => h.length), [7, 8, 8, 8]);
  const dame = deal({ peter: 'dame', blatt: 52 }); assert.equal(dame.all.length, 51); assert.ok(dame.all.includes('SQ.0') && !dame.all.includes('CQ.0'));
  const hansl = deal({ peter: 'hansl', blatt: 24 }); assert.equal(hansl.all.length, 23); assert.ok(hansl.all.includes('HQ.0') && !hansl.all.includes('DQ.0'));
  assert.equal(deal({ peter: 'joker' }).all.length, 33); assert.equal(deal({ peter: 'zwei' }).all.filter((c) => c[0] === 'X').length, 2);
  const secret = deal({ peter: 'geheim' }); assert.equal(secret.all.length, 31); assert.ok(!secret.all.includes(secret.s.weg));
  const four = deal({ stapel: true }); assert.deepEqual(four.s.hands.map((h) => h.length), [4, 4, 4, 4]); assert.equal(four.s.stock.length, 15);
});

test('Paare: gleicher Wert und gleiche Farbe, der Schwarze Peter passt zu nichts', () => {
  const t = exact(['H8 D8 S8 H9', 'C8 D9 SJ', 'HJ DJ CA'], NO); assert.deepEqual(t.state.hands[0], cs('S8 H9')); assert.deepEqual(t.state.hands[2], cs('CA')); assert.deepEqual(t.state.paare, [1, 0, 1]);
  const u = exact(['H8 C8 S9', 'SJ HJ DJ', 'C9 HA'], { ...NO, paare: 'wert' }); assert.deepEqual(u.state.hands[0], cs('S9')); assert.deepEqual(u.state.hands[1], cs('SJ'), 'die roten Buben sind ein Paar, der Schwarze Peter bleibt');
});

test('Ziehen: beim rechten Nachbarn, Paar fällt weg, sonst kommt die Karte ganz rechts in die Hand', () => {
  const t = exact(['H8 S9', 'D8 SJ CA', 'C9 SA HK DK HT'], NO); assert.equal(t.state.opfer, 2); assert.deepEqual(ids(t, 0), ['zieh:0', 'zieh:1', 'zieh:2']); assert.deepEqual(ids(t, 2), []);
  pull(t, 1); assert.deepEqual(t.state.hands[0], cs('H8 S9 SA')); assert.equal(t.state.neu[0], 2); assert.equal(t.state.turn, 1); assert.equal(t.state.opfer, 0);
  assert.equal(zone(t.view(1), 'karten').cards[2].mark.de, 'neu'); pull(t, 0); assert.deepEqual(t.state.hands[1], cs('SJ CA')); assert.deepEqual(t.state.hands[0], cs('S9 SA')); assert.equal(t.state.neu[0], 1);
  const l = exact(['H8 S9', 'D8 SJ CA', 'C9 SA HT'], { ...NO, richtung: 'links' }); assert.equal(l.state.opfer, 1);
});

test('Bei wem man will: erst die Person, zu zweit entfällt die Frage', () => {
  const t = exact(['H8 S9', 'D8 SJ CA', 'C9 SA HT'], { richtung: 'frei' }); assert.equal(t.state.phase, 'wen'); assert.deepEqual(ids(t, 0), ['wen:1', 'wen:2']); t.act(0, 'wen:1'); assert.equal(t.state.phase, 'halten'); assert.deepEqual(t.turns(), [1]);
  assert.equal(exact(['H8 S9', 'D8 SJ C9'], { richtung: 'frei' }).state.phase, 'halten');
});

test('Hinhalten: mischen verwischt die Spur, eine Karte guckt heraus, danach reicht es', () => {
  const t = exact(['H8 S9 HA', 'D8 SJ CA', 'C9 SA HT D7 S7'], {}); assert.deepEqual(t.turns(), [2]); assert.ok(ids(t, 2).includes('mischen')); const before = t.state.hands[2].slice().sort();
  t.act(2, 'hoch:HT.0'); assert.equal(t.legal(2).find((a) => a.id === 'hoch:HT.0').selected, true); assert.ok(!JSON.stringify(t.view(0).zones).includes('"up"'), 'noch sieht es niemand');
  t.act(2, 'mischen'); assert.deepEqual(t.state.hands[2].slice().sort(), before); const events = t.act(2, 'hinhalten'); assert.ok(events.some((e) => e.type === 'say' && e.seat === 2)); const k = t.state.hands[2].indexOf('HT.0');
  assert.deepEqual(zone(t.view(0), 'karten').cards.map((c) => !!c.up), t.state.hands[2].map((_, i) => i === k)); t.act(0, `zieh:${k}`); assert.equal(t.state.griffe[0].hoch, 1);
  const u = exact(['H8 S9 HA', 'D8 SJ CA', 'C9 SA HT D7 S7'], {}); for (let i = 0; i < 5; i++) u.act(2, 'mischen'); assert.deepEqual(ids(u, 2), ['hinhalten'], 'irgendwann ist genug gemischt');
});

test('Die gezogene Karte sehen nur die beiden', () => {
  const t = exact(['H8 S9 HA', 'D8 SJ CA', 'C9 SA HT D7 S7'], NO); t.act(0, 'zieh:2'); assert.equal(t.state.phase, 'gezogen');
  assert.ok(zone(t.view(0), 'karten').cards.some((c) => c.id === 'HT.0')); assert.equal(zone(t.view(2), 'gezogen').cards[0].id, 'HT.0'); assert.equal(zone(t.view(1), 'gezogen').cards[0].face, null); assert.ok(!JSON.stringify(t.view(1)).includes('HT')); assert.ok(!JSON.stringify(t.view(-1)).includes('HT'));
});

test('Endspurt: Bei wenigen Karten bleibt die gezogene erst verdeckt', () => {
  const t = exact(['H8 S9', 'D8 C9 SJ'], NO); assert.equal(t.state.finale, true); t.act(0, 'zieh:2'); assert.equal(t.state.phase, 'spannung'); assert.ok(!JSON.stringify(t.view(0)).includes('SJ')); assert.equal(zone(t.view(0), 'karten').cards[2].up, true);
  t.runAuto(); assert.equal(t.view(0).prompt.de, 'Oje, der Schwarze Peter!'); assert.equal(t.view(1).prompt.de, 'Juhu, {s0} hat den Schwarzen Peter!'); settle(t); assert.deepEqual(t.state.hands[0], cs('H8 S9 SJ')); assert.equal(t.state.los[1], 1);
});

test('Ende: Nur der Schwarze Peter ist übrig, alle anderen bekommen einen Punkt', () => {
  const t = exact(['H8', 'D8 SJ', 'HA'], NO); t.state.hands[2] = []; t.state.fertig = [2]; assert.equal(t.state.opfer, 2); t.state.opfer = 1; pull(t, 0); const r = t.result; assert.deepEqual(r.points, [1, 0, 1]); assert.deepEqual(r.winners, [0, 2]); assert.equal(r.title.de, '{s1} hat den Schwarzen Peter'); assert.deepEqual(t.state.fertig, [2, 0]); assert.deepEqual(r.feats, [['nerven'], [], ['flink']]);
});

test('Wertung nach Reihenfolge und für Paare', () => {
  const t = exact(['H8', 'D8 SJ', 'HA'], { ...NO, wertung: 'platz' }); t.state.hands[2] = []; t.state.fertig = [2]; t.state.opfer = 1; pull(t, 0); assert.deepEqual(t.result.points, [1, 0, 2]);
  const u = exact(['H8 HA DA CK SK', 'D8 SJ'], { ...NO, wertung: 'paare' }); pull(u, 0); assert.deepEqual(u.result.points, [3, -5]);
  const v = exact(['H8 HA DA CK SK', 'D8 SJ'], { ...NO, wertung: 'paare', umgekehrt: true }); pull(v, 0); assert.deepEqual(v.result.points, [3, 5]); assert.deepEqual(v.result.winners, [1]);
});

test('Hausregeln am Ende: verkehrte Welt, Schluss beim Ersten', () => {
  const t = exact(['H8', 'D8 SJ'], { ...NO, umgekehrt: true }); pull(t, 0); assert.deepEqual(t.result.points, [0, 1]); assert.deepEqual(t.result.winners, [1]);
  const u = exact(['H8', 'SJ HA C7', 'D8 DA S7'], { ...NO, ende: 'erster' }); pull(u, 0); assert.deepEqual(u.result.points, [2, 0, 1]); assert.deepEqual(u.result.winners, [0]); assert.deepEqual(u.result.aside, [2]); assert.ok(u.result.lines.some((l) => l.value.de === 'noch 2 Karten'));
});

test('Nach einem Paar noch einmal ziehen', () => {
  const t = exact(['H8 S9 CK', 'D7 SJ CA', 'D8 C9 SA H7 SK'], { ...NO, nochmal: true }); pull(t, 0); assert.equal(t.state.turn, 0); assert.equal(t.state.opfer, 2); pull(t, 1); assert.equal(t.state.turn, 1, 'ohne Paar ist der Nächste dran');
});

test('Es beginnt, wer die meisten Karten hat', () => { const t = exact(['H8 S9', 'D7 SJ CA', 'D8 C9 SA H7'], { ...NO, anfang: 'meiste' }); assert.equal(t.state.turn, 2); assert.equal(t.state.opfer, 1); });

test('Siegel: als Erster fertig, jemanden hereingelegt, dreimal losgeworden', () => {
  const t = exact(['H8 S9', 'D8 C9 SJ'], {}); t.act(1, 'hoch:SJ.0'); pull(t, 2); assert.ok(t.state.hands[0].includes('SJ.0')); pull(t, 0); pull(t, 0); assert.equal(t.roundOver, true); assert.deepEqual(t.result.feats, [[], ['flink', 'lockvogel']]);
  const u = exact(['H8 S9', 'D8 C9 SJ'], NO); for (let i = 0; i < 5; i++) pull(u, u.state.hands[u.state.opfer].indexOf('SJ.0')); assert.deepEqual(u.state.los, [2, 3]); pull(u, 0); pull(u, 0); assert.deepEqual(u.result.feats, [[], ['flink', 'heiss', 'los']]);
});

test('Zwei Joker: Beide bleiben übrig, beide Besitzer verlieren', () => {
  const t = exact(['H8', 'D8 X1', 'X2'], { ...NO, peter: 'zwei' }); assert.equal(t.state.opfer, 2); t.state.opfer = 1; pull(t, 0); assert.deepEqual(t.result.points, [1, 0, 0]); assert.equal(t.result.title.de, '{s1} und {s2} haben einen Schwarzen Peter');
  const u = exact(['H8', 'D8 X1 X2'], { ...NO, peter: 'zwei' }); pull(u, 0); assert.ok(u.result.lines.some((l) => l.value.de === 'beide Schwarzen Peter'));
});

test('Geheime Karte: Niemand sieht etwas davon, am Ende wird sie genannt', () => {
  const t = exact(['H8 CA', 'D8 SK SA'], { ...NO, peter: 'geheim' }, { weg: 'CK' }); for (const seat of [0, 1, -1]) { const text = JSON.stringify(t.view(seat)); assert.ok(!text.includes('CK')); assert.ok(!text.includes('Schwarze Peter')); }
  pull(t, 0); pull(t, 0); settle(t); assert.equal(t.roundOver, true); assert.deepEqual(t.result.winners, [0]); assert.match(t.result.notes[0].de, /fehlte Kreuz-König.*Pik-König allein/);
});

test('Nur vier Karten: Nach dem Zug wird aufgefüllt, neue Paare fallen gleich weg', () => {
  const t = exact(['H8 S9 HA CK', 'SJ CA D7 C7', 'D8 C9 DQ ST'], { ...NO, stapel: true }, { stock: 'S7 H7 DA' }); assert.equal(t.state.stock.length, 3);
  pull(t, 0); assert.deepEqual(t.state.hands[0], cs('S9 CK H7 S7')); assert.equal(t.state.paare[0], 2, 'ein gezogenes Paar und eins aus dem Stapel'); assert.equal(t.state.stock.length, 0);
});

test('Merkzettel nennt den Schwarzen Peter nur, solange es sicher ist', () => {
  const t = exact(['H8 S9 HA CQ', 'SJ H7 DK', 'C9 ST CA HT'], {}); const at = (seat) => t.view(seat).facts.find((f) => f.assist)?.seat; assert.deepEqual([0, 1, 2, -1].map(at), [undefined, 1, undefined, undefined]);
  pull(t, 1); pull(t, 0); assert.equal(t.state.turn, 2); pull(t, 0); assert.deepEqual(t.state.hands[2], cs('C9 CA HT SJ')); assert.deepEqual([0, 1, 2].map(at), [undefined, 2, 2], 'wer ihn hergibt, weiß, wo er ist');
  const u = Table.restore(t.snapshot(), { game, manifest }); pull(t, 1); assert.deepEqual([0, 1, 2].map(at), [undefined, 2, 2], 'ohne Mischen steckt er noch am selben Platz');
  u.act(2, 'mischen'); assert.equal(u.view(1).facts.find((f) => f.assist).seat, 2); pull(u, u.state.hands[2].indexOf('CA.0')); assert.equal(u.view(1).facts.find((f) => f.assist), undefined, 'nach dem Mischen kann er weitergewandert sein');
});

test('Gedachte Verteilungen passen zum Wissen des Sitzes', () => {
  const rng = makeRng(8); let checked = 0; let moved = 0;
  for (let seed = 1; seed <= 25; seed++) {
    const t = new Table({ game, manifest, players: 2 + (seed % 5), rounds: 1, seed, options: { richtung: ['rechts', 'links', 'frei'][seed % 3], peter: ['pik', 'geheim', 'zwei'][seed % 3] } }); const all = [...t.state.hands.flat(), ...t.state.stock].sort();
    while (!t.over) {
      if (t.auto()) { t.runAuto(); continue; }
      for (let v = 0; v < t.players; v++) { const x = game.determinize(t.state, v, rng); checked++; assert.deepEqual(x.hands[v], t.state.hands[v]); if (!x.weg || t.state.art !== 'geheim') assert.deepEqual([...x.hands.flat(), ...x.haufen].sort(), all); for (const h of x.hands) for (const c of h) assert.ok(!h.some((d) => game.match(x, c, d)), 'niemand hat ein Paar auf der Hand'); t.state.kennt.forEach((row, i) => row.forEach((m, k) => { if (m & (1 << v)) assert.equal(x.hands[i][k], t.state.hands[i][k]); })); if (JSON.stringify(x.hands) !== JSON.stringify(t.state.hands)) moved++; }
      const seat = t.turns()[0]; t.act(seat, think(t, seat, brain, 1 + (seed % 3), rng));
    }
  }
  assert.ok(checked > 1000 && moved > checked / 2);
});

test('Die KI sieht nur ihr Wissen und zieht nie die Karte, die sicher der Schwarze Peter ist', () => {
  const t = exact(['H8 S9 SJ', 'D8 C9'], {}); t.act(1, 'hinhalten'); pull(t, 0); assert.equal(t.state.opfer, 0);
  const u = exact(['H8 S9 HA', 'D8 C9 DA SJ'], NO); pull(u, 3); assert.equal(u.state.hands[0][3], 'SJ.0'); assert.equal(u.state.neu[0], 3); for (let i = 0; i < 40; i++) assert.notEqual(think(u, 1, brain, 3, makeRng(i)), 'zieh:3', 'er weiß, wo der Schwarze Peter steckt');
  assert.match(game.explain(u.state, 1, 'zieh:0').de, /neue Karte/); assert.equal(u.view(1).facts.find((f) => f.assist).seat, 0);
  const w = exact(['H8 S9 HA', 'D8 C9 DA SJ'], { ...NO, umgekehrt: true }); pull(w, 3); let n = 0; for (let i = 0; i < 40; i++) if (think(w, 1, brain, 3, makeRng(i)) === 'zieh:3') n++; assert.equal(n, 40, 'in der verkehrten Welt will ihn jeder');
});

test('Zufallspartien mit allen Hausregeln ohne Auffälligkeit', () => { const { errors, steps } = checkGame({ game, manifest }, { rounds: 60, seed: 700 }); assert.deepEqual(errors, []); assert.ok(steps > 5000); });

/** Vorsprung in Standardfehlern, zu zweit. */
function match(a, b, games) {
  const diffs = []; const rng = makeRng(4); for (let i = 0; i < games; i++) { const t = new Table({ game, manifest, players: 2, rounds: 1, seed: 40 + (i >> 1), dealer: (i >> 1) % 2 }); while (!t.over) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, (s + i) % 2 ? b : a, rng)); } } const p = t.result.points; diffs.push((p[0] - p[1]) * (i % 2 ? -1 : 1)); }
  const mean = kit.sum(diffs) / games; return mean / Math.sqrt(kit.sum(diffs, (x) => (x - mean) ** 2) / (games - 1) / games);
}
test('Stärkere Stufen verlieren seltener', () => { assert.ok(match(2, 1, 700) > 2); assert.ok(match(3, 2, 700) > 2.5); });

test('Läuft im Taktgeber von allein durch', async () => {
  const table = new Table({ game, manifest, players: 5, rounds: 2, seed: 12 }); await new Promise((done, fail) => { const timer = setTimeout(() => fail(new Error('hängt')), 20000); const runner = new Runner({ table, pace: 0, seats: Array.from({ length: 5 }, () => ({ kind: 'ai', level: 2, brain, delay: 0 })), onUpdate: () => { if (table.over) { clearTimeout(timer); runner.stop(); done(); } else if (table.roundOver) setTimeout(() => runner.nextRound(), 0); } }); runner.start(); }); assert.ok(table.over);
});

/* Stufe 4: mit fester Zahl gedachter Runden, damit nichts an der Rechenzeit hängt. */
test('Profi: meidet den Schwarzen Peter, nimmt ein sicheres Paar und schiebt ihn dorthin, wo zugegriffen wird', () => {
  const profi = makeBrain(kit, { welten: 60, zeit: 1e6 }); const rng = makeRng(2); const ask = (t, s) => think(t, s, profi, 4, rng, { ms: 1e6 });
  const t = exact(['S7 H8 S9', 'C7 SJ HT DT', 'D8 C9'], NO); const s = t.state; const me = s.turn; const from = s.opfer; const row = s.ahnung[me].hand[from]; const bad = 0; s.ahnung[me].hand.forEach((h, i) => { if (i !== me) h.fill(0); }); row[bad] = 1; for (let i = 0; i < 5; i++) assert.notEqual(ask(t, me), `zieh:${bad}`, 'diese Karte ist es sicher');
  const h = exact(['S7 H8', 'C7 SJ H9', 'D8 C9'], {}); const x = h.state; const holder = x.hands.findIndex((l) => l.includes('SJ.0')); let n = 0; while (!h.over && n++ < 40 && !(x.phase === 'halten' && x.opfer === holder)) { if (h.auto()) h.runAuto(); else h.act(h.turns()[0], h.legal(h.turns()[0]).at(-1).id); }
  if (x.phase === 'halten' && x.opfer === holder && x.hands[holder].length > 2) { x.griffe[x.turn] = { angebot: 8, hoch: 7, orte: [] }; x.gemischt = true; assert.equal(ask(h, holder), 'hoch:SJ.0', 'dieser Nachbar greift immer nach der herausguckenden'); x.griffe[x.turn] = { angebot: 12, hoch: 0, orte: [] }; assert.notEqual(ask(h, holder), 'hoch:SJ.0', 'dieser nie'); }
});
test('Profi: spielt mit allen Hausregeln zu Ende', () => {
  const quick = makeBrain(kit, { welten: 4, zeit: 1e6 }); const rng = makeRng(5); [{}, { peter: 'zwei', richtung: 'frei', nochmal: true }, { peter: 'geheim', stapel: true, ende: 'erster' }, { umgekehrt: true, wertung: 'platz', richtung: 'links', paare: 'wert' }, { wertung: 'paare', blatt: 52, umstecken: false }].forEach((o, i) => { const t = new Table({ game, manifest, players: 2 + i, rounds: 1, seed: 80 + i, options: o }); let n = 0; while (!t.over && n++ < 5000) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const id = think(t, s, quick, 4, rng, { ms: 1e6 }); assert.ok(t.legal(s).some((a) => a.id === id)); t.act(s, id); } assert.ok(t.over, JSON.stringify(o)); });
});
test('Profi: Soll der Schwarze Peter bleiben, liest sie die herausguckende Karte andersherum', () => {
  const profi = makeBrain(kit, { welten: 40, zeit: 1e6 }); const pick = (options, habit) => { const t = exact(['S7 H8 S9', 'C7 SJ HT DT', 'D8 C9'], options); const s = t.state; let n = 0; while (!(s.phase === 'halten' && s.opfer === 1) && n++ < 40 && !t.over) { if (t.auto()) t.runAuto(); else t.act(t.turns()[0], t.legal(t.turns()[0]).at(-1).id); } if (s.phase !== 'halten') return null; const me = s.turn; s.griffe[me] = habit; const up = s.hands[1][1]; t.act(1, `hoch:${up}`); t.act(1, 'hinhalten'); s.ahnung[me].hand.forEach((h, i) => { h.fill(i === 1 ? 1 / h.length : 0); }); return think(t, me, profi, 4, makeRng(2), { ms: 1e6 }) === `zieh:${s.hands[1].indexOf(up)}`; };
  const shy = { angebot: 12, hoch: 0, orte: [] }; const eager = { angebot: 8, hoch: 8, orte: [] }; assert.equal(pick({}, eager), false, 'Köder'); assert.equal(pick({ umgekehrt: true }, shy), true, 'wer nie zugreift, dem zeigt man ihn, damit er bleibt'); assert.equal(pick({ umgekehrt: true }, eager), false);
});
