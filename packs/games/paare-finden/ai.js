/*
 * KI für Paare finden. Lizenz: AGPL-3.0-only.
 *
 * Alle Stufen haben gesehen, was offen lag. Sie erinnern sich nur verschieden gut (state.wann, state.mal):
 *   1  vergisst schnell und dreht dann gern die Karte daneben um
 *   2  behält das meiste ein paar Züge lang
 *   3  vergisst fast nichts. Passt die erste Karte zu nichts Bekanntem, rechnet sie aus, ob es sich lohnt, eine zweite
 *      unbekannte aufzudecken, oder ob sie den anderen damit nur hilft.
 *   4  vergisst nichts und rechnet genau: Wie viele Karten eines Werts liegen noch, wie viele davon kennt man? Für jede solche
 *      Lage gibt es einen besten Zug, auch zu mehreren, mit vier gleichen Werten und mit dritter Karte. Manchmal ist es
 *      der, gar nichts Neues aufzudecken: zwei bekannte Karten, dann muss der Nächste etwas verraten.
 * Ob sie sich an einen Platz erinnert, hängt nur an Sitz, Platz und Zeitpunkt. So vergisst sie etwas einmal und nicht
 * bei jedem Nachdenken neu. Gelesen wird aus sample() nur, was schon einmal offen lag.
 */
