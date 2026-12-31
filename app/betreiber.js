/*
 * Wer steht hinter einer Seite? Diese Angaben füllen Impressum und Datenschutz und schalten das Kontaktformular ein.
 * Sie gelten nur unter den Adressen in 'at'. Auf jedem anderen Server erscheinen die Vorlagen aus docs/, denn dort
 * ist jemand anderes verantwortlich: Trag dann hier deine eigenen Angaben und Adressen ein.
 *
 * server     dorthin schickt das Kontaktformular seine Nachrichten (server/kontakt.js)
 * hoster     wer die App ausliefert und den Spielserver beherbergt, als ganze Sätze für den Datenschutz
 */
export const betreiber = {
  at: ['semock001.github.io', 'appassets.androidplatform.net', 'kartenkammer.chko.eu'],
  server: 'https://kartenkammer.chko.eu:8787/',
  name: 'Christian Könneker - SemoCK001',
  anschrift: ['c/o Autorenglück #66168', 'Albert-Einstein-Straße 47', '02977 Hoyerswerda'],
  mail: 'impressum@chko.eu',
  hoster: 'Die Adresse semock001.github.io liegt bei GitHub Pages, einem Dienst der GitHub Inc., USA. GitHub speichert dabei IP-Adressen, um den Dienst abzusichern, und nimmt am EU-US Data Privacy Framework teil, siehe [Datenschutz bei GitHub](https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement). Die Adresse kartenkammer.chko.eu und der Spielserver liegen bei der Hetzner Online GmbH, Deutschland. Der Server steht in Finnland.',
  postfach: 'Das Postfach liegt bei der IONOS SE, Deutschland.',
};
/** Die Angaben, wenn sie für diese Seite gelten, sonst null. */
export const operator = () => (betreiber?.at.includes(globalThis.location?.hostname) ? betreiber : null);

/**
 * Setzt die Angaben in eine Vorlage ein. Lücken sehen dort so aus: *[mail: Adresse]*
 * Ohne Betreiber bleibt der Hinweis in Klammern stehen. Abschnitte zwischen <!-- vorlage --> und <!-- /vorlage --> sind
 * nur für Vorlagen gedacht, solche zwischen <!-- kontakt --> und <!-- /kontakt --> nur für Seiten mit Kontaktformular.
 */
export function fillIn(text, who) {
  const values = who && { ...who, anschrift: [who.name, ...who.anschrift].join(', ') };
  const part = (t, name, keep) => t.replace(new RegExp(`<!-- ${name} -->\\n?([\\s\\S]*?)<!-- /${name} -->\\n?`, 'g'), keep ? '$1' : '');
  return part(part(text, 'vorlage', !who), 'kontakt', !!who).replace(/\*\[(\w+): ([^\]]+)\]\*/g, (_, key, hint) => values?.[key] ?? `[${hint}]`);
}
