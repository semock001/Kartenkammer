/* Erfolge und Freischaltungen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
globalThis.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL(u, root), 'utf8')) });
const packs = await import('../app/packs.js'); await packs.loadPacks();
const { read, write, stats, purse } = await import('../app/store.js');
const X = await import('../app/erfolge.js');
const fresh = () => { for (const p of X.games()) { write(`stats.${p.id}`, undefined); write(`lessons.${p.id}`, undefined); } for (const k of ['erfolge', 'zaehler', 'tag']) write(k, undefined); write('purse', 100); X.forget(); };
const win = (id, won = true) => stats.record(id, { points: 1, won, rounds: 1, level: 1 });

const GAMES = readdirSync(new URL('../packs/games/', import.meta.url)).length;
test('Jeder Erfolg hat eine eigene Kennung und Texte in beiden Sprachen ohne Gedankenstrich', () => {
  fresh(); const list = X.all(); assert.equal(new Set(list.map((e) => e.id)).size, list.length); assert.equal(X.games().length, GAMES);
  for (const e of list) for (const t of [e.name, e.text]) for (const l of ['de', 'en']) { const s = typeof t === 'string' ? t : t[l]; assert.ok(s?.length > 1, `${e.id}: ${l} fehlt`); assert.ok(!/[–—]/.test(s), `${e.id}: ${s}`); }
  assert.equal(X.count(list), 0); assert.ok(list.filter((e) => e.group === 'spiel').length >= GAMES * 6, 'jedes Spiel hat mindestens drei besondere Leistungen');
});

test('Belohnungen: aufsteigend, erreichbar, jedes Bild ist da', () => {
  let last = 0; for (const r of X.REWARDS) { assert.ok(r.at > last); last = r.at; const pic = X.pictureOf(r); if (pic) assert.ok(existsSync(new URL(pic, root)), pic); else assert.equal(r.kind, 'cloth'); }
  assert.ok(last < X.all().length * 0.75, 'die letzte Belohnung verlangt nicht alles'); for (const n of ['bronze', 'silber', 'gold', 'rot', 'blau', 'gruen', 'stern', 'leer']) assert.ok(existsSync(new URL(`assets/seals/${n}.png`, root)), n);
  const cloth = readFileSync(new URL('app/backdrop.js', root), 'utf8'); for (const r of X.REWARDS.filter((x) => x.kind === 'cloth')) assert.match(cloth, new RegExp(`\\b${r.id}: \\[`)); assert.deepEqual(X.REWARDS.filter((r) => r.kind === 'avatar').map((r) => r.id), packs.EXTRA_AVATARS);
});

test('Der erste Sieg gibt zwei Siegel und die erste Belohnung, und nur einmal', () => {
  fresh(); win('skat'); const p = packs.game('skat'); const a = X.award(p, [], { won: true, strong: false, clean: false, online: false });
  assert.deepEqual(a.list.map((e) => e.id).sort(), ['sieg', 'skat.bronze']); assert.deepEqual(a.rewards.map((r) => r.id), ['teekanne']); assert.ok(X.isOpen('prop', 'teekanne')); assert.ok(!X.isOpen('back', 'sterne')); assert.equal(X.tierOf('skat'), 'bronze');
  const b = X.award(p, [], null); assert.deepEqual(b, { list: [], rewards: [] }); assert.equal(X.seals(), 2); assert.equal(X.nextReward().id, 'sterne');
});

test('Besondere Leistungen zählen auch mitten in der Partie, aber nur, was das Spiel kennt', () => {
  fresh(); const p = packs.all('game').find((x) => x.manifest.feats?.length); const id = p.manifest.feats[0].id;
  const a = X.award(p, [id, 'gibt-es-nicht'], null); assert.deepEqual(a.list.map((e) => e.id), [`${p.id}:${id}`]); assert.ok(a.list[0].at); assert.equal(X.award(p, [id], null).list.length, 0);
  assert.deepEqual(X.award({ ...p, imported: true }, [id], { won: true }), { list: [], rewards: [] }, 'importierte Pakete geben keine Siegel');
});

test('Fortschritt aus Statistik, Tutorials, Börse und Zählern, auch rückwirkend', () => {
  fresh(); for (let i = 0; i < 5; i++) win('mau-mau'); win('romme', false); write('lessons.skat', ['a']); purse.add(450);
  const got = X.check().list.map((e) => e.id); for (const id of ['sieg', 'serie3', 'mau-mau.bronze', 'mau-mau.silber', 'lernen1', 'geld500']) assert.ok(got.includes(id), id); assert.ok(!got.includes('mau-mau.gold')); assert.equal(X.check().list.length, 0);
  const row = X.all().find((e) => e.id === 'probiert'); assert.equal(row.now, 2); assert.equal(row.need, 5); assert.equal(X.all().find((e) => e.id === 'alle').need, GAMES);
  const p = packs.game('hearts'); const a = X.award(p, [], { won: true, strong: true, clean: true, online: true }).list.map((e) => e.id); for (const id of ['stark', 'blind', 'hearts.bronze']) assert.ok(a.includes(id), id); assert.equal(read('zaehler').wins.hearts, 1);
  fresh();
});

test('Zähler von außen: Turnier, Turniersieg, Tischrunde, und Profis am Tisch', () => {
  fresh(); let r = X.tell('turnier'); assert.deepEqual(r.list.map((e) => e.id), ['turnier']); assert.deepEqual(X.tell('turnier').list, [], 'nur einmal'); assert.equal(read('zaehler').told.turnier, 2); r = X.tell('turniersieg'); assert.deepEqual(r.list.map((e) => e.id), ['turniersieg']); assert.deepEqual(r.rewards.map((x) => x.id), ['teekanne'], 'auch hier gibt es Belohnungen'); assert.deepEqual(X.tell('tischrunde').list.map((e) => e.id), ['tischrunde']);
  const p = packs.game('hearts'); let a = X.award(p, [], { won: false, strong: true, profi: true }).list.map((e) => e.id); assert.ok(!a.includes('profi')); a = X.award(p, [], { won: true, strong: true, profi: true }).list.map((e) => e.id); assert.ok(a.includes('profi') && a.includes('stark')); for (let i = 0; i < 9; i++) a = X.award(p, [], { won: true, strong: true, profi: true }).list.map((e) => e.id); assert.ok(a.includes('profi10')); fresh();
});

test('Regalgruppen, ganze Tutorials und besondere Leistungen', () => {
  fresh(); const kinds = {}; for (const b of packs.catalog) (kinds[b.category] ||= []).push(b.id); const ids = () => X.check().list.map((e) => e.id); const find = (id) => X.all().find((e) => e.id === id);
  assert.equal(find('gruppen').need, 6); for (const k of Object.keys(kinds).slice(0, 5)) win(kinds[k][0]); assert.equal(find('gruppen').now, 5); assert.ok(!ids().includes('gruppen')); win(kinds[Object.keys(kinds)[5]][0]); assert.ok(ids().includes('gruppen'));
  assert.equal(find('gruppecasino').need, kinds.casino.length); kinds.casino.forEach((id) => win(id)); const got = ids(); assert.ok(got.includes('gruppecasino')); assert.ok(!got.includes('gruppestich')); assert.equal(find('allesieger').need, GAMES);
  const file = (id) => JSON.parse(readFileSync(new URL(`packs/games/${id}/lektionen.json`, root))).lessons.map((l) => l.id); const some = X.games().slice(0, 10).map((p) => p.id); for (const id of some) write(`lessons.${id}`, file(id).slice(0, -1)); assert.equal(find('tutorial10').now, 0, 'eine Lektion fehlt noch'); for (const id of some) write(`lessons.${id}`, file(id)); assert.ok(ids().includes('tutorial10')); assert.equal(find('tutorial50').now, 10);
  let left = 25; for (const p of X.games()) { const take = p.manifest.feats.slice(0, left).map((f) => f.id); left -= take.length; const r = X.award(p, take, null).list.map((e) => e.id); assert.equal(r.includes('besonders25'), !left, p.id); if (!left) break; } fresh();
});
