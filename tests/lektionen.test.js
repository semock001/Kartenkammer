/* Tutorials: Jede Lektion geht mit den vorgesehenen Zügen auf, und der Tutor lässt nichts anderes durch. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Tutor, RuleError, checkLessons, stackFor, Table } from '../core/runtime.js';
import { loadPack } from '../tools/pruefen.mjs';
import { runLesson } from '../tools/lektionen.mjs';

const root = new URL('../packs/games/', import.meta.url).pathname;
const all = readdirSync(root).map((id) => ({ id, manifest: JSON.parse(readFileSync(`${root}${id}/paket.json`)) })).filter((p) => p.manifest.lessons);
const lessons = (id) => JSON.parse(readFileSync(`${root}${id}/lektionen.json`));

for (const { id } of all) test(`Lektionen: ${id} lässt sich von Anfang bis Ende spielen`, async () => {
  const pack = await loadPack(root + id); const file = lessons(id); assert.deepEqual(checkLessons(file), []);
  for (const l of file.lessons) assert.deepEqual(runLesson(pack, l), []);
});

test('Lektionen: Texte sind kurz genug für die Tafel am Handy und ohne Gedankenstriche', () => {
  for (const { id } of all) for (const l of lessons(id).lessons) l.steps.forEach((s, i) => {
    const texts = [s.say, s.ask, s.free, s.end, ...Object.values(s.no || {}), ...(s.answers || []).flatMap((a) => [a.text, a.say])].filter(Boolean);
    for (const t of texts) for (const lang of ['de', 'en']) { assert.ok(t[lang].length <= 215, `${id}/${l.id} Schritt ${i + 1} (${lang}): ${t[lang].length} Zeichen`); assert.ok(!/ [–—] /.test(t[lang]), `${id}/${l.id} Schritt ${i + 1}: Gedankenstrich`); }
  });
});

const make = async (id, lesson) => { const pack = await loadPack(root + id); const jobs = []; const seen = []; const tutor = new Tutor({ ...pack, lesson, onUpdate: (u) => seen.push(u) }); tutor._later = (ms, fn) => jobs.push(fn); const run = () => { while (jobs.length) jobs.shift()(); }; tutor.start(); run(); return { tutor, run, seen }; };

test('Tutor: Erlaubtes, aber nicht Gemeintes wird erklärt und nicht gespielt, Unerlaubtes abgelehnt', async () => {
  const { tutor, run } = await make('schwimmen', lessons('schwimmen').lessons[0]);
  assert.equal(tutor.view().kind, 'say'); assert.throws(() => tutor.act('schieben'), RuleError, 'beim Erklären wird nicht gespielt'); tutor.next(); tutor.next();
  assert.equal(tutor.view().kind, 'ask'); tutor.next(); assert.equal(tutor.at, 2, 'ohne richtige Antwort geht es nicht weiter'); tutor.answer(0); assert.equal(tutor.view().answered.right, false); tutor.answer(1); tutor.next(); tutor.next();
  const before = JSON.stringify(tutor.table.state); assert.deepEqual(tutor.view().expect, ['hand:C9.0', 'tisch:HA.0']);
  tutor.act('schieben'); assert.ok(tutor.view().note.de.includes('Kreuz-Neun')); assert.equal(JSON.stringify(tutor.table.state), before); assert.throws(() => tutor.act('quatsch'), RuleError);
  tutor.act('tisch:HA.0'); assert.deepEqual(tutor.view().expect, ['hand:C9.0'], 'die Reihenfolge ist egal'); tutor.act('hand:C9.0'); run(); assert.deepEqual(tutor.table.state.hands[0].slice().sort(), ['H7.0', 'HA.0', 'HK.0']);
});

test('Tutor: Zurück baut den Tisch bis zum Schritt davor wieder auf', async () => {
  const { tutor, run } = await make('schwimmen', lessons('schwimmen').lessons[0]); const states = [];
  const go = () => { const l = tutor.view(); states[tutor.at] ??= JSON.stringify(tutor.table.state); if (l.kind === 'ask') { tutor.answer(1); tutor.next(); } else if (l.kind === 'do') tutor.act(l.expect[0]); else tutor.next(); run(); };
  assert.equal(tutor.view().back, false); while (tutor.view().kind !== 'end') { const at = tutor.at; go(); if (tutor.at !== at && tutor.view().back) { const here = tutor.at; const now = JSON.stringify(tutor.table.state); tutor.back(); run(); assert.ok(tutor.at < here); assert.equal(JSON.stringify(tutor.table.state), states[tutor.at]); while (tutor.at < here) go(); assert.equal(JSON.stringify(tutor.table.state), now); } }
});

test('stackFor: Blätter und Rest landen, wo sie sollen, Unfug wird gemeldet', async () => {
  const { game, manifest } = await loadPack(`${root}schwimmen`); const base = { game, manifest, players: 4, dealer: 1, options: { geberwahl: false } };
  const t = new Table({ ...base, seed: 5, stack: stackFor({ ...base, hands: [[], ['HA', 'DA', 'C7'], [], ['S7']], rest: ['SA', 'CA', 'CK', 'D7'] }) });
  assert.deepEqual(t.state.hands[1], ['HA.0', 'DA.0', 'C7.0']); assert.ok(t.state.hands[3].includes('S7.0')); assert.deepEqual(t.state.table, ['SA.0', 'CA.0', 'CK.0']); assert.equal(t.state.stock[0], 'D7.0');
  assert.equal(new Set([...t.state.hands.flat(), ...t.state.table, ...t.state.stock]).size, 32);
  assert.throws(() => stackFor({ ...base, hands: [['HA'], ['HA']] }), /doppelt/); assert.throws(() => stackFor({ ...base, hands: [['H2']] }), /gibt es/); assert.throws(() => stackFor({ ...base, hands: [['HA', 'H7', 'H8', 'H9']] }), /Mehr Karten/);
});

test('Tutor: Weitermachen beginnt genau an dem Schritt, an dem man gegangen ist', async () => {
  const lesson = lessons('mau-mau').lessons[0]; const at = lesson.steps.findIndex((s, i) => i > 5 && (s.do || s.ask)); const { tutor, seen } = await make('mau-mau', lesson);
  tutor.start(at); assert.equal(seen.length > 0, true); assert.equal(tutor.view().at, at); assert.ok(['do', 'ask', 'watch'].includes(tutor.view().kind)); tutor.stop();
});
