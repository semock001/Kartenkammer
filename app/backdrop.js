/* Bewegter Hintergrund: Holzmaserung wie Intarsien, in groben Pixeln und wenigen Farben (WebGL). */
import { settings, events } from './store.js';

const FRAG = `precision mediump float; uniform vec2 r; uniform float t; uniform vec3 a,b,c; uniform float k;
float n(vec2 p){ return sin(p.x*1.7+sin(p.y*1.3+t*.21))+sin(p.y*2.1-sin(p.x*.9-t*.17)*1.4); }
void main(){
  vec2 p=(gl_FragCoord.xy-.5*r)/min(r.x,r.y);
  float d=length(p); float w=atan(p.y,p.x);
  vec2 q=p*2.3+vec2(cos(w*2.+d*3.-t*.12),sin(w*3.-d*4.+t*.09))*.22*k;
  float v=n(q+n(q*.8+t*.05)*.55);
  float g=fract(v*1.15+d*.7);
  float s=step(.5,g)*.5+step(.82,g)*.5;
  float dither=mod(floor(gl_FragCoord.x)+floor(gl_FragCoord.y),2.)*.5;
  s=floor(s*2.+dither*step(.38,fract(g*2.))*.9)/2.;
  vec3 col=mix(a,b,clamp(s,0.,1.)); col=mix(col,c,step(.93,g)*.55);
  col*=1.-smoothstep(.35,1.15,d)*.55;
  gl_FragColor=vec4(col,1.); }`;

const THEMES = {
  filz: ['#12483f', '#17574c', '#2a7565'], kammer: ['#1d1429', '#261a35', '#3a2850'],
  C: ['#16323f', '#1b3f4e', '#2f6377'], S: ['#2a2148', '#342a58', '#54468a'], H: ['#5a1f2c', '#6b2632', '#97404a'], D: ['#5d3a17', '#6e461c', '#a06a2c'],
  bordeaux: ['#4a1424', '#5a1a2e', '#8a3448'], mitternacht: ['#101a3c', '#16234c', '#2c4180'], honig: ['#6b4210', '#7c4f16', '#ae7a2c'], schiefer: ['#23282f', '#2c323a', '#4a545f'],
  koralle: ['#7a3024', '#8f3d2d', '#cc7050'],
  G: ['#3a3417', '#4a421d', '#8a7a2f'], N: ['#1c2a3a', '#243548', '#3f5a77'], sieg: ['#6a4a10', '#80591a', '#c08a2c'],
};
const rgb = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
let gl; let loc; let now; let goal; let canvas; let raf = 0; let last = 0; let time = 40; let calm = 0.6;

const PIXEL = 5;
function size() { if (!canvas) return; canvas.width = Math.ceil(innerWidth / PIXEL); canvas.height = Math.ceil(innerHeight / PIXEL); gl?.viewport(0, 0, canvas.width, canvas.height); draw(); }
/** Ohne WebGL: dasselbe Muster als stehendes Bild, gerechnet wie im Shader oben. */
function paint() {
  const { width: w, height: h } = canvas; const g2 = canvas.getContext('2d'); if (!g2 || !w || !h) return;
  const img = g2.createImageData(w, h); const { sin, cos, floor, max, min } = Math; const n = (x, y) => sin(x * 1.7 + sin(y * 1.3 + time * 0.21)) + sin(y * 2.1 - sin(x * 0.9 - time * 0.17) * 1.4); const fract = (x) => x - floor(x); const [a, b, c] = goal;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const px = (x + 0.5 - w / 2) / min(w, h); const py = (h - y - 0.5 - h / 2) / min(w, h); const d = Math.hypot(px, py); const ang = Math.atan2(py, px);
    const qx = px * 2.3 + cos(ang * 2 + d * 3 - time * 0.12) * 0.22 * calm; const qy = py * 2.3 + sin(ang * 3 - d * 4 + time * 0.09) * 0.22 * calm; const k = n(qx * 0.8 + time * 0.05, qy * 0.8 + time * 0.05) * 0.55; const g = fract(n(qx + k, qy + k) * 1.15 + d * 0.7);
    let t = (g >= 0.5 ? 0.5 : 0) + (g >= 0.82 ? 0.5 : 0); t = min(1, max(0, floor(t * 2 + ((x + h - 1 - y) % 2) * 0.5 * (fract(g * 2) >= 0.38 ? 0.9 : 0)) / 2)); const light = g >= 0.93 ? 0.55 : 0; const e = min(1, max(0, (d - 0.35) / 0.8)); const dim = 1 - e * e * (3 - 2 * e) * 0.55;
    for (let j = 0; j < 3; j++) { const v = a[j] + (b[j] - a[j]) * t; img.data[i + j] = (v + (c[j] - v) * light) * dim * 255; } img.data[i + 3] = 255;
  }
  g2.putImageData(img, 0, 0);
}
function draw() {
  if (!gl) { paint(); return; }
  gl.uniform2f(loc.r, canvas.width, canvas.height); gl.uniform1f(loc.t, time); gl.uniform1f(loc.k, calm);
  ['a', 'b', 'c'].forEach((n, i) => gl.uniform3fv(loc[n], now[i])); gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function frame(ts) {
  raf = requestAnimationFrame(frame);
  if (ts - last < 48) return;            // rund 20 Bilder je Sekunde reichen und schonen den Akku
  const dt = Math.min(0.1, (ts - last) / 1000); last = ts;
  if (document.hidden) return;
  time += dt;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) now[i][j] += (goal[i][j] - now[i][j]) * Math.min(1, dt * 2.5);
  draw();
}
const still = () => !gl || !settings.motion || matchMedia('(prefers-reduced-motion: reduce)').matches;
function run() { cancelAnimationFrame(raf); if (still()) { now = goal.map((x) => x.slice()); draw(); } else raf = requestAnimationFrame(frame); }

export function initBackdrop(el) {
  canvas = el; now = THEMES.kammer.map(rgb); goal = THEMES.kammer.map(rgb);
  gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (gl) {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec2 p; void main(){gl_Position=vec4(p,0.,1.);}')); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { gl = null; canvas = null; return; }
    gl.useProgram(p); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'p'); gl.vertexAttribPointer(gl.getAttribLocation(p, 'p'), 2, gl.FLOAT, false, 0, 0);
    loc = Object.fromEntries(['r', 't', 'a', 'b', 'c', 'k'].map((n) => [n, gl.getUniformLocation(p, n)]));
  }
  addEventListener('resize', size); events.on('settings', (k) => { if (k === 'motion') run(); });
  size(); run();
}
/** Farben eines Tischtuchs, für die Vorschau in der Werkstatt. */
export const clothColors = (name) => THEMES[name] || THEMES.filz;
export function theme(name) { const next = (THEMES[name] || THEMES.filz).map(rgb); goal = next; document.documentElement.dataset.theme = name; if (canvas) canvas.style.background = (THEMES[name] || THEMES.filz)[0]; if (canvas && still()) { now = next.map((x) => x.slice()); draw(); } }
