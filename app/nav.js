/*
 * Zurück-Taste und Zurück-Geste: schließen zuerst, was offen ist, statt die App
 * zu verlassen. Solange etwas offen ist, liegt genau ein Eintrag im Verlauf.
 */
const layers = [];
let leaving = false;

const guard = () => { try { if (!history.state?.kk) history.pushState({ kk: 1 }, ''); } catch { /* egal */ } };

/** Meldet eine Ebene an. onBack schließt sie. Gibt eine Funktion zum Abmelden zurück. */
export function layer(onBack) {
  const entry = { onBack }; layers.push(entry); guard();
  return () => { const i = layers.indexOf(entry); if (i >= 0) layers.splice(i, 1); };
}
addEventListener('popstate', () => {
  if (leaving) return;
  const top = layers.at(-1);
  if (!top) { if (!history.state?.kk) return; leaving = true; history.back(); return; }
  top.onBack();
  if (layers.length) guard();
});
