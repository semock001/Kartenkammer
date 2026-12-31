/*
 * Kontaktformular des Betreibers: POST /api/kontakt { text, mail, app }.
 *
 * Jede Nachricht liegt zuerst als Datei in <Datenordner>/kontakt/ und geht dann per E-Mail an den Betreiber.
 * Ist sie verschickt, wird die Datei gelöscht. Klemmt der Versand oder ist keiner eingerichtet, bleibt sie liegen:
 * `node server/verwalten.mjs kontakt` zeigt sie, und der Server versucht es alle paar Minuten noch einmal.
 *
 * Zugang zum Postfach: <Datenordner>/mail.json, angelegt mit `node server/verwalten.mjs mail`.
 *   { "host": "smtp.example.de", "port": 587, "user": "…", "pass": "…", "an": "…" }
 *
 * Andere Apps desselben Betreibers dürfen das Formular mitbenutzen und nennen sich in 'app'. In den Betreff kommen nur
 * Namen aus <Datenordner>/kontakt-apps.json (verwalten.mjs apps, appdazu, appweg), sonst könnte jeder ihn frei bestimmen.
 */
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createTransport } from 'nodemailer';

const RETRY = 10 * 60000;
const DAY = 864e5;
export const KEEP_DAYS = 180;
export const MAX_TEXT = 4000;
const MAX_WAITING = 500;       // mehr liegt nie herum, falls jemand das Formular missbraucht
const MAX_BODY = 24 * 1024;
const NAME = /^\d{13}-[\w-]{8}\.json$/;
const HOME = 'Kartenkammer';
export const isAppName = (text) => /^[\p{L}\p{N}](?:[\p{L}\p{N} ._+-]{0,38}[\p{L}\p{N}+])?$/u.test(text);

const clean = (text) => String(text ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
/** Genügt, um Vertipper und Unsinn abzuweisen. Ob es das Postfach gibt, weiß ohnehin nur der Mailserver. */
export const isMail = (text) => text.length <= 120 && /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\.]{2,}$/.test(text);

/** Prüft, was aus dem Netz kommt. Gibt { text, mail, app } oder { error } zurück. app fehlt bei der Kartenkammer selbst. */
export function check(input) {
  if (!input || typeof input !== 'object' || typeof input.text !== 'string' || (input.mail != null && typeof input.mail !== 'string') || (input.app != null && typeof input.app !== 'string')) return { error: 'bad' };
  const text = clean(input.text); const mail = clean(input.mail); const app = clean(input.app).replace(/\s+/g, ' ').slice(0, 40).trim();
  if (text.length < 10) return { error: 'text-short' };
  if (text.length > MAX_TEXT) return { error: 'text-long' };
  if (mail && !isMail(mail)) return { error: 'mail' };
  return { text, mail, ...(app && app !== HOME ? { app } : {}) };
}

/** Verbindung zum Postausgang. Immer verschlüsselt: 465 von Anfang an, sonst per STARTTLS, ohne geht es nicht weiter. */
export const mailer = ({ host, port = 587, user, pass, ca }) => createTransport({
  host, port, secure: port === 465, requireTLS: port !== 465, auth: { user, pass }, tls: { minVersion: 'TLSv1.2', ...(ca ? { ca } : {}) },
  connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000, disableFileAccess: true, disableUrlAccess: true,
});

/** Der Name aus der Liste, so geschrieben wie dort. null: steht nicht drin. */
export const knownApp = (app, apps) => (app ? apps.find((a) => a.toLowerCase() === app.toLowerCase()) || null : HOME);

export const letter = (config, { text, mail, app, at, meldung }, apps = []) => { const from = knownApp(app, apps); const name = from || 'Unbekannte App'; return {
  from: { name, address: config.user.includes('@') ? config.user : config.an }, to: config.an, ...(mail ? { replyTo: mail } : {}),
  subject: meldung ? `${name}: Meldung aus dem Chat` : `${name}: Nachricht über das Kontaktformular`,
  text: meldung ? `${text}\n` : `${text}\n\n-- \nGesendet am ${new Date(at).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })} Uhr.\n${mail ? `Antwort an: ${mail} (einfach auf „Antworten“ gehen)` : 'Ohne Adresse für eine Antwort.'}\n${from ? '' : `Die App nennt sich „${app}“, der Name steht nicht auf deiner Liste.\n`}`,
}; };

export class Kontakt {
  constructor({ dataDir, log = () => {}, now = Date.now, retry = RETRY, open = mailer }) {
    this.open = open; this.dir = path.join(dataDir, 'kontakt'); this.configFile = path.join(dataDir, 'mail.json'); this.appsFile = path.join(dataDir, 'kontakt-apps.json'); this.log = log; this.now = now; this.complained = '';
    this.timer = setInterval(() => { this.flush(); }, retry); this.timer.unref(); this.flush();
  }
  close() { clearInterval(this.timer); this.closed = true; return this.busy; }

