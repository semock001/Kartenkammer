/* Kleine DOM-Helfer. Texte landen immer über textContent im Dokument, nie als HTML. */
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { children.unshift(props); props = null; }
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className += ` ${value}`;
    else if (key === 'style') { for (const [k, v] of Object.entries(value)) { if (k.startsWith('--')) el.style.setProperty(k, v); else el.style[k] = v; } }
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && typeof value !== 'string' && key !== 'list') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  add(el, children);
  return el;
}
export function add(el, children) {
  for (const c of [children].flat(3)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
export function fill(el, ...children) { el.replaceChildren(); return add(el, children); }
export const $ = (selector, root = document) => root.querySelector(selector);
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Emitter {
  #map = new Map();
  on(type, fn) { if (!this.#map.has(type)) this.#map.set(type, new Set()); this.#map.get(type).add(fn); return () => this.#map.get(type)?.delete(fn); }
  emit(type, data) { for (const fn of [...(this.#map.get(type) || [])]) fn(data); }
  clear() { this.#map.clear(); }
}

/** Sehr kleiner, sicherer Markdown-Umfang für Regeltexte: ##, Listen, **fett**, Absätze. */
export function markdown(text, { links = false } = {}) {
  const out = document.createDocumentFragment();
  const inline = (el, line) => { line.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https:\/\/[^\s)]+\))/).forEach((part) => { const link = links && /^\[(.+)\]\((.+)\)$/.exec(part); el.append(link ? h('a', { href: link[2], target: '_blank', rel: 'noopener' }, link[1]) : /^\*\*.+\*\*$/.test(part) ? h('strong', part.slice(2, -2)) : part); }); return el; };
  let list = null; let para = [];
  const flush = () => { if (para.length) { out.append(inline(h('p'), para.join(' '))); para = []; } };
  for (const raw of String(text).replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    const item = /^(-|\d+\.)\s+(.*)$/.exec(line);
    if (item) {
      flush();
      const type = item[1] === '-' ? 'ul' : 'ol';
      if (!list || list.localName !== type) { list = h(type); out.append(list); }
      list.append(inline(h('li'), item[2]));
      continue;
    }
    if (list && line && raw.startsWith('  ')) { inline(list.lastChild, ` ${line}`); continue; }
    if (!line) { flush(); list = null; continue; }
    const head = /^(#{1,4})\s+(.*)$/.exec(line);
    if (head) { flush(); list = null; out.append(h('h3', head[2])); continue; }
    list = null;
    para.push(line);
  }
  flush();
  return out;
}
