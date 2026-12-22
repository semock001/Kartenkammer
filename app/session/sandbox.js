/*
 * Seite für importierte Pakete. Sie läuft in einem iframe mit sandbox="allow-scripts"
 * und damit unter einer eigenen, leeren Herkunft: kein Netz, keine Cookies, kein
 * Zugriff auf die Kartenkammer. Der SHA-256-Wert des Skripts steht in index.html
 * (Content-Security-Policy); nach Änderungen: node tools/csp.mjs
 * Der Worker ist absichtlich ein klassischer: Modul-Worker starten dort in Chrome nicht.
 */
export const SANDBOX_SCRIPT = `addEventListener('message', (e) => {
  const port = e.ports[0]; const s = e.data.sources;
  const url = (text) => text == null ? null : URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
  const w = new Worker(url(s.worker));
  w.onmessage = (m) => port.postMessage(m.data);
  w.onerror = (x) => port.postMessage({ t: 'crash', text: x.message || 'Worker' });
  port.onmessage = (m) => w.postMessage(m.data);
  const brains = {}; for (const k in s.brains) brains[k] = url(s.brains[k]);
  w.postMessage({ t: 'boot', safe: e.data.safe, manifest: e.data.manifest, runtime: url(s.runtime), game: url(s.game), ai: url(s.ai), brains });
}, { once: true });`;

export const SANDBOX_HTML = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:"><script>${SANDBOX_SCRIPT}</script>`;
