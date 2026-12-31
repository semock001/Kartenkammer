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
export const APP_VERSION = '1.0.0';
