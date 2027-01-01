/* Chat am Tisch und in der Lobby: fertige Sätze immer, freier Text nur in privaten Runden. */
import { h, fill } from '../dom.js';
import { tr, tx } from '../i18n.js';
import { app } from '../app.js';
import * as packs from '../packs.js';
import { toast, errorText } from './common.js';

export const allPhrases = (manifest) => [...packs.phrases, ...(manifest?.phrases || [])];

function messages(session, log, muted, redraw) {
  const you = session.backend.you?.id;
  return log.filter((m) => !muted.has(m.from.id)).slice(-60).map((m) => h('p.msg', h('b', `${m.from.id === you ? tr('Du', 'You') : m.from.name}: `), app.chatText(m, session.pack.manifest),
    m.from.id !== you && [h('button', { type: 'button', onclick: () => { muted.add(m.from.id); toast(tr(`${m.from.name} ist stummgeschaltet.`, `${m.from.name} is muted.`)); redraw(); } }, tr('stumm', 'mute')), m.text && h('button', { type: 'button', onclick: (e) => { session.backend.report(m.id); e.currentTarget.replaceWith(h('span.note', ` ${tr('gemeldet', 'reported')}`)); } }, tr('melden', 'report'))]));
}
/** Bausteine des Chats. refresh() füllt nur den Verlauf neu, damit Getipptes und Fokus bleiben. */
export function chatParts(session, log, muted, only = null) {
  const free = session.lobby.freeText; const list = h('div.log', { 'aria-live': 'polite' });
  const refresh = () => {
    const msgs = messages(session, log, muted, refresh);
    fill(list, msgs.length ? msgs : h('p.note', free ? tr('Private Runde: Hier könnt ihr frei schreiben.', 'Private table: you can write freely here.') : tr('Offene Runde: Hier gibt es nur fertige Sätze.', 'Open table: ready-made phrases only.')));
    requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
  };
  const send = async (data) => { try { await session.chat(data); return true; } catch (e) { toast(errorText(e), true); return false; } };
  const quick = h('div.quick', (only ? only.map((id) => packs.phrases.find((p) => p.id === id)).filter(Boolean) : allPhrases(session.pack.manifest)).map((p) => h('button.chip.notch', { type: 'button', onclick: () => send({ phrase: p.id }) }, tx(p.text))));
  const input = free && h('input.input', { maxlength: '200', placeholder: tr('Nachricht schreiben', 'Write a message'), 'aria-label': tr('Nachricht', 'Message'), autocomplete: 'off' });
  const form = free && h('form', { onsubmit: async (e) => { e.preventDefault(); const text = input.value.trim(); if (!text) return; input.value = ''; if (!await send({ text }) && !input.value) input.value = text; } }, input, h('button.btn.gold', { type: 'submit' }, tr('Senden', 'Send')));
  refresh();
  return { list, quick, form, refresh };
}
/** Chat in der Abrechnung: die Sätze, die nach einer Partie passen, und in privaten Runden ein Textfeld. */
const AFTER = ['gg', 'gut-gespielt', 'knapp', 'danke', 'revanche', 'nicht-schlecht', 'viel-glueck', 'pause', 'tschuess'];
export function endChat(session, log, muted) {
  const { list, quick, form, refresh } = chatParts(session, log, muted, AFTER); const el = h('section.end-chat', { 'aria-label': tr('Chat', 'Chat') }, list, quick, form); el.refresh = () => { refresh(); el.classList.toggle('still', !log.some((m) => !muted.has(m.from.id))); }; el.refresh(); return el;
}
export function chatPanel(session, log, muted, close) {
  const { list, quick, form, refresh } = chatParts(session, log, muted);
  const el = h('section.chat', { 'aria-label': tr('Chat', 'Chat') }, h('header', h('h2', tr('Chat', 'Chat')), h('button.icon', { type: 'button', 'aria-label': tr('Chat schließen', 'Close chat'), onclick: close }, '✕')), list, quick, form || h('span'));
  el.refresh = refresh; return el;
}
