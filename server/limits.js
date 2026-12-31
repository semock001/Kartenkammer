/*
 * Ratenbegrenzung: Jeder Schlüssel (Verbindung, Spieler, Adresse) hat einen
 * Eimer mit `size` Marken, der sich mit `perMinute` wieder füllt.
 */
export const DEFAULT_LIMITS = {
  message: { size: 40, perMinute: 600 },      // je Verbindung
  messageIp: { size: 400, perMinute: 6000 },  // je Adresse (mehrere Geräte hinter einem Router)
  hello: { size: 40, perMinute: 40 },         // je Adresse
  newPlayer: { size: 20, perMinute: 2 },      // je Adresse
  profile: { size: 6, perMinute: 6 },         // je Spieler
  create: { size: 6, perMinute: 4 },          // je Spieler: Tisch eröffnen
  createIp: { size: 30, perMinute: 15 },      // je Adresse
  secret: { size: 5, perMinute: 4 },          // je Verbindung: falsches Passwort oder falscher Code
  secretIp: { size: 12, perMinute: 6 },       // je Adresse
  board: { size: 25, perMinute: 90 },         // je Verbindung
  report: { size: 5, perMinute: 0.5 },        // je Spieler
  saal: { size: 6, perMinute: 15 },           // je Spieler: Nachrichten im Chat für alle und beim Flüstern
  saalAll: { size: 40, perMinute: 180 },      // alle zusammen im Chat für alle
  tournament: { size: 10, perMinute: 10 },    // je Spieler: an-, abmelden, einchecken
  look: { size: 40, perMinute: 120 },         // je Verbindung: Turniere und Tischrunden ansehen
  circle: { size: 20, perMinute: 20 },        // je Spieler: beitreten, gehen, einstellen
  circleNew: { size: 3, perMinute: 0.2 },     // je Spieler: Tischrunde gründen
  circleNewIp: { size: 10, perMinute: 1 },    // je Adresse
  api: { size: 60, perMinute: 120 },          // je Adresse: /api/… ohne App
  contact: { size: 4, perMinute: 0.1 },       // je Adresse: Kontaktformular
  contactAll: { size: 40, perMinute: 1 },     // alle zusammen
  connectionsPerIp: 40,
  connections: 3000,
  lobbies: 1000,
};

export class Buckets {
  constructor({ size, perMinute }, now) {
    this.size = size;
    this.perMs = perMinute / 60000;
    this.now = now;
    this.map = new Map();
  }

  _level(key) {
    const b = this.map.get(key);
    return b ? Math.min(this.size, b.level + (this.now() - b.at) * this.perMs) : this.size;
  }

  /** Nimmt eine Marke. false = Grenze erreicht. Ohne Schlüssel gibt es keine Grenze. */
  take(key) {
    if (key == null) return true;
    const level = this._level(key);
    if (level < 1) return false;
    this.map.set(key, { level: level - 1, at: this.now() });
    return true;
  }

  /** Gibt eine Marke zurück, z. B. nach einem richtigen Passwort. */
  refund(key) {
    if (key != null && this.map.has(key)) this.map.set(key, { level: Math.min(this.size, this._level(key) + 1), at: this.now() });
  }

  /** Vergisst volle Eimer, damit nichts unbegrenzt wächst. */
  sweep() {
    for (const key of this.map.keys()) if (this._level(key) >= this.size) this.map.delete(key);
  }
}