export default (kit, tune) => {
  const W = { hold: [0, 5, 13, 400], ...tune };      // nach so vielen aufgedeckten Karten ist rund ein Drittel noch da

  /**
   * Wert der Lage für den, der dran ist, wenn beide alles behalten: n Paare liegen noch, von k Karten weiß man, wo sie liegen,
   * ohne ihren Partner zu kennen. second[n][k]: Lohnt sich nach einer unbekannten ersten Karte eine unbekannte zweite?
   */
  const N = 27; const worth = Array.from({ length: N + 1 }, () => Array(N + 4).fill(0)); const second = Array.from({ length: N + 1 }, () => Array(N + 4).fill(true));
  for (let n = 1; n <= N; n++) for (let k = n; k >= 0; k--) {
    const u = 2 * n - k; const hit = k / u; const old = k ? -worth[n][k + 1] : -Infinity; const v = u - 1; const fresh = v > 0 ? (1 + worth[n - 1][k] - k * (1 + worth[n - 1][k]) + Math.max(0, v - 1 - k) * -worth[n][k + 2]) / v : 0;
    second[n][k] = fresh >= old; worth[n][k] = hit * (1 + (k ? worth[n - 1][k - 1] : 0)) + (1 - hit) * Math.max(old, fresh);
  }

  /**
   * Profi. Eine Gruppe sind Karten, die Paare miteinander bilden können: [a, b, bekannte a, bekannte b]. Zählt nur der Wert, stehen alle
   * in a, gehört zu einem Paar eine rote und eine schwarze, stehen die Farben getrennt. Eine Lage ist die Liste ihrer Gruppen.
   * value(lage) liefert, wie viele Paare im Schnitt noch jeder holt, vom Sitz am Zug aus gezählt.
   */
  const books = new Map(); const LATE = new Error('Zeit um'); let until = 0; let count = 0;      // Was gerechnet ist, bleibt gemerkt: Reicht die Zeit einmal nicht, ist es beim nächsten Zug weiter
  function book(n, { weiter, dritte }) {
    const name = `${n}${+!!weiter}${+!!dritte}`; if (books.has(name)) return books.get(name);
    const kinds = []; const number = new Map(); const memo = new Map(); const NIL = new Float64Array(n); const cross = (g) => g[1] > 0;
    const kind = (g) => { const x = g[1] && (g[0] < g[1] || (g[0] === g[1] && g[2] < g[3])) ? [g[1], g[0], g[3], g[2]] : g; const k = x.join(); if (!number.has(k)) { number.set(k, kinds.length); kinds.push(x); } return number.get(k); };
    /** Lage als Anzahlen je Gruppenart. add setzt eine Gruppe dazu, ohne Rücksicht auf leere. */
    const change = (s, from, g) => { const out = s.slice(); if (from >= 0) out[from] -= 1; if (g && g[0] + g[1] > 0) { const k = kind(g); while (out.length <= k) out.push(0); out[k] += 1; } while (out.length && !out.at(-1)) out.pop(); return out; };
    const ready = (g) => (cross(g) ? g[2] > 0 && g[3] > 0 : g[2] > 1); const taken = (g) => (cross(g) ? [g[0] - 1, g[1] - 1, g[2] - 1, g[3] - 1] : [g[0] - 2, 0, g[2] - 2, 0]);
    const shift = (v) => { const out = new Float64Array(n); for (let i = 0; i < n; i++) out[(i + 1) % n] = v[i]; return out; }; const gain = (v) => { const out = v.slice(); out[0] += 1; return out; };
    const mine = (v) => { let all = 0; for (const x of v) all += x; return v[0] - (all - v[0]) / Math.max(1, n - 1); }; const blend = (sum, v, p) => { for (let i = 0; i < n; i++) sum[i] += v[i] * p; };
    /** Alle Möglichkeiten für eine neue Karte: { k: Gruppenart, side, p, g: Gruppe danach, hit: war ihr Partner bekannt? } */
    function flips(s) { const out = []; let u = 0; s.forEach((many, k) => { if (!many) return; const g = kinds[k]; for (const side of [0, 1]) { const c = (g[side] - g[side + 2]) * many; if (!c) continue; u += c; const after = g.slice(); after[side + 2] += 1; out.push({ k, side, p: c, g: after, hit: ready(after) && !ready(g) }); } }); for (const x of out) x.p /= u; return out; }
    const past = (s, g) => { const v = value(change(s, kind(g), taken(g))); return gain(weiter ? v : shift(v)); };      // das Paar kommt weg
    /** Die erste Karte (Gruppe g, Farbe side) ist neu und passt zu nichts Bekanntem. Liefert den Wert mit einer bekannten und mit einer neuen zweiten. */
    function second(s, g, side) {
      const old = shift(value(s)); const fresh = new Float64Array(n); const home = kind(g); let any = false; let whole = true; const list = flips(s);
      for (const x of list) {
        any = true; const at = kinds[x.k]; const same = x.k === home; const many = s[home]; const own = same ? 1 / many : 0;                 // liegt sie in genau der Gruppe der ersten Karte?
        for (const [inside, p] of [[true, x.p * own], [false, x.p * (1 - own)]]) {
          if (p <= 0) continue; const mates = inside && ready(x.g) && !ready(at); const t = change(s, x.k, x.g); if (mates) { blend(fresh, past(t, x.g), p); continue; }
          if (!dritte) { blend(fresh, shift(value(t)), p); continue; } if (ready(x.g)) { blend(fresh, past(t, x.g), p); continue; } blend(fresh, third(t, inside ? null : g, x.g), p);
        }
      }
      whole = any && mine(fresh) >= mine(old) - 1e-9; return { fresh, old, whole };
    }
    /** Hausregel: noch eine dritte, wenn die ersten beiden nicht passen. */
    function third(s, a, b) { const old = shift(value(s)); const fresh = new Float64Array(n); let any = false; for (const x of flips(s)) { any = true; const homes = [a, b].filter((g) => g && kind(g) === x.k).length; const p = Math.min(1, homes / s[x.k]); const t = change(s, x.k, x.g); const fits = ready(x.g) && !ready(kinds[x.k]); if (fits && p) blend(fresh, past(t, x.g), x.p * p); if (!fits || p < 1) blend(fresh, shift(value(t)), fits ? x.p * (1 - p) : x.p); } return any && mine(fresh) >= mine(old) ? fresh : old; }
    /** Eine neue erste Karte aufdecken. */
    function open(s) { const sum = new Float64Array(n); for (const x of flips(s)) { const t = change(s, x.k, x.g); if (x.hit) { blend(sum, past(t, x.g), x.p); continue; } const r = second(t, x.g, x.side); blend(sum, r.whole ? r.fresh : r.old, x.p); } return sum; }
    const known = (s) => { let c = 0; s.forEach((many, k) => { c += many * (kinds[k][2] + kinds[k][3]); }); return c; };
    /** pass: Es ist besser, zwei bekannte Karten zu zeigen. Danach muss der Nächste etwas Neues aufdecken. */
    function value(s) {
      if (!s.length) return NIL; let key = 0; for (let i = s.length - 1; i >= 0; i--) key = key * 14 + s[i]; const old = memo.get(key); if (old) return old.v; if ((count += 1) % 64 === 0 && performance.now() > until) throw LATE;
      const k = s.findIndex((many, i) => many && ready(kinds[i])); let v; let pass = false;
      if (k >= 0) v = past(s, kinds[k]); else { v = open(s); if (n > 1 && known(s) > 1) { const w = shift(v); if (mine(w) > mine(v) + 1e-9) { v = w; pass = true; } } } memo.set(key, { v, pass }); return v;
    }
    const passes = (s) => { value(s); let key = 0; for (let i = s.length - 1; i >= 0; i--) key = key * 14 + s[i]; return memo.get(key).pass; };
    const out = { value, passes, second, third, kind, change, mine }; books.set(name, out); return out;
  }
  /** Der Zug von Profi. karten steht nur dort fest, wo schon einmal etwas offen lag, und nur das wird gelesen. */
  function expert(state, spots, game, rng, ms) {
    const { karten, wann, mal, offen, zug, regeln } = state; const n = state.gefunden.length; const seen = (k) => wann[k] >= 0; const late = (a, b) => wann[b] - wann[a]; const olds = spots.filter(seen).sort(late); const fresh = spots.filter((k) => !seen(k)); const fits = (a, b) => game.match(state, karten[a], karten[b]);
    for (const o of offen) { const k = olds.find((x) => fits(o, x)); if (k !== undefined) return k; } if (!offen.length) for (const k of olds) if (olds.some((x) => x !== k && fits(k, x))) return k;
    if (!fresh.length) return olds[0]; if (!olds.length || n < 2) return rng.pick(fresh);
    // Welche Gruppen liegen noch? Bekannt ist je Wert, wie viele es am Anfang waren und wie viele schon gefunden sind.
    const b = book(n, regeln); const cross = state.art === 'zebra'; const red = (c) => 'HD'.includes(c[0]); const teams = new Map(); const team = (c) => (c[0] === 'X' ? 'X' : state.art === 'farbe' ? `${+red(c)}${c[1]}` : state.art === 'gleich' ? kit.face(c) : c[1]);
    for (const c of [...karten, ...state.stapel]) if (c) { const g = teams.get(team(c)) || [0, 0, 0, 0]; g[cross && c[0] !== 'X' && !red(c) ? 1 : 0] += 1; teams.set(team(c), g); }
    karten.forEach((c, k) => { if (c && seen(k)) teams.get(team(c))[cross && c[0] !== 'X' && !red(c) ? 3 : 2] += 1; });
    let s = []; for (const g of teams.values()) s = b.change(s, -1, g); const at = (k) => teams.get(team(karten[k]));
    until = performance.now() + ms * 0.8;
    try {
      if (!offen.length) { const last = wann.filter((w, k) => w > zug - 2 && mal[k] > 1).length; return last < 2 && olds.length > 1 && b.passes(s) ? olds[0] : rng.pick(fresh); }      // hat der Vorige auch schon nichts Neues gezeigt, muss es weitergehen
      if (offen.length === 1) { if (mal[offen[0]] > 1) return olds[0]; return b.second(s, at(offen[0]), 0).whole ? rng.pick(fresh) : olds[0]; }
      return b.mine(b.third(s, at(offen[0]), at(offen[1]))) > b.mine(shiftOne(b.value(s))) + 1e-9 ? rng.pick(fresh) : olds[0];
    } catch (e) { if (e !== LATE) throw e; const pairs = Math.min(N, game.left(state) / 2); return offen.length === 1 && !second[pairs][Math.min(N, olds.length)] ? olds[0] : rng.pick(fresh); }
  }
  const shiftOne = (v) => { const out = v.slice(); for (let i = 0; i < v.length; i++) out[(i + 1) % v.length] = v[i]; return out; };

  return {
    top: 4,
    choose({ legal, seat, level, rng, game, sample, ms = 400 }) {
      if (level > 3) { const state = sample(); return `platz:${expert(state, legal.map((a) => Number(a.id.split(':')[1])), game, rng, ms)}`; }
      const state = sample(); const spots = legal.map((a) => Number(a.id.split(':')[1])); const id = (k) => `platz:${k}`; const { karten, wann, mal, zug, offen } = state;
      const luck = (k) => kit.makeRng(`${seat}|${k}|${wann[k]}|${level}`)(); const knows = (k) => wann[k] >= 0 && luck(k) < Math.exp(-(zug - wann[k]) / (W.hold[level] * (1 + 0.6 * (mal[k] - 1)))); const sure = spots.filter(knows); const partner = (c, from) => from.find((k) => game.match(state, karten[k], c));
      const untouched = spots.filter((k) => wann[k] < 0); const vague = spots.filter((k) => !knows(k)); const any = (list) => (list.length ? rng.pick(list) : rng.pick(spots));

      // Liegt schon etwas offen und der Partner ist bekannt?
      for (const o of offen) { const k = partner(karten[o], sure); if (k !== undefined) return id(k); }
      if (!offen.length) {
        const pair = sure.find((k) => partner(karten[k], sure.filter((j) => j !== k)) !== undefined); if (pair !== undefined) return id(pair);
        return id(any(level === 1 ? vague : untouched.length && (level === 3 || rng() < 0.7) ? untouched : vague));
      }
      // Halb vergessen: Irgendwo dort war es doch!
      if (level < 3 && rng() < 0.6) { const k = partner(karten[offen[0]], spots.filter((j) => wann[j] >= 0)); if (k !== undefined) { const near = spots.filter((j) => Math.abs(j - k) <= 1); return id(rng.pick(near)); } }
      if (level === 3 && offen.length === 1) {
        const pairs = game.left(state) / 2; const known = spots.filter((k) => wann[k] >= 0); const single = known.length; if (known.length && !second[Math.min(N, pairs)][Math.min(N, single)] && !state.regeln.dritte) return id(rng.pick(known));      // lieber nichts Neues verraten
      }
      return id(any(level === 1 ? vague : untouched));
    },
  };
};
