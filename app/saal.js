/*
 * Chat für alle und Flüstern, der Teil ohne Oberfläche: was angekommen ist, wer da ist, was ungelesen ist.
 * Sobald die App mit dem Spielserver verbunden ist, liest sie mit. Der eigene Name erscheint dort erst, wenn man den
 * Chat öffnet. Geflüstertes liegt nur im Speicher dieses Geräts und ist nach dem Schließen der App weg.
 */
import { Emitter } from './dom.js';
import { read, write } from './store.js';
import { fillIn, locale, tr, tx } from './i18n.js';
import * as packs from './packs.js';

const KEEP = 200;
export const blockOf = (id) => packs.blocks.flatMap((g) => g.bausteine).find((b) => b.id === id);

/** „heute, 20:30“, „morgen, 18:00“, „Fr., 19:15“ in der Zeitzone dieses Geräts */
export function whenText(ms) {
  const d = new Date(ms); const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); const away = Math.round((day(d) - day(new Date())) / 864e5); const time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  const name = Math.abs(away) < 2 ? new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(away, 'day') : d.toLocaleDateString(locale(), { weekday: 'short', ...(away > 6 || away < 0 ? { day: 'numeric', month: 'numeric' } : {}) }); return `${name}, ${time}`;
}
const gameName = (id) => { const n = packs.game(id)?.manifest.name; return n ? fillIn(n) : id; };
export const valueText = (kind, v) => (kind === 'spiel' ? gameName(v) : kind === 'zeit' ? whenText(v) : String(v));
/** Bausteine → Satz in der eingestellten Sprache. Kennt diese Fassung der App einen nicht, steht dort „…“. */
export const partsText = (parts = []) => parts.map((x) => { const [id, v] = Array.isArray(x) ? x : [x]; const b = blockOf(id); return b ? fillIn(b.text, b.luecke && valueText(b.luecke, v)) : '…'; }).join(' ');

/** Findet Bausteine zu dem, was jemand tippt: „gg“, „#gg“, „lfm“ oder ein Wort aus dem Satz */
export function searchBlocks(query, groups = packs.blocks) {
  const q = query.trim().toLowerCase().replace(/^[#/]+/, ''); if (!q) return []; const plain = (x) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); const want = plain(q);
  const rank = (b) => { const short = (b.kurz || '').split(' '); if (b.id === q || short.includes(q)) return 0; const texts = [tx(b.text), b.text.de, b.text.en].map(plain); return texts.some((t) => t.startsWith(want)) ? 1 : texts.some((t) => t.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(want))) ? 2 : short.some((s) => s && s.startsWith(q)) ? 3 : 9; };
  return groups.flatMap((g) => g.bausteine).map((b) => [rank(b), b]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0]).map(([, b]) => b);
}

export class Saal extends Emitter {
  constructor(online) {
    super(); this.online = online; this.log = []; this.people = []; this.n = 0; this.unread = 0; this.whispers = new Map(); this.view = null; this.wasOpen = false; this.stumm = new Map(Object.entries(read('stumm', {})));
    online.on('status', (s) => { if (s === 'online' && online.hall) this.join(); this.emit('change'); });
    online.on('saal', (m) => { if (this.who !== this.me) { this.who = this.me; this.whispers.clear(); }   // neues Profil, die alten Gespräche gehören nicht dazu
      this.log = m.log.filter((x) => !this.stumm.has(x.from.id)); this.#who(m); if (this.view !== 'alle') this.unread = 0; this.emit('change'); });
    online.on('saalMsg', ({ m }) => { if (this.stumm.has(m.from.id)) return; this.log.push(m); if (this.log.length > KEEP) this.log.shift(); if (this.view !== 'alle' && m.from.id !== this.me) this.unread += 1; this.emit('change', { new: 'alle' }); });
    online.on('saalLeute', (m) => { this.#who(m); this.emit('change'); });
    online.on('saalWhisper', ({ m }) => {
      const mine = m.from.id === this.me; const who = mine ? m.an : m.from; if (!mine && this.stumm.has(who.id)) return; const w = this.with(who); w.who = who; w.free = m.frei; w.list.push(m); if (w.list.length > KEEP) w.list.shift();
      if (!mine && this.view !== who.id) { w.unread += 1; if (this.view === null) this.emit('ping', m); } this.emit('change', { new: who.id });
    });
  }
  get ready() { return this.online.state === 'online' && !!this.online.hall; }
  get me() { return this.online.you?.id; }
  /** Ungelesenes: Geflüstertes zählt immer, der Chat für alle nur, wenn man ihn schon einmal offen hatte. */
  get news() { return [...this.whispers.values()].reduce((n, w) => n + w.unread, 0) + (this.wasOpen ? this.unread : 0); }
  #who(m) { this.people = m.leute; this.n = m.n; }

  join(open = this.wasOpen) { this.wasOpen = open; const data = { offen: open, stumm: [...this.stumm.keys()].slice(-300) }; this.online.wishes.set('saal.join', data); this.online.send('saal.join', data); }
  with(who) { if (!this.whispers.has(who.id)) this.whispers.set(who.id, { who, list: [], unread: 0, free: false }); return this.whispers.get(who.id); }
  /** 'alle', die Kennung einer Person oder null, wenn der Chat zu ist */
  look(view) { this.view = view; if (view === 'alle') this.unread = 0; else if (view) { const w = this.whispers.get(view); if (w) w.unread = 0; } this.emit('change'); }
  close(id) { this.whispers.delete(id); this.emit('change'); }

  say(teile, tisch = false) { return this.online.request('saal.say', { teile, ...(tisch ? { tisch: true } : {}) }); }
  whisper(an, data) { return this.online.request('saal.whisper', { an, ...data }); }
  report(id, reason) { return this.online.request('report', { chatId: id, ...(reason ? { reason } : {}) }); }
  mute(who, on = true) {
    if (on) { this.stumm.set(who.id, who.name); this.log = this.log.filter((m) => m.from.id !== who.id); this.whispers.delete(who.id); } else this.stumm.delete(who.id);
    write('stumm', Object.fromEntries([...this.stumm].slice(-300))); if (this.ready) this.online.request('saal.block', { id: who.id, on }).catch(() => {}); this.emit('change');
  }
}
/** Kurzform fürs Hinweisfenster: „Anna: Kann ich mitspielen?“ */
export const pingText = (m) => `${m.from.name}: ${m.text ?? (m.einladung ? tr('lädt dich an einen Tisch ein', 'invites you to a table') : partsText(m.teile))}`;
