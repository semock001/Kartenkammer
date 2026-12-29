// Kleines Netz und Spielablauf auf Bits
#pragma once
#include "kern.hpp"
#ifndef H1
#define H1 192
#endif
#ifndef H2
#define H2 48
#endif
static const int F = 346;
struct alignas(64) Net { float w1[F][H1]; float b1[H1]; float w2[H2][H1]; float b2[H2]; float w3[32][H2]; float b3[32]; };
static const size_t NP = sizeof(Net) / sizeof(float);
static void initNet(Net& n, Rng& r) { auto g = [&] { return sqrt(-2 * log(r.real() + 1e-12)) * cos(6.283185307 * r.real()); }; memset(&n, 0, sizeof n); for (auto& a : n.w1) for (float& x : a) x = g() * 0.08; for (auto& a : n.w2) for (float& x : a) x = g() * sqrt(2.0 / H1); for (auto& a : n.w3) for (float& x : a) x = g() * 0.05; }
struct Act { float h1[H1], h2[H2]; };
static inline void body(const Net& n, const uint16_t* f, int k, Act& a) {
  float* __restrict h = a.h1; memcpy(h, n.b1, sizeof n.b1); for (int i = 0; i < k; i++) { const float* __restrict w = n.w1[f[i]]; for (int j = 0; j < H1; j++) h[j] += w[j]; } for (int j = 0; j < H1; j++) h[j] = h[j] > 0 ? h[j] : 0;
  for (int o = 0; o < H2; o++) { const float* __restrict w = n.w2[o]; float s = 0; 
#pragma omp simd reduction(+ : s)
    for (int j = 0; j < H1; j++) s += w[j] * h[j]; s += n.b2[o]; a.h2[o] = s > 0 ? s : 0; }
}
static inline float head(const Net& n, const Act& a, int c) { const float* __restrict w = n.w3[c]; float s = 0;
#pragma omp simd reduction(+ : s)
  for (int j = 0; j < H2; j++) s += w[j] * a.h2[j]; return s + n.b3[c]; }
struct Brain { Net n[2][3]; };   // [Farbspiel, Grand][Alleinspieler, der nach ihm, der vor ihm]
static bool loadBrain(const char* p, Brain& b) { FILE* f = fopen(p, "rb"); if (!f) return false; int hd[3]; bool ok = fread(hd, 4, 3, f) == 3 && hd[0] == F && hd[1] == H1 && hd[2] == H2 && fread(&b, sizeof b, 1, f) == 1; fclose(f); return ok; }
static void saveBrain(const char* p, const Brain& b) { string t = string(p) + ".neu"; FILE* f = fopen(t.c_str(), "wb"); int hd[3] = {F, H1, H2}; fwrite(hd, 4, 3, f); fwrite(&b, sizeof b, 1, f); fclose(f); rename(t.c_str(), p); }

