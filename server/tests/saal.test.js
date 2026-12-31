/* Chat für alle und Flüstern: Bausteine, freier Text erst zu zweit, Einladung, Stumm, Bremse, Sperre, Melden, Löschen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NO_BRAKES, join, makeHub, robot } from './hilfen.js';
import { Saal, loadBlocks } from '../saal.js';
import { DEFAULT_LIMITS } from '../limits.js';
import { Kontakt, letter } from '../kontakt.js';
import { readSilenced, saveSilenced, silencedList } from '../sperre.js';

const blocks = await loadBlocks(new URL('../../catalog/bausteine.json', import.meta.url).pathname);
async function world(cfg = {}, more = {}) {
  const w = makeHub({ limits: { ...NO_BRAKES, saal: { size: 1e6, perMinute: 1e6 }, saalAll: { size: 1e6, perMinute: 1e6 } }, ...cfg }); w.saal = new Saal({ hub: w.hub, blocks, ...more }); w.hub.use(w.saal);
  w.join = async (name) => { const c = robot(await join(w.hub, w.clock, name)); return c; }; return w;
}
const GAME = 'hoechste';

test('Die Bausteine: eindeutig, zweisprachig, für jeden Zweck etwas', async () => {
  const { readFileSync } = await import('node:fs'); const { gruppen } = JSON.parse(readFileSync(new URL('../../catalog/bausteine.json', import.meta.url))); assert.deepEqual(gruppen.map((g) => g.id), ['gruss', 'suche', 'termin', 'antwort', 'spiel', 'abschied']);
  const ids = gruppen.flatMap((g) => g.bausteine.map((b) => b.id)); assert.equal(new Set(ids).size, ids.length); assert.equal(blocks.size, ids.length);
  for (const b of gruppen.flatMap((g) => g.bausteine)) { assert.ok(b.text.de && b.text.en, b.id); for (const t of Object.values(b.text)) assert.equal(t.includes('{0}'), !!b.luecke, b.id); assert.ok([undefined, 'spiel', 'zahl', 'zeit'].includes(b.luecke)); }
});

test('Alle lesen mit, geprüft wird jeder Baustein, freien Text gibt es nicht', async () => {
  const w = await world(); const [anna, ben, cem] = [await w.join('Anna'), await w.join('Ben'), await w.join('Cem')];
  const first = await anna.ask('saal.join', { offen: true }); assert.deepEqual([first.t, first.log, first.n], ['saal', [], 1]); await ben.ask('saal.join', {});
  const { m } = await anna.ask('saal.say', { teile: ['hallo', ['suche-leute', GAME], ['fehlen', 2]] }); assert.deepEqual(m.teile, ['hallo', ['suche-leute', GAME], ['fehlen', 2]]); assert.equal(m.from.name, 'Anna');
  assert.equal(ben.last('saal.msg').m.id, m.id); assert.equal(cem.last('saal.msg'), undefined, 'wer nicht da ist, bekommt nichts');
  assert.deepEqual((await cem.ask('saal.join', {})).log.map((x) => x.id), [m.id], 'wer dazukommt, sieht das Letzte');
  for (const teile of [[], 'hallo', ['quatsch'], [['suche-leute', 'gibtsnicht']], [['suche-leute']], [['fehlen', 0]], [['fehlen', 99]], [['fehlen', '2']], [['vorschlag', 5]], [['vorschlag', w.clock.now() + 90 * 864e5]], ['hallo', 'hallo', 'hallo', 'hallo', 'hallo'], [{ id: 'hallo' }], ['__proto__']]) assert.equal((await anna.ask('saal.say', { teile })).t, 'error', JSON.stringify(teile));
  assert.equal((await anna.ask('saal.say', { teile: ['ja'], text: 'freier Text' })).m.text, undefined);
  assert.equal((await anna.ask('saal.say', { teile: ['ja'] })).code, 'rate', 'dasselbe gleich noch einmal');
});

test('Wer zu sehen ist: erst wer den Chat aufschlägt, und wer geht, ist weg', async () => {
  const w = await world(); const [anna, ben] = [await w.join('Anna'), await w.join('Ben')]; await anna.ask('saal.join', { offen: true }); await ben.ask('saal.join', {}); await w.clock.advance(4000); assert.equal((await anna.ask('saal.join', {})).n, 1);
  await ben.ask('saal.say', { teile: ['hallo'] }); await w.clock.advance(4000); assert.deepEqual(anna.last('saal.leute').leute.map((p) => p.name), ['Anna', 'Ben']); await ben.ask('saal.leave'); await w.clock.advance(4000); assert.equal(anna.last('saal.leute').n, 1);
});

test('Flüstern: nur zu zweit, freier Text sobald beide geschrieben haben', async () => {
  const w = await world(); const [anna, ben, cem] = [await w.join('Anna'), await w.join('Ben'), await w.join('Cem')]; for (const c of [anna, ben, cem]) await c.ask('saal.join', { offen: true });
  assert.equal((await anna.ask('saal.whisper', { an: ben.id, text: 'Das Passwort ist 1234' })).code, 'phrases-only'); assert.equal((await anna.ask('saal.whisper', { an: ben.id, teile: ['kann-ich'] })).m.frei, false);
  assert.equal(ben.last('saal.whisper').m.from.name, 'Anna'); assert.equal(cem.last('saal.whisper'), undefined); assert.equal((await anna.ask('saal.whisper', { an: ben.id, text: 'He!' })).code, 'phrases-only', 'einer allein reicht nicht');
  assert.equal((await ben.ask('saal.whisper', { an: anna.id, teile: ['gern'] })).m.frei, true); assert.equal((await ben.ask('saal.whisper', { an: anna.id, text: 'Das Passwort ist 1234' })).m.text, 'Das Passwort ist 1234'); assert.equal(anna.last('saal.whisper').m.text, 'Das Passwort ist 1234');
  assert.equal((await cem.ask('saal.whisper', { an: ben.id, text: 'Hallo' })).code, 'phrases-only', 'gilt nur für diese beiden'); assert.equal((await anna.ask('saal.whisper', { an: anna.id, teile: ['ja'] })).code, 'not-found'); assert.equal((await anna.ask('saal.whisper', { an: 'pniemand', teile: ['ja'] })).code, 'not-found');
});

test('Einladung: öffnet genau einer Person den Tisch, auch mit Passwort und ohne Liste', async () => {
  const w = await world(); const [anna, ben, cem] = [await w.join('Anna'), await w.join('Ben'), await w.join('Cem')]; for (const c of [anna, ben, cem]) await c.ask('saal.join', { offen: true });
  assert.equal((await anna.ask('saal.whisper', { an: ben.id, einladung: true })).code, 'bad-request'); const { lobby } = await anna.ask('lobby.create', { game: GAME, players: 3, listed: false, password: 'geheim' });
  assert.equal((await anna.ask('saal.say', { teile: ['tisch-offen'], tisch: true })).code, 'bad-request', 'private Tische kommen nicht in den Chat für alle');
  const own = (await anna.ask('saal.whisper', { an: ben.id, einladung: true })).m; assert.equal(own.einladung.karte, undefined); const { einladung } = ben.last('saal.whisper').m; assert.deepEqual([einladung.id, einladung.spiel, einladung.passwort], [lobby.id, GAME, true]);
  assert.equal((await cem.ask('lobby.join', { id: lobby.id, karte: einladung.karte })).t, 'error', 'für andere ist die Karte wertlos'); assert.equal((await ben.ask('lobby.join', { id: lobby.id, karte: einladung.karte })).lobby.id, lobby.id);
});

test('Offener Tisch im Chat für alle', async () => {
  const w = await world(); const [anna, ben] = [await w.join('Anna'), await w.join('Ben')]; for (const c of [anna, ben]) await c.ask('saal.join', { offen: true }); const { lobby } = await anna.ask('lobby.create', { game: GAME, players: 2, listed: true });
  await anna.ask('saal.say', { teile: [['suche-leute', GAME]], tisch: true }); const { tisch } = ben.last('saal.msg').m; assert.deepEqual([tisch.id, tisch.spiel, tisch.passwort], [lobby.id, GAME, false]); assert.equal((await ben.ask('lobby.join', { id: tisch.id })).lobby.id, lobby.id);
});

test('Stummgeschaltete kommen nicht durch und erfahren es nicht', async () => {
  const w = await world(); const [anna, ben] = [await w.join('Anna'), await w.join('Ben')]; await ben.ask('saal.join', { offen: true }); await anna.ask('saal.join', { offen: true, stumm: [ben.id] });
  await ben.ask('saal.say', { teile: ['hallo'] }); assert.equal(anna.last('saal.msg'), undefined); assert.equal((await ben.ask('saal.whisper', { an: anna.id, teile: ['ja'] })).t, 'saal.whisper'); assert.equal(anna.last('saal.whisper'), undefined);
  await anna.ask('saal.block', { id: ben.id, on: false }); await ben.ask('saal.whisper', { an: anna.id, teile: ['nein'] }); assert.deepEqual(anna.last('saal.whisper').m.teile, ['nein']); await anna.ask('saal.block', { id: ben.id }); await ben.ask('saal.whisper', { an: anna.id, teile: ['danke'] }); assert.deepEqual(anna.last('saal.whisper').m.teile, ['nein']);
});

test('Bremse und Sperre durch den Betreiber', async () => {
  const w = await world({ limits: { ...NO_BRAKES, saal: DEFAULT_LIMITS.saal, saalAll: DEFAULT_LIMITS.saalAll } }); const anna = await w.join('Anna'); await anna.ask('saal.join', { offen: true }); const all = ['hallo', 'ja', 'nein', 'gern', 'danke', 'bitte', 'haha', 'verstehe']; const codes = []; for (const id of all) codes.push((await anna.ask('saal.say', { teile: [id] })).code); assert.deepEqual(codes.slice(0, 6), Array(6).fill(undefined)); assert.equal(codes[6], 'rate');
  const dir = mkdtempSync(path.join(tmpdir(), 'kk-')); const file = path.join(dir, 'chatsperre.json'); const v = await world({}, { silenced: () => silencedList(file, v.clock.now()) }); const ben = await v.join('Ben'); await ben.ask('saal.join', {}); await saveSilenced(file, new Map([[ben.id, v.clock.now() + 1000]]));
  assert.equal((await ben.ask('saal.say', { teile: ['ja'] })).code, 'silenced'); await v.clock.advance(2000); assert.equal((await ben.ask('saal.say', { teile: ['ja'] })).t, 'saal.msg'); assert.equal((await readSilenced(path.join(dir, 'fehlt.json'))()).size, 0); rmSync(dir, { recursive: true });
});

test('Melden kommt beim Betreiber an, und wer alles löscht, ist auch hier weg', async () => {
  const w = await world(); const got = []; w.hub.reported = (r) => got.push(r); const [anna, ben, cem] = [await w.join('Anna'), await w.join('Ben'), await w.join('Cem')]; for (const c of [anna, ben, cem]) await c.ask('saal.join', { offen: true });
  const { m } = await anna.ask('saal.say', { teile: [['suche-leute', GAME], 'pech'] }); await ben.ask('report', { chatId: m.id, reason: 'nervt' }); assert.equal(got[0].text, `Ich suche Mitspieler für ${GAME}. Pech gehabt!`); assert.deepEqual([got[0].id, got[0].wo, got[0].reason], [anna.id, 'saal', 'nervt']);
  await anna.ask('saal.whisper', { an: ben.id, teile: ['ja'] }); assert.equal((await cem.ask('report', { chatId: ben.last('saal.whisper').m.id })).code, 'not-found', 'Geflüstertes meldet nur, wer es bekommen hat');
  const mail = letter({ user: 'a@b.de', an: 'a@b.de' }, { text: 'x', at: 0, meldung: true }); assert.equal(mail.subject, 'Kartenkammer: Meldung aus dem Chat'); assert.equal(mail.text, 'x\n');
  await anna.ask('forget'); assert.deepEqual((await cem.ask('saal.join', {})).log, []); assert.equal(w.saal.contacts.size, 0);
});

test('Meldungen gehen denselben Weg wie das Kontaktformular', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kk-')); const sent = []; const k = new Kontakt({ dataDir: dir, retry: 864e5, open: () => ({ sendMail: async (m) => { sent.push(m); }, close() {} }) }); const one = { text: 'Blöd', name: 'Anna', id: 'p12345678', wo: 'flüstern', at: 0, reason: null };
  await k.report(one); assert.equal((await k.list()).length, 0, 'ohne Postfach bleibt es bei der Datenbank'); writeFileSync(path.join(dir, 'mail.json'), JSON.stringify({ host: 'h', user: 'a@b.de', pass: 'x', an: 'a@b.de' }));
  await k.report(one); for (let i = 0; i < 100 && (!sent.length || (await k.list()).length); i++) await new Promise((r) => { setTimeout(r, 10); }); assert.equal(sent.length, 1); assert.equal(sent[0].subject, 'Kartenkammer: Meldung aus dem Chat'); assert.match(sent[0].text, /Beim Flüstern wurde/); assert.match(sent[0].text, /chatsperre p12345678 30/); assert.equal((await k.list()).length, 0); await k.close(); rmSync(dir, { recursive: true });
});
