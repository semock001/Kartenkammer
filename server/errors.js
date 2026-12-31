/* Fehler, die ein Spieler zu sehen bekommt: ein Code aus docs/PROTOKOLL.md und ein Satz je Sprache. */

const TEXTS = {
  'bad-request': { de: 'Diese Anfrage versteht der Server nicht.', en: 'The server does not understand this request.' },
  'name-invalid': { de: 'Bitte wähle einen anderen Namen: 2 bis 20 Zeichen, Buchstaben und Ziffern.', en: 'Please choose another name: 2 to 20 characters, letters and digits.' },
  'not-found': { de: 'Das gibt es nicht (mehr).', en: 'That does not exist (any more).' },
  full: { de: 'Der Tisch ist voll.', en: 'The table is full.' },
  'wrong-password': { de: 'Das Passwort stimmt nicht.', en: 'Wrong password.' },
  'already-playing': { de: 'Die Partie läuft schon.', en: 'The match is already running.' },
  'not-host': { de: 'Das darf nur der Gastgeber.', en: 'Only the host may do that.' },
  'not-seated': { de: 'Du sitzt an keinem Tisch.', en: 'You are not sitting at a table.' },
  illegal: { de: 'Dieser Zug ist nicht erlaubt.', en: 'That move is not allowed.' },
  stale: { de: 'Der Tisch war schneller. Schau noch einmal hin.', en: 'The table has moved on. Take another look.' },
  'phrases-only': { de: 'An öffentlichen Tischen gibt es nur fertige Sätze.', en: 'Public tables allow ready-made phrases only.' },
  silenced: { de: 'Der Betreiber hat dich im Chat gesperrt.', en: 'The operator has blocked you from the chat.' },
  closed: { de: 'Dafür ist es zu spät, die Anmeldung ist geschlossen.', en: 'It is too late for that, registration is closed.' },
  'not-open': { de: 'Das geht jetzt noch nicht.', en: 'That is not possible yet.' },
  'not-entered': { de: 'Du bist für dieses Turnier nicht angemeldet.', en: 'You are not registered for this tournament.' },
  clash: { de: 'Du bist schon für ein Turnier gemeldet, das fast zur selben Zeit beginnt.', en: 'You are already registered for a tournament that starts at almost the same time.' },
  rate: { de: 'Das war zu schnell hintereinander. Warte einen Moment.', en: 'Too many requests. Please wait a moment.' },
  server: { de: 'Auf dem Server ist etwas schiefgegangen.', en: 'Something went wrong on the server.' },
};

export class ProtocolError extends Error {
  constructor(code, text) {
    super(code);
    this.code = code;
    this.text = text || TEXTS[code];
  }
}

/** Bricht die Anfrage ab. Ohne eigenen Text gilt der Standardsatz des Codes. */
export function fail(code, de, en) {
  throw new ProtocolError(code, de ? { de, en } : undefined);
}