/** Laufende Partie. Sitze nach Rolle: 0 Alleinspieler, 1 der nach ihm, 2 der vor ihm. */
struct Game {
  const Map* M; u32 h[3]; u32 laid; u32 gone[3]; int turn; int k; int tc[2]; int best, who; int pot; u8 none[3]; u8 led[3]; int def, own; int cards; int hand, bid, shown[3]; int leadG; int tricks0; int first; int nh; u8 hist[30]; int rawBid, rawShown[3];
  void start(const Deal& D) { M = &MAPS[D.game]; for (int r = 0; r < 3; r++) { int p = (D.decl + r) % 3; h[r] = toBits(*M, D.h[p]); auto b = [](int n) { return n == 0 ? 0 : n == 1 ? 1 : n < 6 ? 2 : n < 11 ? 3 : 4; }; shown[r] = b(D.shown[p]); rawShown[r] = D.shown[p]; gone[r] = 0; none[r] = led[r] = 0; } rawBid = D.bid; laid = toBits(*M, D.skat); turn = (3 - D.decl) % 3; k = 0; pot = 0; def = 0; own = eyesOf(*M, laid); cards = 10; hand = D.hand; bid = D.bid == 1 ? 0 : D.bid < 6 ? 1 : D.bid < 11 ? 2 : D.bid < 17 ? 3 : 4; tricks0 = 0; first = turn; nh = 0; }
  u32 legal() const { u32 m = h[turn]; if (k) { u32 x = m & M->gm[leadG]; if (x) m = x; } return m; }
  bool over() const { return cards == 0; }
  void play(int b) { int g = M->gr[b]; hist[nh++] = b; h[turn] ^= 1u << b; gone[turn] |= 1u << b; if (!k) { leadG = g; best = b; who = turn; pot = 0; led[turn] |= 1 << g; } else { if (g != leadG) none[turn] |= 1 << leadG; if (g == M->gr[best] ? b > best : g == 0) { best = b; who = turn; } } pot += M->ey[b]; if (k < 2) tc[k] = b; if (++k == 3) { if (who) def += pot; else { own += pot; tricks0++; } turn = who; k = 0; cards--; } else turn = turn == 2 ? 0 : turn + 1; }
};
/** Merkmale für den, der dran ist. map: vom Bit des Spiels zum Bit fürs Netz (Farben sortiert). */
static inline int features(const Game& G, uint16_t* f, u8* slot) {
  const Map& M = *G.M; int p = G.turn; int n = 0; u32 own = G.h[p]; u32 out = G.gone[0] | G.gone[1] | G.gone[2]; bool see = p == 0 && !G.hand; u32 laid = see ? G.laid : 0;
  int ng = M.groups; u32 key[5]; int ord[5]; for (int g = 1; g < ng; g++) { u32 a = own >> M.sh[g] & 127, o = out >> M.sh[g] & 127; key[g] = u32(pop(a)) << 16 | a << 8 | o; ord[g] = g; } for (int i = 2; i < ng; i++) for (int j = i; j > 1 && key[ord[j]] > key[ord[j - 1]]; j--) swap(ord[j], ord[j - 1]);
  int to[5]; to[0] = 0; for (int i = 1; i < ng; i++) to[ord[i]] = i;   // Gruppe → Platz
  int d[5]; for (int g = 0; g < ng; g++) d[g] = M.sh[to[g]] - M.sh[g]; for (int g = 0; g < ng; g++) slot[g] = d[g] + 32;
  auto put = [&](u32 m, int base) { for (; m; m &= m - 1) { int b = low(m); f[n++] = base + b + d[M.gr[b]]; } };
  int q = p == 2 ? 0 : p + 1, t = q == 2 ? 0 : q + 1; put(own, 0); put(laid, 32); put(G.gone[p], 64); put(G.gone[q], 96); put(G.gone[t], 128); if (G.k > 0) f[n++] = 160 + G.tc[0] + d[M.gr[G.tc[0]]]; if (G.k > 1) f[n++] = 192 + G.tc[1] + d[M.gr[G.tc[1]]];
  for (int g = 0; g < ng; g++) { if (G.none[q] >> g & 1) f[n++] = 224 + to[g]; if (G.none[t] >> g & 1) f[n++] = 229 + to[g]; if (G.led[p] >> g & 1) f[n++] = 234 + to[g]; if (G.led[q] >> g & 1) f[n++] = 239 + to[g]; if (G.led[t] >> g & 1) f[n++] = 244 + to[g]; }
  f[n++] = 249 + min(23, G.def / 5); f[n++] = 273 + G.k; f[n++] = 276 + G.shown[q]; f[n++] = 281 + G.shown[t]; f[n++] = 286 + G.bid; if (G.hand) f[n++] = 291; f[n++] = 292 + G.cards - 1; u32 un = ~(own | out | laid); f[n++] = 302 + pop(un & M.gm[0]); for (int g = 1; g < ng; g++) f[n++] = 314 + (to[g] - 1) * 8 + pop(un & M.gm[g]);
  return n;
}
static inline float reward(int declEyes) { return declEyes >= 61 ? 0.88f + (declEyes >= 90 ? 0.06f : 0) + 0.06f * (declEyes - 61) / 59 : 0.12f - (declEyes < 31 ? 0.06f : 0) - 0.06f * (60 - declEyes) / 60; }
/** Bewertet die erlaubten Karten. Liefert die beste. */
static inline int choose(const Brain& B, const Game& G, u32 legal, float* val = nullptr, int* list = nullptr, int* cnt = nullptr) {
  uint16_t f[96]; u8 d[5]; int n = features(G, f, d); Act a; const Net& N = B.n[G.M->game == GRAND][G.turn]; body(N, f, n, a); float bv = -1e9; int bc = -1; int c = 0; for (u32 m = legal; m; m &= m - 1) { int b = low(m); float v = head(N, a, b + d[G.M->gr[b]] - 32); if (val) { val[c] = v; list[c] = b; } c++; if (v > bv) { bv = v; bc = b; } } if (cnt) *cnt = c; return bc;
}
