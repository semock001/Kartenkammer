/*
 * Einstellungen des Betreibers.
 *
 * server: Adresse des Spielservers.
 *   'auto'                          App und Server laufen unter derselben Adresse (npm start, Docker)
 *   'wss://karten.example.de/ws'    App z. B. auf GitHub Pages, Server woanders
 *   ''                              kein Online-Spiel
 * imprint / privacy: Adressen deiner Seiten für Impressum und Datenschutz.
 *   Leer = die Vorlagen in docs/ werden verlinkt. Vor der Veröffentlichung anpassen!
 */
export const config = {
  server: 'auto',
  imprint: '',
  privacy: '',
  source: 'https://github.com/semock001/Kartenkammer',
};
export const APP_VERSION = '1.0.0';
