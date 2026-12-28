/*
 * Rechnet die Gewinnanteile und die Kosten jeder Wette beim Baccarat exakt nach: über alle Kartenfolgen, ohne Zurücklegen.
 * Die Ziehregel steht hier absichtlich in einer anderen Form als im Spiel. Mit  node tests/baccarat-quoten.test.js --zeigen
 * kommt die ganze Tabelle.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit } from '../core/runtime.js';
import makeGame from '../packs/games/baccarat/game.js';

const { bets, bankDraws } = makeGame(kit).odds; const manifest = JSON.parse(await readFile(new URL('../packs/games/baccarat/paket.json', import.meta.url), 'utf8'));
const SHOES = [8, 6, 4, 2]; const near = (a, b, eps, text) => assert.ok(Math.abs(a - b) <= eps, `${text}: ${a} statt ${b}`);

/**
 * Die bekannte Merkregel statt der Tabelle: Puntos dritte Karte halbieren (8 zählt dabei −2, 9 zählt −1), zur Null hin runden,
 * drei dazu. Bis zu dieser Zahl zieht Banco. Bleibt Punto stehen, gilt für beide dasselbe: bis fünf.
 */
const mayDraw = (bank, third) => bank <= (third === null ? 5 : 3 + Math.trunc((third > 7 ? third - 10 : third) / 2));

