/* Kleine Sprachhilfen für Spieltexte. */
/** Aus der Dame wird der Ober, also richten sich die Wörter davor danach: „Die Dame“ → „Der Dame“, „leg die Pik-Dame“ → „leg den Pik-Dame“. Die Namen selbst tauscht deckWords. */
const SUBJECT = /^(dass|wenn|weil|ob|bis|sobald|ist|sind|war|wird|kann|darf|muss|kommt|sticht|fällt|liegt|zählt|bleibt|gewinnt|fehlt|steht)$/;
export function masculine(text) {
  return text.replace(/(?<!\p{L})(\p{L}+) ((?:\p{L}+-)?)(Damen?)(?!\p{L})/gu, (m, word, suit, q, at, all) => {
    const w = word.toLowerCase(); const big = w !== word; const subject = big || SUBJECT.test(/(\p{L}+),? $/u.exec(all.slice(0, at))?.[1] || '');
    if (q === 'Damen') return /^(den|mit|von|bei|zu|aus)$/.test(w) ? `${word} ${suit}\u0003` : m;
    const now = { die: subject ? 'der' : 'den', der: 'dem', zur: 'zum', einer: 'einem', keiner: 'keinem', deiner: 'deinem' }[w] || (/^(k|d|m|s|)eine$/.test(w) ? (subject ? w.slice(0, -1) : `${w}n`) : null);
    return now ? `${big ? now[0].toUpperCase() + now.slice(1) : now} ${suit}Dame` : m;
  });
}
