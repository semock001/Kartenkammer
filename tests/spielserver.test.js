/* Mit welchem Spielserver verbindet sich die App, und wohin führen ihre Einladungen? */
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document ??= Object.assign(new EventTarget(), { hidden: false });
const { resolveServer, shareBase } = await import('../app/net/backend.js');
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

test('Einladungen aus der Android-App führen zum Spielserver, sonst zur eigenen Seite', (t) => {
  t.after(() => setSetting('server', ''));
  at('https://semock001.github.io/Kartenkammer/#code=ABC'); assert.equal(shareBase({ url: config.home.server }), 'https://semock001.github.io/Kartenkammer/');
  at('https://appassets.androidplatform.net/index.html'); assert.equal(shareBase({ url: 'wss://karten.example.de:8787/ws' }), 'https://karten.example.de:8787/');
  assert.equal(shareBase({ url: null }), new URL('.', config.home.server.replace('wss', 'https')).href);
  setSetting('server', 'wss://freunde.example/karten/ws'); assert.equal(shareBase({ url: null }), 'https://freunde.example/karten/');
});
