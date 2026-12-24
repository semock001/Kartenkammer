/*
 * Zufall, Prüfsummen und Passwörter nur mit Web Crypto. Damit laufen hub.js und
 * match.js unverändert auf dem Server und auf dem Handy eines Gastgebers (app/lokal/).
 */
const { crypto } = globalThis;

export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

/** Ganze Zahl von 0 bis n - 1, alle gleich wahrscheinlich. */
export function randomInt(n) {
  const limit = 2 ** 32 - (2 ** 32 % n);
  const one = new Uint32Array(1);
  do crypto.getRandomValues(one); while (one[0] >= limit);
  return one[0] % n;
}

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** Zufälliger Text aus Buchstaben, Ziffern, - und _ mit n Byte Zufall. */
export const randomText = (n) => base64url(randomBytes(n));
export const randomUUID = () => crypto.randomUUID();

const utf8 = (text) => new TextEncoder().encode(text);
export async function sha256(text) {
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(text)));
  return Array.from(sum, (b) => b.toString(16).padStart(2, '0')).join('');
}

/* Tischpasswörter leben nur im Arbeitsspeicher, solange der Tisch steht. */
const ROUNDS = 200000;
export async function hashPassword(password, salt = randomBytes(16)) {
  const key = await crypto.subtle.importKey('raw', utf8(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  return { salt, hash: new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, key, 256)) };
}
/** Vergleicht immer alle Bytes, damit die Dauer nichts verrät. */
export async function samePassword(password, { salt, hash }) {
  const other = (await hashPassword(password, salt)).hash;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash[i] ^ other[i];
  return diff === 0;
}