test('Ziehregel: Die Tabelle des Spiels stimmt mit der Merkregel überein', () => {
  let draws = 0; for (let b = 0; b < 8; b++) for (const t of [null, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) { assert.equal(bankDraws(b, t), mayDraw(b, t), `Banco ${b}, dritte Karte ${t}`); draws += mayDraw(b, t); }
  assert.equal(draws, 33 + 10 + 7 + 5 + 2, 'so viele Felder der Tabelle heißen ziehen');
});

/** Alle Ausgänge mit ihrer Wahrscheinlichkeit: Punkte und Zahl der Karten beider Seiten. */
function outcomes(decks) {
  const n = [16, 4, 4, 4, 4, 4, 4, 4, 4, 4].map((x) => x * decks); let size = 52 * decks; const all = new Map();
  /** Zieht eine Karte jedes Werts und legt sie danach zurück. */
  const each = (w, fn) => { for (let v = 0; v < 10; v++) { if (!n[v]) continue; const p = w * n[v] / size; n[v] -= 1; size -= 1; fn(v, p); n[v] += 1; size += 1; } };
  const end = (p, b, np, nb, w) => { const k = [p, b, np, nb].join(); all.set(k, (all.get(k) || 0) + w); };
  each(1, (a, w1) => each(w1, (b, w2) => each(w2, (c, w3) => each(w3, (d, w) => {
    const p = (a + b) % 10; const q = (c + d) % 10;
    if (p >= 8 || q >= 8) end(p, q, 2, 2, w);
    else if (p >= 6) { if (mayDraw(q, null)) each(w, (e, v) => end(p, (q + e) % 10, 2, 3, v)); else end(p, q, 2, 2, w); } else each(w, (t, v) => { if (mayDraw(q, t)) each(v, (e, u) => end((p + t) % 10, (q + e) % 10, 3, 3, u)); else end((p + t) % 10, q, 3, 2, v); });
  }))));
  return [...all].map(([k, w]) => { const [p, b, np, nb] = k.split(',').map(Number); return { p, b, np, nb, w }; });
}
const list = Object.fromEntries(SHOES.map((d) => [d, outcomes(d)]));

/** Paare hängen nicht von den Punkten ab: Wie wahrscheinlich sind keins, eins oder beide? groups Sorten mit je many gleichen Karten. */
function pairs(groups, many) {
  const all = groups * many; const one = (many - 1) / (all - 1);
  const both = (groups * many * (many - 1) * (many - 2) * (many - 3) + groups * (groups - 1) * (many * (many - 1)) ** 2) / (all * (all - 1) * (all - 2) * (all - 3));
  return { p: one - both, b: one - both, both, none: 1 - 2 * one + both };
}
/** So viele von 100 Münzen kostet die Wette im Schnitt. */
function cost(f, o, decks) {
  const n = 10000; const win = (r) => bets[f].win(r, n, o); const kind = { ppaar: ['pp', 'bp', 13, 4 * decks], bpaar: ['pp', 'bp', 13, 4 * decks], paar: ['pp', 'bp', 13, 4 * decks], perfekt: ['ps', 'bs', 52, decks] }[f];
  if (!kind) return -100 * kit.sum(list[decks], (r) => r.w * win(r)) / n;
  const [x, y, groups, many] = kind; const w = pairs(groups, many); return -100 * (w.p * win({ [x]: true }) + w.b * win({ [y]: true }) + w.both * win({ [x]: true, [y]: true }) + w.none * win({})) / n;
}

test('Gewinnanteile mit acht Kartenspielen: 44,62 % Punto, 45,86 % Banco, 9,52 % gleich', () => {
  const share = (fn) => kit.sum(list[8].filter(fn), (r) => r.w); near(kit.sum(list[8], (r) => r.w), 1, 1e-9, 'zusammen');
  near(share((r) => r.p > r.b), 0.446247, 1e-6, 'Punto'); near(share((r) => r.b > r.p), 0.458597, 1e-6, 'Banco'); near(share((r) => r.p === r.b), 0.095156, 1e-6, 'gleich');
  near(kit.sum(list[8], (r) => r.w * (r.np + r.nb)), 4.94, 0.01, 'Karten je Coup');
});

const VARIANTS = [
  ...['fuenf', 'vier', 'super6', 'drache', 'ohne'].map((provision) => ['banco', { provision }]), ['gleich', { gleich: 8 }], ['gleich', { gleich: 9 }], ['sechs', { sechs: 'zwoelf' }], ['sechs', { sechs: 'karten' }],
  ...['punto', 'ppaar', 'bpaar', 'paar', 'perfekt', 'pbonus', 'bbonus', 'klein', 'gross', 'drache7', 'panda8'].map((f) => [f, {}]),
];
test('Kosten jeder Wette: Die Zahlen im Spiel stimmen für 8, 6, 4 und 2 Kartenspiele', () => {
  assert.deepEqual([...new Set(VARIANTS.map(([f]) => f))].sort(), Object.keys(bets).sort(), 'jede Wette ist dabei');
  for (const [f, o] of VARIANTS) {
    const real = SHOES.map((d) => cost(f, o, d)); const said = bets[f].cost(o); if (process.argv.includes('--zeigen')) console.log(`${f} ${Object.values(o).join()}`.padEnd(16), real.map((x) => x.toFixed(2).padStart(7)).join(' '), `   Auszahlungsquote mit 8 Kartenspielen ${(100 - real[0]).toFixed(2)} %`);
    real.forEach((x, i) => near(said[i], x, 0.06, `${f} ${JSON.stringify(o)} mit ${SHOES[i]} Kartenspielen`));
  }
});

test('Bekannte Hausvorteile: Punto 1,24 %, Banco 1,06 %, Gleichstand 14,36 %', () => {
  near(cost('punto', {}, 8), 1.235, 0.001, 'Punto'); near(cost('banco', { provision: 'fuenf' }, 8), 1.058, 0.001, 'Banco'); near(cost('gleich', { gleich: 8 }, 8), 14.36, 0.001, 'gleich');
  near(cost('gleich', { gleich: 9 }, 8) / cost('gleich', { gleich: 8 }, 8), 1 / 3, 0.01, 'bei 9:1 nur ein Drittel');
});

test('Die Hilfetexte nennen dieselben Zahlen', async () => {
  const text = await readFile(new URL('../packs/games/baccarat/regeln.de.md', import.meta.url), 'utf8'); const en = await readFile(new URL('../packs/games/baccarat/regeln.en.md', import.meta.url), 'utf8'); const o = { provision: 'fuenf', gleich: 8, sechs: 'zwoelf' };
  for (const [name, english, f] of [['Punto', 'Punto', 'punto'], ['Banco', 'Banco', 'banco'], ['Gleichstand', 'Tie', 'gleich'], ['Paar', 'Pair', 'ppaar'], ['Zwilling', 'Perfect pair', 'perfekt'], ['Bonus auf Punto', 'Bonus on Punto', 'pbonus'], ['Bonus auf Banco', 'Bonus on Banco', 'bbonus'], ['Klein', 'Small', 'klein'], ['Groß', 'Big', 'gross'], ['Banco 6', 'Banco 6', 'sechs'], ['Banco-Sieben', 'Banco seven', 'drache7'], ['Punto-Acht', 'Punto eight', 'panda8']]) {
    const n = Math.round(cost(f, o, 8)); assert.match(text, new RegExp(`- ${name}: etwa ${n}\\b`), name); assert.match(en, new RegExp(`- ${english}: about ${n}\\b`), english);
  }
  assert.match(manifest.options.find((x) => x.id === 'gleichquote').help.de, /ein Drittel/);
});
