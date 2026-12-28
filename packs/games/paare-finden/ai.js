/*
 * KI für Paare finden. Lizenz: AGPL-3.0-only.
 *
 * Alle Stufen haben gesehen, was offen lag. Sie erinnern sich nur verschieden gut (state.wann, state.mal):
 *   1  vergisst schnell und dreht dann gern die Karte daneben um
 *   2  behält das meiste ein paar Züge lang
 *   3  vergisst fast nichts. Passt die erste Karte zu nichts Bekanntem, rechnet sie aus, ob es sich lohnt, eine zweite
 *      unbekannte aufzudecken, oder ob sie den anderen damit nur hilft.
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

  return {
    choose({ legal, seat, level, rng, game, sample }) {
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
