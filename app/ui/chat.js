/* Chat am Tisch und in der Lobby: fertige Sätze immer, freier Text nur in privaten Runden. */
import { h } from '../dom.js';
import { tr, tx } from '../i18n.js';
import { app } from '../app.js';
import * as packs from '../packs.js';
import { toast } from './common.js';

export const allPhrases = (manifest) => [...packs.phrases, ...(manifest?.phrases || [])];

function messages(session, log, muted, redraw) {
  const you = session.backend.you?.id;
  return log.filter((m) => !muted.has(m.from.id)).slice(-60).map((m) => h('p.msg', h('b', `${m.from.id === you ? tr('Du', 'You') : m.from.name}: `), app.chatText(m, session.pack.manifest),
    m.from.id !== you && [h('button', { type: 'button', onclick: () => { muted.add(m.from.id); toast(tr(`${m.from.name} ist stummgeschaltet.`, `${m.from.name} is muted.`)); redraw(); } }, tr('stumm', 'mute')), m.text && h('button', { type: 'button', onclick: (e) => { session.backend.report(m.id); e.currentTarget.replaceWith(h('span.note', ` ${tr('gemeldet', 'reported')}`)); } }, tr('melden', 'report'))]));
}
export function chatParts(session, log, muted, redraw) {
  const free = session.lobby.freeText; const list = h('div.log', { 'aria-live': 'polite' });
  const msgs = messages(session, log, muted, redraw); if (msgs.length) list.append(...msgs); else list.append(h('p.note', free ? tr('Private Runde: Hier könnt ihr frei schreiben.', 'Private table: you can write freely here.') : tr('Offene Runde: Hier gibt es nur fertige Sätze.', 'Open table: ready-made phrases only.')));
  requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
  const quick = h('div.quick', allPhrases(session.pack.manifest).map((p) => h('button.chip.notch', { type: 'button', onclick: () => session.chat({ phrase: p.id }) }, tx(p.text))));
  const input = free && h('input.input', { maxlength: '200', placeholder: tr('Nachricht schreiben', 'Write a message'), 'aria-label': tr('Nachricht', 'Message'), autocomplete: 'off' });
  const form = free && h('form', { onsubmit: (e) => { e.preventDefault(); const text = input.value.trim(); if (text) session.chat({ text }); input.value = ''; } }, input, h('button.btn.gold', { type: 'submit' }, tr('Senden', 'Send')));
  return { list, quick, form };
}
export function chatPanel(session, log, muted, close) {
  let el; const redraw = () => { const n = chatPanel(session, log, muted, close); el.replaceWith(n); el = n; };
  const { list, quick, form } = chatParts(session, log, muted, redraw);
  el = h('section.chat', { 'aria-label': 'Chat' }, h('header', h('h2', 'Chat'), h('button.icon', { type: 'button', 'aria-label': tr('Chat schließen', 'Close chat'), onclick: close }, '✕')), list, quick, form || h('span'));
  return el;
}
