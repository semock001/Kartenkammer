/* Kontaktformular: Nichts geht verloren, nichts lässt sich missbrauchen. Der Postausgang ist nachgestellt, aber mit echter Verschlüsselung. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { createTransport } from 'nodemailer';
import { check, isAppName, isMail, Kontakt, knownApp, letter, mailer } from '../kontakt.js';
import { startServer } from '../index.js';

let openssl = true; try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); } catch { openssl = false; }
const skip = !openssl && 'openssl fehlt'; const fresh = () => mkdtempSync(path.join(tmpdir(), 'kk-kontakt-')); const files = (dir) => (existsSync(path.join(dir, 'kontakt')) ? readdirSync(path.join(dir, 'kontakt')) : []);
const until = async (fn, what) => { for (let i = 0; i < 200; i++) { if (await fn()) return; await new Promise((r) => { setTimeout(r, 25); }); } assert.fail(`dauert zu lange: ${what}`); };

/** Kleiner Postausgang mit TLS: merkt sich die Briefe, kennt ein Passwort, lehnt auf Wunsch ab. */
async function postOffice() {
  const dir = fresh(); execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '9', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', path.join(dir, 'k'), '-out', path.join(dir, 'c')], { stdio: 'ignore' });
  const cert = readFileSync(path.join(dir, 'c')); const office = { letters: [], refuse: null, cert: cert.toString() };
  const server = tls.createServer({ cert, key: readFileSync(path.join(dir, 'k')) }, (s) => {
    let data = null; let rest = ''; s.on('error', () => {}); const say = (t) => s.write(`${t}\r\n`); say('220 hallo');
    s.on('data', (d) => {
      rest += d.toString('utf8');
      for (let i; (i = rest.indexOf('\r\n')) >= 0;) {
        const line = rest.slice(0, i); rest = rest.slice(i + 2);
        if (data) { if (line === '.') { const text = data.join('\n'); data = null; if (office.refuse?.test(text)) say('554 mag ich nicht'); else { office.letters.push(text); say('250 ok'); } } else data.push(line.replace(/^\.\./, '.')); continue; }
        if (/^EHLO/i.test(line)) s.write('250-localhost\r\n250 AUTH PLAIN\r\n'); else if (/^AUTH PLAIN /i.test(line)) say(Buffer.from(line.slice(11), 'base64').toString() === '\0box@example.de\0geheim' ? '235 ok' : '535 falsch');
        else if (/^DATA/i.test(line)) { data = []; say('354 los'); } else if (/^QUIT/i.test(line)) { say('221 weg'); s.end(); } else say('250 ok');
      }
    });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); }); office.port = server.address().port; office.close = () => server.close(); return office;
}
/** Der nachgestellte Postausgang spricht von Anfang an TLS wie 465, hat aber einen beliebigen Port. */
const plug = (office) => ({ host: 'localhost', port: 465, user: 'box@example.de', pass: 'geheim', an: 'chef@example.de', ca: office.cert });

test('Eingaben werden geprüft und gesäubert', () => {
  assert.deepEqual(check({ text: '  Hallo, was für ein Spiel!\r\nZeile 2\u0007 ', mail: ' anna@example.de ' }), { text: 'Hallo, was für ein Spiel!\nZeile 2', mail: 'anna@example.de' });
  assert.equal(check({ text: 'kurz' }).error, 'text-short'); assert.equal(check({ text: 'x'.repeat(4001) }).error, 'text-long'); assert.equal(check({ text: 'lang genug hier', mail: 'anna@' }).error, 'mail');
  for (const bad of [null, 5, 'text', {}, { text: 5 }, { text: 'lang genug hier', mail: { a: 1 } }]) assert.equal(check(bad).error, 'bad');
  for (const m of ['a@b.de', 'vor.nach+kk@mail.example.com', 'ü@exämple.de']) assert.ok(isMail(m), m);
  for (const m of ['', 'a@b', 'a b@c.de', 'a@b.de\nBcc: x@y.de', 'A <a@b.de>', 'a@b.de,c@d.de', 'a@@b.de']) assert.ok(!isMail(m), m);
  const l = letter({ user: 'box@example.de', an: 'chef@example.de' }, { text: 'Hallo', mail: 'anna@example.de', at: 0 }); assert.equal(l.from.address, 'box@example.de'); assert.equal(l.replyTo, 'anna@example.de'); assert.equal(l.to, 'chef@example.de');
});