  async config() {
    let text; try { text = await readFile(this.configFile, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    const c = JSON.parse(text); if (!c.host || !c.user || !c.pass || !c.an) throw new Error('mail.json ist unvollständig'); return c;
  }

  /** Namen der Apps, die mitbenutzen dürfen. Jedes Mal frisch gelesen, Änderungen gelten sofort. */
  async apps() {
    let text; try { text = await readFile(this.appsFile, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    try { const list = JSON.parse(text); return Array.isArray(list) ? list.filter((a) => typeof a === 'string' && isAppName(a)) : []; } catch { return []; }   // kaputte Liste: Nachrichten gehen trotzdem raus
  }

  async list() {
    let names; try { names = (await readdir(this.dir)).filter((n) => NAME.test(n)).sort(); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    const all = []; for (const n of names) try { all.push({ id: n.slice(0, -5), ...JSON.parse(await readFile(path.join(this.dir, n), 'utf8')) }); } catch { /* halb geschrieben oder gerade verschickt */ }
    return all;
  }
  drop(id) { return NAME.test(`${id}.json`) ? rm(path.join(this.dir, `${id}.json`), { force: true }) : null; }

  /** Eine Meldung aus dem Chat geht denselben Weg wie eine Nachricht. Ohne Postfach steht sie nur in der Datenbank. */
  async report({ text, name, id, wo, at, reason }) {
    if (!await this.config()) return null;
    return this.take({ meldung: true, text: `${wo === 'saal' ? 'Im Chat für alle' : wo === 'flüstern' ? 'Beim Flüstern' : `Am Tisch (${wo})`} wurde eine Nachricht gemeldet.\n\nVon: ${clean(name)} (Kennung ${id})\nGeschrieben: ${new Date(at).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })} Uhr\nText: ${clean(text)}\n${reason ? `Grund: ${clean(reason)}\n` : ''}\nIm Chat sperren, hier für 30 Tage:\nnode server/verwalten.mjs chatsperre ${id} 30` });
  }

  /** Nimmt eine geprüfte Nachricht an. Danach geht sie nicht mehr verloren. */
  async take({ text, mail, app, meldung }) {
    await mkdir(this.dir, { recursive: true, mode: 0o700 }); if ((await readdir(this.dir)).length >= MAX_WAITING) throw Object.assign(new Error('Zu viele ungelesene Nachrichten'), { code: 'full' });
    const at = this.now(); const id = `${String(at).padStart(13, '0')}-${randomBytes(6).toString('base64url')}`; const file = path.join(this.dir, `${id}.json`);
    await writeFile(`${file}.neu`, JSON.stringify({ at, text, mail, app, meldung }), { mode: 0o600 }); await rename(`${file}.neu`, file);
    if (!meldung) this.log('Neue Nachricht über das Kontaktformular.'); this.flush(); return id;
  }

  /** Verschickt, was noch liegt, eins nach dem anderen. Läuft schon ein Durchgang, folgt danach noch einer. */
  flush() {
    if (this.busy) { this.again = true; return this.busy; }
    this.busy = this.#run().catch((error) => this.#complain(error)).finally(() => { this.busy = null; if (this.again && !this.closed) { this.again = false; this.flush(); } });
    return this.busy;
  }
  #complain(error) {
    const why = String(error.message).split('\n')[0].slice(0, 200); if (why === this.complained) return;   // einmal sagen, nicht alle zehn Minuten
    this.complained = why; this.log(`Die Nachrichten aus dem Kontaktformular ließen sich nicht verschicken und liegen weiter hier: ${why}`);
  }
  async #run() {
    const waiting = await this.list(); for (const m of waiting) if (m.at < this.now() - KEEP_DAYS * DAY) await this.drop(m.id);
    const fresh = waiting.filter((m) => m.at >= this.now() - KEEP_DAYS * DAY); if (!fresh.length) return;
    const config = await this.config(); if (!config) { this.#complain(new Error('Es ist kein Postfach eingerichtet. Das geht mit: node server/verwalten.mjs mail')); return; }
    const apps = await this.apps(); const post = this.open(config);
    try {
      for (const m of fresh) {
        if (this.closed) return;
        try { await post.sendMail(letter(config, m, apps)); } catch (error) { if (error.code !== 'EMESSAGE') throw error; this.#complain(error); continue; }   // nur diese eine wurde abgelehnt
        await this.drop(m.id); this.complained = '';
      }
    } finally { post.close(); }
  }
}

/** Liest den Text einer Anfrage, höchstens MAX_BODY. */
async function body(req) {
  const parts = []; let size = 0;
  for await (const part of req) { size += part.length; if (size > MAX_BODY) return null; parts.push(part); }
  return Buffer.concat(parts).toString('utf8');
}

/** Behandelt POST /api/kontakt. answer(status, objekt) schreibt die Antwort. */
export async function serveKontakt(req, kontakt, answer, allow) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { answer(415, { error: 'type' }); return; }
  if (!allow(req)) { answer(429, { error: 'rate' }, { 'Retry-After': '600' }); return; }
  const text = await body(req); if (text === null) { answer(413, { error: 'text-long' }, { Connection: 'close' }); return; }
  let input; try { input = JSON.parse(text); } catch { answer(400, { error: 'bad' }); return; }
  if (input?.webseite) { answer(200, { ok: true }); return; }   // unsichtbares Feld: das füllen nur Programme aus
  const { error, ...message } = check(input); if (error) { answer(400, { error }); return; }
  try { await kontakt.take(message); } catch (e) { if (e.code === 'full') { answer(503, { error: 'full' }); return; } throw e; }
  answer(200, { ok: true });
}
