/* Die Oberfläche hat keinen Bauschritt, der Tippfehler findet. Dieser Test prüft, ob jeder benutzte Name wirklich exportiert wird. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const walk = (dir) => readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}${e.name}/`) : e.name.endsWith('.js') ? [`${dir}${e.name}`] : []));
const text = (path) => readFileSync(new URL(path, root), 'utf8');
const files = ['app/', 'core/', 'server/'].flatMap(walk).filter((f) => !f.includes('node_modules') && !f.includes('/tests/'));

function exportsOf(path) {
  const s = text(path); const out = new Set();
  for (const m of s.matchAll(/^export\s+(?:async\s+)?(?:const|let|var|class|function\*?)\s+([\w$]+)/gm)) out.add(m[1]);
  for (const m of s.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const part of m[1].split(',')) { const name = part.trim().split(/\s+as\s+/).at(-1); if (name) out.add(name); }
  if (/^export\s+default/m.test(s)) out.add('default');
  return out;
}
const target = (from, spec) => new URL(spec, new URL(from, root)).href.slice(root.href.length);

test('Jeder importierte Name existiert, auch hinter „import * as“', () => {
  let checked = 0; const wrong = [];
  for (const file of files) {
    const s = text(file);
    for (const m of s.matchAll(/^import\s+(.+?)\s+from\s+'(\.[^']+)';/gm)) {
      const path = target(file, m[2]); if (!existsSync(new URL(path, root))) { wrong.push(`${file}: ${m[2]} fehlt`); continue; }
      const have = exportsOf(path); const all = m[1].match(/^\*\s+as\s+([\w$]+)$/);
      const used = all ? [...new Set([...s.matchAll(new RegExp(`(?<![\\w$./])${all[1]}\\.([\\w$]+)`, 'g'))].map((x) => x[1]))] : [...(m[1].match(/\{([^}]*)\}/)?.[1] || '').split(',')].map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean);
      for (const name of used) { checked += 1; if (!have.has(name)) wrong.push(`${file}: ${all ? `${all[1]}.` : ''}${name} gibt es in ${path} nicht`); }
    }
  }
  assert.deepEqual(wrong, []); assert.ok(checked > 150, `nur ${checked} Namen geprüft`);
});