test('Über das Netz: annehmen, ablehnen, bremsen', async () => {
  const dir = fresh(); const logs = []; const app = await startServer({ port: 0, host: '127.0.0.1', dataDir: dir, origins: ['https://karten.example'], log: (t) => logs.push(t) }); const url = `http://127.0.0.1:${app.port}/api/kontakt`;
  const post = (body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://karten.example', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  try {
    const ask = await fetch(url, { method: 'OPTIONS', headers: { Origin: 'https://karten.example' } }); assert.equal(ask.status, 204); assert.equal(ask.headers.get('access-control-allow-methods'), 'POST'); assert.equal(ask.headers.get('access-control-allow-origin'), 'https://karten.example');
    assert.equal((await fetch(url)).status, 405); assert.equal((await post({ text: 'Von einer fremden Seite' }, { Origin: 'https://boese.example' })).status, 403); assert.equal((await post('text=1', { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await post({ text: 'Kaufen Sie jetzt sofort', webseite: 'http://spam.example' })).status, 200); assert.equal(files(dir).length, 0, 'Programme fallen auf das unsichtbare Feld herein');
    const r = await post({ text: 'Das Spiel ist prima, danke!', mail: 'anna@example.de' }); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true });
    const [name] = files(dir); assert.equal(statSync(path.join(dir, 'kontakt', name)).mode & 0o777, 0o600); assert.equal(JSON.parse(readFileSync(path.join(dir, 'kontakt', name), 'utf8')).text, 'Das Spiel ist prima, danke!');
    await until(() => logs.some((t) => /kein Postfach eingerichtet/.test(t)), 'Hinweis auf das Postfach'); assert.ok(!logs.some((t) => /prima|anna@/.test(t)), 'der Inhalt steht nie im Protokoll');
    assert.equal((await post('{kaputt')).status, 400); assert.equal((await post({ text: 'Noch eine Nachricht' })).status, 200); assert.equal((await post({ text: 'Und noch eine Nachricht' })).status, 429, 'vier am Stück genügen'); assert.equal(files(dir).length, 2);
    assert.equal((await fetch(`http://127.0.0.1:${app.port}/api/turniere`)).status, 200, 'die übrigen Adressen bleiben frei');
  } finally { await app.close(); }
});

test('Zu große Anfragen werden abgebrochen', async () => {
  const app = await startServer({ port: 0, host: '127.0.0.1', dataDir: fresh(), log: () => {} });
  try { const r = await fetch(`http://127.0.0.1:${app.port}/api/kontakt`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'x'.repeat(100000) }) }).catch(() => null); assert.ok(!r || r.status === 413); } finally { await app.close(); }
});

test('Versand: Die E-Mail kommt an, erst danach verschwindet die Nachricht', { skip }, async () => {
  const office = await postOffice(); const dir = fresh(); const logs = []; let time = Date.UTC(2026, 11, 31, 18); const k = new Kontakt({ dataDir: dir, log: (t) => logs.push(t), now: () => time, retry: 1e8, open: (c) => createTransport({ ...mailer(c).options, port: office.port }) });
  const config = (more = {}) => writeFileSync(path.join(dir, 'mail.json'), JSON.stringify({ ...plug(office), ...more }));
  try {
    config({ pass: 'falsch' }); await k.take({ text: 'Erste Nachricht\n.\nmit Punkt', mail: 'anna@example.de' }); await k.flush(); await until(() => logs.some((t) => /ließen sich nicht verschicken/.test(t)), 'Meldung'); assert.equal(files(dir).length, 1); assert.ok(!logs.join().includes('falsch\''), 'kein Passwort im Protokoll');
    config(); await k.flush(); await k.flush(); assert.equal(office.letters.length, 1); assert.equal(files(dir).length, 0);
    assert.match(office.letters[0], /^To: chef@example\.de$/m); assert.match(office.letters[0], /^Reply-To: anna@example\.de$/m); assert.match(office.letters[0], /\n\.\nmit Punkt/);
    office.refuse = /Werbung/; await k.take({ text: 'Werbung, sagt der Anbieter', mail: '' }); time += 5; await k.take({ text: 'Diese hier ist in Ordnung', mail: '' }); await k.flush(); await k.flush(); assert.equal(office.letters.length, 2, 'eine abgelehnte hält die nächste nicht auf'); assert.equal(files(dir).length, 1);
    time += 181 * 864e5; await k.flush(); assert.equal(files(dir).length, 0, 'nach 180 Tagen ist Schluss');
  } finally { await k.close(); office.close(); }
});

