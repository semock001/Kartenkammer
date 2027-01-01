/*
 * Der Spieltisch. Zeichnet jede Ansicht, die ein Spiel nach docs/PAKETFORMAT.md
 * liefert, und schickt nur Aktions-IDs zurück. Kennt keine Spielregeln.
 */
import { h, fill, add } from '../dom.js';
import { tr, tx, num, signed } from '../i18n.js';
import { textScale, settings, setSetting, stats, purse, events as storeEvents } from '../store.js';
import { play, buzz, hasSound } from '../audio.js';
import { theme } from '../backdrop.js';
import * as packs from '../packs.js';
import { deviations, seatNames } from '../../core/runtime.js';
import { layer } from '../nav.js';
import { btn, suitIcon, suitText, deckWords, sheet, confirmSheet, toast, currency, closeSheets, errorText, paceField, helpField, helpName, ruleList, ruleWord } from './common.js';
import { openRules } from './book.js';
import { openSettings } from './settings.js';
import { chatPanel, endChat } from './chat.js';
import { openSaal } from './saal.js';
import { hostLeaves } from './nearby.js';
import { teacher, lessonEnd, leaveLesson } from './lessons.js';
import { award } from '../erfolge.js';
import { newsLines } from './erfolge.js';
import { task as dayTask, finish as finishDay, finishExtra, reached } from '../tag.js';
import { dayLine, extraLine, goalNote, share } from './tag.js';
import { bidBox, logBoard, showLog } from './raster.js';
import { betFields, betRows, beadRow } from './felder.js';
import { PegBoard } from './track.js';
import { corner, layoutTableau, runOf, showAims, hideAims, dropAction, dropZone, cheer, zoneName } from './tableau.js';

const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
const clamp = (a, x, b) => Math.max(a, Math.min(b, x));
/** Augen dürfen auch halbe sein (Tarot): 4.5 steht je nach Sprache als „4,5“ da. */
const halves = (n) => (typeof n === 'number' && !Number.isInteger(n) ? num(n) : String(n));

export class TableView {
  constructor(app, session) {
    this.app = app; this.session = session; this.game = session.pack; this.manifest = session.pack.manifest; packs.forGame(this.manifest);
    this.cards = new Map(); this.byCard = new Map(); this.view = null; this.selected = null; this.tipCard = null; this.timers = new Set(); this.quiet = 0; this.recorded = false; this.muted = app.muted; this.names = [];
    this.#build(); this.speed();
    this.off = [
      session.on('game', (m) => this.update(m)),
      session.on('hint', (m) => this.showHint(m)),
      session.on('error', (e) => this.problem(e)),
      session.on('stuck', () => toast(tr('Ein Gegner hat sich verrechnet. Eine andere KI springt ein.', 'An opponent got stuck. Another AI takes over.'))),
      session.on('match', (m) => { this.match = m; if (this.verdict) this.showVerdict(true); }),
      session.on('lobby', () => this.lobbyChanged()),
      session.on('left', (m) => { this.exit(false); toast(m.reason === 'gone' && !this.session.backend.nearby ? tr('Der Server wurde neu gestartet. Diese Partie gibt es leider nicht mehr.', 'The server was restarted. Unfortunately this game no longer exists.') : m.reason === 'kicked' ? tr('Der Gastgeber hat dich aus der Runde genommen.', 'The host removed you from the table.') : tr('Die Runde wurde geschlossen.', 'The table was closed.')); }),
      session.on('chat', (m) => this.gotChat(m)),
      session.on('status', () => this.banner()),
      storeEvents.on('settings', (k) => { if (['cards', 'lang', 'coins', 'hints', 'back', 'text'].includes(k)) this.restyle(); if (k === 'table') this.cloth(); if (k === 'pace') { this.speed(); session.setPace(settings.pace); } }),
    ];
    this.ro = new ResizeObserver(() => { const shape = `${this.felt.clientWidth > this.felt.clientHeight * 1.05}${Math.round(this.felt.clientHeight / 40)}`; if (this.press?.drag) this.cancel(); if (this.view && this.shape && shape !== this.shape) { this.drawInfo(); this.drawDock(this.tipNote); } this.shape = shape; this.layout(); }); this.ro.observe(this.felt);
    this.keys = (e) => this.onKey(e); addEventListener('keydown', this.keys);
    this.clock = setInterval(() => this.tick(), 500);
    this.cloth();
    this.offBack = layer(() => { if (this.verdict?.isConnected && (this.view?.table.over || this.lesson)) this.toShelf(); else this.menu(); });
  }

  /** Text eines Spiels: Namen statt {s2}, Farbnamen passend zum Kartenset. */
  text(t) { return seatNames(deckWords(tx(t)), (i) => (i === this.me ? tr('Du', 'You') : this.seat(i).name)); }

  /** Bleibender Hinweis: keine Verbindung, oder die KI spielt gerade für dich. */
  banner() {
    if (this.session.kind !== 'remote') return; const lost = this.session.backend.state !== 'online'; const mine = this.session.lobby.seats[this.me]; const away = !lost && mine?.away && !this.view?.table.over;
    const kind = lost ? 'lost' : away ? 'away' : ''; if (kind === this.bannerKind) return; this.bannerKind = kind; this.bannerEl?.remove(); this.bannerEl = null; if (!kind) return;
    this.bannerEl = h(`div.t-banner${lost ? '.lost' : ''}`, { role: 'status' }, h('span', lost ? tr('Keine Verbindung. Ich versuche es weiter …', 'No connection. Still trying …') : tr('Die KI spielt gerade für dich.', 'The AI is playing for you.')), away && btn(tr('Ich bin wieder da', 'I am back'), () => this.session.back(), 'gold small'));
    this.el.append(this.bannerEl);
  }

  /** Wer gibt? Ein Spiel kann das mit view.dealer selbst sagen (null: Schild weglassen). */
  dealer() { const d = this.view.dealer; return d === undefined ? this.view.table.dealer : d; }

  /** Kartenflug und Einblendungen folgen dem Spieltempo, aber gedämpft: Sonst wirkt langsam zäh und schnell hektisch. */
  speed() { this.el.style.setProperty('--pace', String(+(settings.pace ** 0.7).toFixed(2))); }
  /** Farbe des Tischs: die Trumpffarbe, wenn es eine gibt, sonst das gewählte Tischtuch. */
  cloth() { theme((this.view?.facts || []).find((f) => f.icon)?.icon || settings.table); }
  later(fn, ms) { const id = setTimeout(() => { this.timers.delete(id); if (this.el.isConnected) fn(); }, ms); this.timers.add(id); return id; }

  /* ------------------------------------------------------------ Aufbau */
  #build() {
    this.sub = h('span.sub'); this.info = h('div.t-info'); this.felt = h('div.felt'); this.layer = h('div.layer');
    this.plates = new Map(); this.dock = h('div.dock'); this.live = h('div.sr', { 'aria-live': 'polite' });
    this.chatBadge = h('span.badge', { hidden: true }, '0');
    const iconBtn = (label, sign, fn, cls = 'muted') => btn(sign, fn, cls, { 'aria-label': label, title: label });
    this.lastBtn = iconBtn(tr('Letzter Stich', 'Last trick'), tr('Stich', 'Trick'), () => this.showLast()); this.lastBtn.hidden = true;
    this.hintBtn = iconBtn(tr('Tipp', 'Hint'), tr('Tipp', 'Hint'), () => { this.hintBtn.disabled = true; this.session.hint(); }, 'green'); this.hintBtn.hidden = !this.session.can.hint;
    this.chatBtn = iconBtn(tr('Chat öffnen', 'Open chat'), tr('Chat', 'Chat'), () => this.toggleChat()); this.chatBtn.hidden = !this.session.can.chat; this.chatBtn.append(this.chatBadge);
    this.el = h('main.table', h('header.t-bar', iconBtn(tr('Menü', 'Menu'), '☰', () => this.menu()), h('div.names.grow', h('h1', tx(this.manifest.name)), this.sub), this.lastBtn, this.hintBtn, this.chatBtn), this.info, this.felt, this.live);
    add(this.felt, [this.layer, this.dock]);
    this.felt.addEventListener('pointerdown', (e) => this.down(e)); this.felt.addEventListener('pointermove', (e) => this.move(e)); this.felt.addEventListener('pointerup', (e) => this.up(e)); this.felt.addEventListener('pointercancel', () => this.cancel());
    this.felt.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  seat(i) {
    const s = this.session.seats[i] || { kind: 'open' };
    if (s.kind === 'human') {
      const me = i === this.me;
      return { ...s, me, name: me ? tr('Du', 'You') : s.name, url: packs.avatarUrl(me && this.session.kind === 'local' ? settings.avatar : s.avatar) };
    }
    const c = packs.character(s.key || s.character);
    return { ...s, me: false, name: c?.short ? tx(c.short) : s.name || tx(c?.name), url: c?.url, lines: c?.lines || {} };
  }

  /* ------------------------------------------------------------ Aktualisieren */
  update(m) {
    const first = !this.view; const before = this.view;
    this.me = Math.max(0, m.seat); this.view = m.view; this.legal = m.legal || []; this.deadline = m.deadline || null; this.span = m.span || 45000; this.pending = false; this.selected = null; if (!this.legal.some((a) => a.id === this.tipCard) || before?.phase !== this.view.phase) this.tipCard = this.tipNote = null;
    this.shownAt = Date.now(); this.timed = !!this.view.facts?.some((f) => f.clock);
    const said = this.lesson?.note; this.lesson = m.lesson || null; this.wanted = new Set(this.lesson?.expect || []); this.pointed = new Set((this.lesson?.mark || []).flatMap((x) => [x, `${x}.0`])); if (this.lesson?.note && this.lesson.note !== said) play('error');
    if (this.lesson && this.lesson.kind !== 'end' && this.verdict) { this.verdict.remove(); this.verdict = null; }
    const v = this.view; this.choice = null; this.handOf = v.zones.find((z) => z.open && z.cards.some((c) => this.legal.some((a) => a.card === c.id)))?.owner ?? null;   // die offene Hand, für die gerade gespielt wird (Dummy)
    const newRound = !before || before.table.round !== v.table.round || (!!before.result && !v.result);
    if (newRound && before?.table.over) { this.recorded = false; this.match = null; this.record = false; }   // Revanche am selben Tisch
    this.plain = !!v.table.help && v.table.help.mode !== 'aktiv'; if (this.plain) this.tipCard = this.tipNote = null; this.felt.classList.toggle('nohelp', this.plain); this.trials = new Map((v.tries || []).filter((a) => a.id[0] === '?').map((a) => [a.card, a]));   // ohne Spielhilfe sieht Erlaubtes und Unerlaubtes gleich aus
    this.legal = this.legal.filter((a) => !(this.plain ? a.assist : a.plain));
    if (this.lesson && (v.board || this.lesson.kind !== 'free')) this.legal = this.legal.filter((a) => !a.confirm || this.wanted.has(a.id));   // Aufgeben und Neu geben gehören nicht in eine Übung
    this.byCard = new Map(); for (const a of this.legal) if (a.card) { if (!this.byCard.has(a.card)) this.byCard.set(a.card, []); this.byCard.get(a.card).push(a); }
    this.myTurn = v.turns.includes(this.me) && this.legal.length > 0;
    if (newRound && !v.result) { this.verdict?.remove(); this.verdict = null; this.lastCount = null; }
    if (newRound) for (const c of this.cards.values()) { c.el.remove(); } if (newRound) this.cards.clear();
    const round = v.table.goal ? tr(`Runde ${v.table.round}, bis ${v.table.goal} Punkte`, `Round ${v.table.round}, to ${v.table.goal} points`) : v.table.rounds > 1 ? tr(`Runde ${v.table.round} von ${v.table.rounds}`, `Round ${v.table.round} of ${v.table.rounds}`) : '';
    const main = (this.manifest.options || []).filter((o) => o.main).map((o) => tx(o.choices.find((c) => c.value === v.table.options[o.id])?.label || '')).filter((x) => x && !tx(this.manifest.name).includes(x));   // „Jass (Schieber)“ braucht darunter nicht noch einmal „Schieber“
    this.el.classList.toggle('learning', !!this.lesson && !v.board); if (this.lesson && this.savedAt !== `${this.lesson.at}${this.lesson.kind}`) { this.savedAt = `${this.lesson.at}${this.lesson.kind}`; leaveLesson(this); }   // jederzeit weg und später genau hier weiter
    this.sub.textContent = this.lesson ? this.text(this.session.lesson.name) : [this.session.daily && tr('Tagesaufgabe', 'Daily challenge'), ...main, v.round ? this.text(v.round) : round].filter(Boolean).join(', ').replace(/^\p{Ll}/u, (c) => c.toUpperCase());
    this.lastBtn.hidden = !v.lastTrick || !!v.lastTrick.quiet;
    this.hintBtn.disabled = !this.myTurn; this.hintBtn.hidden = !this.session.can.hint || this.plain || (!!this.lesson && this.lesson.kind !== 'free');
    this.redeal = (m.events || []).some((e) => e.type === 'deal');
    this.drawInfo(before); this.drawPlates(); this.drawDock(this.tipNote); this.layout(newRound);
    for (const e of m.events || []) this.event(e);
    if (this.myTurn && !v.live && !(before && before.turns.includes(this.me) && this.wasLegal)) { play('turn'); buzz(12); }
    this.wasLegal = this.legal.length > 0;
    if (this.fast && (!v.idle || v.result || (v.idle === 'turn' && this.legal.length))) { this.fast = false; this.session.setPace(settings.pace); }
    if (this.strokes) { if (this.myTurn) this.nextStroke(); else this.strokes = null; }
    if (this.goal) { const g = this.goal; this.goal = null; const a = Date.now() - g.at < 1500 && this.myTurn && this.aim(g); if (a) this.later(() => this.act(a), 120); }
    if (this.wish) { const w = this.wish; const a = v.live && Date.now() - w.at < 700 && this.byCard.get(w.id)?.[0]; if (a) { this.wish = null; this.later(() => this.act(a), 0); } else if (!v.live || Date.now() - w.at >= 700) this.wish = null; }
    this.cloth();
    if (first && !v.result && !(v.table.moves > 0)) this.later(() => this.quip('start', null, 1), 900);
    if (first && this.session.kind !== 'local') { const odd = deviations(this.manifest, v.table.options); const { help } = this.session.lobby; const list = [...(help && help !== 'frei' ? [tr(`Spielhilfe ${helpName(help)}`, `game help ${helpName(help)}`)] : []), ...odd.map(ruleWord)]; if (list.length) toast(tr(`An diesem Tisch gilt: ${list.join(', ')}`, `At this table: ${list.join(', ')}`)); }   // am Online-Tisch soll niemand von Hausregeln überrascht werden
    if (this.lesson) { if (this.lesson.kind === 'end' && !this.verdict) { this.verdict = h('div'); this.later(() => lessonEnd(this), v.board && v.result?.winners?.length && settings.motion ? 3900 : 500); } if (this.keyboard && this.lesson.kind === 'say') this.later(() => this.el.querySelector('.teacher .onward')?.focus({ preventScroll: true }), 60); } else if (v.result && !this.verdict) { this.verdict = h('div'); const at = this.view; this.later(() => { if (this.view === at || this.view.result) this.showVerdict(); }, before && !before.result ? (v.board && v.result.winners?.length && settings.motion ? 3900 : ((m.events || []).some((e) => e.type === 'say') ? 1700 : 700) * clamp(0.4, settings.pace, 2)) : 0); }   // erst lesen lassen, was gesagt wurde
    this.announce(before); this.banner();
  }

  /** Für Screenreader: was die anderen gespielt haben, dann was zu tun ist. */
  announce(before) {
    const old = new Set((before?.zones || []).flatMap((z) => (z.kind === 'trick' ? z.cards.map((c) => c.id) : [])));
    const said = this.view.zones.filter((z) => z.kind === 'trick').flatMap((z) => z.cards).filter((c) => c.face && c.by != null && c.by !== this.me && !old.has(c.id)).map((c) => tr(`${this.seat(c.by).name} spielt ${packs.cardLabel(c.id)}.`, `${this.seat(c.by).name} plays ${packs.cardLabel(c.id)}.`));
    this.live.textContent = [...said, ...(this.lesson ? [] : [this.promptText()])].join(' ');
  }

  drawInfo(before) {
    const v = this.view; const parts = [];
    if (v.score) {
      const s = v.score; const old = before?.score;
      const cell = (value, label, cls, changed) => h(`span.cell${cls}${changed ? '.bump' : ''}`, label && h('small', tx(label)), String(value));
      parts.push(h('div.scorebox', { role: 'group', 'aria-label': tr('Spielwert', 'Game value') }, cell(s.left, s.leftLabel, '.l', old && old.left !== s.left), h('span.op', s.op || '×'), cell(s.right, s.rightLabel, '.r', old && old.right !== s.right), s.total != null && h(`span.sum${old && old.total !== s.total ? '.bump' : ''}`, String(s.total))));
      if (old && old.total !== s.total) play('count', s.right);
    }
    const odd = deviations(this.manifest, v.table.options).filter((d) => !d.main);      // abweichende Regeln sind immer zu sehen, ein Tipp zeigt sie genau
    const rules = odd.length > 0 && !this.lesson && h('button.fact.rules', { type: 'button', 'aria-label': tr('Abweichende Regeln zeigen', 'Show special rules'), onclick: () => this.showRules() }, h('span', tr('Regeln', 'Rules')), h('span', { style: { color: '#fff' } }, odd.length === 1 && ruleWord(odd[0]).length < 22 ? ruleWord(odd[0]) : tr(`${odd.length} geändert`, `${odd.length} changed`)));
    if (v.facts?.length || rules) parts.push(h(`div.t-facts${v.facts?.length > 4 && v.facts.slice(1).every((f) => `${tx(f.label)}${tx(f.value)}`.length < 12) ? '.pairs' : ''}`, (this.lesson?.cover ? [] : v.facts || []).filter((f) => !f.assist || !this.plain).map((f) => h(f.log && v.log?.cells.length ? 'button.fact.more' : 'span.fact', f.log && v.log?.cells.length ? { type: 'button', onclick: () => showLog(this) } : {}, h('span', this.text(f.label)), h(`span.row${f.clock ? '.t-clock' : ''}`, { style: { gap: '6px', color: '#fff' } }, f.clock ? this.clockText() : f.icon && suitIcon(f.icon), f.seat != null ? (f.seat === this.me ? tr('Du', 'You') : this.seat(f.seat).name)   : f.icon ? suitText(f.value, f.icon) : this.text(f.value)))), rules));
    if (v.meters?.length) parts.push(h('div.meters', v.meters.map((m) => h(`div.meter${m.seat === this.me || m.mine ? '.mine' : ''}`, h('span', m.seat != null ? this.seat(m.seat).name : this.text(m.label)), h('b', halves(m.value)), h('div.track', h('i', { style: { width: `${clamp(0, m.value / (m.max || 1), 1) * 100}%` } }), m.goal && h('u', { style: { left: `${m.goal / m.max * 100}%` } }))))));
    if (v.beads) { this.info.hidden = false; parts.push(beadRow(this)); }
    if (v.track) parts.unshift(this.pegboard(v.track));
    if (this.lesson && this.aside() && this.lesson.kind !== 'end') parts.unshift(teacher(this)); else if ((this.lowBoard() || this.boxAside()) && this.coachText()) parts.push(this.coach());   // flaches Querformat: neben dem Brett ist kein Platz, hier schon
    fill(this.info, parts); this.info.hidden = !parts.length;
  }

