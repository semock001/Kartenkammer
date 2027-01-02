/* Impressum, Datenschutz und das Kontaktformular des Betreibers. */
import { h, fill, markdown } from '../dom.js';
import { tr } from '../i18n.js';
import { config } from '../config.js';
import { fillIn, operator } from '../betreiber.js';
import { btn, sheet, field } from './common.js';

const paper = { overflow: 'visible', fontFamily: 'var(--book)', padding: '18px 20px', background: 'var(--paper)', color: '#33211c' };

async function openDoc(file, title, more) {
  const s = sheet(title, { wide: true }); const box = h('div.blurb', { style: paper, dir: 'auto' }); s.body.append(box); if (more) s.footer(...more);
  try {
    const r = await fetch(file); if (!r.ok) throw new Error(file); const text = fillIn(new TextDecoder('utf-8').decode(await r.arrayBuffer()), operator());
    fill(box, markdown(text.replace(/^# .*$/m, '').replace(/^> ?/gm, '').replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2').replace(/`/g, ''), { links: true }));
  } catch { fill(box, h('p', tr('Dieser Text lässt sich gerade nicht laden.', 'This text cannot be loaded right now.'))); }
}
export const openPrivacy = () => (config.privacy ? open(config.privacy, '_blank', 'noopener') : openDoc('docs/DATENSCHUTZ.md', tr('Datenschutz', 'Privacy')));

export function openImprint() {
  if (config.imprint) { open(config.imprint, '_blank', 'noopener'); return; }
  const who = operator(); if (!who) { openDoc('docs/IMPRESSUM.md', tr('Impressum', 'Legal notice')); return; }
  const s = sheet(tr('Impressum', 'Legal notice'));   // Anschrift Zeile für Zeile, damit man sie so abschreiben kann
  s.body.append(h('div.blurb', { style: paper, dir: 'auto' }, h('p', 'Angaben gemäß § 5 DDG'), h('address', { style: { fontStyle: 'normal', margin: '12px 0' } }, [who.name, ...who.anschrift].map((line) => h('div', line))), h('p', 'E-Mail: ', h('a', { href: `mailto:${who.mail}` }, who.mail))));
  s.footer(btn(tr('Nachricht schreiben', 'Send a message'), openContact, 'gold'));
}

export function openContact(prefill = '') {
  const who = operator(); if (!who) { openImprint(); return; }
  const s = sheet(tr('Nachricht an den Betreiber', 'Message to the operator'));
  const text = h('textarea.input', { rows: '6', maxlength: '4000', 'aria-label': tr('Deine Nachricht', 'Your message') }); text.value = typeof prefill === 'string' ? prefill.slice(0, 4000) : '';
  const mail = h('input.input', { type: 'email', maxlength: '120', autocomplete: 'email', autocapitalize: 'off', placeholder: 'name@example.de', 'aria-label': tr('E-Mail für die Antwort', 'Email for the reply') });
  const trap = h('input', { type: 'text', name: 'webseite', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true', style: { position: 'absolute', left: '-9999px', width: '1px', height: '1px', opacity: '0' } });
  const says = h('div', { role: 'status', 'aria-live': 'polite' }); const tell = (what) => { fill(says, h('p.note.warn', what)); says.scrollIntoView({ block: 'nearest' }); };
  const byMail = () => [' ', tr('Du kannst auch direkt schreiben: ', 'You can also write directly: '), h('a', { href: `mailto:${who.mail}` }, who.mail)];
  const send = async () => {
    if (go.disabled) return;
    if (text.value.trim().length < 10) { tell(tr('Schreib bitte mindestens zehn Zeichen.', 'Please write at least ten characters.')); text.focus(); return; }
    if (mail.value.trim() && !mail.checkValidity()) { tell(tr('Diese E-Mail-Adresse sieht nicht richtig aus.', 'That email address does not look right.')); mail.focus(); return; }
    go.disabled = true; fill(says, h('p.note', tr('Wird gesendet …', 'Sending …'))); let error = 'offline';
    try {
      const r = await fetch(new URL('api/kontakt', who.server), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: text.value, mail: mail.value.trim(), ...(trap.value ? { webseite: trap.value } : {}) }), signal: AbortSignal.timeout(15000) });
      const m = await r.json().catch(() => ({})); error = r.ok && m.ok ? '' : m.error || 'offline';
    } catch { /* kein Netz oder Server aus */ }
    go.disabled = false;
    if (!error) { fill(s.body, h('p', tr('Deine Nachricht ist angekommen. Danke!', 'Your message has arrived. Thank you!')), h('p.note', mail.value.trim() ? tr(`Die Antwort kommt an ${mail.value.trim()}.`, `The reply will go to ${mail.value.trim()}.`) : tr('Du hast keine E-Mail-Adresse angegeben, deshalb bekommst du keine Antwort.', 'You did not give an email address, so you will not get a reply.'))); s.footer(btn(tr('Fertig', 'Done'), () => s.close(), 'gold')); return; }
    tell([{ mail: tr('Diese E-Mail-Adresse sieht nicht richtig aus.', 'That email address does not look right.'), rate: tr('Gerade kamen zu viele Nachrichten. Versuch es in zehn Minuten noch einmal.', 'Too many messages just now. Try again in ten minutes.') }[error] || tr('Die Nachricht ließ sich nicht senden, dein Text ist noch da.', 'The message could not be sent, your text is still here.'), ...byMail()]);
  };
  const go = btn(tr('Senden', 'Send'), send, 'gold');
  s.body.append(field(tr('Deine Nachricht', 'Your message'), text), field(tr('E-Mail für die Antwort (freiwillig)', 'Email for the reply (optional)'), mail), trap,
    h('p.note', tr('Beides geht per E-Mail an den Betreiber und dient nur der Antwort. Mehr unter ', 'Both are emailed to the operator and used only to reply. More under '), h('button.link', { type: 'button', onclick: openPrivacy }, tr('Datenschutz', 'Privacy')), '.'), says);
  s.footer(btn(tr('Abbrechen', 'Cancel'), () => s.close(), 'muted'), go); text.focus({ preventScroll: true });
}