test('Andere Apps: Nur Namen von der Liste kommen in den Betreff, verloren geht nichts', { skip }, async () => {
  const text = 'Eine ganz normale Nachricht'; const box = { user: 'box@example.de', an: 'chef@example.de' };
  assert.deepEqual(check({ text, app: '  Meine\r\n App ' }), { text, mail: '', app: 'Meine App' }); assert.deepEqual(check({ text, app: 'Kartenkammer' }), { text, mail: '' }); assert.equal(check({ text, app: 7 }).error, 'bad'); assert.equal(check({ text, app: 'x'.repeat(500) }).app.length, 40);
  for (const n of ['A', 'MeineApp', 'Meine App 2.0', 'Übung', 'C++', 'a-b_c']) assert.ok(isAppName(n), n); for (const n of ['', ' ', 'x'.repeat(41), 'a\nb', 'a:b', '<b>', 'a@b', '-a', 'a ']) assert.ok(!isAppName(n), JSON.stringify(n));
  assert.equal(knownApp(undefined, []), 'Kartenkammer'); assert.equal(knownApp('meineapp', ['MeineApp']), 'MeineApp'); assert.equal(knownApp('Fremd', ['MeineApp']), null);
  assert.equal(letter(box, { text, mail: '', at: 0 }).subject, 'Kartenkammer: Nachricht über das Kontaktformular'); const known = letter(box, { text, mail: '', app: 'meineapp', at: 0 }, ['MeineApp']); assert.equal(known.subject, 'MeineApp: Nachricht über das Kontaktformular'); assert.equal(known.from.name, 'MeineApp');
  const odd = letter(box, { text, mail: '', app: 'Ihre Bank', at: 0 }, ['MeineApp']); assert.equal(odd.subject, 'Unbekannte App: Nachricht über das Kontaktformular'); assert.match(odd.text, /nennt sich „Ihre Bank“/); assert.doesNotMatch(odd.subject + odd.from.name, /Bank/);

  // Vom Befehl bis zum Brief: eintragen, senden, streichen
  const office = await postOffice(); const dir = fresh(); writeFileSync(path.join(dir, 'mail.json'), JSON.stringify(plug(office))); const tool = (...a) => { try { return execFileSync(process.execPath, [new URL('../verwalten.mjs', import.meta.url).pathname, ...a], { env: { ...process.env, KK_DATA: dir }, encoding: 'utf8', stdio: 'pipe' }); } catch (e) { return `FEHLER ${e.stderr}`; } };
  const k = new Kontakt({ dataDir: dir, retry: 1e8, open: (c) => createTransport({ ...mailer(c).options, port: office.port }) }); const last = async (m) => { const n = office.letters.length; await k.take(check(m)); await until(() => office.letters.length > n, 'Brief'); return office.letters.at(-1); };
  try {
    assert.match(tool('apps'), /Keine/); assert.match(tool('appdazu', 'MeineApp'), /Eingetragen: MeineApp/); assert.match(tool('appdazu', 'meineapp'), /FEHLER MeineApp steht schon/); assert.match(tool('appdazu', 'a:b'), /FEHLER Der Name/); assert.match(tool('appdazu', 'Zweite', 'App'), /Eingetragen: Zweite App/); assert.equal(tool('apps'), 'MeineApp\nZweite App\n');
    assert.match(await last({ text, app: 'MeineApp' }), /^From: MeineApp <box@example\.de>$/m); assert.match(tool('appweg', 'MeineApp'), /Gestrichen: MeineApp/); assert.match(await last({ text, app: 'MeineApp' }), /^From: Unbekannte App </m); assert.match(await last({ text }), /^From: Kartenkammer </m);
    writeFileSync(path.join(dir, 'kontakt-apps.json'), '{kaputt'); assert.match(await last({ text, app: 'Zweite App' }), /^From: Unbekannte App </m);
  } finally { await k.close(); office.close(); }
});
