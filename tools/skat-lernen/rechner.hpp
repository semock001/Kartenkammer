// Rechner mit offenen Karten, Nachbau aus ai.js (leadCard, secondCard, thirdCard), je Faden ein Objekt.
#pragma once
#include "netz.hpp"
struct Solver {
  static const int TT = 1 << 18; vector<u32> K0, K1, K2, INFO; const Map* M = nullptr; u32 H[3]; u8 MOVES[480]; int SCORES[480]; int HIST[64]; int shifts[5]; u32 keep; int tf; int nearE; int WIDE = 8; long nodes = 0; u8 SQ[256];
  Solver() : K0(TT), K1(TT), K2(TT), INFO(TT) { for (int th = 0; th < 16; th++) for (int o = 0; o < 16; o++) { int out = 0, k = 0; for (int i = 0; i < 4; i++) if (th >> i & 1) { if (o >> i & 1) out |= 1 << k; k++; } SQ[th * 16 + o] = out; } }
  void prepare(const Map* m, bool exact) { M = m; nearE = exact ? 0 : 1; tf = m->game == GRAND ? -10 : 30; fill(INFO.begin(), INFO.end(), 0); memset(HIST, 0, sizeof HIST); if (m->game == GRAND) { int s[5] = {0, 4, 11, 18, 25}; memcpy(shifts, s, sizeof s); } else { int s[5] = {7, 0, 11, 18, 25}; memcpy(shifts, s, sizeof s); } keep = ~((15u << shifts[0]) | (7u << shifts[1]) | (7u << shifts[2]) | (7u << shifts[3]) | (7u << shifts[4])); }
  u32 squeeze(u32 h, u32 all) { u32 o = h & keep; for (int i = 0; i < 5; i++) { int at = shifts[i]; u32 w = i ? 7 : 15; o |= u32(SQ[((all >> at & w) << 4) | (h >> at & w)]) << at; } return o; }
  static u32 slotOf(int p, u32 a, u32 b, u32 c) { u32 h = a * 0x9e3779b1u ^ b * 0x85ebca77u ^ c * 0xc2b2ae3du; h ^= h >> 15; h = h * 0x27d4eb2fu + p * 0x3c6ef372u; return (h ^ (h >> 13)) & (TT - 1); }
  void put(int base, int n, int card, int s) { int j = n; while (j > 0 && SCORES[base + j - 1] < s) { SCORES[base + j] = SCORES[base + j - 1]; MOVES[base + j] = MOVES[base + j - 1]; j--; } SCORES[base + j] = s; MOVES[base + j] = card; }
  static u32 above(int b) { return b >= 31 ? 0u : ~((2u << b) - 1); }
  bool twin(int hi, int lo, u32 foreign) { return hi >= 0 && M->gr[hi] == M->gr[lo] && abs(M->ey[hi] - M->ey[lo]) <= nearE && !(foreign & ((1u << hi) - 1) & above(lo)); }
  bool beats(int x, int b) { return M->gr[x] == M->gr[b] ? x > b : M->gr[x] == 0; }
  int lead(int p, int rest, int alpha, int beta, int left, int ply) {
    if (alpha >= rest) return rest; if (beta <= 0) return 0; nodes++;
    if (left == 1) { int w = p, c = top(H[p]); int q = p == 2 ? 0 : p + 1; int x = top(H[q]); if (beats(x, c)) { c = x; w = q; } q = q == 2 ? 0 : q + 1; x = top(H[q]); if (beats(x, c)) w = q; return w == 0 ? rest : 0; }
    u32 all = H[0] | H[1] | H[2]; u32 h0 = squeeze(H[0], all), h1 = squeeze(H[1], all), h2 = squeeze(H[2], all); u32 slot = slotOf(p, h0, h1, h2); int lo = 0, hi = rest, known = -1; u32 info = INFO[slot];
    if (info && K0[slot] == h0 && K1[slot] == h1 && K2[slot] == h2 && int(info >> 1 & 3) == p) { lo = info >> 3 & 127; hi = info >> 10 & 127; known = info >> 17 & 31; if (lo >= beta || lo == hi) return lo; if (hi <= alpha) return hi; if (lo > alpha) alpha = lo; if (hi < beta) beta = hi; }
    bool mine = p == 0, mx = mine; u32 foreign = all & ~H[p]; int base = ply * 12, hist = mx ? 0 : 32, n = 0, prev = -1;
    for (u32 m = H[p]; m;) { int b = top(m); m ^= 1u << b; if (twin(prev, b, foreign)) { prev = b; continue; } prev = b; int g = M->gr[b]; bool fr = !(M->gm[g] & foreign & above(b)); int s = min(30, HIST[hist + b] >> 4); int E = M->ey[b];
      if (mine) s += fr ? 30 + E + (g == 0 ? tf : 0) : -E * 2; else { u32 his = M->gm[g] & H[0], mate = M->gm[g] & foreign & ~H[0]; if (!his && g && H[0] & M->gm[0]) s -= E * 2; else if (fr) s += 30 + E; else if (mate > his) s += 12 + E; else s -= E * 2; } if (b == known) s = 10000; put(base, n++, b, s); }
    int best = mx ? -1 : 999, bm = 0, a = alpha, z = beta; int q = p == 2 ? 0 : p + 1; if (left >= WIDE && n > 4) n = 4;
    for (int i = 0; i < n; i++) { int c = MOVES[base + i]; H[p] ^= 1u << c; int v = second(q, p, c, rest, a, z, left, ply + 1); H[p] ^= 1u << c; if (mx) { if (v > best) { best = v; bm = c; } a = max(a, v); } else { if (v < best) { best = v; bm = c; } z = min(z, v); } if (a >= z) { HIST[hist + c] += left * left; break; } }
    if (best <= alpha) hi = best; else if (best >= beta) lo = best; else lo = hi = best; K0[slot] = h0; K1[slot] = h1; K2[slot] = h2; INFO[slot] = 1 | u32(p) << 1 | u32(lo) << 3 | u32(hi) << 10 | u32(bm) << 17; return best;
  }
  int second(int p, int lp, int lc, int rest, int alpha, int beta, int left, int ply) {
    bool mx = p == 0; int g = M->gr[lc]; u32 m0 = H[p] & M->gm[g]; if (!m0) m0 = H[p]; int q = p == 2 ? 0 : p + 1; u32 foreign = H[lp] | H[q] | 1u << lc; bool partner = p && lp; bool mateBeats = (H[q] & M->gm[g] ? H[q] & M->gm[g] & above(lc) : (g ? H[q] & M->gm[0] : 0)) != 0; int base = ply * 12, n = 0, prev = -1;
    for (u32 m = m0; m;) { int b = top(m); m ^= 1u << b; if (twin(prev, b, foreign)) { prev = b; continue; } prev = b; int E = M->ey[b]; bool bt = beats(b, lc) && (M->gr[b] == g || M->gr[b] == 0); int s; if (bt) s = q == 0 || p == 0 ? (M->gm[M->gr[b]] & H[q] & above(b) ? 10 - E : 40 + E) : 40 + E - (M->gr[b] != g ? 8 : 0); else if (partner) s = M->gm[g] & H[q] & above(lc) ? -E : 20 + E * 2; else s = p && mateBeats ? 20 + E * 2 : -E * 2; put(base, n++, b, s); }
    if (left >= WIDE && n > 3) n = 3; int best = mx ? -1 : 999;
    for (int i = 0; i < n; i++) { int c = MOVES[base + i]; bool bt = beats(c, lc); H[p] ^= 1u << c; int v = third(q, bt ? p : lp, bt ? c : lc, g, M->ey[lc] + M->ey[c], 1u << lc | 1u << c, rest, alpha, beta, left, ply + 1); H[p] ^= 1u << c; if (mx) { best = max(best, v); alpha = max(alpha, v); } else { best = min(best, v); beta = min(beta, v); } if (alpha >= beta) break; }
    return best;
  }
  int third(int p, int bp, int bc, int g, int on, u32 trick, int rest, int alpha, int beta, int left, int ply) {
    bool mx = p == 0; u32 m0 = H[p] & M->gm[g]; if (!m0) m0 = H[p]; u32 foreign = ((H[0] | H[1] | H[2]) & ~H[p]) | trick; bool partner = p && bp; int base = ply * 12, n = 0, prev = -1;
    for (u32 m = m0; m;) { int b = top(m); m ^= 1u << b; if (twin(prev, b, foreign)) { prev = b; continue; } prev = b; int E = M->ey[b]; int s = beats(b, bc) ? (partner ? E * 2 - 3 : 30 + E) : partner ? E * 2 : -E * 2; if (M->gr[b] == 0) s -= 4; put(base, n++, b, s); }
    if (left >= WIDE && n > 2) n = 2; int best = mx ? -1 : 999;
    for (int i = 0; i < n; i++) { int c = MOVES[base + i]; int w = beats(c, bc) ? p : bp; int gain = on + M->ey[c]; int add = w == 0 ? gain : 0; H[p] ^= 1u << c; int v = add + (left == 1 ? (w == 0 ? rest - gain : 0) : lead(w, rest - gain, alpha - add, beta - add, left - 1, ply + 1)); H[p] ^= 1u << c; if (mx) { best = max(best, v); alpha = max(alpha, v); } else { best = min(best, v); beta = min(beta, v); } if (alpha >= beta) break; }
    return best;
  }
  /** Augen des Alleinspielers ab hier, wenn p die Karte c spielt (H steht schon). */
  int value(const Game& G, int c, int rest, int alpha, int beta) {
    int p = G.turn, nx = (p + 1) % 3, left = G.cards; H[p] ^= 1u << c; int v; if (!G.k) v = second(nx, p, c, rest, alpha, beta, left, 0); else { int bp = G.who, b = G.best; if (beats(c, b)) { bp = p; b = c; } int e = M->ey[c] + M->ey[G.tc[0]]; u32 bits = 1u << c | 1u << G.tc[0]; if (G.k == 1) v = third(nx, bp, b, G.leadG, e, bits, rest, alpha, beta, left, 0); else { e += M->ey[G.tc[1]]; int add = bp == 0 ? e : 0; v = add + (left == 1 ? (bp == 0 ? rest - e : 0) : lead(bp, rest - e, alpha - add, beta - add, left - 1, 0)); } } H[p] ^= 1u << c; return v;
  }
};
/** Zufällige Verteilung der Karten, die p nicht sieht, passend zu allem, was bekannt ist. */
static bool sampleWorld(const Game& G, int p, Rng& r, u32* H, u32& laid) {
  u32 out = G.gone[0] | G.gone[1] | G.gone[2]; bool see = p == 0 && !G.hand; u32 un = ~(out | G.h[p] | (see ? G.laid : 0)); int need[4]; for (int q = 0; q < 3; q++) need[q] = q == p ? 0 : pop(G.h[q]); need[3] = see ? 0 : 2; int list[32], n = 0; for (u32 m = un; m; m &= m - 1) list[n++] = low(m);
  auto can = [&](int q, int c) { return q == 3 ? (p == 0 || G.hand || G.M->gr[c] != 0) : !(G.none[q] >> G.M->gr[c] & 1); };
  for (int tries = 0; tries < 60; tries++) {
    u32 w[4] = {0, 0, 0, 0}; int nd[4] = {need[0], need[1], need[2], need[3]}; for (int i = n - 1; i > 0; i--) swap(list[i], list[r.below(i + 1)]); bool ok = true;
    // Karten mit weniger Möglichkeiten zuerst
    for (int pass = 1; pass <= 3 && ok; pass++) for (int i = 0; i < n && ok; i++) { int c = list[i]; int o = 0; for (int q = 0; q < 4; q++) if (need[q] && can(q, c)) o++; if (o != pass) continue; int sum = 0; for (int q = 0; q < 4; q++) if (need[q] && can(q, c)) sum += nd[q]; if (!sum) { ok = false; break; } int x = r.below(sum); for (int q = 0; q < 4; q++) if (need[q] && can(q, c)) { if (x < nd[q]) { w[q] |= 1u << c; nd[q]--; break; } x -= nd[q]; } }
    if (!ok) continue; for (int q = 0; q < 3; q++) H[q] = q == p ? G.h[p] : w[q]; laid = see ? G.laid : w[3]; return true;
  }
  return false;
}