  /** Punktebrett mit Stiften (view.track): am Handy über dem Tisch, im Breitformat in der Seitenspalte. */
  pegboard(track) {
    this.info.hidden = false; const css = getComputedStyle(this.info); const width = Math.max(120, Math.floor(this.info.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight))); const side = width < innerWidth * 0.6;
    const height = side ? innerHeight * (this.lesson && this.aside() ? 0.22 : 0.36) : clamp(44, innerHeight * 0.11, 120); this.pegs ||= new PegBoard();
    return this.pegs.update(track, { name: (p) => (p.label ? this.text(p.label) : this.seat(p.seat).name), width, height: Math.round(height), motion: settings.motion, pace: clamp(0.3, settings.pace ** 0.7, 1.6) });
  }

  /** Handy im Querformat: niedrig und breit. */
  flat() { return this.felt.clientWidth > this.felt.clientHeight * 1.05 && this.felt.clientHeight < 430; }
  /** Im Tutorial steht die Sprechtafel links, wenn unten kein Platz ist: Handy quer oder Patience im Breitformat. */
  aside() { return this.flat() || (!!this.view.board && this.felt.clientWidth > this.felt.clientHeight * 1.05); }
  lowBoard() { return (!!this.view.board || !this.view.zones.some((z) => z.kind === 'trick')) && this.felt.clientWidth > this.felt.clientHeight * 1.05 && this.felt.clientHeight < 430; }
  /** Bietkasten im Breitformat: Die Hilfe steht links, über dem Raster ist Platz für den Verlauf. */
  boxAside() { return !!this.view.box && !this.view.result && this.felt.clientWidth > this.felt.clientHeight * 1.05; }
  /** Einsteigerhilfe, bei anderen Kartenbildern mit einem Satz, was als rot und schwarz zählt. */
  coachText() {
    const v = this.view; if (!settings.hints || v.result || this.plain || (this.lesson && this.lesson.kind !== 'free')) return '';
    const odd = v.board?.colors && v.table.moves < 12 && (packs.suitRename() || packs.currentCards().manifest.colors);
    return [v.tip && this.text(v.tip), odd && this.text({ de: 'Als rot zählen Herz und Karo, als schwarz Kreuz und Pik.', en: 'Hearts and diamonds count as red, clubs and spades as black.' })].filter(Boolean).join(' ');
  }
  coach() { return h('div.coach', h('span', this.coachText()), h('button', { type: 'button', 'aria-label': tr('Hilfe ausblenden', 'Hide help'), onclick: () => { setSetting('hints', false); this.drawInfo(); this.drawDock(this.tipNote); toast(tr('Einsteigerhilfe ausgeblendet. In den Einstellungen kannst du sie wieder einschalten.', 'Beginner help hidden. You can turn it on again in the settings.')); } }, '✕')); }
  drawPlates() {
    const n = this.view.table.players;
    for (let i = 0; i < n; i++) {
      if (i === this.me) continue;
      let p = this.plates.get(i); if (!p) { p = h('div.plate-p.notch'); this.plates.set(i, p); this.felt.append(p); }
      this.fillPlate(p, i);
    }
  }
  badge(b) { return h(`span.tag.${b.tone || 'muted'}`, b.icon && suitIcon(b.icon), this.text(b.text)); }
  fillPlate(p, i) {
    const s = this.seat(i); const d = this.view.seats[i] || {}; const active = this.view.turns.includes(i) || !!d.on;
    p.classList.toggle('active', active); p.classList.toggle('point', !!this.lesson && this.pointed.has(`sitz${i}`)); p.classList.toggle('away', s.kind === 'human' && s.online === false);
    const meta = [];
    if (s.kind === 'human' && s.away) meta.push(h('span.tag.blue', tr('KI spielt', 'AI plays'))); else if (s.kind === 'human' && s.online === false) meta.push(h('span.tag.red', tr('nicht verbunden', 'offline')));
    if (i === this.dealer()) meta.push(h('span.tag.muted', tr('Geber', 'Dealer')));
    for (const b of d.badges || []) meta.push(this.badge(b));
    const fails = this.failText(i); if (fails) meta.push(h('span.tag.red', fails));
    if (d.coins != null) meta.push(this.coins(d.coins));
    if (!d.badges?.length && !fails && d.coins == null && d.tricks != null) meta.push(h('span', tr(`${d.tricks} ${d.tricks === 1 ? 'Stich' : 'Stiche'}`, `${d.tricks} ${d.tricks === 1 ? 'trick' : 'tricks'}`)));
    fill(p, h('img.portrait', { src: s.url, alt: '' }), h('span.who', h('span.name', s.name), h('span.meta', meta)), active && this.deadline && h('i.clock'), this.view.zones.some((z) => z.owner === i && z.kind !== 'tray' && z.cards.some((c) => c.face)) ? null : h('b.many', String(d.cards || '')));
  }

  drawDock(note) {
    const v = this.view; const top = []; const low0 = this.felt.clientWidth > this.felt.clientHeight * 1.05 && this.felt.clientHeight < 430;   // flaches Querformat
    const groups = new Map();
    const enough = this.lesson?.kind === 'free' && v.board && !v.result ? [{ id: '#genug', label: tr('Genug geübt', 'Enough practice'), quiet: true, tone: 'muted', local: () => { this.lesson.kind = 'end'; this.verdict = h('div'); lessonEnd(this); } }] : [];   // eine Patience zu Ende zu spielen dauert lange
    for (const a of [...this.legal, ...enough, ...(v.tries || []).filter((x) => x.id[0] === '!')]) if (!a.cell && !a.field && ((!a.card && !a.zone) || (a.label && !a.hidden) || (!v.board && this.selected === a.card && this.byCard.get(a.card).length > 1))) { const g = a.group ? this.text(a.group) : ''; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(a); }
    if (groups.size && !v.result) {
      // Nebenaktionen kleiner: im Breitformat am Rand, am Handy in derselben Zeile
      const wide = this.felt.clientWidth > this.felt.clientHeight * 1.05; const low = wide && this.felt.clientHeight < 430;
      const all = [...groups.values()].flat(); const many = all.filter((a) => !a.scale).length + (all.some((a) => a.scale) ? 1 : 0); const side = all.every((a) => a.quiet) || (low && many < 5);
      const box = h(`div.acts${side ? '.side' : ''}`); const edge = !side && wide ? h('div.acts.side') : null;
      for (const [g, list] of groups) {
        if (list.some((a) => a.order != null)) list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));   // z. B. ein gesperrter Wert an seinem gewohnten Platz
        const row = h('div.set', g && h('span.group', h('span', g))); box.append(row);   // im flachen Querformat eine Zeile je Gruppe
        for (const id of new Set(list.map((a) => a.scale).filter(Boolean))) row.append(this.slider(id, list.filter((a) => a.scale === id)));
        for (const a of list.filter((x) => !x.scale)) (a.quiet && edge || row).append(this.actBtn(a, [a.icon && suitIcon(a.icon), a.coin && h('img.jeton', { src: this.coinUrl(a.coin), alt: '' }), a.label ? (a.icon ? suitText(a.label, a.icon) : this.text(a.label)) : tr('Hierhin', 'Here')], `${this.lesson?.kind === 'do' && !a.icon ? (this.wanted.has(a.id) ? 'gold' : 'muted') : a.tone || (a.icon ? 'paper' : 'blue')}${a.selected || this.choice === a.id ? ' on' : ''}${this.tipCard === a.id ? ' on' : ''}${this.lesson && this.wanted.has(a.id) ? ' want' : ''}${a.quiet && !side && !edge ? ' q' : ''}${a.big ? ' huge' : ''}`, a.selected !== undefined ? { 'aria-pressed': String(!!a.selected) } : { 'data-id': a.id }));
      }
      if (edge?.children.length) top.push(edge);
      top.push(box);
    }
    if (v.idle && !v.result && this.session.kind === 'local' && !this.fast && !this.lesson) { const skip = [btn(tr('Vorspulen', 'Fast forward'), () => { this.fast = true; this.session.setPace(settings.pace * 0.25); this.drawDock(); }, 'muted'), v.idle === 'over' && btn(tr('Zur Abrechnung', 'To the final score'), () => { this.fast = true; this.session.setPace(0); this.drawDock(`${tr('Die anderen spielen zu Ende', 'The others play it out')} …`); }, 'muted')]; const side = top.find((x) => x.classList.contains('side')); if (side) add(side, skip); else top.push(h(`div.acts${low0 ? '.side' : ''}`, skip)); }
    const mine = this.view.seats[this.me] || {}; const badges = [];
    if (mine.coins != null) badges.push(this.coins(mine.coins)); if (mine.bet) badges.push(this.bet(mine.bet));
    if (this.me === this.dealer()) badges.push(h('span.tag.muted', tr('Geber', 'Dealer')));
    for (const b of mine.badges || []) badges.push(this.badge(b));
    const fails = this.plain && this.failText(this.me); if (fails) badges.push(h('span.tag.red', fails));
    const flatish = this.flat(); const small = this.felt.clientWidth <= this.felt.clientHeight * 1.05 && this.felt.clientHeight < 560; const quiet = small && groups.size > 0 && top.length === 1 && top[0].classList.contains('side') && !v.board;   // kleines Handy: Abzeichen neben den Nebenknopf, damit der Stich frei bleibt
    const facing = flatish && v.zones.some((z) => z.open);   // flaches Querformat mit offenem Blatt: kein Platz für eigene Abzeichen
    if (badges.length && quiet) top[0].prepend(...badges); else if (badges.length && !facing && !(this.lesson && (small || flatish))) top.push(h('div.row', { style: { gap: '5px', flexWrap: 'wrap', justifyContent: 'center' } }, badges));
    this.promptEl = h(`div.prompt.notch${this.myTurn ? '.mine' : '.wait'}`, note || this.promptText()); const guided = this.lesson && this.lesson.kind !== 'end'; if (!guided || this.lesson.kind === 'free') top.push(this.promptEl); if (guided && !this.aside()) top.push(this.teachEl = teacher(this, this.lesson.kind === 'free' ? null : note));
    const flat = this.felt.clientWidth > this.felt.clientHeight * 1.05 && this.felt.clientHeight < 430;
    const long = flat && (this.coachText() || '').length * 5.9 * Math.min(textScale(), 1.15) + 60 > this.felt.clientWidth;   // flach nur, was in eine Zeile passt, sonst liegt die Hilfe über dem Stich
    const coach = this.coachText() && !long && !this.boxAside() && !facing && !(flat && (groups.size || this.lowBoard())) && !(note && note === this.tipNote) && !(small && ([...groups.values()].flat().length > 1 || quiet)) && this.felt.clientHeight > (this.felt.clientWidth > this.felt.clientHeight ? 330 : v.zones.some((z) => z.band) ? 620 : 470);
    if (coach && !(small && v.pot != null && groups.size)) top.push(this.coach());
    if (this.myTurn && this.deadline) this.promptEl.append(h('i.clock', { style: { display: 'block', height: '4px', background: '#7c3f16', margin: '4px 0 0' } }));
    const box = bidBox(this); if (box) { const acts = top.filter((x) => x.classList.contains('acts')); const rest = top.filter((x) => !acts.includes(x)); const chips = rest.filter((x) => x.classList.contains('row')); if (acts[0] && !flat) acts[0].prepend(...chips); top.splice(0, top.length, ...rest.filter((x) => x.classList.contains('coach') && !small && this.felt.clientHeight > 640), ...rest.filter((x) => !chips.includes(x) && !x.classList.contains('coach')), box, ...acts); }   // Text oben: Wird er länger, rutscht das Raster nicht unter dem Finger weg
    const bets = betFields(this); if (bets) top.splice(0, top.length, ...betRows(top, bets));
    this.dock.classList.toggle('boxed', !!box); this.felt.classList.toggle('boxed', !!box);
    const hadFocus = this.keyboard && (this.dock.contains(document.activeElement) || document.activeElement === document.body);
    fill(this.dock, v.result ? (guided && !this.aside() ? [this.teachEl] : []) : top);
    // Wer mit der Tastatur spielt, behält den Fokus auf dem nächsten sinnvollen Element
    if (hadFocus && this.myTurn) this.later(() => { if (document.activeElement !== document.body) return; (this.dock.querySelector('.acts:not(.side) .btn') || [...this.cards.values()].filter((c) => c.el.tabIndex === 0).sort((a, b) => a.x - b.x)[0]?.el || this.dock.querySelector('.btn'))?.focus({ preventScroll: true }); }, 60);
  }

  /** Knopf für eine Aktion. In Echtzeit zählt schon das Aufsetzen des Fingers: Der Tisch zeichnet ständig neu, ein Klick ginge dabei verloren. */
  actBtn(a, label, cls, props) {
    if (!this.view.live) return btn(label, (e) => this.push(a, e), cls, props);
    return btn(label, (e) => { if (!e.detail) this.push(a, e); }, cls, { ...props, onpointerdown: (e) => { if (e.button > 0) return; e.preventDefault(); this.push(a, e); } });
  }

  /** Einsatz, der vor einem Sitz liegt, und der Topf in der Mitte: ein paar Münzen und die Summe. */
  bet(n) { return h('span.tag.bet', h('span.pile', this.pile(n, 3)), num(n)); }
  pile(n, most) { return packs.coinsFor(n).flatMap((c) => Array.from({ length: Math.min(c.n, 3) }, () => c.url)).slice(0, most).map((u) => h('img', { src: u, alt: '' })); }
  /** Viele Aktionen derselben Art mit Zahlen (scale, z. B. Erhöhen um …): ein Schieber statt vieler Knöpfe. */
  slider(id, all) {
    const list = all.slice().sort((a, b) => a.value - b.value); const last = list.length - 1; const key = `${id}:${list[0].value}:${list[last].value}:${list.length}`; if (this.scale?.key !== key) this.scale = { key, at: Math.max(0, list.findIndex((a) => a.start)) };
    const goal = list.findIndex((a) => a.id === this.tipCard || (this.lesson && this.wanted.has(a.id))); if (goal >= 0) this.scale.at = goal;
    const go = btn('', (e) => this.push(list[this.scale.at], e), `${list[0].tone || 'gold'}${goal >= 0 ? this.lesson ? ' want' : ' on' : ''}`); const step = (d) => () => set(clamp(0, this.scale.at + d, last));
    const less = btn('−', step(-1), 'muted step', { 'aria-label': tr('Weniger', 'Less') }); const more = btn('+', step(1), 'muted step', { 'aria-label': tr('Mehr', 'More') });
    const range = h('input.range', { type: 'range', min: '0', max: String(last), step: '1', 'aria-label': this.text(list[0].group || list[0].label), oninput: (e) => set(Number(e.target.value)) });
    const marks = list.map((a, i) => a.mark && btn(this.text(a.mark), () => set(i), 'paper small', { 'data-at': String(i) })).filter(Boolean);
    const set = (i) => { this.scale.at = i; range.value = String(i); range.style.setProperty('--at', `${last ? i / last * 100 : 0}%`); range.setAttribute('aria-valuetext', this.text(list[i].label)); go.textContent = this.text(list[i].label); less.disabled = i === 0; more.disabled = i === last; for (const m of marks) m.classList.toggle('on', Number(m.dataset.at) === i); };
    set(clamp(0, this.scale.at, last)); return h('div.scale', { onpointerdown: (e) => e.stopPropagation() }, last > 0 && less, last > 0 && range, last > 0 && more, marks.length > 0 && h('span.marks', marks), go);
  }
  /** Fehlerzähler am Schild: Fouls dieser Runde mit ihren Strafpunkten, sonst die Fehlversuche der Partie. */
  failText(i) {
    const { help } = this.view.table; const n = help?.fails[i]; const fouls = help?.fouls?.[i]; const fine = this.manifest.foul?.points;
    if (fouls && fine) return `${tr(`${fouls} ${fouls === 1 ? 'Foul' : 'Fouls'}`, `${fouls} ${fouls === 1 ? 'foul' : 'fouls'}`)} (−${fouls * fine})`;
    return n ? tr(`${n} Fehler`, `${n} ${n === 1 ? 'mistake' : 'mistakes'}`) : '';
  }
  /** Ohne Spielhilfe verrät der Satz unten nicht, was erlaubt ist: „Du bist dran: Herz bedienen“ wird zu „Du bist dran“. */
  promptText() { const v = this.view; const text = this.text(this.plain && v.plain ? v.plain : v.prompt); if (!this.plain || !this.myTurn || v.plain) return text; return v.phase === 'play' && v.zones.some((z) => z.kind === 'trick') ? tr('Du bist dran', 'Your turn') : text.replace(/^(Du bist dran|Your turn):.*$/, '$1'); }
  /** Etwas Unerlaubtes versuchen: gezählt und je nach Stufe bestraft wird im Tisch. */
  attempt(id) { if (this.view.live) { this.session.attempt(id); return; } if (this.pending) return; this.pending = true; this.selected = null; this.session.attempt(id); this.later(() => { if (this.pending) { this.pending = false; this.remark(); } }, 2500); }
  /** Fehlgriff: mit Ton, bei „Foul“ für alle sichtbar. */
  failed(e) {
    const open = e.type === 'foul'; const mine = e.seat === this.me; play(open ? 'foul' : 'fail'); if (mine) buzz(60); const why = e.text ? this.text(e.text) : this.view.board ? tr('Diese Karte passt da nicht', 'That card does not fit there') : tr('Das geht nicht', 'That is not allowed'); const cry = `${tr('Gefailt!', 'Foul!')}${e.points ? ` −${e.points}` : ''}`;
    if (open) { if (mine) this.float(this.me, cry, true); else this.bubble(e.seat, cry, 2600); const p = mine ? null : this.plates.get(e.seat); if (p) { p.classList.remove('shake'); void p.offsetWidth; p.classList.add('shake'); } }
    if (!this.view.result && mine) { this.tipNote = why; this.drawDock(why); this.shakePrompt(); }
  }

  coinUrl(n) { return (packs.coinsFor(n)[0] || packs.coinsFor(1)[0]).url; }
  coins(n) { return h('span.tag.coin', h('img', { src: this.coinUrl(n), alt: '' }), num(n)); }

  /** Gespielte Zeit der Runde: der Stand vom Tisch, dazu was seitdem vergangen ist. Steht still, solange der Tisch angehalten oder die Runde vorbei ist. */
  clockText() { const s = Math.floor((this.view.table.time + (this.halted || this.lesson || this.view.result ? 0 : Date.now() - this.shownAt)) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  tick() {
    if (this.session.can.halt && (this.view?.live || this.deadline || (this.timed && !this.lesson))) { const on = document.hidden || !!document.querySelector('.sheet-back, .reader'); if (on !== !!this.halted) { this.halted = on; if (!on) this.shownAt = Date.now(); this.session.halt(on); } }
    if (this.timed) for (const el of this.info.querySelectorAll('.t-clock')) el.textContent = this.clockText();
    if (!this.deadline) return;
    const left = clamp(0, (this.deadline - Date.now()) / this.span, 1);
    for (const c of this.felt.querySelectorAll('.clock')) c.style.width = `${left * 100}%`;
    if (left < 0.23 && left > 0 && this.myTurn && !this.warned) { this.warned = true; play('turn'); buzz(40); }
    if (left > 0.5) this.warned = false;
  }

  /* ------------------------------------------------------------ Anordnung */
  layout(deal) {
    const v = this.view; if (!v) return;
    const W = this.felt.clientWidth; const H = this.felt.clientHeight; if (W < 40 || H < 40) return;
    this.felt.classList.toggle('live', !!v.live); if (v.board) { layoutTableau(this, deal); return; }
    const ratio = packs.cardRatio(); const wide = W / H > 1.05; const n = v.table.players;
    const rel = (s) => (s - this.me + n) % n;
    const myGrid = v.zones.find((z) => z.kind === 'grid' && z.owner === this.me);
    const tight = (W - 10) / Math.max(1, n - 1) < 112 && !wide || (W - 10) / Math.max(1, n - 1) < 100;   // viele Gegner: schmale Schilder ohne Fächer
    const talk = !!v.log?.live && !v.result; const bare = !wide && !tight && (talk || v.zones.some((z) => z.open));   // Reizung oder offenes Blatt am Handy: kein Platz für verdeckte Fächer
    const rowTop = n > 4 || ((talk || (v.box && !v.result)) && wide && H < 430) || !v.zones.some((z) => z.kind === 'trick');   // ohne Stich in der Mitte sitzen alle oben, dann bleibt Platz für Auslagen
    this.felt.classList.toggle('tight', tight); this.felt.classList.toggle('crowd', !tight && (n > 5 || !!v.counts));   // viele Fächer: Kartenzahl dazuschreiben
    const pw = wide ? Math.min(230, W * 0.3, (W - 10) / Math.max(1, n - 1) - 6) : Math.min(210, (W - 10) / Math.max(1, n - 1) - 6);
    this.felt.classList.toggle('slim', !tight && pw < 140); this.felt.classList.toggle('thin', tight && pw < 58);
    for (const p of this.plates.values()) p.style.setProperty('--pw', `${pw}px`);
    const tail = [...this.dock.children].filter((x) => !x.classList.contains('acts')).reduce((n, x) => n + x.offsetHeight + 7, 0);
    const plateH = Math.max(wide && H > 460 ? 58 : 46, ...[...this.plates.values()].map((p) => p.offsetHeight)); const dockH = clamp(54, tail, this.lesson && !this.flat() ? (wide ? H * 0.3 : H * 0.4) : wide ? 110 : 128);
    let cw;
    const gridCols = myGrid ? (wide ? Math.max(...myGrid.cards.map((c) => c.slot + 1), 8) : myGrid.cols || 4) : 0;
    const gridRows = myGrid ? Math.ceil(Math.max(...myGrid.cards.map((c) => c.slot + 1), 8) / gridCols) : 0;
    if (myGrid) { this.gridShape = { cols: gridCols, rows: gridRows }; cw = Math.min((H - plateH - dockH - 34) / (gridRows * 2 * 1.07 + 1.12) / ratio, (W - 20) / (gridCols * 1.08), 132); } else cw = wide ? clamp(50, Math.min(H * 0.205, W * 0.12), 136) : clamp(54, Math.min(W * 0.205, H * 0.145), 118);
    const ch = cw * ratio; this.cw = cw; this.ch = ch;
    this.felt.style.setProperty('--cw', `${cw}px`); this.felt.style.setProperty('--ch', `${ch}px`);

    const lowOpen = wide && H < 430 && !rowTop && v.zones.some((z) => z.open && rel(z.owner) === 2 && n === 4);
    // Plätze der Gegner
    const spots = new Map();
    for (let s = 0; s < n; s++) {
      if (s === this.me) continue; const r = rel(s); let x; let y;
      if (n === 2) { x = W / 2; y = 4; } else if (!wide) { x = W * (r - 0.5) / (n - 1); y = 4; } else if (rowTop) { x = W * (r - 0.5) / (n - 1); y = 6; } else if (n === 3) { x = r === 1 ? pw / 2 + 14 : W - pw / 2 - 14; y = H * 0.1; } else { x = [0, pw / 2 + 14, W / 2, W - pw / 2 - 14][r]; y = r === 2 ? 6 : lowOpen ? 14 + plateH + ch * 0.62 : H * 0.24; }
      spots.set(s, { x, y, side: n === 2 || !wide ? 'top' : x < W * 0.35 ? 'left' : x > W * 0.65 ? 'right' : 'top' });
      const p = this.plates.get(s); if (p) { p.style.left = `${x}px`; p.style.top = `${y}px`; }
    }
    const own = v.zones.find((z) => z.kind === 'hand' && z.owner === this.me)?.cards.length || 0; const lines = this.handRows(v.zones.find((z) => z.kind === 'hand' && z.owner === this.me), W, H, cw);
    const mine = v.zones.find((z) => z.kind === 'hand' && z.owner === this.me); const big = mine?.big ? clamp(1, H * (wide ? 0.3 : 0.27) / ch, 1.9) : 1;   // eine einzelne Karte, auf die es ankommt, darf größer sein
    const net = v.zones.find((z) => z.kind === 'grid' && z.owner == null); const stage = v.zones.some((z) => z.big && z.owner == null); const alone = (!!net || stage) && !mine;   // Gitter oder große Blätter in der Mitte, vielleicht ganz ohne eigene Hand
    const handH = alone ? 6 : myGrid ? gridRows * ch * 1.07 + 10 : ch * (lines > 1 ? 0.46 + 0.46 * lines : 0.92 * big) + 8;
    const fans = v.zones.some((z) => z.owner != null && z.owner !== this.me && z.cards.some((c) => c.face));   // offene Blätter bei den Gegnern
    const low = wide && H < 430; let ts = myGrid ? 1.04 : low ? 0.8 : 1;   // Stichkarten im flachen Querformat kleiner
    const laid = !wide && !tight && v.zones.some((z) => z.owner != null && z.owner !== this.me && z.kind !== 'hand' && z.kind !== 'grid' && z.cards.length);   // Auslage eines Gegners unter seinem Fächer
    const wideOpen = v.zones.find((z) => z.open && z.owner !== this.me && z.cards.length); const os = wide ? (low ? 0.62 : 0.72) : clamp(0.62, H / ch / 8.6, 0.84); const topOpen = wideOpen && (!wide || spots.get(wideOpen.owner).side === 'top') ? ch * os + (wide ? 8 : 12) : 0;   // offenes Blatt über die ganze Breite
    const logAt = 4 + plateH + (bare && v.log?.grid ? (H > 560 ? 40 : 22) : bare || low ? 8 : ch * 0.44 + 14); let board = 0; if (talk && v.log.grid && !low) { this.drawLog(true, { W, H, wide, low, handH, y: logAt }); board = logAt + this.logEl.offsetHeight + 6; }   // Übersicht (log.grid): Was sonst in der Mitte liegt, rückt darunter
    const top = Math.max(board, 4 + plateH + (topOpen || ((net || stage) && !v.zones.some((z) => z.owner != null && z.owner !== this.me && z.cards.length) ? 6 : laid ? ch * 0.98 : myGrid ? gridRows * ch * 1.07 + 8 : tight && !fans ? 6 : !wide ? ch * 0.42 : n === 4 || rowTop ? ch * (low && !fans ? 0.38 : 0.44) : 0)) + (v.seats.some((x, i) => x.bet && i !== this.me) || (v.pot != null && !low) ? 26 : 0));
    // Knöpfe während eines Stichs (Ansagen) sollen die Karten nicht verdecken: Der Stich rückt hoch und wird bei Bedarf kleiner
    const over = !wide && !this.lesson && v.zones.some((z) => z.kind === 'trick' && z.cards.length) ? [...this.dock.children].filter((x) => x.classList.contains('acts')).reduce((n, x) => n + x.offsetHeight + 7, 0) + Math.max(0, tail - dockH) : 0;
    const taught = !!this.lesson && !wide && !myGrid; const bottom = H - handH - dockH - 6 - over - (taught ? ch * 0.2 : 0); if (over) ts = clamp(0.7, (bottom - top) / (ch * 1.45), ts); else if (taught) ts = clamp(0.6, (bottom - top) / (ch * 1.64), ts);   // im Tutorial braucht die Tafel Platz
    const cx = W / 2; const cy = Math.max(top + ch * 0.5, (top + bottom) / 2); this.center = { x: cx, y: cy }; this.handTop = H - handH;
    this.dock.style.bottom = `${handH + ch * (alone ? 0 : myGrid ? 0.02 : 0.2)}px`;
    // Flaches Querformat: Reichen die Knöpfe am Rand bis zu den Gegnern hinauf, rutschen sie neben die Hand, wenn dort Platz ist
    const edge = low && this.dock.querySelector('.acts.side'); if (edge) {
      const short = top + 2 - (H - handH - ch * 0.2 - edge.offsetHeight); const reach = W / 2 + (cw + Math.max(0, own - 1) * cw * 0.8) / 2;
      edge.style.bottom = short > 0 && reach < W - 20 - edge.offsetWidth ? `${-Math.min(short, handH + ch * 0.2 - 8)}px` : '';
    }
    const spread = Math.min(1, Math.max(0.42, (bottom - top) / (ch * ts * 1.75)));
    this.tray = v.zones.some((z) => z.kind === 'tray') ? this.trays(v, { W, H, n, wide, tight, low, plateH, handH, pw, own }) : null;

    /* Zielplätze aller Karten */
    this.zoneBox = new Map(); const want = new Map(); const put = (c, x, y, r, s, z, extra) => want.set(c.id, { c, x, y: c.up ? y - ch * s * 0.2 : y, r, s, z, ...extra });
    this.labels?.forEach((l) => l.remove()); this.labels = [];
    const label = (text, x, y, most) => { if (!text) return; const l = h('span.zone-label', { style: { left: `${x}px`, top: `${y}px`, ...(most ? { maxWidth: `${most}px`, overflow: 'hidden', textOverflow: 'ellipsis' } : {}) } }, this.text(text)); this.labels.push(l); this.layer.append(l); };
    const loose = v.zones.filter((z) => z.owner == null && z.kind !== 'trick'); const trickOn = v.zones.some((z) => z.kind === 'trick' && (z.cards.length || v.phase === 'play' || v.lastTrick));
    if (!trickOn) {
      // Leere Zonen brauchen keinen Platz, außer man kann gerade etwas hineinlegen
      const aims = new Set((this.legal || []).map((a) => a.zone).filter(Boolean));
      const beside = low && talk && v.log.grid ? Math.min(310, W * 0.37) + 10 : 0;   // flaches Querformat: Die Übersicht steht links, alles andere rechts davon
      const flank = low ? (this.dock.querySelector('.acts.side')?.offsetWidth || 0) + 10 : 0;
      if (net) this.net(net, loose.filter((z) => z !== net && (z.cards.length || aims.has(z.id))), put, label, W, top, H - handH - this.dock.offsetHeight - (alone ? 6 : ch * 0.2), wide, flank); else if (loose.some((z) => z.band)) this.bands(loose, put, label, W, top, H - handH - this.dock.offsetHeight - ch * 0.2, wide); else this.flow(loose.filter((z) => z.cards.length || z.keep || aims.has(z.id)), beside ? (c, x, ...rest) => put(c, x + beside, ...rest) : put, beside ? (text, x, y) => label(text, x + beside, y) : label, W - beside, top + (fans && !wide && loose.some((z) => z.line) ? ch * 0.14 : 0), H - handH - this.dock.offsetHeight - (alone ? 6 : ch * 0.2), wide, flank);
    } else loose.forEach((z, i) => {
      const duel = n === 2 && !myGrid; const s = duel ? (low ? 0.66 : 0.76) : 0.5;   // zu zweit ist neben dem Stich Platz für einen großen Stapel
      const x = duel ? (wide ? cx - cw * 2.7 : cw * s * 0.5 + 12) : cx - W * 0.5 + 14 + cw * s * (0.7 + i * 1.3); const y = duel ? cy : wide ? bottom + dockH - ch * s * 0.75 : top + ch * s * 0.6;
      this.placeZone(z, put, x, y, s, W * 0.8); label(z.label, x, y + ch * s * 0.55 + 4);
    });
    for (const z of v.zones) {
      if (z.kind === 'tray') { this.layTray(z, put, spots, W); continue; }
      if (z.kind === 'hand' && z.owner === this.me && this.tray?.shift) { const { shift } = this.tray; this.fan(z, (c, x, ...rest) => put(c, x + shift * 2, ...rest), W - shift * 2, H, cw, ch); continue; }
      if (z.kind === 'trick') {
        const by = this.tray && wide && n === 2; const cx = by ? W / 2 + this.tray.s * cw * 1.05 * this.tray.slots / 2 + cw * ts * 1.25 : W / 2; const cy = by ? Math.max(ch * ts * 0.6 + 4, this.tray.end * 0.6) : this.center.y;   // im Breitformat neben der Auslage des Gegners statt darauf
        z.cards.forEach((c, i) => { const r = c.by == null ? i : rel(c.by); const a = n === 2 ? [Math.PI / 2, -Math.PI / 2][r] : n === 3 ? [Math.PI / 2, Math.PI * 1.13, -Math.PI * 0.13][r] : Math.PI / 2 + (r / n) * Math.PI * 2; put(c, cx + Math.cos(a) * cw * ts * (n === 2 ? 0 : 0.72) + (n === 2 ? (r ? 0.36 : -0.36) * cw : 0), cy + Math.sin(a) * ch * ts * (n === 2 ? 0.1 : 0.34) * spread, [2, -6, -2, 6, 3, -3][r % 6], ts, 11 + i); });
        continue;
      }
      if (z.owner == null) continue;
      if (z.owner === this.me) {
        if (z.kind === 'hand' && big > 1) z.cards.forEach((c, i) => put(c, W / 2 + (i - (z.cards.length - 1) / 2) * cw * big * 1.05, H - ch * big * 0.46, 0, big, 22 + i));
        else if (z.kind === 'hand') this.fan(z, put, W, H, cw, ch);
        else if (z.kind === 'grid') this.grid(z, put, cx, H - gridRows * ch * 1.07 + ch * 0.5, cw, ch, 1);
        else { const s = 0.5; this.placeZone(z, put, wide ? W - cw * s * (z.cards.length * 0.6 + 0.6) - 8 : W - cw * s * 0.8 - (z.cards.length - 1) * cw * s * 0.45 - 4, this.handTop - ch * 0.42, s, W * 0.5); }
        continue;
      }
      const p = spots.get(z.owner); if (!p) continue;
      if ((tight || bare || (low && (talk || lowOpen || v.box))) && !z.cards.some((c) => c.face)) continue;
      if (z.open) { this.lay(z, put, p, os, { W, wide, y: p.y + plateH + (wide ? 6 : 8) + ch * os * 0.5, inner: cw * ts * (low ? 1.7 : 1.3) }); continue; }
      if (z.kind === 'grid') { this.grid(z, put, cx, plateH + 8 + ch * 0.5, cw, ch, 2); continue; }
      const open = z.cards.some((c) => c.face); const s = open ? (wide ? (low ? 0.4 : 0.62) : tight ? 0.36 : 0.5) : low ? 0.3 : wide ? 0.42 : 0.34; const m = z.cards.length;
      const room = wide ? pw * (open ? 1.5 : 0.95) : (W / (n - 1)) * (open && !tight ? 1.35 : 0.92); const step = m > 1 ? Math.min(cw * s * (open ? 0.5 : 0.34), (room - cw * s) / (m - 1)) : 0;
      let x0 = p.x - step * (m - 1) / 2; x0 = clamp(cw * s / 2 + 4, x0, W - cw * s / 2 - 4 - step * (m - 1));
      const y = p.y + plateH + ch * s * 0.52; const second = z.kind !== 'hand' && v.zones.some((o) => o !== z && o.owner === z.owner && o.kind === 'hand' && o.cards.length && (!tight || o.cards.some((c) => c.face)));
      z.cards.forEach((c, i) => put(c, x0 + i * step, y + (second ? ch * s * 0.9 : 0), (i - (m - 1) / 2) * (open ? 0 : 2.2), s, 2 + i, i < m - 1 ? { vis: step / s } : null));
    }
    for (const [i, p] of spots) { const n = v.seats[i]?.bet; if (!n) continue; const el = this.bet(n); el.classList.add('put'); this.labels.push(el); this.layer.append(el); el.style.left = `${p.x}px`; el.style.top = `${top - 25}px`; }
    this.place(want, deal, spots); this.drawLog(talk, { W, H, wide, low, handH, y: logAt });
    this.spots = spots; this.targets();
  }
  /** Offenes Blatt eines Mitspielers (Dummy): so breit wie möglich, damit man es lesen und antippen kann. */
  lay(z, put, p, s, { W, wide, y, inner }) {
    const m = z.cards.length; const w = this.cw * s; const room = !wide ? W - 10 : p.side === 'top' ? Math.min(W * 0.62, m * w * 0.7 + w) : W / 2 - inner - 16; const step = m > 1 ? Math.min(w * 0.74, (room - w) / (m - 1)) : 0;
    const x0 = !wide || p.side === 'top' ? p.x + (wide ? 0 : W / 2 - p.x) - step * (m - 1) / 2 : p.side === 'left' ? w / 2 + 12 : W - w / 2 - 12 - step * (m - 1); z.cards.forEach((c, i) => put(c, x0 + i * step, y, 0, s, 4 + i, i < m - 1 ? { vis: step / s } : null));
  }
  /** Laufender Verlauf (Reizung) zwischen den Schildern und den Knöpfen. */
  drawLog(on, { W, H, wide, low, handH, y }) {
    this.logEl?.remove(); this.logEl = null; if (!on) return; const el = this.logEl = logBoard(this); this.felt.append(el); const box = this.dock.querySelector('.bidbox'); const end = H - handH - this.ch * 0.2 - this.dock.offsetHeight;
    const width = low && this.view.log.grid ? Math.min(310, W * 0.37) : low ? Math.max(150, (W - (box?.offsetWidth || 0)) / 2 - 16) : Math.min(wide ? 460 : 420, W - 12); el.style.width = `${width}px`; el.style.left = `${low ? 6 + width / 2 : W / 2}px`; el.style.top = `${y}px`; const room = (low ? H - handH - this.ch * 0.2 : end) - y - 6; el.style.maxHeight = `${Math.max(30, room)}px`; el.classList.toggle('short', room < 74); const cells = el.querySelector('.cells'); cells.scrollTop = cells.scrollHeight;
  }
  /**
   * Auslagen je Team (Canasta): hochkant oben die Gegner, dann Stapel und Paket, unten die eigenen. Im Breitformat
   * stehen sie nebeneinander. Jede Auslage ist eine Spalte, in der die Karten nach unten überlappen.
   */
  bands(zones, put, label, W, top, bottom, wide) {
    const { cw, ch } = this; const groups = new Map(); for (const z of zones) if (z.band) { if (!groups.has(z.band.id)) groups.set(z.band.id, { ...z.band, zones: [] }); groups.get(z.band.id).zones.push(z); }
    const mid = zones.filter((z) => !z.band); const all = [...groups.values()]; const mine = all.filter((g) => g.mine); const theirs = all.filter((g) => !g.mine);
    const H = Math.max(mid.length ? 120 : 70, bottom - top); const cap = 17; const deep = (z) => (z.kind === 'stack' ? 1 : z.cards.length); const { large } = packs.currentCards().manifest;
    const tall = (l, s, slip) => ch * s * (1 + (Math.max(...l.map(deep)) - 1) * slip); const chip = (g) => (g.zones.some((z) => z.cards.some((c) => c.mark)) ? 6 : 0);   // Schildchen auf den Karten stoßen sonst an den Namen darüber
    // So groß wie möglich: Spalten nebeneinander, bei Bedarf in mehreren Zeilen. Wird es eng, rücken die Karten einer Spalte dichter zusammen
    const fit = (g, room, h, most) => {
      let best = null; for (const slip of [0.21, 0.15, 0.1]) {
        let s = most; let lines; for (; s > 0.2; s -= 0.02) { const per = Math.max(1, Math.floor(room / (cw * s * 1.1))); lines = []; for (let k = 0; k < g.zones.length; k += per) lines.push(g.zones.slice(k, k + per)); if (lines.reduce((n, l) => n + tall(l, s, slip) + 5, cap + chip(g)) <= h) break; }
        if (!best || s > best.s * 1.12) best = { s, lines, slip }; if (cw * best.s > 38) break;
      } return best;
    };
    const sizes = []; const queue = []; const draw = (list, x, y, w, h, most) => {
      if (!list.length) return; const n = list.length; const plain = list.every((g) => !g.fan); const beside = list.map((g) => (plain ? fit(g, w / n - 8, h, most) : null));
      const above = plain && n > 1 ? list.map((g) => fit(g, w - 8, h / n, most)) : null; const least = (l) => Math.min(...l.map((x) => x.s)); const stacked = !!above && least(above) > least(beside) * 1.04;   // zwei gegnerische Teams: neben- oder untereinander, wie es größer wird
      const each = stacked ? w : w / n; if (plain) sizes.push(...(stacked ? above : beside).map((b) => b.s));
      queue.push(() => list.forEach((g, i) => {
        const x0 = stacked ? x : x + i * each; const y0 = stacked ? y + i * h / n : y; const room = each - 8;
        if (g.fan) { let s = most; let lines;   // kleine Fächer nebeneinander, unter jedem sein Name (Meldungen beim Binokel)
          let line = 15 * Math.max(1, textScale()); let named = true; const broad = (z) => Math.max(cw * s * (1 + (z.cards.length - 1) * 0.42), named && z.label ? this.text(z.label).length * 7.4 * textScale() : 0) + 8;
          for (;; s -= 0.02) {
            if (s < 0.26) { if (!named) break; named = false; line = 0; s = most; }   // zu eng: Dann genügen die Karten und die Summe darüber
            lines = [[]]; let at = 0; for (const z of g.zones) { const b = broad(z); if (at + b > room && lines.at(-1).length) { lines.push([]); at = 0; } lines.at(-1).push(z); at += b; } if (cap + lines.length * (ch * s + line + 4) <= h && g.zones.every((z) => broad(z) <= room + 8)) break;
          }
          label(g.label, x0 + each / 2, y0 - 1); let yy = y0 + cap + 2;
          for (const l of lines) { let xx = x0 + each / 2 - l.reduce((n, z) => n + broad(z), 0) / 2; for (const z of l) { const b = broad(z); const from = xx + (b - cw * s * (1 + (z.cards.length - 1) * 0.42)) / 2; z.cards.forEach((c, j) => put(c, from + cw * s * (0.5 + j * 0.42), yy + ch * s * 0.5, 0, s, 5 + j)); if (named) label(z.label, xx + b / 2, yy + ch * s - 1); this.zoneBox.set(z.id, { x: xx + b / 2, y: yy + ch * s / 2, w: b - 2, h: ch * s + 4 }); xx += b; } yy += ch * s + line + 4; }
          return;
        }
        const { s, lines, slip } = (stacked ? above : beside)[i]; label(g.label, x0 + each / 2, y0 - 1, n > 1 ? each - 6 : 0); let yy = y0 + cap + chip(g); const tiny = cw * Math.min(...sizes) < 40 ? { tiny: true, ...(large ? {} : { corner: 'full' }) } : null;   // winzige Karten zeigen nur Wert und Farbe, groß
        for (const l of lines) {
          const step = cw * s * 1.1; const x1 = x0 + each / 2 - step * (l.length - 1) / 2;
          l.forEach((z, k) => { const cx = x1 + k * step; const m = z.cards.length; const last = z.count ?? m; z.cards.forEach((c, j) => put(c, cx, yy + ch * s * 0.5 + j * ch * s * slip, 0, s, 5 + j, j === m - 1 ? { ...tiny, ...(last > 2 ? { cnt: last } : {}) } : tiny && { tiny: true })); const hh = ch * s * (1 + (deep(z) - 1) * slip); this.zoneBox.set(z.id, { x: cx, y: yy + hh / 2, w: step - 2, h: hh + 4 }); });
          yy += tall(l, s, slip) + 5;
        }
      }));
    };
    const pile = (x, y, s, down) => mid.forEach((z, i) => { const k = i - (mid.length - 1) / 2; const px = x + (down ? 0 : k * cw * s * 1.6); const py = y + (down ? k * (ch * s + 24) : 0); this.placeZone(z, put, px, py, s, W); label(z.label, px, py + ch * s * 0.5 + 3); });
    const cut = theirs.length < 2 ? 0.5 : clamp(0.5, theirs.reduce((n, g) => n + g.zones.length, 0) / all.reduce((n, g) => n + g.zones.length, 1), 0.64);   // mehrere gegnerische Teams bekommen mehr Platz
    if (wide && !mid.length) draw([...theirs, ...mine], 0, top, W - (this.felt.clientHeight < 430 ? 116 : 0), H, 0.72);   // nur Auslagen: alle nebeneinander
    else if (wide) {
      const rows = Math.max(...[theirs, mine].map((l) => l.reduce((n, g) => n + g.zones.length, 0))); const s = Math.min(0.8, (H - 24) / ch) * (rows > 6 ? 0.68 : 1); const m = cw * s * (mid.length * 1.6 + 0.3); const edge = this.felt.clientHeight < 430 ? 146 : 0;   // flach: rechts stehen die Knöpfe
      const side = (W - m - edge) * cut; draw(theirs, 6, top, side - 6, H, 0.62); draw(mine, side + m, top, W - m - edge - side - 6, H, 0.62); pile(side + m / 2, top + H * 0.42, s);
    } else if (!mid.length) {   // nur Auslagen: Jede Seite bekommt den Platz, den sie braucht
      const half = !mine.length ? 1 : !theirs.length ? 0 : H * 0.5 > 120 ? 0.5 : 0.48; draw(theirs, 0, top, W, H * half, 0.6); draw(mine, 0, top + H * half, W, H * (1 - half), 0.6);
    } else if (H < 270 || this.felt.clientHeight < 620) {
      const flat = mid.some((z) => z.cards.some((c) => c.turned)); const s = clamp(0.3, (H / Math.max(2, mid.length) - 24) / ch, 0.6); const m = cw * s * (flat ? 2.6 : 1.9); draw(theirs, 0, top, W - m, H * cut - 6, 0.5); draw(mine, 0, top + H * cut, W - m, H * (1 - cut), 0.5); pile(W - (flat ? ch * s * 0.96 : m * 0.55), top + H / 2 - 8, s, true);   // kleines Handy: Stapel an die Seite
    } else {
      const s = clamp(0.5, (H * 0.24) / ch, 0.72); const m = ch * s + 28; const rest = H - m; const c = cut - 0.02; draw(theirs, 0, top, W, rest * c, 0.52); pile(W / 2, top + rest * c + ch * s * 0.5 + 4, s); draw(mine, 0, top + rest * c + m, W, rest * (1 - c), 0.56);
    }
    for (const paint of queue) paint();   // erst jetzt steht fest, ob es irgendwo so eng ist, dass alle Karten große Werte brauchen
  }
  /** Zu eng für die Karten in der Mitte? Dann weicht die Einsteigerhilfe. Liefert den neuen unteren Rand. */
  roomy(top, bottom, least) { const hint = bottom - top < least && this.dock.querySelector('.coach'); if (!hint) return bottom; bottom += this.dock.offsetHeight; hint.remove(); return bottom - this.dock.offsetHeight; }
  /**
   * Paare in der Mitte (kind: 'pairs'), z. B. Angriff und Abwehr: Karten desselben Platzes liegen versetzt übereinander, beide Werte bleiben
   * sichtbar. Die übrigen Zonen stehen links daneben. Gerechnet wird mit mindestens drei Plätzen, sonst ändert jede neue Karte die Größe.
   */
  pairs(z, rest, put, label, W, top, bottom, wide, edge) {
    const { cw, ch } = this; bottom = this.roomy(top, bottom, ch * 1.25); const used = Math.max(0, ...z.cards.map((c) => c.slot + 1)); const n = Math.max(3, used); const H = Math.max(60, bottom - top - 4); const dx = 0.27; const dy = 0.31;
    const t = clamp(0.36, (H - 26) / Math.max(1, rest.length) / (ch * 1.15), wide ? 0.72 : 0.54); const flat = rest.some((r) => r.cards.some((c) => c.turned)); const side = rest.length ? (flat ? cw * t * 0.5 + ch * t * 0.96 : cw * t) + 12 : 0;
    const room = W - side - 10 - (wide ? Math.max(side, edge * 2) : 0); let best = null;
    for (let cols = n; cols > 0; cols--) { const rows = Math.ceil(n / cols); const s = Math.min(wide ? 0.92 : 0.96, room / (cols * cw * (1 + dx + 0.09)), H / (rows * ch * (1 + dy + 0.05))); if (!best || s > best.s + 0.01) best = { s, cols, rows }; }
    const { s, cols } = best; const rows = Math.max(1, Math.ceil(used / cols)); const w = cw * s * (1 + dx + 0.09); const hh = ch * s * (1 + dy + 0.05); const mid = wide ? W / 2 : side + (W - side) / 2; const y0 = top + H / 2 - (rows - 1) * hh / 2;
    const spot = (slot) => { const row = Math.floor(slot / cols); const many = row === rows - 1 ? used - row * cols : cols; return { x: mid + (slot - row * cols - (many - 1) / 2) * w, y: y0 + row * hh }; };
    for (let k = 0; k < used; k++) { const p = spot(k); this.zoneBox.set(`${z.id}.${k}`, { ...p, w: w - 4, h: hh - 4 }); z.cards.filter((c) => c.slot === k).forEach((c, i) => put(c, p.x + (i - 0.5) * dx * cw * s, p.y + (i - 0.5) * dy * ch * s, 0, s, 5 + k * 2 + i)); }
    this.zoneBox.set(z.id, { x: mid, y: top + H / 2, w: cols * w, h: H });
    rest.forEach((r, i) => { const x = (wide ? Math.max(6, mid - Math.min(cols, n) * w / 2 - side - 6) : 6) + cw * t * 0.5 + 4; const y = top + H / 2 + (i - (rest.length - 1) / 2) * (ch * t + 26) - (r.label ? 9 : 0); this.placeZone(r, put, x, y, t, W); label(r.label, flat ? x + ch * t * 0.2 : x, y + ch * t * 0.5 + 4); });
  }
  /**
   * Auslage vor jedem Sitz (kind: 'tray'), z. B. offene über verdeckten Karten: beim Gegner klein unter Schild und Fächer, die eigene zwischen
   * Hand und Knöpfen, im Breitformat links neben der Hand. Ist die eigene Hand leer, rückt sie groß an deren Platz. Hier werden Größe und
   * Platzbedarf bestimmt, bevor die Mitte verteilt wird.
   */
  trays(v, { W, H, n, wide, tight, low, plateH, handH, pw, own }) {
    const { cw, ch } = this; const list = v.zones.filter((z) => z.kind === 'tray'); const slots = Math.max(1, ...list.map((z) => z.slots || Math.max(0, ...z.cards.map((c) => (c.slot ?? 0) + 1)))); const room = wide ? Math.min(pw * 1.3, W / Math.max(1, n - 1) - 8) : W / Math.max(1, n - 1) - 4;
    const s = Math.min(wide ? (low ? 0.4 : 0.56) : n === 2 ? 0.62 : 0.52, room / (slots * cw * 1.05)); const fan = tight ? 0 : ch * (low ? 0.3 : wide ? 0.42 : 0.34) * 1.04 + 4; const y = 6 + plateH + 4 + fan; const end = y + ch * s * 1.14 + 6;
    const big = !own; const none = !big && !list.some((z) => z.owner === this.me); const side = wide && !big; const mine = big ? Math.min(1, (W - 12) / (slots * cw * 1.05)) : Math.min(side && low ? 0.62 : 0.66, (W - 12) / (slots * cw * 1.05)); const width = slots * cw * mine * 1.05; const tall = ch * mine * 1.14;
    this.dock.querySelector('.gap')?.remove(); if (!big && !side && !none) this.dock.append(h('div.gap', { style: { height: `${tall - 4}px`, pointerEvents: 'none' } }));   // die Knöpfe rücken über die eigene Auslage
    const need = Math.min(W - 8, own * cw * 0.82 + cw * 0.3); const shift = side && !none && W / 2 - need / 2 < width + 20 ? Math.min((width + 16) / 2, W * 0.2) : 0;
    return { s, y, end, slots, mine, x: side ? width / 2 + 10 : W / 2, my: big ? H - ch * 0.5 * mine - ch * 0.06 : side ? H - tall / 2 - 8 : H - handH - ch * 0.2 - tall / 2 + 4, shift };
  }
  layTray(z, put, spots, W) {
    const { cw, ch, tray } = this; const own = z.owner === this.me; const s = own ? tray.mine : tray.s; const step = cw * s * 1.05; const p = spots.get(z.owner); if (!own && !p) return; const half = step * (tray.slots - 1) / 2; const x0 = own ? tray.x : clamp(half + cw * s / 2 + 2, p.x, W - half - cw * s / 2 - 2); const y0 = own ? tray.my : tray.y + Math.max(0, p.y - 6) + ch * s * 0.57;   // wer im Breitformat an der Seite sitzt, sitzt tiefer
    const { large, corner: set } = packs.currentCards().manifest; const help = cw * s < 58 && !large ? { corner: cw * s < 44 ? 'full' : set ? 'strip' : 'corner' } : null;   // kleine Karten bekommen große Eckzeichen
    for (const c of z.cards) put(c, x0 + ((c.slot ?? 0) - (tray.slots - 1) / 2) * step, y0 + ch * s * (c.under ? 0.07 : -0.07), 0, s, (own ? 21 : 4) + (c.under ? 0 : 1), c.face != null && !c.under ? help : null);
    this.zoneBox.set(z.id, { x: x0, y: y0, w: step * tray.slots, h: ch * s * 1.14 });
  }
  /** Viele Zonen in der Mitte (Stapel, ausgelegte Reihen): so groß wie möglich, zeilenweise umbrochen. */
  flow(zones, put, label, W, top, bottom, wide, edge = 0) {
    if (this.tray) { top = Math.max(top, this.tray.end); bottom = this.roomy(top, bottom, this.ch); }
    const duo = zones.find((z) => z.kind === 'pairs'); if (duo) { this.pairs(duo, zones.filter((z) => z !== duo), put, label, W, top, bottom, wide, edge); return; }
    const pot = this.view.pot != null ? h('span.pot', h('span.pile', this.pile(this.view.pot, 7)), h('b', num(this.view.pot))) : null; const beside = pot && this.felt.clientHeight < 430 && zones.some((z) => z.cards.length);   // flaches Querformat: Topf neben den Karten statt darüber
    if (pot) { pot.setAttribute('aria-label', tr(`Topf: ${this.view.pot}`, `Pot: ${this.view.pot}`)); this.labels.push(pot); this.layer.append(pot); pot.style.left = `${W / 2}px`; pot.style.top = `${zones.some((z) => z.cards.length) ? top : (top + bottom) / 2 - 18}px`; if (!beside) top += 38; }
    if (!zones.length) return; if (beside && zones.some((z) => z.big)) edge = Math.max(edge, pot.offsetWidth + 8);   // große Blätter lassen dem Topf Platz
    const H = Math.max(60, bottom - top - 6); const room = W - 16 - edge * 2; const { cw, ch } = this;
    let step = zones.filter((z) => z.kind === 'row').length > 1 ? 0.42 : 1.06;   // eine Reihe liegt offen nebeneinander, mehrere (Auslagen) überlappen
    const gap = (z) => z.step ?? step; const many = (z) => Math.max(z.cards.length, z.room || 0);   // step und room gibt das Spiel vor, wenn nichts springen soll
    const width = (z, s) => Math.max(cw * s * (z.kind === 'row' ? 1 + Math.max(0, many(z) - 1) * gap(z) : 1.12), z.label && s > 0.5 ? this.text(z.label).length * 7.2 : 0) + 12;
    const wrap = (s) => { const lines = [[]]; let x = 0; for (const z of zones) { const w = width(z, s); const cut = !wide && lines.at(-1).length > 0 && (lines.at(-1).at(-1).line ?? 0) !== (z.line ?? 0); if (cut || (x + w > room && lines.at(-1).length)) { lines.push([]); x = 0; } lines.at(-1).push(z); x += w; } return lines; };
    const crown = (l) => (l[0]?.line && l.some((z) => z.cards.some((c) => c.mark)) ? 14 : 0);   // Schildchen auf den Karten stoßen sonst an die Zeile darüber
    const tall = (l, k) => l.length * (ch * k + (k > 0.5 ? 26 : 9)) + l.reduce((n, x) => n + crown(x), 0); const fits = (l, k) => tall(l, k) <= H && zones.every((z) => width(z, k) <= room);
    let s = zones.some((z) => z.big) ? 1.7 : 0.85; let lines = wrap(s); while (s > (step > 1 ? 0.42 : 0.62) && !(lines.length === 1 && fits(lines, s))) { s -= 0.04; lines = wrap(s); }
    if (lines.length > 1 || !fits(lines, s)) { step = 0.42; s = 0.8; lines = wrap(s); while (s > 0.3 && !fits(lines, s)) { s -= 0.04; lines = wrap(s); } }
    let y = top + Math.max(0, (H - tall(lines, s)) / 2) + ch * s * 0.5;
    for (const line of lines) {
      y += crown(line); let x = (W - line.reduce((n, z) => n + width(z, s), 0)) / 2;
      if (beside && line === lines[0]) { pot.style.left = `${Math.max(pot.offsetWidth / 2 + 4, x - pot.offsetWidth / 2 - 6)}px`; pot.style.top = `${y - 17}px`; }
      for (const z of line) { const w = width(z, s); if (z.kind === 'row') { const fix = z.cards.some((c) => c.slot != null); const from = x + (w - cw * s * (1 + Math.max(0, (fix ? many(z) : z.cards.length) - 1) * gap(z))) / 2; z.cards.forEach((c, i) => put(c, from + cw * s * (0.5 + (c.slot ?? i) * gap(z)), y, 0, s, 5 + (c.slot ?? i))); } else this.placeZone(z, put, x + w / 2, y, s, room); this.zoneBox.set(z.id, { x: x + w / 2, y, w: w - 4, h: ch * s + 8 }); if (s > 0.5) label(z.label, x + w / 2, y + ch * s * 0.5 + 3); x += w; }
      y += ch * s + (s > 0.5 ? 26 : 9);
    }
  }
  /**
   * Gitter in der Mitte (Paare suchen, verdeckte Karten eines Mitspielers): feste Plätze, so groß wie möglich. Andere Zonen
   * stehen als schmaler Streifen darüber. Solange die Zahl der Plätze gleich bleibt, bleiben auch die Spalten, und das Gitter
   * wächst nicht mit jedem kürzeren Satz unten. Nur für die Einsteigerhilfe (coach) rückt es kurz zusammen.
   */
  net(z, rest, put, label, W, top, bottom, wide, edge = 0) {
    const { cw, ch } = this; const n = Math.max(z.slots || 1, ...z.cards.map((c, i) => (c.slot ?? i) + 1)); const key = [z.id, n, W, this.felt.clientHeight, this.view.table.round, rest.length > 0].join(); const help = this.dock.querySelector('.coach')?.offsetHeight; const free = bottom + (help ? help + 7 : 0);
    if (this.netAt?.key !== key) this.netAt = { key, top, bottom: free }; const at = this.netAt; at.top = Math.max(at.top, top); at.bottom = Math.min(at.bottom, free); ({ top } = at); bottom = Math.min(at.bottom, bottom);
    if (rest.length) { const strip = Math.min(ch * 0.62 + 30, (at.bottom - top) * 0.3); this.flow(rest, put, label, W, top, top + strip, wide, edge); top += strip + 4; }
    if (z.label) { label(z.label, (W - edge) / 2, top); top += 24; } const lift = z.cards.some((c) => c.up) || z.lift ? 0.22 : 0; const gap = 1.07; const room = W - 10 - edge; const fit = (cols, end) => Math.min(1, room / (cols * cw * gap), Math.max(60, end - top) / ((Math.ceil(n / cols) * gap + lift) * ch));
    let cols = z.cols || at.cols; if (!cols) { let best = 0; for (let k = 1; k <= n; k++) { const score = fit(k, at.bottom) * (1 - 0.12 * (k * Math.ceil(n / k) - n) / k); if (score > best - 1e-6) { best = score; cols = k; } } at.cols = cols; }
    const rows = Math.ceil(n / cols); const s = fit(cols, bottom); const x0 = (W - edge) / 2; const y0 = top + (Math.max(60, bottom - top) - (rows * gap + lift) * ch * s) / 2 + ch * s * (gap / 2 + lift); const { large, corner: own } = packs.currentCards().manifest; const extra = cw * s < 56 && !large && !own ? { corner: 'corner' } : null;   // kleine Karten bekommen größere Eckzeichen
    z.cards.forEach((c, i) => { const slot = c.slot ?? i; const row = Math.floor(slot / cols); const many = row === rows - 1 ? n - row * cols : cols; put(c, x0 + (slot % cols - (many - 1) / 2) * cw * s * gap, y0 + row * ch * s * gap, 0, s, 5 + slot % 10, extra); });   // eine kürzere letzte Reihe steht mittig
    this.zoneBox.set(z.id, { x: x0, y: y0 + (rows - 1) / 2 * ch * s * gap, w: cols * cw * s * gap + 6, h: rows * ch * s * gap + 6 });
  }
  /** Antippbare Zonen: Aktionen mit zone (z. B. Karten an eine Reihe anlegen). */
  targets() {
    for (const el of this.zoneEls || []) el.remove(); this.zoneEls = [];
    for (const a of this.legal) { if (!a.zone || (a.card && this.view.board && a.card !== this.selected)) continue; if (a.card && this.view.board?.pair && this.view.zones.find((z) => z.id === a.zone)?.cards.length) continue;   // Partner tippt man selbst an, nur leere Plätze brauchen ein Feld
      const b = this.zoneBox.get(a.zone); if (!b) continue; const el = h(`button.zone-hit${a.card || a.big || !this.view.board ? '' : '.plain'}${this.tipCard === a.id ? '.tip' : ''}${this.lesson && this.wanted.has(a.id) ? '.want' : ''}`, { type: 'button', 'aria-label': a.label || a.title ? this.text(a.label || a.title) : tr('Hier anlegen', 'Add here'), style: { left: `${b.x - b.w / 2}px`, top: `${b.y - b.h / 2}px`, width: `${b.w}px`, height: `${b.h}px` }, onclick: (e) => { if (this.view.live ? !e.detail : Date.now() >= (this.dealing || 0)) this.act(a); }, onpointerdown: this.view.live ? (e) => { e.preventDefault(); this.act(a); } : null }); this.zoneEls.push(el); this.felt.append(el); }
  }
  placeZone(z, put, x, y, s, room) {
    this.zoneBox.set(z.id, { x, y, w: this.cw * s + 10, h: this.ch * s + 10 });
    const flat = z.cards.filter((c) => c.turned);   // quer unter dem Stapel, z. B. die offene Trumpfkarte
    flat.forEach((c) => put(c, x + this.ch * s * (packs.currentCards().manifest.large ? 0.58 : 0.42), y, 90, s, 4)); if (flat.length) z = { ...z, cards: z.cards.filter((c) => !c.turned) };
    const m = z.cards.length; const cw = this.cw * s;
    if (z.kind === 'row') { const step = m > 1 ? Math.min(cw * 1.06, (room - cw) / (m - 1)) : 0; z.cards.forEach((c, i) => put(c, x + (i - (m - 1) / 2) * step, y, 0, s, 5 + i)); } else z.cards.forEach((c, i) => put(c, x + i * 7 - (m - 1) * 3.5, y - i * 3, i * 3 - (m - 1) * 1.5, s, 5 + i, i === m - 1 && z.count > m ? { cnt: z.count } : null));
  }
  /** Wie viele Karten der eigenen Hand nebeneinander passen: je 21 Pixel sichtbar, oder so viel, wie das Spiel mit step verlangt (in Kartenbreiten, im flachen Querformat etwas weniger). */
  handMost(z, W, H, cw) { return z?.step ? Math.max(6, Math.floor((W - 14 - cw) / Math.max(W > H ? 20 : 23, z.step * cw * (W > H && H < 430 ? 0.8 : 1)) + 0.02) + 1) : Math.floor((Math.min(W, 900) - 14 - cw) / 21) + 1; }
  handRows(z, W, H, cw) { const n = z?.cards.length || 0; const most = this.handMost(z, W, H, cw); return n <= most ? 1 : z.step ? Math.min(3, Math.ceil(n / most)) : 2; }
  /** Teilt eine große Hand auf Zeilen auf, möglichst gleich viele Karten und möglichst zwischen zwei Farben. */
  handLines(cards, rows, most) {
    if (rows < 2) return [cards]; const n = cards.length; const rest = rows - 1; let best = null;
    for (let k = Math.max(1, n - rest * most); k <= Math.min(most, n - rest); k++) { const cost = Math.abs(k - n / rows) - (cards[k - 1].face?.[0] !== cards[k].face?.[0] ? 2.6 : 0); if (!best || cost < best.cost) best = { k, cost }; }
    const { k } = best || { k: Math.ceil(n / rows) }; return [cards.slice(0, k), ...this.handLines(cards.slice(k), rest, most)];
  }
  fan(zone, put, W, H, cw, ch) {
    const { cards } = zone; const most = this.handMost(zone, W, H, cw);
    if (zone.step && cards.length > most) { const lines = this.handLines(cards, this.handRows(zone, W, H, cw), most); let z = 22; lines.forEach((l, i) => { this.row2(l, put, W, H - ch * 0.46 * (lines.length - 1 - i), cw, ch, z); z += l.length; }); return; }
    if (cards.length > most) { const half = Math.ceil(cards.length / 2); this.row2(cards.slice(0, half), put, W, H - ch * 0.46, cw, ch, 22); this.row2(cards.slice(half), put, W, H, cw, ch, 22 + half); return; }
    const m = cards.length; const bend = Math.min(1.5, 16 / Math.max(m, 1)); const lean = ch * Math.sin(bend * (m - 1) * Math.PI / 360);   // die äußeren Karten liegen schräg und brauchen mehr Platz
    const room = Math.min(W - 8 - lean, m * cw * 0.82 + cw * 0.3); const step = m > 1 ? Math.min(cw * 0.8, (room - cw) / (m - 1)) : 0;
    const y = H - ch * 0.5 + ch * 0.06;
    cards.forEach((c, i) => { const k = i - (m - 1) / 2; put(c, W / 2 + k * step, y + k * k * bend * 0.42 - 4, k * bend, 1, 22 + i, i < m - 1 ? { vis: step } : null); });
  }
  row2(cards, put, W, H, cw, ch, z) { const m = cards.length; const step = m > 1 ? Math.min(cw * 0.7, (W - 14 - cw) / (m - 1)) : 0; cards.forEach((c, i) => put(c, W / 2 + (i - (m - 1) / 2) * step, H - ch * 0.44, 0, 1, z + i, i < m - 1 ? { vis: step } : null)); }
  grid(z, put, cx, y0, cw, ch, facing) {
    const { cols } = this.gridShape; const gap = 1.07;
    for (const c of z.cards) { const row = Math.floor(c.slot / cols); const col = c.slot % cols; const under = c.under ? 1 : 0; put(c, cx + (col - (cols - 1) / 2) * cw * gap + under * 3, y0 + (facing === 2 ? row : row) * ch * gap + under * 4, 0, 0.97, (facing === 1 ? 23 : 4) + (facing === 1 ? c.slot * 2 : c.slot % 6) - under); }
  }

  /** Bringt die vorhandenen Karten an ihre Plätze; neue fliegen herein, alte hinaus. */
  place(want, deal, spots) {
    const gone = [...this.cards.keys()].filter((id) => !want.has(id)); const used = new Set();
    const zoneOf = new Map(); for (const z of this.view.zones) for (const c of z.cards) zoneOf.set(c.id, z);
    let order = 0; const start = this.center; const heard = { draw: 0, card: 0, meld: 0, home: 0 };   // was sich bewegt, bestimmt den Ton
    for (const [id, w] of want) {
      let k = this.cards.get(id); const z = zoneOf.get(id);
      if (!k) {
        // Wo kam die Karte her? Zuerst derselbe Platz, dann eine verdeckte Karte des Spielers.
        const from = gone.find((g) => !used.has(g) && this.cards.get(g).zone === z.id && w.c.slot != null && this.cards.get(g).slot === w.c.slot)
          || (w.c.face != null && w.c.by != null && gone.findLast((g) => !used.has(g) && this.cards.get(g).owner === w.c.by && this.cards.get(g).face == null))
          || gone.find((g) => !used.has(g) && this.cards.get(g).zone === z.id && this.cards.get(g).face == null && w.c.face != null)
          || (w.c.face != null && z.owner === this.me && gone.find((g) => !used.has(g) && this.cards.get(g).owner == null && this.cards.get(g).face == null));
        if (from) { k = this.cards.get(from); used.add(from); this.cards.delete(from); this.cards.set(id, k); } else {
          k = { el: h('div.card', h('div.in', h('div.f.a'), h('div.f.b'))), face: undefined }; this.cards.set(id, k); this.layer.append(k.el);
          const src = w.c.from && this.zoneBox.get(w.c.from); const at = deal ? start : src ? src : w.c.by != null && spots.get(w.c.by) ? { x: spots.get(w.c.by).x, y: spots.get(w.c.by).y + 40 } : start;
          k.el.style.transition = 'none'; k.el.style.transform = `translate(${at.x}px, ${at.y}px) rotate(${deal ? 180 : 0}deg) scale(${deal ? 0.6 : w.s})`; k.el.style.opacity = src ? '1' : '0'; if (src) k.el.classList.add('down'); void k.el.offsetWidth; k.el.style.transition = '';
          if (z.kind === 'hand') heard.draw++;
          if (deal || src) k.el.style.transitionDelay = `${Math.round(Math.min(900, order++ * (src ? 60 : 26)) * settings.pace ** 0.7)}ms`;
        }
      } else if (k.el.style.transitionDelay) k.el.style.transitionDelay = '';
      const moved = this.view.board && k.zone && k.zone !== z.id;
      const news = !deal && !this.redeal && w.c.face != null && z.owner == null && (z.kind === 'row' || z.kind === 'pairs') && !this.view.board && k.owner !== this.me && !this.view.result && (k.zone !== z.id || k.face == null) && this.view.table.moves > 0;
      if (news) { k.el.classList.remove('news'); void k.el.offsetWidth; k.el.classList.add('news'); setTimeout(() => k.el.classList.remove('news'), 1500); }
      if (k.zone && k.zone !== z.id) { if (z.home) heard.home++; else if (z.kind === 'hand') heard.draw++; else if (z.kind === 'row' && !this.view.board) heard.meld++; else if (!this.acted) heard.card++; }
      k.id = id; k.zone = z.id; k.owner = z.owner; k.slot = w.c.slot;
      if (k.face !== w.c.face) this.paint(k, w.c.face);
      k.x = w.x; k.y = w.y; k.r = w.r; k.s = w.s; k.cnt = w.cnt; k.el.classList.toggle('tiny', !!w.tiny); if (k.corner !== (w.corner && w.c.face ? w.corner + w.c.face : null)) corner(k, w.c.face, w.corner);
      if (k.el !== this.dragging?.el) k.el.style.transform = `translate(${w.x.toFixed(1)}px, ${w.y.toFixed(1)}px) rotate(${w.r.toFixed(2)}deg) scale(${w.s})`;
      k.el.style.opacity = '1'; k.el.style.zIndex = String(w.z + (moved ? 100 : 0)); clearTimeout(k.low); if (moved) { const n = w.z; k.low = setTimeout(() => { k.el.style.zIndex = String(n); }, 300); }
      this.mark(k, w);
    }
    this.acted = false; if (!deal && !this.redeal) { const t = heard.meld > 2 ? 'meld' : heard.home ? 'home' : heard.draw > 3 ? 'take' : heard.card || heard.meld ? 'card' : heard.draw ? 'draw' : null; if (t) play(t); }
    const winner = this.view.lastTrick?.winner;
    for (const id of gone) {
      if (used.has(id)) continue; const k = this.cards.get(id); if (!k) continue; this.cards.delete(id);
      const to = (k.zone === 'trick' || (k.owner == null && this.view.lastTrick?.cards?.some((c) => c.id === k.id))) && winner != null ? (winner === this.me ? { x: this.center.x, y: this.felt.clientHeight + this.ch } : { x: spots.get(winner)?.x ?? start.x, y: (spots.get(winner)?.y ?? 0) + 20 }) : null;
      k.el.style.pointerEvents = 'none'; k.el.style.zIndex = '1'; k.el.removeAttribute('tabindex');
      if (to) k.el.style.transform = `translate(${to.x}px, ${to.y}px) rotate(${(Math.random() * 40 - 20).toFixed(0)}deg) scale(.3)`;
      k.el.style.opacity = '0'; setTimeout(() => k.el.remove(), 320);
    }
  }
  paint(k, face) {
    k.face = face; const [a, b] = k.el.querySelectorAll('.f');
    if (face != null) Object.assign(a.style, packs.faceStyle(face));
    if (!b.style.backgroundImage) Object.assign(b.style, packs.backStyle());
    k.el.classList.toggle('down', face == null);
  }
  restyle() { for (const k of this.cards.values()) { const [a, b] = k.el.querySelectorAll('.f'); if (k.face != null) Object.assign(a.style, { backgroundPosition: '' }, packs.faceStyle(k.face)); Object.assign(b.style, packs.backStyle()); corner(k, null); } if (this.view) { this.drawInfo(); this.drawPlates(); this.drawDock(); this.layout(); } }

  /** Wo liegt die Karte? Für Screenreader. */
  where(k) { return this.view.board ? zoneName(this, k.zone) : k.owner === this.me ? tr('Deine Hand', 'Your hand') : k.owner != null ? this.seat(k.owner).name : tr('Tisch', 'Table'); }

  mark(k, w) {
    const el = k.el; el.classList.toggle('point', !!this.lesson && (this.pointed.has(k.id) || this.pointed.has(k.zone))); const acts = this.byCard.get(k.id); const trial = this.plain && !acts && this.trials.has(k.id); const can = (!!acts || trial) && !this.pending; const mine = k.owner === this.me || (this.handOf !== null && k.owner === this.handOf); const active = this.byCard.size > 0 && this.myTurn;
    if (w.c.set) { el.dataset.set = String((w.c.set - 1) % 4 + 1); el.style.setProperty('--vis', w.vis ? `${(w.vis + 1).toFixed(1)}px` : '100%'); } else delete el.dataset.set;   // farbiger Strich über Karten, die zusammengehören
    el.classList.toggle('want', !!this.lesson && this.wanted.size > 0 && !!acts?.some((a) => this.wanted.has(a.id))); el.classList.toggle('can', can); el.classList.toggle('dim', (mine && active && !can && !this.plain && k.face != null) || !!w.c.dim);
    el.classList.toggle('sel', can && (this.selected === k.id || !!acts?.some((a) => a.selected) || this.together(this.byCard.get(this.selected)?.[0], k.id))); el.classList.toggle('tip', this.tipCard != null && !!(acts?.some((a) => a.id === this.tipCard) || this.together(this.legal.find((a) => a.id === this.tipCard), k.id)));
    if (can) { el.setAttribute('role', 'button'); el.tabIndex = 0; el.setAttribute('aria-label', acts?.[0].title && k.face == null ? this.text(acts[0].title) : acts?.[0].label && !acts[0].hidden ? `${this.text(acts[0].label)}${k.face != null && k.owner == null ? `: ${packs.cardLabel(k.id)}` : ''}` : packs.cardLabel(k.id)); } else { el.removeAttribute('tabindex'); if (k.face != null) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', `${this.where(k)}: ${packs.cardLabel(k.id)}`); } else { el.removeAttribute('role'); el.removeAttribute('aria-label'); } }
    const note = w.c.mark; const cnt = k.cnt; let m = el.querySelector('.mark, .cnt');
    if (note || cnt) { if (!m) { m = h('span'); el.firstChild.append(m); } m.className = note ? `mark${note && ['blue', 'green', 'gold', 'muted'].includes(w.c.tone) ? ` ${w.c.tone}` : ''}` : 'cnt'; m.textContent = note ? (note.rank ? packs.rankLetter(note.rank) : this.text(note)) : String(cnt); } else m?.remove();
  }
  /** Geht diese Karte mit, wenn man a spielt? (Paare, Drillinge) */
  together(a, id) { return !!a?.cards?.includes(id); }
  remark() { for (const z of this.view.zones) for (const c of z.cards) { const k = this.cards.get(c.id); if (k) this.mark(k, { c }); } }

  /* ------------------------------------------------------------ Eingabe */
  cardAt(e) {
    const hit = document.elementFromPoint(e.clientX, e.clientY); let el = hit?.closest?.('.card'); if (!el) return null;
    if (hit.closest('.mark')) el = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest('.card')).find((x) => x && x !== el) || el;   // ein Schild wie „neu“ ragt über die Karte in der Reihe darüber
    for (const k of this.cards.values()) if (k.el === el) return k; return null;
  }
  down(e) {
    this.keyboard = false;
    if (e.button > 0 || this.press) return; const k = this.cardAt(e); if (!k) { if (this.selected && this.plain && this.view.board && !this.view.board.pair) { const box = this.felt.getBoundingClientRect(); const z = dropZone(this, this.cards.get(this.selected), e.clientX - box.left, e.clientY - box.top); if (z) { this.sendTo(this.selected, z); return; } } if (this.selected && !e.target.closest('.dock')) { this.selected = null; if (this.view.board) { hideAims(this); if (!e.target.closest('.zone-hit')) this.targets(); } this.remark(); this.drawDock(); } return; }
    if (k.owner !== this.me && k.owner !== this.handOf && !this.byCard.has(k.id) && !this.view.board) return;
    this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, k, touch: e.pointerType !== 'mouse' };
    try { this.felt.setPointerCapture(e.pointerId); } catch { /* egal */ }
    if (this.press.touch) { k.el.classList.add('lift'); play('lift'); }
  }
  move(e) {
    const p = this.press; if (!p || p.id !== e.pointerId) return; const dx = e.clientX - p.x; const dy = e.clientY - p.y;
    if (p.sweep) { this.stroke(p, e); return; }
    if (!p.drag) {
      if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy) * 1.2 && this.sweeps(p.k)) { p.sweep = [p.k]; p.k.el.classList.add('lift'); this.stroke(p, e); return; }
      const up = -dy > (p.touch ? 13 : 7) && -dy > Math.abs(dx) * (p.slid ? 0.8 : 0.5); const far = (!p.touch || this.view.board || p.k.owner == null || (p.k.owner !== this.me && dy > Math.abs(dx) * 0.8)) && Math.hypot(dx, dy) > 7;
      if ((up || far) && (this.byCard.has(p.k.id) || this.trials.has(p.k.id)) && !this.pending) { p.drag = true; this.dragging = p.k; p.run = this.view.board ? runOf(this, p.k) : [p.k, ...(this.byCard.get(p.k.id)?.[0].cards || []).filter((id) => id !== p.k.id).map((id) => this.cards.get(id)).filter(Boolean)]; p.run.forEach((c, i) => { c.el.classList.add('drag'); c.el.style.setProperty('--drag', String(i)); }); if (this.view.board && !this.plain) showAims(this, p.k); } else if (p.touch && Math.abs(dx) > 6) {
        const k = this.cardAt(e); if (k && k !== p.k && k.owner === p.k.owner) { p.k.el.classList.remove('lift'); p.k = k; k.el.classList.add('lift'); p.slid = true; p.x = e.clientX; p.y = e.clientY; play('lift'); buzz(4); } return;
      } else return;
    }
    for (const c of p.run) c.el.style.transform = `translate(${c.x + dx}px, ${c.y + dy}px) scale(${c.s})`; p.dy = dy; p.dx = dx;
  }
  up(e) {
    const p = this.press; if (!p || p.id !== e.pointerId) return; this.press = null; p.k.el.classList.remove('lift', 'drag'); this.dragging = null;
    if (p.sweep) { for (const c of p.sweep) c.el.classList.remove('lift'); const want = !this.byCard.get(p.k.id)?.[0].selected; this.strokes = { want, cards: p.sweep.map((c) => c.id) }; this.nextStroke(); return; }
    if (p.drag && this.view.board) {
      hideAims(this); for (const c of p.run) c.el.classList.remove('drag'); const a = dropAction(this, p.k, p.k.x + p.dx, p.k.y + p.dy);
      if (a) { this.act(a); return; }
      const wrong = this.plain && this.myTurn && !this.pending && dropZone(this, p.k, p.k.x + p.dx, p.k.y + p.dy); if (wrong) this.attempt(`?${p.k.id}>${wrong}`);
      if (this.lesson?.kind === 'do' && dropZone(this, p.k, p.k.x + p.dx, p.k.y + p.dy)) { play('error'); this.lesson.note = { de: 'Dort passt die Karte nicht hin. Das richtige Feld leuchtet grün.', en: 'The card does not fit there. The right place is marked in green.' }; this.drawInfo(); this.drawDock(); }
      if (Math.hypot(p.dx, p.dy) < 14) { this.tap(p.k); if (this.pending) return; }
      for (const c of p.run) c.el.style.transform = `translate(${c.x}px, ${c.y}px) rotate(${c.r}deg) scale(${c.s})`; return;
    }
    if (p.drag) {
      for (const c of p.run) c.el.classList.remove('drag');
      const acts = this.byCard.get(p.k.id); const y = p.k.y + p.dy;
      if (!acts && this.trials.has(p.k.id) && (y < this.handTop - 4 || p.dy < -this.ch * 0.55)) this.attempt(this.trials.get(p.k.id).id);
      const onto = this.legal.find((a) => a.drop?.card === p.k.id && this.near(this.zoneBox.get(a.drop.zone), p.k.x + p.dx, y)); if (onto) { this.act(onto); return; }   // z. B. Trumpf-Bube auf den Talon
      if (acts && this.drop(p.k, acts, p.k.x + p.dx, y)) return;
      if (acts && p.k.owner == null && y > this.handTop - this.ch * 0.4) { this.act(acts[0]); return; }   // Stapel oder offene Karte in die Hand gezogen
      if (acts && p.k.owner != null && p.k.owner !== this.me && p.dy > this.ch * 0.3) { this.act(acts[0]); return; }   // vom offenen Blatt des Partners in die Mitte gezogen
      if (acts && p.k.owner === this.me && (y < this.handTop - 4 || p.dy < -this.ch * 0.55)) { if (!p.slid && (acts.length === 1 || acts[0].cards)) { /* wer erst seitlich gerutscht ist, wählt nur aus */ this.act(acts[0]); return; } this.selected = p.k.id; this.remark(); this.drawDock(); }
      for (const c of p.run) c.el.style.transform = `translate(${c.x}px, ${c.y}px) rotate(${c.r}deg) scale(${c.s})`; return;
    }
    this.tap(p.k, p.slid, { x: e.clientX, y: e.clientY });
  }
  /** Hand mit sweep: Über mehrere Karten wischen wählt sie alle auf einmal, oder wieder ab, wenn die erste schon gewählt war. */
  sweeps(k) { return !this.pending && k.owner === this.me && this.byCard.get(k.id)?.[0].selected !== undefined && !!this.view.zones.find((z) => z.id === k.zone)?.sweep; }
  stroke(p, e) {
    const steps = Math.max(1, Math.ceil(Math.hypot(e.clientX - p.x, e.clientY - p.y) / 7)); const from = { x: p.x, y: p.y };   // schnelle Finger überspringen sonst Karten
    for (let i = 1; i <= steps; i++) { const k = this.cardAt({ clientX: from.x + (e.clientX - from.x) * i / steps, clientY: from.y + (e.clientY - from.y) * i / steps }); if (k && !p.sweep.includes(k) && this.sweeps(k)) { p.sweep.push(k); k.el.classList.add('lift'); play('lift'); buzz(4); } }
    p.x = e.clientX; p.y = e.clientY;
  }
  /** Schickt die gewischten Karten nacheinander, jede als gewöhnliches Antippen. */
  nextStroke() {
    const s = this.strokes; if (!s) return;
    while (s.cards.length) { const a = this.byCard.get(s.cards.shift())?.[0]; if (a && a.selected === !s.want) { this.act(a); return; } }
    this.strokes = null;
  }
  near(b, x, y) { return !!b && Math.abs(x - b.x) < b.w / 2 + this.cw * 0.3 && Math.abs(y - b.y) < b.h / 2 + this.ch * 0.3; }
  /** Karte auf ein Ziel gezogen: erst auswählen, dann gleich anlegen, abwerfen oder tauschen. */
  drop(k, acts, x, y) {
    if (acts.length !== 1 || acts[0].selected === undefined) return false;
    const goal = { zones: [], cards: [], at: Date.now() };
    for (const z of this.view.zones) {
      if (z.owner === this.me) continue; const b = this.zoneBox.get(z.id);
      if (this.near(b, x, y)) goal.zones.push(z.id);
      for (const c of z.cards) { const o = this.cards.get(c.id); if (o && Math.abs(x - o.x) < this.cw * o.s * 0.6 && Math.abs(y - o.y) < this.ch * o.s * 0.6) goal.cards.push({ id: c.id, d: Math.hypot(x - o.x, y - o.y) }); }
    }
    goal.cards = goal.cards.sort((a, b) => a.d - b.d).map((c) => c.id);
    if (!goal.zones.length && !goal.cards.length) return false;
    if (acts[0].selected) { const a = this.aim(goal); if (!a) return false; this.act(a); return true; }
    this.goal = goal; this.act(acts[0]); return true;
  }
  aim(goal) { return this.legal.find((a) => a.zone && goal.zones.includes(a.zone)) || goal.cards.map((id) => this.byCard.get(id)?.find((a) => a.selected !== true)).find(Boolean); }
  cancel() { const p = this.press; this.press = null; this.dragging = null; if (p) { hideAims(this); for (const c of p.run || p.sweep || [p.k]) c.el.classList.remove('lift', 'drag'); this.layout(); } }
  /**
   * Patience: Antippen bringt die Karte immer sofort an den besten Platz, denn jeder Zug lässt sich
   * zurücknehmen. Wer nach dem Zurücknehmen dieselbe Karte noch einmal antippt, bekommt das nächste Ziel.
   */
  tapBoard(k, at) {
    if (this.view.live) { this.tapLive(k, at); return; }
    if (this.pending || this.calm(at)) return; const all = this.byCard.get(k.id) || [];
    if (this.plain && !this.view.board.pair && this.tapPlain(k, all)) return;
    if (this.view.board.pair && this.tapPair(k, all)) return;
    if (!this.plain && this.tapChoose(k, all)) return;
    const tip = all.find((a) => a.id === this.tipCard || (this.lesson && this.wanted.has(a.id))); const acts = all.filter((a) => !a.drag); const old = this.tried;
    if (!acts.length && !tip) {
      const stock = k.zone === this.view.board.source; if (k.face == null && !stock) return; if (this.plain && this.trials.has(k.id)) { this.attempt(this.trials.get(k.id).id); k.el.classList.remove('nope'); void k.el.offsetWidth; k.el.classList.add('nope'); return; }
      k.el.classList.remove('nope'); void k.el.offsetWidth; k.el.classList.add('nope'); play('error'); const why = this.view.board.why?.[k.id]; if (why) this.drawDock(this.text(why)); if (stock || why) this.shakePrompt(); return;
    }
    if (old?.id !== k.id || old.zone !== k.zone || acts.every((a) => old.done.includes(a.id))) this.tried = { id: k.id, zone: k.zone, done: [] };
    const a = tip || acts.find((x) => !this.tried.done.includes(x.id)); this.tried.done.push(a.id); this.tapped = at && { ...at, t: Date.now() }; this.act(a);
  }
  /** Patience ohne Spielhilfe: Antippen wählt nur aus, das Ziel zeigt man selbst. Liefert false, wenn die Karte gar kein Ziel braucht (Stapel, umdrehen). */
  tapPlain(k, all) {
    const from = this.selected; if (from && from !== k.id) { this.sendTo(from, k.zone); return true; }
    if (k.face == null || k.zone === this.view.board.source || all.some((a) => !a.zone)) return false;
    this.selected = from ? null : k.id; play('tap'); this.remark(); return true;
  }
  /** Bringt die gewählte Karte zu einem Feld. Geht das nicht, zählt es als Fehlversuch. */
  sendTo(from, zone) { this.selected = null; const a = (this.byCard.get(from) || []).find((x) => x.zone === zone); if (a) this.act(a); else if (this.cards.get(from)?.zone !== zone) this.attempt(`?${from}>${zone}`); this.remark(); }
  /** Paare suchen (Pyramide): erst eine Karte antippen, dann ihren Partner. Liefert false, wenn die Karte allein gehen kann oder gar nicht. */
  tapPair(k, all) {
    const from = this.selected; const tip = all.find((a) => a.id === this.tipCard); hideAims(this);
    const hit = tip || (from && from !== k.id && (this.byCard.get(from) || []).find((a) => a.zone === k.zone));
    if (hit) { this.selected = null; this.act(hit); return true; }
    if (this.plain && from && from !== k.id && k.face != null) { this.attempt(`?${from}>${k.zone}`); return true; }
    this.selected = from === k.id || !all.some((a) => a.zone) ? null : k.id; this.remark();
    if (this.selected) { if (!this.plain) showAims(this, k); play('tap'); }
    this.targets(); return !!this.selected || from === k.id;
  }
  /** Aktionen mit choose: Antippen wählt die Karte nur aus und zeigt ihre Ziele. Ein Tipp auf ein Ziel legt sie dorthin, ein zweiter auf dieselbe Karte an das erste. */
  tapChoose(k, all) {
    const from = this.selected; const hit = from && from !== k.id && (this.byCard.get(from) || []).find((a) => a.zone === k.zone);
    if (hit) { this.selected = null; hideAims(this); this.act(hit); return true; }
    const acts = all.filter((a) => !a.drag); if (!acts.length || !acts[0].choose) { if (from) { this.selected = null; hideAims(this); this.remark(); this.targets(); } return false; }
    if (from === k.id || acts.some((a) => a.id === this.tipCard) || (this.lesson && acts.some((a) => this.wanted.has(a.id)))) { this.selected = null; hideAims(this); this.act(acts.find((a) => a.id === this.tipCard || (this.lesson && this.wanted.has(a.id))) || acts[0]); return true; }
    this.selected = k.id; this.remark(); showAims(this, k); this.targets(); play('tap'); return true;
  }
  /** Echtzeit: Ein Tipp legt sofort. Gemeint ist die Karte: Passt sie erst einen Augenblick später, geht sie dann. */
  tapLive(k, at) {
    const acts = this.byCard.get(k.id); if (acts) { this.wish = null; const tip = acts.find((a) => this.lesson && this.wanted.has(a.id)); this.act(tip || acts[0]); return; }
    if (k.face == null || (k.owner != null && k.owner !== this.me)) return;
    if (this.plain) { if (this.trials.has(k.id)) this.attempt(this.trials.get(k.id).id); } else if (k.owner === this.me) { this.wish = { id: k.id, at: Date.now() }; const why = this.view.board?.why?.[k.id] || this.view.why?.[k.id]; if (why && at) this.drawDock(this.text(why)); }
    if (this.view.board || k.owner === this.me) { k.el.classList.remove('nope'); void k.el.offsetWidth; k.el.classList.add('nope'); play('error'); }
  }
  /** Der zweite Klick eines Doppelklicks trifft sonst die gerade aufgedeckte Karte darunter. */
  calm(at) { const l = this.tapped; return Date.now() < (this.dealing || 0) || !!(at && l && Date.now() - l.t < 350 && Math.hypot(at.x - l.x, at.y - l.y) < 24); }
  shakePrompt() { this.promptEl?.classList.remove('shake'); void this.promptEl?.offsetWidth; this.promptEl?.classList.add('shake'); }
  tap(k, slid, at) {
    if (this.view.board) { this.tapBoard(k, at); return; }
    if (this.view.live && !(this.byCard.get(k.id)?.length > 1) && !slid) { this.tapLive(k, at); return; }
    const acts = this.byCard.get(k.id); const trial = !acts && this.plain && this.trials.get(k.id);
    if (trial && !this.pending) {
      if ((settings.tap === 'two' || slid) && this.selected !== k.id && !this.legal.some((a) => a.selected !== undefined)) { this.selected = k.id; play('tap'); this.remark(); this.drawDock(`${packs.cardLabel(k.id)}: ${tr('noch einmal tippen zum Spielen', 'tap again to play')}`); return; }
      this.attempt(trial.id); return;
    }
    if (!acts || this.pending) { if (this.myTurn && this.byCard.size && k.owner === this.me) { play('error'); const why = this.view.why?.[k.id]; if (this.tipNote || why) { this.tipNote = null; this.drawDock(why && this.text(why)); } this.shakePrompt(); } return; }
    if (acts.length === 1 && acts[0].selected !== undefined) { this.act(acts[0]); return; }
    const tip = this.legal.find((a) => a.id === this.tipCard); if (tip?.cards?.includes(k.id)) { this.act(tip); return; }
    if (acts[0].hidden && this.selected && (this.selected === k.id || (this.together(acts[0], this.selected) && this.together(acts[0], k.id)))) { this.act(acts[0]); return; }   // der zweite Tipp legt, was sich gehoben hat
    if (acts.length > 1 || acts[0].cards || (((settings.tap === 'two' && acts[0].tap !== 'one') || slid) && this.selected !== k.id)) {
      this.selected = this.selected === k.id ? null : k.id; play('tap'); this.remark(); if (this.lesson) this.lesson.note = null;   // der Hinweis galt der Karte davor
      this.drawDock(this.selected && acts.length === 1 ? `${acts[0].title || acts[0].label ? this.text(acts[0].title || acts[0].label) : packs.cardLabel(k.id)}: ${acts[0].title || (acts[0].label && !acts[0].hidden) ? tr('noch einmal tippen', 'tap again') : tr('noch einmal tippen zum Spielen', 'tap again to play')}` : null); return;
    }
    this.act(acts[0]);
  }
  /** Knopf gedrückt. Ein Doppeltipp darf nicht den Knopf auslösen, der gerade erst unter dem Finger erschienen ist. */
  push(a, e) {
    const at = { x: e.clientX, y: e.clientY, t: Date.now(), id: a.id }; const l = this.pushed;
    if (l && at.t - l.t < 380 && Math.hypot(at.x - l.x, at.y - l.y) < 40 && !((a.quiet || a.field) && a.id === l.id)) return;
    if ((a.info || a.cell) && this.choice !== a.id && !this.pending) {   // erst lesen, was es bedeutet, dann noch einmal tippen
      this.choice = a.id; if (this.lesson) this.lesson.note = null; this.drawDock(`${this.text(a.label)}: ${a.info ? `${this.text(a.info)} ` : ''}${tr('Noch einmal tippen, dann gilt es.', 'Tap again to confirm.')}`); if (this.keyboard) this.dock.querySelector(`[data-id="${CSS.escape(a.id)}"]`)?.focus({ preventScroll: true }); return;
    }
    this.pushed = at; if (a.local) a.local(); else this.act(a);
  }
  async act(a) {
    if (this.pending && !this.view.live) return; if (a.id[0] === '!' && this.view.tries?.some((x) => x.id === a.id)) { this.attempt(a.id); return; }
    if (a.confirm && !await confirmSheet(this.text(a.label || a.title || a.confirm), this.text(a.confirm), a.label ? this.text(a.label) : tr('Ja', 'Yes'))) return;
    if (this.view.live) { if (this.legal.some((x) => x.id === a.id)) { this.tipCard = this.tipNote = null; if (a.card) play('card'); this.acted = !!a.card; this.session.act(a.id); } return; }   // Echtzeit: Nichts wartet auf eine Antwort
    if (this.pending || !this.legal.some((x) => x.id === a.id)) return;
    this.pending = true; this.tipCard = this.tipNote = null; if (a.card) play('card'); this.acted = !!a.card; this.session.act(a.id); this.later(() => { if (this.pending) { this.pending = false; this.remark(); } }, 2500);
  }
  onKey(e) {
    this.keyboard = true;
    if (document.querySelector('.sheet-back, .reader') || e.target.matches?.('input, textarea')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { const a = this.legal.find((x) => x.undo); if (a) { e.preventDefault(); this.act(a); } return; }
    const el = document.activeElement; const k = [...this.cards.values()].find((c) => c.el === el);
    if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) { const code = e.key.toLowerCase(); const a = this.legal.find((x) => x.key === code); if (a && !(code === ' ' && (k || el?.matches?.('button')))) { e.preventDefault(); this.act(a); return; } }
    if ((e.key === 'Enter' || e.key === ' ') && k) { e.preventDefault(); const acts = this.byCard.get(k.id); if (acts?.length === 1 && !(this.plain && this.view.board)) this.act(acts[0]); else this.tap(k); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const list = [...this.cards.values()].filter((c) => c.el.tabIndex === 0 && this.byCard.has(c.id)).sort((a, b) => a.y > b.y + this.ch * 0.6 ? 1 : b.y > a.y + this.ch * 0.6 ? -1 : a.x - b.x); if (!list.length) return; const i = list.indexOf(k); list[(i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length].el.focus(); e.preventDefault(); }
    if (e.key === 'Escape') this.menu();
  }

  /* ------------------------------------------------------------ Ereignisse */
  point(seat) { if (seat === this.me || seat == null) { const b = this.dock.getBoundingClientRect(); const f = this.felt.getBoundingClientRect(); return { x: this.felt.clientWidth / 2, y: (b.height ? b.top - f.top : this.handTop) - 8 }; } const s = this.spots?.get(seat); return s ? { x: s.x, y: s.y + 56 } : this.center; }
  event(e) {
    if (e.type === 'fail' || e.type === 'foul') this.failed(e); else if (e.type === 'deal') { play('deal'); if (this.view.board) this.dealing = Date.now() + 700; } else if (e.type === 'flip') play('flip');
    else if (e.type === 'say') { if (e.seat !== this.me) this.bubble(e.seat, this.text(e.text)); play(hasSound(e.sound) ? e.sound : 'say'); } else if (e.type === 'trick') {
      const big = e.value >= 25; if (e.value > 0) this.float(e.seat, `+${halves(e.value)}`, big); play(big ? 'big' : 'trick');
      if (big) { this.quake(); if (e.seat !== this.me && Math.random() < 0.45) this.later(() => this.quip('trick', e.seat, 1), 250); }
    } else if (e.type === 'bonus') { if (e.big) this.later(() => this.quake(), 260); this.float(e.seat, `${this.text(e.text)}${e.value ? ` +${e.value}` : ''}`, true, 260); play(hasSound(e.sound) ? e.sound : 'bonus'); } else if (e.type === 'sound') { if (hasSound(e.name)) play(e.name); } else if (e.type === 'cheer') { play('win'); cheer(this, e.faces || []); }
  }
  /** Der Tisch bebt kurz: für große Stiche und besondere Augenblicke. */
  quake() { this.felt.classList.remove('shake'); void this.felt.offsetWidth; this.felt.classList.add('shake'); buzz(25); }
  float(seat, text, big, delay = 0) { this.later(() => { const p = this.point(seat); const el = h(`div.floaty${big ? '.big' : ''}`, { style: { left: `${clamp(70, p.x, this.felt.clientWidth - 70)}px`, top: `${p.y + (seat === this.me ? -20 : 26)}px`, fontSize: text.length > 9 ? 'calc(30px * var(--z2))' : null } }, text); this.felt.append(el); const half = el.offsetWidth / 2 + 6; const plate = seat !== this.me && this.view.table.players === 2 && this.plates.get(seat);   // zu zweit neben das Schild, da ist Platz
    el.style.left = `${clamp(half, p.x + (plate ? plate.offsetWidth / 2 + half : 0), this.felt.clientWidth - half)}px`; setTimeout(() => el.remove(), 1200 * Math.max(1, settings.pace ** 0.7)); }, delay); }
  bubble(seat, text, ms) {
    this.bubbles ||= new Map(); this.bubbles.get(seat)?.remove(); if (this.felt.classList.contains('tight')) for (const b of this.bubbles.values()) b.remove();   // enge Plätze: immer nur eine Blase
    const p = this.point(seat);
    const el = h('div.bubble.notch', text); this.felt.append(el); const w = el.offsetWidth / 2; el.style.left = `${clamp(w + 6, p.x, this.felt.clientWidth - w - 6)}px`; el.style.top = seat === this.me ? `${p.y - el.offsetHeight}px` : `${p.y}px`;
    const box = el.getBoundingClientRect(); for (const [s, b] of this.bubbles) { if (s === seat || !b.isConnected) continue; const o = b.getBoundingClientRect(); if (o.left < box.right && o.right > box.left && o.top < box.bottom && o.bottom > box.top) b.remove(); }
    this.bubbles.set(seat, el); setTimeout(() => el.remove(), (ms || Math.max(1500, text.length * 70)) * clamp(0.6, settings.pace, 2));
  }
  quip(kind, seat, chance) {
    if ([...(this.bubbles?.values() || [])].some((b) => b.isConnected)) return;   /* Geplauder verdeckt nie eine Ansage */
    if (this.session.kind !== 'local' || this.lesson || Math.random() > chance || (!this.view?.result && this.legal.some((a) => !a.card))) return; const list = this.session.seats.map((s, i) => i).filter((i) => i !== this.me && (seat == null || i === seat)); if (!list.length) return;
    const i = pickOne(list); const lines = this.seat(i).lines?.[kind]; if (lines?.length) { this.bubble(i, tx(pickOne(lines)), 2300); play('say'); }
  }

  /* ------------------------------------------------------------ Hilfen */
  showHint({ action, why }) {
    this.hintBtn.disabled = !this.myTurn; const a = this.legal.find((x) => x.id === action); if (!a) return; this.tipCard = action; play('bonus');
    const what = a.label || a.title ? (a.icon ? suitText(a.label, a.icon) : this.text(a.label || a.title)).trim().replace(/[.!?]+$/, '') : a.card ? packs.cardLabel(a.card) : tr('hier anlegen', 'add here'); const because = why ? `, ${this.text(why)}` : '';
    if (a.card) { this.selected = null; this.remark(); } if (this.view.board) { this.targets(); if (a.card) showAims(this, { id: a.card }, a); }
    this.tipNote = tr(`Tipp: ${what}${because}`, `Hint: ${what}${because}`); this.drawDock(this.tipNote);
  }
  showLast() {
    const l = this.view.lastTrick; if (!l) return; const s = sheet(tr('Letzter Stich', 'Last trick')); if (l.label) s.body.append(h('h3.section-t', { style: { textAlign: 'center' } }, this.text(l.label)));
    s.body.append(h('div.row', { style: { justifyContent: 'center', flexWrap: 'wrap', gap: '14px' } }, l.cards.map((c) => h('div.stack-v', { style: { justifyItems: 'center', gap: '6px' } }, h('div', { style: { width: '84px', height: `${84 * packs.cardRatio()}px`, ...packs.faceStyle(c.face), outline: c.by === l.winner ? '4px solid var(--brass)' : null } }), h('span.note', c.by === this.me ? tr('Du', 'You') : this.seat(c.by).name), c.note && h('b', this.text(c.note))))), h('p.note', { style: { textAlign: 'center' } }, l.winner === this.me ? tr('Der Stich ging an dich.', 'You won this trick.') : tr(`Der Stich ging an ${this.seat(l.winner).name}.`, `${this.seat(l.winner).name} won this trick.`)));
  }
  /** Welche Hausregeln gelten an diesem Tisch? */
  showRules() { const s = sheet(tr('Regeln an diesem Tisch', 'Rules at this table')); s.body.append(ruleList(this.manifest, this.view.table.options)); s.footer(btn(tr('Verstanden', 'Got it'), () => s.close(), 'gold')); }
  lessonMenu() {
    const s = sheet(`Tutorial: ${tx(this.session.lesson.name)}`); s.body.append(h('div.stack-v', btn(tr('Weiter lernen', 'Keep learning'), () => s.close(), 'gold big wide'), btn(tr('Lektion von vorn', 'Start this lesson over'), () => { s.close(); this.verdict?.remove(); this.verdict = null; this.session.step('restart'); }, 'wide'), btn(tr('Regeln nachlesen', 'Read the rules'), () => openRules(this.game), 'wide'), btn(tr('Einstellungen', 'Settings'), () => openSettings(this.app), 'wide'), btn(tr('Tutorial beenden', 'Leave the tutorial'), () => { s.close(); this.exit(); }, 'wide muted')), paceField(settings.pace, (v) => setSetting('pace', v)));
  }
  menu() {
    if (this.lesson) { this.lessonMenu(); return; }
    const s = sheet(tx(this.manifest.name)); const local = this.session.kind === 'local'; const nearby = !local && this.session.backend.nearby; const host = nearby && this.session.backend.host; const alone = local || this.session.seats.filter((x) => x.kind === 'human').length < 2;
    if (this.session.daily) s.body.append(goalNote(this.session.daily));
    s.body.append(h('div.stack-v', btn(tr('Weiterspielen', 'Keep playing'), () => s.close(), 'gold big wide'), local && this.view && !this.view.table.over && btn(this.session.daily ? tr('Von vorn', 'Start over') : tr('Neue Partie', 'New game'), async () => { s.close(); if (!(this.view.table.moves > 0) || await (this.session.daily ? confirmSheet(tr('Von vorn?', 'Start over?'), tr('Du bekommst dieselben Karten noch einmal. Das zählt als neuer Versuch.', 'You get the same cards again. This counts as a new try.'), tr('Von vorn', 'Start over')) : confirmSheet(tr('Neue Partie?', 'New game?'), tr('Die laufende Partie endet und zählt nicht. Es geht mit denselben Einstellungen weiter.', 'This game ends and does not count. The new one uses the same settings.'), tr('Neu geben', 'Deal again')))) this.app.again(this.session); }, 'wide'), btn(tr('Regeln nachlesen', 'Read the rules'), () => { s.close(); openRules(this.game); }, 'wide'), btn(tr('Einstellungen', 'Settings'), () => { s.close(); openSettings(this.app); }, 'wide'), !local && !nearby && this.app.saal.ready && btn(tr('Chat für alle', 'Public chat'), () => { s.close(); openSaal(this.app); }, 'wide'),
      local ? btn(tr('Speichern und zum Regal', 'Save and go to the shelf'), () => { s.close(); this.exit(); }, 'wide muted') : btn(host ? tr('Tisch schließen', 'Close the table') : tr('Partie verlassen', 'Leave the game'), async () => { s.close(); if (this.view?.table.over && !host || await confirmSheet(host ? tr('Tisch schließen?', 'Close the table?') : tr('Partie verlassen?', 'Leave the game?'), host ? hostLeaves() : nearby ? tr('Eine KI übernimmt deinen Platz.', 'An AI takes over your seat.') : tr('Eine KI übernimmt deinen Platz. Die Partie zählt für dich als letzter Platz.', 'An AI takes over your seat. The game counts as last place for you.'), host ? tr('Schließen', 'Close') : tr('Verlassen', 'Leave'))) this.exit(); }, 'wide red')));
    if (alone) s.body.append(paceField(settings.pace, (v) => setSetting('pace', v)));   // zu mehreren gibt der Tisch das Tempo vor
    const fixed = !local && this.session.lobby.help !== 'frei' ? this.session.lobby.help : null;   // am Online-Tisch kann eine Stufe für alle gelten
    if (fixed) s.body.append(h('p.note', tr(`Spielhilfe an diesem Tisch: ${helpName(fixed)}, für alle gleich.`, `Game help at this table: ${helpName(fixed)}, the same for everyone.`))); else s.body.append(helpField(settings.help, (v) => { setSetting('help', v); this.session.setHelp(v); }, this.manifest));
    if (this.manifest.options?.length) s.body.append(h('h3.section-t', tr('Regeln an diesem Tisch', 'Rules at this table')), ruleList(this.manifest, this.view?.table.options || {}));
    if (this.view?.table.totals && this.view.table.rounds > 1) s.body.append(h('h3.section-t', tr('Zwischenstand', 'Standings')), this.totals());
  }
  problem(e) {
    this.pending = false; if (this.view) { this.remark(); if (this.view.live) this.layout(); }   // Echtzeit: Eine gezogene Karte, der jemand zuvorkam, geht zurück an ihren Platz
    if (e.code === 'crash') { toast(this.game.imported ? tr('Das importierte Spiel ist abgestürzt. Prüfe das Paket mit dem Prüfwerkzeug.', 'The imported game crashed. Check the pack with the checker tool.') : tr('Etwas ist schiefgegangen. Der Spielstand ist gespeichert.', 'Something went wrong. Your game is saved.'), true); console.error(e.detail); this.exit(); return; }
    if (e.code !== 'stale' && e.code !== 'illegal') toast(errorText(e), true);
  }

  /* ------------------------------------------------------------ Abrechnung */
  /** Strafpunkte (Hearts) rechnet das Spiel als Minus, angezeigt werden sie als Plus: Wer wenig hat, liegt vorn. */
  shown(points) { return this.manifest.penalty ? 0 - points : points; }
  /** Was gezählt wird. Hängt es von den Hausregeln ab, sagt es das Ergebnis (result.unit). */
  unit(other = tr('Gesamt', 'Total')) { return tx(this.view.result?.unit || this.game.unit) || other; }
  totals(extra) {
    const t = this.view.table; const r = this.view.result; const { down } = this.view; const max = Math.max(...t.totals); const order = t.totals.map((_, i) => i).sort((a, b) => t.totals[b] - t.totals[a]);
    return h('table.v-table', h('thead', h('tr', h('th', tr('Spieler', 'Player')), r && t.rounds > 1 && h('th', tr('Runde', 'Round')), h('th', down ? tr('Noch', 'Left') : this.unit()))), h('tbody', order.map((i) => h(`tr${t.over && t.totals[i] === max ? '.first' : ''}`, h('td', h('div.row', h('img.portrait', { src: this.seat(i).url, alt: '' }), h('span', i === this.me ? tr('Du', 'You') : this.seat(i).name))), r && t.rounds > 1 && h('td', signed(this.shown(r.points[i]))), h('td', num(down ? Math.max(0, down - t.totals[i]) : this.shown(t.totals[i])))))), extra);
  }
  showVerdict(again) {
    const v = this.view; const r = v.result; if (!r) return; this.verdict?.remove(); const over = v.table.over; const won = r.winners?.includes(this.me); const t = v.table;
    const body = h('div.body'); const foot = h('footer'); const box = h('div.verdict', { role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('Abrechnung', 'Scoring') }, h('div.sheet.pop', h('span'), body, foot)); this.verdict = box; this.el.append(box); closeSheets();
    const aside = !won && r.aside?.includes(this.me);   // hat ausgesetzt: weder gewonnen noch verloren
    const head = r.heads?.[this.me];   // eigene Überschrift je Sitz
    if (head) body.append(h(`h2.v-title${won || aside ? '' : '.lost'}`, this.text(head)), h('p.v-sub', this.text(r.title))); else if (r.winners?.length && !aside) body.append(h(`h2.v-title${won ? '' : '.lost'}`, won ? tr('Gewonnen!', 'You won!') : tr('Verloren', 'You lost')), h('p.v-sub', this.text(r.title))); else body.append(h('h2.v-title', this.text(r.title))); const lines = h('div.v-lines'); body.append(lines);
    const rest = () => { if (box.done) return; box.done = true; if (r.total != null) { lines.append(h('div.v-line.total', h('span', r.totalSeat == null || r.totalSeat === this.me ? tr('Ergebnis', 'Result') : tr(`Ergebnis für ${this.seat(r.totalSeat).name}`, `Result for ${this.seat(r.totalSeat).name}`)), h('b', String(r.total).replace(/^-/, '−')))); } for (const n of r.notes || []) lines.append(h('p.note', { style: { padding: '4px 10px 0' } }, this.text(n))); this.finish(body, foot, over, won, t); };
    if (again || !settings.motion || !r.lines?.length) { for (const l of r.lines || []) lines.append(h('div.v-line', h('span', this.text(l.label)), h('b', this.text(l.value)))); rest(); return; }
    let i = 0; const next = () => { if (!box.isConnected || box.done) return; if (i < r.lines.length) { const l = r.lines[i]; lines.append(h('div.v-line', h('span', this.text(l.label)), h('b', this.text(l.value)))); play('count', i); i++; this.later(next, 330 * clamp(0.3, settings.pace, 2.2)); } else rest(); };
    box.addEventListener('pointerdown', () => { if (box.done) return; while (i < r.lines.length) { const l = r.lines[i++]; lines.append(h('div.v-line', h('span', this.text(l.label)), h('b', this.text(l.value)))); } rest(); }, { once: true });
    this.later(next, 280);
  }
  /** Abrechnung kurz beiseite, um den Tisch noch einmal anzusehen. */
  peek(body, box) {
    if (this.view.board) return;
    body.append(h('div.peek', btn(tr('Tisch ansehen', 'Look at the table'), () => { const back = btn(tr('Zur Abrechnung', 'Back to the scoring'), () => { box.classList.remove('away'); back.remove(); }, 'gold'); back.classList.add('comeback'); box.classList.add('away'); this.el.append(back); back.focus({ preventScroll: true }); }, 'muted small')));
  }
  /** Chat gleich in der Abrechnung, wenn noch andere Leute am Tisch sitzen. */
  talk(body) {
    this.endChat = null; if (!this.session.can.chat || this.session.lobby.seats.filter((s) => s.kind === 'human').length < 2) return;
    if (this.chat) this.toggleChat(); this.unread = 0; this.chatBadge.hidden = true; this.endChat = endChat(this.session, this.app.chatLog, this.muted); body.append(this.endChat);
  }
  /** Erfolge und Tagesaufgabe eintragen. end fehlt, solange die Partie noch läuft. */
  reward(mark, end) {
    const { feats, title } = this.view.result; const { daily, seats, kind } = this.session; const help = this.view.table.help || {}; const won = !!end?.champion; const ai = (seats || []).filter((s) => s.kind === 'ai');
    const t = daily && dayTask(daily.key, daily.kind); const extra = !!daily && finishExtra(daily, feats?.[this.me]);
    const day = end && daily ? finishDay(daily, { won: reached(t, { me: this.me, totals: end.t.totals, winners: this.view.result.winners, teams: end.t.teams }), points: end.t.totals[this.me], text: end.t.players === 1 && typeof title === 'object' ? title : null }) : null;
    this.news = { mark, day, extra, ...award(this.game, feats?.[this.me], end && { won, strong: ai.some((s) => s.level >= 3), profi: ai.some((s) => s.level === 4), clean: help.mode !== 'aktiv' && !help.fails?.[this.me] && end.t.moves > 0, online: kind !== 'local' }) };
    if (extra || this.news.list.length || this.news.rewards.length) this.later(() => play('bonus'), 700);
  }
  finish(body, foot, over, won, t) {
    const { winners, aside } = this.view.result; play(won ? 'win' : winners?.length && !aside?.includes(this.me) ? 'lose' : 'trick'); if (won) theme('sieg');
    const local = this.session.kind === 'local'; const { daily } = this.session; const mark = `${t.round}/${t.moves}`; const seen = this.news?.mark === mark;   // nur einmal je Runde werten, auch wenn die Abrechnung neu gezeichnet wird
    if (over) {
      const max = Math.max(...t.totals); const alone = t.players === 1; const ahead = t.totals.map((_, i) => i).filter((i) => t.totals[i] === max); const tie = new Set(ahead.map((i) => (t.teams ? t.teams[i] : i))).size > 1; const champion = alone ? (t.rounds > 1 ? t.totals[0] > 0 : won) : t.totals[this.me] === max; const others = t.totals.filter((_, i) => i !== this.me && !(t.teams && t.teams[i] === t.teams[this.me])); const prize = this.view.result.pay; const gain = (Array.isArray(prize) ? prize[this.me] : prize) ?? Math.round(t.totals[this.me] - others.reduce((a, b) => a + b, 0) / Math.max(1, others.length));
      if (t.rounds > 1) { const sub = body.querySelector('.v-sub'); if (sub) { const mark = sub.textContent.includes(':') ? ',' : ':'; sub.textContent = tr(`Letzte Runde${mark} ${sub.textContent}`, `Last round${mark} ${sub.textContent}`); } body.querySelector('.v-title').replaceWith(h(`h2.v-title${champion ? '' : '.lost'}`, alone ? `${signed(t.totals[0])} ${this.unit(tr('Punkte', 'points'))}` : tie && champion ? tr('Gleichstand an der Spitze!', 'A tie at the top!') : t.teams ? (champion ? tr('Ihr gewinnt die Partie!', 'Your team wins the game!') : tr(`${ahead.map((i) => this.seat(i).name).join(' und ')} gewinnen die Partie.`, `${ahead.map((i) => this.seat(i).name).join(' and ')} win the game.`)) : champion ? tr('Du gewinnst die Partie!', 'You win the game!') : tr(`${this.seat(t.totals.indexOf(max)).name} gewinnt die Partie.`, `${this.seat(t.totals.indexOf(max)).name} wins the game.`))); }
      const spot = h('div.v-spot'); body.append(spot); if (!alone || t.rounds > 1) body.append(this.totals());
      if (!this.recorded) {
        this.recorded = true; const paid = Math.max(gain, -Math.min(20, Math.max(0, purse.get() - 20))); this.paid = paid; purse.add(paid);
        if (local) { const old = stats.get(this.game.id).best; stats.record(this.game.id, { points: t.totals[this.me], won: champion, rounds: t.rounds, level: Math.max(...this.session.seats.map((s) => s.level || 0)) }); this.record = old != null && t.totals[this.me] > old && (!alone || won); }
      }
      const pay = this.paid; const pile = packs.coinsFor(Math.abs(pay)).flatMap((c) => Array.from({ length: Math.min(c.n, 6) }, () => c.url)).slice(0, 12);
      if (pay) body.append(h('div.payout', h('span.pile', pile.map((u, i) => h('img', { src: u, alt: '', style: { animationDelay: `${i * 60}ms` } }))), h('span', pay >= 0 ? tr(`Du bekommst ${num(pay)} ${currency()}`, `You collect ${num(pay)} ${currency()}`) : tr(`Du zahlst ${num(-pay)} ${currency()}`, `You pay ${num(-pay)} ${currency()}`)))); if (pile.length) play('coin');
      if (!seen) this.reward(mark, { champion: alone || t.rounds === 1 ? won : champion && !tie, t }); add(spot, [this.news.day && dayLine(daily, this.news.day), daily && extraLine(daily, this.news.extra, true), newsLines(this.news)]);
      if (this.record && !daily) body.append(h('p', { style: { textAlign: 'center', color: 'var(--mint)' } }, tr('Dein neuer Rekord!', 'Your new record!')));
      if (this.match?.unrated) body.append(h('p.note', { style: { textAlign: 'center' } }, tx(this.match.unrated.text)));
      const rate = this.match?.rating?.find((x) => x.seat === this.me); if (rate) body.append(h('p', { style: { textAlign: 'center' } }, tr(`Wertung ${rate.before} auf ${rate.after} (${signed(rate.after - rate.before)})`, `Rating ${rate.before} to ${rate.after} (${signed(rate.after - rate.before)})`)));
      this.later(() => { const w = t.totals.indexOf(max); if (w !== this.me) this.quip('win', w, 1); else this.quip('lose', null, 1); }, 500);
      this.talk(body); this.peek(body, this.verdict); foot.append(this.session.lobby?.circle ? btn(tr('Zur Runde', 'To the circle'), async () => { const { id } = this.session.lobby.circle; await this.exit(); (await import('./runden.js')).openCircle(this.app, id); }, 'muted') : btn(tr('Zum Regal', 'To the shelf'), () => this.toShelf(), 'muted'), daily && this.news.day.done ? btn(tr('Teilen', 'Share'), () => share(daily.key), 'gold') : local ? btn(daily ? tr('Noch einmal', 'Try again') : tr('Noch eine Partie', 'Play again'), () => this.app.again(this.session), 'gold') : this.session.lobby.tournament ? btn(tr('Zum Turnier', 'To the tournament'), async () => { const { id } = this.session.lobby.tournament; await this.exit(); (await import('./turniere.js')).openTournament(this.app, id); }, 'gold') : btn(tr('Revanche', 'Rematch'), () => this.rematch(), 'gold'));
      foot.lastChild.focus({ preventScroll: true });
    } else {
      if (!seen) this.reward(mark, null); const plus = daily && extraLine(daily, this.news.extra); if (plus) body.append(plus); body.append(...newsLines(this.news), this.totals());
      if (this.deadline) { const el = h('p.note', { style: { textAlign: 'center' } }); body.append(el); const tick = () => { if (!el.isConnected) return; const n = Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000)); el.textContent = tr(`Weiter geht es spätestens in ${n} Sekunden.`, `Going on in ${n} seconds at the latest.`); this.later(tick, 500); }; this.later(tick, 0); }
      this.talk(body); this.peek(body, this.verdict); const b = btn(tr('Nächste Runde', 'Next round'), () => { b.disabled = true; if (!local) b.textContent = tr('Warte auf die anderen …', 'Waiting for the others …'); this.session.next(); }, 'gold big'); foot.append(b); b.focus({ preventScroll: true });
    }
  }
  lobbyChanged() {
    this.session.lobby.seats.forEach((s, i) => { const old = this.names[i]; if (old && old.kind === 'human' && s.kind === 'ai' && this.view && !this.view.table.over) toast(tr(`${old.name} hat den Tisch verlassen. ${s.name} spielt weiter.`, `${old.name} left the table. ${s.name} takes over.`)); }); this.names = this.session.lobby.seats.map((s) => ({ kind: s.kind, name: s.name })); this.banner();
    if (this.view) { this.drawPlates(); this.layout(); } if (this.session.lobby.state === 'open' && !this.asked && this.view?.table.over) { this.asked = true; toast(tr('Revanche gewünscht! Tippe auf „Revanche“, um dabei zu sein.', 'Rematch wanted! Tap “Rematch” to join in.')); } if (this.session.lobby.state === 'playing') this.asked = false; }

  /** Allein gegen KI geht es sofort weiter, mit anderen zurück in den Warteraum. */
  async rematch() {
    const l = this.session.lobby; const b = this.session.backend;
    if (b.nearby || l.seats.filter((s) => s.kind === 'human').length > 1) { b.rematch(); this.app.toLobby(this.session); return; }
    const again = { game: l.game, players: l.players, options: l.options, rounds: l.rounds, bots: l.seats.filter((s) => s.kind === 'ai').map((s) => ({ character: s.character, level: s.level })) };
    this.dispose(); this.session.leave(); try { await b.solo(again); this.app.enterLobby(); } catch (e) { toast(errorText(e), true); this.app.home(this.game.id); }
  }

  /* ------------------------------------------------------------ Chat */
  toggleChat() { if (this.chat) { this.chat.remove(); this.chat = null; return; } this.unread = 0; this.chatBadge.hidden = true; this.chat = chatPanel(this.session, this.app.chatLog, this.muted, () => this.toggleChat()); this.el.append(this.chat); }
  gotChat(m) {
    this.app.chatLog.push(m); if (this.muted.has(m.from.id)) return; const text = this.app.chatText(m, this.manifest); if (m.from.seat != null && this.view) { this.bubble(m.from.seat, text, 3200); play('say'); }
    const end = this.endChat?.isConnected && !this.verdict?.classList.contains('away'); if (this.endChat) { this.endChat.refresh(); if (m.from.id === this.session.backend.you?.id) this.endChat.scrollIntoView({ block: 'nearest' }); else if (end && this.endChat.getBoundingClientRect().top > this.verdict.querySelector('footer').getBoundingClientRect().top - 30) toast(`${m.from.name}: ${text}`, false, () => this.endChat?.scrollIntoView({ block: 'nearest' })); }   // steht noch weiter unten
    if (this.chat) this.chat.refresh(); else if (!end && m.from.id !== this.session.backend.you?.id) { this.unread = (this.unread || 0) + 1; this.chatBadge.textContent = String(this.unread); this.chatBadge.hidden = false; }
  }

  /** Nach der Partie. Wer den Tisch auf seinem Handy hat, wird vorher gefragt. */
  async toShelf() {
    if (this.session.backend?.host && this.session.lobby.seats.filter((s) => s.kind === 'human').length > 1 && !await confirmSheet(tr('Tisch schließen?', 'Close the table?'), hostLeaves(), tr('Schließen', 'Close'))) return;
    this.exit();
  }
  exit(leave = true) { if (this.lesson) leaveLesson(this); this.dispose(); if (leave) this.session.leave(); return this.app.home(this.game.id); }
  dispose() { packs.forGame(null); this.offBack(); for (const f of this.off) f(); this.ro.disconnect(); clearInterval(this.clock); for (const t of this.timers) clearTimeout(t); removeEventListener('keydown', this.keys); this.el.remove(); }
}
