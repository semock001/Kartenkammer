/*
 * Spielt mit zwei Android-Emulatoren eine Partie über (virtuelles) Bluetooth.
 *   node android/test/zwei-handys.mjs <apk> <ordner-für-bilder>
 * Beide Emulatoren müssen laufen. Gesteuert wird über adb und die Fernsteuerung der WebView.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const [apk, out = 'bilder'] = process.argv.slice(2);
const APP = 'io.github.semock001.kartenkammer.test'; const MAIN = 'io.github.semock001.kartenkammer.MainActivity';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const started = Date.now(); const say = (...a) => console.log(`[${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s]`, ...a);

class Phone {
  constructor(serial, name, port) { this.serial = serial; this.name = name; this.port = port; this.nr = 0; this.waiting = new Map(); this.console = []; }
  adb(...args) { return execFileSync('adb', ['-s', this.serial, ...args], { maxBuffer: 1 << 26, timeout: args[0] === 'install' ? 180000 : 40000, stdio: ['ignore', 'pipe', 'pipe'] }); }
  sh(cmd) { return this.adb('shell', cmd).toString().trim(); }
  /** Bild, dazu ins Protokoll, was die Seite gerade zeigt und ob etwas übersteht. */
  async look(name) {
    this.shot(name);
    say(name, this.name, await this.eval(`(() => { const d = document.documentElement; const over = [...document.querySelectorAll('button, .card, h1, h2')].filter((e) => { const r = e.getBoundingClientRect(); return e.offsetParent && r.width && (r.left < -2 || r.right > innerWidth + 2) && !e.closest('.chips, .quick, .shelf, .hand, .board'); }).length;
      return innerWidth + '×' + innerHeight + ' @' + devicePixelRatio + ', breit ' + d.scrollWidth + ', übersteht ' + over + ': ' + ([...document.querySelectorAll('.sheet')].at(-1) || document.querySelector('#app')).innerText.replace(/\\s+/g, ' ').slice(0, 260); })()`));
  }
  shot(name) { writeFileSync(`${out}/${name}-${this.name}.png`, this.adb('exec-out', 'screencap', '-p')); }

  /** Verbindet sich mit der Seite in der App. */
  async attach() {
    for (let i = 0; i < 180; i++) {
      try {
        const pid = this.sh(`pidof ${APP}`); if (!pid) throw new Error('App läuft nicht');
        this.adb('forward', `tcp:${this.port}`, `localabstract:webview_devtools_remote_${pid}`);
        const page = (await (await fetch(`http://127.0.0.1:${this.port}/json`)).json()).find((p) => p.type === 'page' && p.url.startsWith('https://'));
        if (!page) throw new Error('keine Seite');
        this.ws?.close(); this.ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, fail) => { this.ws.onopen = ok; this.ws.onerror = () => fail(new Error('ws')); });
        this.ws.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.id) { this.waiting.get(m.id)?.(m); this.waiting.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') this.note(`FEHLER ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
          else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) this.note(`${m.params.type} ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
          else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') this.note(`${m.params.entry.text} ${m.params.entry.url || ''}`);
        };
        await this.call('Runtime.enable'); await this.call('Log.enable');
        await this.until('document.querySelector("nav.bar .btn")', 'Startseite'); return;
      } catch (e) { if (i === 179 || /not found/.test(String(e.stderr))) throw e; await sleep(1000); }
    }
  }
  note(text) { if (/navigator\.vibrate|\/health/.test(text)) return; this.console.push(text); say(`${this.name}:`, text.slice(0, 400)); }
  /** Was steht gerade vorn? Android friert Apps im Hintergrund ein, dann antwortet die Seite nicht. */
  wake() { try { say(this.name, 'antwortet nicht. Vorn:', this.sh('dumpsys activity activities | grep -m2 -E "ResumedActivity|mFocusedApp"; dumpsys window | grep -m1 mCurrentFocus; dumpsys power | grep -m1 mWakefulness; pidof ' + APP + ' || true').replace(/\s+/g, ' ')); this.shot(`stumm-${Date.now() % 1e5}`); this.sh('input keyevent KEYCODE_WAKEUP; am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS || true'); this.start(); } catch (e) { say(this.name, String(e).slice(0, 200)); } }
  call(method, params = {}) { const id = ++this.nr; return new Promise((ok, fail) => { const hurry = setTimeout(() => this.wake(), 15000); const t = setTimeout(() => fail(new Error(`${this.name}: ${method} antwortet nicht`)), 75000); this.waiting.set(id, (m) => { clearTimeout(t); clearTimeout(hurry); ok(m); }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expression) {
    const { result } = await this.call('Runtime.evaluate', { expression: `(async () => (${expression}))()`, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(`${this.name}: ${result.exceptionDetails.exception?.description || result.exceptionDetails.text}\n${expression}`);
    return result.result.value;
  }
  async until(expression, what, limit = 90000) {
    const end = Date.now() + limit;
    while (Date.now() < end) { if (await this.eval(`!!(${expression})`)) return; await sleep(300); }
    this.shot(`fehlt-${what.replace(/\W+/g, '-')}`); throw new Error(`${this.name}: ${what} kommt nicht`);
  }
  async click(label, limit) {
    const find = `[...document.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent && b.textContent.trim() === ${JSON.stringify(label)}).at(-1)`;
    await this.until(find, `Knopf „${label}“`, limit); await this.eval(`(${find}).click()`);
  }
  /** Tippt im Fenster von Android auf „Zulassen“. */
  async allow() {
    for (let i = 0; i < 15; i++) {
      const xml = this.sh('uiautomator dump /sdcard/w.xml >/dev/null 2>&1; cat /sdcard/w.xml 2>/dev/null; rm -f /sdcard/w.xml'); const m = /resource-id="[^"]*permission_allow[^"]*"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(xml);
      if (m) { this.shot('erlaubnis'); const [x1, y1, x2, y2] = m.slice(1).map(Number); this.sh(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`); return true; }
      await sleep(700);
    }
    // Das Fenster ließ sich nicht lesen: Rechte von außen geben und das Fenster schließen
    for (const r of ['SCAN', 'ADVERTISE', 'CONNECT']) this.sh(`pm grant ${APP} android.permission.BLUETOOTH_${r}`);
    this.sh('input keyevent KEYCODE_BACK'); await sleep(1500); if (!await this.eval('!!document.querySelector(".sheet")')) await this.click('Am selben Ort'); return 'von außen';
  }
  start() { this.sh(`am start -W -n ${APP}/${MAIN}`); }
}

