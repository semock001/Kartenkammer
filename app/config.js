/*
 * Einstellungen des Betreibers.
 *
 * server: Adresse des Spielservers.
 *   'auto'                          App und Server laufen unter derselben Adresse (npm start, Docker)
 *   'wss://karten.example.de/ws'    App z. B. auf GitHub Pages, Server woanders
 *   ''                              kein Online-Spiel
 * home: Wohin sich die App bei 'auto' verbindet, wenn sie von einem Ort ohne eigenen Server kommt.
 *   Gilt nur für die Adressen in 'at' (GitHub Pages und die Android-App dieses Projekts). Wer den Server selbst
 *   betreibt, muss hier nichts ändern. Wer das Projekt auf eigene Seiten kopiert, trägt seine Adressen ein.
 * imprint / privacy: Adressen deiner Seiten für Impressum und Datenschutz.
 *   Leer = die Vorlagen in docs/ werden verlinkt. Vor der Veröffentlichung anpassen!
 */
export const config = {
  server: 'auto',
  home: { server: 'wss://kartenkammer.chko.eu:8787/ws', at: ['semock001.github.io', 'appassets.androidplatform.net'] },
  imprint: '',
  privacy: '',
  source: 'https://github.com/semock001/Kartenkammer',
};
/**
 * Fassung und ihr Tag. Neue Funktion: mittlere Stelle, nur Korrekturen: letzte Stelle. Gleich halten mit package.json
 * und dem obersten Eintrag in CHANGELOG.md, ein Test prüft das. Die Android-App liest package.json.
 */
export const APP_VERSION = '1.2.0';
export const APP_DATE = '2027-01-02';
/** Ist Fassung a älter als b? „1.1.0-test.42“ zählt wie 1.1.0. */
export const isOlder = (a, b) => { const [x, y] = [a, b].map((v) => String(v ?? '').split('-')[0].split('.').map((n) => Number(n) || 0)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false; };
