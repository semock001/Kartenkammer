/* Mit welchem Spielserver verbindet sich die App, und wohin führen ihre Einladungen? */
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document ??= Object.assign(new EventTarget(), { hidden: false });
const { resolveServer, shareBase } = await import('../app/net/backend.js');
const { candidates, findServer, shown } = await import('../app/net/adresse.js');
const { config } = await import('../app/config.js');
const { setSetting } = await import('../app/store.js');

const at = (href, health = null) => {
  globalThis.location = new URL(href); document.baseURI = href;
  globalThis.fetch = async (url) => { assert.equal(String(url), new URL('health', href).href); return health ? { ok: true, json: async () => health } : { ok: false }; };
};

test('Webseite und Android-App nehmen den eigenen Server des Projekts, ohne vorher zu fragen', async () => {
  for (const href of ['https://semock001.github.io/Kartenkammer/', 'https://appassets.androidplatform.net/index.html']) {
    at(href); globalThis.fetch = () => assert.fail('darf nicht fragen');
    assert.equal(await resolveServer(), config.home.server); assert.match(config.home.server, /^wss:\/\/.+\/ws$/);
  }
});

test('Wer selbst einen Server betreibt, bleibt auf seinem', async () => {
  at('http://192.168.1.20:8787/', { ok: true }); assert.equal(await resolveServer(), 'ws://192.168.1.20:8787/ws');
  at('https://karten.example.de/', { ok: true }); assert.equal(await resolveServer(), 'wss://karten.example.de/ws');
  at('https://karten.example.de/'); assert.equal(await resolveServer(), '');
  at('https://jemand.github.io/Kartenkammer/'); assert.equal(await resolveServer(), '');
});

test('Eine eingetragene Adresse gilt immer', async (t) => {
  t.after(() => setSetting('server', '')); setSetting('server', 'wss://freunde.example:9000/ws');
  at('https://semock001.github.io/Kartenkammer/'); assert.equal(await resolveServer(), 'wss://freunde.example:9000/ws');
});

test('Einladungen führen dorthin, wo auch der Gast auf demselben Server landet', (t) => {
  t.after(() => setSetting('server', ''));
  at('https://semock001.github.io/Kartenkammer/#code=ABC'); assert.equal(shareBase({ url: config.home.server }), 'https://semock001.github.io/Kartenkammer/');
  at('https://appassets.androidplatform.net/index.html'); assert.equal(shareBase({ url: 'wss://karten.example.de:8787/ws' }), 'https://karten.example.de:8787/');
  assert.equal(shareBase({ url: null }), new URL('.', config.home.server.replace('wss', 'https')).href);
  setSetting('server', 'wss://freunde.example/karten/ws'); assert.equal(shareBase({ url: null }), 'https://freunde.example/karten/');
  at('https://semock001.github.io/Kartenkammer/'); assert.equal(shareBase({ url: null }), 'https://freunde.example/karten/');
});

test('Der Name genügt: https und Port werden ergänzt', () => {
  const list = (text, o) => candidates(text, o).list;
  assert.deepEqual(list('karten.example.de'), ['wss://karten.example.de:8787/ws', 'wss://karten.example.de/ws', 'ws://karten.example.de:8787/ws', 'ws://karten.example.de/ws']);
  assert.deepEqual(list('karten.example.de:9000'), ['wss://karten.example.de:9000/ws', 'ws://karten.example.de:9000/ws']);
  assert.deepEqual(list('https://karten.example.de'), ['wss://karten.example.de/ws', 'wss://karten.example.de:8787/ws']);
  assert.deepEqual(list('  HTTPS://Karten.Example.de:8787/#code=ABC123 '), ['wss://karten.example.de:8787/ws']);
  assert.deepEqual(list('https://karten.example.de:443'), ['wss://karten.example.de/ws']);
  assert.deepEqual(list('http://192.168.1.20:8787/health'), ['ws://192.168.1.20:8787/ws']);
  for (const old of ['wss://example.de/karten/ws', 'ws://192.168.1.20:8787/ws']) assert.equal(list(old)[0], old);   // so stand es bisher in den Einstellungen
  assert.deepEqual(list('kärten.de:8787')[0], 'wss://xn--krten-gra.de:8787/ws'); assert.deepEqual(list('meinserver')[0], 'wss://meinserver:8787/ws');
  assert.deepEqual(list('2001:db8::1')[0], 'wss://[2001:db8::1]:8787/ws'); assert.deepEqual(list('[2001:db8::1]:9000')[0], 'wss://[2001:db8::1]:9000/ws');
});

test('Von einer https-Seite aus zählen nur verschlüsselte Adressen, außer auf dem eigenen Gerät', () => {
  const r = candidates('192.168.1.20', { secureOnly: true }); assert.deepEqual(r.list, ['wss://192.168.1.20:8787/ws', 'wss://192.168.1.20/ws']); assert.equal(shown(r.dropped[0]), 'http://192.168.1.20:8787');
  assert.equal(candidates('localhost', { secureOnly: true }).list.length, 4);
});

test('Unsinn wird keine Adresse', () => {
  for (const text of ['', '   ', 'https://', 'mein server', 'ftp://karten.example.de', 'karten.example.de:0', 'karten.example.de:99999', 'karten.example.de:abc', 'chris@example.de', 'javascript:alert(1)', 'a..b', '<b>', '%', ':8787']) assert.deepEqual(candidates(text).list, [], text);
});

test('Die Suche nimmt den besten Server, der antwortet, und sagt sonst, woran es liegt', async () => {
  const up = (map) => { globalThis.fetch = async (url) => { const m = map[String(url)]; if (!m) throw new TypeError('Failed to fetch'); return { ok: true, json: async () => m }; }; };
  const yes = { ok: true, version: '1.0.0', https: true }; const plain = { ok: true, version: '1.0.0', https: false }; const find = (text, secureOnly = false) => findServer(text, { secureOnly });
  up({ 'https://k.example:8787/health': yes, 'http://k.example:8787/health': yes }); assert.equal((await find('k.example')).url, 'wss://k.example:8787/ws');
  up({ 'https://k.example/health': yes }); assert.equal((await find('k.example')).url, 'wss://k.example/ws');
  up({ 'http://10.0.0.5:8787/health': plain }); assert.equal((await find('10.0.0.5')).url, 'ws://10.0.0.5:8787/ws');
  up({ 'http://10.0.0.5:8787/health': yes }); assert.deepEqual(await find('10.0.0.5'), { error: 'cert', guess: 'wss://10.0.0.5:8787/ws', plain: undefined });
  up({ 'https://k.example/health': { status: 'up' } }); assert.equal((await find('k.example')).error, 'silent');   // irgendein anderer Dienst
  up({}); assert.deepEqual(await find('10.0.0.5', true), { error: 'silent', guess: 'wss://10.0.0.5:8787/ws', plain: 'http://10.0.0.5:8787' });
  assert.deepEqual(await find('http://10.0.0.5', true), { error: 'insecure', plain: 'http://10.0.0.5' }); assert.equal((await find('mein server')).error, 'address');
});
