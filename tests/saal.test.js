/* Chat für alle, der Teil der App: Bausteine in jeder Sprache, Suche nach Kürzeln, Zeiten, ungelesen, stumm. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANGS, Translator } from '../app/sprache.js';
import { Emitter } from '../app/dom.js';
import { Saal, partsText, pingText, searchBlocks, whenText } from '../app/saal.js';
import * as packs from '../app/packs.js';
import { setSetting } from '../app/store.js';

setSetting('lang', 'de');
const { gruppen } = JSON.parse(readFileSync(new URL('../catalog/bausteine.json', import.meta.url))); packs.useBlocks(gruppen); const all = gruppen.flatMap((g) => g.bausteine);

test('Jeder Baustein steht in jeder Sprache da, mit Lücke, wo eine hingehört', () => {
  for (const lang of Object.keys(LANGS).filter((l) => !['de', 'en'].includes(l))) {
    const { app } = JSON.parse(readFileSync(new URL(`../sprachen/${lang}/start.json`, import.meta.url))); const t = new Translator(lang); t.add('app', app);
    for (const b of [...all, ...gruppen.map((g) => ({ id: g.id, text: g.name }))]) { const x = app[b.text.en]; assert.ok(x, `${lang}: ${b.text.en}`); if (b.luecke) { const full = t.fill(x, { 0: 'Skat' }); assert.match(full, /Skat/); assert.doesNotMatch(full, /[{}]/); } }
  }
});

test('Aus Kennungen werden Sätze, Unbekanntes stört nicht', () => {
  assert.equal(partsText(['hallo', ['fehlen', 2]]), 'Hallo zusammen! Es fehlen noch 2 Leute.'); assert.equal(partsText(['gibt-es-noch-nicht', 'ja']), '… Ja.'); assert.equal(partsText([['suche-leute', 'unbekannt']]), 'Ich suche Mitspieler für unbekannt.');
  assert.equal(pingText({ from: { name: 'Anna' }, teile: ['kann-ich'] }), 'Anna: Kann ich mitspielen?'); assert.equal(pingText({ from: { name: 'Anna' }, text: '1234' }), 'Anna: 1234'); assert.equal(pingText({ from: { name: 'Anna' }, einladung: {} }), 'Anna: lädt dich an einen Tisch ein');
  const now = new Date(); const at = (days, h, m) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, m).getTime(); assert.equal(whenText(at(0, 20, 30)), 'heute, 20:30'); assert.equal(whenText(at(1, 9, 5)), 'morgen, 09:05'); assert.match(whenText(at(3, 18, 0)), /^(Mo|Di|Mi|Do|Fr|Sa|So)\.?, 18:00$/); assert.match(whenText(at(9, 18, 0)), /\d+\.\d+\.?, 18:00$/);
});

test('Suche: Kürzel zuerst, dann Satzanfang, dann Wörter, nie mitten im Wort', () => {
  const first = (q) => searchBlocks(q)[0]?.id; for (const [q, id] of [['gg', 'gg'], ['#gg', 'gg'], ['/GG ', 'gg'], ['brb', 'pause'], ['gn8', 'gute-nacht'], ['gl', 'viel-glueck'], ['ja', 'ja'], ['Tschü', 'tschuess'], ['tschu', 'tschuess'], ['regeln', 'standard'], ['bye', 'tschuess']]) assert.equal(first(q), id, q);
  assert.deepEqual(searchBlocks(''), []); assert.deepEqual(searchBlocks('qqq'), []); assert.ok(!searchBlocks('gg').some((b) => b.id === 'vorschlag'));
});

const fake = () => { const o = new Emitter(); Object.assign(o, { state: 'online', hall: true, you: { id: 'ich', name: 'Ich' }, wishes: new Map(), sent: [], send(t, d) { o.sent.push([t, d]); return true; }, request(t, d) { o.sent.push([t, d]); return Promise.resolve({}); } }); return o; };
const anna = { id: 'anna', name: 'Anna' };

test('Ungelesen, Hinweis beim Flüstern, frei schreiben', () => {
  const o = fake(); const s = new Saal(o); const pings = []; s.on('ping', (m) => pings.push(m.id)); o.emit('status', 'online'); assert.deepEqual(o.sent[0], ['saal.join', { offen: false, stumm: [] }]); assert.ok(o.wishes.has('saal.join'), 'nach einem Funkloch wieder da');
  o.emit('saal', { log: [], leute: [], n: 0 }); o.emit('saalMsg', { m: { id: 'c1', from: anna, teile: ['hallo'] } }); assert.equal(s.unread, 1); assert.equal(s.news, 0, 'wer den Chat nie offen hatte, wird nicht gelockt');
  s.join(true); s.look('alle'); assert.equal(s.unread, 0); s.look(null); o.emit('saalMsg', { m: { id: 'c2', from: anna, teile: ['ja'] } }); assert.equal(s.news, 1); o.emit('saalMsg', { m: { id: 'c3', from: { id: 'ich' }, teile: ['ja'] } }); assert.equal(s.news, 1);
  o.emit('saalWhisper', { m: { id: 'c4', from: anna, an: { id: 'ich' }, teile: ['kann-ich'], frei: false } }); assert.deepEqual(pings, ['c4']); assert.equal(s.news, 2); s.look('anna'); assert.equal(s.news, 1);
  o.emit('saalWhisper', { m: { id: 'c5', from: { id: 'ich' }, an: anna, teile: ['gern'], frei: true } }); assert.equal(s.with(anna).free, true); assert.equal(s.with(anna).list.length, 2); o.emit('saalWhisper', { m: { id: 'c6', from: anna, an: { id: 'ich' }, text: 'Hi', frei: true } }); assert.deepEqual(pings, ['c4'], 'bei offenem Chat reicht die Zahl am Namen');
});

test('Stummgeschaltet: weg, auch nach dem nächsten Verbinden, bis man es aufhebt', () => {
  const o = fake(); const s = new Saal(o); s.look('alle'); const say = (id) => o.emit('saalMsg', { m: { id, from: anna, teile: ['ja'] } }); say('c1'); assert.equal(s.log.length, 1); s.mute(anna); assert.equal(s.log.length, 0); assert.deepEqual(o.sent.at(-1), ['saal.block', { id: 'anna', on: true }]); say('c2'); assert.equal(s.log.length, 0);
  o.emit('saalWhisper', { m: { id: 'c3', from: anna, an: { id: 'ich' }, teile: ['ja'] } }); assert.equal(s.whispers.size, 0); s.join(); assert.deepEqual(o.sent.at(-1)[1].stumm, ['anna']); s.mute(anna, false); say('c4'); assert.equal(s.log.length, 1);
});
