/* Kleine Sprachhilfen für Spieltexte. */
/** Aus der Dame wird der Ober, also richten sich die Wörter davor danach: „Die Dame“ → „Der Dame“, „leg die Pik-Dame“ → „leg den Pik-Dame“. Die Namen selbst tauscht deckWords. */
const SUBJECT = /^(dass|wenn|weil|ob|bis|sobald|ist|sind|war|wird|kann|darf|muss|kommt|sticht|fällt|liegt|zählt|bleibt|gewinnt|fehlt|steht)$/;
const DATIVE = /(^|[^\p{L}])(den|mit|von|bei|zu|aus)( \p{Ll}+){0,2}$/iu;
export function masculine(text) {
  text = text.replace(/(?<!\p{L})(mit|von|bei|aus|zu)((?: (?!dem|einem|keinem|deinem)\p{Ll}+){0,2}) Buben(?!\p{L})/giu, '$1$2 \u0004');
  return text.replace(/(?<!\p{L})(\p{L}+) ((?:\p{L}+-)?)(Damen?)(?!\p{L})/gu, (m, word, suit, q, at, all) => {
    const w = word.toLowerCase(); const big = w !== word; const subject = big || SUBJECT.test(/(\p{L}+),? $/u.exec(all.slice(0, at))?.[1] || '');
    if (q === 'Damen') return /^(den|mit|von|bei|zu|aus|zwei|drei|vier|allen|beiden|deinen|euren|hohen)$/.test(w) && DATIVE.test(all.slice(0, at + word.length)) ? `${word} ${suit}\u0003` : m;
    const now = { die: subject ? 'der' : 'den', der: 'dem', zur: 'zum', einer: 'einem', keiner: 'keinem', deiner: 'deinem' }[w] || (/^(k|d|m|s|)eine$/.test(w) ? (subject ? w.slice(0, -1) : `${w}n`) : null);
    return now ? `${big ? now[0].toUpperCase() + now.slice(1) : now} ${suit}Dame` : m;
  }).replace(/\u0003 und Buben(?!\p{L})/gu, '\u0003 und \u0004');
}
