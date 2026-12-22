/*
 * Uhr und Wecker. Der Hub benutzt nie Date.now oder setTimeout direkt, damit
 * Tests die Zeit vorspulen können.
 */
export const systemClock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  clearTimeout: (timer) => clearTimeout(timer),
};
