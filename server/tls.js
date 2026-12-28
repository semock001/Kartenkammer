/*
 * HTTPS auf demselben Port. Ein Spielserver darf nicht verlangen, dass 80 und 443 frei sind: Dort läuft oft schon ein Webserver.
 * Deshalb gibt es genau einen Port. Das erste Byte einer Verbindung verrät, ob jemand verschlüsselt spricht (22) oder nicht.
 * Das Zertifikat darf später dazukommen oder erneuert werden, ohne dass der Server neu startet.
 */
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { createServer as createNet } from 'node:net';

const LOOK = 60000;         // so oft nachsehen, ob es ein neues Zertifikat gibt
const SILENT = 20000;       // wer nach dem Verbinden nichts sagt, fliegt raus
const SOON = 14 * 864e5;

/** Liest Zertifikat und Schlüssel. null: gibt es (noch) nicht. Passt etwas nicht, sagt der Fehler, was. */
export async function readCertificate(certFile, keyFile) {
  let stamp;
  try { stamp = (await Promise.all([certFile, keyFile].map(async (f) => { const s = await stat(f); return `${s.mtimeMs} ${s.size}`; }))).join(' '); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const [cert, key] = await Promise.all([readFile(certFile), readFile(keyFile)]);
  const x = new X509Certificate(cert);
  if (!x.checkPrivateKey(createPrivateKey(key))) throw new Error('Zertifikat und Schlüssel gehören nicht zusammen.');
  const names = (x.subjectAltName || x.subject || '').split(/,\s*/).map((n) => n.replace(/^(DNS|IP Address|CN)[:=]/, '')).filter(Boolean);
  return { stamp, cert, key, names, until: Date.parse(x.validTo) };
}

/**
 * Ein Server für http und https zugleich. handler und upgrade sind wie bei node:http.
 *  allowPlain   (req) => true, wenn diese Anfrage auch dann unverschlüsselt bleiben darf, wenn es ein Zertifikat gibt
 */
export function createDoor({ certFile, keyFile, handler, upgrade, allowPlain = () => false, log = () => {}, look = LOOK }) {
  let secure = null; let have = null; let complained = ''; let warned = 0;
  const plain = createHttp((req, res) => {
    if (!secure || allowPlain(req)) { handler(req, res); return; }
    const host = String(req.headers.host || ''); if (!/^[\w.:[\]-]+$/.test(host)) { res.writeHead(400, { Connection: 'close' }).end(); return; }
    res.writeHead(308, { Location: `https://${host}${req.url.startsWith('/') ? req.url : '/'}`, Connection: 'close' }).end();
  });
  plain.on('upgrade', (req, socket, head) => {
    if (!secure || allowPlain(req)) { upgrade(req, socket, head); return; }
    socket.on('error', () => socket.destroy()); socket.end('HTTP/1.1 426 Upgrade Required\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  });

  const door = createNet((socket) => {
    const drop = () => socket.destroy(); socket.on('error', drop); socket.setTimeout(SILENT, drop);
    socket.once('data', (first) => {
      socket.pause(); socket.setTimeout(0); socket.off('timeout', drop);
      const to = first[0] === 22 ? secure : plain; if (!to) { drop(); return; }
      socket.off('error', drop); socket.unshift(first); to.emit('connection', socket); process.nextTick(() => socket.resume());
    });
  });

  const check = async () => {
    try {
      const next = await readCertificate(certFile, keyFile);
      if (next && next.stamp !== have?.stamp) {
        if (secure) secure.setSecureContext({ cert: next.cert, key: next.key });
        else { secure = createHttps({ cert: next.cert, key: next.key, handshakeTimeout: SILENT }, handler); secure.on('upgrade', upgrade); secure.on('tlsClientError', (e, socket) => socket.destroy()); }
        have = next; warned = 0; log(`HTTPS ist an für ${next.names.join(', ')}, gültig bis ${new Date(next.until).toLocaleDateString('de-DE')}.`);
      }
      complained = '';
      if (have && have.until - Date.now() < SOON && Date.now() - warned > 864e5) { warned = Date.now(); log(`Achtung: Das Zertifikat ${have.until < Date.now() ? 'ist abgelaufen' : 'läuft bald ab'} (${new Date(have.until).toLocaleDateString('de-DE')}).`); }
    } catch (error) {
      const why = error.code === 'EACCES' ? `Keine Leserechte für ${error.path}.` : error.message;   // einmal sagen, nicht jede Minute
      if (why !== complained) { complained = why; log(`Das Zertifikat lässt sich nicht benutzen${have ? ', das bisherige gilt weiter' : ', der Server läuft ohne HTTPS'}: ${why}`); }
    }
  };
  const timer = setInterval(check, look); timer.unref();

  return {
    door, check, get secure() { return !!secure; }, get names() { return have?.names || []; },
    closeIdleConnections() { plain.closeIdleConnections(); secure?.closeIdleConnections(); },
    closeAllConnections() { plain.closeAllConnections(); secure?.closeAllConnections(); },
    close(done) { clearInterval(timer); door.close(done); },
  };
}