const serials = execFileSync('adb', ['devices']).toString().split('\n').slice(1).map((l) => l.split('\t')).filter((l) => l[1]?.trim() === 'device').map((l) => l[0]);
if (serials.length < 2) throw new Error(`Zwei Emulatoren nötig, gefunden: ${serials}`);
const anna = new Phone(serials[0], 'anna', 9301); const ben = new Phone(serials[1], 'ben', 9302); const both = [anna, ben];

try {
  for (const p of both) {
    say(p.name, p.serial, 'Android', p.sh('getprop ro.build.version.release'), 'API', p.sh('getprop ro.build.version.sdk'), p.sh('dumpsys package com.google.android.webview | grep versionName | head -1'));
    p.sh('cmd bluetooth_manager enable || svc bluetooth enable'); p.sh('settings put global stay_on_while_plugged_in 7; settings put system screen_off_timeout 1800000; wm dismiss-keyguard');
    if (process.env.KK_WEBVIEW) p.sh(`echo 'webview ${process.env.KK_WEBVIEW}' > /data/local/tmp/webview-command-line; chmod 644 /data/local/tmp/webview-command-line`);   // Emulatoren ohne Grafikkarte stürzen bei WebGL gern ab
    if (+p.sh('getprop ro.build.version.sdk') < 35) try { p.sh('pm disable-user --user 0 com.google.android.gms'); } catch { /* ohne Google-Dienste */ }   // sie aktualisieren sich hier mitten im Test und reißen dabei die App mit
    p.adb('install', '-r', '-t', apk); if (p === ben) for (const x of ['SCAN', 'ADVERTISE', 'CONNECT']) p.sh(`pm grant ${APP} android.permission.BLUETOOTH_${x}`);   // Anna wird gefragt, Ben hat schon alles erlaubt
    p.sh('logcat -c'); p.start(); await p.attach();
    await p.eval(`(localStorage.clear(), localStorage.setItem('kartenkammer.settings', JSON.stringify({ lang: 'de', motion: false })))`);   // wie beim ersten Besuch, auch im zweiten Versuch
    await p.call('Page.reload'); await sleep(1500); await p.attach(); await p.until('document.querySelector(".welcome")', 'Begrüßung'); await p.look('01-start'); await p.click('Los geht’s'); await p.until('[...document.querySelectorAll("nav.bar button")].some((b) => b.textContent.trim() === "Online")', 'Online am Regal');
  }
  say('Hallo:', JSON.stringify(await anna.eval(`import('./app/nearby/bridge.js').then(({ bridge }) => bridge.info)`)), 'Sprache', await anna.eval('navigator.language'), 'Browser', await anna.eval('navigator.userAgent'));

  const enter = async (p, name) => {
    await p.click('Am selben Ort'); await p.until('document.querySelector(".sheet input.input")', 'Namensfrage'); await p.look('02-name');
    await p.eval(`(() => { const i = document.querySelector('.sheet input.input'); i.value = ${JSON.stringify(name)}; i.dispatchEvent(new Event('input')); })()`); await p.click('Weiter');
    if (p === anna) say(p.name, 'Erlaubnis gefragt:', await p.allow()); await p.until('document.querySelector(".sheet .empty, .sheet .lobby-row")', 'Suche');
  };
  await enter(anna, 'Anna'); await sleep(1500); await anna.look('03-suche'); await anna.click('Tisch anbieten');
  await anna.eval(`(() => { const s = [...document.querySelectorAll('.sheet select')].at(-1); s.value = 'mau-mau'; s.dispatchEvent(new Event('change')); })()`); await sleep(400); await anna.eval(`[...document.querySelectorAll('.sheet button')].filter((b) => b.textContent.trim() === '1').at(-1)?.click()`); await anna.look('04-tisch');
  await anna.click('Anbieten'); await anna.until('document.querySelector(".seat")', 'Warteraum'); await sleep(2500); await anna.look('05-warteraum');
  say('Schild:', await anna.eval(`import('./app/app.js').then(({ app }) => JSON.stringify(app.backend.offered))`));

  await enter(ben, 'Ben'); await ben.until('document.querySelector(".lobby-row")', 'Tisch in der Liste', 60000); await ben.look('06-gefunden');
  const t0 = Date.now(); await ben.click('Beitreten'); await ben.until('document.querySelector(".seat")', 'Platz am Tisch', 60000); say(`Ben sitzt nach ${Date.now() - t0} ms`); await sleep(800); for (const p of both) await p.look('07-zusammen');
  await anna.click('Partie starten'); for (const p of both) await p.until('document.querySelector(".hand, .t-hand, .felt")', 'Tisch'); await sleep(5000); for (const p of both) await p.look('08-spiel');

  // Beide spielen von selbst irgendetwas Erlaubtes. Gemessen wird, wie lange ein Zug bis zum anderen Handy und zurück braucht.
  const play = (p, wait) => p.eval(`import('./app/app.js').then(({ app }) => {
    const s = app.table.session; const w = globalThis.probe = { moves: 0, over: false, times: [], states: [] }; let sent = 0;
    const go = (m) => { if (sent) { w.times.push(Math.round(performance.now() - sent)); sent = 0; } if (m.view.table.over) { w.over = true; return; } if (m.view.result) { setTimeout(() => s.next(), 1500); return; }
      if (m.legal.length && m.view.turns.includes(m.seat)) setTimeout(() => { sent = performance.now(); w.moves += 1; const good = m.legal.filter((a) => !/^(draw|zieh)/.test(a.id)); const from = good.length ? good : m.legal; s.act(from[Math.floor(Math.random() * from.length)].id); }, ${wait}); };
    s.on('game', go); s.on('status', (x) => w.states.push(x)); go(s.last); return true; })`);
  await play(anna, 1500); await play(ben, 1500); await sleep(8000);
  const probe = (p) => p.eval('globalThis.probe'); say('Züge:', (await probe(anna)).moves, (await probe(ben)).moves);

  say('Gastgeberin legt die App in den Hintergrund'); anna.sh('input keyevent KEYCODE_HOME'); const before = (await probe(ben)).moves; await sleep(15000); const after = (await probe(ben)).moves; anna.shot('09-hintergrund'); ben.shot('09-hintergrund');
  say(`Ben hat im Hintergrundbetrieb ${after - before} Züge gemacht`, 'Dienst:', anna.sh(`dumpsys activity services ${APP} | grep -c isForeground=true || true`)); anna.start(); await sleep(1500);

  if (!(await probe(ben)).over) {
    say('Bens Bluetooth fällt aus'); ben.sh('cmd bluetooth_manager disable || svc bluetooth disable'); await ben.until(`globalThis.probe.states.includes('lost')`, 'Verbindung weg', 40000); await sleep(3000); for (const p of both) await p.look('10-funkloch');
    ben.sh('cmd bluetooth_manager enable || svc bluetooth enable'); const t1 = Date.now(); await ben.until(`globalThis.probe.states.at(-1) === 'online'`, 'Verbindung wieder da', 90000); say(`wieder da nach ${Date.now() - t1} ms`); await sleep(1500); for (const p of both) await p.look('11-wieder-da');
  }
  for (const p of both) await p.until('globalThis.probe.over', 'Ende der Partie', 240000); await sleep(2500); for (const p of both) await p.look('12-ende');
  const times = (await probe(ben)).times.sort((a, b) => a - b); say(`Antwort auf Bens Züge: Mitte ${times[times.length >> 1]} ms, längste ${times.at(-1)} ms, ${times.length} Züge`);

  await ben.click('Revanche'); await anna.click('Revanche'); await anna.until('document.querySelector(".seat")', 'Warteraum nach Revanche'); await sleep(1000); await anna.look('13-revanche');
  await anna.click('Tisch schließen'); await anna.click('Schließen'); await ben.until('document.querySelector("nav.bar")', 'Ben zurück am Regal'); await sleep(800); for (const p of both) await p.look('14-regal');
  await sleep(2500); say('Dienst nach dem Schließen:', anna.sh(`dumpsys activity services ${APP} | grep -c isForeground=true || true`));

  // Zurück-Taste: schließt erst das Buch, dann geht die App in den Hintergrund
  await anna.eval(`document.querySelector('.book, [data-game], .spine')?.click()`); await sleep(1200); const open = await anna.eval('!!document.querySelector(".reader")'); anna.sh('input keyevent KEYCODE_BACK'); await sleep(900);
  say('Zurück-Taste: Buch offen', open, 'danach', await anna.eval('!!document.querySelector(".reader")')); await anna.look('15-buch-zu');

  // Gewöhnliche Partie gegen KI und ein importiertes Paket (abgeschotteter Rahmen)
  await anna.eval(`import('./app/app.js').then(async ({ app }) => { const packs = await import('./app/packs.js'); const c = packs.characters('skat')[0]; app.playLocal({ gameId: 'skat', seats: [{ kind: 'human' }, { kind: 'ai', ...c, level: 2 }, { kind: 'ai', ...c, level: 2 }], options: {}, rounds: 1 }); return true; })`); await sleep(6000); await anna.look('16-gegen-ki');
  say('Import:', await anna.eval(`import('./app/packs.js').then((p) => p.importUrl(new URL('examples/' + ${JSON.stringify(process.env.KK_EXAMPLE || 'mein-mau-mau')} + '.zip', document.baseURI).href)).then((p) => p.id, (e) => 'Fehler: ' + (e.problems || [e.message]).join(' '))`));
  anna.sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1'); await sleep(2500); await anna.look('17-quer');
  const bad = both.flatMap((p) => p.console.filter((t) => t.startsWith('FEHLER')).map((t) => `${p.name}: ${t}`)); if (bad.length) throw new Error(bad.join('\n'));
  say('Alles geklappt.');
} catch (error) { for (const p of both) { try { p.shot('99-abbruch'); } catch { /* egal */ } } console.error(error.stderr?.length ? String(error.stderr) : '', error.stack || error); process.exitCode = 1; } finally {
  for (const p of both) { try { writeFileSync(`${out}/log-${p.name}.txt`, p.adb('logcat', '-d', '-v', 'time')); } catch { /* egal */ } p.ws?.close(); }
}
process.exit();
